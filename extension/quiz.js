// Pure quiz logic: no browser APIs, so it can be tested with plain Node.
import { finishKana, spellOut, spellings } from "./kana.js";

// Two ways to go through the kanji. Both have five levels, from 5 (first) to 1 (last):
// "jlpt" goes from N5 to N1, "usage" from the most used kanji to the rare ones.
export const MODES = ["jlpt", "usage"];
export const LEVELS = [5, 4, 3, 2, 1];
const UNRANKED = 9999; // sorts the kanji without a usage rank last
const USAGE = { 5: [1, 200], 4: [201, 500], 3: [501, 1000], 2: [1001, 1500], 1: [1501, Infinity] };

export const levelIn = (mode, { level, rank = UNRANKED }) =>
  mode === "jlpt" ? level : LEVELS.find((l) => rank <= USAGE[l][1]);
export const levelName = (mode, level) =>
  mode === "jlpt" ? `N${level}` : level > 1 ? USAGE[level].join("–") : `${USAGE[1][0]}+`;

export const MAX_KANJI = 50; // a day; must stay under the smallest pool (N5 has 79)
export const DEFAULT_SETTINGS = {
  mode: "jlpt",
  levels: Array(10).fill(5), // one JLPT level per daily kanji, so also how many there are
  bands: Array(10).fill(5), // the same for the usage mode; always as long as `levels`
  readings: true, // ask for the reading as well as the meaning
  study: false, // show new kanji before asking about them
  autoplay: true, // play an example word after an answer
  reviewLimit: 0, // most reviews a day, 0 for all of them
  retention: 0.9, // how likely a kanji should still be remembered when it is asked again
  theme: "auto", // or "light" or "dark"
  autoUpdate: true, // only used by the desktop app
  reminder: true,
  time: "09:00",
};

// Where the levels of the current mode are, and what they are.
const slotKey = ({ mode }) => (mode === "jlpt" ? "levels" : "bands");
export const slotLevels = (settings) => settings[slotKey(settings)];
const resize = (levels, count) => Array.from({ length: count }, (_, i) => levels[i] ?? levels.at(-1));

// Kanji from the last few days are held back, as far as the level has enough of them.
const DAYS_HELD_BACK = 3;
const remember = (kanji, recent, perDay) =>
  [...kanji, ...recent].slice(0, perDay * DAYS_HELD_BACK);

// ---------- Dates ----------

const pad = (n) => String(n).padStart(2, "0");
export const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function reminderAt(now, time) {
  const [h, m] = time.split(":").map(Number);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
}

export function addDays(date, n) {
  const [y, m, d] = date.split("-").map(Number);
  return dateKey(new Date(y, m - 1, d + n));
}

export function daysBetween(from, to) {
  const days = (date) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
  return days(to) - days(from);
}

// state.vacation is null or { from, until }: the first day away and the day of return,
// which is null if open. See streak.js.
export const onVacation = ({ vacation, day }) => vacation !== null && vacation.from <= day.date;

const reminderPending = (state) =>
  state.settings.reminder &&
  !state.day.notified &&
  !onVacation(state) &&
  state.day.queue.length + state.reviews.queue.length > 0;

export const reminderDue = (state, now) =>
  reminderPending(state) && now >= reminderAt(now, state.settings.time);

// The next moment the background worker has something to do.
export function nextWake(state, now) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const reminder = reminderAt(now, state.settings.time);
  return reminderPending(state) && reminder > now ? reminder : midnight;
}

// ---------- Sessions ----------
//
// The state holds two sessions, state.day (today's kanji) and state.reviews, both
// { date, cards, queue }. A card is { kanji, level, misses, right }, where `right` lists
// what has been answered ("meaning", "reading"). The queue holds the questions left,
// { slot, ask }, where slot is the position of the card; its head is the one being asked.

const isPending = (session, slot, ask) =>
  session.queue.some((q) => q.slot === slot && (!ask || q.ask === ask));

export const isStarted = (card) => card.right.length > 0 || card.misses > 0;
export const isDone = (session, slot) => !isPending(session, slot);
export const kanjiLeft = (session) => session.cards.filter((_, i) => isPending(session, i)).length;

