import { randomUUID } from "node:crypto";

import type { WebSocket } from "ws";

import {
  ClientMessage,
  CLOSE_OUT,
  CLOSE_RENEW,
  CLOSE_TOO_MUCH,
  fairTime,
  parseClientMessage,
  rankPlayers,
  RefusedReason,
  ROUND_MS,
  ServerMessage,
  TEAM_CHAT,
} from "@/lib/chat";
import { publicKey } from "@/services/board-store";
import { ChatEvent, listenForEvents, publishEvent } from "@/services/chat-events";
import {
  findSent,
  finishGame,
  GameState,
  leaveGame,
  markRead,
  openGame,
  Place,
  readGame,
  readItems,
  readUnread,
  SavedItem,
  saveItem,
  startGame,
  stopGame,
  toGame,
  toItem,
} from "@/services/chat-store";
import { areInTeam, readPeople } from "@/services/teams";

/** Vercel ends a connection after 5 minutes. Closing just before lets browsers reconnect at once. */
const RENEW_AFTER_MS = 285_000;
const PING_EVERY_MS = 30_000;
const LISTEN_WAIT_MS = 3_000;
const WINDOW_MS = 10_000;
const MAX_SENT_PER_WINDOW = 8;
const MAX_MESSAGES_PER_WINDOW = 80;
/** For answers that are still on their way when a round ends. */
const LAST_CALL_MS = 1_500;

interface Client {
  socket: WebSocket;
  memberId: string;
  teamId: string;
  /** Everyone in the team, by the key browsers know them by. */
  people: Map<string, { id: string; name: string }>;
  viewing: string | null;
  /** Something arrived in the chat they're looking at since it was marked as read. */
  hasNewRead: boolean;
  recent: { at: number; isText: boolean }[];
}

class Refusal extends Error {
  constructor(readonly reason: RefusedReason) {
    super(reason);
  }
}

