// Shows notifications for chat messages, also when TimeWise is in the background or closed.
const RING_WITHIN_MS = 400;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const findPages = () => self.clients.matchAll({ type: "window", includeUncontrolled: true });

/** True when the page made the sound, or knows that it's turned off. */
const ringIn = (page) =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }) => resolve(data);
    setTimeout(resolve, RING_WITHIN_MS, false);
    // A sleeping tab gets this much later, and then stays quiet
    page.postMessage({ type: "ring", before: Date.now() + RING_WITHIN_MS }, [port2]);
  });

/** Browsers don't always make a sound for a notification, so an open page does it if it can. */
async function isSilent(pages) {
  for (const page of pages) if (await ringIn(page)) return true;
  // Saved by src/lib/chat-sound.ts
  return Boolean(await caches.match("/sound-off"));
}

async function show(notice) {
  const { teamId, teamName, chat, name, text } = notice;
  const pages = await findPages();
  // Someone who's looking at TimeWise is told in the page instead
  const isLooking = pages.some((page) => page.focused);
  pages.forEach((page) => page.postMessage({ type: "chat-notice", notice, isLooking }));
  if (isLooking) return;
  const silent = await isSilent(pages);
  await self.registration.showNotification(chat === "team" ? `${name} in ${teamName}` : name, {
    body: text,
    icon: "/notification-icon.png",
    // The next one from the same chat takes its place, and is announced again
    tag: `${teamId}.${chat}`,
    renotify: true,
    silent,
    data: { teamId, chat },
  });
}

self.addEventListener("push", (event) => {
  if (event.data) event.waitUntil(show(event.data.json()));
});

async function open({ teamId, chat }) {
  const [page] = await findPages();
  if (!page) return self.clients.openWindow(`/#chat=${teamId}.${chat}`);
  await page.focus();
  page.postMessage({ type: "open-chat", teamId, chat });
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(open(event.notification.data));
});