// Whether an answer to one question would give away another that is still to come.
export const isSecret = (session, kanji, ask) =>
  isPending(session, session.cards.findIndex((c) => c.kanji === kanji), ask);

export const newCard = (kanji, dict) => ({ kanji, level: dict[kanji].level, misses: 0, right: [] });
export const questions = (slot, { readings }) =>
  (readings ? ["meaning", "reading"] : ["meaning"]).map((ask) => ({ slot, ask }));

const editCard = (session, slot, change) =>
  session.cards.map((card, i) => (i === slot ? { ...card, ...change(card) } : card));

// Records an answer to the question being asked. A miss sends it to the back of the queue.
export function answer(state, name, { kanji, ask }, correct) {
  const session = state[name];
  const [head, ...rest] = session.queue;
  if (!head || head.ask !== ask || session.cards[head.slot].kanji !== kanji) return state; // stale view
  const cards = editCard(session, head.slot, ({ misses, right }) =>
    correct ? { right: [...right, ask] } : { misses: misses + 1 },
  );
  return { ...state, [name]: { ...session, cards, queue: correct ? rest : [...rest, head] } };
}

// Turns the miss just recorded for a question into a correct answer.
export function overrule(state, name, { kanji, ask }) {
  const session = state[name];
  const last = session.queue.at(-1);
  const card = session.cards[last?.slot];
  if (card?.kanji !== kanji || last.ask !== ask || card.misses === 0) return state;
  const cards = editCard(session, last.slot, ({ misses, right }) => ({
    misses: misses - 1,
    right: [...right, ask],
  }));
  return { ...state, [name]: { ...session, cards, queue: session.queue.slice(0, -1) } };
}

// The session with only the cards at the given positions.
export function keepCards(session, slots) {
  const queue = session.queue.filter((q) => slots.includes(q.slot));
  return {
    ...session,
    cards: slots.map((slot) => session.cards[slot]),
    queue: queue.map((q) => ({ ...q, slot: slots.indexOf(q.slot) })),
  };
}

// Adds the reading questions not answered yet, or removes them all.
function withReadings(session, on) {
  const queue = session.queue.filter((q) => q.ask !== "reading");
  if (!on) return { ...session, queue };
  session.cards.forEach((card, slot) => {
    if (card.right.includes("reading")) return;
    // Right after the meaning of the same kanji, or last if that is already answered.
    const meaning = queue.findIndex((q) => q.slot === slot);
    queue.splice(meaning < 0 ? queue.length : meaning + 1, 0, { slot, ask: "reading" });
  });
  return { ...session, queue };
}

export const setReadings = (state, on) => ({
  ...state,
  settings: { ...state.settings, readings: on },
  day: withReadings(state.day, on),
  reviews: withReadings(state.reviews, on),
});

// ---------- The day's set ----------

// Version 1.0 had one question per kanji: the queue held slots and cards had `done`.
function upgrade(day, readings) {
  if (!day.cards.some((c) => "done" in c)) return day;
  const cards = day.cards.map(({ done, ...card }) => ({ ...card, right: done ? ["meaning"] : [] }));
  const queue = day.queue.map((slot) => ({ slot, ask: "meaning" }));
  return withReadings({ ...day, cards, queue }, readings);
}

// The levels in the order they are used up: the one asked for, the harder ones, and then
// the easier ones that are left.
const levelOrder = (level) => [
  ...LEVELS.filter((l) => l <= level),
  ...LEVELS.filter((l) => l > level).reverse(),
];

// Picks a kanji not learned yet. When nothing new is left at all, a kanji of the level
// asked for is repeated.
function draw(dict, level, exclude, { recent, progress, settings }, random) {
  const { mode, levels } = settings;
  const rankOf = (k) => dict[k].rank ?? UNRANKED;
  const mostUsed = (list) =>
    [...list].sort((a, b) => rankOf(a) - rankOf(b)).slice(0, 3 * levels.length);
  // By usage it stays random, but among the most used of the kanji left.
  const pick = (list) => {
    const from = mode === "usage" ? mostUsed(list) : list;
    return from[Math.floor(random() * from.length)];
  };
  const pool = Object.keys(dict).filter((k) => !exclude.has(k));
  const age = (k) => (recent.includes(k) ? recent.indexOf(k) : Infinity); // newest first
  for (const l of levelOrder(level)) {
    const unknown = pool.filter((k) => levelIn(mode, dict[k]) === l && !progress[k]);
    if (!unknown.length) continue;
    const fresh = unknown.filter((k) => age(k) === Infinity);
    if (fresh.length) return pick(fresh);
    // All drawn lately, but never finished: pick from the half seen longest ago.
    return pick(unknown.sort((a, b) => age(b) - age(a)).slice(0, Math.ceil(unknown.length / 2)));
  }
  return pick(pool.filter((k) => levelIn(mode, dict[k]) === level));
}

