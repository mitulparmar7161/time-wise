import { cookies } from "next/headers";

import { KEEP_DAYS, MAX_GIF_BYTES, RefusedReason } from "@/lib/chat";
import { isOurPage } from "@/lib/our-page";
import { isBoardStoreEnabled, PASS_COOKIE, readPass } from "@/services/board-store";
import { readImage, saveImage } from "@/services/chat-images";
import type { Place } from "@/services/chat-store";
import { findChat } from "@/services/teams";

export const dynamic = "force-dynamic";

const IMAGE_ID = /^[\w-]{1,40}$/;

/** The chat in `?team=` and `?chat=`, when this browser's person may use it. */
async function findPlace(request: Request) {
  const { searchParams } = new URL(request.url);
  const memberId = isBoardStoreEnabled() && readPass((await cookies()).get(PASS_COOKIE)?.value);
  if (!memberId) return null;
  const place: Place | null = await findChat(
    memberId,
    searchParams.get("team") ?? "",
    searchParams.get("chat") ?? ""
  );
  return place && { place, memberId };
}

const refuse = (reason: RefusedReason, status: number) => Response.json({ reason }, { status });

/** Keeps a picture for a message that's about to be sent. Answers with its id. */
export async function POST(request: Request) {
  if (!isOurPage(request)) return refuse("error", 403);
  if (Number(request.headers.get("content-length")) > MAX_GIF_BYTES) return refuse("too-big", 413);
  try {
    const found = await findPlace(request);
    if (!found) return refuse("gone", 403);
    const bytes = Buffer.from(await request.arrayBuffer());
    const result = await saveImage(found.place, found.memberId, bytes);
    return "id" in result ? Response.json(result) : refuse(result.reason, 422);
  } catch {
    return refuse("error", 502);
  }
}

/** A picture from a chat you're in. */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  try {
    const found = IMAGE_ID.test(id) ? await findPlace(request) : null;
    const image = found && (await readImage(found.place, id));
    if (!image) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(image.bytes), {
      headers: {
        "content-type": image.type,
        "cache-control": `private, max-age=${KEEP_DAYS * 24 * 60 * 60}, immutable`,
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'",
      },
    });
  } catch {
    return new Response("Try again later", { status: 502 });
  }
}
