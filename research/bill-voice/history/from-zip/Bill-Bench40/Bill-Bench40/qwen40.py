"""Generate one Russian comparison set with a single Qwen base, using the same inputs as experiment 24."""

import hashlib
import json
import os
import random
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from qwen_tts import Qwen3TTSModel

torch.set_num_threads(2)
root = Path(__file__).resolve().parent


@torch.inference_mode()
def run():
    model = Path(sys.argv[1]).resolve()
    tag = sys.argv[2]
    output = Path(sys.argv[3])
    output.mkdir(exist_ok=True, parents=True)
    ref = root / "q/new-E.wav"
    data = json.loads((root / "q/results.json").read_text("utf8"))
    assert hashlib.sha256(ref.read_bytes()).hexdigest() == data["hashes"]["new-E.wav"]
    gpu = (
        torch.cuda.is_available()
        and torch.cuda.is_bf16_supported()
        and os.environ.get("BILL_CPU") != "1"
    )
    device = "cuda:0" if gpu else "cpu"
    print("Load", model, device, flush=True)
    q = Qwen3TTSModel.from_pretrained(
        str(model),
        device_map=device,
        torch_dtype=torch.bfloat16 if gpu else torch.float32,
        attn_implementation="sdpa",
    )
    prompt = q.create_voice_clone_prompt(
        ref_audio=str(ref), ref_text=None, x_vector_only_mode=True
    )
    for index, c in enumerate(data["cases"], 1):
        key = c["id"]
        file = output / f"{key}-{tag}.wav"
        if file.is_file():
            continue
        print(index, "/ 6", key, c["text"], flush=True)
        seed = c["seed"]
        random.seed(seed)
        np.random.seed(seed)
        torch.manual_seed(seed)
        start = time.perf_counter()
        samples, sr = q.generate_voice_clone(
            text=c["text"],
            language="Russian",
            voice_clone_prompt=prompt,
            non_streaming_mode=True,
            max_new_tokens=180,
        )
        elapsed = time.perf_counter() - start
        y = np.asarray(samples[0]).reshape(-1)
        if (
            sr != 24000
            or len(y) < 4800
            or not np.isfinite(y).all()
            or max(abs(y)) < 1e-5
        ):
            raise ValueError("Bad result " + str(key))
        temp = file.with_suffix(".tmp.wav")
        sf.write(temp, y, sr, subtype="FLOAT")
        temp.replace(file)
        row = {
            "id": key,
            "tag": tag,
            "device": device,
            "seconds": len(y) / sr,
            "elapsed": elapsed,
            "peak": float(abs(y).max()),
            "vram_peak_mib": round(torch.cuda.max_memory_allocated() / 2**20, 2)
            if gpu
            else None,
        }
        print("WAV", row, flush=True)
        with (output / f"{tag}-timing.jsonl").open("a", encoding="utf8") as f:
            f.write(json.dumps(row) + "\n")


if __name__ == "__main__":
    run()
