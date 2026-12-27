// SPDX-License-Identifier: GPL-3.0-only
// Coordinates are in the same 600-unit design space as the other Bill idles.
const P = Math.PI,
  T = 2 * P,
  { sin, cos, min, max } = Math;
const black = '#0c090a';
const mix = (a, b, t) => a + (b - a) * t,
  S = (t) => ((t = Math.min(1, Math.max(0, t))), t * t * (3 - 2 * t)),
  r = (x, a, b) => S((x - a) / (b - a)),
  win = (x, a, b, d, e) => r(x, a, b) - r(x, d, e);

export function toolsFor(c) {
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
  const line = (x, y, X, Y, w, col, glow) =>
    stroke(
      () => {
        c.moveTo(x, y);
        c.lineTo(X, Y);
      },
      w,
      col,
      glow,
    );
  function path(p, w = 11, col = '#0c090b', glow = true) {
    stroke(
      () => {
        for (let a of p) c.lineTo(...a);
      },
      w,
      col,
      glow,
    );
  }
  return { dot, stroke, line, path };
}

const painters = new WeakMap();
function scenesFor(c) {
  const { dot, line, path, stroke } = toolsFor(c);
  function palm(x, y, rot = 0) {
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    c.shadowBlur = 6;
    c.shadowColor = '#ffed9f';
    dot(0, 0, 10, 10, '#ffd978');
    c.shadowBlur = 0;
    dot(0, 0, 10, 10, black);
    for (let j of [-6, 0, 6]) line(j, 2, j, -8, 5, black, false);
    c.restore();
  }
  function hat(img, x, y, rot = 0) {
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    const k = (img.naturalWidth || img.width) / 540;
    c.drawImage(img, 227 * k, 56 * k, 93 * k, 123 * k, -47, -123, 93, 123);
    c.restore();
  }
  function triangle(img, b = 0, laughing = false) {
    c.beginPath();
    c.moveTo(-6, -102);
    c.quadraticCurveTo(0, -113, 6, -102);
    c.lineTo(111, 86);
    c.quadraticCurveTo(116, 96, 103, 96);
    c.lineTo(-103, 96);
    c.quadraticCurveTo(-116, 96, -111, 86);
    c.closePath();
    c.fillStyle = '#fffa64';
    c.shadowColor = laughing ? '#fff883' : '#ffea86';
    c.shadowBlur = 12 + 19 * b;
    c.fill();
    c.shadowBlur = 0;
    c.lineWidth = 5;
    c.strokeStyle = '#fff9c1';
    c.stroke();
    c.clip();

    c.drawImage(img, -272, -294, 540, 540);
    if (b) {
      c.globalAlpha = b * 0.55;
      c.fillStyle = '#ffffe4';
      c.fillRect(-120, -120, 240, 240);
      c.globalAlpha = 1;
      c.save();
      c.beginPath();
      c.moveTo(-28, 35);
      c.lineTo(24, 65);
      c.lineTo(24, 35);
      c.lineTo(-28, 65);
      c.closePath();
      c.clip();
      c.drawImage(img, -272, -294, 540, 540);
      c.restore();
    }
  }
  function body(img, dx, dy, lid, b = 0, laughing = false, patchHeight = 87) {
    c.save();
    triangle(img, b, laughing);
    c.fillStyle = '#fdf854';
    c.fillRect(-44, -66, 88, patchHeight);
    if (b) {
      c.globalAlpha = b * 0.55;
      c.fillStyle = '#ffffe4';
      c.fillRect(-44, -66, 88, patchHeight);
      c.globalAlpha = 1;
    }
    c.save();
    c.translate(0, -19);
    const edge = lid * 7,
      hi = mix(-43, -14, lid),
      lo = mix(43, -14, lid);
    c.beginPath();
    c.moveTo(-42, edge);
    c.bezierCurveTo(-24, hi, 24, hi, 42, edge);
    c.bezierCurveTo(24, lo, -24, lo, -42, edge);
    c.fillStyle = '#fffcfb';
    c.fill();
    c.lineWidth = 2.2;
    c.strokeStyle = black;
    c.stroke();
    c.save();
    c.clip();
    dot(dx, dy + 2, 5, 20, black);
    c.restore();
    if (laughing && lid > 0.55) {
      c.save();
      c.globalAlpha = r(lid, 0.55, 1);
      stroke(
        () => {
          c.moveTo(-39, -6);
          c.quadraticCurveTo(0, -51, 39, -6);
        },
        2.3,
        black,
        false,
      );
      stroke(
        () => {
          c.moveTo(-37, 14);
          c.quadraticCurveTo(0, 43, 37, 14);
        },
        2.3,
        black,
        false,
      );
      c.restore();
    }
    for (let n = -2; n <= 2; n++) {
      let y = mix(-31 + 2 * n * n, -9 + 1.6 * n * n, lid);
      line(11 * n, y, 14 * n, y - 11, 2, black, false);
    }
    for (let n = -1; n <= 1; n++) {
      let y = mix(31 - 3 * n * n, -9 + 2 * n * n, lid);
      line(n * 15, y, n * 17, y + 9, 2, black, false);
    }
    c.restore();
    c.restore();
  }
  function hand(x, y, angle = 0) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.shadowBlur = 5;
    c.shadowColor = '#ffe892';
    dot(0, 0, 9, 8, '#110d09');
    c.shadowBlur = 0;
    for (let i = -1; i < 2; i++) line(i * 5, 1, i * 5 + 1, -6, 5, black, false);
    c.restore();
  }
  function tipHat(img, t) {
    const beat = (T * t) / 5,
      reach = win(t, 0.58, 1.14, 3.8, 4.32),
      lift = win(t, 1.14, 1.56, 3.38, 3.8);
    const flourish = win(t, 1.45, 2.1, 2.88, 3.48),
      bow = win(t, 1.68, 2.26, 2.75, 3.36);
    const tilt = 0.035 * sin(beat) - 0.22 * bow + 0.075 * reach;
    const x = 310 + 64 * flourish,
      y = 337 + 8 * sin(beat * 2) + 18 * reach + 17 * bow;
    c.save();
    c.translate(x, y);
    c.rotate(tilt);
    for (let sign of [-1, 1]) {
      let sx = sign * 31;
      path(
        [
          [sx, 90],
          [sx - 12 + 8 * bow, 139],
          [sx + 13, 125],
          [sx + 8 + 7 * sin(beat), 161],
        ],
        11,
      );
    }
    const other = [83 + 8 * bow, 40];
    path([[48, -4], [130, 8 - 14 * bow], other]);
    dot(...other, 9, 10, '#0c090b');
    const hatX = -1 - 32 * lift - 161 * flourish,
      hatY = -115 - 62 * lift + 196 * flourish,
      rot = -0.18 * lift - 1.42 * flourish;
    let edge = [hatX - 24 * cos(rot), hatY - 24 * sin(rot)];
    let wx = mix(-86, edge[0], reach) - 82 * sin(P * reach),
      wy = mix(42, edge[1], reach) - 21 * sin(P * reach);
    const elbowX = -129 - 12 * flourish - 28 * lift,
      elbowY = 6 - 109 * reach + 162 * flourish;
    stroke(
      () => {
        c.moveTo(-49, -2);
        c.bezierCurveTo(elbowX, -36 + 165 * flourish, elbowX - 12, elbowY, wx, wy);
      },
      11,
      '#090809',
    );
    hat(img, hatX, hatY, rot);
    c.save();
    c.translate(wx, wy);
    c.rotate(rot);
    c.shadowBlur = 6;
    c.shadowColor = '#ffe892';
    dot(0, 0, 13, 11, '#ffd978');
    c.shadowBlur = 0;
    dot(0, 0, 12, 10, '#0a0909');
    for (let j of [-7, 0, 7]) line(j, 3, j, -8, 6, '#090809', false);
    c.restore();
    c.save();
    triangle(img);

    const glance = win(t, 0.32, 0.49, 1.74, 1.9) + win(t, 3.03, 3.2, 3.8, 4.08);
    const close = max(win(t, 1.86, 2.04, 2.86, 3.07), win(t, 4.28, 4.37, 4.43, 4.52));
    dot(0, -19, 30, 26, '#fafafa');
    c.save();
    c.translate(-13 * glance, -19 - 10 * glance);
    c.rotate(-0.07 * glance);
    dot(0, 0, 5, 19, '#09090b');
    c.restore();
    if (close > 0) {
      c.fillStyle = '#fffa50';
      c.fillRect(-45, -65, 90, 93);
      const top = -19 + close * 9,
        lower = -19 + close * 9;
      c.beginPath();
      c.moveTo(-42, top);
      c.quadraticCurveTo(0, -84 + close * 94, 42, top);
      c.quadraticCurveTo(0, 46 - close * 36, -42, lower);
      c.fillStyle = '#fffefc';
      c.fill();
      c.strokeStyle = '#130e10';
      c.lineWidth = 2;
      c.stroke();
      if (close < 0.97) {
        c.save();
        c.clip();
        dot(-13 * glance, -19 - 10 * glance, 5, 19, '#09090b');
        c.restore();
      }
      for (let j = -2; j <= 2; j++) {
        let v = lower + (32 - 22 * close) * (1 - ((j * 13) / 42) ** 2);
        line(13 * j, v, 15 * j, v + 9, 2, '#141116', false);
      }
      if (close > 0.45) {
        c.globalAlpha = (close - 0.45) / 0.55;
        stroke(
          () => {
            c.moveTo(-36, -25);
            c.quadraticCurveTo(-3, -60, 36, -26);
          },
          2,
          '#131111',
          false,
        );
      }
    }
    c.restore();
    c.restore();
  }
  const first = 1.4,
    step = 0.55,
    flight = 1.31;
  function tossHand(s, t) {
    let q = win(t, 0.22, 0.93, 6.99, 7.77);
    const phase = (((t - first - (s === 1 ? step : 0)) % (step * 2)) + step * 2) % (step * 2);
    let f = phase < 0.76 ? r(phase, 0, 0.76) : 1 - r(phase, 0.76, 1.1);
    return [s * mix(92, 151 + 53 * f, q), mix(42, -3 - 39 * cos((T * phase) / 1.1 + 0.59), q)];
  }
  function flame(x, y, w, t, v) {
    if (w <= 0) return;
    c.save();
    c.translate(x, y);
    c.scale(w, w);
    c.rotate(-v * 0.33);
    let g = c.createRadialGradient(0, -11, 0, 0, -11, 53);
    g.addColorStop(0, '#83fcfff5');
    g.addColorStop(0.4, '#1799ff77');
    g.addColorStop(1, '#3665ff00');
    dot(0, -11, 53, 53, g);
    let bend = 5 * sin(14 * t) + 2 * cos(23 * t);
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(-14, -1, -20, -11, -12, -29);
      c.quadraticCurveTo(-12, -22, -8, -21);
      c.bezierCurveTo(-12, -33, 4 + bend, -38, bend, -51 + 3 * cos(t * 12));
      c.bezierCurveTo(13 + bend, -39, 1, -29, 12, -24);
      c.lineTo(13, -31);
      c.bezierCurveTo(17, -23, 25, -1, 0, 0);
      c.fillStyle = ['#1165ff', '#00e6ff', '#c6ffff'][i];
      c.fill();
      c.scale(0.7, 0.71);
    }
    c.restore();
  }
  function juggle(img, t) {
    let f = win(t, 0.22, 0.93, 6.99, 7.77),
      a = win(t, 0.87, 1.38, 6.6, 7.14);
    c.save();
    c.translate(300, 352 + 6 * cos((T * t) / 8) + a * 5 * sin((((t - first) * P) / step) * 2));
    let tilt = 0.09 * a * sin(((t - first) * P) / step);
    for (let s of [-1, 1]) {
      let [x, y] = tossHand(s, t);
      c.save();
      c.rotate(tilt);
      let k = s * 30;
      path(
        [
          [k, 85],
          [k - 10 + 7 * sin(t * 5) * a, 137],
          [k + 14, 124],
          [k + 10 + 14 * sin(t * 5) * a, 159],
        ],
        11,
      );
      c.restore();
      stroke(() => {
        c.moveTo(s * 50, 4);
        c.quadraticCurveTo(
          s * mix(166, 115, f),
          mix(-32, 82, f),
          s * mix(130, 142, f),
          mix(8, 51 + y * 0.34, f),
        );
        c.lineTo(x, y);
      }, 11);
      c.save();
      c.translate(x, y);
      c.scale(s, 1);
      c.rotate((1 - f) * -1.6);
      stroke(() => {
        c.moveTo(-11, -6);
        c.quadraticCurveTo(1, 9, 13, -8);
      }, 8);
      dot(0, -1, 9, 6, '#0e0b0c');
      c.restore();
    }
    c.save();
    c.rotate(tilt);
    hat(img, 0, -114);
    c.save();
    triangle(img);

    dot(0, -18, 28, 25, '#fafafa');
    let look = win(t, 0.54, 1.16, 6.54, 7.37);
    let e = (t - first) / flight;
    dot(
      look *
        (e < 0
          ? -14
          : e > (7 * step + flight) / flight
            ? -14
            : -14 *
              cos(P * r(t, first, first + flight)) *
              cos(P * r(t, first + flight, first + flight + 7 * step))),
      -14 - look * (4 + 10 * win(t, 1.38, 1.93, 6.0, 6.55)),
      5,
      18,
      '#090809',
    );
    c.restore();
    c.restore();
    for (let n = 0; n < 8; n++) {
      let off = first + n * step,
        u = (t - off) / flight,
        s = n % 2 ? 1 : -1;
      if (u < 0 && n < 3) {
        let [x, y] = tossHand(s, t);
        flame(x, y - 7, r(t, off - 0.42, off - 0.13), t + n, 0);
      }
      if (u >= 0 && u < 1) {
        let [x, y] = tossHand(s, off),
          [X, Y] = tossHand(-s, off + flight);
        flame(
          mix(x, X, u),
          mix(y, Y, u) - 7 - 4 * u * (1 - u) * (248 + 3 * sin(n * 3)),
          1,
          t + n,
          -s * sin(P * u),
        );
      }
      if (u >= 1) {
        let [x, y] = tossHand(-s, t),
          endTime = off + flight;
        flame(
          x,
          y - 7,
          n >= 5
            ? 1 - r(t, endTime + 0.07, endTime + 0.39)
            : 1 - r(t, off + step * 3 - 0.001, off + step * 3),
          t + n,
          0,
        );
      }
    }
    c.restore();
  }

  // Pulse the fill every 360 ms. The bow stays black.
  function laugh(img, t, D) {
    const beat = (t * T) / D,
      a = win(t, 0.48, 1.31, 5.04, 5.92);
    const pulse = a * (0.5 - 0.5 * cos((T * (t - 1.28)) / 0.36));
    c.save();
    c.translate(300, 338 + (6 - 4 * a) * sin(beat * 2) - a * 7 - 2 * pulse);
    c.rotate(0.018 * sin(beat * 2) * (1 - a));
    for (let s of [-1, 1]) {
      const k = s * 30 - 9 + 3 * sin(beat * 2 + s),
        v = 4 * sin(beat * 2 + s),
        bend = s > 0 ? r(a, 0.24, 0.68) : a;
      path(
        [
          [s * 30, 88],
          [mix(k, s * 51, bend), 135 + v * (1 - a)],
          [mix(k + 25, s * 19, bend), 121 + v * (1 - a)],
          [mix(k + 21, s * 27, bend), 157 + v * (1 - a) - 2 * pulse],
        ],
        11,
      );
    }
    for (let s of [-1, 1]) {
      const x = s * (88 + 3 * pulse),
        y = 40 + 6 * a;
      stroke(() => {
        c.moveTo(s * 40, 6);
        c.quadraticCurveTo(s * 169, -38, s * 132, 6 - 5 * a);
        c.lineTo(x, y);
      });
      hand(x, y, s * 0.7);
    }
    const lid = max(
      win(t, 0.25, 0.32, 0.37, 0.45),
      win(t, 5.85, 5.93, 6, 6.11),
      win(t, 0.75, 1, 4.96, 5.25),
    );
    body(img, 0, 0, lid, pulse, true);
    for (let s of [-1, 1]) {
      c.save();
      c.globalAlpha = a;
      hand(s * (88 + 3 * pulse), 46, s * 0.7);
      c.restore();
    }
    hat(img, -1, -115);
    c.restore();
  }
  function ponder(img, t, D) {
    const beat = (t * T) / D,
      think = win(t, 0.5, 1.48, 4.91, 5.93),
      arm = win(t, 0.74, 1.45, 4.63, 5.54);
    const eye = win(t, 0.41, 0.76, 4.41, 4.7),
      twist = win(t, 0.44, 1.32, 4.75, 5.95);
    const tilt = 0.016 * sin(beat * 2) + twist * 0.335;
    const lift = win(t, 1.46, 1.98, 2.44, 2.99) + win(t, 3.38, 3.9, 4.17, 4.79);
    c.save();
    c.translate(300 + 11 * think, 337 + 6 * sin(beat * 2) - 18 * lift + 5 * think);
    c.rotate(tilt);
    for (let s of [-1, 1]) {
      let k = s * 30 - 9 + 3 * sin(beat * 2 + s),
        v = 4 * sin(beat * 2 + s);
      stroke(
        () => {
          c.moveTo(30 * s, 88);
          c.quadraticCurveTo(30 * s - 8 * think, 105, mix(k, 30 * s - 10, think), mix(135 + v, 144, think));
          c.lineTo(mix(k + 25, 30 * s + 1, think), mix(121 + v, 168, think));
          c.quadraticCurveTo(
            mix(k + 24, 30 * s - 8, think),
            mix(146 + v, 171, think),
            mix(k + 21, 30 * s - 18, think),
            mix(157 + v, 181 + 5 * s, think),
          );
        },
        11 + think * 3,
      );
    }
    const ex = mix(132, 168, think),
      ey = mix(6, 37, think);
    let hx = mix(88, 127, think),
      hy = mix(40, 76, think);
    stroke(
      () => {
        c.moveTo(48, 6);
        c.quadraticCurveTo(mix(169, 127, think), mix(-38, 32, think), ex, ey);
        c.lineTo(hx, hy);
        c.quadraticCurveTo(hx - 3, hy + 11 * think, hx + 10 * think, hy + 16 * think);
      },
      11 + 3 * think,
    );
    hand(hx + 10 * think, hy + 16 * think, 0.7 + think * 1.6);
    const elx = mix(-132, -134, arm),
      ely = mix(6, 58, arm);
    const upper = () => {
      c.moveTo(-44, 8);
      c.quadraticCurveTo(mix(-169, -117, arm), mix(-38, 40, arm), elx, ely);
    };
    stroke(upper, 11 + 3 * arm);
    const lid = max(
      win(t, 0.24, 0.31, 0.35, 0.45),
      win(t, 3.03, 3.115, 3.16, 3.25),
      win(t, 4.45, 4.54, 4.58, 4.68),
    );
    body(img, 20 * eye, -16 * eye, lid, 0);
    hat(img, -1, -115);
    const x = mix(-89, -64, arm) - 12 * sin(P * arm),
      y = mix(40, 73, arm) + 12 * sin(P * arm);
    // Finger positions relative to the wrist. Two flicks, then rest on the bow.
    const keys = [
      [0, 17, -45],
      [0.07, -8, -45],
      [0.13, 11, -45],
      [0.2, 20, -45],
      [0.27, 19, -45],
      [0.33, -7, -45],
      [0.4, 34, -39],
      [0.47, 36, -38],
      [0.87, 36, -38],
    ];
    function finger(z) {
      z = Math.max(0, z);
      for (let i = 1; i < keys.length; i++) {
        let [u, x, y] = keys[i - 1],
          [v, X, Y] = keys[i];
        if (z <= v) {
          let q = r(z, u, v);
          return [mix(x, X, q), mix(y, Y, q)];
        }
      }
      return [36, -38];
    }
    let [fx, fy] = finger(t - 1.49);
    if (t > 3.18) {
      let [gx, gy] = finger(t - 3.39);
      fx = mix(fx, gx, r(t, 3.18, 3.39));
      fy = mix(fy, gy, r(t, 3.18, 3.39));
    }
    stroke(
      () => {
        c.moveTo(elx, ely);
        c.quadraticCurveTo(mix(-110, -112, arm), mix(24, 68, arm), x, y);
      },
      11 + 4 * arm,
    );
    // Restore the uninterrupted dark silhouette where both strokes meet.
    c.save();
    c.beginPath();
    c.arc(elx, ely, 34, 0, T);
    c.clip();
    stroke(upper, 11 + 3 * arm, '#100e0b', false);
    c.restore();
    c.save();
    c.translate(x, y);
    dot(3, -2, 9 + 3 * arm, 8 + 2 * arm, black);
    line(5, 0, 9 + 9 * arm, -4 - 10 * arm, 10 + 3 * arm, black, false);
    line(4, 1, 7 + 4 * arm, -2 - 4 * arm, 10 + 3 * arm, black, false);
    let tipX = mix(2, fx, arm),
      tipY = mix(-9, fy, arm);
    let bent = r(fx, 12, 35);
    stroke(
      () => {
        c.moveTo(1, -2);
        c.bezierCurveTo(1, -8 - 17 * arm, mix(1, fx * 0.42, arm), tipY + arm * (3 - 12 * bent), tipX, tipY);
      },
      9 + 2 * arm,
      black,
      false,
    );
    c.restore();
    c.restore();
  }
  function knock(img, t, D) {
    const beat = (t * T) / D,
      approach = win(t, 0.58, 1.66, 4.52, 5.97),
      reach = win(t, 1.04, 1.86, 3.8, 4.55);
    const hits = [2, 2.4, 3.28],
      surprise = win(t, 3.28, 3.55, 4.21, 4.88);
    const hit = hits.reduce((v, z) => v + win(t, z - 0.16, z, z + 0.034, z + 0.23), 0);
    const scale = 1 + 0.31 * approach - 0.135 * surprise;
    const tilt = 0.023 * sin(beat * 2) - 0.13 * approach + 0.27 * surprise;
    const x = 300 - 41 * approach - 21 * surprise,
      y = 338 + 6 * sin(beat * 2) + 18 * approach - 10 * surprise;
    const gx = 419,
      gy = 272;
    c.save();
    c.translate(x, y);
    c.rotate(tilt);
    c.scale(scale, scale);
    for (let s of [-1, 1]) {
      let k = s * 30 - 9 + 3 * sin(beat * 2 + s),
        v = 4 * sin(beat * 2 + s);
      path(
        [
          [s * 30, 88],
          [k, 135 + v],
          [k + 25, 121 + v],
          [k + 21, 157 + v],
        ],
        11,
      );
    }
    stroke(() => {
      c.moveTo(-42, 6);
      c.quadraticCurveTo(-169, -38, -132, 6);
      c.lineTo(-88, 40);
    });
    hand(-88, 40, -0.7);
    let lid = max(
      win(t, 0.25, 0.33, 0.38, 0.48),
      win(t, 2.78, 2.85, 2.92, 3.02),
      win(t, 4.95, 5.04, 5.1, 5.23),
    );
    let gaze = win(t, 0.37, 0.57, 1.19, 1.52) + win(t, 3.31, 3.47, 4.49, 4.78);
    body(img, 20 * gaze, -7 * gaze, lid, 0);
    hat(img, -1, -115);
    let ex = 132 + reach * 25,
      ey = 6 + reach * 34;
    let X = ((gx - x) * cos(tilt) + (gy - y) * sin(tilt)) / scale,
      Y = (-(gx - x) * sin(tilt) + (gy - y) * cos(tilt)) / scale;
    let wx = mix(89, X + 17 * (1 - hit), reach) + 22 * sin(P * reach),
      wy = mix(40, Y + 27 * (1 - hit), reach);
    stroke(() => {
      c.moveTo(65, 2);
      c.quadraticCurveTo(169, -38 + 83 * reach, ex, ey);
      c.lineTo(wx, wy);
    }, 11);
    c.save();
    c.translate(wx, wy);
    c.rotate(-tilt + 0.55 * (1 - reach));
    let size = 1 + reach * (0.52 + hit * 0.72);
    c.scale(size, size);
    c.shadowBlur = 6;
    c.shadowColor = '#fff19a';
    dot(0, 3, 10, 9, black);
    c.shadowBlur = 0;
    for (let j = -1; j < 2; j++) line(6 * j, 4, 6 * j + 1, -4, 6, black, false);
    dot(-2, -3, 6 + reach * 2, 6 + reach * 2, black);
    if (reach > 0) {
      c.globalAlpha = reach;
      stroke(
        () => {
          c.moveTo(-7, -6);
          c.quadraticCurveTo(-2, -11, 3, -7);
        },
        1.4,
        '#ffe9a7',
        false,
      );
    }
    c.restore();
    c.restore();
    c.save();
    c.translate(gx, gy);
    for (let z of hits) {
      const q = (t - z) / 0.41;
      if (q < 0 || q > 1) continue;
      for (let j = 0; j < 2; j++) {
        c.globalAlpha = (1 - q) ** 2 * (j ? 0.72 : 1);
        c.beginPath();
        c.arc(0, 0, 13 + (j ? 54 : 98) * Math.sqrt(q), 0, T);
        c.strokeStyle = j ? '#fffad2' : '#82f8ff';
        c.lineWidth = 2.7 - 1.6 * q;
        c.stroke();
      }
    }
    let crack = win(t, 3.28, 3.45, 4.33, 4.83);
    if (crack) {
      c.globalAlpha = crack;
      c.lineWidth = 1.5;
      for (let i = 0; i < 6; i++) {
        c.save();
        c.rotate(i * 1.047 + 0.29 * sin(i * 7) + 0.4);
        let L = [96, 65, 41, 86, 51, 110][i] * crack;
        path(
          [
            [0, 0],
            [L * 0.3, -4],
            [L * 0.46, 3],
            [L * 0.63, -5],
            [L, -9 + i * 3],
          ],
          1.65,
          '#cae9ff',
          false,
        );
        if (i % 2)
          path(
            [
              [L * 0.46, 3],
              [L * 0.58, 16],
              [L * 0.85, 20],
            ],
            1,
            '#93b7d5',
            false,
          );
        c.restore();
      }
    }
    c.restore();
  }

  function recline(img, t, D) {
    const beat = (t * T) / D,
      rest = win(t, 0.48, 1.42, 4.92, 5.94);
    c.save();
    c.translate(300 + rest * 32, 338 + 7 * sin(beat * 2) - rest * (45 + 10 * cos(beat * 3)));
    c.rotate(0.026 * sin(beat * 2) - rest * (1.39 + 0.05 * sin(beat * 2)));
    for (let s of [-1, 1]) {
      let x = s * 30,
        k = x - 10 + 4 * sin(beat * 2 + s);
      let knee = [
        mix(k, s === 1 ? 60 : -53, rest),
        mix(135 + 5 * sin(beat * 2 + s), s === 1 ? 130 : 153, rest),
      ];
      let ankle = [
        mix(k + 25, s === 1 ? -31 : 16, rest),
        mix(121 + 5 * sin(beat * 2 + s), s === 1 ? 185 : 200, rest),
      ];
      let foot = [
        ankle[0] + mix(-4, s === 1 ? -27 : -21, rest),
        ankle[1] + mix(37, 13 + 7 * sin(t * 4 + s), rest),
      ];
      path([[x, 87], knee, ankle, foot], 11);
    }
    for (let s of [-1, 1]) {
      const handX = s * 87 * (1 - rest),
        handY = mix(40, -55, rest);
      const elbowX = s * mix(133, 122, rest),
        elbowY = mix(6, -74, rest);
      stroke(() => {
        c.moveTo(s * 40, 6);
        c.quadraticCurveTo(s * mix(169, 127, rest), elbowY - mix(44, 0, rest), elbowX, elbowY);
        c.lineTo(handX, handY);
      });
      if (!rest) palm(handX, handY);
    }
    const lid = max(
      win(t, 0.25, 0.32, 0.37, 0.45),
      win(t, 5.83, 5.92, 5.96, 6.06),
      win(t, 1.29, 1.93, 4.44, 4.85),
    );
    body(img, 0, 0, lid, 0, false, 88);
    hat(img, -1, -115);
    c.restore();
  }
  return { tipHat, juggle, laugh, ponder, knock, recline };
}
function paintScene(ctx, img, clip, time, duration) {
  if (!painters.has(ctx)) painters.set(ctx, scenesFor(ctx));
  painters.get(ctx)[clip](img, time, duration);
}

// Blend the entire pose, including its glow, at each end. Per-stroke
// opacity would leave dark joints and let the limbs show through the body.
const layers = new WeakMap();
export function drawScene(ctx, img, clip, time, duration) {
  const weight = r(min(time, duration - time), 0, 0.24);
  if (weight === 1) {
    paintScene(ctx, img, clip, time, duration);
    return;
  }
  if (!weight) {
    ctx.drawImage(img, 0, 0, 600, 600);
    return;
  }
  if (!layers.has(ctx)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 600;
    layers.set(ctx, canvas.getContext('2d'));
  }
  const layer = layers.get(ctx);
  layer.clearRect(0, 0, 600, 600);
  layer.save();
  try {
    paintScene(layer, img, clip, time, duration);
  } finally {
    layer.restore();
  }
  ctx.globalAlpha = 1 - weight;
  ctx.drawImage(img, 0, 0, 600, 600);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = weight;
  ctx.drawImage(layer.canvas, 0, 0);
}
