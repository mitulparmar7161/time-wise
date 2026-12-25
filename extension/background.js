// Holds the token in memory only (storage.session) until TimeWise asks for it.
const [resourceManagement, timewise] = chrome.runtime
  .getManifest()
  .content_scripts.map(({ matches }) => matches.map((match) => match.replace("/*", "")));

const OPEN_TAB_TIMEOUT_MS = 20_000;
let onSignIn = null; // Set while a tab we opened is loading

const { session } = chrome.storage;

async function saveSignIn({ token, employeeId }) {
  if (!token) return session.remove("signIn");
  await session.set({ signIn: { token, employeeId } });

  const { waiting = [] } = await session.get("waiting");
  await session.remove("waiting");
  for (const tabId of waiting) {
    chrome.tabs.sendMessage(tabId, { type: "sign-in", token, employeeId }).catch(() => {});
  }
}

/** Opens Resource Management in the background, reads the sign-in, then closes that tab. */
async function fetchSignIn() {
  const tab = await chrome.tabs.create({ url: `${resourceManagement[0]}/`, active: false });
  const signIn = await new Promise((resolve) => {
    const timeout = setTimeout(() => resolve(null), OPEN_TAB_TIMEOUT_MS);
    onSignIn = (message, tabId) => {
      if (tabId !== tab.id) return;
      clearTimeout(timeout);
      resolve(message.token ? message : null);
    };
  });
  onSignIn = null;
  await chrome.tabs.remove(tab.id).catch(() => {});
  return signIn;
}

async function waitForSignIn(tabId) {
  const { waiting = [] } = await session.get("waiting");
  await session.set({ waiting: [...new Set([...waiting, tabId])] });
}

async function giveSignIn(tabId, canOpenTab) {
  const { signIn } = await session.get("signIn");
  if (signIn) return signIn;
  if (canOpenTab && !onSignIn) {
    const fetched = await fetchSignIn();
    if (fetched) return { token: fetched.token, employeeId: fetched.employeeId };
  }
  await waitForSignIn(tabId);
  return null;
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const isFrom = (origins) => origins.includes(sender.origin);

  if (message.type === "sign-in" && isFrom(resourceManagement)) {
    onSignIn?.(message, sender.tab.id);
    void saveSignIn(message);
  } else if (message.type === "need-token" && isFrom(timewise)) {
    giveSignIn(sender.tab.id, message.canOpenTab).then(reply);
    return true; // Replies later
  } else if (message.type === "rejected" && isFrom(timewise)) {
    // Don't offer an expired token again. Connect when there's a new sign-in instead.
    void session.get("signIn").then(async ({ signIn }) => {
      if (signIn?.token === message.token) await session.remove("signIn");
      await waitForSignIn(sender.tab.id);
    });
  }
});
