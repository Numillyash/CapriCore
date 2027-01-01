"""Aggregate measurements across six paired utterances. No pre-trained classifier thresholds."""

import hashlib
import json
import math
import re
import statistics

import numpy as np

from measure import cases, ids, q, root, tags


def normalize(s):
    return re.findall("[а-яa-z0-9]+", s.lower().replace("ё", "е"))


def edits(x, y):
    v = list(range(len(y) + 1))
    for j, a in enumerate(x, 1):
        w = [j]
        for i, b in enumerate(y):
            w.append(min(w[-1] + 1, v[i + 1] + 1, v[i] + (a != b)))
        v = w
    return v[-1]


def calculate(complete=True):
    feat = json.loads((root / "features.json").read_text("utf8"))
    asr = json.loads((root / "asr.json").read_text("utf8"))
    result = {}
    for c in cases["cases"]:
        i = c["id"]
        truth = normalize(c["text"])
        for tag in tags:
            k = f"{i}-{tag}"
            if k not in feat or k not in asr:
                if complete:
                    raise ValueError("missing " + k)
                continue
            x = feat[k]
            assert (
                x["sha"]
                == asr[k]["sha"]
                == hashlib.sha256((q / (k + ".wav")).read_bytes()).hexdigest()
            )
            heard = normalize(asr[k]["text"])
            item = {name: v for name, v in x.items() if name != "emb"}
            item.update(
                text=asr[k]["text"],
                wordErrors=edits(truth, heard),
                wordCount=len(truth),
                charErrors=edits("".join(truth), "".join(heard)),
                charCount=len("".join(truth)),
            )
            for key, source in [
                ("cue", "new-E"),
                ("scene", f"{i}-target"),
                ("restored", f"{i}-clean"),
            ]:
                ref = feat[source]
                item[key + "Cos"] = float(np.dot(x["emb"], ref["emb"]))
                item[key + "PitchST"] = 12 * math.log2(x["medianHz"] / ref["medianHz"])
                item[key + "SpanError"] = x["active"] - ref["active"]
            result[k] = item
    stats = {}
    for tag in tags:
        rows = [result[f"{i}-{tag}"] for i in ids if f"{i}-{tag}" in result]
        if not rows:
            continue
        row = {"count": len(rows), "exact": sum(r["wordErrors"] == 0 for r in rows)}
        for k in ("wordErrors", "wordCount", "charErrors", "charCount"):
            row[k] = sum(r[k] for r in rows)
        row.update(
            wer=row["wordErrors"] / row["wordCount"],
            cer=row["charErrors"] / row["charCount"],
        )
        for k in (
            "cueCos",
            "sceneCos",
            "restoredCos",
            "medianHz",
            "scenePitchST",
            "restoredPitchST",
            "sceneSpanError",
            "restoredSpanError",
        ):
            row[k] = statistics.median(
                abs(r[k]) if "ST" in k or "Error" in k else r[k] for r in rows
            )
        stats[tag] = row
    output = {"metrics": result, "summary": stats}
    if complete:
        (root / "scores.json").write_text(
            json.dumps(output, ensure_ascii=False, indent=2), "utf8"
        )
    return output


if __name__ == "__main__":
    import sys

    d = calculate("--preview" not in sys.argv)
    for k, r in d["summary"].items():
        print(k, {a: round(b, 3) for a, b in r.items()})
