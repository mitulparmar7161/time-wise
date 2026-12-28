import { randomInt, randomUUID } from "node:crypto";

import {
  applyNotes,
  ChatItem,
  Game,
  KEEP_DAYS,
  Media,
  Note,
  Notes,
  Preview,
  summarize,
  TEAM_CHAT,
} from "@/lib/chat";
import { Answer, GameKind, getRoundMs, MAX_SEED, Round } from "@/lib/games";
import { cleanName } from "@/lib/team-board";
import { parseFields, parseHash, publicKey, runCommands } from "@/services/board-store";

const DAY_SECONDS = 24 * 60 * 60;
const KEEP_SECONDS = KEEP_DAYS * DAY_SECONDS;
const FORGET_UNREAD_AFTER_SECONDS = 90 * DAY_SECONDS;
const MAX_ITEMS = 500;
const PAGE_SIZE = 50;
const MAX_UNREAD = 99;
const GAME_SECONDS = 15 * 60;
const LOBBY_MS = 10 * 60_000;
const COUNTDOWN_MS = 3_500;

/** A chat: the whole team's, or the one between two people in it. */
export interface Place {
  teamId: string;
  pair: [string, string] | null;
}

// What is stored. Messages are deleted after a week.
//   chat:team:<id>, chat:dm:<id>:<two ids>   the messages
//   chat:total:<team id>                     how many messages the team's chat has had
//   chat:inbox:<member id>                   "team:<id>" -> that total when they last read it,
//                                            "dm:<team>:<from>" -> unread personal messages
//   chat:notes:<...>                         what happened to messages after they were sent:
//                                            "<message>|by:<member id>" -> their reaction,
//                                            "<message>|text" -> what it says after an edit,
//                                            "<message>|deleted" -> whose it was
//   chat:last:<...>                          the last message, for the list of chats
//   chat:game:<...>                          the game being played there
//   chat:image:<...>                         a picture, see chat-images.ts
//   chat:devices:<member id>                 where notifications go, see chat-push.ts
type Command = (string | number)[];
export const placeId = ({ teamId, pair }: Place) =>
  pair ? `dm:${teamId}:${[...pair].sort().join("~")}` : `team:${teamId}`;
const messagesKey = (place: Place) => `timewise:chat:${placeId(place)}`;
const notesKey = (place: Place) => `timewise:chat:notes:${placeId(place)}`;
const lastKey = (place: Place) => `timewise:chat:last:${placeId(place)}`;
export const devicesKey = (memberId: string) => `timewise:chat:devices:${memberId}`;
const gameKey = (place: Place) => `timewise:chat:game:${placeId(place)}`;
const totalKey = (teamId: string) => `timewise:chat:total:${teamId}`;
const inboxKey = (memberId: string) => `timewise:chat:inbox:${memberId}`;
const teamField = (teamId: string) => `team:${teamId}`;
const personField = (teamId: string, from: string) => `dm:${teamId}:${from}`;

const oldest = () => Date.now() - KEEP_SECONDS * 1000;

interface SavedResult {
  id: string;
  name: string;
  answer: Answer;
}
/** From before there were more games. */
interface OldResult {
  id: string;
  name: string;
  ms: number | null;
}
const FIRST_GAME: Round = { kind: "stop", seed: null };

interface SavedQuote {
  id: string;
  name: string;
  text: string;
}

export type SavedItem = { from: string; name: string } & (
  | { kind: "text"; text: string; nonce: string; media?: Media; reply?: SavedQuote }
  | { kind: "game"; game: GameKind }
  | { kind: "result"; round: Round; players: SavedResult[] }
);

/** What browsers get to see, without anyone's real id. */
export function toItem(id: string, saved: SavedItem): ChatItem {
  const base = {
    id,
    at: Number(id.split("-")[0]),
    from: publicKey(saved.from),
    name: cleanName(saved.name),
  };
  switch (saved.kind) {
    case "text":
      return {
        ...base,
        kind: "text",
        text: saved.text,
        nonce: saved.nonce,
        media: saved.media,
        reply: saved.reply,
      };
    case "result":
      return {
        ...base,
        kind: "result",
        round: saved.round,
        players: saved.players.map(({ id, name, answer }) => ({
          key: publicKey(id),
          name,
          answer,
        })),
      };
    default:
      return { ...base, kind: "game", game: saved.game };
  }
}

