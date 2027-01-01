"""Install only the untracked local voice inputs from the approved offline package."""
import argparse
import hashlib
from pathlib import Path
import shutil
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PACKAGE_SHA256 = "65f3fef77afb5b82ae756ca1aa361243f179af2cc1b762d01f98eca9a96c79d0"


def digest(stream):
    h = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
        h.update(chunk)
    return h.hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", type=Path, help="Local Bill-Replay54.zip")
    args = parser.parse_args()
    expected = {}
    for line in (ROOT / "SHA256AUDIO").read_text(encoding="utf-8").splitlines():
        sha, name = line.split("  ", 1)
        p = ROOT / name
        if not name.startswith("replay/") or not p.resolve().is_relative_to(ROOT / "replay"):
            raise SystemExit("Unexpected path in SHA256AUDIO")
        expected[name] = sha
    if len(expected) != 17:
        raise SystemExit("Incomplete SHA256AUDIO")
    with args.zip.open("rb") as source:
        if digest(source) != PACKAGE_SHA256:
            raise SystemExit("Wrong archive or incomplete download")
        with zipfile.ZipFile(source) as bundle:
            pending = []
            for name, sha in expected.items():
                target = ROOT / name
                if target.exists():
                    with target.open("rb") as f:
                        if digest(f) != sha:
                            raise SystemExit(f"Preserving changed file: {target}")
                    continue
                with bundle.open(name) as f:
                    if digest(f) != sha:
                        raise SystemExit(f"Bad input: {name}")
                pending.append(name)
            for name in pending:
                target = ROOT / name
                target.parent.mkdir(parents=True, exist_ok=True)
                with bundle.open(name) as src, target.open("xb") as dst:
                    shutil.copyfileobj(src, dst)
    print(f"OK: added {len(pending)}, already present {len(expected)-len(pending)}")


if __name__ == "__main__":
    main()
