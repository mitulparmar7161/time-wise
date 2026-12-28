"use client";

import { format, isToday, isYesterday } from "date-fns";
import {
  Fragment,
  KeyboardEvent,
  MutableRefObject,
  ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Avatar, describePerson, TeamAvatar } from "@/components/features/chat-avatar";
import { ChatPicker, Composer, PROBLEMS, useAttachment } from "@/components/features/chat-composer";
import { ChatMedia } from "@/components/features/chat-media";
import {
  Bubble,
  Message,
  MessageActions,
  QuoteBlock,
  TextItem,
} from "@/components/features/chat-message";
import { EmojiPicker } from "@/components/features/emoji-picker";
import { GameCard } from "@/components/features/games/game-card";
import { GamePicker } from "@/components/features/games/game-picker";
import { GameResult } from "@/components/features/games/game-result";
import type { Board } from "@/components/features/team-board";
import { Button } from "@/components/ui/button";
import { Icons } from "@/components/ui/icons";
import type { ChatState, Unsent } from "@/hooks/use-chat";
import { ChatItem, KEEP_DAYS, Quote, showNotes, summarize, TEAM_CHAT } from "@/lib/chat";
import { getImageUrl } from "@/lib/chat-picture";
import { GAMES } from "@/lib/games";
import type { BoardMember } from "@/lib/team-board";
import { cn } from "@/lib/utils";

/** Messages this close together from one person share a name. */
const SAME_TURN_MS = 5 * 60_000;
const NEAR_BOTTOM_PX = 80;
const NO_ITEMS: ChatItem[] = [];
const NO_NOTES = {};

function describeChat(person: BoardMember | undefined, teamName: string) {
  const who = person
    ? `Only you and ${person.name} see this chat here. It isn't fully secret: whoever runs TimeWise's database could read it.`
    : `Everyone in ${teamName} can read this.`;
  return `${who} Messages disappear after ${KEEP_DAYS} days.`;
}

