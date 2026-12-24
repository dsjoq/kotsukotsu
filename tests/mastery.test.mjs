import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as q from "../extension/quiz.js";
import * as m from "../extension/mastery.js";
import { creditStreak } from "../extension/streak.js";

const dict = JSON.parse(readFileSync(new URL("../extension/kanji.json", import.meta.url)));
const day = (n) => new Date(2026, 0, n, 12);
const open = (s, n) => m.refreshReviews(q.ensureDay(s, dict, day(n)), dict);
const start = (levels, extra) => open({ settings: { levels, ...extra } }, 1);
const head = (session) => ({ kanji: session.cards[session.queue[0].slot].kanji, ask: session.queue[0].ask });

// Answers everything in a session, missing the first question of the kanji in `miss`.
function play(s, name, miss = []) {
  const missed = new Set();
  while (s[name].queue.length) {
    const question = head(s[name]);
    const wrong = miss.includes(question.kanji) && !missed.has(question.kanji);
    if (wrong) missed.add(question.kanji);
    s = creditStreak(m.settle(q.answer(s, name, question, !wrong)));
  }
  return s;
}

test("stage names", () => {
  assert.deepEqual([1, 4, 5, 6, 7, 8, 9].map(m.stageName), [
    "Seed 1", "Seed 4", "Sprout 1", "Sprout 2", "Bud", "Bloom", "Evergreen",
  ]);
});

test("a kanji answered well every time is evergreen after 176 days", () => {
  let s = start([5]);
  const { kanji } = s.day.cards[0];
  s = play(s, "day");
  assert.deepEqual(s.progress[kanji], { stage: 1, due: "2026-01-02", since: "2026-01-01", reviews: 0, clean: 0 });
  const reviewedOn = [];
  for (let n = 2; n < 400; n++) {
    s = open(s, n);
    if (s.reviews.cards.some((c) => c.kanji === kanji)) reviewedOn.push(n - 1);
    s = play(s, "reviews");
  }
  assert.deepEqual(reviewedOn, [1, 2, 3, 5, 12, 26, 56, 176]);
  assert.deepEqual(s.progress[kanji], { stage: 9, due: null, since: "2026-01-01", reviews: 8, clean: 8 });
});

test("misses move a kanji down", () => {
  const entry = (stage) => ({ stage, due: "2026-01-01", since: "2025-01-01", reviews: 3, clean: 3 });
  const after = (stage, misses) => m.advance(entry(stage), misses, "2026-01-01").stage;
  assert.equal(after(3, 1), 2);
  assert.equal(after(3, 2), 2);
  assert.equal(after(3, 3), 1);
  assert.equal(after(1, 5), 1);
  assert.equal(after(6, 1), 4);
  assert.equal(after(8, 3), 4);
  const { reviews, clean } = m.advance(entry(3), 1, "2026-01-01");
  assert.deepEqual([reviews, clean], [4, 3]);
});

test("a repeat before its time doesn't move a kanji up", () => {
  const entry = { stage: 5, due: "2026-01-08", since: "2026-01-01", reviews: 4, clean: 4 };
  assert.equal(m.advance(entry, 0, "2026-01-03"), entry);
  assert.equal(m.advance(entry, 1, "2026-01-03").stage, 3);
});

test("finishing records the stages once, even if readings are turned on later", () => {
  let s = play(start([5, 5], { readings: false }), "day");
  assert.deepEqual(s.day.cards.map((c) => [c.from, c.to]), [[0, 1], [0, 1]]);
  s = q.setReadings(s, true);
  assert.equal(s.day.queue.length, 2);
  s = play(s, "day");
  assert.deepEqual(Object.values(s.progress).map((p) => p.stage), [1, 1]);
});

test("open reviews are kept, finished ones dropped the next day", () => {
  let s = play(start([5, 5, 5]), "day");
  s = open(s, 2);
  assert.equal(s.reviews.cards.length, 3);
  const [a, b, c] = s.reviews.cards.map((x) => x.kanji);
  const step = (ok) => (s = m.settle(q.answer(s, "reviews", head(s.reviews), ok)));
  step(true); step(true); // a done
  step(false); // meaning of b missed, now last
  s = open(s, 3);
  assert.deepEqual(s.reviews.cards.slice(0, 2).map((x) => x.kanji), [b, c]);
  assert.equal(s.reviews.cards[2].kanji, a, "a is due again after a day");
  assert.equal(s.reviews.cards[0].misses, 1);
  s = play(s, "reviews");
  assert.deepEqual([a, b, c].map((k) => s.progress[k].stage), [3, 1, 2]);
});

test("reviews don't touch the streak, and skipping them loses nothing", () => {
  let s = start([5]);
  for (let n = 1; n <= 10; n++) s = play(open(s, n), "day");
  assert.equal(s.streak.count, 10);
  assert.equal(s.reviews.cards.length, 9);
});

test("learned kanji aren't drawn again; a used-up level moves on to the next", () => {
  let s = start(Array(10).fill(5));
  const seen = [];
  for (let n = 1; n <= 30; n++) {
    s = play(open(s, n), "day");
    seen.push(...s.day.cards.map((c) => c.kanji));
  }
  assert.equal(new Set(seen).size, 300);
  const levels = seen.map((k) => dict[k].level);
  assert.deepEqual([5, 4, 3].map((l) => levels.filter((x) => x === l).length), [79, 166, 55]);
});

