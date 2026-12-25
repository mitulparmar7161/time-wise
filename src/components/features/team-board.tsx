"use client";

import { format } from "date-fns";
import { FormEvent, ReactNode, useEffect, useState } from "react";

import { NavButton } from "@/components/features/nav-button";
import { SandArt } from "@/components/features/sand-art";
import { SidePanel } from "@/components/features/side-panel";
import { Button } from "@/components/ui/button";
import { Icons } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { useTeamBoard } from "@/hooks/use-team-board";
import { formatClock } from "@/lib/day-timeline";
import { BoardMember, BoardState, describeUpdate } from "@/lib/team-board";
import { cn } from "@/lib/utils";

type Board = ReturnType<typeof useTeamBoard>;

const STATES: Record<BoardState, { label: string; dot: string }> = {
  working: { label: "Working", dot: "bg-green-500" },
  break: { label: "On a break", dot: "bg-amber-500" },
  done: { label: "Finished for today", dot: "bg-sand" },
  none: { label: "No update today", dot: "bg-muted-foreground/50" },
};

const JOIN_ERRORS: Record<string, string> = {
  "needs-name": "Enter your name so your team can recognise you.",
  "wrong-code": "That code isn't right. Check it with whoever shared it.",
  "needs-sync": "Connect attendance sync first, then join.",
  "sync-expired": "Your attendance sync ran out. Reconnect it, then join.",
  error: "Couldn't reach the team board. Try again in a minute.",
  disabled: "The team board is turned off.",
};

function MemberRow({
  member,
  now,
  children,
}: {
  member: BoardMember;
  now: Date;
  children?: ReactNode;
}) {
  const { state, doneBy, isStale } = describeUpdate(member.update, now);
  const { label, dot } = STATES[state];
  const isActive = state === "working" || state === "break";
  const updatedAt = member.update && format(new Date(member.update.updatedAt), "h:mm a");

  return (
    <li className="flex w-full min-w-0 items-center gap-3 border-b py-2 text-sm leading-[1.15rem] last:border-b-0 lg:short:py-1.5">
      <span aria-hidden className={cn("h-2.5 w-2.5 flex-none rounded-full", dot)} />
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline justify-between gap-3">
          <span className="truncate font-medium">{member.isYou ? "You" : member.name}</span>
          {isStale && (
            <span className="flex-none text-xs text-muted-foreground">as of {updatedAt}</span>
          )}
        </p>
        <p className="truncate text-muted-foreground">
          {label}
          {isActive && doneBy && `, finishes ${format(doneBy, "h:mm a")}`}
        </p>
      </div>
      {children}
    </li>
  );
}

const INVITE_PREFIX = "#join=";

/** The code is in the part after #, which browsers don't send to servers or other sites. */
function InviteLink({ code }: { code: string }) {
  const [isCopied, setIsCopied] = useState(false);
  const link = `${window.location.origin}/${INVITE_PREFIX}${encodeURIComponent(code)}`;
  const isLocal = window.location.hostname === "localhost";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    } catch {
      // Copying can be blocked. The link is selectable in the field.
    }
  };

  return (
    <div className="space-y-1.5">
      <Label htmlFor="board-invite">Invite link</Label>
      <div className="flex gap-2">
        <Input id="board-invite" readOnly value={link} onFocus={(e) => e.target.select()} />
        <Button type="button" className="flex-none" onClick={handleCopy}>
          {isCopied ? "Copied" : "Copy invite link"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {isLocal
          ? "This one only works on your computer. Copy it from the live site to invite others."
          : "Anyone with this link can join and see the board, so only send it to your team."}
      </p>
    </div>
  );
}

/** The code from an invite link, taken out of the address bar once it's read. */
export function useInviteCode() {
  const [code, setCode] = useState("");
  useEffect(() => {
    const readInvite = () => {
      const { hash, pathname, search } = window.location;
      if (!hash.startsWith(INVITE_PREFIX)) return;
      try {
        setCode(decodeURIComponent(hash.slice(INVITE_PREFIX.length)));
      } catch {
        setCode("");
      }
      window.history.replaceState(null, "", pathname + search);
    };
    readInvite();
    window.addEventListener("hashchange", readInvite);
    return () => window.removeEventListener("hashchange", readInvite);
  }, []);
  return code;
}

