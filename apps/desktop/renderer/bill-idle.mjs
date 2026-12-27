// SPDX-License-Identifier: GPL-3.0-only
import config from '../bill-cipher.visuals.json' with { type: 'json' };

const idle = config.idle;
const clips = ['caneDance', 'caneHover'];
export const idleDuration = clip => idle[clip].durationMs;

// One independent clock per visible surface. A background glitch delays
// a due dance without restarting the quiet period. Interaction cancels it.
export function createBillIdle(random = Math.random) {
  let due, started, clip;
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
      if (!idle.enabled || !available || !clips.some(id => idle[id].poses.includes(pose))) {
        reset();
        return null;
      }
      if (due === undefined) schedule(now);
      if (busy) {
        if (started !== undefined) schedule(now);
        return null;
      }
      if (now < due) return null;
      if (started === undefined) {
        const choices = clips.filter(id => id !== clip && idle[id].poses.includes(pose));
        if (choices.length) clip = choices[Math.floor(random() * choices.length)];
        started = now;
      }
      if (!idle[clip].poses.includes(pose)) {
        reset();
        return null;
      }
      if (now - started < idleDuration(clip)) return { clip, time: now - started };
      schedule(now);
      return null;
    },
  };
}

export function paintBillIdle(ctx, image, { clip, time }, size) {
  const phase = Math.max(0, Math.min(1, time / idleDuration(clip)));
  ctx.save();
  try {
    ctx.scale(size / 600, size / 600);
    if (clip === 'caneHover') drawHover(ctx, image, phase * 7);
    else drawDance(ctx, image, phase * 6.5);
  } finally {
    ctx.restore();
  }
}

const P = Math.PI,
  T = 2 * P,
  {
    sin,
    cos,
    min,
    max
  } = Math;
const mix = (a, b, t) => a + (b - a) * t,
  S = t => (t = Math.min(1, Math.max(0, t)), t * t * (3 - 2 * t)),
  r = (x, a, b) => S((x - a) / (b - a)),
  win = (x, a, b, d, e) => r(x, a, b) - r(x, d, e);

function toolsFor(c) {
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
  function path(p, w = 11, col = '#0c090b', glow = true) {
    stroke(() => {
      for (let a of p) c.lineTo(...a);
    }, w, col, glow);
  }
  return { dot, stroke, line, path };
}

function drawOpenHand(c, shoulder, elbow, wrist, palmAngle, co) {
  function outlineArm(glow) {
    const lineColor = glow ? '#ffeb99a0' : '#0b0909';
    c.save();
    c.lineCap = c.lineJoin = 'round';
    if (glow) {
      c.shadowBlur = 6;
      c.shadowColor = '#ffe892';
    }
    c.strokeStyle = lineColor;
    c.lineWidth = glow ? 13 : 11;
    c.beginPath();
    c.moveTo(...shoulder);
    c.lineTo(...elbow);
    c.lineTo(...wrist);
    c.stroke();
    c.translate(...wrist);
    c.scale(co < 0 ? -1 : 1, 1);
    c.rotate(palmAngle);
    c.fillStyle = lineColor;
    c.beginPath();
    c.moveTo(6, 4);
    c.quadraticCurveTo(3, 8, -9, 4);
    c.lineTo(-23, 4);
    c.bezierCurveTo(-28, 3, -27, -2, -23, -3);
    c.lineTo(-11, -5);
    c.lineTo(-20, -6);
    c.bezierCurveTo(-25, -8, -22, -12, -18, -12);
    c.lineTo(-4, -9);
    c.quadraticCurveTo(0, -8, 3, -11);
    c.lineTo(8, -16);
    c.bezierCurveTo(13, -19, 16, -14, 13, -10);
    c.lineTo(6, 2);
    c.closePath();
    if (glow) {
      c.lineWidth = 2.5;
      c.stroke();
    }
    c.fill();
    c.restore();
  }
  outlineArm(true);
  outlineArm(false);
}

