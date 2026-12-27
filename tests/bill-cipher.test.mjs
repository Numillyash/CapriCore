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