/** Header button. Hidden when the board isn't set up. */
export function TeamBoardButton({ board, onClick }: { board: Board; onClick: () => void }) {
  if (board.status === "loading" || board.status === "disabled") return null;
  const label = board.status === "out" ? "Join team board" : "Team board";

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
    setState((await board.leave()) ? "idle" : "failed");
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
          : "Everyone on it can see your name, whether you're working or on a break, your finish time and your colours. Leave now or at any time from Team board."}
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
  if (board.members.length === 0) return null;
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
        <h3 className="font-semibold">
          {board.status === "error" ? "Your team, offline" : "Your team"}
        </h3>
        <button type="button" onClick={onOpen} className={LINK}>
          {!isAlone
            ? `See all ${board.members.length}`
            : board.inviteCode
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

export function TeamBoardDialog({
  board,
  now,
  isSyncLinked,
  invitedCode,
  open,
  onOpenChange,
}: {
  board: Board;
  now: Date;
  isSyncLinked: boolean;
  invitedCode: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [needsName, setNeedsName] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isBadInvite, setIsBadInvite] = useState(false);
  useEffect(() => setIsBadInvite(false), [invitedCode]);

  const isJoined = board.status === "in" || board.status === "error";
  const canJoin = isSyncLinked || board.acceptsCode;
  const isInvited = Boolean(invitedCode) && !isBadInvite;
  const joinCode = isInvited ? invitedCode : code;

  const handleOpenChange = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setCode("");
      setNeedsName(false);
      setError(null);
    }
  };

  const handleJoin = async (event: FormEvent) => {
    event.preventDefault();
    setIsBusy(true);
    setError(null);
    const result = await board.join({ name, code: isSyncLinked ? "" : joinCode });
    setIsBusy(false);

    if (result === "in") {
      handleOpenChange(false);
      return;
    }
    if (result === "needs-name") setNeedsName(true);
    if (result === "wrong-code" && isInvited) {
      setIsBadInvite(true);
      setError("This invite link no longer works. Ask for a new one, or enter the team code.");
      return;
    }
    setError(JOIN_ERRORS[result]);
  };

  const handleLeave = async () => {
    setIsBusy(true);
    setError(null);
    const hasLeft = await board.leave();
    setIsBusy(false);
    if (!hasLeft) setError("Couldn't remove you just now. Try again in a minute.");
  };

  return (
    <SidePanel
      open={open}
      onOpenChange={handleOpenChange}
      title="Team board"
      description={
        isJoined
          ? "Each person updates while they have TimeWise open."
          : "See who's working, who's on a break and when everyone finishes."
      }
    >
      {isJoined ? (
        <div className="space-y-4 text-sm">
          {board.status === "error" && (
            <p role="alert" className="text-amber-700 dark:text-amber-400">
              The last refresh failed, so this may be out of date.
            </p>
          )}
          <ul className="border-t">
            {board.members.map((member) => {
              const isHidden = board.hidden.includes(member.key);
              return (
                <MemberRow key={member.key} member={member} now={now}>
                  {!member.isYou && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="ml-auto h-7 w-7 flex-none"
                      aria-label={`Show ${member.name} on your dashboard`}
                      aria-pressed={!isHidden}
                      onClick={() => board.toggleHidden(member.key)}
                    >
                      {isHidden ? <Icons.EyeOff className="opacity-50" /> : <Icons.Eye />}
                    </Button>
                  )}
                </MemberRow>
              );
            })}
          </ul>
          {board.members.length > 1 && (
            <p className="text-xs text-muted-foreground">
              Use the eye to choose who shows on your dashboard. Only you see this change.
            </p>
          )}
          {board.inviteCode && <InviteLink code={board.inviteCode} />}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <Button variant="outline" onClick={handleLeave} disabled={isBusy}>
            Leave the board
          </Button>
        </div>
      ) : (
        <form onSubmit={handleJoin} className="space-y-4 text-sm">
          <p className="text-muted-foreground">
            Everyone on the board will see your name, whether you&apos;re working or on a break,
            your finish time, when that last updated, and your colours. Your punch list and sign-in
            token stay private. Your status is deleted at the end of each day, and you can leave at
            any time.
          </p>
          {isInvited && !isSyncLinked && board.acceptsCode && (
            <p>You&apos;ve been invited. Enter your name to join.</p>
          )}
          {isSyncLinked && <p>Your attendance sync confirms who you are, so no code is needed.</p>}
          {!canJoin && <p>To join, connect attendance sync first.</p>}
          {canJoin && (!isSyncLinked || needsName) && (
            <div className="space-y-1.5">
              <Label htmlFor="board-name">Your name</Label>
              <Input
                id="board-name"
                autoComplete="name"
                maxLength={40}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}
          {canJoin && !isSyncLinked && !isInvited && (
            <div className="space-y-1.5">
              <Label htmlFor="board-code">Team code</Label>
              <Input
                id="board-code"
                autoComplete="off"
                spellCheck={false}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {canJoin && (
            <Button
              type="submit"
              disabled={isBusy || (!isSyncLinked && (!name.trim() || !joinCode.trim()))}
            >
              {isBusy ? "Joining..." : "Join the board"}
            </Button>
          )}
        </form>
      )}
    </SidePanel>
  );
}
