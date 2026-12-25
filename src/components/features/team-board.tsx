"use client";

import { format } from "date-fns";
import { useState } from "react";

import { NavButton } from "@/components/features/nav-button";
import { SandArt } from "@/components/features/sand-art";
import { Button } from "@/components/ui/button";
import type { useTeamBoard } from "@/hooks/use-team-board";
import { formatClock } from "@/lib/day-timeline";
import { BoardMember, BoardState, describeUpdate, EVERYONE } from "@/lib/team-board";
import { cn } from "@/lib/utils";

export type Board = ReturnType<typeof useTeamBoard>;

export const STATES: Record<BoardState, { label: string; dot: string }> = {
  working: { label: "Working", dot: "bg-green-500" },
  break: { label: "On a break", dot: "bg-amber-500" },
  done: { label: "Finished for today", dot: "bg-sand" },
  none: { label: "No update today", dot: "bg-muted-foreground/50" },
};

/** Header button. Hidden when the board isn't set up. */
export function TeamBoardButton({ board, onClick }: { board: Board; onClick: () => void }) {
  if (board.status === "loading" || board.status === "disabled") return null;
  const label = board.status === "out" ? "Create a team" : "Team board";

  return (
    <NavButton
      aria-label={label}
      data-tour={board.status === "out" ? "team-join" : "team-board"}
      onClick={onClick}
    >
      <span className="sm:hidden">Team</span>
      <span className="hidden sm:inline">{label}</span>
    </NavButton>
  );
}

/** Shown after someone is added automatically, until they answer it. */
export function TeamBoardNotice({ board }: { board: Board }) {
  const [state, setState] = useState<"idle" | "leaving" | "failed">("idle");
  if (!board.showsNotice) return null;

  const handleLeave = async () => {
    setState("leaving");
    setState((await board.leave(EVERYONE.id)) ? "idle" : "failed");
  };

  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-3 z-40 space-y-3 rounded-xl border bg-popover p-4 text-sm shadow-lg sm:left-auto sm:w-96"
    >
      <p className="font-semibold">You&apos;re on the team board</p>
      <p className="text-muted-foreground">
        {state === "failed"
          ? "Couldn't remove you just now. Try again in a minute."
          : "You were added to Everyone on sync. Everyone on it can see your name, whether you're working or on a break, your finish time and your colours. Leave now or at any time from Team board."}
      </p>
      <div className="flex gap-2">
        <Button size="sm" className="flex-1" onClick={board.dismissNotice}>
          Got it
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="flex-1"
          onClick={handleLeave}
          disabled={state === "leaving"}
        >
          Leave
        </Button>
      </div>
    </div>
  );
}

const LINK =
  "rounded font-medium underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-2 focus-visible:ring-ring";

const STATE_ORDER: BoardState[] = ["working", "break", "done", "none"];

/** Your team's sand pictures and clocks for the dashboard, soonest to finish first. */
export function TeamClocks({
  board,
  now,
  onOpen,
}: {
  board: Board;
  now: Date;
  onOpen: () => void;
}) {
  if (!board.team) return null;
  const clocks = board.members
    .filter((member) => !member.isYou && !board.hidden.includes(member.key))
    .map((member) => ({ member, ...describeUpdate(member.update, now) }))
    .sort(
      (a, b) =>
        STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) ||
        (a.doneBy?.getTime() ?? 0) - (b.doneBy?.getTime() ?? 0)
    );
  const isAlone = board.members.length === 1;

  return (
    <section aria-label="Team clocks" data-tour="team" className="text-sm">
      <div className="flex items-baseline justify-between gap-3 pb-2.5 leading-[1.125rem]">
        <h3 className="truncate font-semibold" title={board.team.name}>
          {board.team.name}
          {board.status === "error" && ", offline"}
        </h3>
        <button type="button" onClick={onOpen} className={cn(LINK, "flex-none")}>
          {!isAlone
            ? `See all ${board.members.length}`
            : board.team.inviteCode
              ? "Invite people"
              : "Open"}
        </button>
      </div>
      {clocks.length > 0 ? (
        <ul className="clock-rows">
          {clocks.map(({ member, state, doneBy, isStale }) => (
            <TeamClock
              key={member.key}
              member={member}
              state={state}
              doneBy={doneBy}
              now={now}
              staleSince={isStale && member.update ? new Date(member.update.updatedAt) : null}
            />
          ))}
        </ul>
      ) : (
        <p className="leading-snug text-muted-foreground">
          {isAlone
            ? "Only you so far. When teammates join, their sand and clocks show here."
            : "You've hidden everyone. Open the board to choose who you see."}
        </p>
      )}
    </section>
  );
}

/** Everyone's sand is on this scale, because the board only knows when they finish. */
const FULL_DAY_MS = 495 * 60_000;

function TeamClock({
  member,
  state,
  doneBy,
  now,
  staleSince,
}: {
  member: BoardMember;
  state: BoardState;
  doneBy: Date | null;
  now: Date;
  /** Set when they haven't had TimeWise open for a while, so this may be out of date. */
  staleSince: Date | null;
}) {
  const leftMs = doneBy ? Math.max(0, doneBy.getTime() - now.getTime()) : FULL_DAY_MS;
  const isActive = state === "working" || state === "break";
  const clock = isActive ? formatClock(leftMs) : state === "done" ? "Done" : "No update";
  const note = staleSince
    ? `As of ${format(staleSince, "h:mm a")}`
    : state === "break"
      ? "On a break"
      : state === "working" && doneBy
        ? `Until ${format(doneBy, "h:mm a")}`
        : state === "done" && doneBy
          ? `At ${format(doneBy, "h:mm a")}`
          : "Today";

  return (
    // Positioned, so the hidden words of a clock that doesn't fit are cut off with it
    <li className="clock-row relative min-w-0 leading-tight">
      <SandArt
        name={member.name}
        seed={member.key}
        look={member.look}
        progress={state === "done" ? 1 : 1 - leftMs / FULL_DAY_MS}
        className={cn("clock-art", state === "none" && "opacity-50")}
      />
      <div className="min-w-0">
        <p className="clock-name truncate font-medium" title={member.name}>
          {member.name}
        </p>
        <p
          className={cn(
            "clock-time flex items-center gap-1.5 whitespace-nowrap font-semibold tabular-nums",
            (state !== "working" || staleSince) && "text-muted-foreground"
          )}
        >
          <span
            role="img"
            aria-label={STATES[state].label}
            title={STATES[state].label}
            className={cn("h-2 w-2 flex-none rounded-full", STATES[state].dot)}
          />
          {clock}
          {isActive && <span className="sr-only"> left</span>}
        </p>
        <p className="truncate text-xs leading-tight text-muted-foreground">{note}</p>
      </div>
    </li>
  );
}
