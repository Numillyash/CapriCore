"""LoRA on GPT-2 block 23 mlp.c_proj (Conv1D) and speech_head (Linear).
Frozen activations are independent of both updates, even under teacher forcing.
"""

import math
import random

from features import F, cache, data, json, load_file, root, save_file, torch, weights
from torch import nn

out = root / "adapters"
rank, alpha, steps, lr = 16, 32, 87, 0.00055


class Adapter(nn.Module):
    def __init__(self):
        super().__init__()
        self.fc_in = nn.Parameter(torch.randn(4096, rank) / math.sqrt(4096))
        self.fc_out = nn.Parameter(torch.zeros(rank, 1024))
        self.head_in = nn.Parameter(torch.randn(1024, rank) / 32)
        self.head_out = nn.Parameter(torch.zeros(rank, 6563))

    def forward(self, s, h, x, y):
        x = x + ((h @ self.fc_in) @ self.fc_out) * (alpha / rank)
        x = F.layer_norm(x, (1024,), s["tfmr.ln_f.weight"], s["tfmr.ln_f.bias"])
        scores = F.linear(x, s["speech_head.weight"], s["speech_head.bias"])
        return scores + ((x @ self.head_in) @ self.head_out) * (alpha / rank)


def train():
    out.mkdir(exist_ok=True)
    s = load_file(weights / "t3_turbo_v1.safetensors")
    z = {p.stem: load_file(p) for p in cache.glob("*.safetensors")}
    split = data["splits"]
    assert split["A"] == split["B"] and set(split["C"]) < set(split["B"])
    assert not set(split["A"]).intersection(split["eval"] + [data["ref"]])

    def ce(m, key):
        row = z[key]
        return F.cross_entropy(m(s, **row), row["y"])

    @torch.no_grad()
    def test(m):
        return {
            name: {str(i): float(ce(m, g + str(i) + suffix)) for i in split["eval"]}
            for g in "ab"
            for suffix in ("", "_rev")
            for name in [g + suffix]
        }

    metrics = {}
    for group in "ABC":
        torch.manual_seed(3901)
        rng = random.Random(3902)
        m = Adapter()
        opt = torch.optim.AdamW(m.parameters(), lr=lr, weight_decay=0.01)
        if not metrics:
            metrics["base"] = test(m)
        samples = []
        while len(samples) < steps:
            samples += rng.sample(split[group], len(split[group]))
        losses = []
        for j, i in enumerate(samples[:steps], 1):
            opt.zero_grad(set_to_none=True)
            loss = ce(m, ("a" if group == "A" else "b") + str(i))
            loss.backward()
            nn.utils.clip_grad_norm_(m.parameters(), 1.0, error_if_nonfinite=True)
            opt.step()
            losses.append(loss.item())
            if j % 29 == 0:
                print(group, j, round(sum(losses[-29:]) / 29, 5), flush=True)
        save_file(
            m.state_dict(),
            out / f"{group}.safetensors",
            metadata={
                "base": "ResembleAI/chatterbox-turbo",
                "revision": "749d1c1a46eb10492095d68fbcf55691ccf137cd",
                "rank": str(rank),
                "alpha": str(alpha),
                "steps": str(steps),
                "group": group,
                "format": "Bill39: fc_in@fc_out -> tfmr.h.23.mlp.c_proj, (head_in@head_out).T -> speech_head",
            },
        )
        metrics[group] = test(m)
        (out / f"{group}.json").write_text(
            json.dumps({"order": samples[:steps], "loss": losses, "lr": lr}, indent=2)
        )
        (root / "metrics.json").write_text(json.dumps(metrics, indent=2))
        print(group, metrics[group], flush=True)


if __name__ == "__main__":
    train()
