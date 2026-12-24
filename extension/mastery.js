// Mastery, modelled on WaniKani: a finished kanji comes back for review after longer
// and longer breaks, moving up a stage when answered without a miss and down otherwise.
//
// state.progress maps each finished kanji to
// { stage, due, since, reviews, clean }: its stage (1-9), the date of the next review
// (null at the last stage), the date it was first finished, how often it has been reviewed,
// and how many of those reviews had no miss.
import { addDays, isDone, isStarted, keepCards, newCard, onVacation, questions } from "./quiz.js";

export const GROUPS = ["Seed", "Sprout", "Bud", "Bloom", "Evergreen"];
export const LAST_STAGE = 9;

// Days until the review that leads out of each stage. WaniKani's first two are 4 and 8
// hours; everything here happens once a day, so they are one day.
export const DAYS = { 1: 1, 2: 1, 3: 1, 4: 2, 5: 7, 6: 14, 7: 30, 8: 120 };

export const groupOf = (stage) => (stage <= 4 ? 0 : stage <= 6 ? 1 : stage - 5);
export const stageName = (stage) =>
  GROUPS[groupOf(stage)] + (stage <= 4 ? ` ${stage}` : stage <= 6 ? ` ${stage - 4}` : "");

const at = (stage, today) => ({ stage, due: stage === LAST_STAGE ? null : addDays(today, DAYS[stage]) });

export function advance(entry, misses, today) {
  if (!entry) return { ...at(1, today), since: today, reviews: 0, clean: 0 };
  const isReview = entry.due !== null && entry.due <= today;
  if (!misses && !isReview) return entry; // a repeat before its time proves nothing
  // Same penalty as WaniKani: heavier from Sprout up, and with every second miss.
  const down = Math.ceil(misses / 2) * (entry.stage >= 5 ? 2 : 1);
  const stage = misses ? Math.max(1, entry.stage - down) : entry.stage + 1;
  return {
    ...entry,
    ...at(stage, today),
    reviews: entry.reviews + 1,
    clean: entry.clean + (misses ? 0 : 1),
  };
}

// Records the kanji finished since the last call. Their cards get `from` and `to`, the
// stages before and after, which also marks them as recorded.
export function settle(state) {
  const progress = { ...state.progress };
  const record = (session) => ({
    ...session,
    cards: session.cards.map((card, slot) => {
      if (card.to || !isDone(session, slot)) return card;
      const from = progress[card.kanji]?.stage ?? 0;
      progress[card.kanji] = advance(progress[card.kanji], card.misses, state.day.date);
      return { ...card, from, to: progress[card.kanji].stage };
    }),
  });
  return { ...state, day: record(state.day), reviews: record(state.reviews), progress };
}

// Adds the reviews that are due today to the ones still open, the longest overdue first.
// With a daily limit, the rest wait for the next day. On vacation there are none.
export function refreshReviews(state, dict, random = Math.random) {
  const { day, progress, settings } = state;
  let { reviews } = state;
  if (reviews.date !== day.date) {
    // Drop the ones finished on earlier days.
    const open = reviews.cards.map((_, slot) => slot).filter((slot) => !isDone(reviews, slot));
    reviews = { ...keepCards(reviews, open), date: day.date };
  }
  if (onVacation(state)) {
    const done = reviews.cards.map((_, slot) => slot).filter((slot) => isDone(reviews, slot));
    return { ...state, reviews: keepCards(reviews, done) };
  }
  const { cards, queue } = reviews;
  const due = waiting({ ...state, reviews })
    .map((k) => ({ k, due: progress[k].due, order: random() }))
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.order - b.order))
    .slice(0, settings.reviewLimit ? Math.max(0, settings.reviewLimit - cards.length) : undefined)
    .map(({ k }) => k);
  return {
    ...state,
    reviews: {
      ...reviews,
      cards: [...cards, ...due.map((k) => newCard(k, dict))],
      queue: [...queue, ...due.flatMap((_, i) => questions(cards.length + i, settings))],
    },
  };
}

// The kanji due for review that are not in a session yet.
function waiting({ day, reviews, progress }) {
  const busy = new Set([
    ...reviews.cards.filter((_, slot) => !isDone(reviews, slot)).map((c) => c.kanji),
    ...day.cards.filter((_, slot) => !isDone(day, slot)).map((c) => c.kanji),
  ]);
  return Object.keys(progress).filter(
    (k) => progress[k].due && progress[k].due <= day.date && !busy.has(k),
  );
}

export function setReviewLimit(state, reviewLimit, dict) {
  const { reviews } = state;
  const keep = reviews.cards
    .map((_, slot) => slot)
    .filter((slot) => !reviewLimit || slot < reviewLimit || isStarted(reviews.cards[slot]));
  const next = { ...state, settings: { ...state.settings, reviewLimit }, reviews: keepCards(reviews, keep) };
  return refreshReviews(next, dict);
}

// The next date with reviews after today, as { date, count }, or null.
export function nextReviews(state) {
  const { progress, day, settings } = state;
  const tomorrow = addDays(day.date, 1);
  const dates = Object.values(progress).map((p) => p.due).filter((due) => due > day.date);
  dates.push(...waiting(state).map(() => tomorrow)); // held back by the daily limit
  if (!dates.length) return null;
  const date = dates.reduce((a, b) => (a < b ? a : b));
  const count = dates.filter((d) => d === date).length;
  return { date, count: settings.reviewLimit ? Math.min(count, settings.reviewLimit) : count };
}
