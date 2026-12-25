// Backups: the whole state in a file, also for moving between the app and the extension.
import { DEFAULT_SETTINGS, LEVELS, MAX_FREEZES, MAX_KANJI, MODES } from "./quiz.js";

const APP = "kanji-daily"; // the first name of the app, kept so that older backups still work

export const makeBackup = (state) => JSON.stringify({ app: APP, version: 2, state });

const isDate = (x) => typeof x === "string" && /^\d{4}-\d\d-\d\d$/.test(x);
const isCount = (x) => Number.isInteger(x) && x >= 0;
const isObject = (x) => typeof x === "object" && x !== null && !Array.isArray(x);

function readSettings(from) {
  const settings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(settings)) {
    if (typeof from[key] === typeof settings[key]) settings[key] = from[key];
  }
  const { mode, levels, bands, time, theme, reviewLimit, retention } = settings;
  const areLevels = (x) =>
    Array.isArray(x) && x.length >= 1 && x.length <= MAX_KANJI && x.every((l) => LEVELS.includes(l));
  if (!MODES.includes(mode)) settings.mode = DEFAULT_SETTINGS.mode;
  if (!areLevels(levels)) settings.levels = DEFAULT_SETTINGS.levels;
  if (!areLevels(bands)) settings.bands = DEFAULT_SETTINGS.bands;
  if (!/^\d\d:\d\d$/.test(time)) settings.time = DEFAULT_SETTINGS.time;
  if (!["auto", "light", "dark"].includes(theme)) settings.theme = DEFAULT_SETTINGS.theme;
  if (!(retention >= 0.7 && retention <= 0.97)) settings.retention = DEFAULT_SETTINGS.retention;
  if (!isCount(reviewLimit)) settings.reviewLimit = DEFAULT_SETTINGS.reviewLimit;
  return settings;
}

// Up to version 1.9 there were stages, which upgrade() in mastery.js converts.
function readEntry(p) {
  if (!isObject(p) || !isDate(p.since) || !isCount(p.reviews) || !isCount(p.clean)) return null;
  const { since, due, reviews, clean, stage, last, stability, difficulty, log } = p;
  if (stage !== undefined) {
    const valid = isCount(stage) && stage >= 1 && stage <= 9 && (stage === 9 ? due === null : isDate(due));
    return valid ? { stage, due, since, reviews, clean } : null;
  }
  const valid = isDate(last) && isDate(due) && stability > 0 && difficulty >= 1 && difficulty <= 10;
  if (!valid || !Array.isArray(log)) return null;
  const answers = log.filter((x) => typeof x === "string" && /^\d{4}-\d\d-\d\d[+-]$/.test(x));
  return { since, last, due, stability, difficulty, reviews, clean, log: answers };
}

const isSession = (session, dict) =>
  isObject(session) &&
  isDate(session.date) &&
  Array.isArray(session.cards) &&
  session.cards.every((c) => isObject(c) && dict[c.kanji] && isCount(c.misses) && Array.isArray(c.right)) &&
  Array.isArray(session.queue) &&
  session.queue.every((q) => isObject(q) && session.cards[q.slot] && ["meaning", "reading"].includes(q.ask));

// Returns the state in a backup, leaving out anything damaged, or null if it isn't one.
export function readBackup(text, dict) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    return null;
  }
  if (file?.app !== APP || !isObject(file.state) || !isObject(file.state.progress)) return null;
  const { settings, streak, vacation, progress, recent, day, reviews } = file.state;

  const state = {
    settings: readSettings(isObject(settings) ? settings : {}),
    recent: Array.isArray(recent) ? recent.filter((k) => dict[k]) : [],
    progress: {},
  };
  for (const [kanji, p] of Object.entries(progress)) {
    const entry = dict[kanji] && readEntry(p);
    if (entry) state.progress[kanji] = entry;
  }
  if (isObject(streak) && isCount(streak.count) && isCount(streak.best) && (streak.last === "" || isDate(streak.last))) {
    state.streak = { count: streak.count, best: streak.best, last: streak.last };
    for (const key of ["excused", "finished", "freezes"]) {
      if (isCount(streak[key])) state.streak[key] = streak[key];
    }
    if (state.streak.freezes > MAX_FREEZES) state.streak.freezes = MAX_FREEZES;
  }
  if (isObject(vacation) && isDate(vacation.from) && (vacation.until === null || isDate(vacation.until))) {
    state.vacation = { from: vacation.from, until: vacation.until };
  }
  if (isSession(day, dict) && day.cards.length) state.day = day;
  if (isSession(reviews, dict)) state.reviews = reviews;
  return state;
}
