// SPDX-License-Identifier: GPL-3.0-only
import config from '../bill-cipher.visuals.json' with { type: 'json' };

const idle = config.idle;
const brickColor = '#eac033';
const clips = ['caneDance', 'caneHover', 'allSeeingEye'];
export const idleDuration = clip => idle[clip].durationMs;

// The gallery may repeat a clip. Shuffle once per cycle, never per paint.
let lastPictures;
function shuffledPictures(random) {
  const order = [...idle.allSeeingEye.pictures];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (lastPictures?.every((id, i) => order[i] === id))
    [order[0], order[1]] = [order[1], order[0]];
  lastPictures = Object.freeze(order);
  return order;
}

export function idlePlayback(clip, random = Math.random) {
  const duration = idleDuration(clip);
  let cycle, order;
  return elapsed => {
    const time = elapsed % duration;
    if (clip !== 'allSeeingEye') return { clip, time };
    const next = Math.floor(elapsed / duration);
    if (cycle !== next) {
      cycle = next;
      order = shuffledPictures(random);
    }
    const { startMs, pictureMs } = idle.allSeeingEye;
    const picture = order[Math.floor((time - startMs) / pictureMs)];
    return { clip, time, picture };
  };
}

// One independent clock per visible surface. A background glitch delays
// a due dance without restarting the quiet period. Interaction cancels it.
export function createBillIdle(random = Math.random) {
  let due, started, clip, playback;
  const played = new Set();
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
    sample(now, pose, available, busy, powerAllowed = false) {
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
        // A bonus clip leaves the ordinary shuffle bag intact.
        if (powerAllowed && clip !== 'power' && idle.power.poses.includes(pose) &&
            random() < idle.power.chance) {
          clip = 'power';
        } else {
          const eligible = clips.filter(id => idle[id].poses.includes(pose));
          if (eligible.every(id => played.has(id))) played.clear();
          const choices = eligible.filter(id => !played.has(id) && (id !== clip || eligible.length === 1));
          clip = choices[Math.floor(random() * choices.length)] ?? eligible[0];
          played.add(clip);
        }
        playback = idlePlayback(clip, random);
        started = now;
      }
      if (!idle[clip].poses.includes(pose) || (clip === 'power' && !powerAllowed)) {
        reset();
        return null;
      }
      if (now - started < idleDuration(clip)) return playback(now - started);
      schedule(now);
      return null;
    },
  };
}

