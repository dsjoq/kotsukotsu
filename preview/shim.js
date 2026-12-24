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
    const stages = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7];
    const progress = {};
    const at = (level) => Object.keys(dict).filter((k) => dict[k].level === level);
    [...at(5).slice(0, 61), ...at(4).slice(0, 37)].forEach((kanji, i) => {
      const stage = i < 5 ? 8 : i < 7 ? 9 : stages[i % stages.length];
      const due = stage === 9 ? null : day(i % 8 === 0 ? 0 : 1 + (i % 6));
      progress[kanji] = { stage, due, since: day(-1 - (i % 20)), reviews: stage - 1, clean: stage - 1 };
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
