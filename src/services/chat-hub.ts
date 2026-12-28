import { randomUUID } from "node:crypto";

import type { WebSocket } from "ws";

import {
  ClientMessage,
  CLOSE_OUT,
  CLOSE_RENEW,
  CLOSE_TOO_MUCH,
  parseClientMessage,
  RefusedReason,
  ServerMessage,
  summarize,
  TEAM_CHAT,
} from "@/lib/chat";
import { getRoundMs, rankPlayers, toFairAnswer } from "@/lib/games";
import { publicKey } from "@/services/board-store";
import { ChatEvent, listenForEvents, publishEvent } from "@/services/chat-events";
import { deleteImage } from "@/services/chat-images";
import { notify } from "@/services/chat-push";
import {
  answerGame,
  deleteItem,
  editItem,
  findSent,
  finishGame,
  GameState,
  leaveGame,
  markRead,
  openGame,
  Place,
  reactTo,
  readGame,
  readPage,
  readPreviews,
  readQuote,
  readUnread,
  SavedItem,
  saveItem,
  startGame,
  toGame,
  toItem,
  toNote,
} from "@/services/chat-store";
import { areInTeam, readMemberIds, readPeople } from "@/services/teams";

/** Vercel ends a connection after 5 minutes. Closing just before lets browsers reconnect at once. */
const RENEW_AFTER_MS = 285_000;
const PING_EVERY_MS = 30_000;
const LISTEN_WAIT_MS = 3_000;
const WINDOW_MS = 10_000;
const MAX_SENT_PER_WINDOW = 8;
/** Reactions, edits and deleted messages. */
const MAX_CHANGES_PER_WINDOW = 25;
const MAX_MESSAGES_PER_WINDOW = 80;
/** Exactly one emoji, whichever it is. */
const EMOJI = new RegExp("^\\p{RGI_Emoji}$", "v");
/** For answers that are still on their way when a round ends. */
const LAST_CALL_MS = 1_500;

