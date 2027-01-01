"""Fetch only official checkpoints, pinned revisions and SHA256. No upload."""

import hashlib
import json
import os
import sys
from pathlib import Path

from huggingface_hub import snapshot_download

root = Path(__file__).resolve().parent
folder = Path(os.environ.get("BILL_WEIGHTS", root / "weights"))
args = set(sys.argv[1:])
manifest = json.loads((root / "weights.json").read_text())
for name in ["turbo", "multi", "asr"]:
    if name not in args:
        continue
    dest = folder if name != "asr" else Path(os.environ.get("BILL_ASR", root / "asr"))
    specs = manifest[name]

    def ok(p, d):
        if not p.exists():
            return False
        with p.open("rb") as f:
            return hashlib.file_digest(f, "sha256").hexdigest() == d

    missing = [file for file, d in specs["files"].items() if not ok(dest / file, d)]
    if missing:
        snapshot_download(
            specs["repo"],
            revision=specs["sha"],
            allow_patterns=missing,
            local_dir=dest,
            max_workers=2,
        )
        for file in missing:
            if not ok(dest / file, specs["files"][file]):
                raise RuntimeError("Check failed for " + file)
    print(name, "verified")
