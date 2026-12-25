// Builds extension/kanji.json from the kanji-data dataset.
//   node scripts/build-data.mjs path/to/kanji.json
// Source: https://github.com/davidluzgouveia/kanji-data (KANJIDIC2 meanings and
// readings, usage in newspapers + Jonathan Waller's JLPT lists). The wk_* fields are WaniKani's own
// content and are deliberately not used.
import { readFileSync, writeFileSync } from "node:fs";

const source = JSON.parse(readFileSync(process.argv[2], "utf8"));

// Readings are in hiragana, except the ones that are words from other languages, which are
// written in katakana. KANJIDIC spells most of those the old way, in hiragana.
const loanwords = {
  立: ["りっとる", "リットル"],
  打: ["だあす", "ダース"],
  米: ["めえとる", "メートル"],
  法: ["ふらん", "フラン"],
  留: ["るうぶる", "ルーブル"],
  節: ["のっと", "ノット"],
  仙: ["せんと", "セント"],
  屯: ["とん", "トン"],
  零: ["ぜろ", "ゼロ"],
  荘: ["ちゃん", "チャン"],
}; // 粉 (デシメートル) and 志 (シリング) are in katakana there too

// Entries where Jisho is ahead of kanji-data (found by comparing 200 kanji, 2026-12-23).
const corrections = {
  掌: ["Palm Of Hand", "Rule", "Administer", "Conduct"],
  実: ["Reality", "Truth", "Seed", "Fruit", "Nut"],
  息: ["Breath", "Respiration", "Son", "Interest (on Money)", "Rest", "Coming To An End"],
};

const out = {};
for (const [kanji, e] of Object.entries(source)) {
  if (!e.jlpt_new || !e.meanings?.length) continue;
  const [old, loanword] = loanwords[kanji] ?? [];
  const spell = (readings) => [...new Set(readings.map((x) => (x === old ? loanword : x)))];
  out[kanji] = {
    level: e.jlpt_new,
    meanings: corrections[kanji] ?? e.meanings,
    on: spell(e.readings_on),
    kun: spell(e.readings_kun),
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
