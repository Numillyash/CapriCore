import base64
import html
import io
import math
import sys

import numpy as np
import pyloudnorm as ln
import soundfile as sf

from summary40 import calculate, cases, q, root, tags

preview = "--preview" in sys.argv
S = calculate(not preview)
stats = S["summary"]
rows = S["metrics"]
labels = {
    "target": "Сериал · E",
    "clean": "Очистка 38",
    "new": "Qwen 1.7B RU",
    "mtl": "Multilingual v3",
    "06": "Qwen 0.6B",
}
colors = {
    "target": "#324f58",
    "clean": "#61704d",
    "new": "#007360",
    "mtl": "#3558ac",
    "06": "#a24623",
}


def num(x, p=2):
    return f"{x:.{p}f}".replace(".", ",")


def audio(file):
    x, sr = sf.read(file)
    gain = min(
        10 ** ((-22 - ln.Meter(sr).integrated_loudness(x)) / 20),
        0.97 / np.max(np.abs(x)),
    )
    f = io.BytesIO()
    sf.write(f, x * gain, sr, format="WAV", subtype="PCM_16")
    return (
        '<audio controls preload="metadata" src="data:audio/wav;base64,'
        + base64.b64encode(f.getvalue()).decode()
        + '"></audio>'
    )


def chart(file, tmax):
    x, sr = sf.read(file)
    bins = round(465 * len(x) / sr / tmax)
    steps = np.linspace(0, len(x), bins + 1, dtype=int)
    rms = np.sqrt(np.add.reduceat(x * x, steps[:-1]) / np.diff(steps))
    db = 20 * np.log10(1e-8 + rms / np.percentile(rms, 95))
    amp = np.clip((db + 37) / 41, 0, 1) * 23
    paths = " ".join(
        f"M{i * 2} {24 - a:.1f}v{2 * a:.1f}" for i, a in enumerate(amp) if a > 0.3
    )
    end = len(x) / sr
    lines = " ".join(
        f"M{round(j * 930 / tmax)} 0v48" for j in range(1, math.ceil(tmax))
    )
    return f'<div class="plot" data-max="{tmax}" data-end="{end}"><svg viewBox="0 0 930 48" preserveAspectRatio="none" width="100%" aria-hidden="true"><rect width="{round(end * 930 / tmax)}" height="48" rx="4" fill="#eff3f3"/><path d="{lines}" stroke="#c1cccb" stroke-width="2"/><path d="{paths}" stroke="var(--tone)" stroke-width="1.85"/></svg><i></i></div>'


def card(g):
    m = stats[g]
    fields = [
        ("Текст целиком", f"{m['exact']} / {m['count']}"),
        ("Ошибки в словах", f"{m['wordErrors']} / {m['wordCount']}"),
        ("Сходство с образцом", num(m["cueCos"], 3)),
        ("Сходство со сценой", num(m["sceneCos"], 3)),
        ("Сходство с очисткой", num(m["restoredCos"], 3)),
        ("Разница высоты", num(m["scenePitchST"], 2) + " полутона"),
        ("Разница по времени", num(m["sceneSpanError"], 2) + " с"),
    ]
    return (
        f'<div class="card" style="--tone:{colors[g]}"><h3>{labels[g]}</h3>'
        + "".join(f"<div><span>{k}</span><b>{v}</b></div>" for k, v in fields)
        + "</div>"
    )


def row(i, g, tmax):
    file = q / f"{i}-{g}.wav"
    d = rows[f"{i}-{g}"]
    candidate = g in tags[2:]
    sim = (
        f"""<br><span class="sim">Со сценой {num(d["sceneCos"], 3)}</span>"""
        if candidate
        else ""
    )
    return f"""<div class="row {"candidate" if candidate else ""}" data-ord="{tags.index(g)}" style="--tone:{colors[g]}">
    <div><h3><span class="model" style="font:inherit;color:inherit">{labels[g]}</span><span class="alias" style="font:inherit;color:inherit"></span></h3>
    <span>{num(d["seconds"])} с · {round(d["medianHz"])} Гц</span>{sim}</div>
    <div>{chart(file, tmax)}<div class="said">{html.escape(d["text"]) or "Нет распознанных слов"}</div></div>{audio(file)}</div>"""


def scene(c):
    i = c["id"]
    ready = [g for g in tags if f"{i}-{g}" in rows]
    if not ready:
        return ""
    tmax = math.ceil(max(rows[f"{i}-{g}"]["seconds"] for g in ready) * 2) / 2
    return (
        f'<div class="scene" id="line{i}"><h2>№ {i} &nbsp; {html.escape(c["text"])}</h2><div class="wall">'
        + "".join(row(i, g, tmax) for g in ready)
        + "</div></div>"
    )


cases_by_id = {v["id"]: v for v in cases["cases"]}
order = [42, 35, 16, 94, 10, 6]
nav = [
    "Так, так, так",
    "Соскучился?",
    "Мечтай!",
    "Спокойно",
    "Реальность",
    "Стэн Пайнс",
]
fields = {
    "NAV": "".join(f'<a href="#line{i}">{name}</a>' for i, name in zip(order, nav)),
    "CARDS": "".join(card(g) for g in tags[2:] if g in stats),
    "ROWS": "".join(scene(cases_by_id[i]) for i in order),
    "REF": audio(q / "new-E.wav"),
    "ORIG": str(stats["target"]["exact"]),
    "VERDICT": (root / "verdict.txt").read_text("utf8").strip(),
    "FINDINGS": (root / "findings.txt").read_text("utf8").strip(),
}
page = (root / "page.html").read_text("utf8")
for key, v in fields.items():
    page = page.replace("@@" + key + "@@", v)
assert "@@" not in page
dest = root / "trial.html" if preview else root / "Bill-Compare40.html"
dest.write_text(page, "utf8")
print(dest, dest.stat().st_size, page.count("<audio"))
