"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import {
  ChatItem,
  ClientMessage,
  CLOSE_OUT,
  CLOSE_RENEW,
  compareIds,
  Game,
  GameAction,
  Media,
  Notes,
  Preview,
  Quote,
  RefusedReason,
  ServerMessage,
  summarize,
} from "@/lib/chat";
import { Picture, PictureError, uploadPicture } from "@/lib/chat-picture";
import { ring } from "@/lib/chat-sound";
import type { GameKind } from "@/lib/games";

/** A chat left open in a hidden tab disconnects, because every connection counts towards a limit. */
const AWAY_AFTER_MS = 2 * 60_000;
const FIRST_RETRY_MS = 500;
const LAST_RETRY_MS = 10_000;
/** Others hear that you're typing at most this often, and believe it for a little longer. */
const SAY_TYPING_EVERY_MS = 4_000;
const TYPING_LASTS_MS = 6_000;

export interface OutgoingMessage {
  text: string;
  media: Media | null;
  /** Uploaded first. It then becomes the message's `media`. */
  picture: Picture | null;
  /** The message it answers. */
  reply: Quote | null;
}

export interface Unsent extends OutgoingMessage {
  nonce: string;
  chat: string;
  at: number;
  /** Why it wasn't sent, once that's known. */
  problem: RefusedReason | null;
}

/** `startsAt` is on this browser's own `performance.now()` clock. */
export type LiveGame = Omit<Game, "startsInMs"> & { startsAt: number | null };

interface Chat {
  items: ChatItem[];
  hasOlder: boolean;
}

interface State {
  /** "lost" while it can't connect, and "out" when you're no longer in the team. */
  connection: "off" | "connecting" | "on" | "lost" | "out";
  you: string;
  /** The chat on the screen, or null while there's only the list of chats. */
  viewing: string | null;
  chats: Record<string, Chat>;
  /** What happened to messages after they were sent, for each chat. */
  notes: Record<string, Notes>;
  previews: Record<string, Preview>;
  unread: Record<string, number>;
  /** How many of the messages that are being loaded are new to you. */
  newCount: number;
  /** The first message in this chat that you hadn't seen when you opened it. */
  firstNew: string | null;
  typing: { chat: string; from: string; until: number }[];
  gifKey: string | null;
  games: Record<string, LiveGame | null>;
  unsent: Unsent[];
  problem: RefusedReason | null;
}

const EMPTY: State = {
  connection: "off",
  you: "",
  viewing: null,
  chats: {},
  notes: {},
  previews: {},
  unread: {},
  newCount: 0,
  firstNew: null,
  typing: [],
  gifKey: null,
  games: {},
  unsent: [],
  problem: null,
};

type Action =
  | { type: "reset" }
  | { type: "connection"; connection: State["connection"] }
  | { type: "choose"; chat: string | null }
  | { type: "typing-over"; now: number }
  | { type: "queue"; unsent: Unsent }
  | { type: "update"; nonce: string; change: Partial<Pick<Unsent, "media" | "problem">> }
  | { type: "received"; message: ServerMessage; now: number };

function addItems(chat: Chat | undefined, items: ChatItem[]): ChatItem[] {
  const known = new Set(chat?.items.map(({ id }) => id));
  const added = items.filter(({ id }) => !known.has(id));
  return added.length
    ? [...(chat?.items ?? []), ...added].sort((a, b) => compareIds(a.id, b.id))
    : (chat?.items ?? []);
}

/** The first of the last `count` messages from others. */
function findFirstNew(items: ChatItem[], count: number, you: string): string | null {
  if (!count) return null;
  const fromOthers = items.filter(({ from }) => from !== you);
  return fromOthers.at(-count)?.id ?? fromOthers[0]?.id ?? null;
}

/** Without the messages of yours that have now arrived. */
const stillUnsent = (unsent: Unsent[], items: ChatItem[]) => {
  const arrived = new Set(items.map((item) => (item.kind === "text" ? item.nonce : "")));
  return unsent.filter(({ nonce }) => !arrived.has(nonce));
};

