// Mastery: when each finished kanji comes back for review, and how well it is known.
//
// state.progress maps each finished kanji to
// { since, last, due, stability, difficulty, reviews, clean, log }: the dates it was first
// finished, last answered and is due, its memory (see fsrs.js), how often it has been
// reviewed, how many of those reviews had no miss, and all answers as "2026-12-25+" (right)
// or "2026-12-25-" (missed).
import { AGAIN, GOOD, interval, nextDifficulty, review, start } from "./fsrs.js";
import { addDays, daysBetween, isDone, isStarted, keepCards, newCard, onVacation, questions } from "./quiz.js";

// The stages, by how many days a kanji is remembered.
export const GROUPS = ["Seed", "Sprout", "Bud", "Bloom", "Evergreen"];
const FROM_DAYS = [0, 7, 30, 90, 365];
export const groupOf = ({ stability }) => FROM_DAYS.findLastIndex((days) => stability >= days);

export function advance(entry, misses, today, retention, random = Math.random) {
  const grade = misses ? AGAIN : GOOD;
  const days = entry ? daysBetween(entry.last, today) : 0;
  if (entry && days <= 0 && !misses) return entry; // twice on a day proves nothing new
  const memory = entry ? review(entry, Math.max(0, days), grade) : start(grade);
  return {
    since: entry?.since ?? today,
    last: today,
    due: addDays(today, interval(memory.stability, retention, random)),
    ...memory,
    reviews: entry ? entry.reviews + 1 : 0,
    clean: entry ? entry.clean + (misses ? 0 : 1) : 0,
    log: [...(entry?.log ?? []), today + (misses ? "-" : "+")],
  };
}

// Records the kanji finished since the last call. Their cards get `result`, with the stages
// before (null if new) and after, which also marks them as recorded.
export function settle(state, random = Math.random) {
  const progress = { ...state.progress };
  const record = (session) => ({
    ...session,
    cards: session.cards.map((card, slot) => {
      if (card.result || !isDone(session, slot)) return card;
      const before = progress[card.kanji];
      const after = advance(before, card.misses, state.day.date, state.settings.retention, random);
      progress[card.kanji] = after;
      return { ...card, result: { from: before ? groupOf(before) : null, to: groupOf(after) } };
    }),
  });
  return { ...state, day: record(state.day), reviews: record(state.reviews), progress };
}

// Up to version 1.9 each kanji had one of nine stages with fixed breaks, the last of which
// was never asked again. A kanji that got through a break of 14 days is taken to be
// remembered for 14 days, and its misses make it harder.
const OLD_DAYS = { 1: 1, 2: 1, 3: 1, 4: 2, 5: 7, 6: 14, 7: 30, 8: 120, 9: 365 };
const OLD_GROUPS = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 1, 6: 1, 7: 2, 8: 3, 9: 4 };

function fromStage({ stage, due, since, reviews, clean }, today, random) {
  const days = OLD_DAYS[stage];
  let { difficulty } = start(GOOD);
  for (let i = 0; i < reviews - clean; i++) difficulty = nextDifficulty(difficulty, AGAIN);
  // The ones never asked again come back some time in the next year, spread out.
  const next = due ?? addDays(today, 90 + Math.floor(random() * 270));
  const last = addDays(next, -days);
  return {
    since,
    last: last > today ? today : last < since ? since : last,
    due: next,
    stability: days,
    difficulty,
    reviews,
    clean,
    log: [],
  };
}

export function upgrade(stored, today, random = Math.random) {
  const old = Object.entries(stored.progress ?? {}).filter(([, p]) => "stage" in p);
  const isOld = (session) => session?.cards?.some((card) => "to" in card);
  if (!old.length && !isOld(stored.day) && !isOld(stored.reviews)) return stored;
  const convert = (session) =>
    session && {
      ...session,
      cards: session.cards.map(({ from, to, ...card }) =>
        to ? { ...card, result: { from: from ? OLD_GROUPS[from] : null, to: OLD_GROUPS[to] } } : card,
      ),
    };
  const progress = { ...stored.progress };
  for (const [kanji, entry] of old) progress[kanji] = fromStage(entry, today, random);
  return { ...stored, progress, day: convert(stored.day), reviews: convert(stored.reviews) };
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
  return Object.keys(progress).filter((k) => progress[k].due <= day.date && !busy.has(k));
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
