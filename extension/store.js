// Reads, updates and saves the state.
import { load, save } from "./platform.js";
import { refreshReviews, settle, upgrade } from "./mastery.js";
import { dateKey, ensureDay } from "./quiz.js";
import { creditStreak, resume } from "./streak.js";

let dictionary;
export const loadDictionary = () =>
  (dictionary ??= fetch(new URL("kanji.json", import.meta.url)).then((r) => r.json()));

// Turns saved data, also from an older version or a backup, into the state of right now.
export function open(stored, dict, now = new Date()) {
  return refreshReviews(resume(ensureDay(upgrade(stored, dateKey(now)), dict, now)), dict);
}

// Applies `change` to today's state and saves it. The lock keeps the quiz and the
// background work from overwriting each other, e.g. both drawing a set after midnight.
export async function update(change = (state) => state) {
  const dict = await loadDictionary();
  return navigator.locks.request("state", async () => {
    const state = refreshReviews(creditStreak(settle(change(open(await load(), dict)))), dict);
    await save(state);
    return state;
  });
}
