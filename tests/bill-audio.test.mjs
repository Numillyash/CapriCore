// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { BillVoice, billSpeechPcm, billSystemVoice } from '../apps/desktop/bill-voice.mjs';
import { VoiceService } from '../apps/desktop/voice-service.mjs';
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

test('System voice stays scoped to Bill and supports cancellation', async () => {
  assert.equal(billSystemVoice('capri', 'ru'), false);
  assert.equal(billSystemVoice('bill-cipher', 'off'), false);
  const voice = new BillVoice((language, text, signal) =>
    new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))));
  assert.equal(voice.forLanguage('de'), null);
  const pending = assert.rejects(voice.forLanguage('ru').synthesize({ text: 'Привет!' }), { name: 'AbortError' });
  await voice.cancel();
  await pending;
  assert.equal(voice.pending.size, 0);
});

test('Bill speech adds a delayed double, keeps silence and rejects malformed PCM', () => {
  const bytes = Buffer.alloc(4800);
  assert.equal(billSpeechPcm(bytes).some(Boolean), false);
  bytes.writeInt16LE(32000);
  const pcm = billSpeechPcm(bytes);
  assert.ok(pcm.readFloatLE() > .5);
  assert.ok(pcm.subarray(400 * 4, 800 * 4).some(Boolean));
  assert.throws(() => billSpeechPcm(Buffer.alloc(3)));
});

for (const [language, text] of [['ru', 'Привет, смертный!'], ['en', 'Greetings, human!']]) {
  test('Bill voice preview reaches the desktop PCM player in ' + language, async () => {
    const voice = new BillVoice(async (id, sentence) => {
      assert.equal(id, language);
      return sentence ? Buffer.alloc(24000, 45) : Buffer.alloc(0);
    });
    const events = [];
    const service = new VoiceService({
      url: 'http://127.0.0.1', language, native: id => voice.forLanguage(id),
      emit: event => events.push(event),
    });
    await service.prepareLanguage();
    assert.equal(service.ready, true);
    service.preview('test', text);
    await new Promise(resolve => setImmediate(resolve));
    const packet = events.find(e => e.type === 'voice.audio');
    assert.equal(packet?.sampleRate, 24000);
    assert.equal(packet.pcm.byteLength, 48000);
    service.close();
  });
}

test('Missing Russian SAPI voice reports a useful error without claiming readiness', async () => {
  const voice = new BillVoice(async () => { throw Object.assign(Error(), { code: 23 }); });
  const errors = [];
  const service = new VoiceService({
    url: 'http://127.0.0.1', language: 'ru', native: id => voice.forLanguage(id),
    emit: event => { if (event.type === 'voice.error') errors.push(event.message); },
  });
  await service.prepareLanguage();
  assert.equal(service.ready, false);
  assert.match(errors[0], /Windows SAPI/);
  service.close();
});