/** One chat: its messages, the game being played in it, and the message you're writing. */
export function Conversation({
  chat,
  viewing,
  board,
  drafts,
  onBack,
}: {
  chat: ChatState;
  viewing: string;
  board: Board;
  /** What you were writing in each chat. */
  drafts: MutableRefObject<Map<string, string>>;
  /** To the list of chats. Missing when that's beside this. */
  onBack?: () => void;
}) {
  const { you, connection } = chat;
  const isOn = connection === "on";
  const people = new Map(board.members.map((member) => [member.key, member]));
  const person = viewing === TEAM_CHAT ? undefined : people.get(viewing);
  const loaded = chat.chats[viewing];
  const notes = chat.notes[viewing] ?? NO_NOTES;
  const items = useMemo(
    () => (loaded ? showNotes(loaded.items, notes, loaded.hasOlder) : NO_ITEMS),
    [loaded, notes]
  );
  const unsent = chat.unsent.filter((message) => message.chat === viewing);
  const game = chat.games[viewing] ?? null;
  const nameOf = (key: string) =>
    key === you ? "You" : (people.get(key)?.name ?? "Someone who left");

  const added = useAttachment();
  const [isDragging, setIsDragging] = useState(false);
  const [picker, setPicker] = useState<ChatPicker | null>(null);
  const [reply, setReply] = useState<Quote | null>(null);
  const [editing, setEditing] = useState<TextItem | null>(null);

  const list = useRef<HTMLDivElement>(null);
  const isAtBottom = useRef(true);
  const heightBefore = useRef(0);
  const [hasNewBelow, setHasNewBelow] = useState(false);
  /** A quoted message that's looked for in older ones. */
  const [seeking, setSeeking] = useState<string | null>(null);
  const firstId = items[0]?.id;
  const lastId = items.at(-1)?.id;
  const lastFrom = items.at(-1)?.from;

  const scrollDown = () => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
    isAtBottom.current = true;
    setHasNewBelow(false);
  };

  const loadOlder = () => {
    heightBefore.current = list.current?.scrollHeight ?? 0;
    chat.loadOlder();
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

  // Reactions make the last message taller, and the game and pickers take some of the room
  useEffect(() => {
    if (!list.current) return;
    const observer = new ResizeObserver(() => {
      if (isAtBottom.current) scrollDown();
    });
    observer.observe(list.current);
    for (const child of list.current.children) observer.observe(child);
    return () => observer.disconnect();
  }, []);

  const findMessage = (id: string) =>
    list.current?.querySelector<HTMLElement>(`[data-message="${id}"]`);

  const showMessage = (id: string) => {
    const message = findMessage(id);
    if (!message) return setSeeking(loaded?.hasOlder ? id : null);
    setSeeking(null);
    isAtBottom.current = false;
    message.scrollIntoView({ block: "center" });
    message.animate(
      { backgroundColor: ["hsl(var(--sand) / 0.35)", "transparent"] },
      { duration: 1600 }
    );
  };

  useEffect(() => {
    if (!seeking) return;
    if (findMessage(seeking)) showMessage(seeking);
    else if (loaded?.hasOlder) loadOlder();
    else setSeeking(null);
  }, [seeking, firstId]);

  const actions: MessageActions = {
    onReact: chat.react,
    onMoreReactions: (id) => setPicker({ reactTo: id }),
    onReply: (item) => {
      setEditing(null);
      setReply({ id: item.id, name: nameOf(item.from), text: summarize(item) });
    },
    onEdit: (item) => {
      setReply(null);
      added.change(null);
      setEditing(item);
    },
    onDelete: (id) => {
      if (editing?.id === id) setEditing(null);
      if (reply?.id === id) setReply(null);
      chat.remove(id);
    },
    onShowQuoted: showMessage,
  };

  const yourLast = items.findLast(
    (item): item is TextItem => item.kind === "text" && item.from === you
  );
  const lastText = items.findLast(({ kind }) => kind === "text")?.id;
  const lastResult = items.findLast(({ kind }) => kind === "result")?.id;
  const typing = chat.typing.filter((typing) => typing.chat === viewing);

  /** Up and down go from message to message. Tab then goes to its buttons. */
  const moveFocus = (event: KeyboardEvent) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!step || !(event.target as HTMLElement).closest("[data-message]")) return;
    const messages = [...(list.current?.querySelectorAll<HTMLElement>("[data-message]") ?? [])];
    const at = messages.findIndex((message) => message.contains(document.activeElement));
    event.preventDefault();
    messages[at + step]?.focus();
  };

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
        "flex min-h-0 min-w-0 flex-1 flex-col gap-2 rounded-2xl",
        isDragging && "outline-dashed outline-2 outline-offset-4 outline-sand"
      )}
    >
      <header className="flex flex-none items-center gap-3 border-b pb-3">
        {onBack && (
          <button
            type="button"
            aria-label="Back to all chats"
            onClick={onBack}
            className="-ml-1 flex h-10 w-10 flex-none items-center justify-center rounded-full outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icons.ArrowLeft className="h-5 w-5" />
          </button>
        )}
        {person ? <Avatar name={person.name} member={person} /> : <TeamAvatar />}
        <div className="min-w-0">
          <h3 className="truncate font-semibold leading-tight">{person?.name ?? "Everyone"}</h3>
          <p className="truncate text-xs text-muted-foreground">
            {person
              ? describePerson(person)
              : `${people.size} ${people.size === 1 ? "person" : "people"} in ${board.team?.name}`}
          </p>
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        <div
          ref={list}
          role="log"
          aria-label={person ? `Messages with ${person.name}` : "Messages with everyone"}
          onKeyDown={moveFocus}
          onScroll={({ currentTarget: { scrollTop, scrollHeight, clientHeight } }) => {
            isAtBottom.current = scrollHeight - scrollTop - clientHeight < NEAR_BOTTOM_PX;
            if (isAtBottom.current) setHasNewBelow(false);
          }}
          className="-mr-4 h-full overflow-y-auto overscroll-contain pr-4 [scrollbar-color:hsl(var(--border))_transparent] [scrollbar-width:thin]"
        >
          <div className="flex min-h-full flex-col">
            <p className="mx-auto max-w-sm text-balance pb-3 pt-1 text-center text-xs leading-relaxed text-muted-foreground">
              {describeChat(person, board.team?.name ?? "the team")}
            </p>
            {loaded?.hasOlder && (
              <Button
                size="sm"
                variant="outline"
                className="mx-auto mb-2 flex-none"
                onClick={loadOlder}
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
              {items.map((item, i) => {
                const isNew = item.id === chat.firstNew;
                const isFirst = isNew || !isSameTurn(items[i - 1], item);
                const isYours = item.from === you;
                return (
                  <Fragment key={item.id}>
                    {!isSameDay(items[i - 1], item) && <Line>{formatDay(item.at)}</Line>}
                    {isNew && <Line isNew>New</Line>}
                    {item.kind === "text" ? (
                      <Message
                        item={item}
                        isYours={isYours}
                        isFirst={isFirst}
                        isLast={item.id === lastText}
                        canChange={isOn}
                        sender={people.get(item.from)}
                        reactions={notes[item.id]?.reactions ?? []}
                        nameOf={nameOf}
                        pictureUrl={
                          item.media?.type === "image"
                            ? getImageUrl(board.team?.id ?? "", viewing, item.media.id)
                            : ""
                        }
                        actions={actions}
                      />
                    ) : item.kind === "deleted" ? (
                      <p
                        className={cn(
                          "flex py-1 text-sm text-muted-foreground",
                          isYours ? "justify-end" : "pl-10"
                        )}
                      >
                        <span className="rounded-2xl border border-dashed px-3.5 py-1.5">
                          {isYours ? "You" : item.name} deleted a message
                        </span>
                      </p>
                    ) : item.kind === "result" ? (
                      <div className="py-2">
                        <GameResult
                          item={item}
                          you={you}
                          onPlayAgain={
                            item.id === lastResult && !game && isOn
                              ? () => chat.openGame(item.round.kind)
                              : undefined
                          }
                        />
                      </div>
                    ) : (
                      <p className="py-2 text-center text-sm text-muted-foreground">
                        {isYours ? "You" : item.name} opened a game: {GAMES[item.game].name}
                      </p>
                    )}
                  </Fragment>
                );
              })}
              {unsent.map((message) => (
                <UnsentMessage
                  key={message.nonce}
                  message={message}
                  onRetry={() => chat.sendAgain(message)}
                />
              ))}
            </div>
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
        <GameCard
          game={game}
          you={you}
          color={board.look.color}
          onJoin={() => chat.play("join", game)}
          onLeave={() => chat.play("leave", game)}
          onStart={() => chat.play("start", game)}
          onAnswer={(answer) => chat.answer(game.id, answer)}
        />
      )}

      <p role="status" className="min-h-5 flex-none truncate text-sm text-muted-foreground">
        {connection === "lost" && loaded
          ? "Connection lost. Trying again…"
          : isOn && chat.problem
            ? PROBLEMS[chat.problem]
            : typing.length > 1
              ? `${typing.length} people are typing…`
              : typing.length > 0 && `${nameOf(typing[0].from)} is typing…`}
      </p>

      {picker === "games" && (
        <GamePicker
          onClose={() => setPicker(null)}
          onPick={(kind) => {
            setPicker(null);
            chat.openGame(kind);
          }}
        />
      )}
      {picker && typeof picker === "object" && (
        <EmojiPicker
          key={picker.reactTo}
          label="Pick a reaction"
          onClose={() => setPicker(null)}
          onPick={(emoji) => {
            chat.react(picker.reactTo, emoji);
            setPicker(null);
          }}
        />
      )}
      <Composer
        placeholder={person ? `Message ${person.name}` : "Message everyone"}
        gifKey={chat.gifKey}
        added={added}
        picker={picker}
        onPicker={setPicker}
        draft={drafts.current.get(viewing) ?? ""}
        onDraft={(text) => drafts.current.set(viewing, text)}
        reply={reply}
        editing={editing}
        onCancel={() => {
          setReply(null);
          setEditing(null);
        }}
        onSend={(message) => {
          chat.sendMessage({ ...message, reply });
          setReply(null);
        }}
        onSave={(text) => {
          if (editing && text !== editing.text) chat.edit(editing.id, text);
          setEditing(null);
        }}
        onEditLast={() => yourLast && isOn && setEditing(yourLast)}
        onTyping={chat.sayTyping}
        canPlay={isOn && !game}
      />
    </div>
  );
}