function withRound(saved: SavedItem): SavedItem {
  if (saved.kind === "game") return { ...saved, game: saved.game ?? FIRST_GAME.kind };
  if (saved.kind !== "result" || saved.round) return saved;
  const players = saved.players as unknown as OldResult[];
  return {
    ...(saved as SavedItem & { kind: "result" }),
    round: FIRST_GAME,
    players: players.map(({ id, name, ms }) => ({
      id,
      name,
      answer: ms === null ? null : { ms, points: 0 },
    })),
  };
}

/** Entries come back as [id, ["m", json]]. */
function parseItems(result: unknown): { id: string; saved: SavedItem }[] {
  return (Array.isArray(result) ? result : []).flatMap(([id, fields]) => {
    try {
      const value = fields?.[1];
      const saved = typeof value === "string" ? JSON.parse(value) : value;
      return saved?.kind ? [{ id: String(id), saved: withRound(saved) }] : [];
    } catch {
      return [];
    }
  });
}

/** What happened to one message, with real ids. */
export interface SavedNote {
  reactions: { by: string; emoji: string; at: number }[];
  text?: string;
  deleted?: { from: string; name: string };
}

/** What browsers get to see. The reaction that was there first comes first. */
export function toNote({ reactions, text, deleted }: SavedNote): Note {
  if (deleted) {
    const { from, name } = deleted;
    return { reactions: [], deleted: { from: publicKey(from), name: cleanName(name) } };
  }
  const byEmoji = new Map<string, string[]>();
  for (const { by, emoji } of [...reactions].sort((a, b) => a.at - b.at)) {
    byEmoji.set(emoji, [...(byEmoji.get(emoji) ?? []), publicKey(by)]);
  }
  return {
    reactions: [...byEmoji].map(([emoji, from]) => ({ emoji, from })),
    text,
  };
}

const REACTION = "by:";
const reactionField = (id: string, memberId: string) => `${id}|${REACTION}${memberId}`;
const textField = (id: string) => `${id}|text`;
const deletedField = (id: string) => `${id}|deleted`;

function parseNotes(result: unknown) {
  const notes = new Map<string, SavedNote & { fields: string[] }>();
  for (const [field, value] of parseHash(result)) {
    const split = field.indexOf("|");
    const [id, what] = [field.slice(0, split), field.slice(split + 1)];
    if (split < 0 || value === null) continue;
    const note = notes.get(id) ?? { reactions: [], fields: [] };
    notes.set(id, note);
    note.fields.push(field);
    if (what === "text") note.text = String(value);
    else if (what === "deleted") note.deleted = value as SavedNote["deleted"];
    else if (what.startsWith(REACTION)) {
      const { emoji, at } = value as { emoji: string; at: number };
      note.reactions.push({ by: what.slice(REACTION.length), emoji, at });
    }
  }
  return notes;
}

type SavedPreview = Preview & { nonce?: string };

const saveLast = (place: Place, preview: SavedPreview): Command => [
  "SET",
  lastKey(place),
  JSON.stringify(preview),
  "EX",
  KEEP_SECONDS,
];

const toPreview = (saved: SavedPreview): Preview => ({
  at: saved.at,
  from: publicKey(saved.from),
  name: cleanName(saved.name),
  text: saved.text,
  isDeleted: saved.isDeleted,
  isResult: saved.isResult,
});

/** Saves something in a chat and counts it as unread for the others. Returns its id. */
export async function saveItem(place: Place, item: SavedItem): Promise<string> {
  const key = messagesKey(place);
  const other = place.pair?.find((id) => id !== item.from);
  const [id] = await runCommands([
    ["XADD", key, "MAXLEN", "=", MAX_ITEMS, "*", "m", JSON.stringify(item)],
    ["XTRIM", key, "MINID", "=", oldest()],
    ["EXPIRE", key, KEEP_SECONDS],
    saveLast(place, {
      at: Date.now(),
      from: item.from,
      name: item.name,
      text: summarize(item),
      nonce: item.kind === "text" ? item.nonce : undefined,
      isResult: item.kind === "result" || undefined,
    }),
    ...(other
      ? [
          ["HINCRBY", inboxKey(other), personField(place.teamId, item.from), 1],
          ["EXPIRE", inboxKey(other), FORGET_UNREAD_AFTER_SECONDS],
        ]
      : [
          ["INCR", totalKey(place.teamId)],
          ["EXPIRE", totalKey(place.teamId), FORGET_UNREAD_AFTER_SECONDS],
        ]),
  ]);
  return String(id);
}