// Up to version 1.4 a streak had no freezes. The days already in it count towards them.
export const MAX_FREEZES = 3;
export const DAYS_PER_FREEZE = 7;
const fillStreak = ({ count = 0, ...streak } = {}) => ({
  count,
  best: 0,
  last: "",
  excused: 0,
  finished: count,
  freezes: Math.min(MAX_FREEZES, Math.floor(count / DAYS_PER_FREEZE)),
  ...streak,
});

// Returns the state for `now`, drawing a new set if the stored one is from another day.
export function ensureDay(stored, dict, now, random = Math.random) {
  const settings = { ...DEFAULT_SETTINGS, ...stored.settings };
  settings.bands = resize(settings.bands, settings.levels.length);
  const state = {
    settings,
    recent: stored.recent ?? [],
    streak: fillStreak(stored.streak), // see streak.js
    vacation: stored.vacation ?? null,
    progress: stored.progress ?? {}, // see mastery.js
    reviews: stored.reviews ?? { date: "", cards: [], queue: [] },
  };
  if (stored.day?.date === dateKey(now)) {
    return { ...state, day: upgrade(stored.day, settings.readings) };
  }

  const chosen = new Set();
  for (const level of slotLevels(settings)) chosen.add(draw(dict, level, chosen, state, random));
  const cards = [...chosen].map((kanji) => newCard(kanji, dict));
  const queue = cards.flatMap((_, slot) => questions(slot, settings));
  return {
    ...state,
    recent: remember(chosen, state.recent, cards.length),
    day: { date: dateKey(now), cards, queue, notified: false },
  };
}

// The new kanji to show before the next question, a few at a time, if that is wanted.
const STUDY_BATCH = 5;
export function studyBatch({ settings, day, progress }) {
  const isNew = (card) => !isStarted(card) && !card.studied && !progress[card.kanji];
  if (!settings.study || !day.queue.length || !isNew(day.cards[day.queue[0].slot])) return [];
  const upcoming = [...new Set(day.queue.map((q) => q.slot))].map((slot) => day.cards[slot]);
  return upcoming.filter(isNew).slice(0, STUDY_BATCH).map((c) => c.kanji);
}

export const markStudied = (state, kanji) => ({
  ...state,
  day: {
    ...state.day,
    cards: state.day.cards.map((c) => (kanji.includes(c.kanji) ? { ...c, studied: true } : c)),
  },
});

// How far along each level is, as { level: { learned, total, days } }, and the same for
// all levels under `all`. `days` is how many days from today it takes to learn the rest
// with the current settings: 0 if today's kanji are enough, null if nothing is left.
export function forecast({ settings, progress, day }, dict) {
  const { mode } = settings;
  const result = Object.fromEntries([...LEVELS, "all"].map((l) => [l, { learned: 0, total: 0, days: null }]));
  for (const [kanji, entry] of Object.entries(dict)) {
    for (const row of [result[levelIn(mode, entry)], result.all]) {
      row.total += 1;
      if (progress[kanji]) row.learned += 1;
    }
  }
  const left = Object.fromEntries(Object.entries(result).map(([l, row]) => [l, row.total - row.learned]));
  const learn = (level, days) => {
    for (const l of [level, "all"]) {
      left[l] -= 1;
      if (left[l] === 0) result[l].days = days;
    }
  };

  // The same steps as the daily draw: what is open today, then a full set every day.
  day.cards.forEach(({ kanji }, slot) => {
    if (!isDone(day, slot) && !progress[kanji]) learn(levelIn(mode, dict[kanji]), 0);
  });
  for (let days = 1; left.all > 0; days++) {
    for (const wanted of slotLevels(settings)) {
      const level = levelOrder(wanted).find((l) => left[l] > 0);
      if (level) learn(level, days);
    }
  }
  return result;
}

