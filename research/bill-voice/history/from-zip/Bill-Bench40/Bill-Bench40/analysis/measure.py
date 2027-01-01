"""One fixed ECAPA-TDNN speaker encoder, equal treatment for all engines.
Times in seconds, cosine similarities uncalibrated. Pitch measures dominant periodicity only."""

import hashlib
import itertools
import json
import math
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

root = Path(__file__).resolve().parent
q = root / "q"
cases = json.loads((q / "results.json").read_text("utf8"))
tags = ["target", "clean", "new", "mtl", "06"]
ids = [c["id"] for c in cases["cases"]]


def inputs():
    for k in ["new-E"] + [f"{i}-{tag}" for i in ids for tag in tags]:
        p = q / (k + ".wav")
        if not p.exists():
            continue
        sha = hashlib.sha256(p.read_bytes()).hexdigest()
        expected = cases["hashes"].get(p.name)
        if k.endswith("-new"):
            expected = next(
                c["new"]["sha256"]
                for c in cases["cases"]
                if c["id"] == int(k.split("-")[0])
            )
        if expected:
            assert sha == expected
        x, sr = sf.read(p, dtype="float32")
        assert x.ndim == 1 and sr == 24000 and np.isfinite(x).all()
        yield k, sha, resample_poly(x, 2, 3).astype("float32")


def acoustic(x):
    import parselmouth

    y = x.astype(float)
    frames = np.lib.stride_tricks.sliding_window_view(y, 320)[::80]
    db = 10 * np.log10(1e-12 + np.mean(frames**2, axis=1))
    idx = np.where(db >= np.quantile(db, 0.95) - 30)[0]
    gaps = [
        (round((a + 2) * 0.005, 3), round((b + 2) * 0.005, 3))
        for a, b in itertools.pairwise(idx)
        if (b - a - 1) >= 24
    ]
    t0, t1 = idx[0] * 0.005, idx[-1] * 0.005 + 0.02
    pitch = parselmouth.Sound(y, 16000).to_pitch_ac(
        time_step=0.01, pitch_floor=90, pitch_ceiling=600
    )
    hz = pitch.selected_array["frequency"]
    voiced = hz[hz > 0]
    assert len(voiced)
    lo, mid, hi = np.percentile(voiced, [10, 50, 90])
    return {
        "seconds": len(y) / 16000,
        "start": t0,
        "end": t1,
        "active": t1 - t0,
        "pause": gaps,
        "medianHz": mid,
        "spreadST": 12 * math.log2(hi / lo),
        "voiced": len(voiced) / len(hz),
    }


def save(p, r):
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(r, ensure_ascii=False, indent=2), "utf8")
    tmp.replace(p)


def cache(name):
    p = root / (name + ".json")
    return p, json.loads(p.read_text("utf8")) if p.exists() else {}


def speaker():
    import torch
    import torch.nn.functional as F
    from speechbrain.lobes.features import Fbank
    from speechbrain.lobes.models.ECAPA_TDNN import ECAPA_TDNN
    from speechbrain.processing.features import InputNormalization

    torch.set_num_threads(1)
    assert (
        hashlib.sha256((root / "ec.ckpt").read_bytes()).hexdigest()
        == "0575cb64845e6b9a10db9bcb74d5ac32b326b8dc90352671d345e2ee3d0126a2"
    )
    net = ECAPA_TDNN(
        input_size=80,
        channels=[1024, 1024, 1024, 1024, 3072],
        kernel_sizes=[5, 3, 3, 3, 1],
        dilations=[1, 2, 3, 4, 1],
        attention_channels=128,
        lin_neurons=192,
    ).eval()
    net.load_state_dict(
        torch.load(root / "ec.ckpt", map_location="cpu", weights_only=True)
    )
    fbank = Fbank(n_mels=80)
    norm = InputNormalization(norm_type="sentence", std_norm=False)
    p, d = cache("features")
    with torch.inference_mode():
        for k, sha, x in inputs():
            if d.get(k, {}).get("sha") == sha:
                continue
            y = torch.from_numpy(x)[None]
            em = F.normalize(
                net(norm(fbank(y), torch.ones(1))).flatten(), dim=0
            ).tolist()
            d[k] = dict(sha=sha, emb=em, **acoustic(x))
            save(p, d)
            print(k, round(d[k]["medianHz"]), d[k]["pause"], flush=True)


def asr():
    from faster_whisper import WhisperModel

    assert (
        hashlib.file_digest((root / "sm/model.bin").open("rb"), "sha256").hexdigest()
        == "3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671"
    )
    model = WhisperModel(
        str(root / "sm"),
        device="cpu",
        compute_type="int8",
        cpu_threads=2,
        local_files_only=True,
    )
    p, d = cache("asr")
    for k, sha, x in inputs():
        if d.get(k, {}).get("sha") == sha:
            continue
        segments, _info = model.transcribe(
            x,
            language="ru",
            task="transcribe",
            beam_size=4,
            temperature=0.0,
            vad_filter=False,
            condition_on_previous_text=False,
            max_new_tokens=70,
        )
        text = "".join(v.text for v in segments).strip()
        d[k] = {"sha": sha, "text": text}
        save(p, d)
        print(k, text, flush=True)


if __name__ == "__main__":
    {"speaker": speaker, "asr": asr}[sys.argv[1]]()
