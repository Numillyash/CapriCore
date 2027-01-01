"""One independent recognizer. Transcript is used only after decoding."""

import hashlib
import json
import re
import sys
from pathlib import Path

import soundfile as sf
import torch
from scipy.signal import resample_poly
from transformers import WhisperForConditionalGeneration, WhisperProcessor


def norm(s):
    return re.findall("[а-яa-z0-9]+", s.lower().replace("ё", "е"))


def errors(a, b):
    v = list(range(len(b) + 1))
    for k, i in enumerate(a, 1):
        w = [k]
        for j, r in enumerate(b):
            w.append(min(w[-1] + 1, v[j + 1] + 1, v[j] + int(i != r)))
        v = w
    return v[-1]


@torch.inference_mode()
def run(source, model, out):
    torch.set_num_threads(2)
    processor = WhisperProcessor.from_pretrained(str(model))
    m = WhisperForConditionalGeneration.from_pretrained(str(model)).eval()
    data = json.loads((source / "data.json").read_text("utf8"))
    target = {
        "34": data["items"]["34"]["text"],
        "new": "Сделка закрыта. Где мои ключи?",
    }
    dest = out / "asr.json"
    r = json.loads(dest.read_text("utf8")) if dest.exists() else {}
    for p in [source / "a/34.wav", source / "b/34.wav"] + sorted(
        out.glob("*/samples/*.wav")
    ):
        name = p.relative_to(source if p.name == "34.wav" else out).as_posix()
        digest = hashlib.sha256(p.read_bytes()).hexdigest()
        if r.get(name, {}).get("sha256") == digest:
            continue
        y, sr = sf.read(p, dtype="float32")
        x = processor(
            resample_poly(y, 16000, sr),
            sampling_rate=16000,
            return_tensors="pt",
            return_attention_mask=True,
        )
        o = m.generate(
            **x, language="ru", task="transcribe", max_new_tokens=80, do_sample=False
        )
        text = processor.batch_decode(o, skip_special_tokens=True)[0].strip()
        a, b = norm(target[p.stem.split("-")[-1]]), norm(text)
        wer = errors(a, b) / len(a)
        r[name] = dict(text=text, wer=wer, sha256=digest)
        print("ASR", name, round(wer, 3), text)
        tmp = dest.with_suffix(".tmp")
        tmp.write_text(json.dumps(r, ensure_ascii=False, indent=2), "utf8")
        tmp.replace(dest)


if __name__ == "__main__":
    run(*map(Path, sys.argv[1:]))