test("still works when every kanji is learned", () => {
  const entry = { stage: 9, due: null, since: "2025-01-01", reviews: 8, clean: 8 };
  const progress = Object.fromEntries(Object.keys(dict).map((k) => [k, entry]));
  const s = play(open({ progress, settings: { levels: [5, 1] } }, 1), "day");
  assert.deepEqual(s.day.cards.map((c) => c.level), [5, 1]);
  assert.equal(s.progress[s.day.cards[0].kanji].stage, 9);
});

test("coming from version 1.2, today's finished kanji are recorded", () => {
  let old = q.ensureDay({ settings: { levels: [5, 5], readings: false } }, dict, day(1));
  old = q.answer(old, "day", head(old.day), true);
  const { progress, reviews, ...stored } = old;
  const s = m.settle(open(stored, 1));
  assert.deepEqual(Object.keys(s.progress), [old.day.cards[0].kanji]);
});

test("next reviews", () => {
  const s = open(play(start([5, 5]), "day"), 1);
  assert.deepEqual(m.nextReviews(s), { date: "2026-01-02", count: 2 });
  assert.equal(m.nextReviews(start([5])), null);
});

test("a daily limit holds back reviews, the longest overdue come first", () => {
  let s = start(Array(8).fill(5), { reviewLimit: 5 });
  s = play(s, "day");
  const early = Object.keys(s.progress);
  s = open(s, 2);
  assert.equal(s.reviews.cards.length, 5);
  assert.deepEqual(m.nextReviews(s), { date: "2026-01-03", count: 3 });
  s = play(s, "day"); // eight more, due on the 3rd
  s = play(open(s, 2), "reviews");
  assert.equal(open(s, 2).reviews.cards.length, 5, "no refill on the same day");
  const left = early.filter((k) => s.progress[k].stage === 1);
  s = open(s, 3);
  assert.deepEqual(s.reviews.cards.slice(0, 3).map((c) => c.kanji).sort(), left.sort());
});

test("changing the limit applies at once and keeps started reviews", () => {
  let s = open(play(start(Array(8).fill(5)), "day"), 2);
  assert.equal(s.reviews.cards.length, 8);
  s = q.answer(s, "reviews", head(s.reviews), true);
  s = q.answer(s, "reviews", head(s.reviews), false); // first kanji now last in the queue
  const first = s.reviews.cards[0].kanji;
  s = m.setReviewLimit(s, 2, dict);
  assert.equal(s.reviews.cards.length, 2);
  assert.equal(s.reviews.cards[s.reviews.queue.at(-1).slot].kanji, first);
  s = m.setReviewLimit(s, 0, dict);
  assert.equal(s.reviews.cards.length, 8);
  assert.equal(Object.keys(play(s, "reviews").progress).length, 8);
});

test("new kanji are shown in batches before the questions, if wanted", () => {
  assert.deepEqual(q.studyBatch(start(Array(7).fill(5))), []);
  let s = start(Array(7).fill(5), { study: true });
  const kanji = s.day.cards.map((c) => c.kanji);
  assert.deepEqual(q.studyBatch(s), kanji.slice(0, 5));
  s = q.markStudied(s, q.studyBatch(s));
  for (let i = 0; i < 10; i++) {
    assert.deepEqual(q.studyBatch(s), []);
    s = m.settle(q.answer(s, "day", head(s.day), i !== 0)); // the first is missed
  }
  assert.deepEqual(q.studyBatch(s), kanji.slice(5));
  s = play(q.markStudied(s, q.studyBatch(s)), "day");
  assert.deepEqual(q.studyBatch(s), []);
});

test("the forecast is what really happens", () => {
  for (const settings of [
    { levels: [5, 5, 5, 4, 3, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] },
    { levels: Array(40).fill(3) }, // N5 and N4 only after everything harder
    { levels: Array(40).fill(5), mode: "usage", bands: Array(40).fill(5) },
  ]) {
    let s = start(settings.levels, { ...settings, readings: false });
    const expected = q.forecast(s, dict);
    const done = {};
    for (let n = 1; !done.all; n++) {
      s = play(open({ ...s, reviews: undefined }, n), "day");
      const now = q.forecast(s, dict);
      for (const [level, row] of Object.entries(now)) if (row.learned === row.total) done[level] ??= n - 1;
    }
    for (const [level, days] of Object.entries(done)) assert.equal(expected[level].days, days, `level ${level}`);
  }
});

test("forecast counts", () => {
  let s = start(Array(10).fill(5));
  assert.deepEqual(q.forecast(s, dict)[5], { learned: 0, total: 79, days: 7 });
  s = play(s, "day"); // today is done, so the rest starts tomorrow
  assert.deepEqual(q.forecast(s, dict)[5], { learned: 10, total: 79, days: 7 });
  assert.deepEqual(q.forecast(s, dict).all, { learned: 10, total: 2211, days: 221 });
  s = q.setCount(s, 20, dict);
  assert.equal(q.forecast(s, dict)[5].days, 3, "ten more today, then 20 a day");
});
