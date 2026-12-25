"use client";

import { format } from "date-fns";
import { FormEvent, ReactNode, useEffect, useState } from "react";

import type { JoinRequest } from "@/app/team-board-actions";
import { SidePanel } from "@/components/features/side-panel";
import { Board, STATES } from "@/components/features/team-board";
import { Button } from "@/components/ui/button";
import { Icons } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BoardMember, describeUpdate, EVERYONE, parseInviteCode } from "@/lib/team-board";
import { cn } from "@/lib/utils";

const TRY_AGAIN = "That didn't work just now. Try again in a minute.";
const ERRORS: Record<string, string> = {
  "needs-name": "Enter your name so your team can recognise you.",
  "needs-team-name": "Give your team a name.",
  "wrong-code": "That code isn't right. Check it with whoever shared it.",
  "needs-sync": "Connect attendance sync first, then join.",
  "sync-expired": "Your attendance sync ran out. Reconnect it, then join.",
  "team-full": "This team is full.",
  "too-many-teams": "That's too many teams for now. Leave one, or try again tomorrow.",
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
function InviteLink({ code, onRenew }: { code: string; onRenew: (() => void) | null }) {
  const [isCopied, setIsCopied] = useState(false);
  const link = `${window.location.origin}/${INVITE_PREFIX}${code}`;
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
          : "Anyone with this link can join and see the board, so only send it to your team."}{" "}
        {onRenew && (
          <>
            Sent it to the wrong person?{" "}
            <button type="button" onClick={onRenew} className={LINK}>
              Make a new link
            </button>{" "}
            and the old one stops working.
          </>
        )}
      </p>
    </div>
  );
}

const LINK =
  "rounded font-medium text-foreground underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-2 focus-visible:ring-ring";

export interface Invite {
  code: string;
  /** Goes up each time a link is opened, so opening the same one again works too. */
  opened: number;
}

/** The code from an invite link, taken out of the address bar once it's read. */
export function useInvite(): Invite {
  const [invite, setInvite] = useState<Invite>({ code: "", opened: 0 });
  useEffect(() => {
    const readInvite = () => {
      const { hash, pathname, search } = window.location;
      if (!hash.startsWith(INVITE_PREFIX)) return;
      let code = "";
      try {
        code = decodeURIComponent(hash.slice(INVITE_PREFIX.length));
      } catch {
        // Not a link we made
      }
      setInvite(({ opened }) => ({ code, opened: opened + 1 }));
      window.history.replaceState(null, "", pathname + search);
    };
    readInvite();
    window.addEventListener("hashchange", readInvite);
    return () => window.removeEventListener("hashchange", readInvite);
  }, []);
  return invite;
}

/** Buttons that look like the ones on the day card. */
function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: T; name: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === value}
          onClick={() => onChange(id)}
          className={cn(
            "max-w-full truncate rounded-full border px-4 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
            id === value
              ? "border-foreground bg-foreground text-background"
              : "hover:border-foreground"
          )}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

export type AddKind = "create" | "invite";

