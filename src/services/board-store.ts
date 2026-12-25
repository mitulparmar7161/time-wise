import { createHmac, timingSafeEqual } from "node:crypto";

const TIMEOUT_MS = 10_000;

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

/** HGETALL comes back as [field, value, ...], or as an object from some clients and proxies. */
export function parseHash(result: unknown): Map<string, unknown> {
  const entries: [string, unknown][] = Array.isArray(result)
    ? result
        .flatMap((field, i) => (i % 2 ? [] : [[String(field), result[i + 1]] as const]))
        .map(([field, value]) => [field, value])
    : Object.entries((result as Record<string, unknown> | null) ?? {});

  return new Map(
    entries.map(([field, value]) => {
      if (typeof value !== "string") return [field, value];
      try {
        return [field, JSON.parse(value)];
      } catch {
        return [field, null];
      }
    })
  );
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
