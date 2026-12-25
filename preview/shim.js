// Loaded before the app's own scripts: what the preview needs to stand in for an app.
{
  const KEY = "kanji-daily-preview:";
  const memory = (parent.previewMemory ??= {}); // if the browser allows no storage

  const read = (name) => {
    try {
      return localStorage.getItem(KEY + name) ?? memory[name] ?? null;
    } catch {
      return memory[name] ?? null;
    }
  };
  const write = (name, value) => {
    memory[name] = value;
    try {
      localStorage.setItem(KEY + name, value);
    } catch {}
  };

  // Time travel: "now" is as many days ahead as the buttons beside the app say.
  const RealDate = Date;
  const now = () => {
    const date = new RealDate();
    date.setDate(date.getDate() + Number(read("days") ?? 0));
    return date.getTime();
  };
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      if (args.length) super(...args);
      else super(now());
    }
    static now = now;
  };

  // Someone a day short of the next streak level, with reviews waiting.
  const sample = (dict) => {
    const day = (n) => {
      const d = new Date();
      d.setDate(d.getDate() + n);
      return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, "0")).join("-");
    };
    const strengths = [1, 2.3, 2.3, 4, 5, 6, 9, 13.8, 14, 22, 35, 57]; // days remembered
    const progress = {};
    const at = (level) => Object.keys(dict).filter((k) => dict[k].level === level);
    [...at(5).slice(0, 61), ...at(4).slice(0, 37)].forEach((kanji, i) => {
      const stability = i < 5 ? 196 : i < 7 ? 586 : strengths[i % strengths.length];
      const due = i % 8 === 0 ? 0 : 1 + (i % 6);
      const reviews = i < 7 ? 4 : i % 4;
      progress[kanji] = {
        since: day(-20 - (i % 20)), last: day(Math.min(-1, due - Math.round(stability))), due: day(due),
        stability, difficulty: 2.1 + (i % 5), reviews, clean: Math.max(0, reviews - (i % 3 ? 0 : 1)), log: [],
      };
    });
    const count = Number(read("streak") || 20);
    return {
      settings: { levels: [5, 5, 5, 4, 4] },
      progress,
      streak: { count, best: Math.max(count, 26), last: day(-1), excused: 0, finished: count + 26, freezes: 2 },
    };
  };

  // Only one page uses the state here, so waiting in line is enough.
  let line = Promise.resolve();
  Object.defineProperty(navigator, "locks", {
    value: {
      request: (_, job) => {
        const result = line.then(job);
        line = result.catch(() => {});
        return result;
      },
    },
  });

  globalThis.preview = { read, write, sample };
}