function toLiveGame(
  game: Game | null,
  current: LiveGame | null | undefined,
  now: number
): LiveGame | null {
  if (!game) return null;
  const { startsInMs, ...rest } = game;
  // The first answer sets the start, so later ones can't make the clock jump
  const startsAt =
    current?.id === game.id && current.startsAt !== null
      ? current.startsAt
      : startsInMs === null
        ? null
        : now + startsInMs;
  return { ...rest, startsAt };
}

function receive(state: State, message: ServerMessage, now: number): State {
  switch (message.type) {
    case "ready":
      return {
        ...state,
        connection: "on",
        you: message.you,
        gifKey: message.gifKey,
        previews: message.previews,
        unread: { ...message.unread, ...(state.viewing && { [state.viewing]: 0 }) },
        newCount: state.viewing ? (message.unread[state.viewing] ?? 0) : 0,
      };
    case "history": {
      const { chat, part, items, notes, hasOlder, game } = message;
      const current = state.chats[chat];
      const all = addItems(current, items);
      let { firstNew, newCount } = state;
      if (chat === state.viewing && part === "latest") {
        firstNew = findFirstNew(all, newCount, state.you);
        newCount = 0;
      } else if (chat === state.viewing && part === "newer") {
        // What came while this chat was open, but the connection wasn't
        firstNew = items.find(({ from }) => from !== state.you)?.id ?? firstNew;
      }
      return {
        ...state,
        firstNew,
        newCount,
        chats: {
          ...state.chats,
          [chat]: {
            items: all,
            hasOlder: part === "newer" ? Boolean(current?.hasOlder) : hasOlder,
          },
        },
        notes: { ...state.notes, [chat]: notes },
        unsent: stillUnsent(state.unsent, items),
        games:
          part === "older"
            ? state.games
            : { ...state.games, [chat]: toLiveGame(game, state.games[chat], now) },
      };
    }
    case "item": {
      const { chat, item } = message;
      const current = state.chats[chat];
      const isUnread = chat !== state.viewing && item.from !== state.you;
      return {
        ...state,
        // A chat that isn't loaded yet gets this one with its history
        chats: current
          ? { ...state.chats, [chat]: { ...current, items: addItems(current, [item]) } }
          : state.chats,
        previews:
          item.kind === "deleted"
            ? state.previews
            : {
                ...state.previews,
                [chat]: {
                  at: item.at,
                  from: item.from,
                  name: item.name,
                  text: summarize(item),
                  isResult: item.kind === "result",
                },
              },
        unread: isUnread
          ? { ...state.unread, [chat]: (state.unread[chat] ?? 0) + 1 }
          : state.unread,
        typing: state.typing.filter((typing) => typing.chat !== chat || typing.from !== item.from),
        unsent: stillUnsent(state.unsent, [item]),
      };
    }
    case "note": {
      const { chat, id, note, preview } = message;
      const { [id]: _before, ...others } = state.notes[chat] ?? {};
      return {
        ...state,
        problem: null,
        notes: { ...state.notes, [chat]: note ? { ...others, [id]: note } : others },
        previews: preview ? { ...state.previews, [chat]: preview } : state.previews,
      };
    }
    case "typing": {
      const { chat, from } = message;
      const others = state.typing.filter((typing) => typing.chat !== chat || typing.from !== from);
      return { ...state, typing: [...others, { chat, from, until: now + TYPING_LASTS_MS }] };
    }
    case "game":
      return {
        ...state,
        problem: null,
        games: {
          ...state.games,
          [message.chat]: toLiveGame(message.game, state.games[message.chat], now),
        },
      };
    case "refused":
      return message.nonce
        ? {
            ...state,
            unsent: state.unsent.map((unsent) =>
              unsent.nonce === message.nonce ? { ...unsent, problem: message.reason } : unsent
            ),
          }
        : { ...state, problem: message.reason };
    default:
      return state;
  }
}

