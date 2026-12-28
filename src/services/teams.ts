import { randomBytes } from "node:crypto";

import { workDateInIndia } from "@/lib/attendance";
import { TEAM_CHAT } from "@/lib/chat";
import { assignLooks, DEFAULT_LOOK, pickFreeLook, SandLook } from "@/lib/sand-look";
import {
  BoardMember,
  BoardTeam,
  BoardUpdate,
  cleanName,
  EVERYONE,
  parseBoardUpdate,
  parseInviteCode,
  sortMembers,
} from "@/lib/team-board";
import {
  isSameSecret,
  parseFields,
  parseHash,
  publicKey,
  runCommands,
} from "@/services/board-store";
import { announceRemoval } from "@/services/chat-events";
import {
  forgetPersonCommands,
  forgetTeamCommands,
  markRead,
  parseUnread,
  Place,
  unreadCommands,
} from "@/services/chat-store";

const DAY_SECONDS = 24 * 60 * 60;
const FORGET_PERSON_AFTER_DAYS = 30;
/** Counted from the last day someone in the team opened it. */
const FORGET_TEAM_AFTER_SECONDS = 90 * DAY_SECONDS;
export const MAX_TEAMS = 10;
export const MAX_MEMBERS = 60;
/** Per internet connection, so nobody can fill up the database. An office often shares one. */
const MAX_NEW_TEAMS_PER_DAY = 30;

// What is stored:
//   people              member id -> name, last day seen, colours
//   team:<id>           "team" -> name, secret, owner; and member id -> when they joined
//   memberships:<id>    team id -> team name, for one person
//   board:day:<date>    member id -> today's status, deleted at midnight
//   chat:...            see chat-store.ts
const PEOPLE_KEY = "timewise:people";
/** People used to be added to this team without asking, so nobody is kept in it. */
const UNASKED_TEAM_ID = "everyone";
const INFO_FIELD = "team";
const teamKey = (teamId: string) => `timewise:team:${teamId}`;
const membershipsKey = (memberId: string) => `timewise:memberships:${memberId}`;
const dayKey = (day: string) => `timewise:board:day:${day}`;
const endOfDaySeconds = (day: string) => Date.parse(`${day}T23:59:59+05:30`) / 1000 + 1;

type Command = (string | number)[];
type Person = { name: string; seen: string; look?: unknown };
type TeamInfo = { name: string; secret: string; owner: string };
type Team = { info: TeamInfo | null; members: Map<string, { joined?: string } | null> };

export interface LoadedBoard {
  team: BoardTeam & { isOwner: boolean; inviteCode: string | null };
  teams: BoardTeam[];
  members: BoardMember[];
  /** Unread chat messages in each team, personal ones included. */
  unread: Record<string, number>;
}

export const syncedId = (employeeId: string) => `rm-${employeeId}`;
export const isSyncedId = (memberId: string) => memberId.startsWith(syncedId(""));

function parseTeam(result: unknown): Team {
  const members = parseHash(result) as Team["members"];
  const info = (members.get(INFO_FIELD) as TeamInfo | undefined) ?? null;
  members.delete(INFO_FIELD);
  return { info, members };
}

async function readTeam(teamId: string): Promise<Team> {
  const [result] = await runCommands([["HGETALL", teamKey(teamId)]]);
  return parseTeam(result);
}

/** A team's name, and the names of everyone in it by their real id. */
export async function readPeople(teamId: string) {
  const { info, members } = await readTeam(teamId);
  const ids = [...members.keys()];
  const [saved] = ids.length ? await runCommands([["HMGET", PEOPLE_KEY, ...ids]]) : [null];
  const people = parseFields(ids, saved) as Map<string, Person>;
  return {
    teamName: info?.name ?? EVERYONE.name,
    people: new Map([...people].map(([id, { name }]) => [id, cleanName(name)])),
  };
}

export const readMemberIds = async (teamId: string) => [...(await readTeam(teamId)).members.keys()];

/** The chat `memberId` means: the team's, or theirs with the person who has the key `chat`. */
export async function findChat(
  memberId: string,
  teamId: string,
  chat: string
): Promise<Place | null> {
  const ids = [...(await readTeam(teamId)).members.keys()];
  if (!ids.includes(memberId)) return null;
  if (chat === TEAM_CHAT) return { teamId, pair: null };
  const other = ids.find((id) => id !== memberId && publicKey(id) === chat);
  return other ? { teamId, pair: [memberId, other] } : null;
}

export async function areInTeam(teamId: string, memberIds: string[]): Promise<boolean> {
  const [saved] = await runCommands([["HMGET", teamKey(teamId), ...memberIds]]);
  return parseFields(memberIds, saved).size === memberIds.length;
}

/** When the owner has left, whoever joined first takes over. */
function ownerOf({ info, members }: Team): string | null {
  if (!info) return null;
  if (members.has(info.owner)) return info.owner;
  const byJoined = [...members].sort((a, b) =>
    String(a[1]?.joined).localeCompare(String(b[1]?.joined))
  );
  return byJoined[0]?.[0] ?? null;
}

