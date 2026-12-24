// Reads, updates and saves the state.
import { load, save } from "./platform.js";
import { refreshReviews, settle } from "./mastery.js";
import { ensureDay } from "./quiz.js";
import { creditStreak, resume } from "./streak.js";

let dictionary;
export const loadDictionary = () =>
  (dictionary ??= fetch(new URL("kanji.json", import.meta.url)).then((r) => r.json()));

// Applies `change` to today's state and saves it. The lock keeps the quiz and the
// background work from overwriting each other, e.g. both drawing a set after midnight.
export async function update(change = (state) => state) {
  const dict = await loadDictionary();
  return navigator.locks.request("state", async () => {
    const today = refreshReviews(resume(ensureDay(await load(), dict, new Date())), dict);
    const state = refreshReviews(creditStreak(settle(change(today))), dict);
    await save(state);
    return state;
  });
}
