"""Import one local, isolated line or sound. Never downloads or publishes media."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import wave

ROOT = Path(__file__).resolve().parents[2]
RATE = 24000


def extract(source, start, duration):
    if source.suffix.lower() == '.wav':
        try:
            with wave.open(str(source), 'rb') as wav:
                if wav.getparams()[:3] == (1, 2, RATE):
                    wav.setpos(round(start * RATE))
                    return wav.readframes(round(duration * RATE))
        except wave.Error:
            pass
    ffmpeg = shutil.which('ffmpeg')
    if not ffmpeg:
        raise SystemExit('Install FFmpeg or use mono PCM16 WAV at 24000 Hz.')
    return subprocess.run([ffmpeg, '-nostdin', '-v', 'error', '-protocol_whitelist', 'file',
                           '-ss', str(start), '-i', str(source.resolve()), '-t', str(duration),
                           '-map', '0:a:0', '-ac', '1', '-ar', str(RATE), '-f', 's16le', '-'],
                          stdout=subprocess.PIPE, timeout=90, check=True).stdout


def install(root, key, audio, replace=False):
    speech = key == 'voice'
    directory = root / 'data/voices/bill-cipher' / ('ru' if speech else 'effects')
    target = directory / ('reference.wav' if speech else key + '.wav')
    profile = directory / 'voice-profile.json'
    if not replace and (target.exists() or speech and profile.exists()):
        raise SystemExit('Already imported. Use --replace to replace this clip.')
    count = len(audio) // 2
    if not (RATE * (3 if speech else .04) <= count <= RATE * (30 if speech else 4)):
        raise SystemExit('Use 3–30 seconds of speech or 0.04–4 seconds of effects.')
    samples = [v for v, in struct.iter_unpack('<h', audio)]
    peak = max(map(abs, samples))
    if peak < 160:
        raise SystemExit('The clip is silent or too quiet.')
    scale = min(4, 27500 / peak)
    directory.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=directory) as work:
        temp = Path(work) / target.name
        with wave.open(str(temp), 'wb') as wav:
            wav.setparams((1, 2, RATE, 0, 'NONE', ''))
            wav.writeframes(b''.join(struct.pack('<h', round(v * scale * min(1, i / 120, (count-i-1) / 120)))
                                    for i, v in enumerate(samples)))
        if speech:
            ref = dict(file=target.name, sha256=hashlib.sha256(temp.read_bytes()).hexdigest())
            meta = dict(id='bill-cipher-ru', language='ru', engine='chatterbox-multilingual-v3',
                        references=dict(neutral=ref))
            (Path(work) / profile.name).write_text(json.dumps(meta), encoding='utf-8')
        os.replace(temp, target)
        if speech:
            os.replace(Path(work) / profile.name, profile)
    print(f'PASS {key} {count / RATE:.2f} s -> {target}')


if __name__ == '__main__':
    variants = json.loads((ROOT / 'apps/desktop/bill-cipher.visuals.json').read_text(encoding='utf-8'))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('key', choices=['voice', 'rift', 'wake', *variants['glitch']['variants']])
    parser.add_argument('file', type=Path)
    parser.add_argument('--start', type=float, default=0, help='Start in seconds')
    parser.add_argument('--duration', type=float, help='Length in seconds')
    parser.add_argument('--replace', action='store_true')
    args = parser.parse_args()
    limit = 30 if args.key == 'voice' else 4
    if not args.file.is_file() or not math.isfinite(args.start) or args.start < 0:
        parser.error('Expected an existing local file and nonnegative start time.')
    if args.duration is not None and not 0 < args.duration <= limit:
        parser.error(f'Maximum duration is {limit} seconds.')
    install(ROOT, args.key, extract(args.file, args.start, args.duration or limit + .1), args.replace)
