// SPDX-License-Identifier: GPL-3.0-only
// Coordinates on the 1254 px source canvas. The triangle rests on the taskbar, with the legs below the anchor.
export const billSeat = 912;
export const billSeatScale = 0.9;
export function billDockFrame(frame) {
  if (frame.id !== 'pose-sit-floor') return frame;
  const y = Math.floor(billSeat + (frame.visibleBounds.y - billSeat) * billSeatScale);
  return {
    ...frame,
    anchor: { ...frame.anchor, y: billSeat },
    visibleBounds: { ...frame.visibleBounds, y, height: billSeat - y },
  };
}

export const billName = locale => locale?.startsWith('ru') ? 'Билл Шифр' : 'Bill Cipher';
const labels = new Map([
  ['Парение', 'Hovering'], ['Под потолком', 'Ceiling'], ['Вниз головой', 'Upside down'],
  ['Слева', 'Left'], ['Справа', 'Right'], ['На краю окна', 'Window edge'],
  ['На полу', 'Seated'], ['На корточках', 'Crouching'], ['Медитация', 'Meditating'],
]);
export const billLabel = (label, locale) => locale?.startsWith('ru') ? label : labels.get(label) ?? label;

// The eye is baked into the PNG. Cover only the inner sclera, leaving lashes and outline intact.
const eyes = {
  neutral: [631, 638, 0],
  'pose-ceiling': [631, 638, 0],
  'pose-ceiling-upside-down': [629, 696, 0],
  'pose-crouch': [627, 627, 0],
  'pose-sit-floor': [630, 611, 0],
  'pose-sit-edge': [545, 591, -12],
  'pose-dock-left': [735, 611, 12],
  'pose-dock-right': [546, 603, -10],
};
export const billArt = url => url?.startsWith('capri://desktop/characters/bill-cipher/') === true;

// The inverted frame has a pale #fbf69b fill. Match the other poses (~#fbf852)
// without tinting neutral blacks or whites, including in installed packs.
export function billPoseFilter(url) {
  return billArt(url) && /sprite-pose-ceiling-upside-down[.]png(?:[?]|$)/.test(url)
    ? 'saturate(1.84) brightness(0.986)' : '';
}

// Extend only the drawing surface. Placement and pointer hits still use the work area.
export function billOverlayBounds(area, bounds) {
  if (!bounds) return area;
  // Avoid a fullscreen window on Windows.
  const height = bounds.y + bounds.height - area.y - 1;
  return height > area.height ? { ...area, height } : area;
}

export function billEye(id, point, anchor, target) {
  if (!Object.hasOwn(eyes, id)) return null;
  const [x, y, angle] = eyes[id];
  const seat = id === 'pose-sit-floor' && Math.round(anchor.y * 1254) === billSeat;
  const stretch = seat ? billSeatScale : 1;
  // Undo the portrait scale and eye tilt before limiting travel in the eye's own axes.
  const dx = (target.x - point.x) / point.scale + anchor.x - x / 1254;
  const dy = (target.y - point.y) / point.scale / stretch + anchor.y - y / 1254;
  const a = angle * Math.PI / 180;
  const distance = Math.hypot(dx, dy, 0.32);
  const u = (dx * Math.cos(a) + dy * Math.sin(a)) / distance;
  const v = (dy * Math.cos(a) - dx * Math.sin(a)) / distance;
  return { x, y, angle, u, v };
}

// Keep the transparent hit-test mask aligned with the seated portrait.
const seatMasks = new WeakMap();
export function billSeatMask(mask) {
  if (!mask || mask.imageSize?.width !== 1254 || mask.imageSize.height !== 1254) return mask;
  if (seatMasks.has(mask)) return seatMasks.get(mask);
  const alpha = new Uint8Array(mask.alpha.length);
  for (let y = 0; y < billSeat; y++) {
    const source = Math.round(billSeat + (y - billSeat) / billSeatScale);
    if (source < 0) continue;
    alpha.set(mask.alpha.subarray(source * 1254, (source + 1) * 1254), y * 1254);
  }
  const result = { ...mask, alpha };
  seatMasks.set(mask, result);
  return result;
}

export function billBadgeY(top, scale, height, viewport) {
  // The full hat, flames and inverted feet fit between 9% and 91% of the square.
  const above = top + scale * 0.09 - height - 10;
  return above >= 8 ? above : Math.min(viewport - height - 8, top + scale * 0.91 + 10);
}

// A separate opt-in for automatic idle playback. Never inherit permission for flashes.
export const billIdleKey = 'capri.bill.allowReducedIdle.v1';
export function billIdleAllowed(reduced) {
  if (!reduced) return true;
  try { return localStorage.getItem(billIdleKey) === '1'; }
  catch { return false; }
}

export const billSoundsKey = 'capri.bill.ambientSounds.v1';
export function billSoundsEnabled() {
  try { return localStorage.getItem(billSoundsKey) === '1'; }
  catch { return false; }
}
