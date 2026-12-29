import { Answer, GAME_KINDS, GameKind, GAMES, getScore, Round } from "@/lib/games";

/** The chat is hidden for now. Set this to true to show it again. */
export const IS_CHAT_SHOWN: boolean = false;

/** The whole team's chat. Any other chat id is the key of the person you're messaging. */
export const TEAM_CHAT = "team";
export const MAX_TEXT_LENGTH = 1000;
export const KEEP_DAYS = 7;

/** Pictures are shrunk to this before they're sent. GIFs can't be without losing their motion. */
export const MAX_IMAGE_BYTES = 400 * 1024;
export const MAX_GIF_BYTES = 2 * 1024 * 1024;

/** Reasons the server gives for closing a connection. */
export const CLOSE_RENEW = 4001;
export const CLOSE_OUT = 4003;
export const CLOSE_TOO_MUCH = 4008;

export interface GameResult {
  key: string;
  name: string;
  answer: Answer;
}

export type Media =
  /** A picture or GIF file someone added, kept with the messages. */
  | { type: "image"; id: string; width: number; height: number }
  /** A GIF from GIPHY, which is loaded from there. Its rules don't allow keeping a copy. */
  | { type: "gif"; id: string; width: number; height: number; title: string };

/** The message that another one answers, as it was at that moment. */
export interface Quote {
  id: string;
  name: string;
  text: string;
  isDeleted?: boolean;
}

export type ChatItem = {
  id: string;
  at: number;
  /** The key of whoever sent it. */
  from: string;
  name: string;
} & (
  | {
      kind: "text";
      text: string;
      nonce: string;
      media?: Media;
      reply?: Quote;
      isEdited?: boolean;
    }
  /** What's left of a deleted message. */
  | { kind: "deleted" }
  | { kind: "game"; game: GameKind }
  | { kind: "result"; round: Round; players: GameResult[] }
);

export interface Reaction {
  emoji: string;
  /** The keys of who chose it. */
  from: string[];
}

/** What happened to a message after it was sent. */
export interface Note {
  reactions: Reaction[];
  /** What it says now, once it was edited. */
  text?: string;
  /** Whose it was, once it was deleted. */
  deleted?: { from: string; name: string };
}
/** By message id. Messages without any changes aren't in it. */
export type Notes = Record<string, Note>;

/** The last message of a chat, for the list of chats. */
export interface Preview {
  at: number;
  from: string;
  name: string;
  text: string;
  isDeleted?: boolean;
  /** The result of a game, which nobody said. */
  isResult?: boolean;
}

/** What browsers are told when a message arrives, for a notification. */
export interface Notice {
  teamId: string;
  teamName: string;
  chat: string;
  name: string;
  text: string;
}

export interface Game {
  id: string;
  round: Round;
  state: "lobby" | "running";
  players: { key: string; name: string; isDone: boolean }[];
  /** Counted from when this was sent, so the clocks of two computers don't have to agree. */
  startsInMs: number | null;
}

export type ClientMessage =
  /** Which chat is on the screen. */
  | { type: "view"; chat: string | null }
  | { type: "history"; chat: string; after?: string; before?: string }
  /** `again` when it was sent before, but the connection dropped before an answer came. */
  | {
      type: "send";
      chat: string;
      text: string;
      nonce: string;
      media?: Media;
      /** The id of the message it answers. */
      reply?: string;
      again?: boolean;
    }
  | { type: "edit"; chat: string; id: string; text: string }
  | { type: "delete"; chat: string; id: string }
  /** One per person. Null takes it back. */
  | { type: "react"; chat: string; id: string; emoji: string | null }
  | { type: "typing"; chat: string }
  /** `kind` is for a game that's opened. */
  | { type: "game"; chat: string; action: GameAction; kind: GameKind }
  | { type: "answer"; chat: string; game: string; ms: number; points: number };

const GAME_ACTIONS = ["open", "join", "leave", "start"] as const;
export type GameAction = (typeof GAME_ACTIONS)[number];

export type RefusedReason =
  | "too-fast"
  | "gone"
  | "deleted"
  | "error"
  | "too-big"
  | "not-a-picture"
  | "full";

export type ServerMessage =
  | {
      type: "ready";
      you: string;
      unread: Record<string, number>;
      previews: Record<string, Preview>;
      /** For searching GIFs, which browsers do directly. Null when it isn't set up. */
      gifKey: string | null;
    }
  | {
      type: "history";
      chat: string;
      part: "latest" | "newer" | "older";
      items: ChatItem[];
      /** For every message in the chat that was changed, also ones sent before these. */
      notes: Notes;
      hasOlder: boolean;
      game: Game | null;
    }
  | { type: "item"; chat: string; item: ChatItem }
  /** `preview` when it was the last message. */
  | { type: "note"; chat: string; id: string; note: Note | null; preview?: Preview }
  | { type: "typing"; chat: string; from: string }
  | { type: "game"; chat: string; game: Game | null }
  | { type: "refused"; chat: string; nonce?: string; reason: RefusedReason }
  /** Something may have been missed, so ask for what's new. */
  | { type: "resync" };

/** Flags of some regions are the longest. */
const MAX_EMOJI_LENGTH = 40;
const ITEM_ID = /^\d{1,15}-\d{1,10}$/;
const KEY = /^[\w-]{1,40}$/;

export const cleanText = (input: unknown) =>
  String(input ?? "")
    // Invisible characters, apart from line breaks and what joins emoji and flags together
    .replace(/[^\P{C}\n\u200d\u{e0020}-\u{e007f}]/gu, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_TEXT_LENGTH);

const PREVIEW_LENGTH = 140;

