"""Bill 41. Two frozen Russian speech models, local low rank residuals only."""

import argparse
import gc
import hashlib
import json
import math
import random
import time
import traceback
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from safetensors.torch import load_file, save_file
from torch import nn
from torch.nn import functional as F


def seed(n):
    random.seed(n)
    np.random.seed(n)
    torch.manual_seed(n)


class Residual(nn.Module):
    def __init__(self, base):
        super().__init__()
        self.base = base
        self.a = nn.Parameter(
            torch.empty(8, base.in_features, device=base.weight.device)
        )
        self.b = nn.Parameter(
            torch.zeros(base.out_features, 8, device=base.weight.device)
        )
        self.reset()

    @property
    def weight(self):
        return self.base.weight

    @torch.no_grad()
    def reset(self):
        nn.init.kaiming_uniform_(self.a, a=math.sqrt(5))
        self.b.zero_()

    def forward(self, x):
        return self.base(x) + (2 * F.linear(F.linear(x.float(), self.a), self.b)).to(
            x.dtype
        )


class Voice:
    def patch(self):
        self.core.requires_grad_(False).eval()
        self.blocks = {}
        for i, layer in list(enumerate(self.net.layers))[-6:]:
            att = layer.self_attn
            for name in ("q_proj", "v_proj", "o_proj"):
                b = Residual(getattr(att, name))
                setattr(att, name, b)
                self.blocks[f"layers.{i}.self_attn.{name}"] = b
        self.weights = {
            k + "." + p: getattr(b, p)
            for k, b in self.blocks.items()
            for p in ("a", "b")
        }
        print(
            "LoRA",
            len(self.blocks),
            "projections, trainable",
            sum(v.numel() for v in self.weights.values()),
        )

    def reset(self):
        seed(41001)
        for b in self.blocks.values():
            b.reset()

    @torch.no_grad()
    def restore(self, d):
        assert self.weights.keys() == d.keys()
        for k, w in self.weights.items():
            w.copy_(d[k])

    def loss(self, txt, ids):
        x, y = self.inputs(txt, torch.tensor(ids, dtype=torch.long, device=self.dev))
        hidden = self.net(
            inputs_embeds=x, use_cache=False, return_dict=True, output_attentions=False
        )[0]
        logits = self.head(hidden[0, -len(y) :]).float()
        return F.cross_entropy(logits, y)


class MTL(Voice):
    def __init__(self, d, ref, dev):
        from chatterbox.mtl_tts import (
            T3,
            ChatterboxMultilingualTTS,
            MTLTokenizer,
            S3Gen,
            T3Config,
            VoiceEncoder,
            punc_norm,
        )

        self.dev = dev
        self.norm = punc_norm
        ve = VoiceEncoder()
        ve.load_state_dict(
            torch.load(d / "ve.pt", map_location="cpu", weights_only=True)
        )
        ve.eval().to(dev)
        t = T3(T3Config.multilingual())
        t.load_state_dict(load_file(d / "t3_mtl23ls_v3.safetensors"))
        t.eval().to(dev)
        s = S3Gen()
        sd = torch.load(d / "s3gen.pt", map_location="cpu", weights_only=True)
        for k in ("tokenizer.window", "tokenizer._mel_filters"):
            if k not in sd and k in s.state_dict():
                sd[k] = s.state_dict()[k]
        s.load_state_dict(sd)
        del sd
        s.eval().to(dev)
        tok = MTLTokenizer(str(d / "grapheme_mtl_merged_expanded_v1.json"))
        self.obj = ChatterboxMultilingualTTS(t, s, ve, tok, dev)
        self.obj.prepare_conditionals(str(ref), exaggeration=0.5)
        self.core, self.net, self.head = t, t.tfmr, t.speech_head
        self.patch()

    @torch.no_grad()
    def encode(self, w):
        import librosa

        y, _ = librosa.load(str(w), sr=16000)
        z, n = self.obj.s3gen.tokenizer.forward([y])
        return z.reshape(-1)[: int(n.item())].long().tolist()

    @torch.no_grad()
    def inputs(self, txt, z):
        t = self.core
        u = self.obj.tokenizer.text_to_tokens(self.norm(txt), language_id="ru").to(
            self.dev
        )
        u = F.pad(
            F.pad(u, (1, 0), value=t.hp.start_text_token),
            (0, 1),
            value=t.hp.stop_text_token,
        )
        speech = F.pad(z, (1, 0), value=t.hp.start_speech_token)[None, :]
        pre, _ = t.prepare_input_embeds(
            t3_cond=self.obj.conds.t3, text_tokens=u, speech_tokens=speech[:, :1]
        )
        # Multilingual inference appends a second speech BOS at position 0.
        x = torch.cat([pre, t.speech_emb(speech) + t.speech_pos_emb(speech)], 1)
        return x, F.pad(z, (0, 1), value=t.hp.stop_speech_token)

    @torch.inference_mode()
    def synth(self, txt):
        t = self.core
        before = {l.self_attn: set(l.self_attn._forward_hooks) for l in self.net.layers}
        cfg = self.net.config
        impl, att = cfg._attn_implementation, cfg.output_attentions
        orig = t.inference

        def bounded(*args, **kw):
            kw["max_new_tokens"] = 300
            return orig(*args, **kw)

        t.inference = bounded
        try:
            return self.obj.generate(
                txt, language_id="ru", exaggeration=0.5
            ).cpu().numpy(), self.obj.sr
        finally:
            del t.inference
            if hasattr(t, "patched_model"):
                del t.patched_model
            t.compiled = False
            for m, old in before.items():
                for h in set(m._forward_hooks) - old:
                    del m._forward_hooks[h]
            cfg.output_attentions = att
            cfg._attn_implementation = impl


