// Example words and how they sound: a recording by a native speaker if there is one,
// otherwise a Japanese voice of the computer or browser, if it has one.
const words = await fetch(new URL("words.json", import.meta.url)).then((r) => r.json());

export const wordsFor = (kanji) => words[kanji];

const speech = globalThis.speechSynthesis;
speech?.getVoices(); // the list loads in the background after the first call

const voice = () =>
  speech
    ?.getVoices()
    .filter((v) => /^ja\b/.test(v.lang.replace("_", "-")))
    .sort((a, b) => b.localService - a.localService)[0];

export const canPlay = (word) => Boolean(word.audio || voice());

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
    context = new AudioContext();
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

let playing;
let latest; // only the last word asked for is played

export async function play(word) {
  latest = word;
  playing?.stop();
  playing = null;
  speech?.cancel();

  if (!word.audio) {
    const utterance = new SpeechSynthesisUtterance(word.reading);
    utterance.voice = voice();
    utterance.lang = "ja-JP";
    speech.speak(utterance);
    return;
  }
  const asleep = wake();
  const file = await fetch(new URL(`audio/${word.audio}.ogg`, import.meta.url));
  const buffer = await context.decodeAudioData(await file.arrayBuffer());
  if (latest !== word) return;
  playing = new AudioBufferSourceNode(context, { buffer });
  playing.connect(context.destination);
  playing.start(context.currentTime + (asleep ? LEAD_IN : 0));
}
