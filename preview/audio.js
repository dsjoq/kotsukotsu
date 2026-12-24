// Version of extension/audio.js for the web preview, which has to work in any browser, not
// just Chrome: MP3 instead of Opus, played by an <audio> element. The recordings are packed
// into a few files, as { name: [pack, start, end] } in audio/index.json.
const load = (path) => fetch(new URL(path, import.meta.url));
const [words, index] = await Promise.all(
  ["words.json", "audio/index.json"].map((path) => load(path).then((r) => r.json())),
);

export const wordsFor = (kanji) => words[kanji];

const speech = globalThis.speechSynthesis;
speech?.getVoices();
const voice = () => speech?.getVoices().find((v) => /^ja\b/.test(v.lang.replace("_", "-")));

const packs = {};
async function recording(name) {
  const [pack, start, end] = index[name];
  packs[pack] ??= load(`audio/pack${pack}.mp3`).then((r) => {
    if (!r.ok) throw new Error(`the recordings didn’t load (${r.status})`);
    return r.arrayBuffer();
  });
  packs[pack].catch(() => delete packs[pack]); // try again next time
  return new Blob([(await packs[pack]).slice(start, end)], { type: "audio/mpeg" });
}

// Asked when a word is shown, so that is also the time to start loading its recording.
export function canPlay(word) {
  if (word.audio) recording(word.audio).catch(() => {});
  return Boolean(word.audio || voice());
}

// Browsers only let a page make sound after a click or key, and Safari only from an
// element that was started by one. So the first of them starts this one, with silence.
// It belongs to the page around the app (`parent`), like that page's sound check.
const player = new parent.Audio();
const SILENCE =
  "data:audio/wav;base64,UklGRsQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YaAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA";
const starters = ["click", "touchend", "keydown"];
function unlock() {
  for (const type of starters) removeEventListener(type, unlock, true);
  if (player.src) return;
  player.src = SILENCE;
  player.play().catch(() => {});
  wake();
}
for (const type of starters) addEventListener(type, unlock, true);

// Some headphones and speakers fall asleep between sounds and miss the start of the next
// one, which can be most of a short word. Noise far too quiet to hear keeps them awake;
// complete silence doesn't. It stops after a minute without use, since a computer doesn't
// go to sleep while something is playing.
const IDLE = 60_000;
const LEAD_IN = 0.4; // seconds for them to wake up, if they weren't kept awake
let context;
let sleep;

// Call this when a word may be played soon. Returns whether the output was asleep.
export function wake() {
  if (!context) {
    context = new parent.AudioContext();
    const noise = context.createBuffer(1, 2 * context.sampleRate, context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() - 0.5) * 0.0004;
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    source.connect(context.destination);
    source.start();
  }
  const asleep = context.state !== "running";
  context.resume().catch(() => {});
  clearTimeout(sleep);
  sleep = setTimeout(rest, IDLE);
  return asleep;
}
const rest = () => context?.suspend();
document.addEventListener("visibilitychange", () => document.hidden && rest());

// The page around the app shows this in the window's title bar.
const report = (text) => parent.showSound?.(text);

let latest; // only the last word asked for is played
export async function play(word) {
  latest = word;
  const asleep = wake();
  player.pause();
  speech?.cancel();
  try {
    if (word.audio) {
      const blob = await recording(word.audio);
      if (asleep) await new Promise((resolve) => setTimeout(resolve, 1000 * LEAD_IN));
      if (latest !== word) return;
      parent.URL.revokeObjectURL(player.src);
      player.src = parent.URL.createObjectURL(blob);
      await player.play();
    } else {
      const utterance = new SpeechSynthesisUtterance(word.reading);
      utterance.voice = voice();
      utterance.lang = "ja-JP";
      speech.speak(utterance);
    }
    report(`♪ ${word.word}`);
  } catch (error) {
    if (latest !== word) return; // interrupted by the next word
    report(error.name === "NotAllowedError" ? "Press a speaker button for sound" : `No sound: ${error.message}`);
  }
}