function clipBody(c) {
  c.beginPath();
  c.moveTo(-6, -102);
  c.quadraticCurveTo(0, -113, 6, -102);
  c.lineTo(111, 86);
  c.quadraticCurveTo(116, 96, 103, 96);
  c.lineTo(-103, 96);
  c.quadraticCurveTo(-116, 96, -111, 86);
  c.closePath();
  c.fillStyle = '#fffa64';
  c.shadowColor = '#ffea86';
  c.shadowBlur = 12;
  c.fill();
  c.shadowBlur = 0;
  c.lineWidth = 5;
  c.strokeStyle = '#fff9c1';
  c.stroke();
  c.clip();
}

function drawDance(c, img, t) {
  const { dot, stroke, line, path } = toolsFor(c);
  const rise = win(t, .98, 1.48, 5.08, 5.62),
    snap = win(t, .78, 1, 1.04, 1.32);
  const kick = win(t, 1.42, 1.72, 1.94, 2.21),
    kick2 = win(t, 2.1, 2.37, 2.55, 2.85),
    punch = win(t, 4.05, 4.36, 4.78, 5.09);
  const spin = win(t, 2.68, 3.01, 3.94, 4.23),
    sweep = r(t, 2.81, 4.12);
  const tilt = .24 * (1 - rise) + .05 * snap - .13 * kick + .13 * kick2 - .16 * punch - .08 * spin + .014 * cos(T * t / 6.5);
  const x = 282 - 25 * (1 - rise) - 40 * kick + 32 * kick2 + 9 * spin + 12 * punch + 8 * sin(T * t / 6.5);
  const y = 338 + 9 * sin(2 * T * t / 6.5) - 20 * rise + 13 * snap - 12 * (kick + kick2) - 14 * spin - 12 * punch;
  c.save();
  c.translate(x, y);
  c.rotate(tilt);
  const angle = T * (.55 * sweep + .45 * max(0, min(1, (t - 2.81) / 1.31)));
  const co = cos(angle),
    si = sin(angle);
  const project = (x, y, z = 0) => [x * co + z * si, y];

  // Feet and body share the same plane. Only the hands reach forward.
  const flat = Math.sign(co) * max(.028, Math.abs(co));
  c.save();
  const plane = ([u, v]) => [u * flat, v];
  function leg(s) {
    const left = s < 0,
      d = left ? kick2 : kick,
      other = left ? kick : kick2;
    const open = left ? win(t, 1.1, 1.51, 5.02, 5.46) : win(t, .9, 1.34, 5.26, 5.76);
    // Keep the joints fixed during the turn.
    const hold = win(t, 2.60, 2.81, 4.12, 4.34);
    const swing = sin(T * t / 6.5) * .045;
    const thigh = mix(mix(left ? -.23 : -.39, s * (.33 + .76 * d - .21 * other + .18 * punch), open) + swing, s * .33, hold);
    const shin = mix(mix(left ? .14 : .26, thigh + s * (.08 + .035 * other + .05 * spin), open) + swing * (1 - open), s * .46, hold);
    const hip = [s * 32, 91],
      knee = [hip[0] + sin(thigh) * 44, 91 + cos(thigh) * 44];
    const ank = [knee[0] + sin(shin) * 48, knee[1] + cos(shin) * 48];
    const toe = mix(left ? -1.42 : -1.35, shin + s * 1.48, open);
    // Turn the foot through a foreshortened profile as the kick begins.
    const roll = r(open, .22, .85);
    const end = left ? [ank[0] + sin(toe) * 25, ank[1] + cos(toe) * 25] : [ank[0] + 25 * mix(sin(-1.35), sin(shin + 1.48), roll), ank[1] + 25 * mix(cos(-1.35), cos(shin + 1.48), roll) + 4 * sin(P * roll)];
    stroke(() => {
      c.moveTo(...plane(hip));
      c.lineTo(...plane(knee));
      c.lineTo(...plane(ank));
      c.lineTo(...plane(end));
    }, 11, '#090809');
  }
  leg(1);
  leg(-1);
  c.restore();
  const wx = -145 - 20 * kick - 13 * kick2 - 14 * spin + 13 * punch;
  const wy = -29 - 37 * kick2 + 47 * kick - 35 * punch - 20 * snap - 24 * spin;
  function leftArm() {
    const wrist = project(wx, wy, spin * 38);
    const elbow = project(-117, wy * .35 + 39, spin * 18);
    const shoulder = project(-49, -5);
    const palmAngle = -tilt - .07 - .38 * rise + .16 * kick;
    drawOpenHand(c, shoulder, elbow, wrist, palmAngle, co);
  }
  function rightArm() {
    const gx = 164 + 12 * spin + 9 * kick2 - 12 * punch,
      gy = 10 - 48 * rise - 37 * kick + 51 * kick2 - 44 * punch - 18 * spin;
    const grip = project(gx, gy, spin * 47);
    const rot = (-tilt - .12 + .27 * kick - .4 * kick2 - .58 * punch) * co + T * r(t, 2.14, 2.77);
    path([project(52, -5), project(110, 32 + gy * .30, spin * 21), grip]);
    // The shaft crosses the palm origin, and the fingers are painted over it.
    c.save();
    c.translate(...grip);
    c.rotate(rot);
    c.scale(co < 0 ? -1 : 1, 1);
    c.save();
    c.shadowColor = '#ffe892';
    c.shadowBlur = 7;
    dot(0, 0, 17, 15, '#ffec9799');
    c.restore();
    dot(0, 0, 15, 13, '#0b0909');
    stroke(() => {
      c.moveTo(-32 * Math.abs(co), -28);
      c.bezierCurveTo(-32 * Math.abs(co), -62, 0, -62, 0, -28);
      c.lineTo(0, 126);
    }, 10, '#090809');
    for (let j of [-7, 0, 7]) {
      line(-9, j, 8, j, 7, '#100e0c', false);
      if (j < 7) line(-6, j + 3.4, 6, j + 3.4, 1.25, '#635238', false);
    }
    line(-11, 5, -12, -6, 7, '#100e0c', false);
    c.restore();
  }
  const frontR = si < -.32,
    frontL = si > .32;
  if (!frontR) rightArm();
  if (!frontL) leftArm();
  c.save();
  c.scale(flat, 1);
  clipBody(c);
  if (co < 0) {
    for (let j = 0; j < 4; j++) {
      let v = 30 + j * 21;
      line(-115, v, 115, v, 2, '#ffe54e', false);
      for (let m = -2; m <= 2; m++) line(m * 57 + j % 2 * 28, v, m * 57 + j % 2 * 28, v + 21, 2, '#ffe54e', false);
    }
  } else {
    c.drawImage(img, -272, -294, 540, 540);
    let gaze = win(t, .48, .58, 1.67, 1.78) + kick2 + spin - punch;
    dot(0, -19, 30, 26, '#fafafa');
    c.save();
    c.translate(17 * gaze - 9 * (1 - rise) * (1 - gaze), -19 - 9 * snap - 5 * gaze);
    c.rotate(-.16 * gaze);
    dot(0, 0, 5, 19, '#09090b');
    c.restore();
    let lid = max(win(t, 1.16, 1.23, 1.29, 1.37), win(t, 4.31, 4.45, 4.81, 4.97), win(t, 5.44, 5.53, 5.59, 5.65));
    if (lid > 0) {
      c.fillStyle = '#fffa50';
      c.fillRect(-45, -65, 90, 93 * lid);
      let yy = -63 + 71 * lid;
      stroke(() => {
        c.moveTo(-41, yy - 9);
        c.quadraticCurveTo(0, yy + 11, 41, yy - 9);
      }, 2, '#12100d', false);
      for (let j = -2; j <= 2; j++) line(13 * j, yy - 4 * j * j * .23, 16 * j, yy + 9 - j * j, 1.8, '#100d08', false);
    }
  }
  c.restore();
  c.save();
  c.scale(.28 + .72 * Math.abs(co), 1);
  c.drawImage(img, 227 * 1254 / 540, 56 * 1254 / 540, 93 * 1254 / 540, 123 * 1254 / 540, -47, -237, 93, 123);
  c.restore();
  if (frontR) rightArm();
  if (frontL) leftArm();
  c.restore();
}

