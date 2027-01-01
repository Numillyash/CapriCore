"""Use the official Turbo generator. A fresh copy of the base projection is used for each adapter."""

import argparse
import random
import time
from pathlib import Path

import numpy as np
from encode import data, json, load_file, root, torch, weights
from safetensors import safe_open
from scipy.io.wavfile import write
from train import Adapter, alpha, cache, rank


def apply(model, original, group, strength=1.0):
    mlp = model.t3.tfmr.h[23].mlp.c_proj.weight
    head = model.t3.speech_head.weight
    mlp.copy_(original[0])
    head.copy_(original[1])
    if group != "base":
        file = root / "adapters" / f"{group}.safetensors"
        with safe_open(file, framework="pt") as f:
            meta = f.metadata()
        assert int(meta["rank"]) == rank and int(meta["alpha"]) == alpha
        z = load_file(file)
        mlp.add_((z["fc_in"] @ z["fc_out"]).to(mlp), alpha=strength * alpha / rank)
        head.add_(
            (z["head_in"] @ z["head_out"]).T.to(head), alpha=strength * alpha / rank
        )


def parity(model, group, strength=1.0):
    """Compare official merged forward with feature cache on one held-out file."""

    i = "3"
    t = model.t3
    d = json.loads((root / "codes.json").read_text())
    row = load_file(cache / "b3.safetensors")
    z = Adapter().eval()
    if group != "base":
        z.load_state_dict(load_file(root / "adapters" / f"{group}.safetensors"))
    z.fc_out.mul_(strength)
    z.head_out.mul_(strength)
    expected = z(load_file(weights / "t3_turbo_v1.safetensors"), **row)
    args = {
        "t3_cond": model.conds.t3,
        "text_tokens": torch.tensor([d["text"][i]], device=model.device),
        "speech_tokens": torch.tensor(
            [[6561] + d["speech"]["b" + i]], device=model.device
        ),
    }
    emb, _ = t.prepare_input_embeds(**args)
    result = t.speech_head(
        t.tfmr(inputs_embeds=emb, use_cache=False)[0][0, -len(row["y"]) :]
    ).cpu()
    diff = (result - expected).abs()
    print(
        "check", group, "mean", float(diff.mean()), "max", float(diff.max()), flush=True
    )
    assert diff.mean() < 0.005 and diff.max() < 0.1


@torch.inference_mode()
def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--groups",
        nargs="+",
        choices=["base", "A", "B", "C"],
        default=["base", "A", "B", "C"],
    )
    parser.add_argument("--text", default=data["items"]["3"]["text"])
    parser.add_argument("--seed", type=int, default=3903)
    parser.add_argument(
        "--device", default="cuda" if torch.cuda.is_available() else "cpu"
    )
    parser.add_argument("--cap", type=int, default=110)
    parser.add_argument("--strength", type=float, default=1.0)
    parser.add_argument("--sweep", action="store_true")
    parser.add_argument("--verify", action="store_true")
    parser.add_argument("--wait", action="store_true")
    parser.add_argument("--out", type=Path, default=root / "generated")
    a = parser.parse_args()
    from chatterbox.tts_turbo import ChatterboxTurboTTS

    print("loading", weights, a.device, flush=True)
    model = ChatterboxTurboTTS.from_local(weights, a.device)
    model.prepare_conditionals(str(root / "b" / f"{data['ref']}.wav"), exaggeration=0.0)
    original = (
        model.t3.tfmr.h[23].mlp.c_proj.weight.detach().clone(),
        model.t3.speech_head.weight.detach().clone(),
    )
    a.out.mkdir(exist_ok=True, parents=True)
    method = model.t3.inference_turbo

    def bounded(**kw):
        tokens = method(**kw, max_gen_len=a.cap - 1)
        print("tokens", tokens.numel(), "limit", a.cap, flush=True)
        return tokens

    model.t3.inference_turbo = bounded
    for group in a.groups:
        if a.wait and group != "base":
            for j in range(900):
                if (root / "adapters" / f"{group}.safetensors").exists():
                    break
                time.sleep(1)
        strength = (0.1 if group == "C" else 0.25) if a.sweep else a.strength
        suffix = f"_{strength:g}" if strength != 1.0 and group != "base" else ""
        apply(model, original, group, strength)
        if a.verify:
            parity(model, group, strength)
        random.seed(a.seed)
        np.random.seed(a.seed)
        torch.manual_seed(a.seed)
        y = model.generate(a.text)[0].cpu().numpy()
        assert np.isfinite(y).all() and np.max(np.abs(y)) > 1.0e-5
        write(
            a.out / f"{group}{suffix}.wav",
            model.sr,
            np.rint(y.clip(-1, 1) * 32767).astype("<i2"),
        )
        print("WAV", group, len(y) / model.sr, flush=True)


if __name__ == "__main__":
    main()
