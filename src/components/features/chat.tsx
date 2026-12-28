"use client";

import { format, isToday, isYesterday } from "date-fns";
import { Fragment, ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Composer, PROBLEMS, useAttachment } from "@/components/features/chat-composer";
import { ChatMedia } from "@/components/features/chat-media";
import { NavButton } from "@/components/features/nav-button";
import { SidePanel } from "@/components/features/side-panel";
import { GameResultCard, StopGame } from "@/components/features/stop-game";
import type { Board } from "@/components/features/team-board";
import { Button } from "@/components/ui/button";
import { ChatState, Unsent, useChat } from "@/hooks/use-chat";
import { ChatItem, KEEP_DAYS, TEAM_CHAT } from "@/lib/chat";
import { getImageUrl } from "@/lib/chat-picture";
import { isBigEmoji } from "@/lib/emoji";
import type { BoardMember } from "@/lib/team-board";
import { cn } from "@/lib/utils";

/** Messages this close together from one person share a name. */
const SAME_TURN_MS = 5 * 60_000;
const NEAR_BOTTOM_PX = 80;
const LINK = /(https?:\/\/[^\s<>"]+[^\s<>".,!?;:')\]])/g;

const formatCount = (count: number) => (count > 9 ? "9+" : String(count));

function Count({ count, className }: { count: number; className?: string }) {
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

/** Header button. Hidden until you're in a team. */
export function ChatButton({
  board,
  unread,
  onClick,
}: {
  board: Board;
  unread: number;
  onClick: () => void;
}) {
  if (!board.team) return null;
  return (
    <NavButton
      aria-label={unread ? `Chat, ${unread} unread` : "Chat"}
      data-tour="chat"
      onClick={onClick}
      className="gap-1.5"
    >
      Chat
      <Count count={unread} />
    </NavButton>
  );
}

/** Your team's chat, and one with each person in it. Connected only while it's open. */
export function ChatPanel({
  board,
  open,
  onOpenChange,
}: {
  board: Board;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const chat = useChat(board.team?.id ?? null, open);
  const { team, setUnread, refresh } = board;

  // The board counts again every few minutes. Until then the header goes by what the chat knows.
  const unread = Object.values(chat.unread).reduce((sum, count) => sum + count, 0);
  const isLoaded = chat.connection === "on";
  useEffect(() => {
    if (team && isLoaded) setUnread(team.id, unread);
  }, [team, isLoaded, unread, setUnread]);

  // The dashboard says which team you're no longer in, and how to get back
  const isOut = chat.connection === "out";
  useEffect(() => {
    if (isOut) void refresh().then(() => onOpenChange(false));
    // Only once, when it happens
  }, [isOut]);

  if (!team) return null;
  const others = board.members.filter(({ isYou }) => !isYou);
  const person = others.find(({ key }) => key === chat.viewing);
  const otherTeams = board.teams.filter(({ id }) => id !== team.id);

  return (
    <SidePanel open={open} onOpenChange={onOpenChange} title={`${team.name} chat`} isFilled>
      {otherTeams.length > 0 && (
        <p className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          Other teams:
          {otherTeams.map(({ id, name }) => (
            <button
              key={id}
              type="button"
              onClick={() => board.showTeam(id)}
              className="inline-flex max-w-48 items-center gap-1.5 rounded font-medium text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="truncate">{name}</span>
              <Count count={board.unread[id] ?? 0} />
            </button>
          ))}
        </p>
      )}

      <nav
        aria-label="Chats"
        className="-mx-4 flex flex-none gap-2 overflow-x-auto px-4 pb-1 [scrollbar-color:hsl(var(--border))_transparent] [scrollbar-width:thin]"
      >
        <ChatTab
          name="Everyone"
          isChosen={chat.viewing === TEAM_CHAT}
          unread={chat.unread[TEAM_CHAT] ?? 0}
          onChoose={() => chat.choose(TEAM_CHAT)}
        />
        {others.map(({ key, name, look }) => (
          <ChatTab
            key={key}
            name={name}
            color={look.color}
            isChosen={chat.viewing === key}
            unread={chat.unread[key] ?? 0}
            onChoose={() => chat.choose(key)}
          />
        ))}
      </nav>

      <Messages key={chat.viewing} chat={chat} board={board} person={person} />
    </SidePanel>
  );
}

function ChatTab({
  name,
  color,
  isChosen,
  unread,
  onChoose,
}: {
  name: string;
  color?: string;
  isChosen: boolean;
  unread: number;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={isChosen || undefined}
      aria-label={unread ? `${name}, ${unread} unread` : name}
      onClick={onChoose}
      className={cn(
        "inline-flex h-9 max-w-44 flex-none items-center gap-2 rounded-full border px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        isChosen ? "border-foreground bg-foreground text-background" : "hover:border-foreground"
      )}
    >
      {color && (
        <span
          aria-hidden
          className="h-2.5 w-2.5 flex-none rounded-full"
          style={{ background: color }}
        />
      )}
      <span className="truncate">{name}</span>
      <Count count={unread} />
    </button>
  );
}

function describeChat(person: BoardMember | undefined, teamName: string) {
  const who = person
    ? `Only you and ${person.name} see this chat here. It isn't fully secret: whoever runs TimeWise's database could read it.`
    : `Everyone in ${teamName} can read this.`;
  return `${who} Messages disappear after ${KEEP_DAYS} days.`;
}

function Messages({
  chat,
  board,
  person,
}: {
  chat: ChatState;
  board: Board;
  person: BoardMember | undefined;
}) {
  const { you, viewing, connection } = chat;
  const loaded = chat.chats[viewing];
  const items = loaded?.items ?? [];
  const unsent = chat.unsent.filter((message) => message.chat === viewing);
  const game = chat.games[viewing] ?? null;
  const looks = new Map(board.members.map(({ key, look }) => [key, look.color]));

  const added = useAttachment();
  const [isDragging, setIsDragging] = useState(false);

  const list = useRef<HTMLDivElement>(null);
  const isAtBottom = useRef(true);
  const heightBefore = useRef(0);
  const [hasNewBelow, setHasNewBelow] = useState(false);
  const firstId = items[0]?.id;
  const lastId = items.at(-1)?.id;
  const lastFrom = items.at(-1)?.from;

  const scrollDown = () => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
    isAtBottom.current = true;
    setHasNewBelow(false);
  };

  // Older messages are added on top, so what you were reading stays where it was
  useLayoutEffect(() => {
    if (list.current && heightBefore.current) {
      list.current.scrollTop += list.current.scrollHeight - heightBefore.current;
    }
    heightBefore.current = 0;
  }, [firstId]);

  useLayoutEffect(() => {
    if (isAtBottom.current || lastFrom === you) scrollDown();
    else if (lastId) setHasNewBelow(true);
  }, [lastId, lastFrom, you, unsent.length]);

  // The game and the pickers open below the messages and take some of their room
  useEffect(() => {
    if (!list.current) return;
    const observer = new ResizeObserver(() => {
      if (isAtBottom.current) scrollDown();
    });
    observer.observe(list.current);
    return () => observer.disconnect();
  }, []);

  if (connection === "out") {
    return (
      <p className="py-8 text-center text-muted-foreground">
        You&apos;re no longer in this team, so its chat is closed.
      </p>
    );
  }

  const lastResult = items.findLast(({ kind }) => kind === "result")?.id;

  return (
    <div
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault(); // Or the browser would open the file
        setIsDragging(true);
      }}
      onDragLeave={({ currentTarget, relatedTarget }) => {
        if (!currentTarget.contains(relatedTarget as Node | null)) setIsDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setIsDragging(false);
        added.addFiles(event.dataTransfer.files);
      }}
      className={cn(
        "flex min-h-0 flex-1 flex-col gap-3 rounded-2xl",
        isDragging && "outline-dashed outline-2 outline-offset-4 outline-sand"
      )}
    >
      <div className="relative min-h-0 flex-1">
        <div
          ref={list}
          role="log"
          aria-label={person ? `Messages with ${person.name}` : "Messages with everyone"}
          tabIndex={0}
          onScroll={({ currentTarget: { scrollTop, scrollHeight, clientHeight } }) => {
            isAtBottom.current = scrollHeight - scrollTop - clientHeight < NEAR_BOTTOM_PX;
            if (isAtBottom.current) setHasNewBelow(false);
          }}
          className="-mr-4 flex h-full flex-col overflow-y-auto overscroll-contain rounded pr-4 outline-none [scrollbar-color:hsl(var(--border))_transparent] [scrollbar-width:thin] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <p className="mx-auto max-w-sm text-balance pb-3 pt-1 text-center text-xs leading-relaxed text-muted-foreground">
            {describeChat(person, board.team?.name ?? "the team")}
          </p>
          {loaded?.hasOlder && (
            <Button
              size="sm"
              variant="outline"
              className="mx-auto mb-2 flex-none"
              onClick={() => {
                heightBefore.current = list.current?.scrollHeight ?? 0;
                chat.loadOlder();
              }}
            >
              Show older messages
            </Button>
          )}
          <div className="mt-auto space-y-1 pb-1">
            {!items.length && !unsent.length && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {!loaded
                  ? connection === "lost"
                    ? "Can't connect to the chat right now."
                    : "Loading messages…"
                  : person
                    ? `Say hi to ${person.name}.`
                    : "Nothing here yet. Say hi to your team."}
              </p>
            )}
            {items.map((item, i) => (
              <Fragment key={item.id}>
                {!isSameDay(items[i - 1], item) && <Day at={item.at} />}
                <Item
                  item={item}
                  isFirst={!isSameTurn(items[i - 1], item)}
                  color={looks.get(item.from)}
                  chat={chat}
                  teamId={board.team?.id ?? ""}
                  onPlayAgain={
                    item.id === lastResult && !game ? () => chat.play("open") : undefined
                  }
                />
              </Fragment>
            ))}
            {unsent.map((message) => (
              <UnsentMessage
                key={message.nonce}
                message={message}
                onRetry={() => chat.sendAgain(message)}
              />
            ))}
          </div>
        </div>
        {hasNewBelow && (
          <Button
            size="sm"
            onClick={scrollDown}
            className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full"
          >
            New messages
          </Button>
        )}
      </div>

      {game && (
        <StopGame
          game={game}
          you={you}
          color={board.look.color}
          onJoin={() => chat.play("join")}
          onLeave={() => chat.play("leave")}
          onStart={() => chat.play("start")}
          onStop={(ms) => chat.stop(game.id, ms)}
        />
      )}

      <p role="status" className="flex-none text-sm text-muted-foreground empty:hidden">
        {connection === "lost" && loaded && "Connection lost. Trying again…"}
        {connection === "on" && chat.gameProblem && PROBLEMS[chat.gameProblem]}
      </p>
      <Composer
        placeholder={person ? `Message ${person.name}` : "Message everyone"}
        gifKey={chat.gifKey}
        added={added}
        onSend={chat.sendMessage}
      >
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={connection !== "on" || Boolean(game)}
          onClick={() => chat.play("open")}
          className="ml-auto rounded-full"
        >
          Play Stop at 10
        </Button>
      </Composer>
    </div>
  );
}