export function paintBillIdle(ctx, image, { clip, time, picture }, size) {
  const phase = Math.max(0, Math.min(1, time / idleDuration(clip)));
  ctx.save();
  try {
    ctx.scale(size / 600, size / 600);
    if (clip === 'power') drawPower(ctx, image, phase * 8);
    else if (clip === 'caneHover') drawHover(ctx, image, phase * 7);
    else if (clip === 'allSeeingEye') drawEye(ctx, image, phase * 5, picture);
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
      line(-115, v, 115, v, 2, brickColor, false);
      for (let m = -2; m <= 2; m++) line(m * 57 + j % 2 * 28, v, m * 57 + j % 2 * 28, v + 21, 2, brickColor, false);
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

function seededRandom(seed) {
  return () => (seed = seed * 16807 % 2147483647) / 2147483647;
}
const rnd = seededRandom(172);
const eyeStars = Array.from({
  length: 140
}, () => [rnd() * 250 - 125, rnd() * 240 - 120, rnd() * 1.7 + .3]);
function drawEye(c, img, t, picture) {
  const {
    dot,
    line,
    stroke,
    path
  } = toolsFor(c);
  const rnd = seededRandom(97 + picture * 331);
  const rect = (x, y, w, h, k) => {
    c.fillStyle = k;
    c.fillRect(x, y, w, h);
  };
  function gradient(...colors) {
    let g = c.createLinearGradient(0, -105, 0, 96);
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    rect(-120, -120, 240, 240, g);
  }
  function poly(points, k) {
    c.beginPath();
    for (let xy of points) c.lineTo(...xy);
    c.closePath();
    c.fillStyle = k;
    c.fill();
  }
  function ring(x, y, r, w, col) {
    c.beginPath();
    c.arc(x, y, r, 0, T);
    c.lineWidth = w;
    c.strokeStyle = col;
    c.stroke();
  }
  function tree(x, y, h, col) {
    for (let j = 0; j < 4; j++) {
      let w = h * (.105 + j * .036),
        v = y - h + j * h * .18;
      poly([[x, v], [x - w, v + h * .47], [x + w, v + h * .47]], col);
    }
  }
  function gear(x, y, R, a, col) {
    c.save();
    c.translate(x, y);
    c.rotate(a);
    ring(0, 0, R * .83, R * .19, col);
    ring(0, 0, R * .22, R * .16, col);
    for (let i = 0; i < 20; i++) {
      c.rotate(P / 10);
      rect(-R * .075, -R, R * .15, R * .15, col);
      if (i % 4 === 0) rect(-R * .047, -R * .8, R * .094, R * .61, col);
    }
    c.restore();
  }
  function scene(i, t) {
    if (i === 0) {
      gradient('#0b2649', '#4eaac4', '#e4d7a3');
      dot(47, 19, 17, 17, '#fffada');
      for (let j = 0; j < 3; j++) {
        let color = ['#39789a', '#19546d', '#092638'][j];
        for (let k = -5; k <= 5; k++) {
          const x = k * 44 - t * 9 * (1 + j),
            v = 9 + 24 * j + 12 * sin(k * 9 + j);
          poly([[x - 50, 110], [x, v], [x + 61, 110]], color);
          if (!j) poly([[x - 12, v + 25], [x, v], [x + 15, v + 25], [x + 4, v + 17], [x, v + 24]], '#abd8e2');
        }
      }
      for (let k = -5; k < 7; k++) tree(k * 25 - t * 39, 100, 35 + 50 * (.5 + .5 * cos(k * 8)), '#061822');
    } else if (i === 1) {
      gradient('#3a1615', '#af6031', '#281720');
      for (let [x, y, z, m] of [[-13, 55, 49, 1], [58, 4, 43, -1], [-64, 0, 31, -1], [78, 80, 40, 1], [-82, 75, 27, -1], [0, -56, 31, 1]]) {
        gear(x, y + 3, z, m * t, '#26121b');
        gear(x, y, z, m * t, '#ffcb64');
      }
    } else if (i === 2) {
      gradient('#1a122b', '#c33236', '#ff9552');
      const v = 34 - 14 * t;
      c.save();
      c.shadowColor = '#ffed9a';
      c.shadowBlur = 15;
      dot(-28, v, 29, 29, '#ffeaaa');
      c.restore();
      dot(-43 + t * 18, v - 2, 27, 27, '#30152b');
      for (let x = -122; x < 120; x += 9) {
        let h = 10 + 23 * (1 + sin(x * 14));
        rect(x, 97 - h, 10, h, '#200e21');
        if (h > 42) line(x + 4, 98 - h, x + 4, 84 - h, 2, '#200e21', false);
      }
    } else {
      gradient('#102548', '#311947', '#08172e');
      for (let [x, y, z] of eyeStars) dot(x - t * 10, y, z, z, '#d7faff');
      c.save();
      c.translate(36 - t * 22, 34);
      c.rotate(-.29);
      let g = c.createLinearGradient(0, -28, 0, 29);
      g.addColorStop(0, '#ffed96');
      g.addColorStop(.55, '#ea967e');
      g.addColorStop(1, '#633963');
      dot(0, 0, 29, 29, g);
      c.beginPath();
      c.ellipse(0, 0, 61, 9, 0, 0, P);
      c.lineWidth = 5;
      c.strokeStyle = '#ffddac';
      c.stroke();
      c.restore();
    }
  }
  const ink = '#201822',
    och = '#e1b573',
    ice = '#89cfcd',
    rust = '#a7422b';
  function pen(x, y, u, v, col = ink, w = 2) {
    line(x, y, u, v, w, col, false);
  }
  function ray(x, y, n, r, col) {
    for (let j = 0; j < n; j++) {
      let a = T * j / n;
      pen(x + cos(a) * r, y + sin(a) * r, x + cos(a) * 155, y + sin(a) * 155, col, 1.5);
    }
  }
  function vista(i) {
    c.save();
    if (i < 4) scene(i, .55);
    if (i === 4) {
      gradient('#170f21', '#8d4732', '#e1b271');
      ray(15, 35, 48, 29, '#673126');
      dot(15, 35, 24, 24, och);
      for (let [x, y, h] of [[-38, 10, 90], [52, 37, 75], [4, 56, 52]]) {
        poly([[x, y], [x - h * .8, y + h], [x + h * .81, y + h]], ink);
        poly([[x, y], [x - h * .8, y + h], [x + h * .11, y + h]], '#ae6835');
        for (let z = 9; z < h; z += 7) pen(x - z * .78, y + z, x + z * .1, y + z, '#754636', 1);
      }
    }
    if (i === 5) {
      gradient('#19223b', '#587487', '#e8bf81');
      dot(32, 18, 24, 24, '#ffeaca');
      for (let j = 0; j < 20; j++) {
        let x = rnd() * 200 - 100,
          y = rnd() * 120 - 60;
        pen(x, y, x + 30, y, '#b3bfc1', 1);
      }
      for (let j = 0; j < 5; j++) {
        let y = 38 + j * 12;
        c.beginPath();
        c.moveTo(-120, 110);
        for (let x = -120; x <= 120; x++) c.lineTo(x, y + 10 * sin(x * .05 + j));
        c.lineTo(120, 115);
        c.fillStyle = ['#406175', '#305268', '#1e3848', '#132334', '#141627'][j];
        c.fill();
        c.strokeStyle = ice;
        c.lineWidth = 2;
        c.stroke();
      }
      poly([[-64, 53], [-28, 53], [-33, 62], [-58, 62]], ink);
      pen(-44, 52, -44, 7);
      poly([[-46, 12], [-46, 47], [-65, 47]], '#fbe5be');
    }
    if (i === 6) {
      gradient('#261525', '#8a4538', '#5c211e');
      for (let x = -90; x <= 90; x += 18) {
        rect(x, -100, 16, 197, '#481c21');
        for (let y = -95; y < 100; y += 12) rect(x + 1, y, 14, 2, '#de9d63');
      }
      for (let a of [-1, 1]) {
        c.save();
        c.scale(a, 1);
        poly([[0, 27], [56, 15], [67, 74], [0, 89]], '#f3d09a');
        for (let y = 34; y < 85; y += 6) pen(5, y, 47 + rnd() * 14, y - 11, '#55231b', 1.8);
        c.restore();
      }
    }
    if (i === 7) {
      gradient('#0b192b', '#246679', '#092238');
      for (let z = 0; z < 80; z++) ring(200 * rnd() - 100, 180 * rnd() - 85, rnd() * 3, 1, ice);
      for (let j = 0; j < 8; j++) {
        c.beginPath();
        c.moveTo(-26 + j * 7, 33);
        c.bezierCurveTo(-75 + j * 16, 65, 58 - j * 13, 89, -70 + j * 20, 111);
        c.strokeStyle = '#cd8b67';
        c.lineWidth = 4;
        c.stroke();
      }
      dot(0, 39, 39, 19, '#ea9764');
      dot(-17, 30, 6, 6, '#ffd3ab');
    }
    if (i === 8) {
      gradient('#522219', '#cf8856', '#e7c288');
      for (let j = 0; j < 14; j++) {
        let x = rnd() * 140 - 70,
          y = rnd() * 120 - 45;
        for (let u = 0; u < 5; u++) ring(x, y, 5 + u * 5, 1, '#975639');
      }
      for (let [x, y] of [[-39, 39], [35, 77]]) {
        pen(x - 9, y - 9, x + 9, y + 9, ink, 4);
        pen(x + 9, y - 9, x - 9, y + 9, ink, 4);
      }
      ring(35, 21, 26, 2, ink);
      for (let j = 0; j < 8; j++) {
        c.save();
        c.translate(35, 21);
        c.rotate(j * P / 4);
        poly([[-4, 0], [0, -30], [4, 0]], j % 2 ? rust : ink);
        c.restore();
      }
    }
    if (i === 9) {
      gradient('#170f27', '#794548', '#221521');
      for (let x = -96; x < 100; x += 21) {
        let h = 32 + rnd() * 53;
        rect(x, 96 - h, 19, h, ink);
        poly([[x, 96 - h], [x + 9, 65 - h], [x + 19, 96 - h]], ink);
        for (let y = 102 - h; y < 94; y += 10) rect(x + 6, y, 4, 6, och);
      }
      path([[4, -110], [45, -53], [21, -62], [46, -11], [13, 33], [24, 28], [7, 65]], 3, '#fff4cd', true);
    }
    if (i === 10) {
      gradient('#19101a', '#683733', '#270d1e');
      dot(-10, 54, 61, 61, '#c69758');
      ring(-10, 54, 56, 3, ink);
      for (let j = 0; j < 60; j++) {
        let a = T * j / 60;
        pen(-10 + cos(a) * 54, 54 + sin(a) * 54, -10 + cos(a) * (j % 5 ? 49 : 42), 54 + sin(a) * (j % 5 ? 49 : 42), ink, j % 5 ? 1 : 4);
      }
      pen(-10, 54, 26, 24, ink, 4);
      pen(-10, 54, -38, 30, ink, 5);
      pen(-10, 54, 5, 92, rust, 2);
    }
    if (i === 11) {
      gradient('#121732', '#415572', '#b8a496');
      for (let j = 0; j < 10; j++) {
        let x = -108 + j * 23;
        rect(x, 0, 9, 99, '#1d2131');
        rect(x - 3, 4, 15, 5, ink);
        rect(x - 3, 83, 15, 6, ink);
      }
      poly([[-80, 1], [0, -45], [80, 1]], ink);
      rect(-90, 88, 180, 4, ink);
      rect(-96, 94, 192, 5, ink);
    }
    if (i === 12) {
      gradient('#391624', '#aa4433', '#ef9753');
      for (let j = 0; j < 18; j++) {
        let x = rnd() * 160 - 80,
          y = rnd() * 144 - 68;
        pen(x, y, x + 55, y - 24, och);
      }
      poly([[-106, 98], [-10, 13], [15, 13], [119, 98]], ink);
      poly([[-57, 69], [-10, 13], [15, 13], [30, 55], [7, 24], [-6, 34], [-9, 24]], '#ffac47');
      for (let j = 0; j < 52; j++) dot(rnd() * 84 - 42, rnd() * 86 - 76, 2, 2, ink);
    }
    if (i === 13) {
      gradient('#0c1421', '#3d6164', '#a17e4f');
      for (let j = -5; j < 6; j++) tree(j * 19, 110, 102 + 60 * sin(j * 4), ink);
      rect(-33, 54, 66, 34, '#773826');
      poly([[-46, 55], [0, 16], [46, 55]], ink);
      for (let j of [-21, 16]) {
        rect(j, 61, 9, 13, '#fff1a0');
        pen(j + 4, 61, j + 4, 74);
      }
      rect(-6, 62, 12, 26, ink);
    }
    if (i === 14) {
      gradient('#170f20', '#694034', '#2d1621');
      for (let j = 0; j < 14; j++) {
        let x = -108 + j * 16;
        pen(x, -120, x, 120, '#99574c', 1);
      }
      for (let j = 0; j < 8; j++) {
        let y = 12 + j * 10;
        pen(-120, y, 120, y, '#99574c', 1);
      }
      for (let [x, y, z] of eyeStars) {
        dot(x, y, z, z, och);
      }
      path([[-80, 69], [-41, 30], [-12, 74], [19, 27], [48, 33], [71, 80]], 2, '#fae2a2', false);
      for (let [x, y] of [[-80, 69], [-41, 30], [-12, 74], [19, 27], [48, 33], [71, 80]]) {
        dot(x, y, 5, 5, '#ffecb3');
        ring(x, y, 9, 1, och);
      }
    }
    if (i === 15) {
      gradient('#162030', '#497186', '#102534');
      for (let j = 0; j < 8; j++) {
        let x = -100 + j * 29;
        pen(x, -95, x, 96, '#182534', 7);
        pen(x - 4, -75, x - 4, 90, ice, 1);
      }
      for (let j = 0; j < 10; j++) {
        let y = 23 + j * 7;
        rect(-60 - j * 6, y, 120 + j * 12, 6, ink);
        pen(-60 - j * 6, y, 60 + j * 6, y, ice, 1);
      }
      rect(-14, 4, 28, 21, '#ffe7a4');
      poly([[-14, 25], [14, 25], [51, 99], [-37, 99]], '#dbbb7e');
    }
    if (i === 16) {
      gradient('#3d1216', '#d88653', '#693125');
      for (let j = 0; j < 13; j++) {
        let y = j * 8 + 9;
        pen(-106, y, 106, y, '#612827', 1);
      }
      for (let j = 0; j < 7; j++) {
        let x = j * 21 - 70,
          y = 23 + 48 * rnd();
        dot(x, y, 11, 10, ink);
        rect(x - 5, y + 5, 10, 31, ink);
      }
    }
    if (i === 17) {
      gradient('#3a1723', '#a33c36', '#271225');
      ray(-30, 43, 35, 32, '#d2653b');
      dot(-30, 43, 30, 30, ink);
      for (let j = 0; j < 8; j++) {
        let x = j * 20 - 69;
        tree(x, 98, 27 + 25 * cos(j * 4), '#120f1b');
      }
      for (let j = 0; j < 6; j++) {
        let x = 15 + rnd() * 47,
          y = 6 + rnd() * 42;
        path([[x - 8, y], [x, y + 5], [x + 8, y - 2]], 2, ink, false);
      }
    }
    if (i === 18) {
      gradient('#102437', '#4c8b87', '#3c3656');
      for (let j = 0; j < 11; j++) {
        let x = -102 + j * 20,
          y = 15 + 55 * rnd();
        poly([[x - 17, 106], [x - 8, y], [x + 4, y - 24], [x + 13, y], [x + 19, 105]], '#132739');
        poly([[x - 8, y], [x + 4, y - 24], [x + 2, 91]], ice);
        pen(x + 4, y - 24, x + 13, y, '#efe5c3');
      }
    }
    if (i === 19) {
      gradient('#160f24', '#ac7f52', '#482624');
      for (let j = 0; j < 7; j++) {
        let u = 99 - j * 14;
        path([[-u, 90 - j * 9], [0, -95 + j * 16], [u, 90 - j * 9], [-u, 90 - j * 9]], 4, j % 2 ? '#e7ac5d' : ink, false);
      }
    }
    c.restore();
  }
  let a = T * t / 5,
    open = win(t, .82, 1.4, 3.54, 4.14),
    show = Number(picture !== undefined);
  let x = 300 + 6 * sin(a),
    y = 336 + 10 * sin(2 * a) - 13 * open,
    angle = .06 * sin(a * 2) * (1 - open);
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.scale(1.05 + .19 * open, 1.05 + .19 * open);
  for (let s of [-1, 1]) {
    let u = s * 35 + sin(a) * 6;
    path([[s * 29, 86], [u - 7, 133], [u + 18, 121], [u + 13, 157]], 11);
    const wx = s * mix(86, 176, open),
      wy = mix(48, -45 + 7 * sin(3 * a + s), open);
    path([[s * 52, 0], [s * (123 + open * 4), mix(6, 27, open)], [wx, wy]]);
    c.save();
    c.translate(wx, wy);
    c.scale(s, 1);
    c.rotate(mix(2.23, -.33, open));
    stroke(() => {
      c.moveTo(0, 0);
      c.lineTo(22, -4);
      c.moveTo(0, 0);
      c.lineTo(19, 5);
      c.moveTo(0, 0);
      c.lineTo(-1, -14);
    }, 7, '#0b0909');
    dot(0, 0, 10, 7, '#0b0909');
    c.restore();
  }
  c.drawImage(img, 227 * 1254 / 540, 56 * 1254 / 540, 93 * 1254 / 540, 123 * 1254 / 540, -47, -237, 93, 123);
  c.save();
  c.beginPath();
  c.moveTo(-6, -102);
  c.quadraticCurveTo(0, -113, 6, -102);
  c.lineTo(111, 86);
  c.quadraticCurveTo(116, 96, 103, 96);
  c.lineTo(-103, 96);
  c.quadraticCurveTo(-116, 96, -111, 86);
  c.closePath();
  c.fillStyle = '#fffa64';
  c.shadowColor = '#ffe883';
  c.shadowBlur = 12 + show * 12;
  c.fill();
  c.shadowBlur = 0;
  c.lineWidth = 5;
  c.strokeStyle = '#fff9c1';
  c.stroke();
  c.clip();
  for (let j = 0; j < 4; j++) {
    let v = 30 + j * 21;
    line(-115, v, 115, v, 2, brickColor, false);
    for (let m = -2; m <= 2; m++) line(m * 57 + j % 2 * 28, v, m * 57 + j % 2 * 28, v + 21, 2, brickColor, false);
  }
  if (show > 0) {
    c.save();
    c.beginPath();
    c.arc(0, -19, 170 * show, 0, T);
    c.clip();
    vista(picture);
    c.restore();
  }
  const blink = max(win(t, .58, .68, .74, .85), win(t, 3.52, 3.62, 3.67, 3.79));
  c.save();
  c.translate(0, -19);
  c.fillStyle = '#fffa50';
  if (blink > .68) line(-41, 0, 41, 0, 3, '#100d08', false);
  c.scale(1 + .15 * show, max(.028, 1 - blink));
  for (let j = -2; j <= 2; j++) for (let s of [-1, 1]) line(j * 13, s * (31 - j * j * 3), j * 16, s * (41 - j * j * 3), 2, '#0c090b', false);
  c.beginPath();
  c.moveTo(-42, 0);
  c.bezierCurveTo(-25, -43, 25, -43, 42, 0);
  c.bezierCurveTo(25, 43, -25, 43, -42, 0);
  c.fillStyle = '#fffdf8';
  c.fill();
  c.strokeStyle = '#0b0810';
  c.lineWidth = 2.2;
  c.stroke();
  let aim = -15 * win(t, .27, .39, 1.15, 1.34) + 11 * win(t, 3.83, 3.99, 4.21, 4.35) - 6 * show;
  dot(aim, show * 6, 5.4, 19 - 14 * show, '#09090b');
  c.restore();
  poly([[-27, 37], [26, 65], [26, 37], [-27, 65]], '#08080a');
  c.restore();
  c.restore();
}

// Ascension v2. Each tier rotates under a fixed eye. No background fill on the overlay.
function drawPower(c, img, t) {
  const { dot, stroke, line, path } = toolsFor(c);
  // Match the native sprite exactly at both boundaries.
  const blend = win(t, 0, .32, 7.68, 8);
  if (blend < 1) {
    c.save();
    c.globalAlpha *= 1 - blend;
    c.drawImage(img, 0, 0, 600, 600);
    c.restore();
    if (!blend) return;
    c.globalAlpha *= blend;
  }
  const poly = pts => {
    c.beginPath();
    for (const p of pts) c.lineTo(...p);
    c.closePath();
  };
  const hue = (h, l = 75) => 'hsl(' + (h % 360 + 360) % 360 + ',100%,' + l + '%)';
  function rays(t, k) {
    if (!k) return;
    c.save();
    c.globalAlpha = k * k;
    let g = c.createRadialGradient(0, 0, 45, 0, 0, 305);
    ['#fff6bb', '#fc586fb0', '#fc541a00'].forEach((a, i) => g.addColorStop(i / 2, a));
    c.fillStyle = g;
    c.fillRect(-320, -340, 640, 680);
    for (let side = 0; side < 2; side++) {
      c.rotate(P / 2);
      c.save();
      c.scale(1, k);
      for (let j = -15; j <= 15; j++) {
        let grad = c.createLinearGradient(-300, 0, 300, 0);
        for (let i = 0; i <= 20; i++) {
          let l = i * 0.05;
          grad.addColorStop(l, 'hsla(' + (48 + 14 * sin(i + t * 4) + ((j + 30) % 7 === 0 ? 166 : 0) + 10 * cos(j + t * 5)) + ',100%,' + (66 + 20 * sin(i * 3 + j - t * 6)) + '%,' + min(1, i / 4, (20 - i) / 4) + ')');
        }
        c.beginPath();
        for (let x = -300; x <= 300; x += 3) {
          let f = x * .04 - t * 3 + side,
            jj = j / 15;
          c.lineTo(x, jj * (46 + 9 * sin(f) + 6 * cos(1.7 * f + j * .16)) + 8 * sin(1.3 * f + jj) + 3 * cos(3 * f + jj * 8) + 1.4 * sin(7 * f + j * .4));
        }
        c.strokeStyle = grad;
        c.lineWidth = 7 * k;
        c.stroke();
      }
      c.restore();
    }
    c.restore();
  }
  function fire(x, y, a, t) {
    if (a <= 0) return;
    c.save();
    c.translate(x, y);
    c.scale(a, a);
    let g = c.createRadialGradient(0, -16, 0, 0, -16, 44);
    g.addColorStop(0, '#a8faff');
    g.addColorStop(.4, '#6251ff99');
    g.addColorStop(1, '#932dff00');
    dot(0, -16, 44, 44, g);
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.moveTo(0, 0);
      let h = 37 + 5 * sin(10 * t);
      c.bezierCurveTo(-20, -4, -1, -18, -3, -26);
      c.quadraticCurveTo(0, -25, 4 * sin(9 * t), -h);
      c.bezierCurveTo(11, -15, 14, -4, 0, 0);
      c.fillStyle = ['#1051ff', '#21ecff', '#e1ffff'][i];
      c.fill();
      c.scale(.65, .68);
    }
    c.restore();
  }
  let q = win(t, .48, 2.52, 5.48, 7.52),
    e = win(t, .95, 2.7, 5.3, 7.05),
    a = win(t, .32, 2.14, 5.86, 7.68),
    k = win(t, 1.23, 2.94, 5.06, 6.77);
  c.save();
  c.translate(300, 330 + 5 * cos(T * t / 8) - 20 * q + 6 * q * sin(4 * t));
  rays(t, k);
  for (let s of [-1, 1]) {
    c.save();
    c.globalAlpha *= 1 - r(q, .44, .84);
    c.translate(s * 30, 86);
    c.scale(1, 1 - .94 * q);
    path([[0, 0], [-8, 48], [20, 35], [15, 66]], 11);
    c.restore();
    for (let j of [1, -1, 0]) {
      let w = j === 0 ? a : win(t, .82 + j * .12, 2.42 + j * .12, 5.58 - j * .12, 7.18 - j * .12);
      if (j && !w) continue;
      c.save();
      c.scale(s, 1);
      c.globalAlpha *= j ? r(w, 0, .4) : 1;
      let X = mix(103, 218 + 27 * j + 6 * sin(3 * t + s + j), w),
        Y = mix(49, -70 + 78 * j + 9 * sin(3 * t + s * 2 + j), w),
        u = 58 + j * 32,
        v = j === -1 ? -59 : j === 0 ? 29 : 110;
      let b = mix(132, X, w),
        d = mix(6, Y + 42, w);
      stroke(() => {
        c.moveTo(mix(46, u, w), mix(13, v, w));
        c.quadraticCurveTo(mix(172, (u + b) / 2, w), mix(-26, (d + v) / 2, w), b, d);
        c.lineTo(X, Y);
      }, 10);
      c.save();
      c.translate(X, Y);
      c.rotate((1 - w) * -1.6);
      dot(0, 0, 7, 6, '#110e0c');
      for (let f of [-1, 0, 1]) line(0, 1, f * 9, -6 + 3 * (1 - Math.abs(f)), 5, '#100d10', false);
      c.restore();
      fire(X, Y - 7, win(t, 1.65 + .19 * j, 2.5 + .19 * j, 5.5 - .19 * j, 6.35 - .19 * j), t + j + s * .4);
      c.restore();
    }
  }
  let top = -111 - 45 * q,
    base = 96 + 47 * q,
    half = 112 + 57 * q,
    split = top + (base - top) * .43,
    ey = mix(-19, top + 80, q);
  c.save();
  c.translate(0, top - 3);
  c.scale(1 - .55 * q, 1 - .55 * q);
  let z = img.width / 540;
  c.drawImage(img, 227 * z, 56 * z, 93 * z, 123 * z, -47, -123, 93, 123);
  c.restore();
  let ink = win(t, .92, 1.96, 6.04, 7.08);
  if (ink < 1) {
    c.save();
    c.globalAlpha *= 1 - ink ** 4;
    poly([[0, top - 4], [-half, base], [half, base]]);
    c.lineJoin = 'round';
    c.lineWidth = 6;
    c.strokeStyle = '#fffddd';
    c.shadowColor = '#ffea66';
    c.shadowBlur = 14;
    c.stroke();
    c.fillStyle = '#fff758';
    c.fill();
    c.shadowBlur = 0;
    c.clip();
    for (let y = base - 22; y > base - 76; y -= 22) {
      line(-half, y, half, y, 1.85, brickColor, false);
      for (let x = -140 + (base - y) % 44; x < half; x += 58) line(x, y, x, y + 22, 1.85, brickColor, false);
    }
    c.restore();
  }
  if (ink > 0) {
    c.save();
    c.globalAlpha = 1 - (1 - ink) ** 3;
    function face(pts, col, edge) {
      poly(pts);
      c.shadowBlur = 10;
      c.shadowColor = '#fcbcff';
      c.strokeStyle = edge;
      c.lineWidth = 1.6;
      c.stroke();
      c.shadowBlur = 0;
      c.fillStyle = col;
      c.fill();
    }
    function tier(lo, hi, phase, rows) {
      let angle = phase + t * 1.48;
      function pt(n, l) {
        let h = l,
          y = mix(top, base, h),
          R = h * half;
        return [R * cos(n), y - R * .085 * e * sin(n)];
      }
      let A = Array.from({
        length: 4
      }, (_, i) => angle + i * P / 2);
      face(A.map(n => pt(n, hi)), '#080411', '#ffceef');
      for (let n of A) {
        let m = n + P / 2;
        if (sin(n) + sin(m) <= 0) continue;
        let color = hue(130 * t + 150 * cos(n) + phase * 80);
        face([pt(n, lo), pt(m, lo), pt(m, hi), pt(n, hi)], '#06040b', color);
        let uv = (x, y) => {
          let b = pt(n, mix(lo, hi, y)),
            d = pt(m, mix(lo, hi, y));
          return b.map((v, i) => mix(v, d[i], x));
        };
        for (let i = 0; i < rows; i++) {
          let y = i / rows;
          if (i) line(...uv(0, y), ...uv(1, y), 1.65, color, false);
          for (let j = 1 - i % 2 * .5; j < 4; j++) line(...uv(j / 4, y), ...uv(j / 4, y + 1 / rows), 1.55, color, false);
        }
      }
    }
    tier(.775, 1, .4, 4);
    tier(.525, .688, 1.4, 3);
    face([[0, top], [-half * .43, split], [0, split + 12 * e], [half * .43, split]], '#08050b', '#fff7cd');
    c.restore();
  }
  c.save();
  c.translate(0, mix(50, split + 18, q));
  c.scale(1 - .33 * q, 1 - .33 * q);
  c.shadowBlur = 6 * q;
  c.shadowColor = "#ffe8ac";
  poly([[-26, -14], [26, 14], [26, -14], [-26, 14]]);
  c.fillStyle = '#090608';
  c.fill();
  c.restore();
  c.save();
  c.translate(0, ey);
  let blink = 1 - .96 * (win(t, .61, .8, .82, 1.18) + win(t, 6.82, 7.18, 7.2, 7.39));
  c.scale(1 - .22 * q, blink * (1 - .32 * q));
  for (let i = -2; i <= 2; i++) {
    let y = -31 + 2 * i * i;
    line(i * 10, y, i * 13, y - 12, 1.8, '#0c0907', false);
  }
  for (let i = -1; i <= 1; i++) line(i * 15, 29, i * 19, 38, 1.7, '#0c0907', false);
  c.beginPath();
  c.moveTo(-42, 0);
  c.bezierCurveTo(-24, -43, 24, -43, 42, 0);
  c.bezierCurveTo(24, 43, -24, 43, -42, 0);
  c.shadowColor = '#ffc432';
  c.shadowBlur = ink * 18;
  c.fillStyle = '#fffcfa';
  c.fill();
  c.shadowBlur = 0;
  c.lineWidth = 2;
  c.strokeStyle = '#141018';
  c.stroke();
  dot(0, 2, 5.5 - 2 * q, 21, '#070608');
  c.restore();
  c.restore();
}

