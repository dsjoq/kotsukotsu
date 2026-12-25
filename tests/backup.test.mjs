import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { makeBackup, readBackup } from "../extension/backup.js";
import { toSpreadsheet } from "../extension/export.js";
import * as q from "../extension/quiz.js";
import * as m from "../extension/mastery.js";
import { creditStreak, startVacation } from "../extension/streak.js";

const load = (name) => JSON.parse(readFileSync(new URL(`../extension/${name}`, import.meta.url)));
const dict = load("kanji.json");
const day = new Date(2026, 0, 5, 12);
const head = ({ cards, queue }) => ({ kanji: cards[queue[0].slot].kanji, ask: queue[0].ask });

test("a backup restores everything", () => {
  let s = m.refreshReviews(q.ensureDay({ settings: { levels: [5, 1], theme: "dark", study: true } }, dict, day), dict);
  for (let i = 0; i < 3; i++) s = creditStreak(m.settle(q.answer(s, "day", head(s.day), true)));
  s = startVacation(s, "2026-01-07", "2026-01-12");
  assert.deepEqual(readBackup(makeBackup(s), dict), s);
});

test("other files are refused", () => {
  for (const text of ["", "hello", "null", "[]", "{}", '{"app":"kanji-daily"}', '{"app":"kanji-daily","state":{}}']) {
    assert.equal(readBackup(text, dict), null, text);
  }
});

test("damaged parts are left out", () => {
  const good = { stage: 9, due: null, since: "2026-01-01", reviews: 8, clean: 8 };
  const now = { since: "2026-01-01", last: "2026-01-02", due: "2026-01-05", stability: 2.3, difficulty: 2.1, reviews: 1, clean: 1, log: ["2026-01-01+", "x", "2026-01-02+"] };
  const text = JSON.stringify({
    app: "kanji-daily",
    state: {
      settings: { levels: [5, 9], time: "soon", theme: "pink", reviewLimit: -3, retention: 2, readings: false, extra: 1 },
      streak: { count: "many" },
      vacation: { from: "soon", until: null },
      recent: ["日", "x"],
      progress: { 日: good, 月: { ...good, stage: 12 }, 火: { ...good, stage: 3 }, x: good, 水: null, 木: now, 金: { ...now, stability: "a lot" }, 土: { ...now, due: null } },
      day: { date: "2026-01-05", cards: [{ kanji: "日" }], queue: [] },
      reviews: { date: "2026-01-05", cards: [], queue: [{ slot: 4, ask: "meaning" }] },
    },
  });
  const state = readBackup(text, dict);
  assert.deepEqual(state, { settings: { ...q.DEFAULT_SETTINGS, readings: false }, recent: ["日"], progress: { 日: good, 木: { ...now, log: ["2026-01-01+", "2026-01-02+"] } } });
  assert.equal(q.ensureDay(state, dict, day).day.cards.length, 10);
});

test("a backup from version 1.4 works", () => {
  const state = { progress: {}, streak: { count: 15, best: 20, last: "2026-01-04" } };
  const { streak } = q.ensureDay(readBackup(JSON.stringify({ app: "kanji-daily", state }), dict), dict, day);
  assert.deepEqual(streak, { count: 15, best: 20, last: "2026-01-04", excused: 0, finished: 15, freezes: 2 });
});

test("every word fits its kanji, and every recording exists", () => {
  const words = load("words.json");
  const files = new Set(readdirSync(new URL("../extension/audio/", import.meta.url)));
  const used = new Set();
  assert.deepEqual(Object.keys(words).sort(), Object.keys(dict).sort());
  for (const [kanji, list] of Object.entries(words)) {
    for (const { word, reading, meaning, audio } of list) {
      assert.ok(word.includes(kanji) && /^[ぁ-ゖァ-ヶー]+$/.test(reading) && meaning, `${kanji} ${word}`);
      if (audio) used.add(`${audio}.ogg`);
    }
  }
  assert.deepEqual([...used].filter((f) => !files.has(f)), []);
  assert.deepEqual([...files].filter((f) => !used.has(f)), []);
});

test("the spreadsheet", () => {
  const words = load("words.json");
  let s = m.refreshReviews(q.ensureDay({ settings: { levels: [5, 5], readings: false } }, dict, day), dict);
  s = { ...s, progress: { 日: { since: "2026-01-01", last: "2026-01-03", due: "2026-01-20", stability: 13.8, difficulty: 2.1, reviews: 1, clean: 0, log: ["2026-01-01+", "2026-01-03-"] } } };
  const text = toSpreadsheet(s, dict, (k) => words[k]);
  assert.ok(text.startsWith("\ufeff\"Kanji\",") && text.endsWith("\r\n"));
  const [names, row, end] = text.slice(1).split("\r\n").map((line) => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((x) => x[1]));
  assert.equal(names.length, row.length);
  assert.deepEqual(end, []);
  const value = Object.fromEntries(names.map((name, i) => [name, row[i]]));
  assert.equal(value.Kanji, "日");
  assert.equal(value["On readings"], "にち、じつ");
  assert.equal(value["Kun readings"], "ひ、～び、～か");
  const eat = toSpreadsheet({ ...s, progress: { 食: s.progress.日 } }, dict, (k) => words[k]);
  assert.ok(eat.includes('"しょく、じき","く（う）、く（らう）、た（べる）、は（む）"'));
  assert.equal(value.Stage, "Sprout");
  assert.equal(value["Next review"], "2026-01-20");
  assert.equal(value.Answers, "2026-01-01 right; 2026-01-03 missed");
  // No cell of any kanji may look like a formula.
  const all = { ...s, progress: Object.fromEntries(Object.keys(dict).map((k) => [k, s.progress.日])) };
  assert.doesNotMatch(toSpreadsheet(all, dict, (k) => words[k]), /(^|[,\n])"[=+\-@]/);
});