class Captured(Exception):
    pass


class Qwen(Voice):
    def __init__(self, d, ref, dev):
        from qwen_tts import Qwen3TTSModel

        self.dev = dev
        dtype = (
            torch.bfloat16
            if dev != "cpu" and torch.cuda.is_bf16_supported()
            else (torch.float16 if dev != "cpu" else torch.bfloat16)
        )
        q = Qwen3TTSModel.from_pretrained(
            str(d), device_map=dev, torch_dtype=dtype, attn_implementation="sdpa"
        )
        self.obj = q
        self.prompt = q.create_voice_clone_prompt(
            ref_audio=str(ref), ref_text=None, x_vector_only_mode=True
        )
        t = q.model.talker
        self.core, self.net, self.head = t, t.model, t.codec_head
        self.patch()

    @torch.no_grad()
    def encode(self, w):
        z = self.obj.model.speech_tokenizer.encode(str(w)).audio_codes[0]
        assert z.ndim == 2 and z.shape[1] == self.core.config.num_code_groups, z.shape
        return z.long().tolist()

    def synth(self, txt):
        y, sr = self.obj.generate_voice_clone(
            text=txt,
            language="Russian",
            voice_clone_prompt=self.prompt,
            non_streaming_mode=True,
            max_new_tokens=150,
        )
        return y[0], sr

    @torch.no_grad()
    def inputs(self, txt, z):
        # Obtain the actual non-streaming RU prefix from the pinned frontend.
        t = self.core
        got = {}

        def capture(**kw):
            got.update(kw)
            raise Captured

        t.generate = capture
        try:
            self.synth(txt)
        except Captured:
            pass
        finally:
            del t.generate
        pre = got["inputs_embeds"]
        assert got["attention_mask"].all() and got["trailing_text_hidden"].size(1) == 1
        e = t.code_predictor.get_input_embeddings()
        c = torch.stack(
            [t.get_input_embeddings()(z[:, 0])]
            + [m(z[:, i + 1]) for i, m in enumerate(e)],
            1,
        )
        emb = c.sum(1)[None] + got["tts_pad_embed"]
        return torch.cat([pre, emb], 1).clone(), F.pad(
            z[:, 0], (0, 1), value=t.config.codec_eos_token_id
        )


def atomic(p, fn):
    tmp = p.with_name(p.name + ".tmp")
    fn(tmp)
    tmp.replace(p)


def write(p, v):
    atomic(
        p,
        lambda f: f.write_text(
            json.dumps(v, ensure_ascii=False, indent=2, allow_nan=False),
            encoding="utf8",
        ),
    )


def read(p):
    return json.loads(p.read_text(encoding="utf8"))


def measure(y, sr):
    import librosa

    y = np.asarray(y, dtype=np.float32).reshape(-1)
    if (
        sr != 24000
        or len(y) < 0.2 * sr
        or not np.isfinite(y).all()
        or abs(y).max() < 1e-5
    ):
        raise ValueError("Empty or invalid waveform")
    rms = librosa.feature.rms(y=y, frame_length=480, hop_length=120, center=False)[0]
    idx = np.flatnonzero(rms > max(1e-7, np.percentile(rms, 95) * 0.03162))
    if not len(idx):
        raise ValueError("No active speech")
    gaps = [
        [round((a + 2) * 0.005, 3), round((b + 2) * 0.005, 3)]
        for a, b in zip(idx, idx[1:])
        if b - a > 24
    ]
    f = librosa.yin(
        y, fmin=90, fmax=600, sr=sr, frame_length=1200, hop_length=120, center=False
    )
    keep = idx[idx < len(f)]
    return dict(
        seconds=round(len(y) / sr, 3),
        active_span=round(float(idx[-1] - idx[0]) * 0.005 + 0.02, 3),
        gaps=gaps,
        yin_p50=round(float(np.median(f[keep])), 1) if len(keep) else None,
        peak=round(float(abs(y).max()), 5),
        sha256=hashlib.sha256(y.tobytes()).hexdigest(),
    )


