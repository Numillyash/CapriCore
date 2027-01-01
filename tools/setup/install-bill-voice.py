# SPDX-License-Identifier: GPL-3.0-only
"""Install the private Train41 A voice into a Windows CapriCore checkout."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from integrations.model_download import _regular_path
from integrations.voice_runtime import bill, qwen_provision as qwen

TARGET = ROOT / bill.PROFILE_DIR
CUDA = ROOT / '.runtime/qwen-tts-cuda-venv'


def ensure_base(dataset, check_only):
    spec = qwen.specification(ROOT, russian=True)
    revision = spec['revision']
    if revision != bill.specification()['baseRevision']:
        raise ValueError('Qwen revision differs from Train41')
    target = ROOT / spec['directory']
    _regular_path(target / 'config.json')
    if target.exists() or check_only:
        return qwen.verify_files(ROOT, spec)
    for folder in (dataset / 'Qwen15' / revision, dataset / 'Train41/weights/qwen' / revision,
                   dataset.parent / 'CapriCore-Bill' / spec['directory']):
        if not folder.is_dir():
            continue
        try:
            qwen.verify_files(folder, dict(spec, directory='.'))
        except (ValueError, OSError):
            continue
        print('Copying verified local Qwen RU base to', target, flush=True)
        target.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=target.parent) as temp:
            stage = Path(temp) / 'base'
            for item in spec['files']:
                dest = stage / item['file']
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(folder / item['file'], dest)
            qwen.verify_files(stage, dict(spec, directory='.'))
            stage.rename(target)
        return target
    raise FileNotFoundError(f'No verified Qwen RU base at {target} or in {dataset} for {revision}')


def private_assets(dataset, installed):
    spec = bill.specification()
    run = dataset / 'Train41/abc70dc5'
    adapter = TARGET / spec['adapter'] if installed else run / 'results/qwen/A/best.safetensors'
    ref = TARGET / 'reference.wav' if installed else run / 'source/b/8.wav'
    if installed:
        bill.verified_profile(TARGET)
    return {
        spec['adapter']: bill.checked_bytes(adapter, spec['adapterSha256'], 16000000),
        'reference.wav': bill.checked_bytes(ref, spec['references']['neutral']['sha256'], 6000000),
        'voice-profile.json': json.dumps(spec, indent=2).encode('utf-8'),
    }


def runtime(check_only):
    receipt = CUDA / 'cuda-ready.json'
    python = CUDA / 'Scripts/python.exe'
    _regular_path(receipt)
    _regular_path(python)
    if not check_only and not (python.is_file() and receipt.is_file()):
        print('Preparing CapriCore Qwen CUDA runtime. Dependencies may be downloaded.', flush=True)
        subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy',
                        'Bypass', '-File', str(ROOT / 'tools/setup/setup-qwen-tts.ps1'),
                        '-Russian', '-Cuda'], cwd=ROOT, check=True)
    info = json.loads(receipt.read_text(encoding='utf-8-sig'))
    if not python.is_file() or info.get('schemaVersion') != 1 or info.get('backend') != 'cu128':
        raise ValueError('Repair the Qwen CUDA environment with tools/setup/setup-qwen-tts.ps1 -Russian -Cuda')
    return python


def smoke(folder):
    import numpy as np
    from integrations.voice_runtime.multilingual import VoicePool
    folder = folder.absolute()
    if folder != TARGET and (folder.parent.parent != TARGET.parent or folder.name != 'pack'):
        raise ValueError('Unexpected staging folder')
    bill.verified_profile(folder)
    voice = VoicePool(dict(profilePath=folder, characterId='bill-cipher', billQwen=True,
                           computeDevice='cuda:0', qwenGpuAutomatic=True, maxSpeechTokens=480, cpuThreads=2))
    start = time.monotonic()
    pcm, rate = voice.generate('Так, так, так! И кто у нас здесь?', language='ru')
    samples = np.frombuffer(pcm, dtype='<f4')
    if (voice.kind != 'qwen3-tts-ru-lora' or not voice.voice.bill or rate != 24000 or
            not rate / 3 <= samples.size <= rate * 20 or not np.isfinite(samples).all() or
            not .005 < np.max(np.abs(samples)) < .95):
        raise RuntimeError('Bill speech check failed')
    print(f"Bill Qwen A v54, {voice.health()['computeDevice']}, "
          f"{len(samples)/rate:.2f} s of audio in {time.monotonic()-start:.1f} s", flush=True)


def install(dataset, check_only=False):
    _regular_path(TARGET / 'voice-profile.json')
    installed = TARGET.exists()
    print('[1/4] Checking Train41 A and reference', flush=True)
    files = private_assets(dataset, installed or check_only)
    print('[2/4] Checking Qwen 1.7B RU', flush=True)
    ensure_base(dataset, check_only)
    print('[3/4] Checking CUDA runtime', flush=True)
    python = runtime(check_only)
    if check_only:
        print('Installed files and runtime receipt verified. Synthesis skipped.')
        return
    print('[4/4] Offline synthesis check', flush=True)
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=TARGET.parent) as temp:
        folder = TARGET if installed else Path(temp) / 'pack'
        if not installed:
            folder.mkdir()
            for name, content in files.items():
                (folder / name).write_bytes(content)
        subprocess.run([str(python), '-I', '-B', '-X', 'utf8', '-u', str(Path(__file__).resolve()),
                        '--smoke', str(folder)], cwd=ROOT, check=True,
                       env=dict(os.environ, HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1',
                                HF_HUB_DISABLE_TELEMETRY='1'))
        if not installed:
            folder.rename(TARGET)
    print('Ready. Restart CapriCore with Bill Cipher and Russian speech.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dataset', type=Path, default=Path('M:/AI/BillDataset'))
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--check-only', action='store_true', help='Verify an existing installation without synthesis')
    group.add_argument('--smoke', type=Path, help=argparse.SUPPRESS)
    options = parser.parse_args()
    if options.smoke:
        smoke(options.smoke)
    else:
        install(options.dataset.absolute(), options.check_only)


if __name__ == '__main__':
    main()