/** One line that says what a message is, for a quote, the list of chats or a notification. */
export function summarize(
  item:
    | { kind: "text"; text: string; media?: Media }
    | { kind: "game"; game: GameKind }
    | { kind: "result"; round: Round; players: { name: string; answer: Answer }[] }
): string {
  if (item.kind === "game") return `Opened a game: ${GAMES[item.game].name}`;
  if (item.kind === "result") {
    const { round, players } = item;
    const { name } = GAMES[round.kind];
    const hasWinner = players[0] && Number.isFinite(getScore(round, players[0].answer));
    return hasWinner ? `${players[0].name} won ${name}` : `${name} is over`;
  }
  // By whole characters, because some emoji are made of several parts
  const letters = [...item.text.replace(/\s+/g, " ")];
  if (letters.length > PREVIEW_LENGTH) return `${letters.slice(0, PREVIEW_LENGTH).join("")}…`;
  return letters.join("") || (item.media?.type === "gif" ? "GIF" : "Picture");
}

/** A message as it is now, after what happened to it and to the message it answers. */
export function applyNotes(item: ChatItem, notes: Notes): ChatItem {
  if (item.kind !== "text") return item;
  const note = notes[item.id];
  const { id, at, from, name, reply } = item;
  if (note?.deleted) return { id, at, from, name, kind: "deleted" };

  const quoted = reply && notes[reply.id];
  const quote: Quote | undefined = !quoted
    ? reply
    : quoted.deleted
      ? { ...reply, text: "", isDeleted: true }
      : quoted.text !== undefined
        ? { ...reply, text: summarize({ kind: "text", text: quoted.text }) }
        : reply;
  return {
    ...item,
    reply: quote,
    ...(note?.text !== undefined && { text: note.text, isEdited: true }),
  };
}

/** The messages of a chat as they are now, with a mark in place of deleted ones. */
export function showNotes(items: ChatItem[], notes: Notes, hasOlder: boolean): ChatItem[] {
  const known = new Set(items.map(({ id }) => id));
  const [first] = items;
  const marks = Object.entries(notes).flatMap(([id, { deleted }]): ChatItem[] => {
    if (!deleted || known.has(id)) return [];
    // One from before the first message is shown once the older messages are
    if (hasOlder && first && compareIds(id, first.id) < 0) return [];
    return [{ id, at: Number(id.split("-")[0]), ...deleted, kind: "deleted" }];
  });
  return [...items.map((item) => applyNotes(item, notes)), ...marks].sort((a, b) =>
    compareIds(a.id, b.id)
  );
}

/** Ids are "<time>-<number>", so they say which message came first. */
export function compareIds(a: string, b: string) {
  const [[timeA, numberA], [timeB, numberB]] = [a, b].map((id) => id.split("-").map(Number));
  return timeA - timeB || numberA - numberB;
}

const MAX_SIDE_PX = 4096;
const GIF_ID = /^[A-Za-z0-9]{1,40}$/;

function parseMedia(input: unknown): Media | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const { type, id, width, height, title } = input as Record<string, unknown>;
  const isSize = (size: unknown): size is number =>
    Number.isInteger(size) && Number(size) > 0 && Number(size) <= MAX_SIDE_PX;
  if (typeof id !== "string" || !isSize(width) || !isSize(height)) return undefined;
  if (type === "image" && KEY.test(id)) return { type, id, width, height };
  if (type === "gif" && GIF_ID.test(id)) {
    return { type, id, width, height, title: cleanText(title).replace(/\n/g, " ").slice(0, 100) };
  }
  return undefined;
}

/** Checks a message that came from a browser. Null when it isn't one of ours. */
export function parseClientMessage(raw: string): ClientMessage | null {
  let input: Record<string, unknown>;
  try {
    input = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof input !== "object" || input === null) return null;

  const { type } = input;
  if (type === "view" && input.chat === null) return { type, chat: null };

  const chat = typeof input.chat === "string" && KEY.test(input.chat) ? input.chat : null;
  if (!chat) return null;
  const itemId = (value: unknown) =>
    typeof value === "string" && ITEM_ID.test(value) ? value : undefined;

  switch (type) {
    case "view":
      return { type, chat };
    case "history":
      return { type, chat, after: itemId(input.after), before: itemId(input.before) };
    case "send": {
      const text = cleanText(input.text);
      const nonce = typeof input.nonce === "string" && KEY.test(input.nonce) ? input.nonce : "";
      const media = parseMedia(input.media);
      if (!nonce || (!text && !media)) return null;
      return {
        type,
        chat,
        text,
        nonce,
        media,
        reply: itemId(input.reply),
        again: input.again === true,
      };
    }
    case "edit":
    case "delete":
    case "react": {
      const id = itemId(input.id);
      if (!id) return null;
      if (type === "delete") return { type, chat, id };
      if (type === "edit") return { type, chat, id, text: cleanText(input.text) };
      const { emoji } = input;
      if (emoji !== null && (typeof emoji !== "string" || emoji.length > MAX_EMOJI_LENGTH)) {
        return null;
      }
      return { type, chat, id, emoji };
    }
    case "typing":
      return { type, chat };
    case "game": {
      const action = GAME_ACTIONS.find((name) => name === input.action);
      const kind = GAME_KINDS.find((name) => name === input.kind) ?? "stop";
      return action ? { type, chat, action, kind } : null;
    }
    case "answer": {
      const { game, ms, points } = input;
      return typeof game === "string" && KEY.test(game) && Number.isFinite(ms)
        ? { type, chat, game, ms: Number(ms), points: Number(points) || 0 }
        : null;
    }
    default:
      return null;
  }
}