const isSameDay = (a: ChatItem | undefined, b: ChatItem) =>
  a !== undefined && new Date(a.at).toDateString() === new Date(b.at).toDateString();

const isSameTurn = (a: ChatItem | undefined, b: ChatItem) =>
  a?.kind === "text" && a.from === b.from && b.at - a.at < SAME_TURN_MS && isSameDay(a, b);

function Day({ at }: { at: number }) {
  const day = new Date(at);
  return (
    <p className="py-3 text-center text-xs font-semibold text-muted-foreground">
      {isToday(day) ? "Today" : isYesterday(day) ? "Yesterday" : format(day, "EEEE d MMMM")}
    </p>
  );
}

function Item({
  item,
  isFirst,
  color,
  chat,
  teamId,
  onPlayAgain,
}: {
  item: ChatItem;
  isFirst: boolean;
  color: string | undefined;
  chat: ChatState;
  teamId: string;
  onPlayAgain?: () => void;
}) {
  const isYours = item.from === chat.you;
  if (item.kind === "result") {
    return (
      <div className="py-2">
        <GameResultCard item={item} you={chat.you} onPlayAgain={onPlayAgain} />
      </div>
    );
  }
  if (item.kind === "game") {
    return (
      <p className="py-2 text-center text-sm text-muted-foreground">
        {isYours ? "You" : item.name} opened a game of Stop at 10
      </p>
    );
  }
  return (
    <div className={cn("flex flex-col", isYours ? "items-end" : "items-start", isFirst && "pt-2")}>
      {isFirst && (
        <p className="flex max-w-full items-center gap-1.5 pb-1 text-xs text-muted-foreground">
          {!isYours && (
            <>
              <span
                aria-hidden
                className="h-2 w-2 flex-none rounded-full bg-muted-foreground"
                style={{ background: color }}
              />
              <span className="truncate font-semibold text-foreground">{item.name}</span>
            </>
          )}
          <time dateTime={new Date(item.at).toISOString()} className="flex-none tabular-nums">
            {format(item.at, "h:mm a")}
          </time>
        </p>
      )}
      <Message text={item.text} isYours={isYours} at={item.at}>
        {item.media && (
          <ChatMedia
            media={item.media}
            url={
              item.media.type === "image" ? getImageUrl(teamId, chat.viewing, item.media.id) : ""
            }
            label={isYours ? "Your picture" : `Picture from ${item.name}`}
          />
        )}
      </Message>
    </div>
  );
}

