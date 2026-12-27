// SPDX-License-Identifier: GPL-3.0-only
import config from '../bill-cipher.visuals.json' with { type: 'json' };
import { billEye } from '../bill-layout.mjs';
import { signalRandom } from './presence-model.mjs';

export const billGlitchTiming = {
  duration: Math.min(1200, Math.max(0, Number(config.glitch.durationMs) || 0)),
  step: Math.min(200, Math.max(40, Number(config.glitch.stepMs) || 56)),
};

export function billBodyFilter(mood) {
  return mood?.hue ? 'hue-rotate(' + mood.hue + 'deg) brightness(' +
    (mood.brightness ?? 1) + ') saturate(' + (mood.saturation ?? 1) + ')' : '';
}

// Use the existing face channel so a temporary reaction follows a detach/return.
export function billTouch(tone, now) {
  const expression = Object.hasOwn(config.touch, tone) && config.touch[tone];
  if (!Object.hasOwn(config.expressions, expression)) return null;
  return { expression, until: now + Math.min(5000, config.touch.durationMs) };
}

export function billMood(id, expression, motion, sleeping) {
  if (sleeping || id === 'pose-sleep') return null;
  const name = Object.hasOwn(config.expressions, expression)
    ? config.expressions[expression] : config.motion[motion];
  return config.emotions[name] ?? config.emotions.neutral;
}

export function billFeatures(id, eye, mood) {
  const width = id.startsWith('pose-dock-') ? 172 : 124;
  const height = id === 'pose-ceiling-upside-down' ? 108 : 112;
  const pupilHeight = height * mood.height * (1 - 0.28 * Math.abs(eye.v) - 0.18 * eye.u ** 2);
  return {
    width, height, pupilHeight, dx: eye.u * 37.5, dy: eye.v * height * 0.18,
    color: mood.eye ?? (id === 'pose-sit-edge' ? '#00e9fa' : '#fafafa'),
    tilt: mood.tilt ?? 0,
  };
}

// Draw in normalized sprite space. The existing screen schedule owns timing and intensity.
export function billFracture(ctx, image, { strength, seed }, reduced = false) {
  const g = config.glitch;
  if (!g.enabled || reduced || !(strength > 0.04)) return;
  const random = signalRandom(seed);
  const power = Math.min(1, strength);
  ctx.save();
  for (let i = 0; i < Math.min(12, g.slices); i++) {
    const y = 0.18 + random() * 0.64;
    const h = 0.009 + random() * 0.044;
    const offset = (i % 2 ? 1 : -1) * (0.35 + random() * 0.65) * power * g.shift;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0.1, y + h);
    ctx.lineTo(0.9, y - 0.055);
    ctx.lineTo(0.9, y + h);
    ctx.lineTo(0.1, y + h * 2);
    ctx.clip();
    ctx.globalAlpha = power;
    if (i % 2) ctx.filter = 'invert(' + g.invert + ')';
    ctx.drawImage(image, offset, 0, 1, 1);
    ctx.restore();
  }
  ctx.globalAlpha = power;
  for (let i = 0; i < Math.min(16, g.triangles); i++) {
    const x = 0.5 + (i % 2 ? 1 : -1) * (0.14 + random() * 0.22);
    const y = 0.18 + random() * 0.63;
    const r = 0.01 + random() * 0.025;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y + r * 0.75);
    ctx.lineTo(x - r, y + r * 0.75);
    ctx.closePath();
    ctx.lineWidth = 0.004;
    ctx.strokeStyle = g.colors[i % g.colors.length];
    ctx.stroke();
  }
  ctx.restore();
}

export function drawBillPortrait(ctx, image, rect, id, mood, interference, reduced) {
  if (!mood || !image.complete || !image.naturalWidth || !rect.width || !rect.height) return;
  const eye = billEye(id, { x: 0, y: 0, scale: 1 }, { x: 0, y: 0 }, { x: 0.5, y: 0.5 });
  if (!eye) return;
  const f = billFeatures(id, eye, mood);
  ctx.save();
  ctx.translate(rect.x, rect.y);
  ctx.scale(rect.width, rect.height);
  if (mood.hue) {
    ctx.save();
    ctx.filter = billBodyFilter(mood);
    ctx.drawImage(image, 0, 0, 1, 1);
    ctx.restore();
  }
  ctx.save();
  ctx.scale(1 / 1254, 1 / 1254);
  ctx.translate(eye.x, eye.y);
  ctx.rotate(eye.angle * Math.PI / 180);
  ctx.beginPath();
  ctx.ellipse(0, 0, f.width / 2, f.height / 2, 0, 0, 2 * Math.PI);
  ctx.fillStyle = f.color;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(f.dx, f.dy, mood.width / 2, f.pupilHeight / 2, f.tilt * Math.PI / 180, 0, 2 * Math.PI);
  ctx.fillStyle = mood.pupil;
  ctx.fill();
  ctx.restore();
  billFracture(ctx, image, interference, reduced);
  ctx.restore();
}
