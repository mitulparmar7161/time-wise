"use server";

import { randomUUID } from "node:crypto";

import { cookies, headers } from "next/headers";

import { parseLook, SandLook } from "@/lib/sand-look";
import { BoardTeam, BoardUpdate, cleanName, EVERYONE, parseBoardUpdate } from "@/lib/team-board";
import { createPass, isBoardStoreEnabled, readPass } from "@/services/board-store";
import {
  fetchLiveAttendance,
  getSavedCredentials,
  isResourceManagementEnabled,
} from "@/services/resource-management";
import {
  addMember,
  createTeam,
  findInvitedTeam,
  getPerson,
  isSyncedId,
  loadBoard,
  LoadedBoard,
  MAX_MEMBERS,
  MAX_TEAMS,
  mayCreateTeam,
  removeMember,
  removePerson,
  renewInvite,
  saveLook,
  syncedId,
} from "@/services/teams";

const PASS_COOKIE = "board_pass";
// Renewed on the first visit of each day
const PASS_MAX_AGE_SECONDS = 60 * 60 * 24 * 90;

export type BoardResult =
  | { status: "disabled" | "error" | "out" }
  | ({ status: "in"; canJoinEveryone: boolean } & LoadedBoard);

export type JoinRequest =
  /** The team for people with attendance sync. */
  { kind: "everyone" } | { kind: "invite"; code: string } | { kind: "create"; teamName: string };

export type JoinResult =
  | BoardResult
  | {
      status:
        | "needs-name"
        | "needs-team-name"
        | "wrong-code"
        | "needs-sync"
        | "sync-expired"
        | "team-full"
        | "too-many-teams";
    };

const readMemberId = async () => readPass((await cookies()).get(PASS_COOKIE)?.value);

async function savePass(memberId: string) {
  (await cookies()).set(PASS_COOKIE, createPass(memberId, PASS_MAX_AGE_SECONDS), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: PASS_MAX_AGE_SECONDS,
  });
}

async function showBoard(
  memberId: string,
  teamId: string | null,
  update: BoardUpdate | null = null
): Promise<BoardResult> {
  const loaded = await loadBoard(memberId, teamId, update);
  if (!loaded) {
    (await cookies()).delete(PASS_COOKIE);
    return { status: "out" };
  }
  if (loaded.isFirstToday) await savePass(memberId);
  return {
    status: "in",
    ...loaded.board,
    canJoinEveryone:
      isSyncedId(memberId) &&
      isResourceManagementEnabled() &&
      !loaded.board.teams.some(({ id }) => id === EVERYONE.id),
  };
}

/** Runs something for the person this browser belongs to, and reports trouble as a status. */
async function asMember(run: (memberId: string) => Promise<BoardResult>): Promise<BoardResult> {
  if (!isBoardStoreEnabled()) return { status: "disabled" };
  const memberId = await readMemberId();
  if (!memberId) return { status: "out" };
  return run(memberId).catch(() => ({ status: "error" as const }));
}

/** Returns one of your teams, first sharing your status when one is given. */
export async function syncBoardAction(
  teamId: string | null,
  update: BoardUpdate | null
): Promise<BoardResult> {
  return asMember((memberId) => showBoard(memberId, teamId, parseBoardUpdate(update)));
}

/** Who this browser belongs to: someone the board knows, a synced employee, or someone new. */
async function identify(
  needsSync: boolean
): Promise<
  { memberId: string; name: string } | { status: "error" | "needs-sync" | "sync-expired" }
> {
  const memberId = await readMemberId();
  if (memberId && (!needsSync || isSyncedId(memberId))) return { memberId, name: "" };

  const saved = isResourceManagementEnabled() ? await getSavedCredentials() : null;
  if (saved) {
    // Resource Management confirms who this is
    const result = await fetchLiveAttendance(saved.token, saved.employeeId);
    if (result.status === "error") return { status: "error" };
    if (result.status !== "unauthorized") {
      return {
        memberId: syncedId(saved.employeeId),
        name: cleanName(result.today?.employeeName),
      };
    }
  }
  if (needsSync) return { status: saved ? "sync-expired" : "needs-sync" };
  return { memberId: `manual-${randomUUID()}`, name: "" };
}