/** The last message in each of someone's chats, by the key they know the chat by. */
export async function readPreviews(
  memberId: string,
  teamId: string,
  otherIds: string[]
): Promise<Record<string, Preview>> {
  const chats = [
    { chat: TEAM_CHAT, place: { teamId, pair: null } },
    ...otherIds.map((id) => ({
      chat: publicKey(id),
      place: { teamId, pair: [memberId, id] as [string, string] },
    })),
  ];
  const [saved] = await runCommands([["MGET", ...chats.map(({ place }) => lastKey(place))]]);
  const previews = parseFields(
    chats.map(({ chat }) => chat),
    saved
  ) as Map<string, SavedPreview>;
  return Object.fromEntries([...previews].map(([chat, preview]) => [chat, toPreview(preview)]));
}

/** A page of messages as they are now, and what happened to any message in the chat. */
export async function readPage(
  place: Place,
  { after, before }: { after?: string; before?: string }
) {
  const [{ items, hasOlder }, [savedNotes]] = await Promise.all([
    readItems(place, { after, before }),
    runCommands([["HGETALL", notesKey(place)]]),
  ]);
  const all = parseNotes(savedNotes);
  const outdated = [...all].filter(([id]) => Number(id.split("-")[0]) < oldest());
  if (outdated.length) {
    const fields = outdated.flatMap(([, note]) => note.fields);
    await runCommands([["HDEL", notesKey(place), ...fields]]);
    outdated.forEach(([id]) => all.delete(id));
  }
  const notes: Notes = Object.fromEntries([...all].map(([id, note]) => [id, toNote(note)]));
  return {
    items: items.map(({ id, saved }) => applyNotes(toItem(id, saved), notes)),
    notes,
    hasOlder,
  };
}

/** One message that someone wrote, and what happened to it. Null when it's not there any more. */
async function readMessage(place: Place, id: string) {
  const [found, savedNotes] = await runCommands([
    ["XRANGE", messagesKey(place), id, id],
    ["HGETALL", notesKey(place)],
  ]);
  const [item] = parseItems(found);
  const note = parseNotes(savedNotes).get(id);
  if (item?.saved.kind !== "text" || note?.deleted) return null;
  return { saved: item.saved, note };
}

export async function readQuote(place: Place, id: string): Promise<SavedQuote | undefined> {
  const message = await readMessage(place, id);
  if (!message) return undefined;
  const { saved, note } = message;
  return { id, name: saved.name, text: summarize({ ...saved, text: note?.text ?? saved.text }) };
}

/** Runs commands on the notes and returns what they say about one message after that. */
async function changeNotes(place: Place, id: string, commands: Command[]) {
  const key = notesKey(place);
  const results = await runCommands([...commands, ["EXPIRE", key, KEEP_SECONDS], ["HGETALL", key]]);
  return parseNotes(results.at(-1)).get(id) ?? null;
}

/** Changes the list of chats too when it was the last message. */
async function changeLast(place: Place, nonce: string, change: Partial<SavedPreview>) {
  const [saved] = await runCommands([["GET", lastKey(place)]]);
  const last = parseFields(["last"], [saved]).get("last") as SavedPreview | undefined;
  if (!last || last.nonce !== nonce) return undefined;
  const preview = { ...last, ...change };
  await runCommands([saveLast(place, preview)]);
  return toPreview(preview);
}

/** False when the message isn't there any more. */
export async function reactTo(place: Place, id: string, memberId: string, emoji: string | null) {
  if (!(await readMessage(place, id))) return false;
  const field = reactionField(id, memberId);
  const note = await changeNotes(place, id, [
    emoji === null
      ? ["HDEL", notesKey(place), field]
      : ["HSET", notesKey(place), field, JSON.stringify({ emoji, at: Date.now() })],
  ]);
  return { note };
}

/** Only your own. False when it isn't, or when nothing would be left of it. */
export async function editItem(place: Place, id: string, memberId: string, text: string) {
  const message = await readMessage(place, id);
  if (message?.saved.from !== memberId || (!text && !message.saved.media)) return false;
  const { nonce, media } = message.saved;
  const note = await changeNotes(place, id, [
    ["HSET", notesKey(place), textField(id), JSON.stringify(text)],
  ]);
  const preview = await changeLast(place, nonce, {
    text: summarize({ kind: "text", text, media }),
  });
  return { note, preview };
}

