import { canPlay, play, wake, wordsFor } from "./audio.js";
import { makeBackup, readBackup } from "./backup.js";
import { plural } from "./daily.js";
import { finishKana, hiragana, toKana } from "./kana.js";
import { toSpreadsheet } from "./export.js";
import { retrievability } from "./fsrs.js";
import { GROUPS, groupOf, nextReviews, setReviewLimit } from "./mastery.js";
import { autostart, onChange, openInTab, saveFile, updates } from "./platform.js";
import {
  DAYS_PER_FREEZE, LEVELS, MAX_FREEZES, MAX_KANJI, addDays, answer, check, checkReading, daysBetween,
  forecast, isDone, isSecret, kanjiLeft, levelName, markStudied, onVacation, overrule, setCount,
  setLevels, setMode, setReadings, slotLevels, studyBatch, vocabulary,
} from "./quiz.js";
import { loadDictionary, open as openState, update } from "./store.js";
import {
  TIERS, absence, acceptAbsence, currentStreak, endVacation, excuseAbsence, firstDayAway, startVacation, tierAt, tierOf,
} from "./streak.js";

const $ = (id) => document.getElementById(id);
const dict = await loadDictionary();
const words = vocabulary(dict);

let state = await update();
let view = location.hash === "#settings" ? "settings" : "home"; // the id of the <main> on screen
let session = "day"; // or "reviews": what the quiz and the summary are about
let question = null; // { kanji, ask } on screen, where ask is "meaning" or "reading"
let result = null; // the verdict, while an answer is being shown
let saving = false; // ignores a second Enter while an answer is being saved
let lesson = []; // the new kanji being shown before their questions
let page = 0; // which of them is on screen
let filter = null; // the mastery group shown in the collection, or null for all

const jisho = (kanji) => `https://jisho.org/search/${encodeURIComponent(`${kanji} #kanji`)}`;

function element(tag, props = {}, ...children) {
  const { dataset = {}, ...rest } = props;
  const el = Object.assign(document.createElement(tag), rest);
  Object.assign(el.dataset, dataset);
  el.append(...children);
  return el;
}

// Restarts a CSS animation class.
function animate(el, name) {
  el.classList.remove(name);
  void el.offsetWidth;
  el.classList.add(name);
}

const chip = (group) =>
  element("span", { className: "chip", dataset: { group }, textContent: GROUPS[group] });

// た.べる becomes たべる with a lighter べる, the part written after the kanji, and -び (only
// at the end of words) becomes ～び.
function readingNodes(reading) {
  const [stem, ending] = reading.replaceAll("-", "～").split(".");
  return ending ? [stem, element("span", { className: "ending", textContent: ending })] : [stem];
}

const readingRows = ({ on, kun }) =>
  [["On", on], ["Kun", kun]]
    .filter(([, list]) => list.length)
    .flatMap(([name, list]) => [
      element("dt", { textContent: name, lang: "en" }),
      element("dd", {}, ...list.flatMap((reading, i) => (i ? ["、", ...readingNodes(reading)] : readingNodes(reading)))),
    ]);

// The example words with their play buttons.
function wordRows(kanji) {
  return wordsFor(kanji).map((word) => {
    const row = $("word").content.firstElementChild.cloneNode(true);
    row.querySelector(".written").textContent = word.word;
    row.querySelector(".spoken").textContent = word.reading;
    row.querySelector(".text").textContent = row.querySelector(".text").title = word.meaning;
    const button = row.querySelector(".play");
    button.style.visibility = canPlay(word) ? "" : "hidden";
    button.ariaLabel = button.title = `Play ${word.word}`;
    button.addEventListener("click", () => play(word));
    return row;
  });
}

// Plays the word that uses the reading just typed, or else the first one.
function autoplay(kanji, typed = null) {
  if (!state.settings.autoplay) return;
  const words = wordsFor(kanji).filter(canPlay);
  const word = words.find((w) => typed && hiragana(w.reading).includes(typed)) ?? words[0];
  if (word) play(word);
}

