// FSRS-6, the Free Spaced Repetition Scheduler, which Anki uses too. It estimates how long
// each kanji is remembered and asks again when that is about to run out.
// https://github.com/open-spaced-repetition/awesome-fsrs
//
// A memory is { stability, difficulty }: in how many days the chance to remember it falls
// to 90%, and how hard it is, from 1 to 10. The weights are the official defaults, fitted
// to hundreds of millions of reviews. tests/fsrs.test.mjs compares this with the official
// implementation.

export const AGAIN = 1; // missed
export const GOOD = 3; // answered right. FSRS also knows "hard" and "easy", which aren't used

const W = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796,
  1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
];
const DECAY = -W[20];
const FACTOR = 0.9 ** (1 / DECAY) - 1;
const MAX_INTERVAL = 36500;

const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const round = (x) => Math.round(x * 1e4) / 1e4; // enough, and keeps the saved data small

// The chance to remember something after some days.
export const retrievability = (stability, days) => (1 + (FACTOR * days) / stability) ** DECAY;

const firstDifficulty = (grade) => W[4] - Math.exp(W[5] * (grade - 1)) + 1;

// The memory after the first answer.
export const start = (grade) => ({
  stability: W[grade - 1],
  difficulty: round(clamp(firstDifficulty(grade), 1, 10)),
});

export function nextDifficulty(difficulty, grade) {
  const change = -W[6] * (grade - 3);
  const damped = difficulty + (change * (10 - difficulty)) / 9;
  return round(clamp(W[7] * firstDifficulty(4) + (1 - W[7]) * damped, 1, 10));
}

// The memory after a review, some days after the last one.
export function review({ stability: s, difficulty: d }, days, grade) {
  const r = retrievability(s, days);
  const after =
    grade === AGAIN
      ? Math.min(
          W[11] * d ** -W[12] * ((s + 1) ** W[13] - 1) * Math.exp(W[14] * (1 - r)),
          s / Math.exp(W[17] * W[18]),
        )
      : s * (1 + Math.exp(W[8]) * (11 - d) * s ** -W[9] * (Math.exp(W[10] * (1 - r)) - 1));
  return { stability: round(clamp(after, 0.001, MAX_INTERVAL)), difficulty: nextDifficulty(d, grade) };
}

// The days until the chance to remember it falls to `retention`. Longer ones vary a little,
// so that kanji learned together don't always come back together.
export function interval(stability, retention, random = Math.random) {
  const exact = clamp(Math.round((stability / FACTOR) * (retention ** (1 / DECAY) - 1)), 1, MAX_INTERVAL);
  if (exact < 3) return exact;
  const part = (from, to, share) => share * Math.max(0, Math.min(exact, to) - from);
  const spread = 1 + part(2.5, 7, 0.15) + part(7, 20, 0.1) + part(20, Infinity, 0.05);
  const [min, max] = [Math.max(2, Math.round(exact - spread)), Math.round(exact + spread)];
  return Math.min(MAX_INTERVAL, min + Math.floor(random() * (max - min + 1)));
}
