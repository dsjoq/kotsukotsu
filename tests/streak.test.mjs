import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as q from "../extension/quiz.js";
import * as m from "../extension/mastery.js";
import * as t from "../extension/streak.js";

const dict = JSON.parse(readFileSync(new URL("../extension/kanji.json", import.meta.url)));
const date = (n) => q.dateKey(new Date(2026, 0, n)); // day 32 is 1 February
// The same steps as update() in store.js.
const open = (s, n) => m.refreshReviews(t.resume(q.ensureDay(s, dict, new Date(2026, 0, n, 12))), dict);
const save = (s) => m.refreshReviews(t.creditStreak(m.settle(s)), dict);
const start = (n = 1, settings = {}) => open({ settings: { levels: [5, 5], readings: false, ...settings } }, n);

function play(s, name) {
  while (s[name].queue.length) {
    const { slot, ask } = s[name].queue[0];
    s = save(q.answer(s, name, { kanji: s[name].cards[slot].kanji, ask }, true));
  }
  return s;
}
// Finishes the kanji of each of these days.
function study(s, first, last = first) {
  for (let n = first; n <= last; n++) s = play(open(s, n), "day");
  return s;
}
const streak = (s) => t.currentStreak(s);

test("counts days in a row, once each", () => {
  let s = start(27);
  assert.equal(streak(s), 0);
  s = study(s, 27, 32);
  assert.deepEqual([s.streak.count, s.streak.best, s.streak.last], [6, 6, "2026-02-01"]);
  s = save(q.setCount(s, 3, dict)); // more practice on a day already counted
  assert.equal(study(s, 32).streak.count, 6);
  assert.equal(streak(open(s, 33)), 6, "stands until the day is over");
});

test("is lost after a missed day without freezes, if you weren't away", () => {
  let s = open(study(start(), 1, 3), 5);
  assert.deepEqual(t.absence(s), { missed: 1, kept: false, count: 3 });
  assert.equal(streak(s), 0);
  s = save(t.acceptAbsence(s));
  assert.equal(t.absence(s), null);
  s = study(s, 5);
  assert.deepEqual([s.streak.count, s.streak.best], [1, 3]);
});

test("every seventh finished day earns a freeze, up to three", () => {
  let s = study(start(), 1, 6);
  assert.equal(s.streak.freezes, 0);
  const freezes = [7, 14, 21, 28].map((n) => (s = study(s, Number(s.streak.last.slice(-2)) + 1, n)).streak.freezes);
  assert.deepEqual(freezes, [1, 2, 3, 3]);
});

test("freezes make up for missed days", () => {
  let s = study(start(), 1, 14);
  for (const n of [15, 16, 17]) s = open(s, n); // computer on, nothing done
  assert.deepEqual(t.absence(s), { missed: 2, kept: true, count: 14 });
  assert.equal(streak(s), 14);

  const answered = study(save(t.acceptAbsence(s)), 17);
  assert.equal(t.absence(open(t.acceptAbsence(s), 17)), null, "asks only once");
  const ignored = study(s, 17);
  for (const x of [answered, ignored]) {
    assert.deepEqual([x.streak.count, x.streak.freezes, x.streak.excused], [15, 0, 0]);
  }
  assert.equal(t.absence(open(s, 18)).kept, false, "a third day is too much");
});

test("having been away after all saves the streak and the freezes", () => {
  let s = open(study(start(), 1, 7), 20);
  assert.deepEqual(t.absence(s), { missed: 12, kept: false, count: 7 });
  assert.equal(s.reviews.cards.length, 14);
  s = save(t.excuseAbsence(s));
  assert.equal(t.absence(s), null);
  assert.deepEqual([streak(s), s.streak.freezes], [7, 1]);
  s = study(s, 20);
  assert.deepEqual([s.streak.count, s.streak.excused], [8, 0]);
  assert.equal(t.absence(open(s, 22)).missed, 1, "later days count again");
});

test("a vacation pauses streak, reviews and reminder until the day of return", () => {
  let s = study(start(), 1, 5);
  const before = s.progress;
  assert.equal(t.firstDayAway(s), date(6));
  s = save(t.startVacation(s, date(1), date(16)));
  assert.deepEqual(s.vacation, { from: date(6), until: date(16) });
  for (const n of [6, 10, 15]) {
    s = open(s, n);
    assert.equal(s.reviews.cards.length, 0);
    assert.equal(streak(s), 5);
    assert.equal(t.absence(s), null);
    assert.equal(q.reminderDue(s, new Date(2026, 0, n, 12)), false);
  }
  s = open(s, 16);
  assert.equal(s.vacation, null);
  assert.equal(q.reminderDue(s, new Date(2026, 0, 16, 12)), true);
  for (const k of Object.keys(before)) assert.equal(q.daysBetween(before[k].due, s.progress[k].due), 10);
  const due = Object.values(before).filter((p) => p.due <= date(6)).length;
  assert.equal(s.reviews.cards.length, due, "the same reviews as on the first day away");
  assert.equal(t.absence(s), null);
  assert.equal(study(s, 16).streak.count, 6);
});

