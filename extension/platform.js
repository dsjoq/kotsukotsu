// Everything that depends on running as a browser extension. The desktop app swaps
// this file for app/platform.js, which exports the same functions.
const NOTIFICATION = "daily-kanji";

export const load = () => chrome.storage.local.get();
export const save = (state) => chrome.storage.local.set(state); // no event if nothing changed
export const onChange = (listener) => chrome.storage.onChanged.addListener(listener);

export async function showStatus({ left, wake }) {
  await chrome.action.setBadgeBackgroundColor({ color: "#555555" });
  await chrome.action.setBadgeTextColor({ color: "#ffffff" });
  await chrome.action.setBadgeText({ text: left ? String(left) : "" });
  await chrome.alarms.create("tick", { when: wake.getTime() });
  if (!left) chrome.notifications.clear(NOTIFICATION);
}

export const notify = (title, message) =>
  chrome.notifications.create(NOTIFICATION, {
    type: "basic",
    iconUrl: chrome.runtime.getURL("icons/128.png"),
    title,
    message,
  });

// Resolves to a sentence saying where the file went.
export async function saveFile(name, text) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return "Saved in your downloads.";
}

// The popup closes when a file dialog opens, so files are chosen in a tab. Returns true
// if a tab was opened instead.
export function openInTab() {
  if (!chrome.extension.getViews({ type: "popup" }).includes(window)) return false;
  chrome.tabs.create({ url: chrome.runtime.getURL("popup.html#settings") });
  window.close();
  return true;
}

// Starting with the computer only makes sense for the desktop app.
export const autostart = null;
// A browser updates extensions itself, if they come from its store.
export const updates = null;
