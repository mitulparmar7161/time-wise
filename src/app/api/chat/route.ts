import { upgradeWebSocket, waitUntil } from "@vercel/functions";
import { cookies } from "next/headers";

import { isOurPage } from "@/lib/our-page";
import { isBoardStoreEnabled, PASS_COOKIE, readPass } from "@/services/board-store";
import { runConnection } from "@/services/chat-hub";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_MESSAGE_BYTES = 16 * 1024;

/** The live connection for the team in `?team=`. See chat.ts for what goes over it. */
export async function GET(request: Request) {
  if (!isBoardStoreEnabled()) return new Response("Not set up", { status: 404 });
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return new Response("Expected a WebSocket connection", { status: 426 });
  }
  // Browsers let any website open a WebSocket
  if (!isOurPage(request)) return new Response("Not allowed", { status: 403 });

  const memberId = readPass((await cookies()).get(PASS_COOKIE)?.value);
  const teamId = new URL(request.url).searchParams.get("team") ?? "";
  return upgradeWebSocket(
    (socket) => {
      // Keeps the server awake after a connection closes, until what was read is saved
      waitUntil(runConnection(socket, memberId, teamId));
    },
    { maxPayload: MAX_MESSAGE_BYTES }
  );
}
