// SPDX-License-Identifier: GPL-3.0-only
import { billEye } from '../bill-layout.mjs';

// 12, 15 and 16 use a 540-unit coordinate system on the current pose.
function createCanvas(width, height) {
  return Object.assign(document.createElement('canvas'), {
    width,
    height
  });
}
const PI = Math.PI,
  T = 2 * PI,
  {
    sin,
    cos,
    min,
    max,
    abs,
    floor
  } = Math,
  S = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x),
  cl = (x, a, b) => S((x - a) / (b - a)),
  env = (p, a, b) => cl(p, 0, a) * cl(p, 1, b);
let seed = 211;
const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const canvas = (w, h = w) => createCanvas(w, h);
function tex(fn) {
  let a = canvas(540),
    k = a.getContext('2d');
  fn(k);
  return a;
}
function path(c, pts) {
  c.beginPath();
  for (let [x, y] of pts) c.lineTo(x, y);
  c.closePath();
}
function line(c, pts, color, w = 2) {
  c.strokeStyle = color;
  c.lineWidth = w;
  c.beginPath();
  for (let [x, y] of pts) c.lineTo(x, y);
  c.stroke();
}
function circ(c, x, y, w, h, col) {
  c.beginPath();
  c.ellipse(x, y, w, h, 0, 0, T);
  c.fillStyle = col;
  c.fill();
}
function sparkle(c, x, y, z, col) {
  c.fillStyle = col;
  path(c, [[x, y - z], [x + z * .2, y - z * .2], [x + z * .79, y], [x + z * .2, y + z * .2], [x, y + z], [x - z * .2, y + z * .2], [x - z * .79, y], [x - z * .2, y - z * .2]]);
  c.fill();
}
const dots = Array.from({
  length: 360
}, () => [rand() * 540, rand() * 540, rand() * 2.2 + .4, rand() * T]);
function eye(c, x, y, s, open, offset, col = '#fffdf2', iris = '#09091b', angle = 0) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.scale(s, s);
  c.lineWidth = 3.3;
  c.strokeStyle = '#100c1e';
  c.beginPath();
  c.moveTo(-44, 0);
  c.bezierCurveTo(-22, -45 * open, 22, -45 * open, 44, 0);
  c.bezierCurveTo(22, 45 * open, -22, 45 * open, -44, 0);
  c.fillStyle = col;
  c.fill();
  c.stroke();
  c.clip();
  circ(c, offset, 0, 6, 23, iris);
  c.restore();
}
let scan, scanKey, universe;
function outline(src) {
  if (scan && scanKey === src.src) return scan;
  scanKey = src.src;
  scan = tex(c => {
    c.drawImage(src, 0, 0, 540, 540);
    let pix = c.getImageData(0, 0, 540, 540),
      d = pix.data,
      v = d.slice();
    for (let i = 0; i < d.length; i += 4) {
      if (!v[i + 3]) continue;
      let t = 0;
      for (let j of [-4320, 4320, 8, -8]) if (i + j >= 0 && i + j < d.length) t = max(t, abs(v[i + 3] - v[i + j + 3]), abs(v[i] - v[i + j]));
      let k = min(1, t / 80),
        l = floor(i / 2160) % 9 < 2 ? 35 : 0;
      d[i] = 9 + k * 134;
      d[i + 1] = 39 + k * 215 + l;
      d[i + 2] = 72 + k * 183 + l;
      d[i + 3] = min(255, v[i + 3] * 1.3);
    }
    c.putImageData(pix, 0, 0);
  });
  return scan;
}
function starfield() {
  universe = tex(c => {
    let g = c.createLinearGradient(0, 180, 0, 400);
    g.addColorStop(0, '#1b103a');
    g.addColorStop(.49, '#743696');
    g.addColorStop(1, '#0e1737');
    c.fillStyle = g;
    c.fillRect(0, 0, 540, 540);
    for (let [x, y, z] of dots) circ(c, x, y, z, z, '#eedafa');
  });
  return universe;
}
export function drawTransformation(e, image, frame, layout) {
  const {
    variant,
    progress: p,
    pose,
    strength
  } = frame;
  if (variant === 'cascade') return drawCascade(e, image, frame);
  e.scale(1 / 540, 1 / 540);
  const power = min(1, strength * 1.6);
  e.globalAlpha = power;
  if (variant === 'scan') {
    const tick = floor(p * 16),
      scan = outline(image);
    let y = 530 * p,
      h = 205 * env(p, .2, .7);
    e.save();
    e.beginPath();
    e.rect(0, y - h * .5, 540, h);
    e.clip();
    for (let k = 0; k < 55; k++) {
      let dx = sin(k * 5 + tick) * 6 + (k % 7 === 0 ? 19 : 0);
      e.drawImage(scan, 0, k * 10, 540, 10, dx, k * 10, 540, 10);
    }
    e.restore();
    e.globalAlpha = power * env(p, .16, .79);
    for (let s of [-1, 1]) {
      let Y = y + s * h / 2;
      e.shadowBlur = 12;
      e.shadowColor = '#26edff';
      line(e, [[105, Y], [435, Y]], '#92faff', 2.4);
      for (let a of [103, 437]) line(e, [[a, Y - 7], [a, Y + 7]], '#a2ffff', 3);
    }
    return;
  }
  const center = billEye(pose, {
    x: 0,
    y: 0,
    scale: 1
  }, {
    x: 0,
    y: 0
  }, {
    x: .5,
    y: .5
  });
  if (!center) return;
  const x = center.x * 540 / 1254,
    y = center.y * 540 / 1254;
  const angle = center.angle * PI / 180 + (pose === 'pose-ceiling-upside-down' ? PI : 0);
  function align() {
    e.translate(x, y);
    e.rotate(angle);
    e.translate(-272, -275);
  }
  if (variant === 'cosmos') {
    let q = env(p, .29, .7);
    e.save();
    const [ax, ay, bx, by, cx, cy] = layout?.body ?? [136, 91.5, 80.5, 195, 191.5, 195];
    const vertical = value => (layout?.flipY ? 270 - value : value) * 2;
    path(e, [[ax * 2, vertical(ay)], [bx * 2, vertical(by)], [cx * 2, vertical(cy)]]);
    e.clip();
    align();
    universe ??= starfield();
    e.beginPath();
    e.arc(272, 275, 177 * q, 0, T);
    e.clip();
    e.drawImage(universe, 0, 0);
    for (let [x, y, z, a] of dots) if (x > 151 && x < 391) sparkle(e, x, y, 2 * z * (1 + sin(a + p * 9)), '#ffe9fa');
    e.save();
    e.translate(272, 275);
    e.rotate(p * 1.6);
    for (let n = 0; n < 6; n++) {
      e.rotate(.38);
      e.beginPath();
      e.ellipse(0, 0, 63 + n * 12, 32 + n * 6, 0, 0, T);
      e.lineWidth = 1.6;
      e.strokeStyle = '#f9c2ff66';
      e.stroke();
    }
    e.restore();
    eye(e, 272, 275, 1 + q * .5, 1, 13 * sin(p * T), '#100b20', '#ffda6d');
    e.restore();
  } else {
    align();
    let q = env(p, .22, .79);
    let eyes = [[211, 364, .46, -.1], [333, 364, .46, .1], [272, 218, .44, 0], [116, 250, .71, -.26], [423, 250, .71, .26], [157, 159, .5, -.35], [383, 159, .5, .35], [98, 404, .55, .3], [446, 404, .55, -.3]];
    for (let j = 0; j < eyes.length; j++) {
      let [x, y, s, a] = eyes[j],
        v = env(p - j * .023, .14, .57) * cl(p, 1, .76);
      if (!v) continue;
      let o = 1 - .97 * max(0, 1 - abs(p - .44 - j * .018) * 19);
      if (j > 2) {
        e.shadowColor = '#ffcc43';
        e.shadowBlur = 11;
      }
      eye(e, x, y, s * v, o, -16 * sin(7 * p + j * .7), '#fffbe6', '#100814', a);
      e.shadowBlur = 0;
    }
    e.globalAlpha = q * power;
    eye(e, 272, 275, 1, 1, 13 * q * sin(7 * p));
  }
}