// Rotate the pre-lit cane as one layer to keep its halo stable at every angle.
let caneLayer;
function floatingCane() {
  if (caneLayer) return caneLayer;
  const cane = Object.assign(document.createElement('canvas'), {
    width: 90,
    height: 240
  });
  const ctx = cane.getContext('2d');
  ctx.translate(54, 120);
  ctx.beginPath();
  ctx.moveTo(-30, -57);
  ctx.bezierCurveTo(-31, -102, 0, -103, 0, -64);
  ctx.lineTo(0, 89);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = '#ffec9770';
  ctx.shadowColor = '#ffe892';
  ctx.shadowBlur = 6;
  ctx.lineWidth = 12;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#090809';
  ctx.lineWidth = 10;
  ctx.stroke();
  caneLayer = cane;
  return cane;
}
function drawHover(c, img, t) {
  const {
    dot,
    stroke,
    line,
    path
  } = toolsFor(c);
  c.translate(30, 65);
  c.scale(.9, .9);
  const beat = T * t / 7,
    send = r(t, 1.22, 2.52),
    back = r(t, 4.52, 5.88),
    fly = send - back;
  const toss = sin(P * send) + sin(P * back);
  const tilt = .29 - .42 * fly + .017 * sin(beat) + .035 * sin(beat * 2);
  const x = 282 + 68 * fly + 7 * sin(beat),
    y = 357 + 10 * sin(beat * 2) + 20 * toss - 10 * fly;
  const offer = win(t, .95, 1.46, 4.44, 4.93);
  const flick = win(t, 4.28, 4.48, 4.53, 4.8);
  const wx = -161 - 9 * offer,
    wy = -25 - 9 * offer - 32 * flick + 4 * sin(beat * 2);
  const palmX = x + cos(tilt) * wx - sin(tilt) * wy,
    palmY = y + sin(tilt) * wx + cos(tilt) * wy;
  const cx = mix(475 + 5 * sin(beat), palmX - 19, r(fly, .24, .84));
  const cy = mix(317 + 13 * cos(beat), palmY - 40 + 6 * sin(3 * beat), fly) - 257 * toss ** .72;
  const rot = -.125 + r(fly, .1, .54) * (P / 2 + .125) + .035 * cos(beat * 2) + .18 * toss;
  c.save();
  c.translate(cx, cy);
  c.rotate(rot);
  c.drawImage(floatingCane(), -54, -120);
  c.restore();
  c.save();
  c.translate(x, y);
  c.rotate(tilt);
  const sway = sin(beat * 2) * 6;
  path([[30, 90], [-5, 129], [-59 + sway, 171], [-75 + sway, 150]], 11);
  path([[-31, 90], [-55, 133], [27 + sway, 130], [14 + sway, 153]], 11);
  path([[49, -8], [121, 26], [88, 57]]);
  dot(87, 58, 8, 9, '#0c090b');
  drawOpenHand(c, [-49, -5], [-117, wy * .35 + 39], [wx, wy], -tilt - .04 - .54 * flick, 1);
  c.save();
  clipBody(c);
  c.drawImage(img, -272, -294, 540, 540);
  const focus = win(t, .53, .74, 6.13, 6.36);
  const dx = cx - x,
    dy = cy - y,
    theta = Math.atan2(dy, dx) - tilt;
  const gazeX = mix(-8, 21 * cos(theta), focus),
    gazeY = mix(-1, 10 * sin(theta), focus);
  dot(0, -19, 30, 26, '#fafafa');
  c.save();
  c.translate(gazeX, -19 + gazeY);
  c.rotate(.13 * cos(theta) * focus);
  dot(0, 0, 5, 18, '#09090b');
  c.restore();
  const lid = max(win(t, .29, .36, .41, .49), win(t, 3.04, 3.18, 4, 4.13) * .38, win(t, 6.25, 6.34, 6.4, 6.5));
  if (lid > 0) {
    c.fillStyle = '#fffa50';
    c.fillRect(-45, -65, 90, 88 * lid);
    let yy = -63 + 71 * lid;
    stroke(() => {
      c.moveTo(-41, yy - 9);
      c.quadraticCurveTo(0, yy + 11, 41, yy - 9);
    }, 2, '#12100d', false);
    for (let j = -2; j <= 2; j++) line(13 * j, yy - 4 * j * j * .23, 16 * j, yy + 9 - j * j, 1.8, '#100d08', false);
  }
  c.restore();
  c.drawImage(img, 227 * 1254 / 540, 56 * 1254 / 540, 93 * 1254 / 540, 123 * 1254 / 540, -47, -237, 93, 123);
  c.restore();
}
