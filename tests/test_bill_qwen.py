# SPDX-License-Identifier: GPL-3.0-only
"""Run from the project root using the Qwen environment. No private data needed."""
import importlib.util
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from integrations.voice_runtime import bill
from integrations.voice_runtime.catalog import selected_voice
from integrations.voice_runtime.qwen_provision import RUSSIAN_QWEN_ID


class BillVoiceTests(unittest.TestCase):
    def test_isolated_selection(self):
        def choose(language='ru', character='bill-cipher', **options):
            return selected_voice(language, character_id=character, bill_qwen=True, **options)
        self.assertEqual(choose()['id'], RUSSIAN_QWEN_ID)
        self.assertEqual(selected_voice('ru', character_id='bill-cipher')['id'], 'chatterbox-multilingual-v3')
        self.assertRaises(ValueError, choose, 'en')
        self.assertRaises(ValueError, choose, character='capri')
        self.assertRaises(ValueError, choose, character='johnny')
        self.assertRaises(ValueError, choose, stock_voice=True)
        self.assertRaises(ValueError, choose, validate_turbo=True)

    def test_reject_changed_adapter(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'adapter.safetensors'
            path.write_bytes(b'wrong')
            self.assertRaises(ValueError, bill.checked_bytes, path, bill.specification()['adapterSha256'], 16000000)

    @unittest.skipUnless(importlib.util.find_spec('torch'), 'needs PyTorch')
    def test_train41_residual(self):
        import torch
        from torch import nn
        talker = nn.Module()
        talker.model = nn.Module()
        talker.model.layers = nn.ModuleList(nn.Module() for _ in range(7))
        weights = {}
        for i, layer in enumerate(talker.model.layers):
            layer.self_attn = nn.Module()
            for name in ('q_proj', 'v_proj', 'o_proj'):
                setattr(layer.self_attn, name, nn.Linear(3, 2, bias=False))
                if i:
                    key = f'layers.{i}.self_attn.{name}'
                    weights[key + '.a'] = torch.ones(8, 3)
                    weights[key + '.b'] = torch.ones(2, 8)
        last = talker.model.layers[-1].self_attn
        x = torch.ones(1, 3)
        base = last.o_proj(x)
        self.assertRaises(ValueError, bill.attach, talker, dict(weights, unexpected=x))
        self.assertIsInstance(last.o_proj, nn.Linear)
        bill.attach(talker, weights)
        self.assertIsInstance(talker.model.layers[0].self_attn.q_proj, nn.Linear)
        torch.testing.assert_close(last.o_proj(x), base + 48)

    @unittest.skipUnless(importlib.util.find_spec('scipy'), 'needs SciPy')
    def test_effects(self):
        import numpy as np
        from integrations.voice_runtime.bill_effects import process
        y = .2 * np.sin(2*np.pi*210*np.arange(12001)/24000)
        result = process(y)
        self.assertEqual(y.shape, result.shape)
        self.assertTrue(np.isfinite(result).all())
        self.assertTrue(.01 < abs(result).max() < .95)
        self.assertFalse(np.allclose(y, result))
        np.testing.assert_array_equal(result, process(y))
        np.testing.assert_array_equal(process(y*0), y*0)
        self.assertRaises(ValueError, process, [float('nan')])
        def cancel():
            raise InterruptedError()
        self.assertRaises(InterruptedError, process, y, cancel)

    def test_install_failure_keeps_legacy(self):
        path = bill.ROOT / 'tools/setup/install-bill-voice.py'
        spec = importlib.util.spec_from_file_location('install_bill_voice', path)
        installer = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(installer)
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            installer.TARGET = root / 'qwen-a-v54'
            legacy = root / 'ru'
            legacy.mkdir()
            (legacy / 'reference.wav').write_bytes(b'legacy')
            with patch.object(installer, 'private_assets', return_value={'adapter.safetensors': b'test'}), \
                    patch.object(installer, 'ensure_base'), patch.object(installer, 'runtime'), \
                    patch.object(installer.subprocess, 'run', side_effect=RuntimeError('synthesis failed')):
                self.assertRaises(RuntimeError, installer.install, root)
            self.assertEqual(list(root.iterdir()), [legacy])
            self.assertEqual((legacy / 'reference.wav').read_bytes(), b'legacy')