/** Creating a team, or joining one with a link or code. */
function AddTeam({
  board,
  isSyncLinked,
  invitedCode,
  startWith,
  onSkipInvite,
  onJoined,
  onCancel,
}: {
  board: Board;
  isSyncLinked: boolean;
  invitedCode: string;
  startWith: AddKind;
  onSkipInvite: () => void;
  onJoined: (isNew: boolean) => void;
  onCancel: (() => void) | null;
}) {
  const [kind, setKind] = useState<AddKind>(startWith);
  const [name, setName] = useState("");
  const [teamName, setTeamName] = useState("");
  const [code, setCode] = useState("");
  const [needsName, setNeedsName] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const isInvited = Boolean(invitedCode);
  const isCreating = !isInvited && kind === "create";
  const asksName = (!board.you && !isSyncLinked) || needsName;
  const canJoinEveryone = board.canJoinEveryone || (board.status === "out" && isSyncLinked);
  const isFilledIn =
    (!asksName || name.trim()) && (isInvited || (isCreating ? teamName : code).trim());

  const send = async (request: JoinRequest) => {
    setIsBusy(true);
    setError(null);
    const { status } = await board.join(request, name);
    setIsBusy(false);

    if (status === "in") return onJoined(request.kind === "create");
    if (status === "needs-name") setNeedsName(true);
    if (status === "wrong-code" && isInvited) {
      onSkipInvite();
      setKind("invite");
      return setError("This invite link no longer works. Ask for a new one.");
    }
    setError(ERRORS[status]);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void send(
      isCreating
        ? { kind: "create", teamName }
        : { kind: "invite", code: isInvited ? invitedCode : code }
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 text-sm">
      {board.lostTeam && !isInvited && (
        <p className="rounded-lg border p-3">
          You&apos;re no longer in <strong>{board.lostTeam}</strong>. To come back, ask for a new
          invite link and open it, or paste it under Join with a link.
        </p>
      )}
      {isInvited ? (
        <p className="text-base font-medium">
          You&apos;ve been invited to a team.{asksName && " Enter your name to join."}
        </p>
      ) : (
        <Choices
          label="Create or join"
          options={[
            { id: "create", name: "Create a team" },
            { id: "invite", name: "Join with a link" },
          ]}
          value={kind}
          onChange={(next) => {
            setKind(next);
            setError(null);
          }}
        />
      )}
      {asksName && (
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
      {isCreating && (
        <div className="space-y-1.5">
          <Label htmlFor="team-name">Team name</Label>
          <Input
            id="team-name"
            autoComplete="off"
            maxLength={40}
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
          />
        </div>
      )}
      {!isInvited && !isCreating && (
        <div className="space-y-1.5">
          <Label htmlFor="board-code">Invite link or code</Label>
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
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={isBusy || !isFilledIn}>
          {isBusy ? "One moment..." : isCreating ? "Create team" : "Join team"}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      <p className="text-muted-foreground">
        Everyone in the team will see your name, whether you&apos;re working or on a break, your
        finish time, when that last updated, and your colours. Your punch list and sign-in token
        stay private. Your status is deleted at the end of each day, and you can leave at any time.
      </p>
      {isInvited ? (
        <button type="button" className={LINK} onClick={onSkipInvite}>
          Create your own team instead
        </button>
      ) : (
        canJoinEveryone && (
          <div className="space-y-3 border-t pt-5">
            <p>
              No link? <strong>{EVERYONE.name}</strong> is open to everyone who uses attendance
              sync. You can leave it at any time.
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={isBusy}
              onClick={() => send({ kind: "everyone" })}
            >
              Join {EVERYONE.name}
            </Button>
          </div>
        )
      )}
    </form>
  );
}

/** The people in the team being shown, and what you can change about it. */
function TeamDetails({ board, now, onAdd }: { board: Board; now: Date; onAdd: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [removing, setRemoving] = useState<BoardMember | null>(null);
  const { team } = board;
  if (!team) return null;

  const run = async (action: Promise<boolean>) => {
    setIsBusy(true);
    setError(null);
    const isDone = await action;
    setIsBusy(false);
    setRemoving(null);
    if (!isDone) setError(TRY_AGAIN);
  };

  return (
    <div className="space-y-5 text-sm">
      {board.teams.length > 1 && (
        <Choices
          label="Your teams"
          options={board.teams}
          value={team.id}
          onChange={(id) => run(board.showTeam(id))}
        />
      )}
      <section aria-label={team.name} className="space-y-2">
        <h3 className="break-words text-xl font-bold leading-tight">{team.name}</h3>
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
                  <div className="ml-auto flex flex-none">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      aria-label={`Show ${member.name} on your dashboard`}
                      aria-pressed={!isHidden}
                      onClick={() => board.toggleHidden(member.key)}
                    >
                      {isHidden ? <Icons.EyeOff className="opacity-50" /> : <Icons.Eye />}
                    </Button>
                    {team.isOwner && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-label={`Remove ${member.name} from the team`}
                        onClick={() => setRemoving(member)}
                      >
                        <Icons.X />
                      </Button>
                    )}
                  </div>
                )}
              </MemberRow>
            );
          })}
        </ul>
        {removing && (
          <div role="alertdialog" aria-label="Remove someone" className="space-y-2 border-b pb-3">
            <p>
              Remove <strong>{removing.name}</strong>? The invite link changes too, so they
              can&apos;t use it to come back.
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="destructive"
                disabled={isBusy}
                onClick={() => run(board.removePerson(team.id, removing.key))}
              >
                Remove
              </Button>
              <Button size="sm" variant="outline" autoFocus onClick={() => setRemoving(null)}>
                Keep
              </Button>
            </div>
          </div>
        )}
        {board.members.length > 1 && (
          <p className="text-xs text-muted-foreground">
            Use the eye to choose who shows on your dashboard. Only you see this change.
          </p>
        )}
      </section>
      {team.inviteCode ? (
        <InviteLink
          code={team.inviteCode}
          onRenew={team.isOwner ? () => run(board.renewInvite(team.id)) : null}
        />
      ) : (
        <p className="text-muted-foreground">
          Anyone with attendance sync can join this team. To choose who&apos;s in, create your own.
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={onAdd}>Create or join another team</Button>
        <Button variant="outline" onClick={() => run(board.leave(team.id))} disabled={isBusy}>
          Leave this team
        </Button>
      </div>
      {team.isOwner && (
        <p className="text-xs text-muted-foreground">
          {board.members.length > 1
            ? "This is your team. If you leave, whoever joined first after you takes over."
            : "This is your team. If you leave now, it's deleted."}
        </p>
      )}
    </div>
  );
}

export function TeamBoardDialog({
  board,
  now,
  isSyncLinked,
  invite,
  startWith,
  open,
  onOpenChange,
}: {
  board: Board;
  now: Date;
  isSyncLinked: boolean;
  invite: Invite;
  /** What the form starts on for someone without a team. */
  startWith: AddKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [isAdding, setIsAdding] = useState(false);
  const [answered, setAnswered] = useState(0);

  const isJoined = board.team !== null;
  const openInvite = invite.opened !== answered ? invite.code : "";
  const isFormOpen = !isJoined || isAdding || Boolean(openInvite);

  const skipInvite = () => setAnswered(invite.opened);
  const close = () => {
    setIsAdding(false);
    skipInvite();
  };
  const handleOpenChange = (next: boolean) => {
    onOpenChange(next);
    // Someone without a team still sees their invite when they come back
    if (!next && isJoined) close();
  };

  return (
    <SidePanel
      open={open}
      onOpenChange={handleOpenChange}
      title="Team board"
      description={
        isFormOpen
          ? "See who's working, who's on a break and when everyone finishes."
          : "Each person updates while they have TimeWise open."
      }
    >
      {isFormOpen ? (
        <AddTeam
          board={board}
          isSyncLinked={isSyncLinked}
          invitedCode={openInvite}
          startWith={isJoined ? "create" : startWith}
          onSkipInvite={skipInvite}
          onJoined={(isNew) => {
            close();
            // A new team stays open, because its invite link is what you need next
            if (!isNew) onOpenChange(false);
          }}
          onCancel={isJoined ? close : null}
        />
      ) : (
        <TeamDetails key={board.team?.id} board={board} now={now} onAdd={() => setIsAdding(true)} />
      )}
    </SidePanel>
  );
}

/** Whether an invite is for a team this person isn't in yet. */
export const isNewInvite = (code: string, board: Board) =>
  Boolean(code) && !board.teams.some(({ id }) => id === parseInviteCode(code)?.teamId);
