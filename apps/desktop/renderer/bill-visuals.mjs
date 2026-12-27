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
    ['fracture', 'static', 'echo', 'pixels', 'crumble'].includes(name));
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
    ctx.quadraticCurveTo(0, middle * h, w, right * h);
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

// Reuse a single pose per renderer. The detached window reuses its image element
// when changing poses, so key the cache by the loaded URL as well.
let cachedRage;
export function billRageArt(image, mood, eye) {
  if (!mood?.body || !image.complete || !image.naturalWidth) return null;
  const url = image.currentSrc || image.src;
  if (cachedRage?.image === image && cachedRage.url === url && cachedRage.mood === mood)
    return cachedRage.canvas;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 628;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  let frame;
  try {
    frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch (error) {
    if (error.name !== 'SecurityError') throw error;
    cachedRage = { image, url, mood, canvas: null };
    return null;
  }
  const pixels = frame.data;
  const [red, green, blue] = mood.body;
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue;
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    if (b > r + 20 && g > r + 10) {
      const x = (i / 4 % canvas.width) * 1254 / canvas.width;
      const y = Math.floor(i / 4 / canvas.width) * 1254 / canvas.height;
      if (Math.hypot(x - eye.x, y - eye.y) > 110) continue;
    }
    // Map ink to ivory and the yellow brickwork to scarlet, retaining its shading.
    const ink = Math.max(0, 1 - Math.max(r, g, b) / 160);
    const gold = Math.min(1, Math.max(0, (Math.min(r, g) - b) / 56));
    const shade = gold * (.6 * g + .4 * r) / 250;
    const white = 247 * ink;
    pixels[i] = white + red * shade + 39 * (1 - gold);
    pixels[i + 1] = white + green * shade + 8 * (1 - gold);
    pixels[i + 2] = white + blue * shade + 21 * (1 - gold);
  }
  ctx.putImageData(frame, 0, 0);
  cachedRage = { image, url, mood, canvas };
  return canvas;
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
  } else if (variant === 'crumble') {
    // Break the silhouette into angular chips. Only paint on the effects layer.
    for (let i = 0; i < Math.min(80, g.shards); i++) {
      const side = i % 2 ? 1 : -1;
      const y = .32 + random() * .42;
      const x = .5 + side * (.025 + .44 * (y - .32)) * (.5 + random() * .55);
      const r = .012 + random() * .033;
      const distance = g.spread * power * (.22 + random() * .78);
      ctx.save();
      ctx.translate(x, y);
      const angle = random() * 6.28;
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(-r, r * .8);
      ctx.lineTo(r * .75, -r);
      ctx.lineTo(r, r * .4);
      ctx.closePath();
      ctx.fillStyle = '#1b121f';
      ctx.fill();
      ctx.rotate(-angle);
      ctx.translate(side * distance, (random() - .45) * distance);
      ctx.rotate(angle + side * distance * 10);
      ctx.beginPath();
      ctx.moveTo(-r, r * .8);
      ctx.lineTo(r * .75, -r);
      ctx.lineTo(r, r * .4);
      ctx.closePath();
      ctx.fillStyle = i % 4 ? g.colors[0] : '#fffad6';
      ctx.fill();
      ctx.restore();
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
  const rage = billRageArt(image, mood, eye);
  if (rage) ctx.drawImage(rage, 0, 0, 1, 1);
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