// Cache the two source poses for the current character revision. Keep the
// existing portrait visible until both images have decoded.
let artwork;
function drawCascade(ctx, image, {
  tick,
  ticks,
  strength
}) {
  if (!ticks || !image.src) return false;
  const root = new URL('.', image.src).href;
  if (artwork?.root !== root) {
    function load(name) {
      const sprite = new Image();
      sprite.src = root + 'sprite-' + name + '.png' + new URL(image.src).search;
      return sprite;
    }
    artwork = {
      root,
      neutral: load('neutral'),
      inverted: load('pose-ceiling-upside-down')
    };
  }
  const {
    neutral,
    inverted
  } = artwork;
  if (![neutral, inverted].every(s => s.complete && s.naturalWidth)) return false;
  artwork.render ??= createCascade(neutral, inverted);
  const [end,, length] = ticks.at(-1);
  if (tick < ticks[1][0] || tick >= end + length) return false;
  const surface = artwork.render(tick, ticks);
  ctx.clearRect(0, 0, 1, 1);
  ctx.globalAlpha = min(1, strength * 2);
  ctx.drawImage(surface, 0, 0, 1, 1);
  return true;
}

// 17C uses a padded 720px surface so the pyramid stack and torn strips
// can extend past the usual silhouette without clipping.
function createCascade(neutral, inverted) {
  let seed = 111;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const A = canvas(720),
    B = canvas(720),
    a = A.getContext('2d', {
      willReadFrequently: true
    }),
    b = B.getContext('2d');
  function palette(img, body, ink, rim, brick) {
    let temp = createCanvas(540, 540),
      g = temp.getContext('2d');
    g.drawImage(img, 0, 0, 540, 540);
    if (!body) return temp;
    let v = g.getImageData(0, 0, 540, 540),
      d = v.data;
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const r = d[i],
        y = d[i + 1],
        z = d[i + 2],
        alpha = d[i + 3];
      let tone = z > 180 && r > 180 ? rim : r < 110 ? ink : y < 230 && z < 145 ? brick : body;
      if (alpha < 160) tone = rim;
      let grain = (rnd() - .5) * 12;
      for (let k = 0; k < 3; k++) d[i + k] = tone[k] + grain;
    }
    g.putImageData(v, 0, 0);
    return temp;
  }
  let graphics = {},
    black = [9, 7, 10],
    red = [211, 12, 17],
    blood = [94, 0, 4];
  function prep(n, u) {
    graphics.base = palette(n);
    graphics.red = palette(n, red, black, [255, 104, 75], blood);
    graphics.void = palette(u, [6, 6, 9], [7, 7, 9], [255, 121, 88], [86, 69, 67]);
    graphics.many = palette(u, [152, 13, 28], black, [255, 145, 111], [47, 7, 7]);
    graphics.ochre = palette(n, [211, 171, 56], black, [255, 224, 137], [113, 77, 32]);
    graphics.blue = palette(u, [15, 30, 139], [56, 102, 243], [95, 182, 242], [107, 149, 232]);
  }
  function trace(pts, w, col) {
    a.beginPath();
    for (let [x, y] of pts) a.lineTo(x, y);
    a.lineWidth = w;
    a.strokeStyle = col;
    a.stroke();
  }
  function lens(x, y, size, theta, fill, iris, shift, bolt = 0, squeeze = 1) {
    a.save();
    a.translate(x, y);
    a.rotate(theta);
    a.scale(size, size * squeeze);
    for (let sign of [-1, 1]) for (let i = -2; i <= 2; i++) {
      let k = 31 - i * i * 3;
      trace([[i * 13, k * sign], [i * 16, (k + 10) * sign]], 1.8, '#0c090a');
    }
    a.beginPath();
    a.moveTo(-44, 0);
    a.bezierCurveTo(-26, -46, 24, -46, 44, 0);
    a.bezierCurveTo(25, 46, -28, 46, -44, 0);
    a.closePath();
    a.fillStyle = fill;
    a.fill();
    a.lineWidth = 2.1;
    a.strokeStyle = '#100a08';
    a.stroke();
    a.clip();
    a.translate(shift, 0);
    a.shadowColor = iris;
    a.shadowBlur = bolt ? 8 : 1;
    if (bolt) trace([[8, -19], [-3, -7], [3, -2], [-5, 7], [0, 10], [-8, 21]], 4, iris);else {
      a.beginPath();
      a.ellipse(0, 0, 3.8, 22, 0, 0, 7);
      a.fillStyle = iris;
      a.fill();
    }
    a.restore();
  }
  let grain = createCanvas(280, 280),
    gc = grain.getContext('2d');
  let seed2 = 419;
  const noise = () => (seed2 = seed2 * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 20000; i++) {
    gc.fillStyle = noise() < .5 ? '#ffffff26' : '#00000039';
    gc.fillRect(noise() * 280, noise() * 280, noise() * 2, noise() * 2);
  }
  function polygon(pts, fill, width, color) {
    a.beginPath();
    for (let [x, y] of pts) a.lineTo(x, y);
    a.closePath();
    a.fillStyle = fill;
    a.fill();
    a.lineWidth = width;
    a.strokeStyle = color;
    a.stroke();
  }
  // Project three independently turning pyramids, culling back faces.
  function stack(t) {
    const phase = t * 2 * PI / 48;
    for (let k = 2; k >= 0; k--) {
      a.save();
      const u = phase + k * 2.08;
      const yaw = [.12, .39, -.31][k] + phase * (k === 1 ? -1 : 1) + .09 * sin(u * 2);
      let pitch = -.31 + .048 * cos(u);
      a.translate(270 + sin(u) * 11, 268 + 184 * (1 - k) + 6 * cos(u));
      a.rotate(.077 * sin(u));
      const s = [1.06, 1, .95][k];
      a.scale(s, s);
      const r = 111,
        H = 140;
      let apex = [0, -H * cos(pitch) + 48];
      let corners = Array.from({
        length: 4
      }, (_, j) => [r * cos(yaw + j * PI / 2), 48 + r * sin(pitch) * sin(yaw + j * PI / 2)]);
      for (let n = 0; n < 4; n++) {
        let h = corners[n],
          l = corners[(n + 1) % 4];
        let dx = h[0] - l[0],
          dy = h[1] - l[1],
          xx = (l[0] + h[0]) / 2,
          yy = (l[1] + h[1]) / 2;
        if (dx * (yy - apex[1]) <= dy * xx) continue;
        let light = .5 - .46 * xx / 78,
          L = floor(67 + 105 * light);
        let g = a.createLinearGradient(0, -95, 0, 85);
        g.addColorStop(0, 'rgb(' + (L + 29) + ',' + (L + 28) + ',' + (L + 34) + ')');
        g.addColorStop(1, 'rgb(' + (L - 18) + ',' + (L - 17) + ',' + (L - 9) + ')');
        polygon([apex, l, h], g, 1.8, '#11101a');
        a.save();
        a.clip();
        a.transform(dx / 157, dy / 157, xx / 140, (yy - apex[1]) / 140, ...apex);
        a.globalAlpha = .72;
        a.drawImage(grain, -80, 0, 160, 146);
        a.globalAlpha = 1;
        let X = 0,
          Y = 79;
        a.beginPath();
        a.ellipse(X, Y, 30, 35, 0, 0, PI * 2);
        a.fillStyle = '#eeeae1';
        a.fill();
        a.strokeStyle = '#191821';
        a.lineWidth = 2.1;
        a.stroke();
        let f = sin(phase * 2 + 2 * k) > .15 ? 1 : -1;
        a.beginPath();
        a.ellipse(6 * f - xx * .115, Y - 8 + 5 * cos(phase + k), 3.7, 7, 0, 0, PI * 2);
        a.fillStyle = '#090910';
        a.fill();
        a.restore();
      }
      polygon(corners, '#23232e', 2, '#0a0a11');
      for (let j = 0; j < 4; j++) trace([corners[j], [0, 48]], 1, '#111219');
      let front = corners.slice().sort((a, b) => a[1] - b[1])[0];
      if (front && abs(front[0]) < 64) trace([front, apex], 1.2, '#dcdada77');
      a.restore();
    }
  }
  function render(m, j) {
    a.clearRect(0, 0, 720, 720);
    a.save();
    let tilt = 0,
      zoom = 1,
      dy = 0;
    if (m === 'red') {
      zoom = 1.08 + min(j, 17) * .016;
      tilt = -.127 + j * .003;
      dy = 11;
    }
    if (m === 'frost') {
      zoom = .98;
      dy = 5;
    }
    if (m === 'many') {
      zoom = 1.13;
      tilt = .155 + .02 * sin(j * .46);
    }
    if (m === 'blue') {
      zoom = .99;
      tilt = -.14;
    }
    if (m === 'void') {
      zoom = 1.08;
      tilt = -.055;
    }
    if (m === 'ochre') {
      zoom = 1.22;
      tilt = .18;
    }
    a.translate(360, 360 + dy);
    a.rotate(tilt);
    a.scale(zoom, zoom);
    a.translate(-270, -270);
    function body(mode) {
      a.save();
      if (['void', 'many', 'blue'].includes(mode)) {
        a.translate(540, 540);
        a.rotate(PI);
      }
      a.drawImage(graphics[mode], 0, 0);
      a.restore();
    }
    if (m === 'frost') {
      stack(j);
    } else {
      body(m);
      if (m === 'red') {
        lens(270, 275, 1.18, -.045, '#080608', '#ffd825', j < 9 ? 3 : -4, 1, 1.01);
      }
      if (m === 'void') {
        lens(269, 240, 1.10, .045, '#ef100d', '#0b0202', j < 9 ? -7 : j < 19 ? 9 : 0, 0, 1.13);
      }
      if (m === 'blue') lens(269, 240, 1.10, 0, '#060611', '#e5c751', 3, 1);
      if (m === 'ochre') lens(270, 275, 1.25, 0, '#fffbd9', '#4f1b08', 7, 0, 1.14);
      if (m === 'many') {
        for (let [x, y, s, ang, d] of [[269, 240, 1.07, 0, 0], [222, 302, .53, -.42, 4], [312, 291, .47, .43, 3], [340, 344, .46, -.08, 6], [210, 351, .37, .31, 5], [267, 190, .25, -.05, 7]]) {
          let openness = d ? min(1, max(.04, (j - d + 2) / 4)) : 1;
          lens(x, y, s, ang, '#ede5b1', '#110508', j < 11 ? 6 - d * 1.6 : -10 + d, 0, openness);
        }
      }
    }
    a.restore();
  }
  prep(neutral, inverted);
  let lastTick, lastTicks;
  return function frame(t, ticks) {
    if (lastTick === t && lastTicks === ticks) return B;
    lastTick = t;
    lastTicks = ticks;
    seed = 101 + t * 556;
    let idx = ticks.findLastIndex(r => r[0] <= t),
      [start, m, len] = ticks[idx],
      k = t - start,
      fx = k < len,
      old = fx && k < len / 2;
    render(old ? ticks[idx - 1][1] : m, k - len);
    b.clearRect(0, 0, 720, 720);
    let scratch = fx || [28, 35, 54, 78, 83, 93, 119, 128].includes(t);
    if (!scratch) b.drawImage(A, 0, 0);else if (fx && (k === 2 || k === 3 && len > 4)) {
      let p = a.getImageData(0, 0, 720, 720).data;
      for (let y = 14; y < 701;) {
        let h = floor(7 + rnd() * 24),
          dx = floor(rnd() * 13 - 6) * 12;
        for (let x = 45; x < 676;) {
          let w = 8 + floor(rnd() * 4) * 12,
            i = (720 * y + x) * 4;
          if (p[i + 3] > 95 && rnd() > .08) {
            b.fillStyle = 'rgb(' + p[i] + ',' + p[i + 1] + ',' + p[i + 2] + ')';
            b.fillRect(x + dx, y, w + 1, h);
            b.strokeStyle = '#e7e2beaf';
            b.lineWidth = 1.2;
            b.strokeRect(x + dx, y, w, h);
          }
          x += w;
        }
        y += h;
      }
    } else {
      if (fx && k === 0) {
        let im = a.getImageData(0, 0, 720, 720),
          d = im.data;
        for (let i = 0; i < d.length; i += 4) {
          if (!d[i + 3]) continue;
          let v = rnd() * 227;
          d[i] = d[i + 1] = d[i + 2] = v;
        }
        a.putImageData(im, 0, 0);
      }
      for (let y = 0; y < 720;) {
        let h = min(720 - y, 1 + floor(rnd() ** 2 * 68)),
          dx = rnd() < .32 ? 0 : (rnd() - .5) * (fx ? 206 : 55);
        b.drawImage(A, 0, y, 720, h, dx, y, 720, h);
        if (rnd() < .18) {
          b.fillStyle = '#ffe9ce75';
          b.fillRect(130 + rnd() * 350, y, 18 + rnd() * 165, 1.5);
        }
        y += h;
      }
    }
    return B;
  };
}
