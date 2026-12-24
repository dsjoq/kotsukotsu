// The streak, and what keeps it going when you can't study: vacations and freezes.
//
// state.streak is { count, best, last, excused, finished, freezes }:
//   count, best  days in a row with every kanji answered, now and at most
//   last         the date of the latest such day, "" if there is no streak
//   excused      how many of the days since then don't count as missed
//   finished     all days ever finished; every seventh earns a freeze
//   freezes      how many are left; each makes up for one missed day
//
// Nothing changes while days go by. What was missed is worked out from the dates, so it
// makes no difference whether the computer was on. Dates are YYYY-MM-DD, so comparing
// them as text also compares them in time.
import {
  DAYS_PER_FREEZE, MAX_FREEZES, addDays, daysBetween, isDone, isStarted, keepCards, onVacation,
} from "./quiz.js";
import { DAYS } from "./mastery.js";

const later = (a, b) => (a > b ? a : b);

// The days before today that broke the streak, unless freezes make up for them.
export function missedDays(state) {
  const { streak, vacation, day } = state;
  if (!streak.last) return 0;
  const away = onVacation(state)
    ? daysBetween(later(vacation.from, addDays(streak.last, 1)), day.date)
    : 0;
  return Math.max(0, daysBetween(streak.last, day.date) - 1 - streak.excused - away);
}

// The levels of a streak, each with the days it takes. The last one repeats every year:
// Eternal, Eternal 2, Eternal 3 and so on.
export const TIERS = [
  { name: "Spark", days: 1 },
  { name: "Ember", days: 7 },
  { name: "Flame", days: 21 },
  { name: "Blaze", days: 50 },
  { name: "Inferno", days: 100 },
  { name: "Phoenix", days: 200 },
  { name: "Sun", days: 365 },
  { name: "Nova", days: 500 },
  { name: "Galaxy", days: 730 },
  { name: "Eternal", days: 1000 },
];
const YEAR = 365;
const LAST = TIERS.length - 1;

// The number of the level a streak has reached, from 0, or -1.
export const tierOf = (count) =>
  count < TIERS[LAST].days
    ? TIERS.findLastIndex(({ days }) => count >= days)
    : LAST + Math.floor((count - TIERS[LAST].days) / YEAR);

// The name and days of a level by its number, also past the end of TIERS. `look` is the
// level whose colour it has.
export function tierAt(number) {
  if (number <= LAST) return { ...TIERS[number], look: number };
  const { name, days } = TIERS[LAST];
  const more = number - LAST;
  return { name: `${name} ${more + 1}`, days: days + more * YEAR, look: LAST };
}

const isKept = (state) => missedDays(state) <= state.streak.freezes;

// Still stands while today is unfinished.
export const currentStreak = (state) => (isKept(state) ? state.streak.count : 0);

// Counts the day once everything is answered. Adding kanji afterwards doesn't undo it.
export function creditStreak(state) {
  const { day } = state;
  if (day.queue.length > 0 || state.streak.last >= day.date) return state;
  if (onVacation(state)) state = endVacation(state, day.date);

  const { streak } = state;
  const count = currentStreak(state) + 1;
  const finished = streak.finished + 1;
  const earned = finished % DAYS_PER_FREEZE === 0 ? 1 : 0;
  const freezes = streak.freezes - (isKept(state) ? missedDays(state) : 0);
  return {
    ...state,
    streak: {
      count,
      best: Math.max(count, streak.best),
      last: day.date,
      excused: 0,
      finished,
      freezes: Math.min(MAX_FREEZES, freezes + earned),
    },
  };
}

// ---------- Coming back after missed days ----------

// What to ask on return, or null: how many days were missed, whether freezes made up for
// them, and the streak at stake.
export function absence(state) {
  const missed = missedDays(state);
  if (!missed || !state.streak.count || onVacation(state)) return null;
  return { missed, kept: isKept(state), count: state.streak.count };
}

// "I was away": the missed days become vacation after all.
export function excuseAbsence(state) {
  const missed = missedDays(state);
  const { day, streak } = state;
  const shifted = postponeReviews(state, addDays(day.date, -missed), day.date);
  return { ...shifted, streak: { ...streak, excused: streak.excused + missed } };
}

// "I wasn't": uses the freezes, or starts over if there are too few.
export function acceptAbsence(state) {
  const { streak } = state;
  const missed = missedDays(state);
  const change = isKept(state)
    ? { freezes: streak.freezes - missed, excused: streak.excused + missed }
    : { count: 0, last: "", excused: 0 };
  return { ...state, streak: { ...streak, ...change } };
}

// ---------- Vacation ----------

// A day that is already finished can't be the first one away.
export const firstDayAway = ({ day }) => (day.queue.length ? day.date : addDays(day.date, 1));

export function startVacation(state, from, until = null) {
  const start = later(from, firstDayAway(state));
  return { ...state, vacation: { from: start, until: until > start ? until : null } };
}

// Ends a vacation on the given day, the first one back.
export function endVacation(state, end) {
  const { streak, vacation } = state;
  const next = { ...state, vacation: null };
  if (end <= vacation.from) return next; // called off
  const from = streak.last ? later(vacation.from, addDays(streak.last, 1)) : end;
  const excused = streak.excused + Math.max(0, daysBetween(from, end));
  return { ...postponeReviews(next, vacation.from, end), streak: { ...streak, excused } };
}

// Ends a vacation whose day of return has come.
export function resume(state) {
  const { vacation, day } = state;
  return vacation?.until && vacation.until <= day.date ? endVacation(state, vacation.until) : state;
}

// Moves the reviews on by the days away, from `from` up to but not including `end`.
function postponeReviews(state, from, end) {
  const { day, reviews } = state;
  const progress = {};
  for (const [kanji, entry] of Object.entries(state.progress)) {
    progress[kanji] = entry;
    if (!entry.due) continue;
    // For a kanji answered while away, only the days after that count.
    const answered = addDays(entry.due, -DAYS[entry.stage]);
    const days = daysBetween(later(from, addDays(answered, 1)), end);
    if (days > 0) progress[kanji] = { ...entry, due: addDays(entry.due, days) };
  }
  const keep = reviews.cards
    .map((_, slot) => slot)
    .filter((slot) => {
      const card = reviews.cards[slot];
      return isDone(reviews, slot) || isStarted(card) || progress[card.kanji].due <= day.date;
    });
  return { ...state, progress, reviews: keepCards(reviews, keep) };
}
