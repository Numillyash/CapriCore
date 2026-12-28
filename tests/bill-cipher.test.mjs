// SPDX-License-Identifier: GPL-3.0-only
import { createDesktopResources } from '../apps/desktop/main/resources.mjs';
import { resourceResponse } from '../apps/desktop/main/protocol.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, appendFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openCharacterStore } from '../packages/characters/src/store.mjs';
import { hasCharacterArtSource } from '../packages/characters/src/sources.mjs';
import { CharacterManager } from '../apps/desktop/main/character-manager.mjs';
import { characterProfile } from '../apps/desktop/main/character-profile.mjs';
import { loadCharacterAvatar } from '../apps/desktop/avatar-catalog.mjs';
import { useMannequinGeometry } from '../apps/desktop/avatar-mannequin-geometry.mjs';
import { AvatarMouthLayer } from '../apps/desktop/renderer/avatar-mouth.mjs';

const root = path.resolve(import.meta.dirname, '..');
const characterId = 'bill-cipher';
const selection = { characterId, revision: '0.1.1' };
function sandbox(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'bill-cipher-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('Bill installs offline, persists with his own persona, and renders eight poses without lips', async t => {
  const dir = sandbox(t);
  const store = openCharacterStore(dir);
  const manager = new CharacterManager({ store, sourceRoot: root,
    hasLocalSource: target => hasCharacterArtSource(root, target.characterId) });
  const entry = manager.snapshot().entries.find(e => e.id === characterId);
  assert.equal(entry.name, 'Билл Шифр');
  assert.equal(entry.localArchiveFile, undefined);
  assert.equal((await manager.request({ ...selection, action: 'plan' })).downloadBytes, 0);
  await manager.request({ ...selection, action: 'install', confirmed: true, activate: true });
  const active = openCharacterStore(dir).resolveActive();
  assert.equal(active.characterId, characterId);
  const profile = characterProfile(dir, null, active, 'agent:capri:main');
  assert.equal(profile.name, entry.name);
  assert.match(profile.defaultPersona, /Ты Билл Шифр/);
  assert.match(profile.sessionKey, /character-bill-cipher-/);
  const avatar = loadCharacterAvatar(active, root);
  assert.equal(avatar.rigKind, 'mannequin');
  assert.equal(avatar.catalog.desktopPoseFrames.length, 8);
  assert.equal(avatar.catalog.frames.length, 9);
  const resources = createDesktopResources({
    root, directory: path.join(root, 'apps/desktop'), catalog: avatar.catalog,
    spriteFile: avatar.catalog.frames[0].file, avatarRoot: active.root,
    characterRig: avatar.rigKind, startupIntro: null,
  });
  const layout = await resourceResponse({ url: 'capri://desktop/bill-layout.mjs', method: 'GET' }, resources);
  assert.equal(layout.status, 200);
  assert.match(await layout.text(), /export function billDockFrame/);
  const visuals = await resourceResponse({ url: 'capri://desktop/bill-cipher.visuals.json', method: 'GET' }, resources);
  assert.match(visuals.headers.get('content-type'), /application\/json/);
  assert.deepEqual(await visuals.json(), visualConfig);
  const painter = await resourceResponse({ url: 'capri://desktop/bill-visuals.mjs', method: 'GET' }, resources);
  assert.equal(painter.status, 200);
  const transforms = await resourceResponse({ url: 'capri://desktop/bill-transformations.mjs', method: 'GET' }, resources);
  assert.equal(transforms.status, 200);
  const dance = await resourceResponse({ url: 'capri://desktop/bill-idle.mjs', method: 'GET' }, resources);
  assert.equal(dance.status, 200);
  const scenes = await resourceResponse({ url: 'capri://desktop/bill-idle-scenes.mjs', method: 'GET' }, resources);
  assert.equal(scenes.status, 200);
  const urls = [entry.previewUrl, 'capri://desktop/mannequin-wave.webp',
    ...avatar.catalog.frames.map(frame => frame.url)];
  for (const url of urls) {
    const response = await resourceResponse({ url, method: 'GET' }, resources);
    assert.equal(response.status, 200, url);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (url.endsWith('.webp')) assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
    else {
      assert.equal(bytes.readUInt32BE(16), 1254);
      assert.equal(bytes.readUInt32BE(20), 1254);
      assert.equal(bytes[25], 6);
    }
  }
  assert.equal(readFileSync(avatar.catalog.waveFile).toString('ascii', 8, 12), 'WEBP');
  useMannequinGeometry(avatar.geometry);
  t.after(() => useMannequinGeometry(null));
  for (const { id, url } of avatar.catalog.frames) {
    assert.equal(Boolean(billPoseFilter(url + '?c=aaaaaaaaaaaaaaaaaa')), id === 'pose-ceiling-upside-down');
    assert.ok(url.startsWith('capri://desktop/characters/bill-cipher/0.1.1/'));
    for (const shape of ['closed', 'small', 'wide', 'round']) {
      const canvas = { hidden: false };
      const layer = Object.create(AvatarMouthLayer.prototype);
      layer.canvas = canvas;
      layer.sprite = { currentSrc: url, naturalWidth: 1254, complete: true };
      layer.update({}, shape, id, 'neutral', null, 0);
      assert.equal(canvas.hidden, true, id);
    }
  }
  await store.deactivate();
  assert.equal(store.resolveActive(), null);
  await manager.request({ ...selection, action: 'activate', confirmed: true });
  assert.equal(store.resolveActive().characterId, characterId);
});

test('modified Bill source is rejected without activating it', async t => {
  const dir = sandbox(t);
  const store = openCharacterStore(dir);
  const folder = 'assets/character-sources/bill-cipher';
  cpSync(path.join(root, folder), path.join(dir, folder), { recursive: true });
  appendFileSync(path.join(dir, folder, 'Personality/default.md'), 'changed');
  await assert.rejects(store.install(selection, { acceptDownload: true, sourceRoot: dir }),
    { code: 'CHARACTER_LEGACY_MISMATCH' });
  assert.equal(store.resolveActive(), null);
});

