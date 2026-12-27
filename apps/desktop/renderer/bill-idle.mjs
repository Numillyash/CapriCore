// SPDX-License-Identifier: GPL-3.0-only
import config from '../bill-cipher.visuals.json' with { type: 'json' };

const idle = config.idle;
export const caneDuration = idle.caneDance.durationMs;

// One independent clock per visible surface. A background glitch delays
// a due dance without restarting the quiet period. Interaction cancels it.
export function createBillIdle(random = Math.random) {
  let due, started;
  function reset() {
    due = started = undefined;
  }
  function schedule(now) {
    started = undefined;
    due = now + idle.minDelayMs + random() * (idle.maxDelayMs - idle.minDelayMs);
  }
  return {
    reset,
    get playing() { return started !== undefined; },
    sample(now, pose, available, busy) {
      if (!idle.enabled || !available || !idle.caneDance.poses.includes(pose)) {
        reset();
        return null;
      }
      if (due === undefined) schedule(now);
      if (busy) {
        if (started !== undefined) schedule(now);
        return null;
      }
      if (now < due) return null;
      started ??= now;
      if (now - started < caneDuration) return now - started;
      schedule(now);
      return null;
    },
  };
}

// The stage is transparent. Ease back to the original pose at both ends.
export function paintCaneDance(ctx, image, time, size) {
  const phase = Math.max(0, Math.min(1, time / caneDuration));
  const edge = Math.min(1, phase * 14, (1 - phase) * 14);
  const blend = edge * edge * (3 - 2 * edge);
  ctx.save();
  if (blend === 0) {
    ctx.drawImage(image, 0, 0, size, size);
  } else {
    const span = 540 + 145 * blend;
    ctx.translate(size / 2, size / 2);
    ctx.scale(size / span, size / span);
    ctx.translate(-361 - 22 * blend, -289 - 49 * blend);
    drawDance(ctx, image, phase * 16);
  }
  ctx.restore();
}

