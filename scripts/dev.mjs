// `next dev`, plus the WebSocket connection of the chat. Next.js has no WebSockets of its own: on
// Vercel the platform hands them to the route, and here this script does the same.
import { AsyncLocalStorage } from "node:async_hooks";
import { EventEmitter } from "node:events";
import http from "node:http";

import next from "next";

const CHAT_PATH = "/api/chat";
const port = Number(process.env.PORT) || 9002;

const requests = new AsyncLocalStorage();
globalThis[Symbol.for("@vercel/request-context")] = { get: () => requests.getStore() };

const server = http.createServer((req, res) => handle(req, res));
// Next.js closes every WebSocket it doesn't know, so it only gets to see its own
const others = new EventEmitter();
const app = next({ dev: true, turbopack: true, port, httpServer: others });
const handle = app.getRequestHandler();

server.on("upgrade", (req, socket, head) => {
  if (new URL(req.url, "http://localhost").pathname !== CHAT_PATH) {
    others.emit("upgrade", req, socket, head);
    return;
  }

  const res = new http.ServerResponse(req);
  res.assignSocket(socket);
  res.shouldKeepAlive = false;
  res.on("finish", () => socket.end());
  const upgradeWebSocket = () => {
    // From here on the connection belongs to the chat, not to the response
    res.removeAllListeners("finish");
    res.detachSocket(socket);
    return { req, socket, head };
  };
  requests.run({ upgradeWebSocket }, () => handle(req, res));
});

await app.prepare();
server.listen(port, () => console.log(`   TimeWise is running at http://localhost:${port}`));