test('Bill archive matches the catalog and installs independently of the source tree', async t => {
  const { makeArtSource } = await import('../packages/characters/src/sources.mjs');
  const { exportCharacterArchive } = await import('../packages/characters/src/archive.mjs');
  const { characterCatalog, characterTarget } = await import('../packages/characters/src/catalog.mjs');
  const target = characterTarget(characterCatalog, selection);
  const dir = sandbox(t);
  const archive = path.join(dir, target.artifact.file);
  const summary = await exportCharacterArchive(archive, makeArtSource(target, root));
  assert.equal(summary.inventorySha256, target.artifact.inventorySha256);
  const store = openCharacterStore(dir);
  await store.install(selection, { acceptDownload: true, archive });
  await store.activate(selection);
  assert.equal(loadCharacterAvatar(store.resolveActive(), root).catalog.desktopPoseFrames.length, 8);
});

test('Bill system prompt survives compact dialogue and preserves a custom persona', async t => {
  const { personaPrompt } = await import('../packages/runtime/src/context.mjs');
  const { savePersonality } = await import('../packages/runtime/src/personality.mjs');
  const workspace = sandbox(t);
  const defaultPersonality = readFileSync(path.join(root,
    'assets/character-sources/bill-cipher/Personality/default.md'), 'utf8').trim();
  const rt = { characterId, workspace, characterName: 'Билл Шифр', defaultPersonality };
  for (const style of ['neutral', 'business', 'romantic', 'wild']) {
    for (const compactDialogue of [false, true]) {
      const prompt = personaPrompt(rt, { style, compactDialogue });
      assert.ok(prompt.startsWith('ACTIVE CHARACTER (PERSONALITY.md):'));
      assert.ok(prompt.includes(defaultPersonality));
      assert.ok(prompt.includes('Реальность — иллюзия, вселенная — голограмма, скупай золото, пока!'));
      assert.ok(prompt.includes('COMMUNICATION STYLE: ' + style + '\nBill Cipher'));
    }
  }
  savePersonality(workspace, 'Пользовательская версия');
  const custom = personaPrompt(rt);
  assert.match(custom, /Пользовательская версия/);
  assert.doesNotMatch(custom, /скупай золото/);
});

import { PresenceModel } from '../apps/desktop/renderer/presence-model.mjs';
import { detachedReplyLayout } from '../apps/desktop/renderer/detached-reply-layout.mjs';
import {
  billBadgeY, billDockFrame, billEye, billLabel, billName, billPoseFilter, billSeatMask, billSeat,
} from '../apps/desktop/bill-layout.mjs';

test('ordinary idle collapses at 45s, Bill stays visible until manual collapse', () => {
  let now = 0;
  const presence = new PresenceModel({ now: () => now });
  presence.phase = 'ready';
  presence.reveal();
  now = 45000;
  assert.equal(presence.snapshot().state, 'idle');
  presence.keepPortraitAtRest = true;
  presence.reveal();
  now += 90000;
  assert.equal(presence.snapshot().expanded, true);
  presence.begin('test');
  assert.equal(presence.snapshot().expanded, true);
  presence.finish('test');
  presence.toggle();
  assert.equal(presence.snapshot().expanded, false);
  presence.toggle();
  assert.equal(presence.snapshot().pinned, true);
});

test('Bill uses localized labels', () => {
  assert.equal(billName('en'), 'Bill Cipher');
  assert.equal(billName('ru'), 'Билл Шифр');
  assert.equal(billLabel('Парение', 'en'), 'Hovering');
  assert.equal(billLabel('Парение', 'ru'), 'Парение');
});

test('the eye follows both cursor axes including upside down and on tilted poses', () => {
  const anchor = { x: 0.5, y: 0.5 };
  const point = { x: 640, y: 320, scale: 240 };
  for (const id of ['neutral', 'pose-dock-left', 'pose-dock-right', 'pose-sit-floor',
    'pose-sit-edge', 'pose-crouch', 'pose-ceiling', 'pose-ceiling-upside-down']) {
    const gaze = (x, y) => billEye(id, point, anchor, { x, y });
    assert.ok(gaze(100, 320).u < 0 && gaze(1200, 320).u > 0);
    assert.ok(gaze(640, 0).v < 0 && gaze(640, 720).v > 0);
    const { u, v } = gaze(3000, -1800);
    assert.ok(Math.hypot(u, v) <= 1);
  }
  const floor = billEye('pose-sit-floor', { x: 628, y: 912, scale: 1254 },
    { x: 628 / 1254, y: 912 / 1254 }, { x: 630, y: 912 + (611 - 912) * 0.9 });
  assert.ok(Math.hypot(floor.u, floor.v) < 1e-10);
  assert.equal(billEye('pose-sleep', point, anchor, point), null);
});

import { AvatarDetach } from '../apps/desktop/main/avatar-detach.mjs';

