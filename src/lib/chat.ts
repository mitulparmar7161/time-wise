/** The whole team's chat. Any other chat id is the key of the person you're messaging. */
export const TEAM_CHAT = "team";
export const MAX_TEXT_LENGTH = 1000;
export const KEEP_DAYS = 7;

/** Pictures are shrunk to this before they're sent. GIFs can't be without losing their motion. */
export const MAX_IMAGE_BYTES = 400 * 1024;
export const MAX_GIF_BYTES = 2 * 1024 * 1024;

/** The game: stop as close to this as you can. */
export const TARGET_MS = 10_000;
export const CLOCK_HIDES_AFTER_MS = 3_000;
export const ROUND_MS = 15_000;

/** Reasons the server gives for closing a connection. */
export const CLOSE_RENEW = 4001;
export const CLOSE_OUT = 4003;
export const CLOSE_TOO_MUCH = 4008;

export interface GameResult {
  key: string;
  name: string;
  /** Null when they didn't stop in time. */
  ms: number | null;
}

export type Media =
  /** A picture or GIF file someone added, kept with the messages. */
  | { type: "image"; id: string; width: number; height: number }
  /** A GIF from GIPHY, which is loaded from there. Its rules don't allow keeping a copy. */
  | { type: "gif"; id: string; width: number; height: number; title: string };

export type ChatItem = {
  id: string;
  at: number;
  /** The key of whoever sent it. */
  from: string;
  name: string;
} & (
  | { kind: "text"; text: string; nonce: string; media?: Media }
  | { kind: "game" }
  | { kind: "result"; players: GameResult[] }
);

export interface Game {
  id: string;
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
      again?: boolean;
    }
  | { type: "game"; chat: string; action: "open" | "join" | "leave" | "start" }
  | { type: "stop"; chat: string; game: string; ms: number };

export type RefusedReason = "too-fast" | "gone" | "error" | "too-big" | "not-a-picture" | "full";

export type ServerMessage =
  | {
      type: "ready";
      you: string;
      unread: Record<string, number>;
      /** For searching GIFs, which browsers do directly. Null when it isn't set up. */
      gifKey: string | null;
    }
  | {
      type: "history";
      chat: string;
      part: "latest" | "newer" | "older";
      items: ChatItem[];
      hasOlder: boolean;
      game: Game | null;
    }
  | { type: "item"; chat: string; item: ChatItem }
  | { type: "game"; chat: string; game: Game | null }
  | { type: "refused"; chat: string; nonce?: string; reason: RefusedReason }
  /** Something may have been missed, so ask for what's new. */
  | { type: "resync" };

const ITEM_ID = /^\d{1,15}-\d{1,10}$/;
const KEY = /^[\w-]{1,40}$/;

export const cleanText = (input: unknown) =>
  String(input ?? "")
    // Invisible characters, apart from line breaks and what joins emoji and flags together
    .replace(/[^\P{C}\n\u200d\u{e0020}-\u{e007f}]/gu, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_TEXT_LENGTH);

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
      return { type, chat, text, nonce, media, again: input.again === true };
    }
    case "game": {
      const actions = ["open", "join", "leave", "start"] as const;
      const action = actions.find((name) => name === input.action);
      return action ? { type, chat, action } : null;
    }
    case "stop": {
      const { game, ms } = input;
      return typeof game === "string" && KEY.test(game) && Number.isFinite(ms)
        ? { type, chat, game, ms: Number(ms) }
        : null;
    }
    default:
      return null;
  }
}

/**
 * The time that counts. Someone's own clock is the fairest, because messages take a moment to
 * arrive. When it can't be right, the time the server saw is used.
 */
export function fairTime(claimedMs: number, seenMs: number): number | null {
  const isPlausible = claimedMs >= 0 && claimedMs <= seenMs + 250 && claimedMs >= seenMs - 4_000;
  const ms = Math.round(isPlausible ? claimedMs : Math.max(0, seenMs));
  return ms <= ROUND_MS ? ms : null;
}

/** Closest first. People who didn't stop come last. */
export const rankPlayers = <T extends { ms: number | null }>(players: T[]): T[] => {
  const distance = ({ ms }: T) => (ms === null ? Infinity : Math.abs(ms - TARGET_MS));
  return [...players].sort((a, b) => {
    const [first, second] = [distance(a), distance(b)];
    return first === second ? 0 : first - second;
  });
};

/** For example "10.04". */
export const formatSeconds = (ms: number) => (Math.round(ms / 10) / 100).toFixed(2);

/** For example "+0.04". */
export const formatDistance = (ms: number) => {
  const off = Math.round((ms - TARGET_MS) / 10) / 100;
  return off === 0 ? "exactly" : `${off > 0 ? "+" : "−"}${Math.abs(off).toFixed(2)}`;
};
