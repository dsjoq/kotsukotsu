import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { makeBackup, readBackup } from "../extension/backup.js";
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
  const text = JSON.stringify({
    app: "kanji-daily",
    state: {
      settings: { levels: [5, 9], time: "soon", theme: "pink", reviewLimit: -3, readings: false, extra: 1 },
      streak: { count: "many" },
      vacation: { from: "soon", until: null },
      recent: ["日", "x"],
      progress: { 日: good, 月: { ...good, stage: 12 }, 火: { ...good, stage: 3 }, x: good, 水: null },
      day: { date: "2026-01-05", cards: [{ kanji: "日" }], queue: [] },
      reviews: { date: "2026-01-05", cards: [], queue: [{ slot: 4, ask: "meaning" }] },
    },
  });
  const state = readBackup(text, dict);
  assert.deepEqual(state, { settings: { ...q.DEFAULT_SETTINGS, readings: false }, recent: ["日"], progress: { 日: good } });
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