test('seated overlay draws over the taskbar without capturing clicks or shifting cursor coordinates', async () => {
  const area = { x: -1920, y: -100, width: 1920, height: 1010 };
  const display = { id: 2, bounds: { ...area, height: 1080 } };
  const avatar = new AvatarDetach({ screen: {
    getAllDisplays: () => [display],
    getCursorScreenPoint: () => ({ x: -1800, y: 921 }),
  } });
  let bounds = area, ignored;
  avatar.overlay = {
    isDestroyed: () => false, isVisible: () => true,
    getBounds: () => bounds, setBounds: value => { bounds = value; },
    setIgnoreMouseEvents: value => { ignored = value; },
  };
  const url = 'capri://desktop/characters/bill-cipher/0.1.1/sprite-';
  avatar.phase = 'detached';
  avatar.session = { area, displayId: 2, anchor: { y: billSeat / 1254 },
    spriteUrl: url + 'pose-sit-floor.png?c=aaaaaaaaaaaaaaaaaa' };
  avatar.syncBillOverlay();
  assert.equal(bounds.height, 1079);
  assert.equal(area.height, 1010);
  avatar.canGrab = () => true;
  const calls = [];
  avatar.updateParked = async (...args) => { calls.push(args); };
  avatar.updatePointer();
  await new Promise(resolve => setImmediate(resolve));
  avatar.updatePointer();
  assert.equal(ignored, true);
  assert.deepEqual(calls, [['setBillCursor', { x: 120, y: 1021 }]]);
  avatar.session.spriteUrl = url + 'neutral.png';
  avatar.syncBillOverlay();
  assert.deepEqual(bounds, area);
});

test('taskbar uses the triangle base and adjusted hit mask, window seat stays intact', () => {
  const { sprites } = JSON.parse(readFileSync(path.join(root,
    'assets/character-sources/bill-cipher/Poses/runtime-poses.json')));
  const edge = sprites.find(frame => frame.id === 'pose-sit-edge');
  assert.equal(billDockFrame(edge), edge);
  const seat = billDockFrame(sprites.find(frame => frame.id === 'pose-sit-floor'));
  assert.equal(seat.anchor.y, billSeat);
  assert.equal(seat.visibleBounds.y + seat.visibleBounds.height, billSeat);
  const alpha = new Uint8Array(1254 ** 2).fill(255);
  const mask = billSeatMask({ imageSize: { width: 1254, height: 1254 }, alpha });
  assert.equal(mask.alpha[1254 * (billSeat - 1)], 255);
  assert.equal(mask.alpha[1254 * billSeat], 0);
  assert.equal(alpha[1254 * billSeat], 255);
});

test('status clears the hat and inverted feet, including with a reply', () => {
  for (const scale of [128, 220, 360]) {
    for (const top of [-scale * 0.09, 10, 300]) {
      const crownY = top + scale * 0.09;
      const silhouetteBottom = top + scale * 0.91;
      const badge = { width: 115, height: 24 };
      const laidOut = detachedReplyLayout({ width: 1920, height: 1000, faceX: 550,
        faceY: top + scale / 2, crownY, silhouetteBottom, scale, badge,
        reply: { width: 340, height: 120 }, inverted: top < 0 });
      for (const y of [billBadgeY(top, scale, badge.height, 1000), laidOut.badge.y]) {
        assert.ok(y + badge.height <= crownY || y >= silhouetteBottom);
      }
    }
  }
});

import {
  characterTeleportEffects, characterTetherColor, TELEPORT_EFFECT_DEFAULTS, DRAG_TETHER_DEFAULTS,
} from '../apps/desktop/renderer/teleport-effects.mjs';
import { draw, prepareTeleportMotion } from '../apps/desktop/renderer/avatar-teleport-motion.mjs';

test('Bill auto palette is isolated from other characters, explicit styles and custom colors', () => {
  const defaults = TELEPORT_EFFECT_DEFAULTS;
  assert.equal(characterTeleportEffects(defaults, characterId).teleportColor, '#ffda36');
  assert.equal(characterTetherColor(DRAG_TETHER_DEFAULTS, characterId), '#ffda36');
  for (const other of ['capri', 'johnny']) {
    assert.equal(characterTeleportEffects(defaults, other), defaults);
    assert.equal(characterTetherColor(DRAG_TETHER_DEFAULTS, other), DRAG_TETHER_DEFAULTS.avatarDragTetherColor);
  }
  for (const teleportStyle of ['lightning', 'sandevistan', 'digital']) {
    const manual = { ...defaults, teleportStyle };
    assert.equal(characterTeleportEffects(manual, characterId), manual);
  }
  assert.equal(characterTeleportEffects({ teleportColor: '#123456' }, characterId).teleportColor, '#123456');
  assert.equal(characterTetherColor({ avatarDragTetherColor: '#123456' }, characterId), '#123456');
  assert.equal(characterTetherColor({ avatarDragTetherStyle: 'classic' }, characterId),
    DRAG_TETHER_DEFAULTS.avatarDragTetherColor);
});

test('Bill bolt draws a cyan core and triangular sparks, both suppressed with reduced flash', () => {
  for (const teleportReducedFlash of [false, true]) {
    const options = { from: { x: 60, y: 220 }, to: { x: 680, y: 220 }, scale: 176, seed: 14761,
      effects: characterTeleportEffects({ teleportReducedFlash }, characterId) };
    const motion = prepareTeleportMotion(options);
    const fills = [];
    let vertices = 0;
    const context = {
      globalAlpha: 1, beginPath() { vertices = 0; }, moveTo() { vertices++; },
      lineTo() { vertices++; }, ellipse() {}, closePath() {}, fill() { fills.push([this.fillStyle, vertices]); },
    };
    draw(context, { ...options, motion, frame: 12 });
    assert.ok(fills.some(([color]) => color === '#ffda36'));
    assert.equal(fills.some(([color, n]) => color === '#43eaff' && n > 3), !teleportReducedFlash);
    assert.equal(fills.some(([, n]) => n === 3), !teleportReducedFlash);
    assert.equal(motion.sparks.length === 0, teleportReducedFlash);
  }
});

import visualConfig from '../apps/desktop/bill-cipher.visuals.json' with { type: 'json' };
import {
  billPortraitTexture, billPreviewBurst, billMotionAllowed, billArmMask, billBurst, billFrame, billRageArt, billGlitchMood, billGlitchSequence, billFeatures, billFracture, billMood, billTouch, drawBillPortrait,
} from '../apps/desktop/renderer/bill-visuals.mjs';
import { AvatarTapReaction } from '../apps/desktop/renderer/avatar-tap-reaction.mjs';