def render(v, p, txt, n):
    print("SYNTH", p.name, txt)
    if p.exists():
        y, sr = sf.read(p, dtype="float32")
    else:
        seed(n)
        y, sr = v.synth(txt)
        y = np.asarray(y, dtype="float32").reshape(-1)
        measure(y, sr)
        atomic(p, lambda f: sf.write(f, y, sr, format="WAV", subtype="FLOAT"))
    if p.parent.name == "samples":
        preview = p.parent.parent / "listen" / p.name
        preview.parent.mkdir(exist_ok=True)
        gain = min(
            0.08 / (1e-8 + np.sqrt(np.mean(y * y))), 0.96 / (1e-8 + np.max(np.abs(y)))
        )
        atomic(
            preview, lambda f: sf.write(f, y * gain, sr, format="WAV", subtype="PCM_16")
        )
    return measure(y, sr)


def train(v, key, g, od, ids, score, base, steps):
    d = od / g
    d.mkdir(exist_ok=True)
    state = d / "resume.pt"
    best = d / "best.safetensors"
    info = d / "metrics.json"
    if info.exists() and best.exists() and (d / "last.safetensors").exists():
        v.restore(load_file(best))
        print("Already trained", key, g)
        return
    v.reset()
    lr = 1e-4 if key == "mtl" else 1.5e-4
    opt = torch.optim.AdamW(
        list(v.weights.values()), lr=lr, weight_decay=0.01, foreach=False
    )
    rng = random.Random(419)
    order = []
    while len(order) < steps:
        a = list(ids)
        rng.shuffle(a)
        order.extend(a)
    order = order[:steps]
    history = []
    losses = []
    seen = 0
    if state.exists():
        ck = torch.load(state, map_location="cpu", weights_only=True)
        assert ck["order"] == order and ck["key"] == key and ck["group"] == g
        v.restore(ck["weights"])
        opt.load_state_dict(ck["optim"])
        losses, history = ck["losses"], ck["history"]
        seen = len(losses)
        if history and not best.exists():
            raise RuntimeError("Missing best adapter")
        del ck
        print("Resuming", key, g, seen)

    def export(name, step):
        meta = dict(
            model=key,
            group=g,
            step=str(step),
            rank="8",
            alpha="16",
            version="Bill41",
            base_revision=spec[key]["revision"],
        )
        atomic(name, lambda f: save_file(v.weights, str(f), metadata=meta))

    def save():
        ck = dict(
            order=order,
            key=key,
            group=g,
            weights=v.weights,
            optim=opt.state_dict(),
            losses=losses,
            history=history,
        )
        atomic(state, lambda f: torch.save(ck, f))

    for j in range(seen, steps):
        seed(42000 + j)
        opt.zero_grad(set_to_none=True)
        l = score("a" if g == "A" else "b", order[j])
        if not torch.isfinite(l):
            raise ValueError("Loss is not finite")
        l.backward()
        grad = float(
            nn.utils.clip_grad_norm_(
                list(v.weights.values()), 1.0, error_if_nonfinite=True
            )
        )
        if grad <= 0:
            raise ValueError("No gradient")
        opt.step()
        losses.append(float(l.detach()))
        n = j + 1
        check = n % 29 == 0 or n == steps
        if n == 1 or check or n % 5 == 0:
            print(
                key,
                g,
                n,
                "/",
                steps,
                "id",
                order[j],
                "CE %.4f grad %.4f" % (losses[-1], grad),
            )
        if check:
            with torch.no_grad():
                val = validation(score)
            entry = dict(step=n, val=val, mean=float(np.mean(list(val.values()))))
            print("VALID", key, g, entry, "base", base)
            if not history or entry["mean"] < min(r["mean"] for r in history):
                export(best, n)
            history.append(entry)
        if n % 5 == 0 or check:
            save()
    export(d / "last.safetensors", steps)
    chosen = min(history, key=lambda r: r["mean"])
    v.restore(load_file(best))
    assert any(torch.count_nonzero(m.b).item() for m in v.blocks.values())
    write(
        info,
        dict(
            model=key,
            group=g,
            steps=steps,
            order=order,
            lr=lr,
            train=losses,
            history=history,
            best=chosen,
            base=base,
            delta=chosen["mean"] - base,
        ),
    )
    state.unlink(missing_ok=True)


@torch.no_grad()
def validation(score):
    r = {folder + str(i): float(score(folder, i)) for folder in "ab" for i in [3, 108]}
    if not all(map(math.isfinite, r.values())):
        raise ValueError("Bad validation loss")
    return r