/** Only your own. What it said is deleted for good, and only the note that it was there stays. */
export async function deleteItem(place: Place, id: string, memberId: string) {
  const message = await readMessage(place, id);
  if (message?.saved.from !== memberId) return false;
  const { nonce, media, name } = message.saved;
  const key = notesKey(place);
  const deleted = JSON.stringify({ from: memberId, name });
  const note = await changeNotes(place, id, [
    ["HSET", key, deletedField(id), deleted],
    ["XDEL", messagesKey(place), id],
    ...(message.note ? [["HDEL", key, ...message.note.fields]] : []),
  ]);
  const preview = await changeLast(place, nonce, { text: "", isDeleted: true });
  return { note, preview, media };
}

/** A page of messages, oldest first: the latest, the ones after `after`, or before `before`. */
async function readItems(
  place: Place,
  { after, before }: { after?: string; before?: string } = {}
) {
  const key = messagesKey(place);
  const command: Command = after
    ? ["XRANGE", key, `(${after}`, "+", "COUNT", MAX_ITEMS]
    : ["XREVRANGE", key, before ? `(${before}` : "+", oldest(), "COUNT", PAGE_SIZE + 1];
  const [result] = await runCommands([command]);

  const items = parseItems(result);
  if (after) return { items, hasOlder: false };
  return { items: items.slice(0, PAGE_SIZE).reverse(), hasOlder: items.length > PAGE_SIZE };
}

/** Something this person already sent, for when they don't know if it arrived. */
export async function findSent(place: Place, from: string, nonce: string) {
  const { items } = await readItems(place);
  return items.find(
    ({ saved }) => saved.kind === "text" && saved.from === from && saved.nonce === nonce
  );
}

export async function markRead(memberId: string, { teamId, pair }: Place) {
  const other = pair?.find((id) => id !== memberId);
  if (other) {
    await runCommands([["HDEL", inboxKey(memberId), personField(teamId, other)]]);
    return;
  }
  const [total] = await runCommands([["GET", totalKey(teamId)]]);
  if (!total) return;
  await runCommands([
    ["HSET", inboxKey(memberId), teamField(teamId), String(total)],
    ["EXPIRE", inboxKey(memberId), FORGET_UNREAD_AFTER_SECONDS],
  ]);
}

export const unreadCommands = (memberId: string, teamIds: string[]): Command[] => [
  ["HGETALL", inboxKey(memberId)],
  ["MGET", ...teamIds.map(totalKey)],
];

/** For each team, the unread messages in its chat and from each person, by their real id. */
export function parseUnread(
  teamIds: string[],
  [savedInbox, savedTotals]: unknown[]
): Map<string, Record<string, number>> {
  const inbox = parseHash(savedInbox);
  const totals = Array.isArray(savedTotals) ? savedTotals : [];
  return new Map(
    teamIds.map((teamId, i) => {
      const total = Number(totals[i]) || 0;
      const read = Number(inbox.get(teamField(teamId))) || 0;
      // The count starts again when a chat was quiet for long
      const unread: Record<string, number> = { [TEAM_CHAT]: read > total ? total : total - read };
      const start = personField(teamId, "");
      for (const [field, count] of inbox) {
        if (field.startsWith(start)) unread[field.slice(start.length)] = Number(count) || 0;
      }
      for (const chat of Object.keys(unread)) unread[chat] = Math.min(unread[chat], MAX_UNREAD);
      return [teamId, unread];
    })
  );
}

export async function readUnread(memberId: string, teamId: string) {
  const results = await runCommands(unreadCommands(memberId, [teamId]));
  return parseUnread([teamId], results).get(teamId) ?? {};
}

export const forgetPersonCommands = (memberId: string): Command[] => [
  ["DEL", inboxKey(memberId), devicesKey(memberId)],
];
export function forgetTeamCommands(teamId: string): Command[] {
  const place = { teamId, pair: null };
  return [["DEL", messagesKey(place), notesKey(place), lastKey(place), totalKey(teamId)]];
}

const GAME_FIELD = "game";

interface SavedGame {
  id: string;
  round: Round;
  state: "lobby" | "running";
  since: number;
  startsAt: number | null;
}

export interface GameState {
  game: SavedGame;
  /** Without an answer while they're still playing. */
  players: [string, { name: string; joined: number; answer?: Answer }][];
}

export const toGame = ({ game, players }: GameState): Game => ({
  id: game.id,
  round: game.round,
  state: game.state,
  players: players.map(([id, { name, answer }]) => ({
    key: publicKey(id),
    name,
    isDone: answer !== undefined,
  })),
  startsInMs: game.startsAt && game.startsAt - Date.now(),
});