test('Bill expressions override dialogue mode, including tap escalation and recovery', () => {
  const moods = visualConfig.emotions;
  assert.equal(visualConfig.characterId, characterId);
  for (const key of [...Object.values(visualConfig.motion), ...Object.values(visualConfig.expressions)])
    assert.ok(Object.hasOwn(moods, key));
  for (const [mode, key] of Object.entries({ idle: 'neutral', think: 'suspicious', listen: 'alert', talk: 'deal' }))
    assert.equal(billMood('neutral', 'neutral', mode, false), moods[key]);
  assert.deepEqual(billTouch('neutral', 300), { expression: 'surprised', until: 1400 });
  assert.equal(billMood('neutral', billTouch('curious', 0).expression, 'idle', false), moods.uneasy);
  assert.equal(billTouch('unknown', 0), null);
  const taps = new AvatarTapReaction();
  const current = now => billMood('neutral', taps.face(now, false)?.expression, 'talk', false);
  taps.set(2, 0);
  assert.equal(current(10), moods.irritated);
  taps.set(3, 100);
  assert.equal(current(20000), moods.furious);
  assert.deepEqual(current(20000).body, [239, 39, 57]);
  assert.equal(current(20000).pupil, '#fffdf1');
  taps.set(0, 21000);
  assert.equal(current(30000), moods.deal);
  assert.equal(billMood('pose-sleep', 'annoyed', 'talk', false), null);
  assert.equal(billMood('neutral', 'annoyed', 'talk', true), null);
  assert.equal(billGlitchMood(null, 'fracture'), null);
});

test('pupil stays inside the eye at extreme gaze across all Bill emotions and poses', () => {
  for (const id of ['neutral', 'pose-dock-left', 'pose-dock-right', 'pose-sit-floor',
    'pose-sit-edge', 'pose-crouch', 'pose-ceiling', 'pose-ceiling-upside-down']) {
    for (const mood of Object.values(visualConfig.emotions)) {
      for (let i = 0; i < 32; i++) {
        const a = i * Math.PI / 16;
        const f = billFeatures(id, { u: Math.cos(a), v: Math.sin(a) }, mood);
        for (let j = 0; j < 32; j++) {
          const t = j * Math.PI / 16, tilt = f.tilt * Math.PI / 180;
          const x = mood.width / 2 * Math.cos(t), y = f.pupilHeight / 2 * Math.sin(t);
          const px = f.dx + x * Math.cos(tilt) - y * Math.sin(tilt);
          const py = f.dy + x * Math.sin(tilt) + y * Math.cos(tilt);
          assert.ok(Math.hypot(2 * px / f.width, 2 * py / f.height) <= 1, id);
        }
      }
    }
  }
});

test('fractures draw clipped slices and triangles only for active, unrestricted frames', () => {
  const burst = { strength: 0.65, seed: 3289 };
  let depth = 0, slices = 0, triangles = 0;
  const ctx = {
    save() { depth++; }, restore() { depth--; }, beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {}, clip() {}, drawImage() { slices++; }, stroke() { triangles++; },
  };
  const sprite = { complete: true, naturalWidth: 1254 };
  billFracture(ctx, sprite, burst, true);
  billFracture(ctx, sprite, { ...burst, strength: 0 });
  drawBillPortrait(ctx, sprite, { width: 240, height: 240 }, 'pose-sleep', null, burst, false);
  assert.equal(slices + triangles, 0);
  billFracture(ctx, sprite, burst);
  assert.equal(slices, visualConfig.glitch.slices);
  assert.equal(triangles, visualConfig.glitch.triangles);
  assert.equal(depth, 0);
});

test('Bill keeps the approved eye styles and reserves the cyan variation for fractures', () => {
  const moods = visualConfig.emotions;
  assert.deepEqual(moods.neutral, { width: 25, height: 0.82, pupil: '#050505' });
  assert.deepEqual(moods.alert, { width: 34, height: 0.88, pupil: '#060514', eye: '#fffac7' });
  assert.deepEqual(moods.startled, { width: 12, height: 0.49, pupil: '#111111', eye: '#ffffff' });
  for (const mood of Object.values(moods)) {
    assert.equal(mood.hue, undefined);
    assert.equal(billGlitchMood(mood, 'echo'), mood);
    assert.equal(billGlitchMood(mood, 'fracture').eye, '#5cecff');
  }
});

test('Bill selects the five short and five long effects with an 80/20 split', () => {
  const variants = Object.keys(visualConfig.glitch.variants);
  assert.deepEqual(variants, ['fracture', 'static', 'echo', 'pixels', 'spectrum', 'arms', 'scan', 'cosmos', 'eyes', 'cascade']);
  const pick = (a, b, pose) => {
    const values = [a, b];
    return billGlitchSequence(() => values.shift())(pose);
  };
  const draws = [0, .2, .4, .6, .8];
  assert.deepEqual(draws.map(x => pick(.2, x)), ['fracture', 'static', 'echo', 'pixels', 'scan']);
  assert.deepEqual([0, .25, .5, .75, .96].map(x => pick(.1999, x, 'pose-sit-floor')),
    ['spectrum', 'arms', 'cosmos', 'eyes', 'cascade']);
  // 1 in 21 long draws, or 1 in 105 of all scheduled glitches.
  let cascades = 0;
  for (let i = 0; i < 2100; i++) {
    if (pick(.1, (i + .5) / 2100) === 'cascade') cascades++;
  }
  assert.equal(cascades, 100);
  assert.equal(billPreviewBurst('cascade', 0, 1, 'neutral').variant, 'cascade');
  for (const variant of variants) {
    billFracture(null, null, { variant, seed: 1, strength: 1 }, true);
    billFracture(null, null, { variant, seed: 1, strength: 0 });
  }
});