const looksOf = (ids: string[], people: Map<string, Person>) =>
  assignLooks(ids.map((id) => [id, people.get(id)?.look]));

export async function getPerson(memberId: string) {
  const [saved, teams] = await runCommands([
    ["HMGET", PEOPLE_KEY, memberId],
    ["HGETALL", membershipsKey(memberId)],
  ]);
  return {
    person: (parseFields([memberId], saved).get(memberId) as Person | undefined) ?? null,
    teamIds: [...parseHash(teams).keys()].filter((id) => id !== UNASKED_TEAM_ID),
  };
}

/** The team an invite code belongs to, or null when the code is wrong or no longer works. */
export async function findInvitedTeam(code: string) {
  const invite = parseInviteCode(code);
  if (!invite) return null;
  const { info, members } = await readTeam(invite.teamId);
  if (!info || !isSameSecret(invite.secret, info.secret)) return null;
  return { id: invite.teamId, name: info.name, memberIds: [...members.keys()] };
}

export async function mayCreateTeam(address: string): Promise<boolean> {
  const key = `timewise:new-teams:${workDateInIndia()}:${publicKey(address)}`;
  const [count] = await runCommands([
    ["INCR", key],
    ["EXPIRE", key, DAY_SECONDS],
  ]);
  return Number(count) <= MAX_NEW_TEAMS_PER_DAY;
}

const newSecret = () => randomBytes(10).toString("hex");

export async function createTeam(name: string, owner: string): Promise<BoardTeam> {
  const id = randomBytes(6).toString("hex");
  const info: TeamInfo = { name, secret: newSecret(), owner };
  await runCommands([
    ["HSET", teamKey(id), INFO_FIELD, JSON.stringify(info)],
    ["EXPIRE", teamKey(id), FORGET_TEAM_AFTER_SECONDS],
  ]);
  return { id, name };
}

/** Keeps the colours someone already has, or gives them some that nobody in the team has. */
export async function addMember(
  memberId: string,
  team: BoardTeam,
  you: { name: string; look: SandLook | null }
) {
  let { look } = you;
  const ids = [...(await readTeam(team.id)).members.keys()];
  if (!look) {
    const [saved] = ids.length ? await runCommands([["HMGET", PEOPLE_KEY, ...ids]]) : [null];
    const people = parseFields(ids, saved) as Map<string, Person>;
    look = pickFreeLook([...looksOf(ids, people).values()]);
  }
  const person: Person = { name: you.name, seen: workDateInIndia(), look };
  const joined = new Date().toISOString();
  await runCommands([
    ["HSET", PEOPLE_KEY, memberId, JSON.stringify(person)],
    ["HSET", teamKey(team.id), memberId, JSON.stringify({ joined })],
    ["EXPIRE", teamKey(team.id), FORGET_TEAM_AFTER_SECONDS],
    ["HSET", membershipsKey(memberId), team.id, JSON.stringify(team.name)],
    ["EXPIRE", membershipsKey(memberId), FORGET_TEAM_AFTER_SECONDS],
  ]);
  // What was said before you joined isn't news
  if (!ids.includes(memberId)) await markRead(memberId, { teamId: team.id, pair: null });
}

export async function saveLook(memberId: string, look: SandLook) {
  const { person } = await getPerson(memberId);
  if (!person) return;
  await runCommands([["HSET", PEOPLE_KEY, memberId, JSON.stringify({ ...person, look })]]);
}

const forget = (memberId: string): Command[] => [
  ["HDEL", PEOPLE_KEY, memberId],
  ["HDEL", dayKey(workDateInIndia()), memberId],
  ...forgetPersonCommands(memberId),
];

/**
 * Takes someone out of a team. Without any team left, nothing about them is kept, apart from chat
 * messages they sent in the last week.
 */
export async function removeMember(memberId: string, teamId: string) {
  const [savedTeam, savedTeams] = await runCommands([
    ["HGETALL", teamKey(teamId)],
    ["HGETALL", membershipsKey(memberId)],
  ]);
  const others = [...parseTeam(savedTeam).members.keys()].filter((id) => id !== memberId);
  const isLastTeam = [...parseHash(savedTeams).keys()].every(
    (id) => id === teamId || id === UNASKED_TEAM_ID
  );
  const commands: Command[] = [
    ...(others.length
      ? [["HDEL", teamKey(teamId), memberId]]
      : [["DEL", teamKey(teamId)], ...forgetTeamCommands(teamId)]),
    ["HDEL", membershipsKey(memberId), teamId],
  ];
  if (isLastTeam) {
    commands.push(...forget(memberId));
  }
  await runCommands(commands);
  await announceRemoval(teamId, memberId);
}

async function readOwnTeam(teamId: string, ownerId: string) {
  const team = await readTeam(teamId);
  return team.info && ownerOf(team) === ownerId ? { info: team.info, members: team.members } : null;
}

const saveSecret = (teamId: string, info: TeamInfo) =>
  runCommands([
    ["HSET", teamKey(teamId), INFO_FIELD, JSON.stringify({ ...info, secret: newSecret() })],
  ]);

