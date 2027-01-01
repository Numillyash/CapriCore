# SPDX-License-Identifier: GPL-3.0-only
"""Isolated Train41 A adapter. Never load a Capri or Johnny prompt for Bill."""
import hashlib
import json
from pathlib import Path

from integrations.model_download import _regular_path

ROOT = Path(__file__).resolve().parents[2]
PROFILE_DIR = 'data/voices/bill-cipher/qwen-a-v54'


def specification():
    return json.loads((ROOT / 'config/bill-voice-v54.json').read_text(encoding='utf-8'))


def checked_bytes(path, expected, limit):
    _regular_path(path)
    stat = path.stat()
    if stat.st_nlink != 1 or not 0 < stat.st_size <= limit:
        raise ValueError('Invalid Bill voice asset')
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != expected:
        raise ValueError('Bill voice asset checksum mismatch')
    return raw


def verified_profile(folder):
    spec = specification()
    path = folder / 'voice-profile.json'
    _regular_path(path)
    if path.stat().st_size > 4096 or json.loads(path.read_text(encoding='utf-8')) != spec:
        raise ValueError('Wrong Bill Qwen profile')
    return spec


def load_assets(root, folder):
    import io
    import soundfile as sf
    from safetensors.torch import load
    from .qwen_provision import specification as qwen_spec, verify_files

    profile = verified_profile(folder)
    base = qwen_spec(root, russian=True)
    if base['revision'] != profile['baseRevision']:
        raise ValueError('Bill Train41 needs the pinned Qwen RU revision')
    ref = profile['references']['neutral']
    wav = checked_bytes(folder / 'reference.wav', ref['sha256'], 6000000)
    audio, rate = sf.read(io.BytesIO(wav), dtype='float32')
    if audio.ndim != 1 or rate != 24000 or not 0 < len(audio) <= rate * 30:
        raise ValueError('Invalid Bill reference')
    weights = load(checked_bytes(folder / 'adapter.safetensors', profile['adapterSha256'], 16000000))
    return verify_files(root, base), (audio, rate), weights


def attach(talker, weights):
    """Match Train41 Residual.forward including its FP32 residual and alpha/rank."""
    import torch
    from torch import nn
    from torch.nn import functional as F

    class Residual(nn.Module):
        def __init__(self, base, a, b):
            super().__init__()
            self.base = base
            self.register_buffer('a', a.to(device=base.weight.device, dtype=torch.float32))
            self.register_buffer('b', b.to(device=base.weight.device, dtype=torch.float32))

        @property
        def weight(self):
            return self.base.weight

        def forward(self, x):
            return self.base(x) + (2 * F.linear(F.linear(x.float(), self.a), self.b)).to(x.dtype)

    layers = talker.model.layers
    if len(layers) < 6:
        raise ValueError('Unsupported Bill Qwen talker')
    expected = {}
    replacements = []
    for i in range(len(layers) - 6, len(layers)):
        attention = layers[i].self_attn
        for name in ('q_proj', 'v_proj', 'o_proj'):
            key = f'layers.{i}.self_attn.{name}'
            base = getattr(attention, name)
            expected[key + '.a'] = (8, base.in_features)
            expected[key + '.b'] = (base.out_features, 8)
            replacements.append((attention, name, key, base))
    if weights.keys() != expected.keys() or any(
        tuple(weights[k].shape) != shape or not weights[k].is_floating_point()
        or not torch.isfinite(weights[k]).all() for k, shape in expected.items()
    ):
        raise ValueError('Invalid Train41 Qwen A tensor set')
    for attention, name, key, base in replacements:
        setattr(attention, name, Residual(base, weights[key + '.a'], weights[key + '.b']).eval())
