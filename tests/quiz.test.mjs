import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as q from "../extension/quiz.js";

const dict = JSON.parse(readFileSync(new URL("../extension/kanji.json", import.meta.url)));
const words = q.vocabulary(dict);
const day = (n, h = 12) => new Date(2026, 0, n, h);
const fresh = (levels, n = 1) => q.ensureDay(levels ? { settings: { levels } } : {}, dict, day(n));

test("draws ten different kanji at the level of each slot", () => {
  const levels = [5, 5, 4, 4, 3, 3, 2, 2, 1, 1];
  const { cards } = fresh(levels).day;
  assert.equal(new Set(cards.map((c) => c.kanji)).size, 10);
  assert.deepEqual(cards.map((c) => dict[c.kanji].level), levels);
});

test("keeps the set all day and never repeats the previous three days", () => {
  let s = fresh();
  assert.equal(q.ensureDay(s, dict, day(1, 23)).day, s.day);
  const seen = [];
  for (let n = 1; n <= 60; n++) {
    s = q.ensureDay(s, dict, day(n));
    const set = s.day.cards.map((c) => c.kanji);
    assert.equal(set.filter((k) => seen.slice(-30).includes(k)).length, 0);
    seen.push(...set);
  }
});

const head = (s) => {
  const { slot, ask } = s.day.queue[0];
  return { kanji: s.day.cards[slot].kanji, ask };
};
const queue = (s) => s.day.queue.map((x) => `${x.slot}${x.ask[0]}`).join(" ");

test("asks the meaning then the reading of each kanji", () => {
  const s = fresh([5, 5, 5]);
  assert.equal(queue(s), "0m 0r 1m 1r 2m 2r");
  assert.equal(q.kanjiLeft(s.day), 3);
});

test("a missed question comes back last", () => {
  let s = fresh([5, 5]);
  const first = head(s);
  s = q.answer(s, "day", first, false);
  assert.equal(queue(s), "0r 1m 1r 0m");
  assert.equal(q.answer(s, "day", first, true), s, "stale answers are ignored");
  assert.ok(q.isSecret(s.day, first.kanji, "reading"));
  s = q.answer(s, "day", head(s), true);
  assert.ok(!q.isSecret(s.day, first.kanji, "reading"));
  assert.ok(!q.isDone(s.day, 0));
  while (s.day.queue.length) s = q.answer(s, "day", head(s), true);
  assert.deepEqual(s.day.cards.map((c) => c.misses), [1, 0]);
  assert.equal(q.kanjiLeft(s.day), 0);
});

test("a miss can be overruled", () => {
  let s = fresh([5, 5]);
  const first = head(s);
  assert.equal(q.overrule(s, "day", first), s);
  s = q.overrule(q.answer(s, "day", first, false), "day", first);
  assert.deepEqual(s.day.cards[0], { kanji: first.kanji, level: 5, misses: 0, right: ["meaning"] });
  assert.equal(queue(s), "0r 1m 1r");
});

test("turning readings off and on again", () => {
  let s = fresh([5, 5, 5]);
  s = q.answer(s, "day", head(s), true); // 0m
  s = q.answer(s, "day", head(s), true); // 0r
  s = q.answer(s, "day", head(s), true); // 1m
  s = q.setReadings(s, false);
  assert.equal(queue(s), "2m");
  s = q.setReadings(s, true);
  assert.equal(queue(s), "2m 2r 1r");
  assert.equal(queue(q.ensureDay({ settings: { levels: [5, 5], readings: false } }, dict, day(1))), "0m 1m");
});

test("a set started with version 1.0 carries on", () => {
  const cards = ["日", "月", "火"].map((kanji, i) => ({ kanji, level: 5, misses: i, done: i === 0 }));
  const old = { settings: { levels: [5, 5, 5] }, day: { date: q.dateKey(day(1)), cards, queue: [2, 1], notified: true } };
  const s = q.ensureDay(old, dict, day(1));
  assert.equal(queue(s), "2m 2r 1m 1r 0r");
  assert.deepEqual(s.day.cards[0], { kanji: "日", level: 5, misses: 0, right: ["meaning"] });
  assert.deepEqual(q.ensureDay(s, dict, day(1)), s);
});

test("changing a level swaps only unanswered kanji", () => {
  let s = fresh();
  const before = s.day.cards.map((c) => c.kanji);
  s = q.answer(s, "day", head(s), true);
  s = q.answer(s, "day", head(s), true);
  s = q.answer(s, "day", head(s), false);
  s = q.setLevels(s, [0, 1, 2], 1, dict);
  assert.deepEqual(s.settings.levels.slice(0, 4), [1, 1, 1, 5]);
  assert.deepEqual(s.day.cards.slice(0, 2).map((c) => c.kanji), before.slice(0, 2));
  assert.equal(dict[s.day.cards[2].kanji].level, 1);
  assert.deepEqual(s.day.cards.slice(3).map((c) => c.kanji), before.slice(3));
});

