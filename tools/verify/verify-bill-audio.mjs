// SPDX-License-Identifier: GPL-3.0-only
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { billProfile } from '../../packages/characters/src/voice-binding.mjs';
import { localBillEffect } from '../../apps/desktop/bill-voice.mjs';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { billCueSamples } from '../../apps/desktop/renderer/avatar-teleport-sound.mjs';
import config from '../../apps/desktop/bill-cipher.visuals.json' with { type: 'json' };

const rate = 24000;
const root = resolve(import.meta.dirname, '../../.runtime/bill-audio');
mkdirSync(root, { recursive: true });
const folder = mkdtempSync(join(root, 'run-'));
console.log('Bill audio:', folder);
function wav(name, pcm) {
  const out = Buffer.alloc(44 + pcm.length * 2);
  out.write('RIFF');
  out.writeUInt32LE(out.length - 8, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(out.length - 44, 40);
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    peak = Math.max(peak, Math.abs(pcm[i]));
    out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm[i])) * 32767), 44 + 2 * i);
  }
  if (!(peak > .001 && Number.isFinite(peak))) throw Error('Silent or invalid audio');
  writeFileSync(join(folder, name + '.wav'), out);
  console.log('PASS', name, (pcm.length / rate).toFixed(2), 's');
}

const project = resolve(import.meta.dirname, '../..');
for (const name of ['rift', 'wake', ...Object.keys(config.glitch.variants)]) {
  const local = localBillEffect(project, name);
  if (local) {
    writeFileSync(join(folder, name + '.wav'), readFileSync(local));
    console.log('LOCAL', name);
  } else wav('synthetic-' + name, billCueSamples(name, rate));
}
const python = join(project, '.runtime/voice-training-venv/Scripts/python.exe');
const spec = JSON.parse(readFileSync(join(project, 'config/multilingual-runtime.json'))).tts;
const missing = spec.files.filter(({ file, bytes }) =>
  statSync(join(project, spec.directory, file), { throwIfNoEntry: false })?.size !== bytes);
console.log('Chatterbox Multilingual v3:', missing.length ? 'missing ' + missing.length + ' files' : 'OK');
console.log('Voice Python:', existsSync(python) ? 'OK' : 'missing');
let profile;
try { profile = billProfile(project); }
catch (error) { console.log('Reference unavailable:', error.message); }
if (profile) console.log('PASS Bill reference');
if (!profile || missing.length || !existsSync(python)) {
  console.log('SKIP synthesis — install the multilingual voice and import a reference.');
  process.exitCode = 1;
} else {
  console.log('Synthesizing locally on CPU...');
  execFileSync(python, ['-c', `
import sys
from integrations.voice_runtime.model import settings
from integrations.voice_runtime.multilingual import VoicePool
pool = VoicePool(settings())
pcm, rate = pool.generate('Привет, смертный! Угадаешь, кто теперь живёт в твоём компьютере?', language='ru')
assert rate == 24000
open(sys.argv[1], 'wb').write(pcm)
`, join(folder, 'preview.f32')], {
    cwd: project, stdio: 'inherit', env: { ...process.env, PYTHONUTF8: '1',
      CAPRI_VOICE_COMPUTE_DEVICE: 'cpu', CAPRI_TTS_CHARACTER: 'bill-cipher',
      CAPRI_BILL_REFERENCE: profile.references.neutral.sha256 },
  });
  const audio = readFileSync(join(folder, 'preview.f32'));
  wav('bill-ru', new Float32Array(audio.buffer, audio.byteOffset, audio.length / 4));
}
