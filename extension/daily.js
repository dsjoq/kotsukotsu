// The work done in the background: draws the day's set, keeps the count of kanji left
// up to date and sends the reminder.
import { kanjiLeft, nextWake, onVacation, reminderDue } from "./quiz.js";
import { notify, showStatus } from "./platform.js";
import { update } from "./store.js";
import { currentStreak } from "./streak.js";

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export async function tick() {
  let remind = false;
  const state = await update((s) => {
    remind = reminderDue(s, new Date());
    return remind ? { ...s, day: { ...s.day, notified: true } } : s;
  });
  const [kanji, reviews] = [kanjiLeft(state.day), kanjiLeft(state.reviews)];
  await showStatus({
    left: onVacation(state) ? 0 : kanji + reviews,
    wake: nextWake(state, new Date()),
    reminder: state.settings.reminder,
  });

  if (remind) {
    const streak = currentStreak(state);
    const todo = [kanji && `${kanji} new kanji`, reviews && plural(reviews, "review")];
    notify(
      "Time for your kanji",
      `${todo.filter(Boolean).join(" and ")}.${streak ? ` Your streak: ${plural(streak, "day")}.` : ""}`,
    );
  }
}
