import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as f from "../extension/fsrs.js";

// Made with the official ts-fsrs 5.4.2 (FSRS-6, long-term scheduler, no fuzz): for each step
// the days since the last one, the grade, and the stability, difficulty and next_interval after it.
const reference = JSON.parse(readFileSync(new URL("fsrs-reference.json", import.meta.url)));
const close = (a, b) => Math.abs(a - b) <= 0.002 + Math.abs(b) * 0.001;

test("same results as the official implementation", () => {
  let compared = 0;
  for (const { retention, steps } of reference) {
    let memory;
    for (const [days, grade, stability, difficulty, interval] of steps) {
      memory = memory ? f.review(memory, days, grade) : f.start(grade);
      assert.ok(close(memory.stability, stability), `stability ${memory.stability}, not ${stability}`);
      assert.ok(close(memory.difficulty, difficulty), `difficulty ${memory.difficulty}, not ${difficulty}`);
      const all = [0, 0.5, 0.999999].map((x) => f.interval(memory.stability, retention, () => x));
      assert.ok(all[0] <= interval && interval <= all[2], `${interval} days isn't in ${all}`);
      if (interval > 30) assert.ok(all[2] - all[0] < 6 + interval * 0.11, "varies only a little");
      compared++;
    }
  }
  assert.equal(compared, 720);
});

test("the interval is when the chance to remember has fallen to the target", () => {
  for (const retention of [0.85, 0.9, 0.95]) {
    const days = f.interval(200, retention, () => 0.5);
    assert.ok(Math.abs(f.retrievability(200, days) - retention) < 0.005);
  }
  assert.equal(f.retrievability(10, 0), 1);
  assert.ok(Math.abs(f.retrievability(10, 10) - 0.9) < 1e-9);
});
