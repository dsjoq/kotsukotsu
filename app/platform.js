// Desktop version of extension/platform.js. The commands are in src-tauri/src/main.rs.
const { invoke } = window.__TAURI__.core;
const listeners = [];
let saved = "{}";

export async function load() {
  saved = (await invoke("load_state")) ?? "{}";
  return JSON.parse(saved);
}

export async function save(state) {
  const text = JSON.stringify(state);
  if (text === saved) return;
  await invoke("save_state", { text });
  saved = text;
  for (const listener of listeners) setTimeout(listener);
}

export const onChange = (listener) => listeners.push(listener);

export const showStatus = ({ left, reminder }) => invoke("show_status", { left, reminder });
export const notify = (title, body) => invoke("notify", { title, body });
export async function saveFile(name, text) {
  return `Saved as ${await invoke("save_backup", { name, text })}`;
}
export const openInTab = () => false;
export const autostart = {
  get: () => invoke("get_autostart"),
  set: (on) => invoke("set_autostart", { on }),
};

export const updates = {
  version: () => invoke("app_version"),
  check: () => invoke("check_update"), // downloads a new version, if any, and returns its number
  install: () => invoke("install_update"),
};

// Links open in the normal browser rather than inside the app.
document.addEventListener("click", (event) => {
  const link = event.target.closest?.("a[target=_blank]");
  if (!link) return;
  event.preventDefault();
  invoke("open_link", { url: link.href });
});

// There is no background worker here: the window does its job, also while hidden.
// Checking often, rather than waiting for a set time, also works after sleep.
import("./daily.js").then(({ tick }) => {
  tick();
  onChange(tick);
  setInterval(tick, 20_000);
});
