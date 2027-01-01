"""Diagnostic levels on the original 24 kHz signal. Intervals above the specified relative gate only."""

import csv
import itertools

import numpy as np
import soundfile as sf

from measure import ids, q, root, tags


def stats(i, g, cut):
    p = q / f"{i}-{g}.wav"
    x, sr = sf.read(p)
    assert sr == 24000 and x.ndim == 1
    frames = x[: len(x) // 240 * 240].reshape(-1, 240)
    db = 10 * np.log10(1.0e-12 + (frames * frames).mean(axis=1))
    f = np.flatnonzero(db >= np.quantile(db, 0.95) - cut)
    return {
        "id": i,
        "tag": g,
        "delta_dB": cut,
        "duration": len(x) / sr,
        "first": f[0] * 0.01,
        "end": (f[-1] + 1) * 0.01,
        "span": (f[-1] + 1 - f[0]) * 0.01,
        "tail": round(len(x) / sr - (f[-1] + 1) * 0.01, 3),
        "gaps": [
            [(a + 1) * 0.01, b * 0.01] for a, b in itertools.pairwise(f) if b - a > 9
        ],
    }


def calculate():
    results = [
        stats(i, g, c)
        for i in ids
        for g in tags
        if (q / f"{i}-{g}.wav").exists()
        for c in [20, 25, 30]
    ]
    for i in ids:
        for g in tags[2:]:
            found = [r for r in results if r["id"] == i and r["tag"] == g]
            if not found:
                continue
            print(
                i,
                g,
                "spans",
                *[round(r["span"], 2) for r in found],
                "tail20",
                found[0]["tail"],
            )
    if len(results) == 90:
        with (root / "pauses.csv").open("w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(results[0]))
            w.writeheader()
            w.writerows(results)


if __name__ == "__main__":
    calculate()
