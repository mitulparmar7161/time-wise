import { randomUUID } from "node:crypto";

import { ChatItem, Game, KEEP_DAYS, Media, ROUND_MS, TEAM_CHAT } from "@/lib/chat";
import { cleanName } from "@/lib/team-board";
import { parseHash, publicKey, runCommands } from "@/services/board-store";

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
//   chat:game:<...>                          the game being played there
//   chat:image:<...>                         a picture, see chat-images.ts
type Command = (string | number)[];
export const placeId = ({ teamId, pair }: Place) =>
  pair ? `dm:${teamId}:${[...pair].sort().join("~")}` : `team:${teamId}`;
const messagesKey = (place: Place) => `timewise:chat:${placeId(place)}`;
const gameKey = (place: Place) => `timewise:chat:game:${placeId(place)}`;
const totalKey = (teamId: string) => `timewise:chat:total:${teamId}`;
const inboxKey = (memberId: string) => `timewise:chat:inbox:${memberId}`;
const teamField = (teamId: string) => `team:${teamId}`;
const personField = (teamId: string, from: string) => `dm:${teamId}:${from}`;

const oldest = () => Date.now() - KEEP_SECONDS * 1000;

interface SavedResult {
  id: string;
  name: string;
  ms: number | null;
}

export type SavedItem = { from: string; name: string } & (
  | { kind: "text"; text: string; nonce: string; media?: Media }
  | { kind: "game" }
  | { kind: "result"; players: SavedResult[] }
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
      };
    case "result":
      return {
        ...base,
        kind: "result",
        players: saved.players.map(({ id, name, ms }) => ({ key: publicKey(id), name, ms })),
      };
    default:
      return { ...base, kind: "game" };
  }
}

/** Entries come back as [id, ["m", json]]. */
function parseItems(result: unknown): { id: string; saved: SavedItem }[] {
  return (Array.isArray(result) ? result : []).flatMap(([id, fields]) => {
    try {
      const value = fields?.[1];
      const saved = typeof value === "string" ? JSON.parse(value) : value;
      return saved?.kind ? [{ id: String(id), saved }] : [];
    } catch {
      return [];
    }
  });
}

/** Saves something in a chat and counts it as unread for the others. Returns its id. */
export async function saveItem(place: Place, item: SavedItem): Promise<string> {
  const key = messagesKey(place);
  const other = place.pair?.find((id) => id !== item.from);
  const [id] = await runCommands([
    ["XADD", key, "MAXLEN", "=", MAX_ITEMS, "*", "m", JSON.stringify(item)],
    ["XTRIM", key, "MINID", "=", oldest()],
    ["EXPIRE", key, KEEP_SECONDS],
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

/** A page of messages, oldest first: the latest, the ones after `after`, or before `before`. */
export async function readItems(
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

export const forgetPersonCommands = (memberId: string): Command[] => [["DEL", inboxKey(memberId)]];
export const forgetTeamCommands = (teamId: string): Command[] => [
  ["DEL", messagesKey({ teamId, pair: null }), totalKey(teamId)],
];

const GAME_FIELD = "game";

interface SavedGame {
  id: string;
  state: "lobby" | "running";
  since: number;
  startsAt: number | null;
}

export interface GameState {
  game: SavedGame;
  players: [string, { name: string; joined: number; ms?: number | null }][];
}

export const toGame = ({ game, players }: GameState): Game => ({
  id: game.id,
  state: game.state,
  players: players.map(([id, { name, ms }]) => ({
    key: publicKey(id),
    name,
    isDone: ms !== undefined,
  })),
  startsInMs: game.startsAt && game.startsAt - Date.now(),
});

function parseGame(result: unknown): GameState | null {
  const saved = parseHash(result);
  const game = saved.get(GAME_FIELD) as SavedGame | undefined;
  saved.delete(GAME_FIELD);
  if (!game?.id) return null;

  const endsAt = game.startsAt ? game.startsAt + ROUND_MS + 5_000 : game.since + LOBBY_MS;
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
export async function openGame(place: Place, id: string, name: string) {
  const current = await readGame(place);
  const player = savePlayer(place, id, { name, joined: Date.now() });
  if (current) {
    const isIn = current.players.some(([playerId]) => playerId === id);
    const canJoin = current.game.state === "lobby" && !isIn;
    return { isNew: false, state: canJoin ? await changeGame(place, [player]) : current };
  }
  const game: SavedGame = { id: randomUUID(), state: "lobby", since: Date.now(), startsAt: null };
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

/** `ms` gets the time from how long ago the round started. */
export async function stopGame(
  place: Place,
  id: string,
  gameId: string,
  ms: (seenMs: number) => number | null
) {
  const current = await readGame(place);
  const player = current?.players.find(([playerId]) => playerId === id)?.[1];
  const startsAt = current?.game.startsAt;
  if (!current || !startsAt || current.game.id !== gameId || !player) return null;
  if (player.ms !== undefined) return current;
  return changeGame(place, [savePlayer(place, id, { ...player, ms: ms(Date.now() - startsAt) })]);
}

/** Ends a round. Only the first server to ask gets the players, so results are posted once. */
export async function finishGame(place: Place, gameId: string): Promise<SavedResult[] | null> {
  const [isFirst] = await runCommands([
    ["SET", `timewise:chat:game-over:${gameId}`, 1, "NX", "EX", GAME_SECONDS],
  ]);
  if (!isFirst) return null;
  const [result] = await runCommands([
    ["HGETALL", gameKey(place)],
    ["DEL", gameKey(place)],
  ]);
  const saved = parseHash(result) as Map<string, { name: string; ms?: number | null }>;
  saved.delete(GAME_FIELD);
  return [...saved].map(([id, { name, ms }]) => ({ id, name, ms: ms ?? null }));
}
