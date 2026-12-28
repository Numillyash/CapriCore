// SPDX-License-Identifier: GPL-3.0-only
// Only fixed, short effect WAVs may reach the renderer. The reference stays private.
import { lstatSync, realpathSync, readFileSync } from 'node:fs';
import path from 'node:path';
import config from './bill-cipher.visuals.json' with { type: 'json' };

export const billEffects = ['rift', 'wake', ...Object.keys(config.glitch.variants)];
export function localBillEffect(root, id) {
  if (!billEffects.includes(id)) return null;
  try {
    const file = path.resolve(root, 'data/voices/bill-cipher/effects', id + '.wav');
    const info = lstatSync(file);
    if (!info.isFile() || info.nlink !== 1 || info.size < 44 || info.size > 44 + 48000 * 4 ||
        realpathSync(file) !== path.join(realpathSync(root), 'data/voices/bill-cipher/effects', id + '.wav'))
      return null;
    const bytes = readFileSync(file);
    if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE' ||
        bytes.readUInt32LE(24) !== 24000 || bytes.readUInt16LE(22) !== 1 ||
        bytes.readUInt16LE(20) !== 1 || bytes.readUInt16LE(34) !== 16) return null;
    return file;
  } catch { return null; }
}
