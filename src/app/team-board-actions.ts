"use server";

import { randomUUID } from "node:crypto";

import { cookies } from "next/headers";

import { workDateInIndia } from "@/lib/attendance";
import { assignLooks, DEFAULT_LOOK, parseLook, pickFreeLook, SandLook } from "@/lib/sand-look";
import {
  BoardMember,
  BoardUpdate,
  cleanName,
  parseBoardUpdate,
  sortMembers,
} from "@/lib/team-board";
import {
  createPass,
  isBoardStoreEnabled,
  isSameSecret,
  parseHash,
  publicKey,
  readPass,
  runCommands,
} from "@/services/board-store";
import {
  fetchLiveAttendance,
  getSavedCredentials,
  isResourceManagementEnabled,
} from "@/services/resource-management";

const PASS_COOKIE = "board_pass";
const PASS_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const FORGET_AFTER_DAYS = 30;
const MIN_CODE_LENGTH = 12;

const MEMBERS_KEY = "timewise:board:members";
// Synced people who left, so they aren't added again automatically on any device
const LEFT_KEY = "timewise:board:left";
const syncedId = (employeeId: string) => `rm-${employeeId}`;
const dayKey = (day: string) => `timewise:board:day:${day}`;
const endOfDaySeconds = (day: string) => Date.parse(`${day}T23:59:59+05:30`) / 1000 + 1;

// Lets people on the manual tracker in. Short codes are ignored because they can be guessed.
const teamCode = () => {
  const code = process.env.TEAM_BOARD_CODE?.trim() ?? "";
  return code.length >= MIN_CODE_LENGTH ? code : null;
};

export type BoardResult =
  | { status: "disabled" | "error" }
  | { status: "out"; acceptsCode: boolean }
  | { status: "in"; members: BoardMember[]; inviteCode: string | null };

export type JoinResult =
  | BoardResult
  | { status: "needs-name" | "wrong-code" | "needs-sync" | "sync-expired" };

type SavedMember = { name: string; seen: string; look?: unknown } | null;

const looksOf = (members: Map<string, SavedMember>) =>
  assignLooks([...members].map(([id, member]) => [id, member?.look]));

const signedOut = (): BoardResult => ({ status: "out", acceptsCode: teamCode() !== null });

async function loadBoard(memberId: string, update: BoardUpdate | null): Promise<BoardResult> {
  const today = workDateInIndia();
  const commands: (string | number)[][] = [];
  if (update) {
    const entry = { ...update, updatedAt: new Date().toISOString() };
    commands.push(
      ["HSET", dayKey(today), memberId, JSON.stringify(entry)],
      ["EXPIREAT", dayKey(today), endOfDaySeconds(today)]
    );
  }
  commands.push(["HGETALL", dayKey(today)], ["HGETALL", MEMBERS_KEY]);

  const results = await runCommands(commands);
  const [updates, people] = results.slice(-2).map(parseHash);
  const members = people as Map<string, SavedMember>;

  const you = members.get(memberId);
  if (!you) {
    (await cookies()).delete(PASS_COOKIE);
    return signedOut();
  }

  const looks = looksOf(members);

  // Once a day: note that you're still around, and forget people who stopped using the board
  if (you.seen !== today) {
    const oldest = workDateInIndia(new Date(Date.now() - FORGET_AFTER_DAYS * 86_400_000));
    const gone = [...members].filter(([id, m]) => id !== memberId && !(m && m.seen >= oldest));
    gone.forEach(([id]) => members.delete(id));
    await runCommands([
      [
        "HSET",
        MEMBERS_KEY,
        memberId,
        JSON.stringify({ ...you, look: looks.get(memberId), seen: today }),
      ],
      ...(gone.length ? [["HDEL", MEMBERS_KEY, ...gone.map(([id]) => id)]] : []),
    ]);
  }

  return {
    status: "in",
    inviteCode: teamCode(), // Members only
    members: sortMembers(
      [...members].flatMap(([id, member]) => {
        if (!member) return [];
        const saved = updates.get(id) as { updatedAt?: unknown } | undefined;
        const parsed = parseBoardUpdate(saved);
        return {
          key: publicKey(id),
          name: cleanName(member.name),
          isYou: id === memberId,
          look: looks.get(id) ?? DEFAULT_LOOK,
          update: parsed && { ...parsed, updatedAt: String(saved?.updatedAt) },
        };
      })
    ),
  };
}

