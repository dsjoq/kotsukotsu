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

const mid = () => 0.5; // no variation in the intervals

test("stages by how long a kanji is remembered", () => {
  const names = [0.2, 6.9, 7, 29, 30, 90, 364, 365, 3000].map((stability) => m.GROUPS[m.groupOf({ stability })]);
  assert.deepEqual(names, ["Seed", "Seed", "Sprout", "Sprout", "Bud", "Bloom", "Bloom", "Evergreen", "Evergreen"]);
});

test("a kanji answered well comes back after longer and longer breaks", () => {
  let s = start([5]);
  const { kanji } = s.day.cards[0];
  s = play(s, "day");
  const entry = s.progress[kanji];
  assert.deepEqual([entry.since, entry.last, entry.reviews, entry.log], ["2026-01-01", "2026-01-01", 0, ["2026-01-01+"]]);
  const reviewedOn = [];
  for (let n = 2; n < 700; n++) {
    s = open(s, n);
    if (s.reviews.cards.some((c) => c.kanji === kanji)) reviewedOn.push(n - 1);
    s = play(s, "reviews");
  }
  const breaks = reviewedOn.map((n, i) => n - (reviewedOn[i - 1] ?? 0));
  assert.ok(breaks.length >= 4 && breaks.length <= 5, String(breaks));
  assert.ok(breaks.every((b, i) => i === 0 || b > 2.5 * breaks[i - 1]), String(breaks));
  assert.equal(m.GROUPS[m.groupOf(s.progress[kanji])], "Evergreen");
  assert.equal(s.progress[kanji].log.length, reviewedOn.length + 1);
  assert.equal(s.progress[kanji].clean, reviewedOn.length);
});

test("a miss brings a kanji back soon, and makes it harder for good", () => {
  let known = m.advance(undefined, 0, "2026-01-01", 0.9, mid);
  for (let i = 0; i < 3; i++) known = m.advance(known, 0, known.due, 0.9, mid);
  assert.equal(m.GROUPS[m.groupOf(known)], "Bloom");
  const missed = m.advance(known, 2, known.due, 0.9, mid);
  assert.ok(q.daysBetween(missed.last, missed.due) < 10);
  assert.ok(missed.difficulty > known.difficulty + 3);
  assert.deepEqual([missed.reviews, missed.clean, missed.log.at(-1)], [4, 3, `${known.due}-`]);
  // After the same number of right answers it is still behind.
  const again = m.advance(missed, 0, missed.due, 0.9, mid);
  assert.ok(again.stability < known.stability);
});

test("a new kanji that was missed comes back the next day", () => {
  const entry = m.advance(undefined, 1, "2026-01-01", 0.9, mid);
  assert.equal(entry.due, "2026-01-02");
  assert.deepEqual([entry.reviews, entry.clean], [0, 0]);
});

test("a higher goal means more reviews", () => {
  const due = [0.85, 0.9, 0.95].map((goal) => {
    let entry = m.advance(undefined, 0, "2026-01-01", goal, mid);
    for (let i = 0; i < 2; i++) entry = m.advance(entry, 0, entry.due, goal, mid);
    return q.daysBetween(entry.last, entry.due);
  });
  assert.ok(due[0] > due[1] && due[1] > due[2], String(due));
});

test("a second answer on the same day only counts if it is a miss", () => {
  const entry = m.advance(undefined, 0, "2026-01-01", 0.9, mid);
  assert.equal(m.advance(entry, 0, "2026-01-01", 0.9, mid), entry);
  assert.ok(m.advance(entry, 1, "2026-01-01", 0.9, mid).stability < entry.stability);
});

test("a late review that goes well counts for more", () => {
  const entry = m.advance(m.advance(undefined, 0, "2026-01-01", 0.9, mid), 0, "2026-01-03", 0.9, mid);
  const [onTime, late] = [entry.due, q.addDays(entry.due, 20)].map((d) => m.advance(entry, 0, d, 0.9, mid));
  assert.ok(late.stability > onTime.stability);
});

test("finishing records the result once, even if readings are turned on later", () => {
  let s = play(start([5, 5], { readings: false }), "day");
  assert.deepEqual(s.day.cards.map((c) => c.result), [{ from: null, to: 0 }, { from: null, to: 0 }]);
  s = q.setReadings(s, true);
  assert.equal(s.day.queue.length, 2);
  s = play(s, "day");
  assert.deepEqual(Object.values(s.progress).map((p) => p.log.length), [1, 1]);
});

test("open reviews are kept, finished ones dropped the next day", () => {
  let s = play(start([5, 5, 5]), "day");
  for (const k in s.progress) s.progress[k] = { ...s.progress[k], due: "2026-01-02" };
  s = open(s, 2);
  assert.equal(s.reviews.cards.length, 3);
  const [a, b, c] = s.reviews.cards.map((x) => x.kanji);
  const step = (ok) => (s = m.settle(q.answer(s, "reviews", head(s.reviews), ok)));
  step(true); step(true); // a done
  step(false); // meaning of b missed, now last
  s = open(s, 3);
  assert.deepEqual(s.reviews.cards.map((x) => x.kanji), [b, c]);
  assert.equal(s.reviews.cards[0].misses, 1);
  s = play(s, "reviews");
  assert.deepEqual([a, b, c].map((k) => s.progress[k].log.at(-1)), ["2026-01-02+", "2026-01-03-", "2026-01-03+"]);
});

