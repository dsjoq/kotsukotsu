"""Builds extension/font.woff2: BIZ UDPGothic with only the characters the app shows.

    python3 scripts/build-font.py BIZUDPGothic-Regular.ttf

The font is made by Morisawa to be easy to read, and free under the SIL Open Font License:
https://github.com/googlefonts/morisawa-biz-ud-gothic. Needs fonttools and brotli.
"""
import json
import pathlib
import sys

from fontTools import subset

root = pathlib.Path(__file__).parent.parent / "extension"
kanji = json.loads((root / "kanji.json").read_text("utf8"))
words = json.loads((root / "words.json").read_text("utf8"))
text = set("".join(kanji)) | {c for list in words.values() for w in list for c in w["word"] + w["reading"]}
text |= {chr(c) for c in range(0x3041, 0x30FF)} | set("々〇〜～、。・（）() 新復")

options = subset.Options(flavor="woff2", layout_features=["*"], name_IDs=["*"], notdef_outline=True)
font = subset.load_font(sys.argv[1], options)
missing = sorted(c for c in text if ord(c) not in font.getBestCmap() and ord(c) not in (0x3097, 0x3098))
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=map(ord, text))
subsetter.subset(font)
subset.save_font(font, str(root / "font.woff2"), options)
print(f"{len(text)} characters, {(root / 'font.woff2').stat().st_size / 1e6:.2f} MB, missing: {missing}")
