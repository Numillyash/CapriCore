// SPDX-License-Identifier: GPL-3.0-only
// Coordinates on the 1254 px source canvas. The taskbar occludes the dangling legs.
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
export function billEye(id, center, width) {
  if (!Object.hasOwn(eyes, id)) return null;
  const [x, y, angle] = eyes[id];
  const direction = center < width * 0.45 ? 1 : center > width * 0.55 ? -1 : 0;
  return { x, y, angle, direction };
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
