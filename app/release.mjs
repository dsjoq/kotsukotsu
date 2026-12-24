// Puts together the files that the app downloads its updates from:
//   node release.mjs <folder> <owner/repository> <branch>
// They go to that public repository and branch, whose latest.json the app looks at (see
// "endpoints" in src-tauri/tauri.conf.json). Build the signed installer first: npm run dist
// with TAURI_SIGNING_PRIVATE_KEY set to the contents of the signing key.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [folder, repository, branch] = process.argv.slice(2);
const { version } = JSON.parse(readFileSync(new URL("src-tauri/tauri.conf.json", import.meta.url)));
const built = new URL("src-tauri/target/x86_64-pc-windows-gnu/release/bundle/nsis/", import.meta.url);
const installer = new URL(`Kotsukotsu_${version}_x64-setup.exe`, built);
// The version is in the name, so that an old copy in a cache can't be taken for the new one.
const file = `Kotsukotsu-${version}-Setup.exe`;

mkdirSync(folder, { recursive: true });
copyFileSync(installer, join(folder, file));
copyFileSync(installer, join(folder, "Kotsukotsu-Setup.exe")); // the one to share
const url = `https://raw.githubusercontent.com/${repository}/${branch}/${file}`;
const signature = readFileSync(new URL(`${installer.href}.sig`), "utf8");
const latest = { version, pub_date: new Date().toISOString(), platforms: { "windows-x86_64": { url, signature } } };
writeFileSync(join(folder, "latest.json"), JSON.stringify(latest, null, 2) + "\n");
console.log(`${folder}: version ${version} from ${url}`);
