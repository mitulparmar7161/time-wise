"use client";

import { format } from "date-fns";
import { ReactNode, useRef, useState } from "react";

import { Avatar } from "@/components/features/chat-avatar";
import { ChatMedia } from "@/components/features/chat-media";
import { Icons } from "@/components/ui/icons";
import { ChatItem, Quote, Reaction } from "@/lib/chat";
import { isBigEmoji } from "@/lib/emoji";
import type { BoardMember } from "@/lib/team-board";
import { cn } from "@/lib/utils";

const LINK = /(https?:\/\/[^\s<>"]+[^\s<>".,!?;:')\]])/g;
const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮"];

export type TextItem = Extract<ChatItem, { kind: "text" }>;

export interface MessageActions {
  onReact: (id: string, emoji: string) => void;
  onMoreReactions: (id: string) => void;
  onReply: (item: TextItem) => void;
  onEdit: (item: TextItem) => void;
  onDelete: (id: string) => void;
  onShowQuoted: (id: string) => void;
}

/** The text of a message, with the one it answers above it. */
export function Bubble({
  text,
  isYours,
  isEdited = false,
  children,
}: {
  text: string;
  isYours: boolean;
  isEdited?: boolean;
  /** The quote. */
  children?: ReactNode;
}) {
  if (!children && isBigEmoji(text)) return <p className="py-1 text-4xl leading-tight">{text}</p>;
  return (
    <div
      className={cn(
        "max-w-full rounded-2xl px-3.5 py-2 text-[0.9375rem] leading-snug [overflow-wrap:anywhere]",
        isYours ? "bg-sand/15 dark:bg-sand/20" : "bg-muted"
      )}
    >
      {children}
      {text && (
        <p className="whitespace-pre-wrap">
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
          {isEdited && (
            <span className="ml-1.5 whitespace-nowrap text-xs text-muted-foreground">Edited</span>
          )}
        </p>
      )}
    </div>
  );
}

export function QuoteBlock({ quote, onShow }: { quote: Quote; onShow?: () => void }) {
  const Tag = onShow && !quote.isDeleted ? "button" : "div";
  return (
    <Tag
      {...(Tag === "button" && {
        type: "button",
        onClick: onShow,
        "aria-label": `Show the message from ${quote.name}: ${quote.text}`,
      })}
      className={cn(
        "mb-1.5 block w-full max-w-full rounded-r-lg border-l-[3px] border-sand bg-background/60 px-2.5 py-1.5 text-left text-[0.8125rem] leading-snug outline-none focus-visible:ring-2 focus-visible:ring-ring",
        Tag === "button" && "hover:bg-background"
      )}
    >
      <span className="block truncate font-semibold">{quote.name}</span>
      <span className="line-clamp-2 text-muted-foreground">
        {quote.isDeleted ? "This message was deleted" : quote.text}
      </span>
    </Tag>
  );
}

export function Message({
  item,
  isYours,
  isFirst,
  isLast,
  canChange,
  sender,
  reactions,
  nameOf,
  pictureUrl,
  actions,
}: {
  item: TextItem;
  isYours: boolean;
  /** The first of a few that belong together, which has the name and time. */
  isFirst: boolean;
  /** Tab goes to the last message. From there the arrow keys go to the others. */
  isLast: boolean;
  /** False while there's no connection. */
  canChange: boolean;
  sender: BoardMember | undefined;
  reactions: Reaction[];
  nameOf: (key: string) => string;
  pictureUrl: string;
  actions: MessageActions;
}) {
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const pointer = useRef("");
  const { id, text, media, reply, isEdited } = item;
  const time = format(item.at, "h:mm a");
  const quote = reply && <QuoteBlock quote={reply} onShow={() => actions.onShowQuoted(reply.id)} />;

  return (
    <div
      data-message={id}
      tabIndex={isLast ? 0 : -1}
      onPointerEnter={({ pointerType }) => setIsHovered(pointerType === "mouse")}
      onPointerLeave={() => setIsHovered(false)}
      onPointerDown={({ pointerType }) => (pointer.current = pointerType)}
      // A mouse shows the buttons by pointing. Clicking to select text shouldn't keep them there.
      onFocus={() => setIsFocused(pointer.current !== "mouse")}
      onBlur={({ currentTarget, relatedTarget }) => {
        pointer.current = "";
        if (!currentTarget.contains(relatedTarget)) setIsFocused(false);
      }}
      className={cn(
        "relative flex gap-2 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        isYours && "justify-end",
        isFirst && "pt-2"
      )}
    >
      {!isYours && (
        <span className="w-8 flex-none">
          {isFirst && <Avatar name={item.name} member={sender} isSmall />}
        </span>
      )}
      <div
        className={cn("flex min-w-0 max-w-[85%] flex-col", isYours ? "items-end" : "items-start")}
      >
        {isFirst && (
          <p className="flex max-w-full items-center gap-1.5 pb-1 text-xs text-muted-foreground">
            {!isYours && (
              <span className="truncate font-semibold text-foreground">{item.name}</span>
            )}
            <time dateTime={new Date(item.at).toISOString()} className="flex-none tabular-nums">
              {time}
            </time>
          </p>
        )}
        <div
          title={time}
          className={cn(
            "relative flex max-w-full flex-col gap-1",
            isYours ? "items-end" : "items-start"
          )}
        >
          {quote && !text && (
            <Bubble text="" isYours={isYours}>
              {quote}
            </Bubble>
          )}
          {media && (
            <ChatMedia
              media={media}
              url={pictureUrl}
              label={isYours ? "Your picture" : `Picture from ${item.name}`}
            />
          )}
          {text && (
            <Bubble text={text} isYours={isYours} isEdited={isEdited}>
              {quote}
            </Bubble>
          )}
          {canChange && (isHovered || isFocused) && !isDeleting && (
            <Toolbar
              item={item}
              isYours={isYours}
              actions={actions}
              onDelete={() => setIsDeleting(true)}
            />
          )}
        </div>
        {reactions.length > 0 && (
          <Reactions
            reactions={reactions}
            nameOf={nameOf}
            canChange={canChange}
            onReact={(emoji) => actions.onReact(id, emoji)}
          />
        )}
        {isDeleting && (
          <p className="flex flex-wrap items-center gap-x-3 pt-1 text-sm">
            Delete this for everyone?
            <button
              type="button"
              autoFocus
              onClick={() => actions.onDelete(id)}
              className="rounded font-semibold text-destructive underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() => setIsDeleting(false)}
              className="rounded font-semibold underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Keep it
            </button>
          </p>
        )}
      </div>
    </div>
  );
}

function Toolbar({
  item,
  isYours,
  actions,
  onDelete,
}: {
  item: TextItem;
  isYours: boolean;
  actions: MessageActions;
  onDelete: () => void;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Message"
      className={cn(
        "absolute -top-6 z-10 flex items-center rounded-full border bg-popover p-0.5 text-popover-foreground shadow-md",
        // Away from the name and time, unless the message is shorter than this
        isYours
          ? "left-[min(0px,calc(100%-16.75rem))] max-[359px]:left-[min(0px,calc(100%-14.75rem))]"
          : "right-[min(0px,calc(100%-12.75rem))] max-[359px]:right-[min(0px,calc(100%-11.25rem))]"
      )}
    >
      {QUICK_REACTIONS.map((emoji) => (
        <ToolbarButton
          key={emoji}
          label={`React with ${emoji}`}
          onClick={() => actions.onReact(item.id, emoji)}
        >
          <span className="text-lg leading-none">{emoji}</span>
        </ToolbarButton>
      ))}
      <ToolbarButton label="More reactions" onClick={() => actions.onMoreReactions(item.id)}>
        <Icons.SmilePlus className="h-4 w-4" />
      </ToolbarButton>
      <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />
      <ToolbarButton label="Reply" onClick={() => actions.onReply(item)}>
        <Icons.Reply className="h-4 w-4" />
      </ToolbarButton>
      {isYours && (
        <>
          <ToolbarButton label="Edit" onClick={() => actions.onEdit(item)}>
            <Icons.Pencil className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton label="Delete" onClick={onDelete}>
            <Icons.Trash className="h-4 w-4" />
          </ToolbarButton>
        </>
      )}
    </div>
  );
}

function ToolbarButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex h-8 w-8 items-center justify-center rounded-full outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring max-[359px]:w-7"
    >
      {children}
    </button>
  );
}

const joinNames = (names: string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

function Reactions({
  reactions,
  nameOf,
  canChange,
  onReact,
}: {
  reactions: Reaction[];
  nameOf: (key: string) => string;
  canChange: boolean;
  onReact: (emoji: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1 pt-1">
      {reactions.map(({ emoji, from }) => {
        const names = from.map(nameOf);
        const isYours = names.includes("You");
        return (
          <button
            key={emoji}
            type="button"
            aria-pressed={isYours}
            aria-label={`${emoji} from ${joinNames(names)}`}
            title={joinNames(names)}
            disabled={!canChange}
            onClick={() => onReact(emoji)}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-full border px-2 text-sm leading-none outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isYours ? "border-sand bg-sand/15 font-semibold" : "hover:border-foreground"
            )}
          >
            <span>{emoji}</span>
            <span className="text-xs tabular-nums">{from.length}</span>
          </button>
        );
      })}
    </div>
  );
}