test("reviews don't touch the streak, and skipping them loses nothing", () => {
  let s = start([5]);
  for (let n = 1; n <= 10; n++) s = play(open(s, n), "day");
  assert.equal(s.streak.count, 10);
  assert.ok(s.reviews.cards.length >= 7, "only the last ones aren't due yet");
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
  const entry = m.advance(undefined, 0, "2025-12-31", 0.9, mid);
  const progress = Object.fromEntries(Object.keys(dict).map((k) => [k, entry]));
  const s = play(open({ progress, settings: { levels: [5, 1] } }, 1), "day");
  assert.deepEqual(s.day.cards.map((c) => c.level), [5, 1]);
  assert.equal(s.progress[s.day.cards[0].kanji].log.length, 2);
});

test("coming from version 1.2, today's finished kanji are recorded", () => {
  let old = q.ensureDay({ settings: { levels: [5, 5], readings: false } }, dict, day(1));
  old = q.answer(old, "day", head(old.day), true);
  const { progress, reviews, ...stored } = old;
  const s = m.settle(open(stored, 1));
  assert.deepEqual(Object.keys(s.progress), [old.day.cards[0].kanji]);
});

// All of these kanji due on the 2nd
const dueOnThe2nd = (s) => ({
  ...s,
  progress: Object.fromEntries(Object.entries(s.progress).map(([k, p]) => [k, { ...p, due: "2026-01-02" }])),
});

test("next reviews", () => {
  const s = dueOnThe2nd(open(play(start([5, 5]), "day"), 1));
  assert.deepEqual(m.nextReviews(s), { date: "2026-01-02", count: 2 });
  assert.equal(m.nextReviews(start([5])), null);
});

test("a daily limit holds back reviews, the longest overdue come first", () => {
  let s = dueOnThe2nd(play(start(Array(8).fill(5), { reviewLimit: 5 }), "day"));
  const early = Object.keys(s.progress);
  s = open(s, 2);
  assert.equal(s.reviews.cards.length, 5);
  assert.deepEqual(m.nextReviews(s), { date: "2026-01-03", count: 3 });
  s = play(open(play(s, "day"), 2), "reviews");
  assert.equal(open(s, 2).reviews.cards.length, 5, "no refill on the same day");
  const left = early.filter((k) => s.progress[k].log.length === 1);
  for (const k in s.progress) if (!left.includes(k)) s.progress[k] = { ...s.progress[k], due: "2026-01-03" };
  s = open(s, 3);
  assert.deepEqual(s.reviews.cards.slice(0, 3).map((c) => c.kanji).sort(), left.sort());
});

test("changing the limit applies at once and keeps started reviews", () => {
  let s = open(dueOnThe2nd(play(start(Array(8).fill(5)), "day")), 2);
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

test("progress from version 1.9 moves over", () => {
  const old = (stage, due, reviews = 8, clean = reviews) => ({ stage, due, since: "2025-06-01", reviews, clean });
  const stored = {
    settings: { levels: [5, 5] },
    progress: { 一: old(1, "2026-01-11", 0), 二: old(5, "2026-01-12", 5, 3), 三: old(8, "2026-03-01"), 四: old(9, null), 五: old(6, "2026-01-08") },
    day: { date: "2026-01-10", notified: true, queue: [{ slot: 1, ask: "meaning" }], cards: [
      { kanji: "一", level: 5, misses: 0, right: ["meaning", "reading"], from: 0, to: 1 },
      { kanji: "六", level: 5, misses: 1, right: ["reading"] },
    ] },
    reviews: { date: "2026-01-10", cards: [{ kanji: "五", level: 5, misses: 0, right: ["meaning", "reading"], from: 6, to: 7 }], queue: [] },
  };
  const s = m.upgrade(stored, "2026-01-10", mid);
  const { 一, 二, 三, 四, 五 } = s.progress;
  assert.deepEqual([一, 二, 三, 五].map((p) => p.due), ["2026-01-11", "2026-01-12", "2026-03-01", "2026-01-08"], "nothing is rescheduled");
  assert.deepEqual([一, 二, 三, 四, 五].map((p) => m.GROUPS[m.groupOf(p)]), ["Seed", "Sprout", "Bloom", "Evergreen", "Sprout"], "same stages as before");
  assert.ok(四.due > "2026-04-01" && 四.due < "2027-01-10", "the last stage is asked again some time");
  assert.ok(二.difficulty > 三.difficulty, "misses count");
  assert.deepEqual([二.reviews, 二.clean], [5, 3]);
  assert.ok(Object.values(s.progress).every((p) => p.last <= "2026-01-10" && p.last >= p.since));
  assert.deepEqual(s.day.cards.map((c) => c.result), [{ from: null, to: 0 }, undefined]);
  assert.deepEqual(s.reviews.cards[0].result, { from: 1, to: 2 });
  assert.equal(m.upgrade(s, "2026-01-10"), s, "only once");

  const later = play(play(open(s, 12), "reviews"), "day");
  assert.ok(m.GROUPS[m.groupOf(later.progress.二)] === "Sprout" && later.progress.二.stability > 7);
});
