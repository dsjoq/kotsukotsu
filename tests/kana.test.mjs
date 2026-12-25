import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TABLE, finishKana, spellings, toKana } from "../extension/kana.js";
import { checkReading } from "../extension/quiz.js";

const dict = JSON.parse(readFileSync(new URL("../extension/kanji.json", import.meta.url)));

// Types one key at a time, converting after each like the input field does.
const type = (keys) => finishKana([...keys].reduce((text, key) => toKana(text + key), ""));

test("romaji", () => {
  const cases = {
    shoku: "しょく", syoku: "しょく", taberu: "たべる", TABERU: "たべる", gakkou: "がっこう",
    matchi: "まっち", macchi: "まっち", hon: "ほん", honn: "ほん", konna: "こんな", kinen: "きねん",
    "kin'en": "きんえん", kanpai: "かんぱい", nyuu: "にゅう", ju: "じゅ", jyu: "じゅ", tsudzuku: "つづく",
    hu: "ふ", fu: "ふ", si: "し", ti: "ち", tu: "つ", "me-toru": "めーとる", ショク: "しょく", しょく: "しょく",
  };
  for (const [keys, kana] of Object.entries(cases)) assert.equal(type(keys), kana, keys);
  for (const keys of ["water", "sh", "水", "?", "123"]) assert.equal(type(keys), null, keys);
});

test("every reading of every kanji can be typed in romaji", () => {
  const keysFor = {};
  for (const [keys, kana] of Object.entries(TABLE)) keysFor[kana] ??= keys;
  const romaji = (kana) => {
    let out = "";
    for (let i = 0; i < kana.length; ) {
      const size = keysFor[kana.slice(i, i + 2)] ? 2 : 1;
      out += keysFor[kana.slice(i, i + size)];
      i += size;
    }
    return out;
  };
  for (const [kanji, entry] of Object.entries(dict)) {
    for (const reading of [...entry.on, ...entry.kun]) {
      for (const kana of spellings(reading)) {
        assert.equal(type(romaji(kana)), kana, `${kanji} ${reading}`);
        assert.equal(checkReading(romaji(kana), entry), "exact", `${kanji} ${reading}`);
      }
    }
  }
});

test("checking readings", () => {
  const is = (kanji, typed) => checkReading(typed, dict[kanji]);
  for (const typed of ["shoku", "ta", "taberu", "ショク"]) assert.equal(is("食", typed), "exact", typed);
  assert.equal(is("食", "shoka"), "wrong");
  assert.equal(is("続", "tsuzuku"), "close"); // つづく
  assert.equal(is("水", "water"), "not kana");
});

test("readings are in hiragana, except words from other languages", () => {
  const katakana = Object.entries(dict).flatMap(([k, e]) => [...e.on, ...e.kun].filter((r) => /[ァ-ヶー]/.test(r)).map((r) => k + r));
  assert.deepEqual(katakana.sort(), [
    "仙セント", "屯トン", "志シリング", "打ダース", "法フラン", "留ルーブル", "立リットル", "節ノット", "米メートル", "粉デシメートル", "荘チャン", "零ゼロ",
  ].sort());
  for (const typed of ["da-su", "daasu", "ダース"]) assert.equal(checkReading(typed, dict["打"]), "exact", typed);
});
