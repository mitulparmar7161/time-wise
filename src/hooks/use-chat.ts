"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import {
  ChatItem,
  ClientMessage,
  CLOSE_OUT,
  CLOSE_RENEW,
  Game,
  Media,
  RefusedReason,
  ServerMessage,
  TEAM_CHAT,
} from "@/lib/chat";
import { Picture, PictureError, uploadPicture } from "@/lib/chat-picture";

/** A chat left open in a hidden tab disconnects, because every connection counts towards a limit. */
const AWAY_AFTER_MS = 2 * 60_000;
const FIRST_RETRY_MS = 500;
const LAST_RETRY_MS = 10_000;

export interface OutgoingMessage {
  text: string;
  media: Media | null;
  /** Uploaded first. It then becomes the message's `media`. */
  picture: Picture | null;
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
  viewing: string;
  chats: Record<string, Chat>;
  unread: Record<string, number>;
  gifKey: string | null;
  games: Record<string, LiveGame | null>;
  unsent: Unsent[];
  gameProblem: RefusedReason | null;
}

const EMPTY: State = {
  connection: "off",
  you: "",
  viewing: TEAM_CHAT,
  chats: {},
  unread: {},
  gifKey: null,
  games: {},
  unsent: [],
  gameProblem: null,
};

type Action =
  | { type: "reset" }
  | { type: "connection"; connection: State["connection"] }
  | { type: "choose"; chat: string }
  | { type: "queue"; unsent: Unsent }
  | { type: "update"; nonce: string; change: Partial<Pick<Unsent, "media" | "problem">> }
  | { type: "received"; message: ServerMessage; now: number };

const isNewer = (a: ChatItem, b: ChatItem) =>
  a.at - b.at || Number(a.id.split("-")[1]) - Number(b.id.split("-")[1]);

function addItems(chat: Chat | undefined, items: ChatItem[]): ChatItem[] {
  const known = new Set(chat?.items.map(({ id }) => id));
  const added = items.filter(({ id }) => !known.has(id));
  return added.length ? [...(chat?.items ?? []), ...added].sort(isNewer) : (chat?.items ?? []);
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
        unread: { ...message.unread, [state.viewing]: 0 },
      };
    case "history": {
      const { chat, part, items, hasOlder, game } = message;
      const current = state.chats[chat];
      return {
        ...state,
        chats: {
          ...state.chats,
          [chat]: {
            items: addItems(current, items),
            hasOlder: part === "newer" ? Boolean(current?.hasOlder) : hasOlder,
          },
        },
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
        unread: isUnread
          ? { ...state.unread, [chat]: (state.unread[chat] ?? 0) + 1 }
          : state.unread,
        unsent: stillUnsent(state.unsent, [item]),
      };
    }
    case "game":
      return {
        ...state,
        gameProblem: null,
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
        : { ...state, gameProblem: message.reason };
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
    case "choose":
      return {
        ...state,
        viewing: action.chat,
        gameProblem: null,
        unread: { ...state.unread, [action.chat]: 0 },
      };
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
    ({ chat, text, nonce, media }: Unsent, again = false) =>
      send({ type: "send", chat, text, nonce, media: media ?? undefined, again }),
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
      for (const chat of new Set([viewing, ...Object.keys(chats)])) {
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
        if (message.type === "resync") catchUp();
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
    (chat: string) => {
      dispatch({ type: "choose", chat });
      send({ type: "view", chat });
      if (!latest.current.chats[chat]) send({ type: "history", chat });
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

  const sendMessage = (message: OutgoingMessage) => {
    const unsent: Unsent = {
      ...message,
      nonce: crypto.randomUUID(),
      chat: state.viewing,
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
      const before = state.chats[state.viewing]?.items[0]?.id;
      if (before) send({ type: "history", chat: state.viewing, before });
    },
    play: (action: "open" | "join" | "leave" | "start") =>
      send({ type: "game", chat: state.viewing, action }),
    stop: (game: string, ms: number) => send({ type: "stop", chat: state.viewing, game, ms }),
  };
}

export type ChatState = ReturnType<typeof useChat>;