function drawDance(c, img, t) {
  const P = Math.PI,
    T = 2 * P,
    {
      sin,
      cos
    } = Math;
  const mix = (a, b, t) => a + (b - a) * t,
    S = t => (t = Math.min(1, Math.max(0, t)), t * t * (3 - 2 * t)),
    r = (x, a, b) => S((x - a) / (b - a)),
    win = (x, a, b, d, e) => r(x, a, b) - r(x, d, e);
  const dot = (x, y, w, h, col) => {
    c.fillStyle = col;
    c.beginPath();
    c.ellipse(x, y, w, h, 0, 0, T);
    c.fill();
  };
  function stroke(fn, w = 11, col = '#100e0b', glow = true) {
    c.beginPath();
    fn();
    c.lineWidth = w;
    c.lineCap = c.lineJoin = 'round';
    if (glow) {
      c.strokeStyle = '#ffec9770';
      c.shadowColor = '#ffe892';
      c.shadowBlur = 6;
      c.lineWidth = w + 2;
      c.stroke();
      c.shadowBlur = 0;
    }
    c.strokeStyle = col;
    c.lineWidth = w;
    c.stroke();
  }
  const line = (x, y, X, Y, w, col, glow) => stroke(() => {
    c.moveTo(x, y);
    c.lineTo(X, Y);
  }, w, col, glow);
  function star(x, y, z, col) {
    c.save();
    c.translate(x, y);
    c.fillStyle = col;
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      let q = i % 2 ? .19 : 1;
      c.lineTo(cos(i * P / 4) * q * z, sin(i * P / 4) * q * z * 1.35);
    }
    c.closePath();
    c.fill();
    c.restore();
  }
  const dance = win(t, 1.1, 2, 13.8, 14.95),
    spin = win(t, 5.55, 6.35, 9.45, 10.15),
    bow = win(t, 11, 11.9, 12.65, 13.55),
    tip = win(t, 11.3, 12.05, 12.65, 13.3);
  const reach = win(t, .22, .93, 14.1, 14.85),
    magic = win(t, .85, 1.38, 13.78, 14.34);
  let route = [0, 0, 0, -48, -94, -44, 0, 0, 0, 0, 0, 44, 44, 44, 0, 0, 0];
  const travel = u => {
    u = Math.min(15, Math.max(0, u));
    return mix(route[Math.floor(u)], route[Math.floor(u) + 1], S(u % 1));
  };
  let x = 363 + travel(t) + 12 * sin(P * t) * dance - 44 * spin - 29 * bow,
    y = 308 + 6 * cos(P * t / 4) + dance * (19 + 10 * cos(T * t) + 5 * cos(P * t)) + bow * 19;
  let A = dance * (.118 * sin(P * t - .6) - .08 * spin + .23 * bow) + .032 * sin(P * t / 2);
  const local = (u, v) => [x + u * cos(A) - v * sin(A), y + u * sin(A) + v * cos(A)];
  for (let s of [-1, 1]) {
    const f = t % 1,
      beat = Math.floor(t),
      swing = beat % 2 === 0 ? -1 : 1,
      up = s === swing ? sin(P * f) ** 2 : 0;
    let [a, b] = local(31 * s, 82);
    const u = travel(beat + (s === swing ? mix(-1, 1, S(f)) : 0));
    let X = mix(a - 9, 363 + u + 35 * s - 44 * spin + up * s * (38 + spin * 72), dance);
    let Y = mix(b + 83, 550 - up * (43 + spin * 55), dance);
    let kneeX = (a + X) / 2 + mix(-17, s * up * 29 - 10, dance),
      kneeY = (b + Y) / 2 - 12 * up;
    stroke(() => {
      c.moveTo(a, b);
      c.quadraticCurveTo(a - 4, b + 27, kneeX, kneeY);
      c.lineTo(X - 12 * s, Y - 11);
      c.lineTo(X + s * 9, Y - 4);
    }, 12);
  }
  let angle = .14 + .095 * sin(P * t) * dance + .18 * bow + T * 2 * r(t, 6.37, 9.4);
  let grip = spin * 92,
    cx = 370 + travel(t) + 179 + spin * 12 + 16 * sin(P * t) * dance,
    cy = mix(354, 554 - 207 * cos(angle), dance);
  cy = mix(cy, 315 + 18 * cos(P * t), spin);
  const f = t % 1,
    k = Math.floor(t),
    h = r(f, .16, .78);
  let plant = 513 + mix(travel(k), travel(k + 1), h);
  cx = mix(plant + 207 * sin(angle), cx, spin);
  cy = mix(554 - 207 * cos(angle) - 22 * sin(P * h) ** 2, cy, spin);
  let [rx, ry] = local(98, 36);
  rx = mix(rx, cx, reach);
  ry = mix(ry, cy, reach);
  let [sx, sy] = local(54, -6);
  stroke(() => {
    c.moveTo(sx, sy);
    c.quadraticCurveTo(mix(x + 178, rx - 39, reach), mix(y - 54, ry + 34, reach), rx, ry);
  });
  let hatX = -2 - 23 * tip,
    hatY = -115 - 24 * tip,
    hatA = -.42 * tip - .052 * dance * sin(P * t);
  let [hx, hy] = local(hatX - 25 * cos(hatA), hatY - 25 * sin(hatA));
  let salute = win(t, 10.04, 11.25, 13.38, 14.05);
  let [lx, ly] = local(-98, 36);
  let wave = win(t, 1.35, 2.1, 9.95, 10.55);
  lx = mix(mix(lx, x - 173 + 18 * cos(P * t), wave), hx, salute);
  ly = mix(mix(ly, y - 46 - 50 * sin(P * t) - spin * 37, wave), hy, salute);
  let [ax, ay] = local(-47, -9);
  stroke(() => {
    c.moveTo(ax, ay);
    c.quadraticCurveTo(x - 159, y + mix(-52, 34, wave) - 90 * salute, lx, ly);
  });
  c.save();
  c.translate(x, y);
  c.rotate(A);
  c.save();
  c.beginPath();
  c.moveTo(-7, -107);
  c.quadraticCurveTo(0, -118, 7, -107);
  c.lineTo(111, 86);
  c.quadraticCurveTo(116, 98, 103, 98);
  c.lineTo(-103, 98);
  c.quadraticCurveTo(-116, 98, -111, 86);
  c.closePath();
  c.shadowColor = '#fff199';
  c.shadowBlur = 12;
  c.strokeStyle = '#fffcc9';
  c.lineWidth = 4;
  c.stroke();
  c.shadowBlur = 0;
  c.clip();
  c.drawImage(img, -272, -294, 540, 540);
  c.lineWidth = 4;
  c.strokeStyle = '#fffde4';
  c.stroke();
  c.restore();
  let blink = Math.max(...[.55, 4, 9.7, 12.3, 14.6].map(k => win(t, k - .14, k - .02, k + .03, k + .17)));
  let lid = Math.max(blink, bow * .93);
  dot(0, -19, 30, 27, '#fafafa');
  dot((reach * 10 - 15 * salute + spin * 4) * cos(.6 * A), -17 + 6 * spin * cos(angle) - tip * 12, 5.3, 19, '#09090b');
  if (lid > 0) {
    c.save();
    c.beginPath();
    c.moveTo(-42, -19);
    c.bezierCurveTo(-26, -62, 26, -62, 42, -19);
    c.bezierCurveTo(25, 24, -25, 24, -42, -19);
    c.clip();
    c.fillStyle = '#fffa50';
    c.fillRect(-45, -55, 90, 60 * lid);
    stroke(() => {
      c.moveTo(-43, -55 + 60 * lid);
      c.lineTo(43, -55 + 60 * lid);
    }, 2, '#12100d', false);
    c.restore();
  }
  c.save();
  c.translate(hatX, hatY);
  c.rotate(hatA);
  c.drawImage(img, 227 * 1254 / 540, 56 * 1254 / 540, 93 * 1254 / 540, 123 * 1254 / 540, -46, -123, 93, 123);
  c.restore();
  c.restore();
  function hand(X, Y, a) {
    c.save();
    c.translate(X, Y);
    c.rotate(a);
    dot(0, 0, 8, 7, '#100e0b');
    for (let j of [-1, 0, 1]) line(0, 0, 13 + j * 2, j * 7, 5.5, '#100e0b', false);
    c.restore();
  }
  hand(lx, ly, mix(-2.2 - .45 * wave, -.25, salute));
  if (magic > 0) {
    c.save();
    c.translate(cx, cy);
    c.rotate(angle);
    c.scale(magic, magic);
    let q = -grip;
    line(0, q, 0, q + 207, 9, '#100f11');
    line(-2, q + 15, -2, q + 199, 1.3, '#625337', false);
    line(0, q + 197, 0, q + 207, 6, '#ffe178', false);
    line(0, q + 6, 0, q - 14, 10, '#ffde64', false);
    dot(0, q - 19, 13, 13, '#fff09a');
    dot(0, q - 19, 10, 10, '#11101b');
    star(0, q - 19, 7, '#5bf4fe');
    c.restore();
    let flare = Math.max(win(t, .78, 1.12, 1.18, 1.8), win(t, 13.55, 13.98, 14, 14.45));
    if (flare) for (let i = 0; i < 9; i++) star(cx + cos(i * 2.4) * 43 * flare, cy + sin(i * 2.4) * 43 * flare, flare * (4 + i % 4), '#fae28f');
  }
  hand(rx, ry, -1.3);
}
