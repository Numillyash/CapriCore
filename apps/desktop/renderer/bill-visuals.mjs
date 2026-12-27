// SPDX-License-Identifier: GPL-3.0-only
import config from '../bill-cipher.visuals.json' with { type: 'json' };
import { billEye } from '../bill-layout.mjs';
import { paintCaneDance } from './bill-idle.mjs';
export { createBillIdle } from './bill-idle.mjs';
import { drawTransformation } from './bill-transformations.mjs';
import { signalRandom } from './presence-model.mjs';

const g = config.glitch;
export const billEffects = Object.entries(g.variants);
export const billStep = Math.max(32, Math.min(100, g.stepMs));

// Pick the category first so adding an effect does not change the short/long ratio.
export function billGlitchSequence(random = Math.random) {
  return (pose = 'neutral') => {
    const group = random() < g.longChance ? 'long' : 'short';
    const choices = billEffects.filter(([, effect]) =>
      effect.group === group && (!effect.poses || effect.poses.includes(pose)));
    const total = choices.reduce((sum, [, effect]) => sum + (effect.weight ?? 1), 0);
    let draw = random() * total;
    for (const [id, effect] of choices) {
      draw -= effect.weight ?? 1;
      if (draw < 0) return id;
    }
    return 'fracture';
  };
}

// One permutation rank per playback, shared by preview and live renderer.
const cascade = g.variants.cascade;
const orderCount = cascade.forms.reduce((count, _, i) => count * (i + 1), 1);
let previousOrder;
function cascadeOrder(order) {
  if (!Number.isInteger(order) || order < 0 || order >= orderCount) {
    order = Math.floor(Math.random() * (orderCount - Number(previousOrder !== undefined)));
    if (order >= previousOrder) order++;
  }
  previousOrder = order;
  return order;
}

function cascadeTimeline(rank) {
  const pool = [...cascade.forms];
  const ticks = [[0, 'base', 0]];
  let start = cascade.introFrames;
  while (pool.length) {
    const size = pool.length;
    const [form] = pool.splice(rank % size, 1);
    rank = Math.floor(rank / size);
    ticks.push([start, form.id, form.transition]);
    start += form.frames;
  }
  ticks.push([start, 'base', 5]);
  return ticks;
}

export function billBurst(variant, start, strength, pose, order) {
  const spec = g.variants[variant];
  if (!g.enabled || !spec?.durationMs || !(strength > 0) || !Number.isFinite(start) ||
      (spec.poses && !spec.poses.includes(pose))) return null;
  const burst = { variant, start, strength: Math.min(1, strength), pose, duration: spec.durationMs };
  if (variant === 'cascade') {
    burst.order = cascadeOrder(order);
    burst.ticks = cascadeTimeline(burst.order);
  }
  return burst;
}

export function billPreviewBurst(variant, start, strength, pose, order) {
  const burst = billBurst(variant, start, strength, pose, order);
  return burst && { ...burst, manual: true };
}