/** Turns off the current invite link. False unless `ownerId` owns the team. */
export async function renewInvite(teamId: string, ownerId: string): Promise<boolean> {
  const team = await readOwnTeam(teamId, ownerId);
  if (team) await saveSecret(teamId, team.info);
  return team !== null;
}

/** Removes someone and turns off the invite link, which they could use to come back. */
export async function removePerson(teamId: string, ownerId: string, key: string): Promise<boolean> {
  const team = await readOwnTeam(teamId, ownerId);
  if (!team) return false;
  const person = [...team.members.keys()].find((id) => id !== ownerId && publicKey(id) === key);
  if (person) {
    await saveSecret(teamId, team.info);
    await removeMember(person, teamId);
  }
  return true;
}

/**
 * Loads one of your teams, first sharing your status when one is given. Falls back to another of
 * your teams when you aren't in `teamId`, and returns null when you aren't in any.
 */
export async function loadBoard(
  memberId: string,
  teamId: string | null,
  update: BoardUpdate | null
): Promise<{ board: LoadedBoard; isFirstToday: boolean } | null> {
  const [savedTeams, savedTeam] = await runCommands([
    ["HGETALL", membershipsKey(memberId)],
    ...(teamId ? [["HGETALL", teamKey(teamId)]] : []),
  ]);
  const teams = parseHash(savedTeams) as Map<string, string>;

  let currentId = teamId;
  let team = parseTeam(savedTeam);
  const outdated = teams.delete(UNASKED_TEAM_ID) ? [UNASKED_TEAM_ID] : [];
  while (!currentId || !teams.has(currentId) || !team.members.has(memberId)) {
    // Someone else may have removed you, or the team is gone
    if (currentId && teams.delete(currentId)) outdated.push(currentId);
    const [next] = teams.keys();
    if (!next) break;
    currentId = next;
    team = await readTeam(next);
  }
  if (outdated.length) {
    await runCommands([
      ["HDEL", membershipsKey(memberId), ...outdated],
      ...(teams.size ? [] : forget(memberId)),
    ]);
  }
  if (!currentId || !teams.size) return null;

  const today = workDateInIndia();
  const ids = [...team.members.keys()];
  const entry = { ...update, updatedAt: new Date().toISOString() };
  const results = await runCommands([
    ...(update
      ? [
          ["HSET", dayKey(today), memberId, JSON.stringify(entry)],
          ["EXPIREAT", dayKey(today), endOfDaySeconds(today)],
        ]
      : []),
    ["HMGET", PEOPLE_KEY, ...ids],
    ["HMGET", dayKey(today), ...ids],
    ...unreadCommands(memberId, [...teams.keys()]),
  ]);
  const [savedPeople, savedUpdates, ...savedUnread] = results.slice(-4);
  const people = parseFields(ids, savedPeople) as Map<string, Person>;
  const updates = parseFields(ids, savedUpdates) as Map<string, { updatedAt?: unknown }>;
  const unread = parseUnread([...teams.keys()], savedUnread);
  const you = people.get(memberId);
  if (!you) return null;

  const looks = looksOf([...people.keys()], people);
  const isFirstToday = you.seen !== today;
  if (isFirstToday) {
    // Note that you're still around, and forget people who stopped using the board
    const oldest = workDateInIndia(
      new Date(Date.now() - FORGET_PERSON_AFTER_DAYS * DAY_SECONDS * 1000)
    );
    const gone = ids.filter((id) => id !== memberId && !((people.get(id)?.seen ?? "") >= oldest));
    gone.forEach((id) => people.delete(id));
    await runCommands([
      [
        "HSET",
        PEOPLE_KEY,
        memberId,
        JSON.stringify({ ...you, look: looks.get(memberId), seen: today }),
      ],
      ["EXPIRE", membershipsKey(memberId), FORGET_TEAM_AFTER_SECONDS],
      ...[...teams.keys()].map((id) => ["EXPIRE", teamKey(id), FORGET_TEAM_AFTER_SECONDS]),
      ...(gone.length
        ? [
            ["HDEL", teamKey(currentId), ...gone],
            ["HDEL", PEOPLE_KEY, ...gone],
          ]
        : []),
    ]);
  }

  const { info } = team;
  return {
    isFirstToday,
    board: {
      team: {
        id: currentId,
        name: info?.name ?? EVERYONE.name,
        isOwner: ownerOf(team) === memberId,
        inviteCode: info && currentId + info.secret, // Members only
      },
      teams: [...teams].map(([id, name]) => ({ id, name })),
      unread: Object.fromEntries(
        [...unread].map(([id, { [TEAM_CHAT]: inTeam, ...personal }]) => [
          id,
          Object.values(personal).reduce((sum, count) => sum + count, inTeam),
        ])
      ),
      members: sortMembers(
        [...people].map(([id, person]) => {
          const parsed = parseBoardUpdate(updates.get(id));
          return {
            key: publicKey(id),
            name: cleanName(person.name),
            isYou: id === memberId,
            look: looks.get(id) ?? DEFAULT_LOOK,
            update: parsed && { ...parsed, updatedAt: String(updates.get(id)?.updatedAt) },
          };
        })
      ),
    },
  };
}
