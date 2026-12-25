# Kotsukotsu

*コツコツ: little by little, without giving up.*

Asks you the meaning and reading of random kanji every day. You choose how many, and
the level of each: JLPT N5 to N1, or by how much they are used. Available as a Windows app and a browser extension;
they work the same way but keep separate progress.

## Windows app

**[Download Kotsukotsu-Setup.exe](https://github.com/dsjoq/kotsukotsu/raw/updates/Kotsukotsu-Setup.exe)**
and run it. It isn't signed, so Windows may warn about an unknown
publisher: **More info**, then **Run anyway**. It uses the browser engine built into
Windows 11 and up-to-date Windows 10 (WebView2), and downloads it if it is missing.
Progress is kept in `%APPDATA%\local.kanji-daily\progress.json`.

It looks for a new version when it starts and every 6 hours, downloads it, and installs it
once the window is closed. Only versions signed with the author's key are accepted. This can
be turned off in Settings.

With the daily reminder on, closing the window keeps the app in the tray, next to the
clock; right-click the icon to quit. With the reminder off, closing quits.

## Your data

Settings → Your data exports your kanji as a spreadsheet (CSV, for Excel, Google Sheets or
Anki), with their stage, memory, dates and all answers. A backup holds everything, and can be
restored on another computer, in the app or in the extension.

## Browser extension (Chrome, Edge, Brave)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `extension` folder.
3. Pin Kotsukotsu to the toolbar. The badge shows how many kanji are left today.

## How it works

- A new set of 1 to 50 kanji is drawn each day at midnight, from the ones you haven't
  learned yet, each at the level you choose. Once a level is used up, the next harder one
  is used, and the easier ones after those.
- Progression: by JLPT level (N5 to N1), or most used first. By usage, the levels are the
  200 most used kanji in newspapers, then up to 500, 1000, 1500 and the rest, and each day
  is drawn from the most used ones left.
- The home screen shows how much of each level you have seen and how long the rest takes
  at the current number of kanji a day.
- Streak: goes up by one when you finish the day's kanji, and is lost if you miss a day,
  unless one of these saves it:
  - Freezes: every 7 finished days earn one, up to 3. Each makes up for one missed day.
  - Vacation (Settings): pauses the streak, the reviews and the reminder. Reviews move on
    by as many days as you were away. It ends on the day of return, or when you finish a
    day's kanji.
  - If you forgot to set a vacation, the app asks when you are back.
- Streak levels: Spark (1 day), Ember (7), Flame (21), Blaze (50), Inferno (100),
  Phoenix (200), Sun (365), Nova (500), Galaxy (730) and Eternal (1000). After that, every
  365 days add another: Eternal 2, Eternal 3 and so on.
- Reviews: a finished kanji comes back just before you are likely to forget it, on top of
  the day's new ones. When that is comes from [FSRS-6](https://github.com/open-spaced-repetition),
  the spaced repetition method Anki uses: it estimates from your answers how long you
  remember each kanji and how hard it is for you. With only right answers the breaks are about 2 days, 2 weeks,
  2 months, half a year and so on; a miss brings it back within days. You can aim to
  remember 85, 90 or 95%. Reviews wait until you do them and don't affect the streak.
- Mastery: the stages say how long a kanji is remembered.

  | Stage | Remembered for |
  | --- | --- |
  | Seed | less than a week |
  | Sprout | a week |
  | Bud | a month |
  | Bloom | 3 months |
  | Evergreen | a year or more |

- My kanji: every kanji you have finished, by stage, with its details.
- Meaning: type any one of them. Small typos are accepted.
- Readings are shown in hiragana, or in katakana for words from other languages.
- Reading: type any on or kun reading, in romaji (converted as you type) or kana. For
  食, しょく, たべる and た are all right. Readings can be turned off in Settings.
- A missed question comes back at the end until you get it right. "Count as correct"
  overrules a miss, for synonyms the dictionary does not list.
- Words: every kanji but some rare name kanji comes with one or two everyday words. Most
  have a recording by a native speaker; the others use a Japanese voice of the computer
  or browser, if there is one.
- Settings: new kanji per day and their levels, showing new kanji before asking, readings,
  playing words automatically, how much to remember, a daily limit for reviews, a reminder, light or dark
  colours, and backups. A backup also moves progress between the app and the extension.
- Everything works offline and stays on your computer. Two exceptions: the
  Windows app looks for updates on GitHub, and without a Japanese voice installed, Chrome may use Google's online voice for words that have no
  recording.

## Data

Jisho has no bulk download, so `extension/kanji.json` is built from the source
Jisho itself credits for kanji: meanings and readings from
[KANJIDIC2](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project) (© EDRDG,
[CC BY-SA 4.0](https://www.edrdg.org/edrdg/licence.html)), and N5–N1 levels from
[Jonathan Waller's JLPT lists](http://www.tanos.co.uk/jlpt/), both via
[kanji-data](https://github.com/davidluzgouveia/kanji-data). The JLPT publishes
no official kanji lists, so levels are the usual estimates.

Checked against jisho.org on 2026-12-23: the number of kanji per level is identical,
and in a sample of 200 kanji all levels and 197 sets of meanings matched. The other
three are corrected in the build script.

Example words come from [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project)
(© EDRDG, CC BY-SA 4.0), Jisho's source for words. The recordings are by
[Tofugu](https://www.tofugu.com) and [WaniKani](https://www.wanikani.com), from
[japanese-vocabulary-pronunciation-audio](https://github.com/tofugu/japanese-vocabulary-pronunciation-audio)
([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)); they were trimmed, brought
to the same loudness and converted to Opus, and `extension/audio/` stays under that licence.

The kanji are shown in [BIZ UDPGothic](https://github.com/googlefonts/morisawa-biz-ud-gothic) by
Morisawa, a font made to be easy to read, under the [SIL Open Font License](extension/font-license.txt).

To rebuild: `scripts/build-data.mjs` for the kanji, then `scripts/build-words.py`,
`scripts/build-audio.py` and `scripts/build-font.py`. Each explains its arguments at the top.

## Code

`extension/` holds everything both versions share. Only `platform.js` differs: the app
uses `app/platform.js` instead. `app/src-tauri/` is the window around the
pages, made with [Tauri](https://tauri.app).

    cd app
    npm install
    npm start        # run the app
    npm run dist     # build the Windows installer, on Linux with mingw-w64 and nsis

### Releasing a version

1. Raise the version in `extension/manifest.json`, `app/package.json`, and `Cargo.toml` and
   `tauri.conf.json` in `app/src-tauri/`.
2. Build it with the signing key, which is **not** in this repository. Without that key,
   installed apps refuse the update, and it can't be replaced.

       TAURI_SIGNING_PRIVATE_KEY="$(cat kotsukotsu.key)" TAURI_SIGNING_PRIVATE_KEY_PASSWORD="" npm run dist

3. `node release.mjs <folder> dsjoq/kotsukotsu updates` puts the files for the update
   together. Commit them to the branch `updates`, where installed apps look for them.

The icon is drawn in `app/icon.svg`, with a bolder `app/icon-small.svg` for 32 pixels and less.

## Web preview

`node preview/build.mjs` puts a version for a web page in `preview/dist/`, with sample
progress and buttons to jump ahead by days.

## Tests

`node --test tests/*.test.mjs`