/** The picture or GIF of a message, with the text below it. */
function Message({
  text,
  isYours,
  at,
  children,
}: {
  text: string;
  isYours: boolean;
  at: number;
  children?: ReactNode;
}) {
  return (
    <div
      title={format(at, "h:mm a")}
      className={cn("flex max-w-[85%] flex-col gap-1", isYours ? "items-end" : "items-start")}
    >
      {children}
      {text && <Bubble text={text} isYours={isYours} />}
    </div>
  );
}

function Bubble({ text, isYours }: { text: string; isYours: boolean }) {
  if (isBigEmoji(text)) return <p className="py-1 text-4xl leading-tight">{text}</p>;
  return (
    <p
      className={cn(
        "max-w-full whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-[0.9375rem] leading-snug [overflow-wrap:anywhere]",
        isYours ? "bg-primary text-primary-foreground" : "bg-muted"
      )}
    >
      {text.split(LINK).map((part, i) =>
        i % 2 ? (
          <a
            key={i}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
          >
            {part}
          </a>
        ) : (
          part
        )
      )}
    </p>
  );
}

const getSize = ({ picture }: Unsent) => ({
  width: picture?.width ?? 1,
  height: picture?.height ?? 1,
});

function UnsentMessage({ message, onRetry }: { message: Unsent; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-end pt-1">
      <div className="flex w-full flex-col items-end opacity-60">
        <Message text={message.text} isYours at={message.at}>
          {(message.picture || message.media) && (
            <ChatMedia
              media={message.media ?? { type: "image", id: "", ...getSize(message) }}
              url={message.picture?.url ?? ""}
              label="Your picture"
            />
          )}
        </Message>
      </div>
      <p className="pt-1 text-xs text-muted-foreground">
        {message.problem ? (
          <>
            Not sent. {PROBLEMS[message.problem]}{" "}
            {(message.problem === "error" || message.problem === "too-fast") && (
              <button
                type="button"
                onClick={onRetry}
                className="font-semibold text-foreground underline underline-offset-2"
              >
                Send again
              </button>
            )}
          </>
        ) : (
          "Sending…"
        )}
      </p>
    </div>
  );
}
