import { createHmac, timingSafeEqual } from "node:crypto";

const TIMEOUT_MS = 10_000;

/** Holds the pass that says who this browser belongs to. */
export const PASS_COOKIE = "board_pass";

// Vercel's Upstash integration sets the KV_ names. Upstash's own console uses the others.
const config = () => {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
};

export const isBoardStoreEnabled = () => config() !== null;

/** Runs Redis commands in one request. Throws if the store or any command fails. */
export async function runCommands(commands: (string | number)[][]): Promise<unknown[]> {
  const store = config();
  if (!store) throw new Error("Board storage is not configured");

  const response = await fetch(`${store.url}/pipeline`, {
    method: "POST",
    headers: { authorization: `Bearer ${store.token}`, "content-type": "application/json" },
    body: JSON.stringify(commands),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Board storage returned ${response.status}`);

  const results: { result?: unknown; error?: string }[] = await response.json();
  return results.map(({ result, error }) => {
    if (error) throw new Error("A board storage command failed");
    return result;
  });
}

/**
 * Calls `onMessage` for everything published on a channel, until it's stopped or the connection
 * drops. Published messages aren't stored.
 */
export async function subscribe(
  channel: string,
  {
    signal,
    onReady,
    onMessage,
  }: { signal: AbortSignal; onReady: () => void; onMessage: (message: string) => void }
) {
  const store = config();
  if (!store) throw new Error("Board storage is not configured");

  const response = await fetch(`${store.url}/subscribe/${channel}`, {
    headers: { authorization: `Bearer ${store.token}`, accept: "text/event-stream" },
    cache: "no-store",
    signal,
  });
  if (!response.ok || !response.body) {
    throw new Error(`Board storage returned ${response.status}`);
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let unfinished = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const lines = (unfinished + value).split("\n");
    unfinished = lines.pop() ?? "";
    for (const line of lines) {
      if (line.startsWith("data: subscribe,")) onReady();
      const start = `data: message,${channel},`;
      if (line.startsWith(start)) onMessage(line.slice(start.length));
    }
  }
}

/** HGETALL comes back as [field, value, ...], or as an object from some clients and proxies. */
export function parseHash(result: unknown): Map<string, unknown> {
  const entries: [string, unknown][] = Array.isArray(result)
    ? result
        .flatMap((field, i) => (i % 2 ? [] : [[String(field), result[i + 1]] as const]))
        .map(([field, value]) => [field, value])
    : Object.entries((result as Record<string, unknown> | null) ?? {});

  return new Map(entries.map(([field, value]) => [field, parseValue(value)]));
}

/** HMGET comes back as values in the order they were asked for. Missing ones are left out. */
export function parseFields(fields: string[], result: unknown): Map<string, unknown> {
  const values = Array.isArray(result) ? result : [];
  return new Map(
    fields.flatMap((field, i) => {
      const value = parseValue(values[i]);
      return value === null || value === undefined ? [] : [[field, value] as const];
    })
  );
}

function parseValue(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

const sign = (value: string) =>
  createHmac("sha256", config()?.token ?? "")
    .update(`timewise-board:${value}`)
    .digest("base64url");

export function isSameSecret(a: string, b: string) {
  // Comparing signatures keeps the lengths equal, which timingSafeEqual needs
  return timingSafeEqual(Buffer.from(sign(a)), Buffer.from(sign(b)));
}

/** Lets browsers tell members apart without seeing their real ids. */
export const publicKey = (memberId: string) => sign(`key:${memberId}`).slice(0, 12);

/** A signed pass, so a member can't be faked by editing a cookie. */
export function createPass(memberId: string, maxAgeSeconds: number) {
  const value = `${memberId}.${Date.now() + maxAgeSeconds * 1000}`;
  return `${value}.${sign(value)}`;
}

export function readPass(pass: string | undefined): string | null {
  const [memberId, expiresAt, signature] = (pass ?? "").split(".");
  if (!memberId || !signature || !(Number(expiresAt) > Date.now())) return null;
  return isSameSecret(signature, sign(`${memberId}.${expiresAt}`)) ? memberId : null;
}
