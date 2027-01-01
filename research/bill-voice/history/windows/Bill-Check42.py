"""Bill 42. A paired repeatability check for local Bill-Train41 abc70dc5.
No installs, downloads, uploads or optimizer updates. Requires the prior Windows run."""

import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import traceback
import zipfile
from pathlib import Path

DS = Path("M:/AI/BillDataset")
ROOT = DS / "Train41"
R = ROOT / "abc70dc5"
SRC = R / "source"
OLD = R / "results"
SELF = Path(__file__).resolve()
CHECKS = {
    "engine.py": "af76e22582e6dc095eec0aef1dc4eb24e0ffb787ffa7898d1fb43826e1c3305b",
    "models.json": "12cd639298e68ebcff3053d4db92744a5d4cd0c027e0be044cae6942e2faa3b9",
    "check.py": "9e460032025e2ae2a8d1a98dd5b0c157886d7a791c49c0c6e39031ee8f1ad0af",
    "b/8.wav": "4ec01c504b4d72bdc0a7a2bc8d16854d66f5664c7ec3ac9bfb04f739ab57258e",
}
ARMS = {"qwen": ["base", "A"], "mtl": ["base", "A", "C"]}
LINES = {
    "34": "Так-так-так! Ты невероятно настойчив, парень. Снимаю шляпу!",
    "pause": "Погоди. Ты ведь слышал этот шёпот?",
    "stress": "Серьёзно? Из всех дверей ты выбрал именно эту!",
    "turn": "Сначала он смеялся, а потом вдруг замолчал. Догадайся почему.",
}
SEEDS = [42017, 42029, 42053]


def sha(p):
    h = hashlib.sha256()
    with p.open("rb") as f:
        for b in iter(lambda: f.read(4 << 20), b""):
            h.update(b)
    return h.hexdigest()


def get(p):
    return json.loads(p.read_text("utf8")) if p.exists() else {}


def put(p, d):
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, indent=2, allow_nan=False), "utf8")
    tmp.replace(p)


def verify():
    for fn, s in CHECKS.items():
        if sha(SRC / fn) != s:
            raise RuntimeError("File mismatch " + fn)


