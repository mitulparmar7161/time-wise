import webpush, { PushSubscription } from "web-push";

import type { Notice } from "@/lib/chat";
import { parseFields, runCommands } from "@/services/board-store";
import { devicesKey } from "@/services/chat-store";

const DAY_SECONDS = 24 * 60 * 60;
/** Browsers sign up again every day that TimeWise is opened. */
const FORGET_DEVICE_AFTER_SECONDS = 60 * DAY_SECONDS;
const MAX_DEVICES = 5;
const TIMEOUT_MS = 5_000;
/** How long a computer may be off and still get it. */
const DELIVER_WITHIN_SECONDS = DAY_SECONDS;
const KEYS_KEY = "timewise:chat:push-keys";

/** Where browsers receive notifications. The server never sends to any other address. */
const PUSH_HOSTS =
  /^(fcm\.googleapis\.com|jmt17\.google\.com|([\w-]+\.)+push\.services\.mozilla\.com|updates\.push\.services\.mozilla\.com|([\w-]+\.)+notify\.windows\.com|([\w-]+\.)*web\.push\.apple\.com)$/;

type Keys = { publicKey: string; privateKey: string };
let keys: Promise<Keys> | null = null;

/** Made once and kept in the database, so there's nothing to set up. */
async function loadKeys(): Promise<Keys> {
  const [, saved] = await runCommands([
    ["SET", KEYS_KEY, JSON.stringify(webpush.generateVAPIDKeys()), "NX"],
    ["GET", KEYS_KEY],
  ]);
  const found = parseFields(["keys"], [saved]).get("keys") as Keys | undefined;
  if (!found?.privateKey) throw new Error("No keys for notifications");
  return found;
}

function getKeys() {
  keys ??= loadKeys().catch((error) => {
    keys = null;
    throw error;
  });
  return keys;
}

/** What a browser needs to sign up for notifications. */
export const getPushKey = async () => (await getKeys()).publicKey;

/** Checks what a browser says about where its notifications go. */
export function parseSubscription(input: unknown): PushSubscription | null {
  const { endpoint, keys } = (input ?? {}) as { endpoint?: unknown; keys?: unknown };
  const { p256dh, auth } = (keys ?? {}) as Record<string, unknown>;
  const isKey = (key: unknown): key is string =>
    typeof key === "string" && /^[\w+/=-]{16,120}$/.test(key);
  if (typeof endpoint !== "string" || endpoint.length > 1000 || !URL.canParse(endpoint)) {
    return null;
  }
  const { protocol, hostname, port } = new URL(endpoint);
  const isKnown = protocol === "https:" && !port && PUSH_HOSTS.test(hostname);
  return isKnown && isKey(p256dh) && isKey(auth) ? { endpoint, keys: { p256dh, auth } } : null;
}

async function readDevices(memberIds: string[]): Promise<Map<string, PushSubscription[]>> {
  if (!memberIds.length) return new Map();
  const [saved] = await runCommands([["MGET", ...memberIds.map(devicesKey)]]);
  return parseFields(memberIds, saved) as Map<string, PushSubscription[]>;
}

async function changeDevices(
  memberId: string,
  change: (devices: PushSubscription[]) => PushSubscription[]
) {
  const devices = change((await readDevices([memberId])).get(memberId) ?? []);
  await runCommands([
    devices.length
      ? [
          "SET",
          devicesKey(memberId),
          JSON.stringify(devices.slice(0, MAX_DEVICES)),
          "EX",
          FORGET_DEVICE_AFTER_SECONDS,
        ]
      : ["DEL", devicesKey(memberId)],
  ]);
}

export const saveDevice = (memberId: string, device: PushSubscription) =>
  changeDevices(memberId, (devices) => [
    device,
    ...devices.filter(({ endpoint }) => endpoint !== device.endpoint),
  ]);

export const removeDevice = (memberId: string, endpoint: string) =>
  changeDevices(memberId, (devices) => devices.filter((device) => device.endpoint !== endpoint));

/** Sends each person a notice on every device they asked for it. Only their browser can read it. */
export async function notify(memberIds: string[], notice: Notice) {
  const devices = await readDevices(memberIds);
  if (!devices.size) return;
  const { publicKey, privateKey } = await getKeys();
  const site = process.env.VERCEL_PROJECT_PRODUCTION_URL || "timewise.invalid";
  const vapidDetails = { subject: `https://${site}`, publicKey, privateKey };

  const send = async (memberId: string, device: PushSubscription) => {
    const { endpoint, headers, body } = webpush.generateRequestDetails(
      device,
      JSON.stringify(notice),
      { vapidDetails, TTL: DELIVER_WITHIN_SECONDS, urgency: "high" }
    );
    delete headers["Content-Length"]; // fetch works it out
    const response = await fetch(endpoint, {
      method: "POST",
      headers: Object.fromEntries(
        Object.entries(headers).map(([name, value]) => [name, String(value)])
      ),
      body: new Uint8Array(body),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // The browser was reset, or notifications were turned off there
    if (response.status === 404 || response.status === 410) await removeDevice(memberId, endpoint);
  };
  await Promise.allSettled(
    [...devices].flatMap(([memberId, list]) => list.map((device) => send(memberId, device)))
  );
}