export function billFrame(burst, now, pose, reduced = false) {
  if (!burst || reduced || burst.pose !== pose) return null;
  const age = Math.max(0, now - burst.start);
  const progress = age / burst.duration;
  if (!(progress < 1)) return null;
  const long = g.variants[burst.variant].group === 'long';
  return {
    variant: burst.variant, pose, progress,
    ...(burst.ticks && { ticks: burst.ticks, tick: Math.floor(age / cascade.frameMs) }),
    seed: Math.floor(burst.start / billStep) + Math.floor(age / billStep),
    strength: burst.strength * (long || burst.variant === 'scan' ? 1 : 1 - progress),
  };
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

// Crop only the two bent arms of neutral.png while the procedural arms are visible.
const outline = [[0,0],[270,0],[270,135],[161,135],[191,191],[270,191],[270,270],
  [0,270],[0,191],[80,191],[110,135],[0,135]];
const mask = 'polygon(' + outline.map(([x, y]) => x / 2.7 + '% ' + y / 2.7 + '%').join(',') + ')';
const masked = new WeakMap();
export function billArmMask(sprite, on, pose = 'neutral') {
  // For posed art keep the two original arms and add four behind the body.
  on = on && !g.variants.arms.extraArms[pose];
  if (on && !masked.has(sprite)) {
    masked.set(sprite, sprite.style.clipPath);
    sprite.style.clipPath = mask;
  } else if (!on && masked.has(sprite)) {
    sprite.style.clipPath = masked.get(sprite);
    masked.delete(sprite);
  }
}

export function paintBillBase(ctx, image, rect, arms) {
  ctx.save();
  ctx.translate(rect.x, rect.y);
  ctx.scale(rect.width / 270, rect.height / 270);
  if (arms) {
    ctx.beginPath();
    for (const [x, y] of outline) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.clip();
  }
  ctx.drawImage(image, 0, 0, 270, 270);
  ctx.restore();
}

function drawArms(ctx, progress, power, pose) {
  const phase = g.variants.arms;
  const ms = progress * phase.durationMs;
  const ease = x => {
    const v = Math.max(0, Math.min(1, x));
    return v * v * (3 - 2 * v);
  };
  const end = phase.durationMs - ms;
  const open = ease(ms / phase.openMs) * ease(end / phase.closeMs);
  const fire = ease((ms - phase.openMs) / phase.igniteMs) * ease(end / phase.closeMs);
  ctx.scale(1 / 270, 1 / 270);
  // Keep the mask, arm motion and flames in the same character-local space.
  const layout = phase.extraArms[pose];
  if (layout?.flipY) {
    ctx.translate(0, 270);
    ctx.scale(1, -1);
  }
  ctx.beginPath();
  ctx.rect(0, 0, 270, 270);
  const [ax, ay, bx, by, cx, cy] = layout?.body ?? [136, 89, 80, 196, 192, 196];
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.lineTo(cx, cy);
  ctx.closePath();
  ctx.clip('evenodd');
  ctx.globalAlpha = open * Math.sqrt(power);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const sign of [-1, 1]) {
    for (const row of layout ? [-1, 1] : [-1, 0, 1]) {
      const top = row === -1, middle = row === 0;
      ctx.save();
      const [px, py] = layout?.pivot ?? [135, 154];
      ctx.translate(px, py);
      ctx.scale(sign, 1);
      const wave = Math.sin(ms / 245 + sign * .4 + (top ? 0 : 1.5));
      const hand = layout?.hands[(sign === 1 ? 2 : 0) + (top ? 0 : 1)];
      const reach = hand ? hand[0] - 30 : top ? 36 : middle ? 72 : 60;
      const x = 30 + reach * open;
      const y = hand ? row * 17 + (hand[1] - py - row * 17) * open + 3 * wave : middle ? 3 * wave : top ? -17 - 33 * open + 3 * wave : 18 + 34 * open + 4 * wave;
      ctx.beginPath();
      ctx.moveTo(layout ? 0 : 20, row * 17);
      const bend = layout && top && hand[1] >= py ? 0 : row * 23;
      ctx.quadraticCurveTo(x - (top ? 1 : 13), bend, x, y);
      if (top) {
        ctx.lineTo(x + 7, y - 2);
        ctx.moveTo(x, y);
        ctx.lineTo(x + 1, y - 5);
        ctx.moveTo(x, y);
        ctx.lineTo(x + 6, y + 1);
      } else if (middle) {
        for (const dy of [-5, 0, 5]) {
          ctx.moveTo(x, y);
          ctx.lineTo(x + (dy ? 5 : 8), y + dy);
        }
      } else {
        for (const dx of [-2, 4, 9]) {
          ctx.moveTo(x, y);
          ctx.lineTo(x + dx, y + (dx === 9 ? 2 : 7));
        }
      }
      ctx.shadowColor = '#ffe683';
      ctx.shadowBlur = 5;
      ctx.strokeStyle = '#ffec9990';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#09090b';
      ctx.stroke();
      if (top && fire > 0) {
        ctx.translate(x + 2, y - 8);
        const flicker = Math.sin(ms / 76 + sign);
        ctx.scale(.9 * fire, fire * (.91 + .09 * flicker));
        ctx.shadowColor = '#25d5ff';
        ctx.shadowBlur = 8;
        const flame = ctx.createLinearGradient(0, -40, 0, 0);
        flame.addColorStop(0, '#1c54fc');
        flame.addColorStop(.7, '#08c7ff');
        flame.addColorStop(1, '#88ffff');
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(-20, -2, -6, -18, -9, -24);
        ctx.lineTo(-5, -18);
        ctx.bezierCurveTo(-6, -30, 6 * flicker, -29, 4 * flicker, -42);
        ctx.bezierCurveTo(10, -29, 3, -23, 6, -21);
        ctx.lineTo(10, -26);
        ctx.bezierCurveTo(8, -18, 20, -3, 0, 0);
        ctx.fillStyle = flame;
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

let pixelBuffer;
function distort(ctx, image, variant, power, random, g, progress, pose) {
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
  } else if (variant === 'arms') {
    const arms = g.variants.arms;
    const edge = Math.max(0, 1 - Math.min(progress * arms.durationMs / arms.openMs,
      (1 - progress) * arms.durationMs / arms.closeMs));
    if (edge > 0) {
      ctx.save();
      distort(ctx, image, 'static', power * edge, random, g, progress);
      ctx.restore();
    }
    drawArms(ctx, progress, power, pose);
  } else if (variant === 'spectrum') {
    const hues = g.variants.spectrum.hues;
    const hue = hues[Math.min(hues.length - 1, Math.floor(progress * hues.length))];
    ctx.filter = 'hue-rotate(' + hue + 'deg) saturate(2)';
    ctx.globalAlpha = Math.min(1, power * 1.45) * Math.min(1, (1 - progress) * 7);
    ctx.drawImage(image, 0, 0, 1, 1);
    const size = image.naturalWidth;
    for (let i = 0; i < 4; i++) {
      const y = .37 + random() * .35;
      ctx.drawImage(image, 0, y * size, size, .022 * size,
        (i % 2 ? 1 : -1) * .037 * power, y, 1, .022);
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
export function billFracture(ctx, image, frame, reduced = false) {
  const { strength, seed, progress = 0, variant = 'fracture', pose = 'neutral' } = frame;
  const g = config.glitch;
  if (!g.enabled || reduced || !(strength > 0.04)) return;
  const random = signalRandom(seed);
  const power = Math.min(1, strength);
  ctx.save();
  if (['scan', 'cosmos', 'eyes', 'cascade'].includes(variant)) {
    try {
      return drawTransformation(ctx, image, frame, g.variants.arms.extraArms[pose]);
    } finally {
      ctx.restore();
    }
  }
  if (variant !== 'fracture') {
    distort(ctx, image, variant, power, random, g, progress, pose);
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
  if (rage) paintBillBase(ctx, rage, { x: 0, y: 0, width: 1, height: 1 }, interference.variant === 'arms' && !g.variants.arms.extraArms[id]);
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

// Composite before placement so a dock resize, CRT warp or music transform
// cannot move the pupil independently of the original eye.
export function billPortraitTexture() {
  const canvas = document.createElement('canvas');
  canvas.className = 'bill-portrait';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = canvas.height = 768;
  const rect = { x: 0, y: 0, width: canvas.width, height: canvas.height };
  const ctx = canvas.getContext('2d');
  let last;
  return (sprite, id, mood, frame, idleTime = null) => {
    if (!mood || !sprite.complete || !sprite.naturalWidth) return null;
    const key = sprite.src + '|' + id;
    if (idleTime === null && !frame && last?.key === key && last.mood === mood) return canvas;
    ctx.clearRect(0, 0, rect.width, rect.height);
    if (idleTime !== null) {
      paintCaneDance(ctx, sprite, idleTime, rect.width);
    } else {
      paintBillBase(ctx, sprite, rect, frame?.variant === 'arms' && !g.variants.arms.extraArms[id]);
      drawBillPortrait(ctx, sprite, rect, id, mood, frame ?? { strength: 0 }, false);
    }
    canvas.avatarTextureRevision = (canvas.avatarTextureRevision ?? 0) + 1;
    last = frame || idleTime !== null ? null : { key, mood };
    return canvas;
  };
}

// Opt-in is scoped to Bill. Keep all other system motion preferences intact.
const motionKey = 'capri.bill.allowReducedGlitches.v1';
export function billMotionAllowed(reduced) {
  if (!reduced) return true;
  try { return localStorage.getItem(motionKey) === '1'; }
  catch { return false; }
}

export function openBillPreview(image, language, { strength = 1, autoplay, onLayout, onPlay } = {}) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const ru = language?.startsWith('ru');
  const dialog = document.createElement('dialog');
  dialog.id = 'bill-preview';
  dialog.setAttribute('aria-label', ru ? 'Глитчи Билла' : 'Bill glitches');
  Object.assign(dialog.style, {
    background: '#101e2b', color: '#eafcff', border: '1px solid #65dfd7', padding: '12px',
    borderRadius: '12px', width: 'min(360px, 92vw)', maxHeight: '94vh', overflow: 'auto',
    margin: 'auto', pointerEvents: 'auto', appRegion: 'no-drag',
  });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  Object.assign(canvas.style, { width: 'min(100%, 41vh)', display: 'block', margin: 'auto' });
  const ctx = canvas.getContext('2d');
  const label = document.createElement('div');
  label.textContent = ru ? 'Глитчи Билла' : 'Bill glitches';
  const grid = document.createElement('div');
  Object.assign(grid.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' });
  dialog.append(label, canvas, grid);
  const preference = document.createElement('label');
  const allow = document.createElement('input');
  allow.type = 'checkbox';
  allow.checked = motion.matches && billMotionAllowed(true);
  preference.append(allow, document.createTextNode(ru
    ? ' Разрешить глитчи Билла при уменьшении движения в системе'
    : ' Allow Bill glitches when system motion is reduced'));
  preference.hidden = !motion.matches;
  dialog.append(preference);
  const refresh = () => {
    preference.hidden = !motion.matches;
    allow.checked = motion.matches && billMotionAllowed(true);
  };
  motion.addEventListener('change', refresh);
  allow.onchange = () => {
    try {
      if (allow.checked) localStorage.setItem(motionKey, '1');
      else localStorage.removeItem(motionKey);
    } catch {
      refresh();
      label.textContent = ru ? 'Не удалось сохранить выбор' : 'Could not save preference';
      return;
    }
    grid.children[Number(grid.dataset.effect ?? 1)].click();
  };
  const add = (name, action) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    Object.assign(button.style, {
      padding: '8px 3px', color: '#affff6', background: '#1e3946', fontSize: '13px',
      cursor: 'pointer', width: '100%', height: 'auto', position: 'static',
    });
    button.onclick = action;
    grid.append(button);
    return button;
  };
  let timer, slow = false;
  function paint(frame) {
    ctx.clearRect(0, 0, 512, 512);
    paintBillBase(ctx, image, { x: 0, y: 0, width: 512, height: 512 }, frame?.variant === 'arms');
    drawBillPortrait(ctx, image, { x: 0, y: 0, width: 512, height: 512 }, 'neutral',
      billMood('neutral', null, 'idle', false), frame ?? { strength: 0 }, false);
  }
  const names = ru
    ? ['01 Разлом', '02 Помехи', '03 Двойники', '04 Пиксели', '06 Спектр', '07В Шесть рук',
       '12 Контур', '15 Изнанка', '16 Многоглазие', '17C Нестабильность']
    : ['01 Fracture', '02 Static', '03 Echo', '04 Pixels', '06 Spectrum', '07B Six arms',
       '12 Outline', '15 Inside out', '16 Many eyes', '17C Instability'];
  billEffects.forEach(([variant, spec], i) => add(names[i], () => {
    clearTimeout(timer);
    grid.dataset.effect = String(i);
    const start = performance.now();
    const factor = slow ? 4 : 1;
    const burst = billBurst(variant, start, strength, 'neutral');
    label.textContent = names[i] + ' · ' + spec.durationMs + (ru ? ' мс' : ' ms');
    if (burst && billMotionAllowed(motion.matches)) onPlay?.(variant, burst.order);
    // Keep short previews legible even when a remote desktop stalls between paints.
    let elapsed = 0, last = start;
    const tick = () => {
      const now = performance.now();
      elapsed += Math.min(billStep, (now - last) / factor);
      last = now;
      const frame = billFrame(burst, start + elapsed, 'neutral',
        !billMotionAllowed(motion.matches));
      paint(frame);
      canvas.dataset.effect = frame?.variant ?? 'idle';
      if (frame) timer = setTimeout(tick, billStep * factor);
      else if (!strength) label.textContent = ru ? 'Интенсивность равна нулю' : 'Intensity is zero';
      else if (!billMotionAllowed(motion.matches))
        label.textContent = ru ? 'Включено уменьшение движения' : 'Reduced motion enabled';
    };
    tick();
  }));
  const speed = add('1×', () => {
    slow = !slow;
    speed.textContent = slow ? '0.25×' : '1×';
    if (grid.dataset.effect) grid.children[Number(grid.dataset.effect)].click();
  });
  add(ru ? 'Закрыть' : 'Close', () => dialog.close());
  dialog.onclose = () => {
    clearTimeout(timer);
    motion.removeEventListener('change', refresh);
    dialog.remove();
    onLayout?.();
  };
  document.body.append(dialog);
  paint(null);
  dialog.showModal();
  onLayout?.();
  const index = billEffects.findIndex(([variant]) => variant === autoplay);
  if (index >= 0) grid.children[index].click();
}
