export const GAME_KINDS = ["stop", "tap", "odd", "sums", "type"] as const;
export type GameKind = (typeof GAME_KINDS)[number];

export const GAMES: Record<GameKind, { name: string; icon: string; how: string }> = {
  stop: {
    name: "Stop the clock",
    icon: "⏳",
    how: "Stop the sand at the number you're given. The clock hides after 3 seconds, and the closest wins.",
  },
  tap: {
    name: "Quick tap",
    icon: "⚡",
    how: "Press the moment it turns orange. Fastest wins, but too early and you're out.",
  },
  odd: {
    name: "Odd one out",
    icon: "🔍",
    how: "Find the one that's different, six times. Fastest wins, and a wrong one costs 2 seconds.",
  },
  sums: {
    name: "Quick sums",
    icon: "🧮",
    how: "Solve as many sums as you can in 20 seconds. Most right answers win.",
  },
  type: {
    name: "Type race",
    icon: "⌨️",
    how: "Copy the sentence without mistakes. First one done wins.",
  },
};

/** One round of a game. The seed makes it different every time, and the same for everyone in it. */
export interface Round {
  kind: GameKind;
  /** Null for rounds from before there was one. */
  seed: number | null;
}

/** What someone did in a round. Null when they didn't finish. */
export type Answer = {
  /** Counted from the start of the round. */
  ms: number;
  /** Right answers in Quick sums, wrong ones in Odd one out. */
  points: number;
} | null;

export const MAX_SEED = 2 ** 31;
const MAX_POINTS = 99;

export const CLOCK_HIDES_AFTER_MS = 3_000;
const OLD_TARGET_MS = 10_000;
const TARGET_SECONDS = { min: 5, max: 20 };
const TAP_DELAY_MS = { min: 1_800, max: 7_000 };
/** Nobody reacts faster than this, so it was a guess. */
const FASTEST_TAP_MS = 100;
export const ODD_PUZZLES = 6;
export const ODD_PENALTY_MS = 2_000;
export const SUMS_MS = 20_000;

/** The same numbers from 0 to 1 every time for the same seed. */
export function createRandom(seed: number) {
  let state = seed | 0;
  return () => {
    // Mulberry32
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Stop the clock: a whole number of seconds, up to 20. */
export function getTargetMs({ seed }: Round) {
  if (seed === null) return OLD_TARGET_MS;
  const { min, max } = TARGET_SECONDS;
  return (min + Math.floor(createRandom(seed)() * (max - min + 1))) * 1000;
}

/** Quick tap: when it turns orange. */
export function getTapDelayMs({ seed }: Round) {
  const { min, max } = TAP_DELAY_MS;
  return Math.round(min + createRandom(seed ?? 0)() * (max - min));
}

/** After this a round is over, also for people who aren't done. */
export function getRoundMs(round: Round): number {
  switch (round.kind) {
    case "stop":
      return getTargetMs(round) + 5_000;
    case "tap":
      return getTapDelayMs(round) + 3_000;
    case "odd":
      return 45_000;
    case "sums":
      return SUMS_MS + 1_000; // The answers are counted when the 20 seconds are over
    case "type":
      return 60_000;
  }
}

/**
 * The answer that counts. Someone's own clock is the fairest, because messages take a moment to
 * arrive. When it can't be right, the time the server saw is used.
 */
export function toFairAnswer(
  round: Round,
  claimed: { ms: number; points: number },
  seenMs: number
) {
  const isPlausible = claimed.ms >= 0 && claimed.ms <= seenMs + 250 && claimed.ms >= seenMs - 4_000;
  const ms = Math.round(isPlausible ? claimed.ms : Math.max(0, seenMs));
  const points = Math.max(0, Math.min(MAX_POINTS, Math.round(claimed.points) || 0));
  return ms <= getRoundMs(round) ? { ms, points } : null;
}

/** Lower is better. Infinite when it doesn't count. */
export function getScore(round: Round, answer: Answer): number {
  if (!answer) return Infinity;
  const { ms, points } = answer;
  switch (round.kind) {
    case "stop":
      return Math.abs(ms - getTargetMs(round));
    case "tap": {
      const reaction = ms - getTapDelayMs(round);
      return reaction < FASTEST_TAP_MS ? Infinity : reaction;
    }
    case "odd":
      return ms + points * ODD_PENALTY_MS;
    case "sums":
      return points ? -points : Infinity;
    case "type":
      return ms;
  }
}

/** Best first. */
export const rankPlayers = <T extends { answer: Answer }>(round: Round, players: T[]): T[] =>
  [...players].sort((a, b) => {
    const [first, second] = [a, b].map(({ answer }) => getScore(round, answer));
    return first === second ? 0 : first - second;
  });

/** For example "10.04". */
export const formatSeconds = (ms: number) => (Math.round(ms / 10) / 100).toFixed(2);

/** What someone did, for example "10.04" with "+0.04" beside it. */
export function describeAnswer(round: Round, answer: Answer): { score: string; detail?: string } {
  if (!answer) return { score: round.kind === "stop" ? "Didn't stop" : "Didn't finish" };
  const { ms, points } = answer;
  switch (round.kind) {
    case "stop": {
      const off = Math.round((ms - getTargetMs(round)) / 10) / 100;
      const sign = off > 0 ? "+" : "−";
      return {
        score: formatSeconds(ms),
        detail: off === 0 ? "exactly" : `${sign}${Math.abs(off).toFixed(2)}`,
      };
    }
    case "tap": {
      const reaction = getScore(round, answer);
      return { score: Number.isFinite(reaction) ? `${reaction} ms` : "Too early" };
    }
    case "odd":
      return {
        score: `${formatSeconds(getScore(round, answer))} s`,
        detail: points ? `${points} wrong` : undefined,
      };
    case "sums":
      return { score: `${points} right` };
    case "type":
      return { score: `${formatSeconds(ms)} s` };
  }
}
