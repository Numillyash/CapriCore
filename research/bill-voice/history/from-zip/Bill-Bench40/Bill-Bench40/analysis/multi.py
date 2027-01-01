"""Optional control. ResembleAI/chatterbox multilingual T3 v3, no LoRA."""

import json
import os
import random
import time
from pathlib import Path

import numpy as np
import torch
from safetensors.torch import load_file
from scipy.io.wavfile import write

root = Path(__file__).resolve().parent
weights = Path(os.environ.get("BILL_MTL_WEIGHTS", root / "weights"))
torch.set_num_threads(2)
data = json.loads((root / "q/results.json").read_text("utf8"))


@torch.inference_mode()
def run():
    from chatterbox.mtl_tts import (
        T3,
        ChatterboxMultilingualTTS,
        MTLTokenizer,
        S3Gen,
        T3Config,
        VoiceEncoder,
    )

    def init(model, file):
        state = load_file(weights / file)
        if file == "s3gen.safetensors" and "tokenizer.window" not in state:
            # Non-trainable Hann window, regenerated as in S3Tokenizer.__init__.
            state["tokenizer.window"] = torch.hann_window(model.tokenizer.n_fft)
        model.load_state_dict(state, strict=True)
        return model.to("cpu").eval()

    ve = init(VoiceEncoder(), "ve.safetensors")
    t3 = init(T3(T3Config.multilingual()), "t3_mtl23ls_v3.safetensors")
    s3 = init(S3Gen(), "s3gen.safetensors")
    tok = MTLTokenizer(str(weights / "grapheme_mtl_merged_expanded_v1.json"))
    model = ChatterboxMultilingualTTS(t3, s3, ve, tok, "cpu")
    model.prepare_conditionals(str(root / "q/new-E.wav"))
    f = t3.inference

    def bounded(**kw):
        kw["max_new_tokens"] = 220
        v = f(**kw)
        print("TOKENS", v.shape, flush=True)
        return v

    t3.inference = bounded
    for case in data["cases"]:
        i = case["id"]
        out = root / "q" / f"{i}-mtl.wav"
        if out.exists():
            continue
        key = case["seed"]
        print("BEGIN", i, case["text"], flush=True)
        random.seed(key)
        np.random.seed(key)
        torch.manual_seed(key)
        start = time.time()
        y = model.generate(case["text"], language_id="ru")[0].cpu().numpy()
        assert np.isfinite(y).all() and np.max(np.abs(y)) > 1.0e-5
        write(out, model.sr, np.rint(y.clip(-1, 1) * 32767).astype("<i2"))
        print("WAV", i, len(y) / model.sr, time.time() - start, flush=True)


if __name__ == "__main__":
    run()