interface Client {
  socket: WebSocket;
  memberId: string;
  teamId: string;
  teamName: string;
  /** Everyone in the team, by the key browsers know them by. */
  people: Map<string, { id: string; name: string }>;
  viewing: string | null;
  /** Something arrived in the chat they're looking at since it was marked as read. */
  hasNewRead: boolean;
  recent: { at: number; type: ClientMessage["type"] }[];
  /** Notifications that are being sent. Nobody has to wait for them. */
  sending: Set<Promise<void>>;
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
    switch (event.type) {
      case "item":
        if (client.viewing === chat) client.hasNewRead = true;
        send(client, { type: "item", chat, item: toItem(event.id, event.item) });
        break;
      case "note": {
        const { id, note, preview } = event;
        send(client, { type: "note", chat, id, note: note && toNote(note), preview });
        break;
      }
      case "typing":
        if (event.memberId === client.memberId) break;
        send(client, { type: "typing", chat, from: publicKey(event.memberId) });
        break;
      case "game":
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

/** Tells the others about a message, also when they don't have the chat open. */
function tell(client: Client, place: Place, item: SavedItem) {
  const { teamId, teamName, memberId } = client;
  const sending: Promise<void> = (async () => {
    const people = place.pair ?? (await readMemberIds(teamId));
    await notify(
      people.filter((id) => id !== memberId),
      {
        teamId,
        teamName,
        chat: place.pair ? publicKey(memberId) : TEAM_CHAT,
        name: item.name,
        text: summarize(item),
      }
    );
  })()
    .catch(() => {}) // They still see it on the button
    .finally(() => client.sending.delete(sending));
  client.sending.add(sending);
}

const shareGame = (place: Place, state: GameState | null) =>
  broadcast({ source: server, ...place, type: "game", state });

/** Every server with players ends the round, in case another one has gone away. */
function watchRound(place: Place, { game }: GameState) {
  if (rounds.has(game.id) || !game.startsAt) return;
  const wait = game.startsAt + getRoundMs(game.round) + LAST_CALL_MS - Date.now();
  rounds.set(
    game.id,
    setTimeout(() => void endRound(place, game.id).catch(() => {}), Math.max(0, wait))
  );
}

async function endRound(place: Place, gameId: string) {
  clearTimeout(rounds.get(gameId));
  rounds.delete(gameId);
  const finished = await finishGame(place, gameId);
  if (!finished?.players.length) return;
  const { round } = finished;
  const players = rankPlayers(round, finished.players);
  const [{ id: from, name }] = players;
  await post(place, { from, name, kind: "result", round, players });
  await shareGame(place, null);
}

async function loadPeople(client: Client) {
  const { teamName, people } = await readPeople(client.teamId);
  client.teamName = teamName;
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

/** Not worth asking the database about. Someone who was removed is disconnected anyway. */
async function shareTyping({ teamId, memberId, people }: Client, chat: string) {
  const other = people.get(chat)?.id;
  if (chat !== TEAM_CHAT && (!other || other === memberId)) return;
  const pair: Place["pair"] = other ? [memberId, other] : null;
  await broadcast({ source: server, teamId, pair, type: "typing", memberId });
}

type Change = Extract<ClientMessage, { type: "edit" | "delete" | "react" }>;

/** Changes a message for everyone in the chat. */
async function changeItem({ memberId }: Client, place: Place, message: Change) {
  const { type, id } = message;
  if (type === "react") {
    if (message.emoji !== null && !EMOJI.test(message.emoji)) return;
    const changed = await reactTo(place, id, memberId, message.emoji);
    if (!changed) throw new Refusal("deleted");
    await broadcast({ source: server, ...place, type: "note", id, note: changed.note });
    return;
  }
  if (type === "edit") {
    const changed = await editItem(place, id, memberId, message.text);
    if (!changed) throw new Refusal("deleted");
    await broadcast({ source: server, ...place, type: "note", id, ...changed });
    return;
  }
  const deleted = await deleteItem(place, id, memberId);
  if (!deleted) throw new Refusal("deleted");
  const { media, ...change } = deleted;
  await broadcast({ source: server, ...place, type: "note", id, ...change });
  if (media?.type === "image") await deleteImage(place, media.id);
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
  if (message.type === "typing") return shareTyping(client, chat);
  const place = await findPlace(client, chat);
  const name = client.people.get(publicKey(memberId))?.name ?? "";

  if (message.type === "history") {
    const { after, before } = message;
    const [{ items, notes, hasOlder }, state] = await Promise.all([
      readPage(place, { after, before }),
      before ? null : readGame(place),
    ]);
    send(client, {
      type: "history",
      chat,
      part: after ? "newer" : before ? "older" : "latest",
      items,
      notes,
      hasOlder,
      game: state && toGame(state),
    });
  } else if (message.type === "send") {
    const { text, nonce, media, again } = message;
    const sent = again ? await findSent(place, memberId, nonce) : null;
    if (sent) return send(client, { type: "item", chat, item: toItem(sent.id, sent.saved) });
    const reply = message.reply ? await readQuote(place, message.reply) : undefined;
    const item: SavedItem = { from: memberId, name, kind: "text", text, nonce, media, reply };
    await post(place, item);
    tell(client, place, item);
  } else if (message.type === "edit" || message.type === "delete" || message.type === "react") {
    await changeItem(client, place, message);
  } else if (message.type === "game") {
    if (message.action === "open") {
      const { isNew, state } = await openGame(place, memberId, name, message.kind);
      if (isNew) {
        const item: SavedItem = { from: memberId, name, kind: "game", game: message.kind };
        await post(place, item);
        tell(client, place, item);
      }
      await shareGame(place, state);
    } else if (message.action === "join") {
      const current = await readGame(place);
      const state = current
        ? (await openGame(place, memberId, name, current.game.round.kind)).state
        : null;
      await shareGame(place, state);
    } else {
      const change = message.action === "leave" ? leaveGame : startGame;
      await shareGame(place, await change(place, memberId));
    }
  } else {
    const state = await answerGame(place, memberId, message.game, (round, seenMs) =>
      toFairAnswer(round, message, seenMs)
    );
    if (!state) return;
    await shareGame(place, state);
    const isOver = state.players.every(([, { answer }]) => answer !== undefined);
    if (isOver) await endRound(place, state.game.id);
  }
}

/** False when someone sends more than a person could. */
function isWithinLimits(client: Client, message: ClientMessage) {
  const now = Date.now();
  client.recent = client.recent.filter(({ at }) => now - at < WINDOW_MS);
  client.recent.push({ at: now, type: message.type });
  if (client.recent.length > MAX_MESSAGES_PER_WINDOW) {
    client.socket.close(CLOSE_TOO_MUCH);
    return false;
  }
  const count = (...types: ClientMessage["type"][]) =>
    client.recent.filter(({ type }) => types.includes(type)).length;
  switch (message.type) {
    case "send":
      return count("send") <= MAX_SENT_PER_WINDOW;
    case "edit":
    case "delete":
    case "react":
      return count("edit", "delete", "react") <= MAX_CHANGES_PER_WINDOW;
    default:
      return true;
  }
}

/** Runs one browser's connection. Resolves when it has closed and everything is saved. */
export async function runConnection(socket: WebSocket, memberId: string | null, teamId: string) {
  const client: Client = {
    socket,
    memberId: memberId ?? "",
    teamId,
    teamName: "",
    people: new Map(),
    viewing: null,
    hasNewRead: false,
    recent: [],
    sending: new Set(),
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
    const otherIds = [...client.people.values()].map(({ id }) => id);
    const [unread, previews] = await Promise.all([
      readUnread(client.memberId, teamId),
      readPreviews(
        client.memberId,
        teamId,
        otherIds.filter((id) => id !== client.memberId)
      ),
    ]);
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
      previews,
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
        if (message.type === "view" || message.type === "typing") return;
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
  await Promise.all(client.sending);
}