function reduce(state: State, action: Action): State {
  switch (action.type) {
    case "reset":
      return EMPTY;
    case "connection":
      return { ...state, connection: action.connection };
    case "choose": {
      const { chat } = action;
      if (!chat) return { ...state, viewing: null, problem: null, firstNew: null, newCount: 0 };
      if (chat === state.viewing) return state;
      const loaded = state.chats[chat];
      const count = state.unread[chat] ?? 0;
      return {
        ...state,
        viewing: chat,
        problem: null,
        unread: { ...state.unread, [chat]: 0 },
        firstNew: loaded ? findFirstNew(loaded.items, count, state.you) : null,
        newCount: loaded ? 0 : count,
      };
    }
    case "typing-over":
      return { ...state, typing: state.typing.filter(({ until }) => until > action.now) };
    case "queue":
      return { ...state, unsent: [...state.unsent, action.unsent] };
    case "update":
      return {
        ...state,
        unsent: state.unsent.map((unsent) =>
          unsent.nonce === action.nonce ? { ...unsent, ...action.change } : unsent
        ),
      };
    case "received":
      return receive(state, action.message, action.now);
  }
}

/** Something from someone else that isn't on the screen. */
const isNews = (
  { chat, item }: Extract<ServerMessage, { type: "item" }>,
  { you, viewing }: State
) =>
  item.from !== you &&
  (item.kind === "text" || item.kind === "game") &&
  (chat !== viewing || !document.hasFocus());

/** True once this tab has been hidden for a while. */
function useIsAway() {
  const [isAway, setIsAway] = useState(false);
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timeout);
      if (document.visibilityState === "visible") setIsAway(false);
      else timeout = setTimeout(() => setIsAway(true), AWAY_AFTER_MS);
    };
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return isAway;
}