test('rage preserves blue fire, recolors the eye and caches only the loaded pose', t => {
  const sprite = { complete: true, naturalWidth: 1254, src: 'first' };
  const mood = visualConfig.emotions.furious;
  const eye = { x: 0, y: 0 };
  const data = new Uint8ClampedArray(400);
  data.set([0, 230, 250, 255, 251, 248, 82, 255, 0, 0, 0, 255]);
  data.set([0, 230, 250, 255], 396);
  const old = globalThis.document;
  t.after(() => {
    if (old === undefined) delete globalThis.document;
    else globalThis.document = old;
  });
  const ctx = { drawImage() {}, getImageData: () => ({ data }), putImageData() {} };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  const art = billRageArt(sprite, mood, eye);
  assert.deepEqual([...data.slice(0, 4)], [39, 8, 21, 255]);
  assert.ok(data[4] > 220 && data[5] < 60 && data[6] < 80);
  assert.ok(data[8] > 240 && data[9] > 240 && data[10] > 240);
  assert.deepEqual([...data.slice(396)], [0, 230, 250, 255]);
  assert.equal(billRageArt(sprite, mood, eye), art);
  sprite.src = 'second';
  assert.notEqual(billRageArt(sprite, mood, eye), art);
  assert.equal(billRageArt(sprite, visualConfig.emotions.neutral, eye), null);
});

test('Bill effects expire independently of CRT damage and stop on pose or motion changes', () => {
  for (const [variant, spec] of Object.entries(visualConfig.glitch.variants)) {
    const burst = billBurst(variant, 500, .65, 'neutral');
    assert.equal(billFrame(burst, 500, 'neutral').strength, .65);
    assert.ok(billFrame(burst, 499 + spec.durationMs, 'neutral'));
    assert.equal(billFrame(burst, 500 + spec.durationMs, 'neutral'), null);
    assert.equal(billFrame(burst, 501, 'neutral', true), null);
    assert.equal(billFrame(burst, 501, 'pose-sleep'), null);
    assert.equal(billBurst(variant, 500, 0, 'neutral'), null);
  }
  assert.equal(billBurst('arms', 0, 1, 'pose-sleep'), null);
  assert.equal(billBurst('arms', 0, 1, 'neutral').duration, 2500);
  assert.equal(billBurst('spectrum', 0, 1, 'neutral').duration, 1800);
});

test('six arms light two flames only during the hold and release the original sprite', () => {
  const sprite = { style: { clipPath: 'inset(1px)' } };
  billArmMask(sprite, true);
  billArmMask(sprite, true);
  assert.match(sprite.style.clipPath, /^polygon/);
  billArmMask(sprite, false);
  assert.equal(sprite.style.clipPath, 'inset(1px)');
  let depth = 0, flames = 0, strokes = 0;
  const ctx = {
    save() { depth++; }, restore() { depth--; }, beginPath() {}, closePath() {},
    translate() {}, scale() {}, moveTo() {}, lineTo() {}, rect() {}, clip() {},
    drawImage() {}, quadraticCurveTo() {}, bezierCurveTo() {}, stroke() { strokes++; }, fill() { flames++; },
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  const burst = billBurst('arms', 0, 1, 'neutral');
  billFracture(ctx, { naturalWidth: 1254 }, billFrame(burst, 200, 'neutral'));
  assert.equal(flames, 0);
  assert.equal(strokes, 12);
  billFracture(ctx, {}, billFrame(burst, 900, 'neutral'));
  assert.equal(flames, 2);
  assert.equal(depth, 0);
});

test('spectrum shifts through five hues before returning to neutral', () => {
  const colors = new Set();
  const ctx = { save() {}, restore() {}, drawImage() { colors.add(this.filter); } };
  const burst = billBurst('spectrum', 0, 1, 'neutral');
  for (let t = 0; t < 1800; t += 40)
    billFracture(ctx, { naturalWidth: 1254 }, billFrame(burst, t, 'neutral'));
  assert.equal(colors.size, 5);
});

test('character windows and Settings allow the exact Bill config and bootstrap loads effects lazily', async () => {
  const directory = path.join(root, 'apps/desktop');
  const resources = new Map(['index.html', 'avatar-detach.html', 'settings.html'].map(name =>
    ['/' + name, { file: path.join(directory, 'renderer', name),
      type: 'text/html' }]));
  const configUrl = 'capri://desktop/bill-cipher.visuals.json';
  for (const name of ['index.html', 'avatar-detach.html', 'settings.html']) {
    const response = await resourceResponse({ url: 'capri://desktop/' + name, method: 'GET' }, resources);
    const policy = response.headers.get('content-security-policy');
    const allowed = policy.match(/connect-src ([^;]+)/)[1].split(' ');
    assert.ok(allowed.includes(configUrl));
    assert.ok(!allowed.includes('capri://desktop/'));
    if (name === 'settings.html') assert.ok((await response.text()).includes(configUrl));
    if (name === 'index.html') assert.ok((await response.text()).includes('content="' + policy + '"'));
  }
  const renderer = readFileSync(path.join(directory, 'renderer/app.js'), 'utf8');
  assert.doesNotMatch(renderer, /from ['"].*bill-visuals\.mjs['"]/);
  assert.match(renderer, /if \(bill\) void loadBillVisuals\(\)/);
});

test('Bill drop corrects stale global mouse coordinates only when the OS agrees with the overlay', () => {
  let live = { x: -1919, y: 402 };
  const avatar = new AvatarDetach({ screen: { getCursorScreenPoint: () => live } });
  avatar.phase = 'detached';
  avatar.overlay = { isVisible: () => true };
  avatar.session = { area: { x: -1920, y: 100 }, spriteUrl: 'capri://desktop/characters/bill-cipher/0.1.1/sprite.png' };
  avatar.press = {};
  let dropped;
  avatar.releasePress = (_, cursor) => { dropped = cursor; };
  const event = { type: 'mouseUp', button: 'left', x: 1, y: 301, globalX: -960, globalY: 540 };
  avatar.mouse(event);
  assert.deepEqual(dropped, { x: -1919, y: 401 });
  live = { x: -960, y: 540 };
  avatar.mouse(event);
  assert.deepEqual(dropped, live);
});

test('Bill respects reduced motion unless explicitly opted in and handles blocked storage', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    let stored = null;
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
      getItem(key) { return key === 'capri.bill.allowReducedGlitches.v1' ? stored : null; },
    } });
    assert.equal(billMotionAllowed(false), true);
    assert.equal(billMotionAllowed(true), false);
    stored = '1';
    assert.equal(billMotionAllowed(true), true);
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw Error('blocked'); } });
    assert.equal(billMotionAllowed(true), false);
    assert.equal(billMotionAllowed(false), true);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
});

