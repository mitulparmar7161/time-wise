import { workDateInIndia } from "@/lib/attendance";
import type { SandLook } from "@/lib/sand-look";

/** Everything a person shares with the board, besides their name. */
export interface BoardUpdate {
  /** When the day completes, not counting a break still in progress. */
  doneBy: string;
  breakSince: string | null;
  source: "sync" | "manual";
}

export interface BoardMember {
  /** Stable, but says nothing about who it is. */
  key: string;
  name: string;
  isYou: boolean;
  look: SandLook;
  update: (BoardUpdate & { updatedAt: string }) | null;
}

export interface BoardTeam {
  id: string;
  name: string;
}

/** Open to anyone with attendance sync who chooses to join. It has no owner and no invite link. */
export const EVERYONE: BoardTeam = { id: "synced", name: "Everyone on sync" };

export type BoardState = "working" | "break" | "done" | "none";

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_MS = 20 * 60 * 1000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Null when there is nothing to share for today. */
export function toBoardUpdate(
  session: {
    startTime: string;
    totalBreakMs: number;
    isOnBreak: boolean;
    breakStartTime: string | null;
  },
  requiredMinutes: number,
  source: BoardUpdate["source"],
  now = new Date()
): BoardUpdate | null {
  const start = new Date(session.startTime);
  if (isNaN(start.getTime()) || workDateInIndia(start) !== workDateInIndia(now)) return null;

  const doneBy = start.getTime() + requiredMinutes * 60_000 + (session.totalBreakMs || 0);
  return {
    doneBy: new Date(doneBy).toISOString(),
    breakSince: session.isOnBreak ? session.breakStartTime : null,
    source,
  };
}

/** Checks an update that came from a browser or from storage. */
export function parseBoardUpdate(value: unknown, now = new Date()): BoardUpdate | null {
  if (!isRecord(value)) return null;

  const toIso = (input: unknown) => {
    const time = typeof input === "string" ? Date.parse(input) : NaN;
    return Math.abs(time - now.getTime()) < 2 * DAY_MS ? new Date(time).toISOString() : null;
  };
  const doneBy = toIso(value.doneBy);
  if (!doneBy) return null;

  return {
    doneBy,
    breakSince: toIso(value.breakSince),
    source: value.source === "sync" ? "sync" : "manual",
  };
}

/** What a card shows right now. `doneBy` moves later while a break is running. */
export function describeUpdate(
  update: BoardMember["update"],
  now: Date
): { state: BoardState; doneBy: Date | null; isStale: boolean } {
  if (!update) return { state: "none", doneBy: null, isStale: false };

  const doneBy = Date.parse(update.doneBy);
  const isStale = now.getTime() - Date.parse(update.updatedAt) > STALE_MS;

  if (update.breakSince) {
    const breakSince = Date.parse(update.breakSince);
    // Leaving after the required hours is the end of the day, not a break
    if (breakSince >= doneBy) return { state: "done", doneBy: new Date(doneBy), isStale };
    const breakMs = Math.max(0, now.getTime() - breakSince);
    return { state: "break", doneBy: new Date(doneBy + breakMs), isStale };
  }

  return {
    state: now.getTime() >= doneBy ? "done" : "working",
    doneBy: new Date(doneBy),
    isStale,
  };
}

const TEAM_ID_LENGTH = 12;

/** An invite code is a team's id followed by its secret. Also finds the code in a pasted link. */
export function parseInviteCode(input: unknown): { teamId: string; secret: string } | null {
  const text = String(input ?? "").slice(0, 500);
  const code = /(?<![0-9a-z])[0-9a-f]{32}(?![0-9a-z])/i.exec(text)?.[0].toLowerCase();
  return code
    ? { teamId: code.slice(0, TEAM_ID_LENGTH), secret: code.slice(TEAM_ID_LENGTH) }
    : null;
}

export const cleanName = (input: unknown) =>
  String(input ?? "")
    .replace(/[\p{C}\s]+/gu, " ")
    .trim()
    .slice(0, 40);

/** You first, then people with an update today, then everyone else, each by name. */
export const sortMembers = (members: BoardMember[]) =>
  [...members].sort(
    (a, b) =>
      Number(b.isYou) - Number(a.isYou) ||
      Number(Boolean(b.update)) - Number(Boolean(a.update)) ||
      a.name.localeCompare(b.name)
  );