const isSameDay = (a: ChatItem | undefined, b: ChatItem) =>
  a !== undefined && new Date(a.at).toDateString() === new Date(b.at).toDateString();

const isSameTurn = (a: ChatItem | undefined, b: ChatItem) =>
  a?.kind === "text" && a.from === b.from && b.at - a.at < SAME_TURN_MS && isSameDay(a, b);

const formatDay = (at: number) =>
  isToday(at) ? "Today" : isYesterday(at) ? "Yesterday" : format(at, "EEEE d MMMM");

/** Between two days, or above the first message you hadn't seen. */
function Line({ isNew = false, children }: { isNew?: boolean; children: ReactNode }) {
  return (
    <p
      className={cn(
        "flex items-center gap-3 py-3 text-xs font-semibold text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border",
        isNew && "text-foreground before:bg-sand after:bg-sand"
      )}
    >
      {children}
    </p>
  );
}

const getSize = ({ picture }: Unsent) => ({
  width: picture?.width ?? 1,
  height: picture?.height ?? 1,
});

function UnsentMessage({ message, onRetry }: { message: Unsent; onRetry: () => void }) {
  const { text, media, picture, reply, problem } = message;
  const quote = reply && <QuoteBlock quote={reply} />;
  return (
    <div className="flex flex-col items-end pt-1">
      <div className="flex max-w-[85%] flex-col items-end gap-1 opacity-60">
        {quote && !text && (
          <Bubble text="" isYours>
            {quote}
          </Bubble>
        )}
        {(picture || media) && (
          <ChatMedia
            media={media ?? { type: "image", id: "", ...getSize(message) }}
            url={picture?.url ?? ""}
            label="Your picture"
          />
        )}
        {text && (
          <Bubble text={text} isYours>
            {quote}
          </Bubble>
        )}
      </div>
      <p className="pt-1 text-xs text-muted-foreground">
        {problem ? (
          <>
            Not sent. {PROBLEMS[problem]}{" "}
            {(problem === "error" || problem === "too-fast") && (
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
