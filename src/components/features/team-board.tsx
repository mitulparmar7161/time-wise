"use client";

import { format } from "date-fns";
import { FormEvent, ReactNode, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icons } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { useTeamBoard } from "@/hooks/use-team-board";
import { BoardMember, BoardState, describeUpdate } from "@/lib/team-board";
import { cn } from "@/lib/utils";

type Board = ReturnType<typeof useTeamBoard>;

const STATES: Record<BoardState, { label: string; dot: string; avatar: string }> = {
  working: {
    label: "Working",
    dot: "bg-green-500",
    avatar: "border-green-500/60 bg-green-500/10",
  },
  break: { label: "On break", dot: "bg-amber-500", avatar: "border-amber-500/60 bg-amber-500/10" },
  done: { label: "Day complete", dot: "bg-primary", avatar: "border-primary/60 bg-primary/10" },
  none: { label: "No update today", dot: "bg-muted-foreground/50", avatar: "border-dashed" },
};

const JOIN_ERRORS: Record<string, string> = {
  "needs-name": "Enter your name so your team can recognise you.",
  "wrong-code": "That code isn't right. Check it with whoever shared it.",
  "needs-sync": "Connect attendance sync first, then join.",
  "sync-expired": "Your attendance sync ran out. Reconnect it, then join.",
  error: "Couldn't reach the team board. Try again in a minute.",
  disabled: "The team board is turned off.",
};

const initials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .map((word) => Array.from(word)[0])
    .filter((_, i, all) => i === 0 || i === all.length - 1)
    .join("")
    .toUpperCase();

function MemberCard({
  member,
  now,
  className,
  children,
}: {
  member: BoardMember;
  now: Date;
  className?: string;
  children?: ReactNode;
}) {
  const { state, doneBy, isStale } = describeUpdate(member.update, now);
  const { label, dot, avatar } = STATES[state];
  const showsDoneBy = doneBy && (state === "working" || state === "break");
  const updatedAt = member.update && format(new Date(member.update.updatedAt), "h:mm a");

  return (
    <li
      className={cn(
        "flex min-w-0 items-center gap-2.5 rounded-lg border bg-card px-3 py-1 shadow-sm",
        className
      )}
    >
      <span
        aria-hidden
        className={cn(
          "flex h-7 w-7 flex-none items-center justify-center rounded-full border text-[10px] font-bold",
          avatar
        )}
      >
        {initials(member.name)}
      </span>
      <div className="min-w-0 text-xs leading-4">
        <p className="max-w-52 truncate text-sm font-semibold leading-4">
          {member.isYou ? "You" : member.name}
        </p>
        <p className="flex items-center gap-1.5 whitespace-nowrap text-muted-foreground">
          <span className={cn("h-1.5 w-1.5 flex-none rounded-full", dot)} />
          {label}
          {showsDoneBy && ` · done by ${format(doneBy, "h:mm a")}`}
          {/* Taller screens show the time on its own line */}
          {isStale && <span className="lg:tall:hidden">(as of {updatedAt})</span>}
        </p>
        {member.update && (
          <p className="hidden whitespace-nowrap text-muted-foreground/80 lg:tall:block">
            {member.update.source === "sync" ? "Synced" : "Manual"} · {updatedAt}
          </p>
        )}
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
    <Button variant="outline" size="sm" aria-label={label} onClick={onClick}>
      <Icons.Users />
      <span className="hidden sm:inline">{label}</span>
    </Button>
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
      className="fixed inset-x-3 bottom-3 z-40 space-y-3 rounded-lg border bg-card p-4 text-sm shadow-lg sm:left-auto sm:w-96"
    >
      <p className="font-semibold">You&apos;re on the team board</p>
      <p className="text-muted-foreground">
        {state === "failed"
          ? "Couldn't remove you just now. Try again in a minute."
          : "Everyone on it can see your name, whether you're working or on a break, and your finish time. Leave now or at any time from Team board."}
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

/** The row on the dashboard. Very short windows only have the header button. */
export function TeamBoardRow({
  board,
  now,
  onOpen,
}: {
  board: Board;
  now: Date;
  onOpen: () => void;
}) {
  if (board.members.length === 0) return null;
  const shown = board.members.filter(
    (member) => member.isYou || !board.hidden.includes(member.key)
  );

  return (
    <section
      aria-label="Team board"
      className="flex w-full flex-none items-stretch gap-2 lg:cramped:hidden"
    >
      <Button
        variant="ghost"
        className="h-auto flex-none flex-col gap-0 px-2 py-1 text-xs leading-4 text-muted-foreground"
        onClick={onOpen}
      >
        <span className="font-semibold uppercase tracking-wide">Team</span>
        <span>{board.status === "error" ? "Offline" : `See all ${board.members.length}`}</span>
      </Button>
      <ul className="flex min-w-0 flex-1 gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {shown.map((member) => (
          <MemberCard key={member.key} member={member} now={now} className="flex-none" />
        ))}
      </ul>
    </section>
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
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-1rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-lg sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-headline">Team board</DialogTitle>
          <DialogDescription>
            {isJoined
              ? "Each card updates while that person has TimeWise open."
              : "See who's working, who's on a break and when everyone finishes."}
          </DialogDescription>
        </DialogHeader>

        {isJoined ? (
          <div className="space-y-4 text-sm">
            {board.status === "error" && (
              <p role="alert" className="text-amber-600">
                The last refresh failed, so this may be out of date.
              </p>
            )}
            <ul className="max-h-72 space-y-2 overflow-y-auto">
              {board.members.map((member) => {
                const isHidden = board.hidden.includes(member.key);
                return (
                  <MemberCard key={member.key} member={member} now={now}>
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
                  </MemberCard>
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
              <p role="alert" className="text-red-600">
                {error}
              </p>
            )}
            <Button variant="outline" className="w-full" onClick={handleLeave} disabled={isBusy}>
              Leave the board
            </Button>
          </div>
        ) : (
          <form onSubmit={handleJoin} className="space-y-4 text-sm">
            <p className="rounded-lg border bg-muted/40 p-3 text-muted-foreground">
              Everyone on the board will see your name, whether you&apos;re working or on a break,
              your finish time, and when that last updated. Your punch list and sign-in token stay
              private. Your status is deleted at the end of each day, and you can leave at any time.
            </p>
            {isInvited && !isSyncLinked && board.acceptsCode && (
              <p>You&apos;ve been invited. Enter your name to join.</p>
            )}
            {isSyncLinked && (
              <p>Your attendance sync confirms who you are, so no code is needed.</p>
            )}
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
              <p role="alert" className="text-red-600">
                {error}
              </p>
            )}
            {canJoin && (
              <Button
                type="submit"
                className="w-full"
                disabled={isBusy || (!isSyncLinked && (!name.trim() || !joinCode.trim()))}
              >
                {isBusy ? "Joining..." : "Join the board"}
              </Button>
            )}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