def load(name):
    spec = importlib.util.spec_from_file_location(name, SRC / (name + ".py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def weight(k, g):
    return OLD / k / g / "best.safetensors"


def directory(k):
    spec = get(SRC / "models.json")[k]
    rev = spec["revision"]
    cache = Path(
        os.environ.get(
            "HF_HUB_CACHE",
            Path(os.environ.get("HF_HOME", Path.home() / ".cache/huggingface")) / "hub",
        )
    )
    for d in [
        DS.parent / "CapriCore-Bill" / spec["directory"],
        DS / "Qwen15" / rev,
        ROOT / "weights" / k / rev,
        cache / ("models--" + spec["model"].replace("/", "--")) / "snapshots" / rev,
    ]:
        if not d.exists():
            continue
        print("SHA256", d, flush=True)
        if all(
            (d / f["file"]).is_file() and sha(d / f["file"]) == f["sha256"]
            for f in spec["files"]
        ):
            return d
    raise RuntimeError("No verified weights for " + k)


def plan(k):
    for line, txt in LINES.items():
        for n in SEEDS:
            for g in ARMS[k]:
                yield f"{k}-{g}-{line}-{n}", g, txt, n


def generate(k, out):
    e = load("engine")
    from safetensors import safe_open

    e.torch.set_num_threads(2)
    if not e.torch.cuda.is_available():
        raise RuntimeError("CUDA unavailable")
    dest = out / (k + ".json")
    rows = get(dest)
    todo = list(plan(k))
    v = None
    fail = []
    for i, (tag, g, txt, n) in enumerate(todo, 1):
        p = out / (tag + ".wav")
        if tag in rows and p.is_file() and rows[tag]["hash"] == sha(p):
            continue
        if v is None:
            e.seed(41001)
            v = (e.MTL if k == "mtl" else e.Qwen)(
                directory(k), SRC / "b/8.wav", "cuda:0"
            )
        print(f"[{k} {i}/{len(todo)}]", tag, flush=True)
        if g == "base":
            v.reset()
        else:
            f = weight(k, g)
            with safe_open(str(f), framework="pt", device="cpu") as sf:
                m = sf.metadata()
                if (m["model"], m["group"], m["base_revision"], m["step"]) != (
                    k,
                    g,
                    get(SRC / "models.json")[k]["revision"],
                    str(get(f.parent / "metrics.json")["best"]["step"]),
                ):
                    raise RuntimeError("Adapter mismatch " + g)
            v.restore(e.load_file(str(f)))
        try:
            e.seed(n)
            y, sr = v.synth(txt)
            y = e.np.asarray(y, dtype="float32").reshape(-1)
            stats = e.measure(y, sr)
            e.atomic(p, lambda f: e.sf.write(f, y, sr, format="WAV", subtype="FLOAT"))
            rows[tag] = dict(hash=sha(p), **stats)
            put(dest, rows)
        except Exception:
            traceback.print_exc()
            fail.append(tag)
            e.torch.cuda.empty_cache()
    if fail:
        raise RuntimeError("Missing " + str(fail))


def recognize(out):
    c = load("check")
    import torch

    torch.set_num_threads(2)
    dest = out / "asr.json"
    rows = get(dest)
    path = directory("asr")
    proc = c.WhisperProcessor.from_pretrained(str(path))
    model = c.WhisperForConditionalGeneration.from_pretrained(str(path)).eval()
    with torch.inference_mode():
        for k in ARMS:
            for tag, g, txt, n in plan(k):
                p = out / (tag + ".wav")
                if not p.exists():
                    continue
                h = sha(p)
                if rows.get(tag, {}).get("hash") == h:
                    continue
                y, s = c.sf.read(p, dtype="float32")
                x = proc(
                    c.resample_poly(y, 16000, s),
                    sampling_rate=16000,
                    return_tensors="pt",
                    return_attention_mask=True,
                )
                z = model.generate(
                    **x,
                    language="ru",
                    task="transcribe",
                    max_new_tokens=80,
                    do_sample=False,
                )
                text = proc.batch_decode(z, skip_special_tokens=True)[0].strip()
                a, b = c.norm(txt), c.norm(text)
                rows[tag] = dict(text=text, hash=h, errors=c.errors(a, b), words=len(a))
                put(dest, rows)
                print("ASR", len(rows), tag, text, flush=True)


def pack(out, run):
    dest = out / ("Bill-Results42-" + run + ".zip")
    rows = get(out / "asr.json")
    counts = {}
    used = []
    totals = {}
    for k in ARMS:
        data = get(out / (k + ".json"))
        for tag, g, txt, n in plan(k):
            f = out / (tag + ".wav")
            if not f.exists() or data.get(tag, {}).get("hash") != sha(f):
                continue
            used.append(f)
            a = k + "-" + g
            counts[a] = counts.get(a, 0) + 1
            if tag in rows and rows[tag]["hash"] == data[tag]["hash"]:
                r = totals.setdefault(a, [0, 0])
                r[0] += rows[tag]["errors"]
                r[1] += rows[tag]["words"]
    print("Verified WAV", len(used), "/ 60", counts)
    for a, (e, w) in totals.items():
        print(a, "Whisper Base WER", round(e / w, 3), e, "/", w)
    put(out / "status.json", dict(counts=counts, errors_and_words=totals))
    with zipfile.ZipFile(dest.with_suffix(".part"), "w", zipfile.ZIP_DEFLATED) as z:
        for p in list(out.glob("*.json")) + used:
            z.write(p, p.name)
    dest.with_suffix(".part").replace(dest)
    print("ZIP", dest)
    cp = SELF.parent / dest.name
    if cp.parent.name.lower() == "downloads" and not cp.exists():
        shutil.copyfile(dest, cp)
        print("COPY", cp)
    elif cp.is_file() and sha(cp) != sha(dest):
        cp = cp.with_name(cp.stem + "-" + sha(dest)[:8] + ".zip")
        if not cp.exists():
            shutil.copyfile(dest, cp)
            print("COPY", cp)
    return len(used)


def main():
    verify()
    if len(sys.argv) > 1 and sys.argv[1] == "--worker":
        k = sys.argv[2]
        out = Path(sys.argv[3])
        if k == "asr":
            recognize(out)
        else:
            generate(k, out)
        return
    files = {
        k + g: sha(weight(k, g))
        for k, groups in ARMS.items()
        for g in groups
        if g != "base"
    }
    info = dict(
        arms=ARMS,
        text=LINES,
        seeds=SEEDS,
        adapters=files,
        experiment="abc70dc5",
        script=sha(SELF),
    )
    run = hashlib.sha256(json.dumps(info, sort_keys=True).encode()).hexdigest()[:8]
    out = DS / "Check42" / run
    out.mkdir(exist_ok=True, parents=True)
    py = ROOT / "env-cu124/Scripts/python.exe"
    if not py.is_file():
        raise RuntimeError("Missing Train41 Python " + str(py))
    import ctypes
    import msvcrt

    with (out / "active.lock").open("a+b") as handle:
        handle.seek(0)
        msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        put(out / "plan.json", info)
        print("OUTPUT", out, flush=True)
        env = os.environ.copy()
        env.update(
            HF_HUB_OFFLINE="1",
            HF_HUB_DISABLE_TELEMETRY="1",
            TOKENIZERS_PARALLELISM="false",
            OMP_NUM_THREADS="2",
            TQDM_DISABLE="1",
            NUMBA_CACHE_DIR=str(ROOT / "numba"),
        )
        bad = []
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000001)
        try:
            for k in [*ARMS, "asr"]:
                rc = subprocess.run(
                    [
                        str(py),
                        "-I",
                        "-B",
                        "-X",
                        "utf8",
                        "-u",
                        str(SELF),
                        "--worker",
                        k,
                        str(out),
                    ],
                    cwd=out,
                    env=env,
                ).returncode
                if rc:
                    bad.append(k)
        finally:
            ctypes.windll.kernel32.SetThreadExecutionState(0x80000000)
            count = pack(out, run)
        if bad or count != 60:
            sys.exit("Incomplete " + str(bad) + ". Rerun to resume.")
        print("DONE", out)


if __name__ == "__main__":
    main()