const usageOf = ({ rank }) => (rank ? `no. ${rank}` : "rare");
// Where a kanji is in the current progression, for the corner of its card.
const place = (kanji) =>
  state.settings.mode === "jlpt" ? `N${dict[kanji].level}` : `Usage: ${usageOf(dict[kanji])}`;

function duration(days) {
  if (days === null) return "done";
  if (days === 0) return "today";
  if (days < 14) return plural(days, "day");
  if (days < 60) return plural(Math.round(days / 7), "week");
  if (days < 730) return plural(Math.round(days / 30.4), "month");
  return `${(days / 365.25).toFixed(1)} years`;
}

// "tomorrow", "in 12 days"
function fromNow(date) {
  const days = daysBetween(state.day.date, date);
  return days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${duration(days)}`;
}

function dayName(date) {
  if (date === state.day.date) return "today";
  if (date === addDays(state.day.date, 1)) return "tomorrow";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });
}

// ---------- Rendering ----------

const pages = {
  home: renderHome, study: renderStudy, quiz: renderQuiz, summary: renderSummary,
  collection: renderCollection, settings: renderSettings,
};

function render() {
  document.documentElement.dataset.theme = state.settings.theme;
  for (const id of Object.keys(pages)) $(id).hidden = id !== view;
  for (const tab of document.querySelectorAll("nav button")) {
    tab.toggleAttribute("aria-current", tab.dataset.view === view);
  }
  const streak = currentStreak(state);
  $("streak-count").textContent = streak;
  $("streak").title = `Streak: ${plural(streak, "day")}. Best: ${plural(state.streak.best, "day")}.`;
  document.body.dataset.tier = streak ? tierAt(tierOf(streak)).look : -1;
  $("streak").className = $("streak-card").className = onVacation(state) ? "paused" : streak ? "" : "cold";
  pages[view]();
}

function go(to) {
  view = to;
  result = null;
  scrollTo(0, 0);
  render();
}

function renderHome() {
  const { day, reviews, progress, vacation } = state;
  const away = onVacation(state);
  const next = nextReviews(state);
  const left = { day: kanjiLeft(day), reviews: kanjiLeft(reviews) };
  const notes = {
    day: away ? "Finishing these ends your vacation" : !left.day ? "Done for today" : left.day < day.cards.length ? "Keep going" : "Ready to learn",
    reviews: away ? "Paused until you’re back" : left.reviews ? "Ready to review" : next ? `Next: ${next.count} ${dayName(next.date)}` : "Finish a kanji to get reviews",
  };
  for (const name of ["day", "reviews"]) {
    $(`${name}-note`).textContent = notes[name];
    $(`${name}-left`).textContent = left[name] || (state[name].cards.length && !away ? "✓" : "");
    $(`start-${name}`).classList.toggle("empty", !left[name]);
    $(`start-${name}`).disabled = !state[name].cards.length;
  }

  $("vacation").hidden = !away;
  if (away) {
    const back = vacation.until ? `You’re back ${dayName(vacation.until)}.` : "Come back whenever you like.";
    const streak = currentStreak(state);
    $("vacation-text").textContent = streak ? `Your ${streak}-day streak is paused. ${back}` : back;
  }
  renderStreak();
  renderFreezes();
  renderSeen();
  askAbout(absence(state));

  const learned = Object.entries(progress);
  $("stages").replaceChildren(
    ...GROUPS.map((name, group) => {
      const count = learned.filter(([, p]) => groupOf(p) === group).length;
      const tile = element("button", { type: "button", dataset: { group } }, element("b", { textContent: count }), name);
      tile.addEventListener("click", () => {
        filter = group;
        go("collection");
      });
      return tile;
    }),
  );
}

function renderStreak() {
  const streak = currentStreak(state);
  const tier = tierOf(streak);
  const { name, days } = streak ? tierAt(tier) : { name: "No streak yet", days: 0 };
  const next = tierAt(tier + 1);
  $("tier-name").textContent = name;
  $("tier-note").textContent = streak
    ? `${plural(streak, "day")}, ${next.days - streak} more to ${next.name}`
    : "Finish a day to start one";
  $("tier-progress").style.width = `${(100 * (streak - days)) / (next.days - days)}%`;
}

$("streak-card").addEventListener("click", () => {
  const { best } = state.streak;
  const current = tierOf(currentStreak(state));
  // All the named ones, and past those up to the next one to reach.
  const count = Math.max(TIERS.length, tierOf(best) + 2);
  const tiers = Array.from({ length: count }, (_, number) => ({ number, ...tierAt(number) }));
  $("tier-list").replaceChildren(
    ...tiers.map(({ number, name, days, look }) =>
      element(
        "li",
        { className: number === current ? "current" : best >= days ? "" : "locked", dataset: { tier: look } },
        $("streak-card").querySelector("svg").cloneNode(true),
        name,
        element("span", { textContent: plural(days, "day") }),
      ),
    ),
  );
  $("tiers").showModal();
  $("tier-list").querySelector(".current")?.scrollIntoView({ block: "nearest" });
});

// How much of each level has been seen, and how long the rest takes.
function renderSeen() {
  const { mode, levels } = state.settings;
  const rows = forecast(state, dict);
  $("mode-name").textContent = mode === "jlpt" ? "by JLPT level" : "by usage";
  $("seen").replaceChildren(
    ...[...LEVELS, "all"].flatMap((level) => {
      const { learned, total, days } = rows[level];
      const fill = element("span");
      fill.style.width = `${(100 * learned) / total}%`;
      // Rounded down, so 100% means all of them.
      const percent = Math.floor((100 * learned) / total);
      const count = `${learned} of ${total}`;
      const when = days ? `${count}, the rest by ${dayName(addDays(state.day.date, days))}` : count;
      const className = level === "all" ? "total" : "";
      return [
        element("span", { className, textContent: level === "all" ? "All" : levelName(mode, level) }),
        element("div", { className: "bar", title: when }, fill),
        element("span", { className: `number ${className}`, title: when, textContent: learned && !percent ? "<1%" : `${percent}%` }),
        element("span", { className: "number time", title: when, textContent: duration(days) }),
      ];
    }),
  );
  $("pace").textContent = `Time left to 100% with ${levels.length} new kanji every day.`;
}

function renderFreezes() {
  const { freezes, finished } = state.streak;
  [...$("freezes").querySelectorAll("svg")].forEach((flake, i) => flake.classList.toggle("on", i < freezes));
  const wait = DAYS_PER_FREEZE - (finished % DAYS_PER_FREEZE);
  $("freezes-text").textContent =
    freezes === MAX_FREEZES
      ? `${freezes} streak freezes, the most you can have`
      : `${freezes ? plural(freezes, "streak freeze") : "No streak freezes"}, ${freezes ? "another" : "one"} after ${plural(wait, "more day", "more days")}`;
  $("freezes").title = "Each freeze makes up for one missed day.";
}

// After missed days, asks whether that was a vacation. `gap` is null if nothing was missed.
function askAbout(gap) {
  const dialog = $("absence");
  if (!gap) return;
  const { missed, kept, count } = gap;
  $("absence-text").textContent = kept
    ? `You missed ${plural(missed, "day")}, and ${plural(missed, "freeze")} kept your ${count}-day streak going. ` +
      "If you were away, you get them back and your reviews wait for you."
    : `You missed ${plural(missed, "day")}. If you were away, you keep your ${count}-day streak and your reviews wait for you.`;
  $("absence-no").textContent = kept ? "Use the freezes" : "Start a new streak";
  if (kept && missed === 1) $("absence-no").textContent = "Use the freeze";
  if (!dialog.open) {
    dialog.returnValue = "";
    dialog.showModal();
  }
}

function renderStudy() {
  const kanji = lesson[page];
  $("study-level").textContent = place(kanji);
  $("study-count").textContent = `New kanji ${page + 1} / ${lesson.length}`;
  $("study-kanji").textContent = kanji;
  $("study-meanings").textContent = dict[kanji].meanings.join(", ");
  $("study-kana").replaceChildren(...readingRows(dict[kanji]));
  $("study-words").replaceChildren(...wordRows(kanji));
  $("study-back").hidden = page === 0;
  $("study-next").textContent = page + 1 < lesson.length ? "Next" : "Start questions";
  $("study-next").focus();
  animate($("study-kanji"), "pop");
  autoplay(kanji);
}

function renderQuiz() {
  const { cards, queue } = state[session];
  if (!result) question = { kanji: cards[queue[0].slot].kanji, ask: queue[0].ask };
  if (state.settings.autoplay) wake();
  const { kanji, ask } = question;
  const { meanings } = dict[kanji];
  const done = cards.filter((_, slot) => isDone(state[session], slot)).length;
  const reading = ask === "reading";

  Object.assign($("quiz").dataset, { session, ask, verdict: !result ? "" : result === "wrong" ? "wrong" : "right" });
  $("progress").style.width = `${(100 * done) / cards.length}%`;
  $("level").textContent = place(kanji);
  $("count").textContent = `${done} / ${cards.length}`;
  if ($("kanji").textContent !== kanji) {
    $("kanji").textContent = kanji;
    animate($("kanji"), "pop");
  }

  $("question").textContent = reading ? "Reading" : "Meaning";
  $("input").placeholder = reading ? "romaji or kana" : "";
  $("input").lang = reading ? "ja" : "en";
  $("input").setCustomValidity("");
  $("input").readOnly = Boolean(result);
  $("result").hidden = !result;
  $("submit").textContent = result ? "Next" : "Check";
  $("secondary").hidden = Boolean(result) && result !== "wrong";
  $("secondary").textContent = result ? "Count as correct" : "Don’t know";

  if (!result) {
    $("input").value = "";
    $("input").focus();
    return;
  }
  $("verdict").textContent = { exact: "Correct", close: "Correct, check the spelling", wrong: "Incorrect" }[result];
  renderStageChange(cards.find((c) => c.kanji === kanji));
  // Don't give away the other question about this kanji if it is still to come.
  $("meanings").hidden = reading && isSecret(state[session], kanji, "meaning");
  $("kana").hidden = !reading && isSecret(state[session], kanji, "reading");
  $("words").hidden = $("meanings").hidden || $("kana").hidden;
  $("meanings").textContent = meanings.join(", ");
  $("kana").replaceChildren(...readingRows(dict[kanji]));
  $("words").replaceChildren(...wordRows(kanji));
  $("submit").focus();
}

// Once both questions about a kanji are answered, shows its stage and when it comes back.
function renderStageChange({ kanji, result }) {
  $("stage-change").hidden = $("comes-back").hidden = !result;
  if (!result) return;
  const { from, to } = result;
  const badge = $("stage-change");
  badge.textContent = `${from === null || to > from ? "▲ " : to < from ? "▼ " : ""}${GROUPS[to]}`;
  badge.dataset.group = to;
  animate(badge, "pop");
  $("comes-back").textContent = `back ${fromNow(state.progress[kanji].due)}`;
}

function renderSummary() {
  const { cards } = state[session];
  const finished = cards.filter((_, slot) => isDone(state[session], slot));
  const clean = finished.filter((c) => c.misses === 0).length;
  const other = session === "day" ? "reviews" : "day";
  const left = kanjiLeft(state[other]);
  const next = nextReviews(state);

  $("summary").dataset.session = session;
  $("summary-title").textContent = session === "day" ? "Day complete!" : "Reviews done!";
  $("score").textContent =
    `${clean} of ${finished.length} right the first time.` +
    (session === "day" ? ` Streak: ${plural(state.streak.count, "day")}.` : "");
  const tier = tierAt(tierOf(state.streak.count));
  const reached = state.streak.last === state.day.date && state.streak.count === tier.days;
  $("tier-up").hidden = session !== "day" || !reached;
  $("tier-up").textContent = `Your streak is now ${tier.name}!`;
  $("summary-list").replaceChildren(
    ...finished.map(({ kanji, result }) => {
      const text = dict[kanji].meanings.join(", ");
      return element(
        "li",
        {},
        element("a", { href: jisho(kanji), target: "_blank", rel: "noreferrer", lang: "ja", title: "Open in Jisho", textContent: kanji }),
        element("span", { className: "text", title: text, textContent: text }),
        chip(result.to),
      );
    }),
  );
  $("summary-next").textContent = next ? `Next: ${plural(next.count, "review")} ${dayName(next.date)}.` : "";
  $("continue").textContent = !left ? "Home" : other === "reviews" ? `Do ${plural(left, "review")}` : "Learn today’s kanji";
  $("continue").dataset.next = left ? other : "home";
  $("continue").focus({ preventScroll: true });
}

function confetti() {
  for (let i = 0; i < 60; i++) {
    const piece = element("i", { className: "confetti" });
    const random = (min, max) => min + Math.random() * (max - min);
    piece.style.left = `${random(0, 100)}%`;
    piece.style.background = `var(--${["day", "reviews", "group1", "group3", "flame"][i % 5]})`;
    piece.style.animationDuration = `${random(1.4, 2.8)}s`;
    piece.style.animationDelay = `${random(0, 0.5)}s`;
    piece.style.setProperty("--drift", `${random(-60, 60)}px`);
    piece.style.setProperty("--turn", `${random(-720, 720)}deg`);
    document.body.append(piece);
    setTimeout(() => piece.remove(), 3500);
  }
}

function renderCollection() {
  const all = Object.entries(state.progress).sort(([, a], [, b]) => (a.since < b.since ? 1 : a.since > b.since ? -1 : 0));
  const inGroup = (group) => all.filter(([, p]) => group === null || groupOf(p) === group);
  $("filters").replaceChildren(
    ...[null, ...GROUPS.keys()].map((group) => {
      const button = element("button", {
        type: "button",
        ariaPressed: String(filter === group),
        dataset: group === null ? {} : { group },
        textContent: `${group === null ? "All" : GROUPS[group]} ${inGroup(group).length}`,
      });
      button.addEventListener("click", () => {
        filter = group;
        render();
      });
      return button;
    }),
  );
  const shown = inGroup(filter);
  $("export-row").hidden = !all.length;
  $("export-message").textContent = "";
  $("empty").textContent = shown.length ? "" : all.length ? "No kanji at this stage yet." : "The kanji you finish will appear here.";
  $("grid").replaceChildren(
    ...shown.map(([kanji, entry]) => {
      const title = `${dict[kanji].meanings[0]} · ${GROUPS[groupOf(entry)]}`;
      const tile = element("button", { type: "button", title, dataset: { group: groupOf(entry) }, textContent: kanji });
      tile.addEventListener("click", () => showDetail(kanji));
      return tile;
    }),
  );
}

function showDetail(kanji) {
  wake();
  const entry = state.progress[kanji];
  const { due, since, last, stability, reviews, clean } = entry;
  const chance = retrievability(stability, Math.max(0, daysBetween(last, state.day.date)));
  const facts = [
    ["Stage", GROUPS[groupOf(entry)]],
    ["Memory", `lasts about ${duration(Math.max(1, Math.round(stability)))}`],
    ["Know it now", `${Math.round(100 * chance)}% likely`],
    ["Next review", onVacation(state) ? "after your vacation" : fromNow(due)],
    ["Reviews", reviews ? `${clean} of ${reviews} without a miss` : "none yet"],
    ["Learned", dayName(since)],
    ["Level", `N${dict[kanji].level}, usage ${usageOf(dict[kanji])}`],
  ];
  $("detail").dataset.group = groupOf(entry);
  $("detail-kanji").textContent = kanji;
  $("detail-meanings").textContent = dict[kanji].meanings.join(", ");
  $("detail-kana").replaceChildren(...readingRows(dict[kanji]));
  $("detail-words").replaceChildren(...wordRows(kanji));
  $("detail-facts").replaceChildren(
    ...facts.flatMap(([name, value]) => [element("dt", { textContent: name }), element("dd", { textContent: value })]),
  );
  $("detail-jisho").href = jisho(kanji);
  $("detail").showModal();
}

function levelRow(label, slots, selected) {
  const name = `level-${label}`;
  const legend = label === "All" ? "Level of all kanji" : `Level of kanji ${label}`;
  const row = element("fieldset", { ariaLabel: legend }, element("span", { textContent: label }));
  for (const level of LEVELS) {
    const radio = element("input", { type: "radio", name, value: level, checked: level === selected });
    radio.addEventListener("change", async () => {
      state = await update((s) => setLevels(s, slots, level, dict));
      render();
      document.querySelector(`input[name="${name}"]:checked`)?.focus({ preventScroll: true });
    });
    row.append(element("label", {}, radio, levelName(state.settings.mode, level)));
  }
  return row;
}

function renderSettings() {
  const { vacation } = state;
  $("plan-vacation").textContent = vacation ? "Cancel" : "Plan…";
  $("vacation-dates").textContent = vacation
    ? `from ${dayName(vacation.from)}${vacation.until ? `, back ${dayName(vacation.until)}` : ""}`
    : "";
  const { mode, readings, study, autoplay, reviewLimit, reminder, time, theme, autoUpdate, retention } = state.settings;
  const levels = slotLevels(state.settings);
  $("mode").value = mode;
  $("settings").className = mode;
  $("usage-note").hidden = mode !== "usage";
  const all = levels.map((_, i) => i);
  const common = levels.every((l) => l === levels[0]) ? levels[0] : null;
  $("count-input").value = levels.length;
  $("count-input").max = MAX_KANJI;
  $("all").replaceChildren(levelRow("All", all, common));
  const scroll = $("slots").scrollTop;
  $("slots").replaceChildren(...all.map((slot) => levelRow(String(slot + 1), [slot], levels[slot])));
  $("slots").scrollTop = scroll;
  $("study-first").checked = study;
  $("readings").checked = readings;
  $("autoplay").checked = autoplay;
  $("review-limit").value = reviewLimit;
  $("retention").value = retention;
  $("theme").value = theme;
  $("auto-update").checked = autoUpdate;
  $("reminder").checked = reminder;
  $("time").value = time;
  $("time").disabled = !reminder;
}

// ---------- Navigation ----------

for (const tab of document.querySelectorAll("nav button")) {
  tab.addEventListener("click", () => {
    filter = null;
    go(tab.dataset.view);
  });
}

function open(name) {
  session = name;
  $("kanji").textContent = "";
  if (state[name].queue.length) next();
  else go("summary");
}
$("start-day").addEventListener("click", () => open("day"));
$("start-reviews").addEventListener("click", () => open("reviews"));
$("continue").addEventListener("click", ({ target }) => {
  if (target.dataset.next === "home") go("home");
  else open(target.dataset.next);
});

// ---------- Quiz ----------

// On to the next question, first showing the kanji if it is new and that is wanted, or to
// the summary after the last one.
function next() {
  lesson = session === "day" ? studyBatch(state) : [];
  page = 0;
  if (lesson.length) return go("study");
  if (state[session].queue.length) return go("quiz");
  go("summary");
  if (session === "day") confetti();
}

$("study-back").addEventListener("click", () => {
  page -= 1;
  go("study");
});
$("study-next").addEventListener("click", async () => {
  if (page + 1 < lesson.length) {
    page += 1;
    go("study");
  } else if (accept(await update((s) => markStudied(s, lesson)))) next();
});

// Shows a state just saved. After midnight there is a new set, so back to the start.
function accept(latest) {
  const newDay = latest.day.date !== state.day.date;
  state = latest;
  if (newDay && ["study", "quiz", "summary"].includes(view)) go("home");
  else if (newDay) render();
  return !newDay;
}

async function submit(verdict) {
  if (saving) return;
  saving = true;
  const latest = await update((s) => answer(s, session, question, verdict !== "wrong"));
  saving = false;
  if (!accept(latest)) return;
  result = verdict;
  render();
  const { kanji, ask } = question;
  if (!$("words").hidden) autoplay(kanji, ask === "reading" ? finishKana($("input").value) : null);
}

$("form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (result) return next();
  const typed = $("input").value;
  if (!typed.trim()) return;
  const entry = dict[question.kanji];
  const reading = checkReading(typed, entry);
  if (question.ask === "reading") {
    if (reading === "not kana") hint("Type the reading in romaji or kana.");
    else submit(reading);
    return;
  }
  const verdict = check(typed, entry.meanings, words);
  if (verdict === "wrong" && reading === "exact") hint("That’s a reading. Type the meaning.");
  else submit(verdict);
});

// Points out a slip without counting it as a miss. Typing again clears it.
function hint(message) {
  $("input").setCustomValidity(message);
  $("input").reportValidity();
}

$("input").addEventListener("input", (event) => {
  const input = event.target;
  input.setCustomValidity("");
  if (question.ask !== "reading" || event.isComposing) return; // a Japanese keyboard is at work
  const caret = toKana(input.value.slice(0, input.selectionStart));
  input.value = caret + toKana(input.value.slice(input.selectionStart));
  input.setSelectionRange(caret.length, caret.length);
});

$("secondary").addEventListener("click", async () => {
  if (!result) return submit("wrong");
  if (accept(await update((s) => overrule(s, session, question)))) next();
});

// ---------- Settings ----------

$("count-input").addEventListener("change", async (event) => {
  const count = Math.min(MAX_KANJI, Math.max(1, Math.round(event.target.valueAsNumber)));
  if (count) state = await update((s) => setCount(s, count, dict)); // NaN when left empty
  render();
});

$("mode").addEventListener("change", async ({ target }) => {
  state = await update((s) => setMode(s, target.value, dict));
  render();
});

$("readings").addEventListener("change", async (event) => {
  const on = event.target.checked;
  state = await update((s) => setReadings(s, on));
});

const saveSetting = async (key, value) => {
  state = await update((s) => ({ ...s, settings: { ...s.settings, [key]: value } }));
  render();
};
for (const box of document.querySelectorAll("[data-setting]")) {
  box.addEventListener("change", () => saveSetting(box.dataset.setting, box.checked));
}
$("theme").addEventListener("change", ({ target }) => saveSetting("theme", target.value));
$("retention").addEventListener("change", ({ target }) => saveSetting("retention", Number(target.value)));
$("review-limit").addEventListener("change", async ({ target }) => {
  state = await update((s) => setReviewLimit(s, Number(target.value), dict));
});

const saveReminder = async () => {
  if (!$("time").value) return;
  const change = { reminder: $("reminder").checked, time: $("time").value };
  state = await update((s) => ({ ...s, settings: { ...s.settings, ...change } }));
  $("time").disabled = !change.reminder;
};
$("reminder").addEventListener("change", saveReminder);
$("time").addEventListener("change", saveReminder);

$("autostart-option").hidden = !autostart;
if (autostart) {
  $("autostart").checked = await autostart.get();
  $("autostart").addEventListener("change", (event) => autostart.set(event.target.checked));
}

$("absence").addEventListener("cancel", (event) => event.preventDefault()); // needs an answer
$("absence").addEventListener("close", async () => {
  const change = { away: excuseAbsence, no: acceptAbsence }[$("absence").returnValue];
  if (change) state = await update(change);
  render();
});

const stopVacation = async () => {
  state = await update((s) => (s.vacation ? endVacation(s, s.day.date) : s));
  render();
};
$("end-vacation").addEventListener("click", stopVacation);
$("plan-vacation").addEventListener("click", () => {
  if (state.vacation) return stopVacation();
  const first = firstDayAway(state);
  $("away-from").value = $("away-from").min = first;
  $("away-until").value = "";
  $("away-until").min = addDays(first, 1);
  $("plan").returnValue = "";
  $("plan").showModal();
});
$("away-from").addEventListener("change", ({ target }) => {
  if (target.value) $("away-until").min = addDays(target.value, 1);
});
$("plan").addEventListener("close", async () => {
  if ($("plan").returnValue !== "ok") return;
  state = await update((s) => startVacation(s, $("away-from").value, $("away-until").value || null));
  go(onVacation(state) ? "home" : "settings");
});

// New versions are downloaded by themselves, and installed once the window is closed.
$("update-option").hidden = !updates;
if (updates) {
  const EVERY = 6 * 60 * 60 * 1000;
  const look = async () => {
    if (!state.settings.autoUpdate) return;
    const version = await updates.check().catch(() => null); // offline, most likely
    $("update").hidden = !version;
    $("update-version").textContent = `Version ${version} is ready.`;
  };
  $("version").textContent = `Version ${await updates.version()}`;
  $("update-now").addEventListener("click", async () => {
    try {
      await updates.install(); // closes the app if it works
    } catch (error) {
      $("update").replaceChildren(`The update didn’t work (${error}). Please run the new installer instead.`);
    }
  });
  $("auto-update").addEventListener("change", ({ target }) => target.checked && setTimeout(look, 1000));
  setInterval(look, EVERY);
  look();
}

const summarize = ({ progress, streak }) =>
  `${Object.keys(progress).length} kanji learned, best streak ${plural(streak?.best ?? 0, "day")}`;

// Saves a file and says where it went, or why that didn't work.
async function save(message, name, text) {
  message.textContent = await saveFile(name, text).catch((error) => `That could not be saved: ${error}`);
}
$("save-backup").addEventListener("click", () =>
  save($("backup-message"), `Kotsukotsu backup ${state.day.date}.json`, makeBackup(state)),
);
for (const [button, message] of [["export", "backup-message"], ["export-kanji", "export-message"]]) {
  $(button).addEventListener("click", () =>
    save($(message), `Kotsukotsu kanji ${state.day.date}.csv`, toSpreadsheet(state, dict, wordsFor)),
  );
}
$("open-backup").addEventListener("click", () => {
  if (!openInTab()) $("backup-file").click();
});
$("backup-file").addEventListener("change", async ({ target }) => {
  const [file] = target.files;
  if (!file) return;
  const backup = readBackup(await file.text(), dict);
  target.value = ""; // so the same file can be chosen again
  if (!backup) {
    $("backup-message").textContent = "This file isn’t a Kotsukotsu backup.";
    return;
  }
  $("restore-text").textContent = `Backup: ${summarize(backup)}. Now: ${summarize(state)}.`;
  $("restore").returnValue = "";
  $("restore").showModal();
  $("restore").onclose = async () => {
    if ($("restore").returnValue !== "ok") return;
    state = await update(() => openState(backup, dict));
    render();
    $("backup-message").textContent = "Backup restored.";
  };
});

// Moves on to the new set if this stays open past midnight.
onChange(async () => {
  const latest = await update();
  if (latest.day.date !== state.day.date) accept(latest);
});

render();
