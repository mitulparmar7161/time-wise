"use client";

import { format } from "date-fns";

import { FeatureButton } from "@/components/features/header-buttons";
import { Icons } from "@/components/ui/icons";
import type { useTeamBoard } from "@/hooks/use-team-board";
import { formatClock } from "@/lib/day-timeline";
import type { SandLook } from "@/lib/sand-look";
import { BoardState, describeUpdate } from "@/lib/team-board";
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
  const isOut = board.status === "out";
  return (
    <FeatureButton
      icon={Icons.Users}
      label={isOut ? "Create or join a team" : "Team board"}
      shortLabel={isOut ? "Join a team" : "Team"}
      tone={isOut ? "strong" : "plain"}
      data-tour={isOut ? "team-join" : "team-board"}
      onClick={onClick}
    />
  );
}

const LINK =
  "rounded font-medium underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-2 focus-visible:ring-ring";

const STATE_ORDER: BoardState[] = ["working", "break", "done", "none"];

export interface Teammate {
  key: string;
  name: string;
  look: SandLook;
  state: BoardState;
  doneBy: Date | null;
  /** How much of their sand has fallen, 0 to 1. */
  progress: number;
  /** For example "02:10:33", "Done" or "No update". */
  clock: string;
  /** For example "Until 6:09 PM". */
  note: string;
  /** They haven't had TimeWise open for a while, so this may be out of date. */
  isStale: boolean;
}

/** Everyone's sand is on this scale, because the board only knows when they finish. */
const FULL_DAY_MS = 495 * 60_000;

/** The teammates you chose to see, soonest to finish first. */
export function getTeammates(board: Board, now: Date): Teammate[] {
  return board.members
    .filter((member) => !member.isYou && !board.hidden.includes(member.key))
    .map(({ key, name, look, update }) => {
      const { state, doneBy, isStale } = describeUpdate(update, now);
      const leftMs = doneBy ? Math.max(0, doneBy.getTime() - now.getTime()) : FULL_DAY_MS;
      const at = doneBy && format(doneBy, "h:mm a");
      const [clock, note] =
        state === "none"
          ? ["No update", "Today"]
          : state === "done"
            ? ["Done", `At ${at}`]
            : [formatClock(leftMs), state === "break" ? "On a break" : `Until ${at}`];
      return {
        key,
        name,
        look,
        state,
        doneBy,
        progress: state === "done" ? 1 : Math.max(0, 1 - leftMs / FULL_DAY_MS),
        clock,
        note: isStale && update ? `As of ${format(new Date(update.updatedAt), "h:mm a")}` : note,
        isStale,
      };
    })
    .sort(
      (a, b) =>
        STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) ||
        (a.doneBy?.getTime() ?? 0) - (b.doneBy?.getTime() ?? 0)
    );
}

/** Your team's clocks for the dashboard. Choosing one brings their sand clock to the front. */
export function TeamClocks({
  board,
  teammates,
  viewedKey,
  onView,
  onOpen,
}: {
  board: Board;
  teammates: Teammate[];
  viewedKey: string | null;
  onView: (key: string | null) => void;
  onOpen: () => void;
}) {
  if (!board.team) return null;
  const isAlone = board.members.length === 1;

  return (
    <section
      aria-label="Team clocks"
      data-tour="team"
      className="text-sm lg:min-h-0 lg:flex-1 lg:[container-type:size]"
    >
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
      {teammates.length > 0 ? (
        <ul className="clock-rows">
          {teammates.map((teammate) => (
            <li key={teammate.key} className="min-w-0">
              <TeamClock
                teammate={teammate}
                isViewed={teammate.key === viewedKey}
                onView={() => onView(teammate.key === viewedKey ? null : teammate.key)}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="leading-snug text-muted-foreground">
          {isAlone
            ? "Only you so far. When teammates join, their sand clocks stand behind yours."
            : "You've hidden everyone. Open the board to choose who you see."}
        </p>
      )}
    </section>
  );
}

function TeamClock({
  teammate: { name, look, state, progress, clock, note, isStale },
  isViewed,
  onView,
}: {
  teammate: Teammate;
  isViewed: boolean;
  onView: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={isViewed}
      title={isViewed ? "Back to your clock" : `Bring ${name}'s clock to the front`}
      onClick={onView}
      className={cn(
        "flex h-full w-full items-center gap-2 rounded-lg px-1.5 text-left leading-tight outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        isViewed && "bg-muted"
      )}
    >
      <span
        aria-hidden
        data-frame={look.frame ?? "auto"}
        className={cn(
          "h-8 w-8 flex-none rounded-full border-[3px] border-[--frame] outline outline-1 outline-[--frame-edge]",
          state === "none" && "opacity-50"
        )}
        style={{
          background: `linear-gradient(to top, ${look.color} ${Math.round(8 + progress * 84)}%, #f4f4ee 0)`,
        }}
      />
      <span className="min-w-0">
        <span className="block truncate font-medium">{name}</span>
        <span
          className={cn(
            "flex items-center gap-1.5 whitespace-nowrap font-semibold tabular-nums",
            (state !== "working" || isStale) && "text-muted-foreground"
          )}
        >
          <span
            role="img"
            aria-label={STATES[state].label}
            title={STATES[state].label}
            className={cn("h-2 w-2 flex-none rounded-full", STATES[state].dot)}
          />
          {clock}
          {(state === "working" || state === "break") && <span className="sr-only"> left</span>}
        </span>
        <span className="block truncate text-xs leading-tight text-muted-foreground">{note}</span>
      </span>
    </button>
  );
}