export async function joinTeamAction(
  request: JoinRequest,
  input: { name?: string; look?: SandLook | null },
  update: BoardUpdate | null
): Promise<JoinResult> {
  if (!isBoardStoreEnabled()) return { status: "disabled" };
  try {
    const isEveryone = request.kind === "everyone";
    // Tabs opened before this changed still try to add people without asking
    if (isEveryone && "isAutomatic" in request) return { status: "out" };
    const teamName = request.kind === "create" ? cleanName(request.teamName) : "";
    if (request.kind === "create" && !teamName) return { status: "needs-team-name" };

    const you = await identify(isEveryone);
    if ("status" in you) return you;
    const { memberId } = you;
    const { person, teamIds } = await getPerson(memberId);
    const status = parseBoardUpdate(update);

    const name = you.name || cleanName(person?.name) || cleanName(input.name);
    if (!name) return { status: "needs-name" };

    let team: BoardTeam = EVERYONE;
    if (request.kind === "invite") {
      const invited = await findInvitedTeam(request.code);
      if (!invited) return { status: "wrong-code" };
      const isNew = !invited.memberIds.includes(memberId);
      if (isNew && invited.memberIds.length >= MAX_MEMBERS) return { status: "team-full" };
      if (isNew && teamIds.length >= MAX_TEAMS) return { status: "too-many-teams" };
      team = invited;
    } else if (request.kind === "create") {
      const address = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "";
      if (teamIds.length >= MAX_TEAMS || !(await mayCreateTeam(address))) {
        return { status: "too-many-teams" };
      }
      team = await createTeam(teamName, memberId);
    }

    await addMember(memberId, team, {
      name,
      look: parseLook(person?.look) ?? parseLook(input.look),
    });
    await savePass(memberId);
    return await showBoard(memberId, team.id, status);
  } catch {
    return { status: "error" };
  }
}

/** For someone synced in a new browser: brings back the teams they're in. Never joins one. */
export async function restoreTeamsAction(update: BoardUpdate | null): Promise<BoardResult> {
  if (!isBoardStoreEnabled()) return { status: "disabled" };
  try {
    const you = await identify(true);
    if ("status" in you || !(await getPerson(you.memberId)).teamIds.length) {
      return { status: "out" };
    }
    await savePass(you.memberId);
    return await showBoard(you.memberId, null, parseBoardUpdate(update));
  } catch {
    return { status: "error" };
  }
}

/** Saves the colours of your sand picture and returns the board. */
export async function saveLookAction(teamId: string | null, input: SandLook): Promise<BoardResult> {
  const look = parseLook(input);
  if (!look) return { status: "error" };
  return asMember(async (memberId) => {
    await saveLook(memberId, look);
    return showBoard(memberId, teamId);
  });
}

/** Takes you out of a team and returns another one you're in, if any. */
export async function leaveTeamAction(teamId: string): Promise<BoardResult> {
  return asMember(async (memberId) => {
    await removeMember(memberId, String(teamId));
    return showBoard(memberId, null);
  });
}

/** For the owner. Removing someone also makes a new invite link. */
export async function removePersonAction(teamId: string, key: string): Promise<BoardResult> {
  return asMember(async (memberId) =>
    (await removePerson(String(teamId), memberId, String(key)))
      ? showBoard(memberId, teamId)
      : { status: "error" }
  );
}

/** For the owner. The old link stops working, and people who already joined stay. */
export async function renewInviteAction(teamId: string): Promise<BoardResult> {
  return asMember(async (memberId) =>
    (await renewInvite(String(teamId), memberId))
      ? showBoard(memberId, teamId)
      : { status: "error" }
  );
}