test("the result is the same if the computer was off", () => {
  const s = save(t.startVacation(study(start(), 1, 5), date(6), date(16)));
  let on = s;
  for (let n = 6; n <= 16; n++) on = open(on, n);
  const off = open(s, 16);
  assert.deepEqual([on.streak, on.progress], [off.streak, off.progress]);
});

test("coming back later than planned", () => {
  let s = open(t.startVacation(study(start(), 1, 7), date(8), date(12)), 14);
  assert.deepEqual(t.absence(s), { missed: 2, kept: false, count: 7 });
  const due = s.progress;
  s = save(t.excuseAbsence(s));
  assert.equal(streak(s), 7);
  for (const k of Object.keys(due)) assert.equal(q.daysBetween(due[k].due, s.progress[k].due), 2);
});

test("an open vacation ends when a day is finished, not before", () => {
  let s = t.startVacation(study(start(), 1, 3), date(4));
  s = open(s, 10);
  const early = s.day.cards[0].kanji;
  s = save(q.answer(s, "day", { kanji: early, ask: "meaning" }, true)); // one of two
  assert.ok(q.onVacation(s));
  assert.equal(s.progress[early].due, date(12));
  const old = Object.keys(s.progress).filter((k) => k !== early);
  const before = s.progress;

  s = study(s, 12);
  assert.equal(s.vacation, null);
  assert.equal(s.streak.count, 4);
  for (const k of old) assert.equal(q.daysBetween(before[k].due, s.progress[k].due), 8);
  assert.equal(s.progress[early].due, date(13), "learned while away: only the day since then");
  for (const { kanji } of s.day.cards) assert.equal(s.progress[kanji].due, date(14));
  assert.ok(s.reviews.cards.length > 0, "reviews are back");
});

test("days missed before a vacation still count", () => {
  let s = t.startVacation(open(study(start(), 1, 3), 6), date(6), date(10));
  assert.equal(streak(s), 0);
  assert.equal(t.absence(s), null, "doesn't ask while away");
  s = open(s, 10);
  assert.deepEqual(t.absence(s), { missed: 2, kept: false, count: 3 });
});

test("a planned or fresh vacation can be called off", () => {
  let s = open(study(start(), 1, 3), 4);
  for (const from of [date(4), date(8)]) {
    const off = save(t.endVacation(save(t.startVacation(s, from)), date(4)));
    assert.deepEqual([off.vacation, off.streak, off.progress], [null, s.streak, s.progress]);
    assert.equal(off.reviews.cards.length, s.reviews.cards.length);
  }
  assert.equal(t.startVacation(s, date(8), date(8)).vacation.until, null);
});

test("a started review isn't thrown away on return", () => {
  let s = open(study(start(), 1, 3), 9);
  const { slot, ask } = s.reviews.queue[0];
  const { kanji } = s.reviews.cards[slot];
  s = save(q.answer(s, "reviews", { kanji, ask }, false));
  s = save(t.excuseAbsence(s));
  assert.equal(s.reviews.cards.find((c) => c.kanji === kanji).misses, 1);
  play(s, "reviews");
});

test("streak levels", () => {
  assert.equal(t.tierOf(0), -1);
  const names = Object.fromEntries(
    [1, 6, 7, 21, 49, 50, 100, 200, 364, 365, 500, 730, 999, 1000, 1364, 1365, 1730, 4650].map((n) => [n, t.tierAt(t.tierOf(n)).name]),
  );
  assert.deepEqual(names, {
    1: "Spark", 6: "Spark", 7: "Ember", 21: "Flame", 49: "Flame", 50: "Blaze", 100: "Inferno", 200: "Phoenix",
    364: "Phoenix", 365: "Sun", 500: "Nova", 730: "Galaxy", 999: "Galaxy", 1000: "Eternal", 1364: "Eternal",
    1365: "Eternal 2", 1730: "Eternal 3", 4650: "Eternal 11",
  });
  for (let n = 1; n < 5000; n++) {
    const tier = t.tierOf(n);
    assert.ok(t.tierAt(tier).days <= n && n < t.tierAt(tier + 1).days, `${n} days`);
  }
});