function parseGame(result: unknown): GameState | null {
  const saved = parseHash(result);
  const game = saved.get(GAME_FIELD) as SavedGame | undefined;
  saved.delete(GAME_FIELD);
  if (!game?.id || !game.round) return null;

  const endsAt = game.startsAt
    ? game.startsAt + getRoundMs(game.round) + 5_000
    : game.since + LOBBY_MS;
  if (Date.now() > endsAt) return null;
  const players = ([...saved] as GameState["players"]).sort((a, b) => a[1].joined - b[1].joined);
  return { game, players };
}

export async function readGame(place: Place): Promise<GameState | null> {
  const [result] = await runCommands([["HGETALL", gameKey(place)]]);
  return parseGame(result);
}

/** Runs commands on the game and returns how it stands after them. */
async function changeGame(place: Place, commands: Command[]) {
  const key = gameKey(place);
  const results = await runCommands([...commands, ["EXPIRE", key, GAME_SECONDS], ["HGETALL", key]]);
  return parseGame(results.at(-1));
}

const savePlayer = (place: Place, id: string, player: object): Command => [
  "HSET",
  gameKey(place),
  id,
  JSON.stringify(player),
];
const saveGame = (place: Place, game: SavedGame): Command => [
  "HSET",
  gameKey(place),
  GAME_FIELD,
  JSON.stringify(game),
];

/** Opens a game that others can join, or joins the one that's already open. */
export async function openGame(place: Place, id: string, name: string, kind: GameKind) {
  const current = await readGame(place);
  const player = savePlayer(place, id, { name, joined: Date.now() });
  if (current) {
    const isIn = current.players.some(([playerId]) => playerId === id);
    const canJoin = current.game.state === "lobby" && !isIn;
    return { isNew: false, state: canJoin ? await changeGame(place, [player]) : current };
  }
  const game: SavedGame = {
    id: randomUUID(),
    round: { kind, seed: randomInt(MAX_SEED) },
    state: "lobby",
    since: Date.now(),
    startsAt: null,
  };
  const state = await changeGame(place, [["DEL", gameKey(place)], saveGame(place, game), player]);
  return { isNew: true, state };
}

/** Only before the start. The game closes when nobody is left. */
export async function leaveGame(place: Place, id: string) {
  const current = await readGame(place);
  if (current?.game.state !== "lobby") return current;
  if (current.players.some(([playerId]) => playerId !== id)) {
    return changeGame(place, [["HDEL", gameKey(place), id]]);
  }
  await runCommands([["DEL", gameKey(place)]]);
  return null;
}

/** Anyone who joined can start the round, so it never waits for someone who went away. */
export async function startGame(place: Place, id: string) {
  const current = await readGame(place);
  const isIn = current?.players.some(([playerId]) => playerId === id);
  if (current?.game.state !== "lobby" || !isIn) return current;
  return changeGame(place, [
    saveGame(place, { ...current.game, state: "running", startsAt: Date.now() + COUNTDOWN_MS }),
  ]);
}

/** Only the first answer counts. `toAnswer` gets how long ago the round started. */
export async function answerGame(
  place: Place,
  id: string,
  gameId: string,
  toAnswer: (round: Round, seenMs: number) => Answer
) {
  const current = await readGame(place);
  const player = current?.players.find(([playerId]) => playerId === id)?.[1];
  const startsAt = current?.game.startsAt;
  if (!current || !startsAt || current.game.id !== gameId || !player) return null;
  if (player.answer !== undefined) return current;
  const answer = toAnswer(current.game.round, Date.now() - startsAt);
  return changeGame(place, [savePlayer(place, id, { ...player, answer })]);
}

/** Ends a round. Only the first server to ask gets the players, so results are posted once. */
export async function finishGame(
  place: Place,
  gameId: string
): Promise<{ round: Round; players: SavedResult[] } | null> {
  const [isFirst] = await runCommands([
    ["SET", `timewise:chat:game-over:${gameId}`, 1, "NX", "EX", GAME_SECONDS],
  ]);
  if (!isFirst) return null;
  const [result] = await runCommands([
    ["HGETALL", gameKey(place)],
    ["DEL", gameKey(place)],
  ]);
  const saved = parseHash(result) as Map<string, { name: string; answer?: Answer }>;
  const game = saved.get(GAME_FIELD) as unknown as SavedGame | undefined;
  saved.delete(GAME_FIELD);
  if (!game) return null;
  return {
    round: game.round,
    players: [...saved].map(([id, { name, answer }]) => ({ id, name, answer: answer ?? null })),
  };
}