test('17C keeps the six forms and their timings in all 720 orders, including live replay', () => {
  const { forms, durationMs, frameMs } = visualConfig.glitch.variants.cascade;
  const seen = new Set();
  for (let rank = 0; rank < 720; rank++) {
    const burst = billBurst('cascade', 0, 1, 'neutral', rank);
    const live = billPreviewBurst('cascade', 900, .65, 'pose-sit-floor', burst.order);
    assert.deepEqual(live.ticks, burst.ticks);
    const sequence = burst.ticks.slice(1, -1).map(([, id]) => id);
    assert.deepEqual([...sequence].sort(), forms.map(f => f.id).sort());
    seen.add(sequence.join(','));
    for (const [i, id] of sequence.entries()) {
      const form = forms.find(f => f.id === id);
      assert.equal(burst.ticks[i+2][0] - burst.ticks[i+1][0], form.frames);
      assert.equal(burst.ticks[i+1][2], form.transition);
    }
    assert.equal(billFrame(burst, 900, 'neutral').ticks, burst.ticks);
    assert.equal(billFrame(burst, 900, 'neutral').tick, 900 / frameMs);
    assert.equal(billFrame(burst, durationMs, 'neutral'), null);
  }
  assert.equal(seen.size, 720);
});

test('17C excludes the last order even with a constant random source', t => {
  t.mock.method(Math, 'random', () => 0);
  let prev = billBurst('cascade', 0, 1, 'neutral', 0);
  for (let i = 0; i < 10; i++) {
    const next = billBurst('cascade', 0, 1, 'neutral');
    assert.notDeepEqual(next.ticks, prev.ticks);
    prev = next;
  }
});

test('All ten manual and automatic effects work on every awake Bill pose', () => {
  const poses = ['neutral', 'pose-ceiling', 'pose-ceiling-upside-down', 'pose-sit-edge',
    'pose-sit-floor', 'pose-crouch', 'pose-dock-left', 'pose-dock-right'];
  for (const pose of poses) {
    for (const variant of Object.keys(visualConfig.glitch.variants)) {
      const preview = billPreviewBurst(variant, 500, .65, pose);
      assert.equal(preview.manual, true);
      assert.equal(billFrame(preview, 540, pose).variant, variant);
      assert.equal(billFrame(billBurst(variant, 500, .65, pose), 540, pose).pose, pose);
      assert.equal(billPreviewBurst(variant, 500, 0, pose), null);
    }
    const sprite = { style: { clipPath: '' } };
    billArmMask(sprite, true, pose);
    const original = pose === 'neutral' || pose === 'pose-ceiling';
    assert.equal(Boolean(sprite.style.clipPath), original);
    let strokes = 0;
    const ctx = new Proxy({ stroke() { strokes++; } }, {
      get(target, key) { return target[key] ?? (() => {}); },
    });
    billFracture(ctx, {}, billFrame(billBurst('arms', 0, 1, pose), 300, pose));
    assert.equal(strokes, original ? 12 : 8, pose);
  }
});

test('Bill draws the eye and body on one texture independent of window coordinates', t => {
  const old = globalThis.document;
  t.after(() => {
    if (old === undefined) delete globalThis.document;
    else globalThis.document = old;
  });
  const calls = [];
  const ctx = new Proxy({}, { get: (_, key) => (...args) => calls.push([key, ...args]) });
  globalThis.document = { createElement: () => ({ getContext: () => ctx, setAttribute() {} }) };
  const sprite = { complete: true, naturalWidth: 1254, src: 'first',
    getBoundingClientRect() { throw Error('window coordinates used for eye'); } };
  const compose = billPortraitTexture();
  const mood = visualConfig.emotions.neutral;
  const canvas = compose(sprite, 'neutral', mood);
  assert.equal(calls.filter(([op]) => op === 'drawImage').length, 1);
  assert.equal(calls.filter(([op]) => op === 'ellipse').length, 2);
  assert.equal(compose(sprite, 'neutral', mood), canvas);
  assert.equal(canvas.avatarTextureRevision, 1);
  compose(sprite, 'neutral', visualConfig.emotions.alert);
  assert.equal(canvas.avatarTextureRevision, 2);
  assert.equal(compose(sprite, 'pose-sleep', null), null);
});

