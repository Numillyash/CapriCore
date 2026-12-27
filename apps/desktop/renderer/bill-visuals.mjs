// SPDX-License-Identifier: GPL-3.0-only
import config from '../bill-cipher.visuals.json' with { type: 'json' };
import { billEye } from '../bill-layout.mjs';
import { signalRandom } from './presence-model.mjs';

export const billGlitchTiming = {
  duration: config.glitch.enabled ? Math.min(1200, Math.max(0, Number(config.glitch.durationMs) || 0)) : 0,
  step: Math.min(200, Math.max(40, Number(config.glitch.stepMs) || 56)),
};

// Advance once per burst, never once per rendered frame.
export function billGlitchSequence() {
  const variants = config.glitch.variants.filter(name =>
    ['fracture', 'static', 'echo', 'pixels', 'melt'].includes(name));
  let index = 0;
  return () => variants.length ? variants[index++ % variants.length] : 'fracture';
}

export function billGlitchMood(mood, variant) {
  return mood && config.glitch.enabled && variant === 'fracture' ? config.glitch.fractureEye : mood;
}

// Coordinates are relative to the painted eye, after the pose's own rotation.
export function drawBillLid(ctx, id, mood) {
  if (!mood.lid && !mood.lower) return;
  const inverted = id === 'pose-ceiling-upside-down';
  const w = id.startsWith('pose-dock-') ? 90 : inverted ? 91 : id === 'pose-sit-edge' ? 84 : 96;
  const h = inverted ? 61 : id === 'pose-sit-floor' ? 66 : 74;
  ctx.save();
  if (inverted) ctx.rotate(Math.PI);
  ctx.beginPath();
  ctx.moveTo(-w, 0);
  ctx.bezierCurveTo(-w * .56, -h * 1.34, w * .56, -h * 1.34, w, 0);
  ctx.bezierCurveTo(w * .56, h * 1.34, -w * .56, h * 1.34, -w, 0);
  ctx.strokeStyle = '#100f09';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.clip();
  ctx.beginPath();
  if (mood.lower) {
    ctx.moveTo(-w, h);
    ctx.quadraticCurveTo(0, (2 * mood.lower - 1) * h, w, h);
    ctx.lineTo(w, h * 1.2);
    ctx.lineTo(-w, h * 1.2);
  } else {
    const [left, middle, right] = mood.lid;
    ctx.moveTo(-w, left * h);
    if (mood.sharp) {
      ctx.lineTo(0, middle * h);
      ctx.lineTo(w, right * h);
    } else ctx.quadraticCurveTo(0, middle * h, w, right * h);
    ctx.lineTo(w, -h * 1.2);
    ctx.lineTo(-w, -h * 1.2);
  }
  ctx.fillStyle = '#fbf852';
  ctx.fill();
  ctx.strokeStyle = '#100f09';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.restore();
}

let pixelBuffer;
function distort(ctx, image, variant, power, random, g) {
  ctx.globalAlpha = power;
  if (variant === 'echo') {
    ctx.globalAlpha *= 0.55;
    for (const sign of [-1, 1]) {
      ctx.filter = 'hue-rotate(' + sign * 118 + 'deg) saturate(3)';
      ctx.drawImage(image, sign * g.echoShift * power, sign * 0.025, 1, 1);
    }
  } else if (variant === 'pixels') {
    const grid = Math.min(96, Math.max(12, g.pixelGrid));
    pixelBuffer ??= document.createElement('canvas');
    if (pixelBuffer.width !== grid) pixelBuffer.width = pixelBuffer.height = grid;
    const small = pixelBuffer.getContext('2d');
    small.clearRect(0, 0, grid, grid);
    small.drawImage(image, 0, 0, grid, grid);
    ctx.imageSmoothingEnabled = false;
    ctx.filter = 'hue-rotate(-72deg) brightness(0.7) saturate(7)';
    for (let y = 0; y < grid; y++)
      ctx.drawImage(pixelBuffer, 0, y, grid, 1, Math.round((random() - .5) * 4) / grid, y / grid, 1, 1 / grid);
  } else if (variant === 'melt') {
    const n = Math.min(72, Math.max(8, g.columns));
    const size = image.naturalWidth;
    for (let i = 0; i < n; i++) {
      const length = random() ** 2 * g.meltDepth * power;
      ctx.drawImage(image, i * size / n, .665 * size, size / n, .085 * size,
        i / n, .665, 1 / n, .085 + length);
    }
  } else {
    ctx.filter = 'grayscale(1) contrast(2)';
    const size = image.naturalWidth;
    for (let i = 0; i < 48; i++) {
      const y = i / 48, offset = (random() - .5) * g.shift * power;
      ctx.globalAlpha = power * (.45 + .55 * random());
      ctx.drawImage(image, 0, y * size, size, size / 48, offset, y, 1, 1 / 48);
    }
  }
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
export function billFracture(ctx, image, { strength, seed, variant = 'fracture' }, reduced = false) {
  const g = config.glitch;
  if (!g.enabled || reduced || !(strength > 0.04)) return;
  const random = signalRandom(seed);
  const power = Math.min(1, strength);
  ctx.save();
  if (variant !== 'fracture') {
    distort(ctx, image, variant, power, random, g);
    ctx.restore();
    return;
  }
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
  if (!reduced && interference.strength > 0.04) mood = billGlitchMood(mood, interference.variant);
  const f = billFeatures(id, eye, mood);
  ctx.save();
  ctx.translate(rect.x, rect.y);
  ctx.scale(rect.width, rect.height);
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
  drawBillLid(ctx, id, mood);
  ctx.restore();
  billFracture(ctx, image, interference, reduced);
  ctx.restore();
}
