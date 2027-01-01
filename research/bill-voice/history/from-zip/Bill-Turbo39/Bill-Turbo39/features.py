"""Frozen GPT-2 Medium on CPU. Cache causal prefix once per text, and exact inputs to trainable projections."""

import time

import torch.nn.functional as F
from encode import data, json, load_file, root, torch, weights
from safetensors.torch import save_file

cache = root / "features"


@torch.inference_mode()
def extract():
    cache.mkdir(exist_ok=True)
    s = load_file(weights / "t3_turbo_v1.safetensors")
    z = json.loads((root / "codes.json").read_text())

    def forward(x, old=None):
        n = x.size(0)
        p = old[0][0].size(2) if old else 0
        x = x + s["tfmr.wpe.weight"][p : p + n]
        mask = torch.ones(n, n + p, dtype=torch.bool).tril(p)
        kv = []
        for i in range(24):
            b = f"tfmr.h.{i}."

            def linear(u, key, b=b):
                return torch.addmm(s[b + key + ".bias"], u, s[b + key + ".weight"])

            def norm(u, key, b=b):
                return F.layer_norm(
                    u, (1024,), s[b + key + ".weight"], s[b + key + ".bias"]
                )

            q, k, v = [
                u.view(1, n, 16, 64).transpose(1, 2)
                for u in linear(norm(x, "ln_1"), "attn.c_attn").chunk(3, -1)
            ]
            if old:
                k, v = [torch.cat((a, c), 2) for a, c in zip(old[i], (k, v))]
            kv.append((k, v))
            d = F.scaled_dot_product_attention(q, k, v, attn_mask=mask)
            x = x + linear(d.transpose(1, 2).reshape(n, 1024), "attn.c_proj")
            h = F.gelu(linear(norm(x, "ln_2"), "mlp.c_fc"), approximate="tanh")
            x = x + linear(h, "mlp.c_proj")
        return kv, h, x

    start = time.time()
    sp = F.linear(
        torch.tensor([z["speaker"]]),
        s["cond_enc.spkr_enc.weight"],
        s["cond_enc.spkr_enc.bias"],
    )
    emb = s["speech_emb.weight"]
    prefix = forward(torch.cat((sp, emb[z["prompt"]])))[0]
    for i in data["splits"]["eval"] + data["splits"]["A"]:
        for rev in [False, True] if i in data["splits"]["eval"] else [False]:
            txt = z["text"][str(i)]
            ctx = forward(s["text_emb.weight"][txt[::-1] if rev else txt], prefix)[0]
            for g in "ab":
                key = g + str(i)
                t = z["speech"][key]
                _, h, x = forward(emb[[6561] + t], ctx)
                save_file(
                    {"h": h, "x": x, "y": torch.tensor(t + [6562])},
                    cache / (key + ("_rev" if rev else "") + ".safetensors"),
                )
            print(i, rev, round(time.time() - start, 1), flush=True)


if __name__ == "__main__":
    extract()
