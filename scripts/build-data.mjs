// Builds extension/kanji.json from the kanji-data dataset.
//   node scripts/build-data.mjs path/to/kanji.json
// Source: https://github.com/davidluzgouveia/kanji-data (KANJIDIC2 meanings and
// readings, usage in newspapers + Jonathan Waller's JLPT lists). The wk_* fields are WaniKani's own
// content and are deliberately not used.
import { readFileSync, writeFileSync } from "node:fs";

const source = JSON.parse(readFileSync(process.argv[2], "utf8"));
const katakana = (s) =>
  s.replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));

// Entries where Jisho is ahead of kanji-data (found by comparing 200 kanji, 2026-12-23).
const corrections = {
  掌: ["Palm Of Hand", "Rule", "Administer", "Conduct"],
  実: ["Reality", "Truth", "Seed", "Fruit", "Nut"],
  息: ["Breath", "Respiration", "Son", "Interest (on Money)", "Rest", "Coming To An End"],
};

const out = {};
for (const [kanji, e] of Object.entries(source)) {
  if (!e.jlpt_new || !e.meanings?.length) continue;
  out[kanji] = {
    level: e.jlpt_new,
    meanings: corrections[kanji] ?? e.meanings,
    on: e.readings_on.map(katakana),
    kun: e.readings_kun,
  };
}

// How much each kanji is used: 1 is the most used of these. KANJIDIC doesn't rank rare ones.
Object.keys(out)
  .filter((kanji) => source[kanji].freq)
  .sort((a, b) => source[a].freq - source[b].freq)
  .forEach((kanji, i) => (out[kanji].rank = i + 1));

const lines = Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`);
writeFileSync(new URL("../extension/kanji.json", import.meta.url), `{\n${lines.join(",\n")}\n}\n`);

const counts = {};
for (const { level } of Object.values(out)) counts[`N${level}`] = (counts[`N${level}`] ?? 0) + 1;
console.log(counts);