/** Returns the board, first sharing your status when one is given. */
export async function syncBoardAction(update: BoardUpdate | null): Promise<BoardResult> {
  if (!isBoardStoreEnabled()) return { status: "disabled" };
  const memberId = readPass((await cookies()).get(PASS_COOKIE)?.value);
  if (!memberId) return signedOut();

  return loadBoard(memberId, parseBoardUpdate(update)).catch(() => ({ status: "error" as const }));
}

/** `isAutomatic` is for joining without a click, which respects an earlier choice to leave. */
export async function joinBoardAction(
  input: { name?: string; code?: string; isAutomatic?: boolean; look?: SandLook | null },
  update: BoardUpdate | null
): Promise<JoinResult> {
  if (!isBoardStoreEnabled()) return { status: "disabled" };

  const store = await cookies();
  const typedName = cleanName(input.name);
  const typedCode = String(input.code ?? "").trim();
  let memberId: string;
  let name: string;

  if (typedCode) {
    const code = teamCode();
    if (!code || !isSameSecret(typedCode, code)) return { status: "wrong-code" };
    memberId = `manual-${randomUUID()}`;
    name = typedName;
  } else {
    // No code needed: Resource Management confirms who this is
    const saved = isResourceManagementEnabled() ? await getSavedCredentials() : null;
    if (!saved) return { status: "needs-sync" };
    memberId = syncedId(saved.employeeId);
    if (input.isAutomatic) {
      const left = await runCommands([["HGET", LEFT_KEY, memberId]]).catch(() => null);
      if (!left) return { status: "error" };
      if (left[0]) return signedOut();
    }
    const result = await fetchLiveAttendance(saved.token, saved.employeeId);
    if (result.status === "unauthorized") return { status: "sync-expired" };
    if (result.status === "error") return { status: "error" };
    name = cleanName(result.today?.employeeName) || typedName;
  }
  if (!name) return { status: "needs-name" };

  try {
    // Keep the colours they already have here, or give them some that nobody else has
    const [saved] = await runCommands([["HGETALL", MEMBERS_KEY]]);
    const members = parseHash(saved) as Map<string, SavedMember>;
    const look =
      parseLook(members.get(memberId)?.look) ??
      parseLook(input.look) ??
      pickFreeLook([...looksOf(members).values()]);
    const member = JSON.stringify({ name, seen: workDateInIndia(), look });
    await runCommands([
      ["HSET", MEMBERS_KEY, memberId, member],
      ["HDEL", LEFT_KEY, memberId],
    ]);
    store.set(PASS_COOKIE, createPass(memberId, PASS_MAX_AGE_SECONDS), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: PASS_MAX_AGE_SECONDS,
    });
    return await loadBoard(memberId, parseBoardUpdate(update));
  } catch {
    return { status: "error" };
  }
}

/** Saves the colours of your sand picture and returns the board. */
export async function saveLookAction(input: SandLook): Promise<BoardResult> {
  if (!isBoardStoreEnabled()) return { status: "disabled" };
  const memberId = readPass((await cookies()).get(PASS_COOKIE)?.value);
  if (!memberId) return signedOut();
  const look = parseLook(input);
  if (!look) return { status: "error" };

  try {
    const [saved] = await runCommands([["HGETALL", MEMBERS_KEY]]);
    const member = parseHash(saved).get(memberId) as SavedMember | undefined;
    if (member) {
      await runCommands([["HSET", MEMBERS_KEY, memberId, JSON.stringify({ ...member, look })]]);
    }
    return await loadBoard(memberId, null);
  } catch {
    return { status: "error" };
  }
}

/** Removes your name and today's status. False if the store couldn't be reached. */
export async function leaveBoardAction(): Promise<boolean> {
  const store = await cookies();
  const memberId = readPass(store.get(PASS_COOKIE)?.value);
  if (memberId) {
    try {
      await runCommands([
        ["HDEL", MEMBERS_KEY, memberId],
        ["HDEL", dayKey(workDateInIndia()), memberId],
        ...(memberId.startsWith(syncedId("")) ? [["HSET", LEFT_KEY, memberId, 1]] : []),
      ]);
    } catch {
      return false;
    }
  }
  store.delete(PASS_COOKIE);
  return true;
}
