"""One fixed decoder, forced Russian, no supplied transcript."""

import os
import re

from encode import json, root, torch
from scipy.io.wavfile import read
from scipy.signal import resample_poly
from transformers import WhisperForConditionalGeneration, WhisperProcessor


def norm(s):
    return re.findall("[а-яa-z0-9]+", s.lower().replace("ё", "е"))


def error(a, b):
    v = list(range(len(b) + 1))
    for k, i in enumerate(a, 1):
        w = [k]
        for j, r in enumerate(b):
            w.append(min(w[-1] + 1, v[j + 1] + 1, v[j] + int(i != r)))
        v = w
    return v[-1] / len(a)


@torch.inference_mode()
def run():
    path = os.getenv("BILL_ASR", str(root / "asr"))
    p = WhisperProcessor.from_pretrained(path)
    m = WhisperForConditionalGeneration.from_pretrained(path).eval()
    files = [root / "a" / "3.wav", root / "b" / "3.wav"] + sorted(
        (root / "samples").glob("*.wav")
    )
    results = {}
    for file in files:
        sr, y = read(file)
        y = resample_poly(y.astype("float32") / 32768, 16000, sr)
        inputs = p(
            y, sampling_rate=16000, return_tensors="pt", return_attention_mask=True
        )
        o = m.generate(
            **inputs,
            language="ru",
            task="transcribe",
            max_new_tokens=55,
            do_sample=False,
        )
        text = p.batch_decode(o, skip_special_tokens=True)[0].strip()
        target = "О, я знаю много всего!"
        wer = error(norm(target), norm(text))
        results[file.relative_to(root).as_posix()] = {
            "text": text,
            "wer": wer,
            "seconds": len(y) / 16000,
        }
        print(file.name, repr(text), wer, flush=True)
    (root / "asr.json").write_text(
        json.dumps(results, indent=2, ensure_ascii=False), "utf8"
    )


if __name__ == "__main__":
    run()
