// Runs on TimeWise. Hands the token straight to TimeWise's server, so the page never sees it.
const tell = (name, detail) => document.dispatchEvent(new CustomEvent(name, { detail }));

const connect = async ({ token, employeeId }) => {
  let status = "error";
  try {
    const response = await fetch("/api/attendance/connect", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, employeeId }),
    });
    ({ status } = await response.json());
  } catch {
    // Reported as "error" below
  }
  if (status === "rejected") chrome.runtime.sendMessage({ type: "rejected", token });
  tell("timewise:extension-result", status);
};

const request = async (canOpenTab) => {
  const reply = await chrome.runtime
    .sendMessage({ type: "need-token", canOpenTab })
    .catch(() => null);
  if (reply?.token) await connect(reply);
  else tell("timewise:extension-result", canOpenTab ? "signed-out" : "waiting");
};

// Sent when you sign in to Resource Management while TimeWise is waiting
chrome.runtime.onMessage.addListener((message) => {
  if (message.type === "sign-in") void connect(message);
});

document.addEventListener("timewise:connect", () => request(false));
document.addEventListener("timewise:connect-now", () => request(true));
document.addEventListener("timewise:extension-ping", () => tell("timewise:extension-ready"));
tell("timewise:extension-ready");
