"use client";

import { format, isToday, isYesterday } from "date-fns";
import { ReactNode } from "react";

import { Avatar, describePerson, TeamAvatar } from "@/components/features/chat-avatar";
import type { Board } from "@/components/features/team-board";
import { Button } from "@/components/ui/button";
import type { ChatState } from "@/hooks/use-chat";
import type { useNotifications } from "@/hooks/use-notifications";
import { Preview, TEAM_CHAT } from "@/lib/chat";
import { cn } from "@/lib/utils";

const formatCount = (count: number) => (count > 9 ? "9+" : String(count));

export function Count({ count, className }: { count: number; className?: string }) {
  if (!count) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex h-5 min-w-5 flex-none items-center justify-center rounded-full bg-sand px-1.5 font-sans text-xs font-bold leading-none text-black",
        className
      )}
    >
      {formatCount(count)}
    </span>
  );
}

/** The team's chat and one with each person in it. The one with the newest message comes first. */
export function ChatList({
  chat,
  board,
  notifications,
  className,
}: {
  chat: ChatState;
  board: Board;
  notifications: ReturnType<typeof useNotifications>;
  className?: string;
}) {
  const others = board.members.filter(({ isYou }) => !isYou);
  const rows = [
    {
      key: TEAM_CHAT,
      name: "Everyone",
      avatar: <TeamAvatar />,
      about: `${board.members.length} ${board.members.length === 1 ? "person" : "people"}`,
    },
    ...others.map((member) => ({
      key: member.key,
      name: member.name,
      avatar: <Avatar name={member.name} member={member} />,
      about: describePerson(member),
    })),
  ].sort((a, b) => (chat.previews[b.key]?.at ?? 0) - (chat.previews[a.key]?.at ?? 0));
  const otherTeams = board.teams.filter(({ id }) => id !== board.team?.id);

  return (
    <div className={cn("flex min-h-0 flex-col gap-3", className)}>
      <NotificationsOffer notifications={notifications} />
      <nav
        aria-label="Chats"
        className="-mx-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 [scrollbar-color:hsl(var(--border))_transparent] [scrollbar-width:thin]"
      >
        <ul className="space-y-0.5 py-0.5">
          {rows.map(({ key, name, avatar, about }) => (
            <li key={key}>
              <ChatRow
                name={name}
                avatar={avatar}
                preview={chat.previews[key]}
                line={describePreview(chat, key) ?? about}
                isChosen={chat.viewing === key}
                unread={chat.unread[key] ?? 0}
                onChoose={() => chat.choose(key)}
              />
            </li>
          ))}
        </ul>
        {!others.length && (
          <p className="px-2 py-3 text-sm text-muted-foreground">
            Nobody else is in this team yet. Send them the invite link from Team board.
          </p>
        )}
      </nav>
      {otherTeams.length > 0 && (
        <section aria-label="Your other teams" className="flex-none border-t pt-3">
          <h3 className="pb-1 text-xs font-semibold text-muted-foreground">Your other teams</h3>
          <ul className="max-h-28 overflow-y-auto">
            {otherTeams.map(({ id, name }) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => board.showTeam(id)}
                  className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  <Count count={board.unread[id] ?? 0} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Null for a chat that nothing was said in yet. */
function describePreview(chat: ChatState, key: string) {
  const typing = chat.typing.some((typing) => typing.chat === key);
  if (typing) return "Typing…";
  const preview = chat.previews[key];
  if (!preview) return null;
  if (preview.isResult) return preview.text;
  const text = preview.isDeleted ? "Deleted a message" : preview.text;
  if (preview.from === chat.you) return `You: ${text}`;
  return key === TEAM_CHAT ? `${preview.name}: ${text}` : text;
}

const formatWhen = (at: number) =>
  isToday(at) ? format(at, "h:mm a") : isYesterday(at) ? "Yesterday" : format(at, "EEE");

function ChatRow({
  name,
  avatar,
  preview,
  line,
  isChosen,
  unread,
  onChoose,
}: {
  name: string;
  avatar: ReactNode;
  preview: Preview | undefined;
  line: string;
  isChosen: boolean;
  unread: number;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={isChosen || undefined}
      onClick={onChoose}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl p-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        isChosen ? "bg-muted" : "hover:bg-muted/60"
      )}
    >
      {avatar}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cn("min-w-0 flex-1 truncate", unread ? "font-bold" : "font-medium")}>
            {name}
          </span>
          {preview && (
            <time
              dateTime={new Date(preview.at).toISOString()}
              className="flex-none text-xs tabular-nums text-muted-foreground"
            >
              {formatWhen(preview.at)}
            </time>
          )}
        </span>
        <span className="flex items-center gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-sm",
              unread ? "font-medium text-foreground" : "text-muted-foreground"
            )}
          >
            {line}
          </span>
          <Count count={unread} />
          {unread > 0 && <span className="sr-only">{unread} unread</span>}
        </span>
      </span>
    </button>
  );
}

/** Offered until it's on, because nobody looks for a setting they don't know about. */
function NotificationsOffer({
  notifications: { status, hasFailed, turnOn },
}: {
  notifications: ReturnType<typeof useNotifications>;
}) {
  if (status !== "off" && status !== "blocked") return null;
  return (
    <section
      aria-label="Notifications"
      className="flex-none space-y-2 rounded-xl border border-sand p-3 text-sm"
    >
      {status === "blocked" ? (
        <p>
          Your browser blocks notifications from TimeWise. Allow them with the icon beside the
          address, then reload the page.
        </p>
      ) : (
        <>
          <p>
            {hasFailed
              ? "That didn't work. In Brave, first turn on Google services for push messaging in its privacy settings."
              : "Know right away when someone writes, even while you work in another window."}
          </p>
          <Button size="sm" onClick={() => void turnOn()}>
            Turn on notifications
          </Button>
        </>
      )}
    </section>
  );
}
