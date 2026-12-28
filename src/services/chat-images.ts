import { randomUUID } from "node:crypto";

import { KEEP_DAYS, MAX_GIF_BYTES, MAX_IMAGE_BYTES, RefusedReason } from "@/lib/chat";
import { runCommands } from "@/services/board-store";
import { Place, placeId } from "@/services/chat-store";

const DAY_MS = 24 * 60 * 60 * 1000;
/** A little longer than messages, which are sent after their picture. */
const KEEP_SECONDS = KEEP_DAYS * 24 * 60 * 60 + 60 * 60;
/**
 * For all teams together. A full database refuses everything that's saved to it, so pictures have
 * to leave plenty of room. Upstash's free plan holds 250 MB.
 */
const MAX_STORED_BYTES = 100 * 1024 * 1024;
const UPLOADS_WINDOW_SECONDS = 10 * 60;
const MAX_UPLOADS_PER_WINDOW = 20;

// What is stored, as base64. The chat is part of the key, so an id is worth nothing elsewhere.
//   chat:image:<chat>:<id>      "<type>;<data>"
//   chat:image-bytes:<date>     how much was added that day
//   chat:uploads:<member id>    how many pictures someone added in the last minutes
const imageKey = (place: Place, id: string) => `timewise:chat:image:${placeId(place)}:${id}`;
const bytesKey = (daysAgo: number) =>
  `timewise:chat:image-bytes:${new Date(Date.now() - daysAgo * DAY_MS).toISOString().slice(0, 10)}`;
const uploadsKey = (memberId: string) => `timewise:chat:uploads:${memberId}`;

/** By what's in the file, because its name and type can say anything. */
function detectType(bytes: Buffer) {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  const start = bytes.toString("latin1", 0, 12);
  if (/^GIF8[79]a/.test(start)) return "image/gif";
  if (/^RIFF[^]{4}WEBP/.test(start)) return "image/webp";
  return null;
}

export async function saveImage(
  place: Place,
  memberId: string,
  bytes: Buffer
): Promise<{ id: string } | { reason: RefusedReason }> {
  const type = detectType(bytes);
  if (!type) return { reason: "not-a-picture" };
  if (bytes.length > (type === "image/gif" ? MAX_GIF_BYTES : MAX_IMAGE_BYTES)) {
    return { reason: "too-big" };
  }

  const days = Array.from({ length: KEEP_DAYS + 2 }, (_, i) => bytesKey(i));
  const [, uploads, sizes] = await runCommands([
    ["SET", uploadsKey(memberId), 0, "EX", UPLOADS_WINDOW_SECONDS, "NX"],
    ["INCR", uploadsKey(memberId)],
    ["MGET", ...days],
  ]);
  if (Number(uploads) > MAX_UPLOADS_PER_WINDOW) return { reason: "too-fast" };

  const value = `${type};${bytes.toString("base64")}`;
  const stored = (sizes as unknown[]).reduce<number>((sum, size) => sum + (Number(size) || 0), 0);
  if (stored + value.length > MAX_STORED_BYTES) return { reason: "full" };

  const id = randomUUID();
  await runCommands([
    ["SET", imageKey(place, id), value, "EX", KEEP_SECONDS],
    ["INCRBY", days[0], value.length],
    ["EXPIRE", days[0], KEEP_SECONDS + 24 * 60 * 60],
  ]);
  return { id };
}

/** For a message that was deleted. */
export async function deleteImage(place: Place, id: string) {
  await runCommands([["DEL", imageKey(place, id)]]);
}

export async function readImage(place: Place, id: string) {
  const [value] = await runCommands([["GET", imageKey(place, id)]]);
  if (typeof value !== "string") return null;
  const split = value.indexOf(";");
  return { type: value.slice(0, split), bytes: Buffer.from(value.slice(split + 1), "base64") };
}
