// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';

// Work on decoded BGRA only. The installed archive and its signed hashes stay intact.
const cache = new Map();
const clamp = x => Math.max(0, Math.min(1, x));
const offsets = [8, -8, 8 * 1254, -8 * 1254, 6 * 1254 + 6, 6 * 1254 - 6, -6 * 1254 + 6, -6 * 1254 - 6];

export function billSprite(nativeImage, bytes, pathname) {
  const id = /\/sprite-([a-z-]+)\.png$/.exec(pathname)?.[1];
  if (!id || bytes.length < 24 || bytes.readUInt32BE(16) !== 1254 || bytes.readUInt32BE(20) !== 1254)
    return bytes;
  const key = id + createHash('sha256').update(bytes).digest('hex');
  if (cache.has(key)) return cache.get(key);
  const image = nativeImage.createFromBuffer(bytes);
  const data = image.toBitmap();
  if (data.length !== 1254 * 1254 * 4) return bytes;
  const src = Buffer.from(data);
  const range = id === 'pose-sleep' ? 21 : 17;
  const strength = id === 'pose-ceiling-upside-down' ? 0.45 : 1;
  // Compare with nearby yellow fill in eight directions, including tilted poses.
  for (let k = 0; k < data.length; k += 4) {
    const red = src[k + 2], green = src[k + 1];
    if (red < 226 || green < 188 || green > 246 || src[k] > 149 || src[k + 3] < 245) continue;
    let light = 0;
    for (const offset of offsets) {
      const o = k + offset * 4;
      if (src[o + 2] > 235 && src[o] < 175 && src[o + 3] > 245)
        light = Math.max(light, src[o + 1]);
    }
    const mask = strength * clamp((light - green - 5) / range) *
      clamp((red - green - 5) / 16) * clamp((red - 226) / 19);
    data[k] -= Math.round(5 * mask);
    data[k + 1] -= Math.round(31 * mask);
    data[k + 2] -= Math.round(17 * mask);
  }
  const png = nativeImage.createFromBitmap(data, { width: 1254, height: 1254, scaleFactor: 1 }).toPNG();
  if (!png.length) return bytes;
  if (cache.size >= 9) cache.delete(cache.keys().next().value);
  cache.set(key, png);
  return png;
}
