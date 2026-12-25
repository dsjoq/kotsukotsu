// Romaji to hiragana, usable while typing: "tabe" gives たべ, "tab" gives たb.

const VOWELS = "aiueo";
const ROWS = {
  "": "あいうえお", k: "かきくけこ", g: "がぎぐげご", s: "さしすせそ", z: "ざじずぜぞ",
  t: "たちつてと", d: "だぢづでど", n: "なにぬねの", h: "はひふへほ", b: "ばびぶべぼ",
  p: "ぱぴぷぺぽ", m: "まみむめも", r: "らりるれろ",
  l: "ぁぃぅぇぉ", x: "ぁぃぅぇぉ",
};
export const TABLE = {
  shi: "し", chi: "ち", tsu: "つ", fu: "ふ", ji: "じ", dzu: "づ",
  ya: "や", yu: "ゆ", yo: "よ", wa: "わ", wo: "を", vu: "ゔ",
  ltu: "っ", xtu: "っ", ltsu: "っ", xtsu: "っ",
  "n'": "ん", "-": "ー",
};
for (const [c, row] of Object.entries(ROWS)) {
  [...VOWELS].forEach((v, i) => (TABLE[c + v] ??= row[i]));
}
for (const [v, small] of [["a", "ゃ"], ["u", "ゅ"], ["o", "ょ"]]) {
  for (const c of "kgsztdnhbpmr") TABLE[`${c}y${v}`] = ROWS[c][1] + small;
  TABLE[`sh${v}`] = `し${small}`;
  TABLE[`ch${v}`] = `ち${small}`;
  TABLE[`j${v}`] = TABLE[`jy${v}`] = `じ${small}`;
  TABLE[`ly${v}`] = TABLE[`xy${v}`] = small;
}

export const hiragana = (s) =>
  s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

export function toKana(input) {
  const s = hiragana(input.normalize("NFKC").toLowerCase()).replace(/’/g, "'");
  let out = "";
  for (let i = 0; i < s.length; ) {
    const size = [4, 3, 2, 1].find((n) => Object.hasOwn(TABLE, s.slice(i, i + n)));
    if (size) {
      out += TABLE[s.slice(i, i + size)];
      i += size;
    } else {
      const [c, next = ""] = [s[i], s[i + 1]];
      if (c === "n" && /[a-z]/.test(next) && next !== "y") out += "ん";
      else if ((c === next && /[bcdfghjkpqrstvwz]/.test(c)) || /^tch/.test(s.slice(i))) out += "っ";
      else out += c;
      i += 1;
    }
  }
  return out;
}

// For a finished answer: a last "n" is ん, and so is "nn". Returns null if it isn't kana.
export function finishKana(input) {
  const kana = toKana(input).replace(/\s/g, "").replace(/んn$/, "ん").replace(/n$/, "ん");
  return /^[ぁ-ゖー]+$/.test(kana) ? kana : null;
}

// ー is only another way to write a long vowel: ダース is the same as だあす.
const VOWEL_OF = {};
["あかがさざただなはばぱまやらわぁゃ", "いきぎしじちぢにひびぴみりぃ", "うくぐすずつづぬふぶぷむゆるぅゅ",
 "えけげせぜてでねへべぺめれぇ", "おこごそぞとどのほぼぽもよろをぉょ"].forEach((row) => {
  for (const kana of row) VOWEL_OF[kana] = row[0];
});
export const spellOut = (kana) => {
  let out = "";
  for (const c of kana) out += c === "ー" ? (VOWEL_OF[out.at(-1)] ?? c) : c;
  return out;
};

// KANJIDIC writes た.べる (okurigana after the dot) and -び (used as a suffix).
// Both the full word and the part before the dot are accepted.
export const spellings = (reading) => {
  const plain = hiragana(reading).replace(/-/g, "");
  return [plain.replace(".", ""), plain.split(".")[0]];
};
