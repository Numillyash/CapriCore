"""Optional offline GPU repeat. Python 3.11+ launcher, stdlib only. Run after extracting the archive."""

import argparse
import base64
import hashlib
import html
import json
import os
import statistics
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path

here = Path(__file__).resolve().parent
models = json.loads((here / "models.json").read_text("utf8"))
cases = json.loads((here / "q/results.json").read_text("utf8"))


def log(*args):
    print(*args, flush=True)


def digest(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def find_model(repo, ds, k):
    spec = models[k]
    rev = spec["revision"]
    locations = [
        repo / spec["directory"],
        ds / "Qwen15" / rev,
        Path.home()
        / ".cache/huggingface/hub"
        / ("models--" + spec["model"].replace("/", "--"))
        / "snapshots"
        / rev,
    ]
    if k == "06":
        for parent in (ds, repo / ".runtime", repo / "models"):
            if parent.is_dir():
                locations.extend(
                    p.parent
                    for p in parent.rglob("config.json")
                    if (p.parent / "speech_tokenizer/config.json").is_file()
                )
    for directory in dict.fromkeys(locations):
        paths = [(directory / f["file"], f) for f in spec["files"]]
        if not all(p.is_file() and p.stat().st_size == f["bytes"] for p, f in paths):
            continue
        log(k, "Checking SHA-256", directory)
        if all(digest(p) == f["sha256"] for p, f in paths):
            return directory
    return None


def worker():
    _, _, repo, ds, k, model, out, mode = sys.argv
    repo, ds, model, out = map(Path, (repo, ds, model, out))
    if k != "mtl":
        sys.path.insert(0, str(ds / "qwen10-py311-2.6.0+cu124"))
    else:
        sys.path.insert(0, str(repo / "vendor/chatterbox-voice/src"))
    sys.path.insert(1, str(here))
    import torch

    torch.set_num_threads(2)
    if mode == "cpu":
        os.environ["BILL_CPU"] = "1"
    elif not torch.cuda.is_available():
        raise RuntimeError("No CUDA. Use --cpu explicitly for a slow CPU test.")
    gpu = mode != "cpu"
    if gpu:
        free, total = torch.cuda.mem_get_info()
        log(
            "CUDA",
            torch.cuda.get_device_name(0),
            "free GiB",
            round(free / 2**30, 2),
            "total GiB",
            round(total / 2**30, 2),
        )
        if k != "mtl" and not torch.cuda.is_bf16_supported():
            raise RuntimeError("BF16 unavailable. Use --cpu for the Qwen comparison.")
    else:
        log("CPU")
    if k != "mtl":
        import qwen40

        sys.argv = ["qwen40.py", str(model), k, str(out)]
        return qwen40.run()
    import random

    import numpy as np
    import soundfile as sf
    from chatterbox.mtl_tts import (
        T3,
        ChatterboxMultilingualTTS,
        MTLTokenizer,
        S3Gen,
        T3Config,
        VoiceEncoder,
    )
    from safetensors.torch import load_file

    device = "cuda:0" if gpu else "cpu"

    def init(net, file):
        state = (
            load_file(model / file)
            if file.endswith("safetensors")
            else torch.load(model / file, map_location="cpu", weights_only=True)
        )
        if file == "s3gen.pt" and "tokenizer.window" not in state:
            state["tokenizer.window"] = torch.hann_window(net.tokenizer.n_fft)
        net.load_state_dict(state, strict=True)
        return net.eval().to(device)

    with torch.inference_mode():
        ve = init(VoiceEncoder(), "ve.pt")
        t = init(T3(T3Config.multilingual()), "t3_mtl23ls_v3.safetensors")
        s = init(S3Gen(), "s3gen.pt")
        tok = MTLTokenizer(str(model / "grapheme_mtl_merged_expanded_v1.json"))
        engine = ChatterboxMultilingualTTS(t, s, ve, tok, device)
        engine.prepare_conditionals(str(here / "q/new-E.wav"))
        f = t.inference

        def bounded(**kw):
            kw["max_new_tokens"] = 220
            return f(**kw)

        t.inference = bounded
        for j, c in enumerate(cases["cases"], 1):
            log(j, "/ 6", c["id"], c["text"])
            seed = c["seed"]
            random.seed(seed)
            np.random.seed(seed)
            torch.manual_seed(seed)
            start = time.perf_counter()
            y = engine.generate(c["text"], language_id="ru")[0].cpu().numpy()
            elapsed = time.perf_counter() - start
            if len(y) < 4800 or not np.isfinite(y).all() or abs(y).max() < 1.0e-5:
                raise ValueError("bad render")
            sf.write(out / f"{c['id']}-mtl.wav", y, engine.sr, subtype="PCM_16")
            row = {
                "id": c["id"],
                "tag": k,
                "device": device,
                "seconds": len(y) / engine.sr,
                "elapsed": elapsed,
                "peak": float(abs(y).max()),
                "vram_peak_mib": round(torch.cuda.max_memory_allocated() / 2**20, 2)
                if gpu
                else None,
            }
            log("WAV", row)
            with (out / "mtl-timing.jsonl").open("a", encoding="utf8") as fp:
                fp.write(json.dumps(row) + "\n")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", type=Path, default=Path(r"M:\AI\CapriCore-Bill"))
    parser.add_argument("--dataset", type=Path, default=Path(r"M:\AI\BillDataset"))
    parser.add_argument("--python", type=Path)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--cpu", action="store_true")
    parser.add_argument(
        "--models", choices=list(models), nargs="+", default=list(models)
    )
    a = parser.parse_args()
    repo = a.repo.resolve()
    ds = a.dataset.resolve()
    py = a.python or repo / ".runtime/voice-training-venv/Scripts/python.exe"
    if not py.is_file():
        sys.exit("Python runtime missing: " + str(py))
    if digest(here / "q/new-E.wav") != cases["hashes"]["new-E.wav"]:
        sys.exit("Reference mismatch.")
    ok = {}
    for k in dict.fromkeys(a.models):
        folder = find_model(repo, ds, k)
        if folder:
            ok[k] = folder
        log(
            k,
            "READY" if folder else "SKIP missing or different revision",
            models[k]["model"],
        )
    if a.check:
        env = dict(os.environ, HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
        code = "import sys; sys.path.insert(0,sys.argv[1]);import torch;print('torch',torch.__version__);print('CUDA',torch.cuda.get_device_name(0), 'Free/total GiB', [round(x/2**30,2) for x in torch.cuda.mem_get_info()], 'BF16',torch.cuda.is_bf16_supported()) if torch.cuda.is_available() else print('No CUDA')"
        rc = subprocess.run(
            [
                str(py),
                "-I",
                "-B",
                "-X",
                "utf8",
                "-c",
                code,
                str(ds / "qwen10-py311-2.6.0+cu124"),
            ],
            env=env,
            check=False,
        ).returncode
        return 0 if not rc and len(ok) == len(set(a.models)) else 2
    if not ok:
        sys.exit("No verified models. No downloads attempted.")
    ds.mkdir(exist_ok=True, parents=True)
    out = Path(tempfile.mkdtemp(dir=ds, prefix="Bench40-"))
    log("OUTPUT", out)
    status = {}
    for k, path in ok.items():
        cmd = [
            str(py),
            "-I",
            "-B",
            "-X",
            "utf8",
            "-u",
            str(Path(__file__).resolve()),
            "--worker",
            str(repo),
            str(ds),
            k,
            str(path),
            str(out),
            "cpu" if a.cpu else "gpu",
        ]
        env = dict(
            os.environ,
            HF_HUB_OFFLINE="1",
            TRANSFORMERS_OFFLINE="1",
            HF_HUB_DISABLE_TELEMETRY="1",
        )
        with (
            (out / f"{k}.log").open("w", encoding="utf8") as fp,
            subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                env=env,
                text=True,
                encoding="utf8",
                errors="replace",
            ) as proc,
        ):
            for line in proc.stdout:
                fp.write(line)
                if "%" not in line or (
                    len(line.split("%")[0].strip()) < 18
                    and line.split("%")[0].strip().endswith("0")
                ):
                    log(line.rstrip())
            status[k] = proc.wait()
        log(k, "exit", status[k])
    summary = {"exit": status, "requested": a.models, "median_RTF_after_first": {}}
    page = [
        '<!doctype html><meta charset="utf-8"><title>Билл 40</title><style>body{font:18px system-ui;max-width:780px;margin:5% auto}audio{vertical-align:middle}p{display:flex;justify-content:space-between}</style><h1>Сравнение на вашем ПК</h1>'
    ]
    for k in ok:
        t = out / f"{k}-timing.jsonl"
        if t.exists():
            rows = list(map(json.loads, t.read_text("utf8").splitlines()))
            if len(rows) > 1:
                summary["median_RTF_after_first"][k] = statistics.median(
                    v["elapsed"] / v["seconds"] for v in rows[1:]
                )
    for c in cases["cases"]:
        page.append("<h3>" + html.escape(c["text"]) + "</h3>")
        for k, name in [
            ("target", "Исходная реплика"),
            ("06", "Qwen 0.6B"),
            ("new", "Qwen RU 1.7B"),
            ("mtl", "Chatterbox v3"),
        ]:
            file = ((here / "q") if k == "target" else out) / f"{c['id']}-{k}.wav"
            if file.exists():
                page.append(
                    "<p>"
                    + name
                    + '<audio controls src="data:audio/wav;base64,'
                    + base64.b64encode(file.read_bytes()).decode()
                    + '"></audio></p>'
                )
    (out / "index.html").write_text("".join(page), "utf8")
    (out / "status.json").write_text(json.dumps(summary, indent=2), "utf8")
    dest = out / (out.name + ".zip")
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as z:
        for p in out.iterdir():
            if p.suffix in (".wav", ".json", ".jsonl", ".html", ".log"):
                z.write(p, p.name)
    log("DONE", summary, dest)
    return 0 if len(ok) == len(set(a.models)) and not any(status.values()) else 2


if __name__ == "__main__":
    if sys.argv[1:2] == ["--worker"]:
        worker()
    else:
        sys.exit(main())