test("changing how many kanji there are a day", () => {
  let s = fresh([5, 5, 4]);
  s = q.setCount(s, 5, dict);
  assert.deepEqual(s.settings.levels, [5, 5, 4, 4, 4]);
  assert.deepEqual(s.day.cards.map((c) => dict[c.kanji].level), [5, 5, 4, 4, 4]);
  assert.equal(queue(s), "0m 0r 1m 1r 2m 2r 3m 3r 4m 4r");

  s = q.answer(s, "day", head(s), true); // 0m
  s = q.answer(s, "day", head(s), false); // 0r, now last
  s = q.answer(s, "day", head(s), true); // 1m
  s = q.setCount(s, 1, dict);
  assert.equal(queue(s), "1r 0r", "kanji already started stay for today");
  assert.equal(q.ensureDay(s, dict, day(2)).day.cards.length, 1);
  assert.equal(queue(q.setCount(q.setReadings(fresh([5]), false), 3, dict)), "0m 1m 2m");
});

test("the largest set works at every level, day after day", () => {
  for (const level of q.LEVELS) {
    let s = q.setCount(fresh([level]), q.MAX_KANJI, dict);
    for (let n = 2; n < 20; n++) {
      s = q.ensureDay(s, dict, day(n));
      assert.equal(new Set(s.day.cards.map((c) => c.kanji)).size, q.MAX_KANJI);
    }
  }
});

test("when a level runs short, yesterday's kanji come back last", () => {
  let s = q.setCount(fresh([5]), 20, dict);
  for (let n = 2; n < 40; n++) {
    const before = s.day.cards.map((c) => c.kanji);
    s = q.ensureDay(s, dict, day(n));
    assert.ok(!s.day.cards.some((c) => before.includes(c.kanji)));
  }
});

test("reminder and wake-up times", () => {
  let s = fresh();
  assert.equal(q.reminderDue(s, day(1, 8)), false);
  assert.equal(q.reminderDue(s, day(1, 9)), true);
  assert.deepEqual(q.nextWake(s, day(1, 8)), day(1, 9));
  assert.deepEqual(q.nextWake(s, day(1, 10)), day(2, 0));
  s = { ...s, day: { ...s.day, notified: true } };
  assert.equal(q.reminderDue(s, day(1, 10)), false);
});

test("answer checking", () => {
  const is = (kanji, typed) => q.check(typed, dict[kanji].meanings, words);
  assert.equal(is("日", " SUN "), "exact");
  assert.equal(is("食", "to eat"), "exact");
  assert.equal(is("万", "10000"), "exact");
  assert.equal(is("水", "watr"), "close");
  assert.equal(is("手", "sand"), "wrong"); // another kanji's meaning, not a typo
  assert.equal(is("日", "moon"), "wrong");
  assert.equal(is("日", "  "), "wrong");
  for (const [k, e] of Object.entries(dict)) {
    assert.ok(e.meanings.some((m) => q.check(m, e.meanings, words) === "exact"), k);
  }
});

test("usage levels", () => {
  const names = q.LEVELS.map((l) => q.levelName("usage", l));
  assert.deepEqual(names, ["1–200", "201–500", "501–1000", "1001–1500", "1501+"]);
  assert.equal(q.levelName("jlpt", 5), "N5");
  const sizes = q.LEVELS.map((l) => Object.values(dict).filter((e) => q.levelIn("usage", e) === l).length);
  assert.deepEqual(sizes, [200, 300, 500, 500, 711]);
  const ranks = Object.values(dict).flatMap((e) => e.rank ?? []);
  assert.deepEqual(ranks.sort((a, b) => a - b), ranks.map((_, i) => i + 1));
  assert.equal(dict["日"].rank, 1);
});

test("switching modes swaps only unanswered kanji and remembers both sets of levels", () => {
  let s = fresh([5, 4, 1, 1]);
  const before = s.day.cards.map((c) => c.kanji);
  s = q.answer(s, "day", head(s), true);
  s = q.setMode(s, "usage", dict);
  assert.equal(s.day.cards[0].kanji, before[0]);
  assert.ok(s.day.cards.slice(1).every((c) => dict[c.kanji].rank <= 30), "among the most used");
  s = q.setLevels(s, [3], 2, dict);
  assert.equal(q.levelIn("usage", dict[s.day.cards[3].kanji]), 2);
  assert.deepEqual([s.settings.levels, s.settings.bands], [[5, 4, 1, 1], [5, 5, 5, 2]]);
  s = q.setCount(s, 6, dict);
  assert.deepEqual([s.settings.levels, s.settings.bands], [[5, 4, 1, 1, 1, 1], [5, 5, 5, 2, 2, 2]]);
  assert.equal(q.levelIn("usage", dict[s.day.cards[5].kanji]), 2);
  s = q.setMode(s, "jlpt", dict);
  assert.deepEqual(s.day.cards.slice(1).map((c) => c.level), [4, 1, 1, 1, 1]);
});

test("settings from version 1.5 get usage levels of the same length", () => {
  const { settings } = fresh([5, 4, 3]);
  assert.equal(settings.mode, "jlpt");
  assert.deepEqual(settings.bands, [5, 5, 5]);
});
