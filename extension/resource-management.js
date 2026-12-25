// Runs on Resource Management. Passes your sign-in token to the extension when it changes.
const readSignIn = () => {
  try {
    const { user, token } = JSON.parse(localStorage.getItem("auth-storage")).state;
    const id = user?.id ?? user?.employeeId ?? user?.user?.id;
    return { token: user?.token || token || null, employeeId: id ? String(id) : "" };
  } catch {
    return { token: null, employeeId: "" };
  }
};

let lastToken;
const share = () => {
  const signIn = readSignIn();
  if (signIn.token === lastToken) return;
  lastToken = signIn.token;
  chrome.runtime.sendMessage({ type: "sign-in", ...signIn }).catch(() => {});
};

share();
// The site signs in and out without reloading the page
const timer = setInterval(() => {
  if (chrome.runtime?.id) share();
  else clearInterval(timer); // The extension was updated or removed
}, 2000);
