"""Diagnostic only. Scales applied to both LoRA deltas. No weight selection."""

from train import Adapter, F, cache, data, json, load_file, root, torch, weights


@torch.inference_mode()
def measure():
    s = load_file(weights / "t3_turbo_v1.safetensors")
    z = {
        g + str(i): load_file(cache / f"{g}{i}.safetensors")
        for g in "ab"
        for i in data["splits"]["eval"]
    }
    d = {}
    for name in "ABC":
        d[name] = {}
        weights0 = load_file(root / "adapters" / f"{name}.safetensors")
        m = Adapter()
        for scale in [0, 0.1, 0.25, 0.5, 0.75, 1.0]:
            m.load_state_dict(weights0)
            m.fc_out.mul_(scale)
            m.head_out.mul_(scale)
            results = {
                k: float(F.cross_entropy(m(s, **row), row["y"])) for k, row in z.items()
            }
            d[name][scale] = results
            print(
                name, scale, round(sum(results.values()) / len(results), 4), flush=True
            )
    (root / "strength.json").write_text(json.dumps(d, indent=2))


if __name__ == "__main__":
    measure()