// Sets the level of the given slots. Kanji not answered yet today are swapped at once;
// the ones already attempted stay, and the new level applies from tomorrow.
export function setLevels(state, slots, level, dict, random = Math.random) {
  const levels = [...slotLevels(state.settings)];
  const changed = slots.filter((slot) => levels[slot] !== level);
  for (const slot of changed) levels[slot] = level;
  const settings = { ...state.settings, [slotKey(state.settings)]: levels };
  return redraw({ ...state, settings }, changed, dict, random);
}

// Switches between JLPT and usage. Today's kanji are swapped like with setLevels.
export const setMode = (state, mode, dict, random = Math.random) =>
  redraw({ ...state, settings: { ...state.settings, mode } }, [...state.settings.levels.keys()], dict, random);

function redraw(state, slots, dict, random) {
  const levels = slotLevels(state.settings);
  const cards = [...state.day.cards];
  let { recent } = state;
  for (const slot of slots) {
    if (isStarted(cards[slot])) continue;
    const exclude = new Set(cards.map((c) => c.kanji));
    const kanji = draw(dict, levels[slot], exclude, { ...state, recent }, random);
    cards[slot] = newCard(kanji, dict);
    recent = remember([kanji], recent, levels.length);
  }
  return { ...state, recent, day: { ...state.day, cards } };
}

// Changes how many kanji there are a day, starting today. New ones take the level of the
// last one; when there are fewer, the ones already started today stay until tomorrow.
export function setCount(state, count, dict, random = Math.random) {
  const settings = {
    ...state.settings,
    levels: resize(state.settings.levels, count),
    bands: resize(state.settings.bands, count),
  };
  const keep = Math.max(count, state.day.cards.findLastIndex(isStarted) + 1);
  const cards = state.day.cards.slice(0, keep);
  const queue = state.day.queue.filter((q) => q.slot < keep);
  let { recent } = state;
  for (let slot = cards.length; slot < count; slot++) {
    const exclude = new Set(cards.map((c) => c.kanji));
    const kanji = draw(dict, slotLevels(settings)[slot], exclude, { ...state, settings, recent }, random);
    cards.push(newCard(kanji, dict));
    queue.push(...questions(slot, state.settings));
    recent = remember([kanji], recent, count);
  }
  return { ...state, settings, recent, day: { ...state.day, cards, queue } };
}

// ---------- Checking answers ----------

export const normalize = (s) =>
  s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’.]|(?<=\d),(?=\d)/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(to|the|an?) (?=.)/, "");

// "Product (x*y)" is accepted with or without the part in brackets.
const accepted = (meaning) =>
  [meaning, meaning.replace(/\([^)]*\)/g, " ")].map(normalize).filter(Boolean);

const tolerance = (length) => (length <= 3 ? 0 : length <= 5 ? 1 : length <= 7 ? 2 : 3);

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    }
    row = next;
  }
  return row[b.length];
}

// Every meaning in the dictionary, used to tell typos from other words.
export const vocabulary = (dict) =>
  new Set(Object.values(dict).flatMap((e) => e.meanings.flatMap(accepted)));

// Returns "exact", "close" (a typo) or "wrong".
export function check(input, meanings, words) {
  const typed = normalize(input);
  if (!typed) return "wrong";
  const answers = meanings.flatMap(accepted);
  if (answers.includes(typed)) return "exact";
  if (words.has(typed)) return "wrong"; // "sand" is not a typo of "hand"
  return answers.some((a) => distance(typed, a) <= tolerance(a.length)) ? "close" : "wrong";
}

// じ/ぢ and ず/づ sound the same and share a romaji spelling, so mixing them up is "close".
const merge = (kana) => kana.replace(/ぢ/g, "じ").replace(/づ/g, "ず");

// Same results as check(), or "not kana" if the input can't be a reading at all.
export function checkReading(input, { on, kun }) {
  const kana = finishKana(input);
  if (!kana) return "not kana";
  const typed = spellOut(kana);
  const answers = [...on, ...kun].flatMap(spellings).map(spellOut);
  if (answers.includes(typed)) return "exact";
  return answers.map(merge).includes(merge(typed)) ? "close" : "wrong";
}
