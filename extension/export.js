// The learned kanji as a spreadsheet (CSV), for Excel, Google Sheets, Anki and the like.
import { retrievability } from "./fsrs.js";
import { GROUPS, groupOf } from "./mastery.js";
import { daysBetween } from "./quiz.js";

// た（べる） for た.べる, and ～び for -び, which a spreadsheet would take for a formula.
const readings = (list) =>
  list.map((r) => r.replaceAll("-", "～").replace(/\.(.+)/, "（$1）")).join("、");
const quote = (value) => `"${String(value).replaceAll('"', '""').replace(/^(?=[=+\-@])/, "'")}"`;

export function toSpreadsheet({ progress, day }, dict, wordsFor) {
  const columns = [
    ["Kanji", (k) => k],
    ["Meanings", (k) => dict[k].meanings.join(", ")],
    ["On readings", (k) => readings(dict[k].on)],
    ["Kun readings", (k) => readings(dict[k].kun)],
    ["Example words", (k) => wordsFor(k).map((w) => `${w.word}（${w.reading}）${w.meaning}`).join("; ")],
    ["JLPT", (k) => `N${dict[k].level}`],
    ["Usage rank", (k) => dict[k].rank ?? ""],
    ["Stage", (k, p) => GROUPS[groupOf(p)]],
    ["Remembered for (days)", (k, p) => p.stability.toFixed(1)],
    ["Chance to know it today", (k, p) => `${Math.round(100 * retrievability(p.stability, daysBetween(p.last, day.date)))}%`],
    ["Difficulty (1-10)", (k, p) => p.difficulty.toFixed(1)],
    ["Learned", (k, p) => p.since],
    ["Last answered", (k, p) => p.last],
    ["Next review", (k, p) => p.due],
    ["Reviews", (k, p) => p.reviews],
    ["Reviews without a miss", (k, p) => p.clean],
    ["Answers", (k, p) => p.log.map((x) => `${x.slice(0, -1)} ${x.endsWith("+") ? "right" : "missed"}`).join("; ")],
  ];
  const learned = Object.entries(progress).sort(([, a], [, b]) => (a.since < b.since ? -1 : a.since > b.since ? 1 : 0));
  const rows = [columns.map(([name]) => name), ...learned.map(([k, p]) => columns.map(([, value]) => value(k, p)))];
  // The mark at the start tells Excel that this isn't Western text.
  return "\ufeff" + rows.map((row) => row.map(quote).join(",")).join("\r\n") + "\r\n";
}
