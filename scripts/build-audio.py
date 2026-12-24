"""Converts the recordings chosen by build-words.py into extension/audio/*.ogg (Opus).

    python3 scripts/build-audio.py audio-list.tsv path/to/japanese-vocabulary-pronunciation-audio

Trims the silence around each word and brings all of them to the same loudness.
Needs ffmpeg with libopus, and numpy.
"""
import multiprocessing
import pathlib
import subprocess
import sys

import numpy as np

RATE = 48000
FFMPEG = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]
target = pathlib.Path(__file__).parent.parent / "extension/audio"


def convert(job):
    name, path = job
    raw = ["-f", "f32le", "-ar", str(RATE), "-ac", "1"]
    pcm = subprocess.run([*FFMPEG, "-i", path, *raw, "-"], stdout=subprocess.PIPE, check=True).stdout
    sound = np.frombuffer(pcm, np.float32)

    # Loudness of each 10 ms; speech is whatever comes within 35 dB of the loudest part.
    step = RATE // 100
    frames = sound[: len(sound) // step * step].reshape(-1, step)
    level = np.sqrt((frames**2).mean(axis=1))
    speech = np.flatnonzero(level > level.max() * 10 ** (-35 / 20))
    start, end = max(0, speech[0] - 5) * step, (speech[-1] + 12) * step
    sound = sound[start:end]
    loud = level[level > level.max() * 0.1]
    gain = min(0.12 / np.sqrt((loud**2).mean()), 0.95 / np.abs(sound).max())

    encode = ["-c:a", "libopus", "-b:a", "24k", "-application", "voip", "-map_metadata", "-1"]
    file = target / f"{name}.ogg"
    subprocess.run([*FFMPEG, *raw, "-i", "-", *encode, str(file)], input=(sound * gain).tobytes(), check=True)
    return len(sound) / RATE, file.stat().st_size


if __name__ == "__main__":
    listing, source = map(pathlib.Path, sys.argv[1:])
    jobs = [line.split("\t") for line in listing.read_text("utf8").splitlines()]
    target.mkdir(exist_ok=True)
    wanted = {f"{name}.ogg" for name, _ in jobs}
    for old in target.iterdir():
        if old.name not in wanted:
            old.unlink()
    with multiprocessing.Pool() as pool:
        done = pool.map(convert, [(name, str(source / path)) for name, path in jobs], chunksize=8)
    seconds, sizes = zip(*done)
    print(f"{len(done)} files, {sum(sizes) / 1e6:.1f} MB, {min(seconds):.1f}-{max(seconds):.1f} s each")