def run(a):
    global spec
    START = time.perf_counter()
    key = a.key
    d = a.source
    spec = read(d / "models.json")
    data = read(d / "data.json")
    splits = data["splits"]
    ref = data["ref"]
    assert splits["A"] == splits["B"] and set(splits["C"]) <= set(splits["B"])
    assert not (set(splits["B"]) & {ref, 3, 34, 108}) and ref == 8
    od = a.out / key
    od.mkdir(parents=True, exist_ok=True)
    wav = od / "samples"
    wav.mkdir(exist_ok=True)
    torch.set_num_threads(2)
    if not a.cpu:
        if not torch.cuda.is_available():
            raise RuntimeError("CUDA unavailable")
        gpu = torch.cuda.get_device_properties(0)
        free, total = torch.cuda.mem_get_info()
        print(
            "GPU",
            gpu.name,
            round(free / 2**30, 2),
            "GiB free of",
            round(total / 2**30, 2),
            torch.__version__,
        )
        if free < ((4.3 if key == "mtl" else 5.2) * 2**30):
            print("Low free VRAM. Waiting up to 60 seconds.")
            for _ in range(12):
                time.sleep(5)
                if torch.cuda.mem_get_info()[0] >= (
                    (4.3 if key == "mtl" else 5.2) * 2**30
                ):
                    break
    print("LOAD", key, a.model)
    seed(41001)
    v = (MTL if key == "mtl" else Qwen)(
        a.model, d / "b" / f"{ref}.wav", "cpu" if a.cpu else "cuda:0"
    )
    v.reset()
    if a.say:
        if a.group != "base":
            v.restore(load_file(od / a.group / "best.safetensors"))
        out = od / ("speech-" + a.group + "-" + str(time.time_ns()) + ".wav")
        render(v, out, a.say, 41034)
        print("WAV", out)
        return
    tok = od / "tokens"
    tok.mkdir(exist_ok=True)

    def text(i):
        return data["items"][str(i)]["text"]

    def codes(folder, i):
        p = tok / f"{folder}{i}.json"
        if not p.exists():
            z = v.encode(d / folder / f"{i}.wav")
            if not z:
                raise ValueError("Empty tokens " + str(i))
            write(p, z)
        return read(p)

    def score(folder, i):
        return v.loss(text(i), codes(folder, i))

    if a.tiny:
        for g in "ABC":
            splits[g] = [10]
    for folder in "ab":
        for j, i in enumerate(splits["A" if folder == "a" else "B"]):
            codes(folder, i)
            if j % 5 == 0:
                print("CACHE", folder, j + 1)
    baseval = validation(score)
    base = float(np.mean(list(baseval.values())))
    write(od / "base.json", baseval)
    print("BASE CE", baseval)
    errors = []
    for g in "ABC":
        try:
            train(v, key, g, od, splits[g], score, base, 1 if a.tiny else 87)
        except Exception as e:
            traceback.print_exc()
            errors.append(g + ": " + str(e))
        gc.collect()
        torch.cuda.empty_cache()
    metrics = {}
    for g in ["base", "A", "B", "C"]:
        if g == "base":
            v.reset()
        elif (od / g / "metrics.json").exists():
            v.restore(load_file(od / g / "best.safetensors"))
        else:
            continue
        metrics[g] = {}
        try:
            with torch.no_grad():
                metrics[g]["test_ce"] = {
                    folder: float(score(folder, 34)) for folder in "ab"
                }
        except Exception as e:
            traceback.print_exc()
            errors.append("test " + g + " " + str(e))
    for label, txt, n in [
        ("34", text(34), 41034),
        ("new", "Сделка закрыта. Где мои ключи?", 41035),
    ]:
        for g in metrics:
            if g == "base":
                v.reset()
            else:
                v.restore(load_file(od / g / "best.safetensors"))
            try:
                metrics[g][label] = render(v, wav / f"{g}-{label}.wav", txt, n)
            except Exception as e:
                traceback.print_exc()
                errors.append("synth " + g + " " + label + " " + str(e))
            write(od / "tests.json", metrics)
    for folder in "ab":
        y, sr = sf.read(d / folder / "34.wav", dtype="float32")
        write(od / ("ref-" + folder + ".json"), measure(y, sr))
    if errors:
        raise RuntimeError(str(errors))
    write(
        od / "complete.json",
        dict(
            steps=1 if a.tiny else 87,
            seconds=time.perf_counter() - START,
            peak_mib=round(torch.cuda.max_memory_allocated() / 2**20),
        ),
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("key", choices=["mtl", "qwen"])
    for k in ("source", "model", "out"):
        p.add_argument(k, type=Path)
    p.add_argument("--cpu", action="store_true")
    p.add_argument("--tiny", action="store_true")
    p.add_argument("--say")
    p.add_argument("--group", default="B")
    run(p.parse_args())