/** The live chats of one team. Connected only while `isOpen`. */
export function useChat(teamId: string | null, isOpen: boolean) {
  const [state, dispatch] = useReducer(reduce, EMPTY);
  const socket = useRef<WebSocket | null>(null);
  const latest = useRef(state);
  latest.current = state;
  const isAway = useIsAway();
  const isConnected = Boolean(teamId) && isOpen && !isAway;

  const send = useCallback((message: ClientMessage) => {
    if (socket.current?.readyState === WebSocket.OPEN) {
      socket.current.send(JSON.stringify(message));
    }
  }, []);

  const sendUnsent = useCallback(
    ({ chat, text, nonce, media, reply }: Unsent, again = false) =>
      send({
        type: "send",
        chat,
        text,
        nonce,
        media: media ?? undefined,
        reply: reply?.id,
        again,
      }),
    [send]
  );

  const latestTeam = useRef(teamId);
  latestTeam.current = teamId;
  useEffect(() => dispatch({ type: "reset" }), [teamId]);

  useEffect(() => {
    if (!isConnected || !teamId) return;
    let failures = 0;
    let isOver = false;
    let retry: ReturnType<typeof setTimeout>;

    /** Loads what's on the screen, and what was missed in chats that were loaded before. */
    const catchUp = () => {
      const { chats, viewing } = latest.current;
      for (const chat of new Set([...(viewing ? [viewing] : []), ...Object.keys(chats)])) {
        send({ type: "history", chat, after: chats[chat]?.items.at(-1)?.id });
      }
    };

    const connect = () => {
      const scheme = window.location.protocol === "https:" ? "wss" : "ws";
      const current = new WebSocket(
        `${scheme}://${window.location.host}/api/chat?team=${encodeURIComponent(teamId)}`
      );
      socket.current = current;

      current.onmessage = ({ data }) => {
        const message: ServerMessage = JSON.parse(data);
        dispatch({ type: "received", message, now: performance.now() });
        if (message.type === "item" && isNews(message, latest.current)) void ring();
        if (message.type === "resync") catchUp();
        if (message.type === "typing") {
          const forget = () => dispatch({ type: "typing-over", now: performance.now() });
          setTimeout(forget, TYPING_LASTS_MS + 50);
        }
        if (message.type === "ready") {
          failures = 0;
          send({ type: "view", chat: latest.current.viewing });
          catchUp();
          for (const unsent of latest.current.unsent) {
            // One whose picture is still being uploaded is sent when that's done
            if (!unsent.problem && (unsent.media || !unsent.picture)) sendUnsent(unsent, true);
          }
        }
      };
      current.onclose = ({ code }) => {
        if (isOver) return;
        if (code === CLOSE_OUT) return dispatch({ type: "connection", connection: "out" });
        // Connections end every few minutes on purpose, which nobody needs to notice
        const isPlanned = code === CLOSE_RENEW && failures === 0;
        if (!isPlanned) dispatch({ type: "connection", connection: "lost" });
        const wait = isPlanned ? 0 : Math.min(FIRST_RETRY_MS * 2 ** failures, LAST_RETRY_MS);
        failures += 1;
        retry = setTimeout(connect, wait);
      };
    };

    dispatch({ type: "connection", connection: "connecting" });
    connect();
    return () => {
      isOver = true;
      clearTimeout(retry);
      socket.current?.close();
      socket.current = null;
      dispatch({ type: "connection", connection: "off" });
    };
  }, [isConnected, teamId, send, sendUnsent]);

  const choose = useCallback(
    (chat: string | null) => {
      dispatch({ type: "choose", chat });
      send({ type: "view", chat });
      if (chat && !latest.current.chats[chat]) send({ type: "history", chat });
    },
    [send]
  );

  /** Uploads the picture when there is one, and then sends the message. */
  const deliver = async (unsent: Unsent, again: boolean) => {
    const { nonce, chat, picture } = unsent;
    if (!picture || unsent.media || !teamId) return sendUnsent(unsent, again);
    try {
      const { width, height } = picture;
      const id = await uploadPicture(teamId, chat, picture);
      if (latestTeam.current !== teamId) return;
      const media: Media = { type: "image", id, width, height };
      dispatch({ type: "update", nonce, change: { media } });
      sendUnsent({ ...unsent, media }, again);
    } catch (error) {
      const problem = error instanceof PictureError ? error.reason : "error";
      dispatch({ type: "update", nonce, change: { problem } });
    }
  };

  const { viewing } = state;
  const lastTyping = useRef({ chat: "", at: 0 });

  const sendMessage = (message: OutgoingMessage) => {
    if (!viewing) return;
    lastTyping.current.at = 0;
    const unsent: Unsent = {
      ...message,
      nonce: crypto.randomUUID(),
      chat: viewing,
      at: Date.now(),
      problem: null,
    };
    dispatch({ type: "queue", unsent });
    void deliver(unsent, false);
  };

  const sendAgain = (unsent: Unsent) => {
    dispatch({ type: "update", nonce: unsent.nonce, change: { problem: null } });
    void deliver(unsent, true);
  };

  return {
    ...state,
    choose,
    sendMessage,
    sendAgain,
    loadOlder: () => {
      const before = viewing && state.chats[viewing]?.items[0]?.id;
      if (before) send({ type: "history", chat: viewing, before });
    },
    /** The same emoji again takes it back. */
    react: (id: string, emoji: string) => {
      if (!viewing) return;
      const chosen = state.notes[viewing]?.[id]?.reactions.find(({ from }) =>
        from.includes(state.you)
      );
      send({ type: "react", chat: viewing, id, emoji: chosen?.emoji === emoji ? null : emoji });
    },
    edit: (id: string, text: string) => viewing && send({ type: "edit", chat: viewing, id, text }),
    remove: (id: string) => viewing && send({ type: "delete", chat: viewing, id }),
    sayTyping: () => {
      const { chat, at } = lastTyping.current;
      if (!viewing || (chat === viewing && Date.now() - at < SAY_TYPING_EVERY_MS)) return;
      lastTyping.current = { chat: viewing, at: Date.now() };
      send({ type: "typing", chat: viewing });
    },
    openGame: (kind: GameKind) =>
      viewing && send({ type: "game", chat: viewing, action: "open", kind }),
    /** For the game that's open. */
    play: (action: Exclude<GameAction, "open">, { round }: LiveGame) =>
      viewing && send({ type: "game", chat: viewing, action, kind: round.kind }),
    answer: (game: string, { ms, points }: { ms: number; points: number }) =>
      viewing && send({ type: "answer", chat: viewing, game, ms, points }),
  };
}

export type ChatState = ReturnType<typeof useChat>;
