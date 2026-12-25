"""Builds extension/words.json: up to two example words per kanji, with recordings if any.

    python3 scripts/build-words.py jamdict.db recordings.txt audio-list.tsv

jamdict.db      JMdict as SQLite, from the PyPI package jamdict-data
recordings.txt  paths of the files in github.com/tofugu/japanese-vocabulary-pronunciation-audio
                (git -c core.quotepath=off ls-tree -r --name-only HEAD)
audio-list.tsv  written by this script: which recording becomes which file in extension/audio/
"""
import collections
import json
import pathlib
import re
import sqlite3
import sys

root = pathlib.Path(__file__).parent.parent / "extension"
kanji = json.loads((root / "kanji.json").read_text("utf8"))
db = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
is_kanji = re.compile(r"[\u3400-\u9fff々]")
UNFIT = re.compile(r"vulgar|derogatory|archai|obsolete|obscure|rude|X-rated|sensitive", re.I)

# (word, reading) -> path of the recording. 〜 marks counters and suffixes.
recordings = {}
for path in pathlib.Path(sys.argv[2]).read_text("utf8").splitlines():
    if m := re.fullmatch(r"lib/mp3/(.+)【(.+)】\.mp3", path):
        recordings.setdefault((m[1].strip("〜"), m[2].strip("〜")), path)
del recordings["紅", "くれない"]  # too short to be that word


def lookup(table):
    found = collections.defaultdict(list)
    for key, value in db.execute(table):
        found[key].append(value)
    return found


priority = {
    "k": lookup("select kid, text from KJP"),
    "r": lookup("select kid, text from KNP"),
}
only_for = lookup("select kid, text from KNR")
senses = lookup("select idseq, id from Sense order by id")
misc = lookup("select sid, text from misc")
gloss = lookup("select sid, text from SenseGloss where lang is null or lang in ('', 'eng')")
kana = collections.defaultdict(list)
for id, entry, text in db.execute("select id, idseq, text from Kana where not nokanji order by id"):
    kana[entry].append((id, text))


# Words whose reading is usually written in katakana: from other languages, or because the
# kanji are rarely used. Everything else is in hiragana.
KATAKANA = {
    "麒麟", "珊瑚", "椰子", "海亀", "熊之実", "馬鹿", "眼鏡", "漫画", "茄子", "銀杏", "雛", "隼",
    "猪", "白樺", "柊", "蕗", "蚕", "杏", "鯨", "蝶", "鷹", "蘭",
}


def in_katakana(reading):
    return re.sub("[ぁ-ゖ]", lambda c: chr(ord(c[0]) + 0x60), reading)


def short(glosses):
    """At most three glosses, without the notes in brackets."""
    clean = [re.sub(r"\s*\([^)]*\)", "", g).strip() for g in glosses]
    return ", ".join(list(dict.fromkeys(filter(None, clean)))[:3]) or glosses[0]


def rank(tags):
    """Lower is more common. nf01-nf48 are bands of 500 words by newspaper frequency."""
    bands = [int(t[2:]) for t in tags if t.startswith("nf")]
    return min(bands, default=60) - (20 if "ichi1" in tags else 0)


words = {}  # (word, reading) -> (rank, entry, meaning)
for id, entry, text in db.execute("select id, idseq, text from Kanji order by id"):
    for kana_id, reading in kana[entry]:
        if only_for[kana_id] and text not in only_for[kana_id]:
            continue
        tags = set(priority["k"][id]) & set(priority["r"][kana_id])
        if not tags and (text, reading) not in recordings:
            continue
        first = senses[entry][0]
        if any(UNFIT.search(m) for m in misc[first]) or not gloss[first]:
            continue
        found = (rank(tags), entry, short(gloss[first]))
        words[text, reading] = min(found, words.get((text, reading), found))

containing = collections.defaultdict(list)
for word, reading in words:
    for k in set(word) & kanji.keys():
        containing[k].append((word, reading))


def difficulty(k, item):
    """Sorts the words for a kanji: common, short and without harder kanji first."""
    others = [c for c in item[0] if is_kanji.match(c) and c != k]
    harder = sum(c not in kanji or kanji[c]["level"] < kanji[k]["level"] for c in others)
    return words[item][0] + 8 * harder + 6 * max(0, len(item[0]) - 3), item


files = {}
out = {}
for k in kanji:
    options = sorted(containing[k], key=lambda item: difficulty(k, item))
    options = [i for i in options if i in recordings] or options
    alone = [i for i in options if not any(is_kanji.match(c) for c in i[0].replace(k, "", 1))]
    own = {re.sub("[-.]", "", reading) for reading in kanji[k]["kun"]}
    if (alone[:1] or [("", "")])[0][0] == k:  # 人 as ひと rather than the counter にん
        alone.sort(key=lambda item: item[0] != k or item[1] not in own)
    chosen = alone[:1] + [i for i in options if i not in alone][:1]
    out[k] = []
    for word, reading in chosen:
        _, entry, meaning = words[word, reading]
        shown = in_katakana(reading) if word in KATAKANA else reading
        example = {"word": word, "reading": shown, "meaning": meaning}
        if source := recordings.get((word, reading)):
            taken = {name: item for item, (name, _) in files.items()}
            name = next(
                n for n in (str(entry), f"{entry}b", f"{entry}c")
                if taken.get(n, (word, reading)) == (word, reading)
            )
            files[word, reading] = (name, source)
            example["audio"] = name
        out[k].append(example)

lines = (f"{json.dumps(k, ensure_ascii=False)}:{json.dumps(v, ensure_ascii=False)}" for k, v in out.items())
(root / "words.json").write_text("{\n" + ",\n".join(lines) + "\n}\n", "utf8")
pathlib.Path(sys.argv[3]).write_text("".join(f"{n}\t{p}\n" for n, p in files.values()), "utf8")

recorded = sum(any("audio" in w for w in v) for v in out.values())
print(f"{len(out)} kanji: {recorded} with a recording, {sum(not v for v in out.values())} without any word")
print(f"{sum(map(len, out.values()))} words, {len(files)} recordings")
