// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { billCueSamples, playCharacterTeleport } from '../apps/desktop/renderer/avatar-teleport-sound.mjs';
import config from '../apps/desktop/bill-cipher.visuals.json' with { type: 'json' };

test('Bill travel, wake and all configured glitch sounds are bounded and fade out', () => {
  for (const id of ['rift', 'wake', ...Object.keys(config.glitch.variants)]) {
    for (const rate of [44100, 48000]) {
      const samples = billCueSamples(id, rate);
      assert.ok(samples.length < rate);
      assert.ok(samples.every(x => Number.isFinite(x) && Math.abs(x) < .3));
      assert.ok(samples.some(x => Math.abs(x) > .01));
      assert.ok(Math.abs(samples[0]) + Math.abs(samples.at(-1)) < .00001);
    }
    assert.equal(billCueSamples(id, 48000, 0), undefined);
  }
  assert.equal(billCueSamples('unknown', 48000), undefined);
});

test('Bill respects muted teleport and schedules a single Spark with cleanup', () => {
  const events = [];
  const ctx = {
    currentTime: 3, sampleRate: 48000,
    createBuffer: () => ({ copyToChannel: data => events.push(data.length) }),
    createBufferSource: () => ({
      connect() {}, disconnect() { events.push('disconnect'); }, start(t) { events.push(t); },
    }),
  };
  playCharacterTeleport(ctx, 'bill-cipher', 'off');
  assert.deepEqual(events, []);
  const node = playCharacterTeleport(ctx, 'bill-cipher', 'spark', .5, () => events.push('done'));
  node.onended();
  assert.deepEqual(events, [23040, 3.507, 'disconnect', 'done']);
});

import { mkdtempSync, rmSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { billProfileDir, characterVoiceBinding } from '../packages/characters/src/voice-binding.mjs';
import { openCharacterStore } from '../packages/characters/src/store.mjs';
import { hasCharacterArtSource } from '../packages/characters/src/sources.mjs';
import { CharacterManager } from '../apps/desktop/main/character-manager.mjs';
import { localBillEffect } from '../apps/desktop/bill-voice.mjs';

test('Bill requires an isolated, verified reference and never selects a Capri adapter', async t => {
  const root = mkdtempSync(path.join(tmpdir(), 'bill-voice-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const sourceRoot = path.resolve(import.meta.dirname, '..');
  const manager = new CharacterManager({ store: openCharacterStore(root), sourceRoot,
    hasLocalSource: target => hasCharacterArtSource(sourceRoot, target.characterId) });
  await manager.request({ characterId: 'bill-cipher', revision: '0.1.1', action: 'install',
    confirmed: true, activate: true });
  const dir = path.join(root, billProfileDir);
  mkdirSync(dir, { recursive: true });
  const args = { language: 'ru', modelId: 'chatterbox-multilingual-v3', device: 'cpu' };
  const bind = () => characterVoiceBinding(root, args);
  assert.throws(bind);
  const clip = Buffer.alloc(24000 * 2 * 4 + 44);
  clip.write('RIFF');
  clip.write('WAVEfmt ', 8);
  clip.writeUInt16LE(1, 20);
  clip.writeUInt16LE(1, 22);
  clip.writeUInt32LE(24000, 24);
  clip.writeUInt16LE(16, 34);
  const write = () => {
    const sha256 = createHash('sha256').update(clip).digest('hex');
    writeFileSync(path.join(dir, 'reference.wav'), clip);
    writeFileSync(path.join(dir, 'voice-profile.json'), JSON.stringify({
      id: 'bill-cipher-ru', language: 'ru', engine: args.modelId,
      references: { neutral: { file: 'reference.wav', sha256 } },
    }));
  };
  write();
  const first = bind();
  assert.equal(first.environment.CAPRI_TTS_CHARACTER, 'bill-cipher');
  assert.equal(first.profileDir, billProfileDir);
  assert.equal(first.model.backend, 'chatterbox-multilingual-v3');
  assert.throws(() => characterVoiceBinding(root, { ...args, language: 'en' }));
  assert.throws(() => characterVoiceBinding(root, { ...args, modelId: 'chatterbox-turbo' }));
  appendFileSync(path.join(dir, 'reference.wav'), 'tampered');
  assert.throws(bind);
  clip[500] = 50;
  write();
  assert.notEqual(first.key, bind().key);
  const effects = path.resolve(dir, '../effects');
  mkdirSync(effects);
  writeFileSync(path.join(effects, 'rift.wav'), clip);
  assert.equal(localBillEffect(root, 'rift'), path.join(effects, 'rift.wav'));
  assert.equal(localBillEffect(root, '../ru/reference'), null);
  assert.equal(localBillEffect(root, 'wake'), null);
});

test('Local rift takes priority over synthetic audio', async t => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(url);
    return new Response(new Uint8Array([1]));
  });
  const decoded = {};
  const node = { connect: x => x, start() {} };
  const ctx = { currentTime: 0, decodeAudioData: async () => decoded,
    createBufferSource: () => node, createGain: () => ({ connect() {}, gain: {} }) };
  await playCharacterTeleport(ctx, 'bill-cipher', 'spark');
  assert.deepEqual(urls, ['/ui-sounds/bill-rift.wav']);
  assert.equal(node.buffer, decoded);
});

import { billModel, billQwenModel, billQwenDir, billProfile, selectedBillModel }
  from '../packages/characters/src/voice-binding.mjs';
import { voiceRuntime, voiceRuntimeKind } from '../apps/desktop/voice-catalog-service.mjs';
import { speechModelsInstalled } from '../apps/desktop/language-models.mjs';
import bill54 from '../config/bill-voice-v54.json' with { type: 'json' };

test('Bill selects only a published Qwen profile and rejects an invalid reference', t => {
  const root = mkdtempSync(path.join(tmpdir(), 'bill-qwen-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, billQwenDir);
  mkdirSync(path.join(dir, '../staging/pack'), { recursive: true });
  assert.equal(selectedBillModel(root), billModel);
  mkdirSync(dir);
  assert.equal(selectedBillModel(root), billQwenModel);
  assert.equal(billQwenModel.id, bill54.engine);
  assert.equal(voiceRuntimeKind(billQwenModel), 'qwen3-tts-ru-lora');
  writeFileSync(path.join(dir, 'voice-profile.json'), JSON.stringify(bill54));
  writeFileSync(path.join(dir, 'reference.wav'), 'invalid');
  assert.throws(() => billProfile(root), /Invalid local Bill Qwen profile/);
  assert.equal(speechModelsInstalled(root, 'ru', 'bill-cipher', 'win32'), false);
  assert.equal(speechModelsInstalled(root, 'en', 'bill-cipher', 'win32'), false);
  assert.equal(selectedBillModel(root), billQwenModel);
  const cuda = path.join(root, '.runtime/qwen-tts-cuda-venv');
  mkdirSync(path.join(cuda, 'Scripts'), { recursive: true });
  writeFileSync(path.join(cuda, 'cuda-ready.json'), '{"schemaVersion":1,"backend":"cu128"}');
  const python = path.join(cuda, 'Scripts/python.exe');
  writeFileSync(python, '');
  for (const device of ['cpu', 'auto', 'cuda:0'])
    assert.equal(voiceRuntime(root, billQwenModel, device, 'win32').python, python);
});
