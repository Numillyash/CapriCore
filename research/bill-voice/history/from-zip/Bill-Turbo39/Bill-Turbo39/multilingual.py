"""Optional control. ResembleAI/chatterbox multilingual T3 v3, no LoRA."""

import argparse
import random

import numpy as np
from encode import data, load_file, root, torch, weights
from scipy.io.wavfile import write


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

    parser = argparse.ArgumentParser()
    parser.add_argument("--text", default=data["items"]["3"]["text"])
    parser.add_argument("--seed", type=int, default=3903)
    parser.add_argument("--cap", type=int, default=110)
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--out", default="generated")
    a = parser.parse_args()

    def init(model, file):
        state = load_file(weights / file)
        if file == "s3gen.safetensors" and "tokenizer.window" not in state:
            # Non-trainable Hann window, regenerated as in S3Tokenizer.__init__.
            state["tokenizer.window"] = torch.hann_window(model.tokenizer.n_fft)
        model.load_state_dict(state, strict=True)
        return model.to(a.device).eval()

    ve = init(VoiceEncoder(), "ve.safetensors")
    t3 = init(T3(T3Config.multilingual()), "t3_mtl23ls_v3.safetensors")
    s3 = init(S3Gen(), "s3gen.safetensors")
    tok = MTLTokenizer(str(weights / "grapheme_mtl_merged_expanded_v1.json"))
    model = ChatterboxMultilingualTTS(t3, s3, ve, tok, a.device)
    model.prepare_conditionals(str(root / "b" / f"{data['ref']}.wav"))
    f = t3.inference

    def bounded(**kw):
        kw["max_new_tokens"] = a.cap
        return f(**kw)

    t3.inference = bounded
    np.random.seed(a.seed)
    random.seed(a.seed)
    torch.manual_seed(a.seed)
    y = model.generate(a.text, language_id="ru")[0].cpu().numpy()
    assert np.isfinite(y).all() and np.max(np.abs(y)) > 1.0e-5
    folder = root / a.out
    folder.mkdir(exist_ok=True, parents=True)
    write(
        folder / "Multilingual.wav",
        model.sr,
        np.rint(y.clip(-1, 1) * 32767).astype("<i2"),
    )
    print("WAV Multilingual", len(y) / model.sr)


if __name__ == "__main__":
    run()
