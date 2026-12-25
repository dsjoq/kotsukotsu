// Version of extension/platform.js for the web preview. Progress stays in the browser.
// `preview` comes from shim.js.
const { read, write } = preview;

export async function load() {
  const saved = read("state");
  if (saved) return JSON.parse(saved);
  const dict = await fetch(new URL("kanji.json", import.meta.url)).then((r) => r.json());
  return preview.sample(dict);
}
export const save = async (state) => write("state", JSON.stringify(state));
export const onChange = () => {};
export const showStatus = async () => {};
export const notify = () => {};
export const saveFile = async () => "Backups work in the app, not in this preview.";
export const openInTab = () => false;
export const autostart = null;
export const updates = null;

// What needs the app is shown, but can't be used here.
for (const id of ["reminder", "time", "save-backup", "open-backup", "export", "export-kanji"]) {
  const control = document.getElementById(id);
  control.title = "Works in the app, not in this preview";
  new MutationObserver(() => (control.disabled ||= true)).observe(control, { attributeFilter: ["disabled"] });
  control.disabled = true;
}