test('Ceiling flames point down and stay inside the sprite throughout ignition and release', () => {
  for (const pose of ['pose-ceiling-upside-down', 'pose-sit-edge']) {
    const burst = billBurst('arms', 0, 1, pose);
    const inverted = pose === 'pose-ceiling-upside-down';
    let flames = 0;
    for (let ms = 320; ms < burst.duration; ms += 40) {
      let y = 0, scale = 1;
      const stack = [];
      const ctx = new Proxy({
        save() { stack.push([y, scale]); },
        restore() { [y, scale] = stack.pop(); },
        translate(_, dy) { y += dy * scale; },
        scale(_, sy) { scale *= sy; },
        createLinearGradient() {
          const tip = y - 42 * scale;
          assert.equal(tip > y, inverted);
          assert.equal(y > .5, inverted);
          assert.ok(tip > 0 && tip < 1);
          flames++;
          return { addColorStop() {} };
        },
      }, { get: (target, key) => target[key] ?? (() => {}) });
      billFracture(ctx, { naturalWidth: 1254 }, billFrame(burst, ms, pose));
      assert.equal(stack.length, 0);
    }
    assert.ok(flames > 100);
  }
});

import { createBillIdle, idleDuration, idlePlayback } from '../apps/desktop/renderer/bill-idle.mjs';

test('Bill idle has its own schedule and survives frequent background glitches', () => {
  const idle = createBillIdle(() => 0);
  const sample = (ms, busy = false) => idle.sample(ms, 'neutral', true, busy);
  for (let ms = 0; ms <= 30000; ms += 1000)
    assert.equal(sample(ms, ms % 10000 === 0), null);
  const caneDuration = idleDuration('caneDance');
  assert.deepEqual(sample(31000), { clip: 'caneDance', time: 0 });
  assert.equal(idle.playing, true);
  assert.deepEqual(sample(31000 + caneDuration - 1), { clip: 'caneDance', time: caneDuration - 1 });
  assert.equal(sample(31000 + caneDuration), null);
  assert.equal(idle.playing, false);
  assert.equal(caneDuration, 6500);
  assert.equal(sample(31000 + caneDuration + 29999), null);
  assert.deepEqual(sample(31000 + caneDuration + 30000), { clip: 'caneHover', time: 0 });
  assert.equal(sample(70000, true), null);
  assert.equal(idle.playing, false);
});

test('Bill dance runs without glitches and resets on interaction, sleep or docking', () => {
  for (const [pose, available] of [['neutral', false], ['pose-sleep', true], ['pose-sit-floor', true]]) {
    const idle = createBillIdle(() => .5);
    assert.equal(idle.sample(0, 'neutral', true), null);
    const first = idle.sample(45000, 'neutral', true);
    assert.equal(first.time, 0);
    assert.equal(idle.sample(45500, pose, available), null);
    assert.equal(idle.playing, false);
    assert.equal(idle.sample(46000, 'neutral', true), null);
    assert.notEqual(idle.sample(91000, 'neutral', true).clip, first.clip);
  }
});

const regularClips = {
  caneDance: 6500, caneHover: 7000, allSeeingEye: 5000, tipHat: 5000, juggle: 8000,
  laugh: 6400, ponder: 6400, knock: 6400, recline: 6400,
};

test('Bill plays all nine ordinary idles once per cycle without consecutive repeats', () => {
  const idle = createBillIdle(() => .5);
  const at = now => idle.sample(now, 'neutral', true, false);
  assert.equal(at(0), null);
  let now = 45000, last;
  for (let cycle = 0; cycle < 10; cycle++) {
    const seen = new Set();
    for (let i = 0; i < Object.keys(regularClips).length; i++) {
      const { clip, time } = at(now);
      assert.ok(Object.hasOwn(regularClips, clip));
      assert.notEqual(clip, last);
      assert.equal(time, 0);
      seen.add(clip);
      last = clip;
      const duration = regularClips[clip];
      assert.equal(idleDuration(clip), duration);
      if (clip === 'allSeeingEye') assert.ok(Number.isInteger(at(now + 1500).picture));
      assert.equal(at(now + duration - 1).clip, clip);
      assert.equal(at(now + duration), null);
      now += duration + 45000;
    }
    assert.deepEqual(seen, new Set(Object.keys(regularClips)));
  }
});

test('All-seeing eye shuffles 20 pictures once per gallery loop, never per repaint', () => {
  let draws = 0;
  const sample = idlePlayback('allSeeingEye', () => { draws++; return .42; });
  let previous;
  for (let loop = 0; loop < 5; loop++) {
    const base = loop * 5000;
    assert.equal(sample(base + 1499).picture, undefined);
    const order = Array.from({ length: 20 }, (_, i) => {
      const time = base + 1500 + i * 100;
      const first = sample(time).picture;
      assert.equal(sample(time + 99).picture, first);
      return first;
    });
    assert.equal(sample(base + 3500).picture, undefined);
    assert.deepEqual([...order].sort((a,b) => a-b), Array.from({ length: 20 }, (_, i) => i));
    assert.notDeepEqual(order, previous);
    assert.equal(draws, (loop + 1) * 19);
    previous = order;
  }
  const restart = idlePlayback('allSeeingEye', () => .42);
  assert.notDeepEqual(Array.from({ length: 20 }, (_, i) => restart(1500 + i*100).picture), previous);
});

test('Ascension requires existing access for automatic play, never repeats, and stops on revocation', () => {
  const clock = createBillIdle(() => 0);
  const at = (t, allowed) => clock.sample(t, 'neutral', true, false, allowed);
  assert.equal(at(0, false), null);
  assert.equal(at(30000, false).clip, 'caneDance');
  assert.equal(at(36500, true), null);
  assert.deepEqual(at(66500, true), { clip: 'power', time: 0 });
  assert.equal(at(74499, true).time, 7999);
  assert.equal(at(74500, true), null);
  assert.equal(at(104500, true).clip, 'caneHover');
  assert.equal(at(111500, true), null);
  assert.equal(at(141500, true).clip, 'power');
  assert.equal(at(141501, false), null);
  assert.equal(clock.playing, false);
  assert.deepEqual(idlePlayback('power')(8100), { clip: 'power', time: 100 });
});

