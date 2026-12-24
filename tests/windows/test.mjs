import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright-core";

fs.mkdirSync("results", { recursive: true });
const lines = [];
const say = (...x) => { const l = x.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join(" "); console.log(l); lines.push(l); fs.writeFileSync("results/log.txt", lines.join("\n") + "\n"); };
let failed = 0;
const check = (name, ok, detail = "") => { say(ok ? "PASS" : "FAIL", name, detail); if (!ok) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (c) => { try { return execFileSync("powershell", ["-NoProfile", "-Command", c], { encoding: "utf8" }).trim(); } catch (e) { return "ERR " + String(e.stderr || e).slice(0, 300); } };
const until = async (f, s = 30) => { for (let i = 0; i < s * 2; i++) { if (await f()) return true; await wait(500); } return false; };

const dir = path.join(process.env.LOCALAPPDATA, "Kotsukotsu");
const exe = path.join(dir, "kotsukotsu.exe");
const data = path.join(process.env.APPDATA, "local.kanji-daily");
const install = (file) => { try { execFileSync(path.resolve(file), ["/S"], { timeout: 120000 }); return 0; } catch (e) { return e.status ?? String(e); } };
const version = () => ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`);
const processes = (name = "kotsukotsu") => ps(`Get-CimInstance Win32_Process -Filter "Name='${name}.exe'" | ForEach-Object { $_.CommandLine }`);
// The app's own window, by its title: Windows also counts invisible helper windows.
const win = (then) => ps(`Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern System.IntPtr FindWindow(string c, string t); [DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr h); [DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);'; $h=[W.U]::FindWindow([NullString]::Value,'Kotsukotsu'); ${then}`);
const visible = () => win("[W.U]::IsWindowVisible($h)") === "True";
const screen = (n) => ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Left,$b.Top,0,0,$i.Size); $i.Save('${path.resolve("results", n + ".png")}')`);
const run = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";

let offer = false;
const setup = "Kotsukotsu_9.9.9_x64-setup.exe";
http.createServer((q, r) => {
  if (q.url !== "/latest.json") return r.end(fs.readFileSync(setup));
  if (!offer) { r.statusCode = 404; return r.end(); }
  r.end(JSON.stringify({ version: "9.9.9", platforms: { "windows-x86_64": { signature: fs.readFileSync(setup + ".sig", "utf8"), url: "http://127.0.0.1:4700/setup.exe" } } }));
}).listen(4700, "127.0.0.1");

const start = (...args) => spawn(exe, args, { detached: true, stdio: "ignore" }).unref();
async function page() {
  let p, last;
  const found = await until(async () => { try { const b = await chromium.connectOverCDP("http://127.0.0.1:9222"); p = b.contexts()[0].pages()[0]; await p.waitForSelector("nav", { timeout: 5000 }); return true; } catch (e) { last = e; return false; } }, 40);
  if (!found) throw new Error("no page: " + last);
  return p;
}
const kill = async () => { ps("Stop-Process -Name kotsukotsu,kanji-daily -Force -ErrorAction SilentlyContinue"); await wait(1500); };

try {
  say("Windows:", ps("(Get-CimInstance Win32_OperatingSystem).Caption"), "| explorer running:", ps("(Get-Process explorer -ErrorAction SilentlyContinue | Measure-Object).Count"));

  // 1. From Kanji Daily 1.7.1, running, with progress and starting with Windows
  check("old app installs", install("Kanji-Daily_1.7.1.exe") === 0);
  const oldExe = path.join(process.env.LOCALAPPDATA, "Kanji Daily", "kanji-daily.exe");
  fs.mkdirSync(data, { recursive: true });
  const today = ps("Get-Date -Format yyyy-MM-dd"), yesterday = ps("(Get-Date).AddDays(-1).ToString('yyyy-MM-dd')");
  fs.writeFileSync(path.join(data, "progress.json"), JSON.stringify({ settings: { levels: [5, 5], readings: true, reminder: true, time: "00:00" }, streak: { count: 20, best: 20, last: yesterday }, progress: { 山: { stage: 4, due: today, since: yesterday, reviews: 3, clean: 3 } } }));
  execFileSync("reg", ["add", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "Kanji Daily", "/d", `"${oldExe}" --hidden`, "/f"]);
  say("before:", ps(`(Get-ItemProperty '${run}').'Kanji Daily'`));
  spawn(oldExe, ["--hidden"], { detached: true, stdio: "ignore" }).unref();
  check("old app runs", await until(() => processes("kanji-daily").includes("--hidden"), 15));
  await wait(3000);
  check("Kotsukotsu installs over it", install("Kotsukotsu_1.9.0_x64-setup.exe") === 0, version());
  check("old app is closed and gone", processes("kanji-daily") === "" && !fs.existsSync(oldExe));
  check("starts with Windows is kept", ps(`(Get-ItemProperty '${run}').Kotsukotsu`) === `"${exe}" --hidden`, ps(`(Get-ItemProperty '${run}').Kotsukotsu`));

  // 2. The app itself
  start();
  let p = await page();
  check("window opens", await until(visible, 20));
  await p.waitForTimeout(1500);
  await p.screenshot({ path: "results/home.png" });
  check("progress is kept", (await p.textContent("#streak-count")) === "20", await p.innerText("#streak-card"));
  check("version", (await p.textContent("#version")) === "Version 1.9.0");
  check("start with Windows shows as on", await p.isChecked("#autostart"));
  const call = (c, a) => p.evaluate(([c, a]) => window.__TAURI__.core.invoke(c, a).then((v) => ["ok", v], (e) => ["error", String(e)]), [c, a]);
  check("start with Windows can be switched", (await call("set_autostart", { on: false }))[0] === "ok" && (await call("get_autostart"))[1] === false && (await call("set_autostart", { on: true }))[0] === "ok" && (await call("get_autostart"))[1] === true);
  const toast = await call("notify", { title: "Time for your kanji", body: "2 new kanji and 1 review. Your streak: 20 days." });
  check("notification is sent", toast[0] === "ok", toast);
  await wait(1500); screen("desktop");
  check("reminder was sent on opening", JSON.parse(fs.readFileSync(path.join(data, "progress.json"), "utf8")).day.notified === true);
  check("recordings load", (await p.evaluate(async () => { const c = new AudioContext(); const r = await fetch("audio/1358280.ogg"); return (await c.decodeAudioData(await r.arrayBuffer())).duration; })) > 0.4);
  await p.click("#start-day"); await p.waitForTimeout(500); await p.screenshot({ path: "results/quiz.png" });
  await p.click("[data-view=settings]"); await p.locator("#update-option").scrollIntoViewIfNeeded(); await p.screenshot({ path: "results/settings.png" });
  const backup = await call("save_backup", { name: "Kotsukotsu test.json", text: "{}" });
  check("backup is saved", backup[0] === "ok" && fs.existsSync(backup[1]), backup);

  // 3. Tray
  check("window is visible before closing", visible());
  win("[W.U]::PostMessage($h, 0x10, 0, 0)"); // the same as clicking the X
  check("closing hides it, and it keeps running", (await until(() => !visible(), 10)) && processes() !== "");
  await wait(1000); screen("closed");
  start();
  check("starting it again brings back the window", await until(visible, 15), `processes: ${processes().split("\n").length}`);
  await kill();

  // 4. "Update now"
  offer = true;
  start();
  p = await page();
  check("new version is offered", await until(() => p.isVisible("#update"), 40), await p.innerText("#update").catch(() => ""));
  await p.click("[data-view=home]"); await p.screenshot({ path: "results/update.png" });
  p.click("#update-now").catch(() => {});
  check("Update now installs it", await until(() => version() === "9.9.9", 60), version());
  check("and opens the app again", await until(() => processes() !== "", 20), processes());
  check("with its window", await until(visible, 15));
  await wait(3000); await kill();

  // 5. By itself, from the tray
  fs.rmSync(path.join(data, "last-update.txt"), { force: true });
  check("back to 1.9.0", install("Kotsukotsu_1.9.0_x64-setup.exe") === 0, version());
  start("--hidden");
  check("updates by itself in the tray", await until(() => version() === "9.9.9", 90), version());
  check("and goes back to the tray", await until(() => processes().includes("--hidden"), 20), processes());
  await wait(4000);
  check("without opening a window", !visible());
  screen("tray");
  const s = JSON.parse(fs.readFileSync(path.join(data, "progress.json"), "utf8"));
  check("progress is still there", s.streak.count === 20 && Boolean(s.progress["山"]));

  // 6. Uninstalling while it runs
  execFileSync(path.join(dir, "uninstall.exe"), ["/S"]);
  check("uninstalls while running", await until(() => !fs.existsSync(exe), 30) && processes() === "");
  check("and keeps the progress", fs.existsSync(path.join(data, "progress.json")));
} catch (e) {
  check("no unexpected error", false, String(e.stack || e).slice(0, 900));
  screen("error");
}
say(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
