"""Bill 44. One short phrase through Qwen A or an existing mono WAV.
Windows defaults target the user's completed Bill-Train41 experiment.
FFmpeg with rubberband is needed for the effect. No installs or uploads."""

import argparse, sys, os, subprocess, shutil, tempfile, hashlib, importlib.util, json
from pathlib import Path

DS = Path("M:/AI/BillDataset")
ROOT = DS / "Train41"
R = ROOT / "abc70dc5"
E = ROOT / "env-cu124/Scripts/python.exe"
S = R / "source"


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for b in iter(lambda: f.read(4 << 20), b""):
            h.update(b)
    return h.hexdigest()


def render(txt, seed):
    for fn, expected in [
        (
            "engine.py",
            "af76e22582e6dc095eec0aef1dc4eb24e0ffb787ffa7898d1fb43826e1c3305b",
        ),
        (
            "models.json",
            "12cd639298e68ebcff3053d4db92744a5d4cd0c027e0be044cae6942e2faa3b9",
        ),
        ("b/8.wav", "4ec01c504b4d72bdc0a7a2bc8d16854d66f5664c7ec3ac9bfb04f739ab57258e"),
    ]:
        if digest(S / fn) != expected:
            raise RuntimeError("Unexpected source " + fn)
    ck = R / "results/qwen/A/best.safetensors"
    if digest(ck) != "6330d069ef91e73d8a2e973351ee6bbfd92284c7dec1bdd971187b4e9ae7f71b":
        raise RuntimeError("Need adapter from experiment 42")
    spec = importlib.util.spec_from_file_location("engine", S / "engine.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    meta = json.loads((S / "models.json").read_text("utf8"))["qwen"]
    for p in (
        DS / "Qwen15" / meta["revision"],
        DS.parent / "CapriCore-Bill" / meta["directory"],
        ROOT / "weights/qwen" / meta["revision"],
    ):
        if p.is_dir() and all(
            (p / f["file"]).exists() and digest(p / f["file"]) == f["sha256"]
            for f in meta["files"]
        ):
            break
    else:
        raise RuntimeError("Qwen 1.7B RU weights not found")
    m.torch.set_num_threads(2)
    m.seed(41001)
    v = m.Qwen(p, S / "b/8.wav", "cuda:0")
    v.restore(m.load_file(str(ck)))
    m.seed(seed)
    y, sr = v.synth(txt)
    return np.asarray(y, dtype="float32").reshape(-1), sr


def main():
    global np, signal, nd, binpath
    p = argparse.ArgumentParser()
    g = p.add_mutually_exclusive_group(required=True)
    g.add_argument("--say", help="short Russian text")
    g.add_argument("--wav", type=Path, help="mono, 24000 Hz")
    p.add_argument("--seed", type=int, default=42029)
    p.add_argument("--ffmpeg", type=Path)
    p.add_argument("--out", type=Path, default=DS / "Voice44")
    p.add_argument("--strength", type=float, default=5.0, help="multiplier over FX43, 0 to 12")
    p.add_argument("--all", action="store_true", help="also export 1, 3, 5 and 8 from this take")
    a = p.parse_args()
    if not 0 <= a.strength <= 12:
        p.error("--strength must be between 0 and 12")
    if os.name == "nt" and Path(sys.executable).resolve() != E.resolve() and E.exists():
        return subprocess.call(
            [
                str(E),
                "-I",
                "-B",
                "-X",
                "utf8",
                "-u",
                str(Path(__file__).resolve()),
                *sys.argv[1:],
            ],
            env={
                **os.environ,
                "HF_HUB_OFFLINE": "1",
                "TOKENIZERS_PARALLELISM": "false",
            },
        )
    os.environ.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
    import numpy as np, soundfile as sf
    from scipy import signal, ndimage as nd

    if a.wav is not None:
        x, sr = sf.read(a.wav, dtype="float64")
    else:
        if not a.say.strip() or len(a.say) > 130:
            p.error("Use one short phrase")
        x, sr = render(a.say, a.seed)
    if (
        sr != 24000
        or x.ndim != 1
        or len(x) < 4800
        or not np.isfinite(x).all()
        or abs(x).max() < 1.0e-6
    ):
        raise RuntimeError("Need non-silent mono 24 kHz")
    a.out.mkdir(parents=True, exist_ok=True)
    d = Path(tempfile.mkdtemp(prefix="Bill44-", dir=a.out))
    sf.write(d / "dry.wav", x, 24000, subtype="FLOAT")
    print("DRY", d / "dry.wav", flush=True)
    binpath = str(a.ffmpeg) if a.ffmpeg else shutil.which("ffmpeg")
    if not binpath or "rubberband" not in subprocess.check_output(
        [binpath, "-hide_banner", "-filters"], text=True, errors="ignore"
    ):
        print(
            "Effect skipped. Use --ffmpeg PATH with the rubberband filter. Dry file kept."
        )
        return 2
    x = x.astype(float)
    lower = layer(x)
    if len(lower) != len(x) or not np.isfinite(lower).all():
        raise ValueError("Invalid lower voice")
    for mult in dict.fromkeys([a.strength] + ([1, 3, 5, 8] if a.all else [])):
        y = mix(x, lower, 0.095 * mult, 0)
        if not np.isfinite(y).all():
            raise ValueError("Nonfinite output")
        dest = d / f"Bill44-x{mult:g}.wav"
        sf.write(dest, y, 24000, subtype="PCM_24")
        print("FX", dest)
    (d / "settings.json").write_text(json.dumps({
        "seed": a.seed if a.wav is None else None, "strength": a.strength,
        "say": a.say, "dry_sha256": digest(d / "dry.wav"), "all": a.all
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


def layer(x, offset=-3):
    sr = 24000
    r = 2 ** (offset / 12)
    padded = np.pad(x, (4800, 4800))
    out = subprocess.run(
        [
            binpath,
            "-hide_banner",
            "-loglevel",
            "error",
            "-threads",
            "1",
            "-f",
            "f32le",
            "-ac",
            "1",
            "-ar",
            str(sr),
            "-i",
            "pipe:0",
            "-af",
            "rubberband=pitch=%.10f:transients=mixed:formant=shifted:pitchq=quality"
            % r,
            "-ar",
            str(sr),
            "-f",
            "f32le",
            "pipe:1",
        ],
        input=padded.astype("<f4").tobytes(),
        stdout=subprocess.PIPE,
        check=True,
    )
    y = np.frombuffer(out.stdout, dtype="<f4").astype(float)

    def filt(v, lo, hi):
        return signal.sosfiltfilt(
            signal.butter(3, [lo, hi], fs=sr, btype="bandpass", output="sos"), v
        )

    def env(v):
        return np.sqrt(np.maximum(0, nd.uniform_filter1d(v**2, 480)))

    def centered(v):
        return np.diff(nd.gaussian_filter1d(env(v)[::24], 3))

    a, b = centered(padded), centered(y)
    cor = signal.correlate(b, a)
    lags = signal.correlation_lags(len(b), len(a))
    lag = lags[np.argmax(cor * (abs(lags) < 50))]
    pos = 4800 + int(lag) * 24
    y = filt(y[pos : pos + len(x)], 120, 5600)
    # attenuate the duplicate during consonants, breath and silence
    lo = env(filt(x, 100, 1550))
    hi = env(filt(x, 3900, 10000))
    gate = lo / (lo + hi * 1.6 + lo.max() * 0.012 + 1.0e-9)
    gate = nd.gaussian_filter1d(gate[::12], 12)
    gate = np.interp(np.arange(len(x)) / 12, np.arange(len(gate)), gate)
    return y * gate


def mix(x, y, g, delay):
    n = int(delay * 24)
    v = np.pad(y, (n, 0))[: len(x)]
    z = x + g * v
    return z * min(0.965 / max(abs(z)), np.linalg.norm(x) / np.linalg.norm(z))


if __name__ == "__main__":
    sys.exit(main())
