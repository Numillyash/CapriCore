// SPDX-License-Identifier: GPL-3.0-only
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { BillVoice } from '../../apps/desktop/bill-voice.mjs';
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
    out.writeInt16LE(Math.round(pcm[i] * 32767), 44 + 2 * i);
  }
  if (!(peak > .001 && peak <= 1)) throw Error('Silent or invalid audio');
  writeFileSync(join(folder, name + '.wav'), out);
  console.log('PASS', name, (pcm.length / rate).toFixed(2), 's');
}

const cues = ['rift', 'wake', ...Object.keys(config.glitch.variants)];
const effects = new Float32Array(rate * cues.length);
for (const [index, cue] of cues.entries()) effects.set(billCueSamples(cue, rate), index * rate);
console.log('Effects, one per second:', cues.join(', '));
wav('effects', effects);
if (process.platform !== 'win32') {
  console.log('SKIP Windows SAPI (requires Windows)');
} else {
  const voice = new BillVoice();
  for (const [language, text] of [
    ['ru', 'Привет, смертный! Угадаешь, кто теперь живёт в твоём компьютере?'],
    ['en', 'Hello, mortal! Guess who lives in your computer now?'],
  ]) {
    try {
      const adapter = voice.forLanguage(language);
      await adapter.prepare();
      const response = await adapter.synthesize({ text });
      wav('bill-' + language, new Float32Array(await response.arrayBuffer()));
    } catch (error) {
      console.error('FAIL', language, error.message);
      process.exitCode = 1;
    }
  }
}