test('Bill brick contrast affects only yellow seams and reuses the rendered PNG', async () => {
  const { billSprite } = await import('../apps/desktop/main/bill-bricks.mjs');
  const bytes = Buffer.alloc(24);
  bytes.writeUInt32BE(1254, 16);
  bytes.writeUInt32BE(1254, 20);
  const bitmap = Buffer.alloc(1254 * 1254 * 4);
  bitmap.set([46, 226, 251, 255], 128);
  bitmap.set([84, 248, 252, 255], 160);
  bitmap.set([255, 255, 255, 255], 192);
  const nativeImage = {
    createFromBuffer: () => ({ toBitmap: () => bitmap }),
    createFromBitmap: data => ({ toPNG: () => data.subarray(128, 196) }),
  };
  const path = '/characters/bill-cipher/0.1.1/sprite-neutral.png';
  const out = billSprite(nativeImage, bytes, path);
  assert.deepEqual([...out.subarray(0, 4)], [41, 195, 234, 255]);
  assert.deepEqual([...out.subarray(32, 36)], [84, 248, 252, 255]);
  assert.deepEqual([...out.subarray(64)], [255, 255, 255, 255]);
  assert.equal(billSprite(null, bytes, path), out);
  assert.equal(billSprite(null, bytes, '/other.png'), bytes);
});

test('Bill gallery exposes ten localized loops, including manual Ascension without granting access', async () => {
  const { AvatarGallery, galleryEntries } = await import('../apps/desktop/renderer/avatar-gallery.mjs');
  const billEntries = character => galleryEntries({
    frames: [{ id: 'neutral', label: 'Standing', url: `capri://desktop/characters/${character}/0.1.1/sprite-neutral.png` }],
  }).animations.filter(entry => entry.kind === 'bill-idle');
  const entries = billEntries('bill-cipher');
  assert.equal(billEntries('capri').length, 0);
  assert.equal(new Set(entries.map(entry => entry.id)).size, 10);
  assert.deepEqual(entries.map(entry => entry.clip), [
    'caneDance', 'caneHover', 'allSeeingEye', 'tipHat', 'power',
    'juggle', 'laugh', 'ponder', 'knock', 'recline',
  ]);
  const gallery = Object.create(AvatarGallery.prototype);
  for (const entry of entries) {
    const { clip, title } = entry;
    assert.equal(gallery.title.call({ ui: { language: 'en' } }, title), title);
    assert.match(gallery.title.call({ ui: { language: 'ru' } }, title), /[а-яё]/i);
    const timeline = await gallery.timeline(entry, null);
    assert.equal(timeline.duration, clip === 'power' ? 8000 : regularClips[clip]);
    const sample = idlePlayback(clip);
    assert.deepEqual(sample(timeline.duration), sample(0));
  }
});

test('All regular Bill clips release the surface when interrupted and wait before restarting', () => {
  const clips = Object.keys(regularClips);
  for (const [i, expected] of clips.entries()) {
    for (const change of [['pose-sit-floor', true, false], ['neutral', false, false], ['neutral', true, true]]) {
      const rate = (i + 0.5) / clips.length;
      const idle = createBillIdle(() => rate);
      const start = Math.ceil(30000 + 30000 * rate);
      assert.equal(idle.sample(0, 'neutral', true), null);
      assert.equal(idle.sample(start, 'neutral', true).clip, expected);
      assert.equal(idle.sample(start + 1500, ...change), null);
      assert.equal(idle.playing, false);
      assert.equal(idle.sample(start + 1600, 'neutral', true), null);
    }
  }
});

test('Bill manual idle playback stays available without background or glitch consent', async t => {
  const { AvatarGallery } = await import('../apps/desktop/renderer/avatar-gallery.mjs');
  const { billIdleAllowed, billIdleKey } = await import('../apps/desktop/bill-layout.mjs');
  const gallery = Object.assign(Object.create(AvatarGallery.prototype), {
    active: true, visible: true, entry: { kind: 'bill-idle' }, motion: { matches: true },
  });
  const doc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    if (doc) Object.defineProperty(globalThis, 'document', doc);
    else delete globalThis.document;
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else delete globalThis.localStorage;
  });
  globalThis.document = { hidden: false };
  const keys = new Set();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => keys.has(key) ? '1' : null,
  } });
  assert.equal(gallery.canPlay(), true);
  assert.equal(billIdleAllowed(true), false);
  keys.add('capri.bill.allowReducedGlitches.v1');
  assert.equal(billIdleAllowed(true), false);
  keys.clear();
  keys.add(billIdleKey);
  assert.equal(billIdleAllowed(true), true);
  assert.equal(billMotionAllowed(true), false);
  document.hidden = true;
  assert.equal(gallery.canPlay(), false);
  document.hidden = false;
  gallery.entry.kind = 'wave';
  assert.equal(gallery.canPlay(), false);
  gallery.entry.kind = 'bill-idle';
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw Error('blocked'); } });
  assert.equal(billIdleAllowed(true), false);
  assert.equal(billIdleAllowed(false), true);
  assert.equal(gallery.canPlay(), true);
});

test('Settings retains the last renderer exit in diagnostics after the view is destroyed', async () => {
  const { SettingsWindow } = await import('../apps/desktop/main/settings-window.mjs');
  const host = Object.assign(Object.create(SettingsWindow.prototype), {
    requested: false, onError() {}, rememberPlacement() {}, destroy() { this.view = null; },
  });
  host.rendererStopped({}, { reason: 'crashed', exitCode: 42 });
  const { lastFailure } = host.snapshot();
  assert.equal(lastFailure.processReason, 'crashed');
  assert.equal(lastFailure.exitCode, 42);
  assert.ok(Number.isFinite(lastFailure.atMs));
});
