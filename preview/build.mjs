// Puts the web preview together in preview/dist: node preview/build.mjs (needs ffmpeg)
// The app's own pages, with platform.js, audio.js and shim.js from this folder. The
// recordings become MP3, which every browser plays, packed into a few files, since
// thousands of small ones are slow to publish.
import { execFile } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const at = (path) => new URL(path, import.meta.url);
const PER_PACK = 100;
const SKIP = /[/\\](manifest\.json|background\.js|icons|audio)$/;

rmSync(at("dist"), { recursive: true, force: true });
cpSync(at("../extension"), at("dist/app"), { recursive: true, filter: (file) => !SKIP.test(file) });
for (const file of ["platform.js", "audio.js", "shim.js"]) cpSync(at(file), at(`dist/app/${file}`));
cpSync(at("index.html"), at("dist/index.html"));

const page = readFileSync(at("dist/app/popup.html"), "utf8");
writeFileSync(at("dist/app/popup.html"), page.replace("<script", '<script src="shim.js"></script>\n    <script'));

// The app's window is never this narrow, but a phone is. And some buttons only work there.
const css = "@media (max-width: 371px) { body { width: auto; } }\n.plain:disabled { opacity: 0.4; cursor: default; }\n";
appendFileSync(at("dist/app/popup.css"), css);

// Converted files are kept in preview/mp3 for the next time.
mkdirSync(at("mp3"), { recursive: true });
const names = readdirSync(at("../extension/audio")).map((file) => file.replace(".ogg", "")).sort();
const todo = names.filter((name) => !existsSync(at(`mp3/${name}.mp3`)));
const run = promisify(execFile);
const convert = async () => {
  for (let name; (name = todo.pop()); ) {
    const [from, to] = [`../extension/audio/${name}.ogg`, `mp3/${name}.mp3`].map((path) => fileURLToPath(at(path)));
    const encode = ["-ar", "24000", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "48k", "-map_metadata", "-1", "-id3v2_version", "0", "-write_xing", "0"];
    await run("ffmpeg", ["-v", "error", "-y", "-i", from, ...encode, to]);
  }
};
await Promise.all(cpus().map(convert));

// For the sound check: 食べる four times, with pauses.
const word = fileURLToPath(at("../extension/audio/1358280.ogg"));
await run("ffmpeg", [
  "-v", "error", "-y", "-i", word,
  "-filter_complex", "[0]apad=pad_dur=0.6,asplit=4[a][b][c][d];[a][b][c][d]concat=n=4:v=0:a=1,adelay=600",
  "-ar", "24000", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "64k", fileURLToPath(at("dist/sound-check.mp3")),
]);

mkdirSync(at("dist/app/audio"));
const index = {};
for (let pack = 0; pack * PER_PACK < names.length; pack++) {
  let position = 0;
  const parts = names.slice(pack * PER_PACK, (pack + 1) * PER_PACK).map((name) => {
    const data = readFileSync(at(`mp3/${name}.mp3`));
    index[name] = [pack, position, (position += data.length)];
    return data;
  });
  writeFileSync(at(`dist/app/audio/pack${pack}.mp3`), Buffer.concat(parts));
}
writeFileSync(at("dist/app/audio/index.json"), JSON.stringify(index));