const server = randomUUID();
const clients = new Set<Client>();
const rounds = new Map<string, NodeJS.Timeout>();
let listening: { stop: AbortController; isReady: Promise<void> } | null = null;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function send({ socket }: Client, message: ServerMessage) {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

/** Hears from the other servers for as long as someone is connected to this one. */
function startListening(): Promise<void> {
  if (listening) return listening.isReady;
  const stop = new AbortController();
  let markReady = () => {};
  const isReady = new Promise<void>((resolve) => (markReady = resolve));
  listening = { stop, isReady };

  void (async () => {
    let failures = 0;
    let hasListened = false;
    while (!stop.signal.aborted) {
      const onReady = () => {
        failures = 0;
        if (hasListened) clients.forEach((client) => send(client, { type: "resync" }));
        hasListened = true;
        markReady();
      };
      await listenForEvents(stop.signal, onReady, (event) => {
        if (event.source !== server) deliver(event);
      }).catch(() => {});
      if (!stop.signal.aborted) await sleep(Math.min(500 * 2 ** failures++, 10_000));
    }
  })();
  return isReady;
}

function stopListening() {
  listening?.stop.abort();
  listening = null;
}

/** For someone who isn't in the team. Nothing more is saved about them. */
function turnAway(client: Client) {
  client.viewing = null;
  client.socket.close(CLOSE_OUT);
}

/** Passes something on to the people connected here who may see it. */
function deliver(event: ChatEvent) {
  for (const client of clients) {
    if (client.teamId !== event.teamId) continue;
    if (event.type === "gone") {
      if (client.memberId === event.memberId) turnAway(client);
      continue;
    }
    if (event.pair && !event.pair.includes(client.memberId)) continue;

    const other = event.pair?.find((id) => id !== client.memberId);
    const chat = other ? publicKey(other) : TEAM_CHAT;
    if (event.type === "item") {
      if (client.viewing === chat) client.hasNewRead = true;
      send(client, { type: "item", chat, item: toItem(event.id, event.item) });
    } else {
      send(client, { type: "game", chat, game: event.state && toGame(event.state) });
    }
  }
  if (event.type === "game" && event.state?.game.state === "running") {
    watchRound({ teamId: event.teamId, pair: event.pair }, event.state);
  }
}

async function broadcast(event: ChatEvent) {
  deliver(event);
  // Without this, people on other servers see it when they next ask for what's new
  await publishEvent(event).catch(() => {});
}

async function post(place: Place, item: SavedItem) {
  const id = await saveItem(place, item);
  await broadcast({ source: server, ...place, type: "item", id, item });
}

const shareGame = (place: Place, state: GameState | null) =>
  broadcast({ source: server, ...place, type: "game", state });

/** Every server with players ends the round, in case another one has gone away. */
function watchRound(place: Place, { game }: GameState) {
  if (rounds.has(game.id) || !game.startsAt) return;
  const wait = game.startsAt + ROUND_MS + LAST_CALL_MS - Date.now();
  rounds.set(
    game.id,
    setTimeout(() => void endRound(place, game.id).catch(() => {}), Math.max(0, wait))
  );
}

async function endRound(place: Place, gameId: string) {
  clearTimeout(rounds.get(gameId));
  rounds.delete(gameId);
  const players = await finishGame(place, gameId);
  if (!players?.length) return;
  const ranked = rankPlayers(players);
  await post(place, { from: ranked[0].id, name: ranked[0].name, kind: "result", players: ranked });
  await shareGame(place, null);
}

async function loadPeople(client: Client) {
  const people = await readPeople(client.teamId);
  client.people = new Map([...people].map(([id, name]) => [publicKey(id), { id, name }]));
}

/** The chat a browser means, once it's clear that they may use it. */
async function findPlace(client: Client, chat: string): Promise<Place> {
  const { teamId, memberId } = client;
  if (chat === TEAM_CHAT) {
    if (await areInTeam(teamId, [memberId])) return { teamId, pair: null };
    turnAway(client);
    throw new Refusal("gone");
  }
  if (!client.people.has(chat)) await loadPeople(client);
  const other = client.people.get(chat)?.id;
  if (!other || other === memberId || !(await areInTeam(teamId, [memberId, other]))) {
    throw new Refusal("gone");
  }
  return { teamId, pair: [memberId, other] };
}

async function saveRead(client: Client) {
  if (!client.viewing || !client.hasNewRead) return;
  client.hasNewRead = false;
  const other = client.people.get(client.viewing)?.id;
  if (client.viewing !== TEAM_CHAT && !other) return;
  await markRead(client.memberId, {
    teamId: client.teamId,
    pair: other ? [client.memberId, other] : null,
  });
}

async function answer(client: Client, message: ClientMessage) {
  const { memberId } = client;
  if (message.type === "view") {
    await saveRead(client);
    client.viewing = message.chat;
    client.hasNewRead = message.chat !== null;
    await saveRead(client);
    return;
  }

  const { chat } = message;
  const place = await findPlace(client, chat);
  const name = client.people.get(publicKey(memberId))?.name ?? "";

  if (message.type === "history") {
    const { after, before } = message;
    const [{ items, hasOlder }, state] = await Promise.all([
      readItems(place, { after, before }),
      before ? null : readGame(place),
    ]);
    send(client, {
      type: "history",
      chat,
      part: after ? "newer" : before ? "older" : "latest",
      items: items.map(({ id, saved }) => toItem(id, saved)),
      hasOlder,
      game: state && toGame(state),
    });
  } else if (message.type === "send") {
    const { text, nonce, media, again } = message;
    const sent = again ? await findSent(place, memberId, nonce) : null;
    if (sent) send(client, { type: "item", chat, item: toItem(sent.id, sent.saved) });
    else await post(place, { from: memberId, name, kind: "text", text, nonce, media });
  } else if (message.type === "game") {
    if (message.action === "open") {
      const { isNew, state } = await openGame(place, memberId, name);
      if (isNew) await post(place, { from: memberId, name, kind: "game" });
      await shareGame(place, state);
    } else if (message.action === "join") {
      const current = await readGame(place);
      const state = current ? (await openGame(place, memberId, name)).state : null;
      await shareGame(place, state);
    } else {
      const change = message.action === "leave" ? leaveGame : startGame;
      await shareGame(place, await change(place, memberId));
    }
  } else {
    const state = await stopGame(place, memberId, message.game, (seenMs) =>
      fairTime(message.ms, seenMs)
    );
    if (!state) return;
    await shareGame(place, state);
    if (state.players.every(([, { ms }]) => ms !== undefined)) await endRound(place, state.game.id);
  }
}

/** False when someone sends more than a person could. */
function isWithinLimits(client: Client, message: ClientMessage) {
  const now = Date.now();
  client.recent = client.recent.filter(({ at }) => now - at < WINDOW_MS);
  client.recent.push({ at: now, isText: message.type === "send" });
  if (client.recent.length > MAX_MESSAGES_PER_WINDOW) client.socket.close(CLOSE_TOO_MUCH);
  if (message.type !== "send") return client.recent.length <= MAX_MESSAGES_PER_WINDOW;
  return client.recent.filter(({ isText }) => isText).length <= MAX_SENT_PER_WINDOW;
}

/** Runs one browser's connection. Resolves when it has closed and everything is saved. */
export async function runConnection(socket: WebSocket, memberId: string | null, teamId: string) {
  const client: Client = {
    socket,
    memberId: memberId ?? "",
    teamId,
    people: new Map(),
    viewing: null,
    hasNewRead: false,
    recent: [],
  };

  let isAlive = true;
  socket.on("pong", () => (isAlive = true));
  const pings = setInterval(() => {
    if (!isAlive) return socket.terminate();
    isAlive = false;
    socket.ping();
  }, PING_EVERY_MS);
  const renewal = setTimeout(() => socket.close(CLOSE_RENEW), RENEW_AFTER_MS);

  const setUp = (async () => {
    if (memberId) await loadPeople(client);
    if (!client.people.has(publicKey(client.memberId))) return turnAway(client);
    clients.add(client);
    // Listening first means nothing falls between the history and the live messages
    await Promise.race([startListening(), sleep(LISTEN_WAIT_MS)]);
    const unread = await readUnread(client.memberId, teamId);
    send(client, {
      type: "ready",
      you: publicKey(client.memberId),
      gifKey: process.env.GIPHY_API_KEY || null,
      unread: Object.fromEntries(
        Object.entries(unread).map(([from, count]) => [
          from === TEAM_CHAT ? from : publicKey(from),
          count,
        ])
      ),
    });
  })().catch(() => socket.close(1011));

  // One at a time, so messages stay in the order they were typed
  let queue: Promise<unknown> = setUp;
  socket.on("message", (data) => {
    const message = parseClientMessage(String(data));
    if (!message) return;
    const isAllowed = isWithinLimits(client, message);
    queue = queue
      .then(() => {
        if (!clients.has(client)) return;
        if (!isAllowed) throw new Refusal("too-fast");
        return answer(client, message);
      })
      .catch((error) => {
        if (message.type === "view") return;
        send(client, {
          type: "refused",
          chat: message.chat,
          nonce: message.type === "send" ? message.nonce : undefined,
          reason: error instanceof Refusal ? error.reason : "error",
        });
      });
  });

  await new Promise<void>((resolve) => {
    socket.on("close", () => resolve());
    socket.on("error", () => socket.terminate());
  });
  clearInterval(pings);
  clearTimeout(renewal);
  await queue;
  clients.delete(client);
  if (!clients.size) stopListening();
  await saveRead(client).catch(() => {});
}
