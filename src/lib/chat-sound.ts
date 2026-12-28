/** Where the choice is kept. A cache is the one place that public/sw.js can read too. */
const CACHE = "timewise-settings";
const SOUND_OFF = "/sound-off";
/** Other tabs hear about the same message, and only one of them should ring. */
const LAST_KEY = "timewise_last_sound";
const ONCE_IN_MS = 2_000;

export const isSoundOn = async () =>
  !("caches" in window && (await caches.match(SOUND_OFF).catch(() => undefined)));

export async function setSoundOn(isOn: boolean) {
  const cache = await caches.open(CACHE);
  await (isOn ? cache.delete(SOUND_OFF) : cache.put(SOUND_OFF, new Response()));
}

/** False when the browser doesn't allow it, which is until you've clicked somewhere on the page. */
export const playSound = () =>
  new Audio("/message.mp3").play().then(
    () => true,
    () => false
  );

/** The sound of a new message. False when another one has to make it. */
export async function ring(): Promise<boolean> {
  if (!(await isSoundOn())) return true;
  const last = Number(localStorage.getItem(LAST_KEY));
  const now = Date.now();
  if (now - last < ONCE_IN_MS && now >= last) return true;
  localStorage.setItem(LAST_KEY, String(now));
  const hasPlayed = await playSound();
  if (!hasPlayed) localStorage.removeItem(LAST_KEY);
  return hasPlayed;
}
