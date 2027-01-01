// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';
import path from 'node:path';
import { readFileSync, lstatSync, realpathSync } from 'node:fs';
import { openCharacterStore } from './store.mjs';
import { isDeepStrictEqual } from 'node:util';
import bill54 from '../../../config/bill-voice-v54.json' with { type: 'json' };
import catalog from '../../../config/tts-catalog.json' with { type: 'json' };

const multilingual = catalog.models.find(({ id }) => id === 'chatterbox-multilingual-v3');
export const billProfileDir = 'data/voices/bill-cipher/ru';
export const billModel = { ...multilingual, name: 'Bill Cipher · Chatterbox Multilingual v3', voiceIdentity: 'bill-reference', languages: ['ru'] };

export const billQwenDir = 'data/voices/bill-cipher/qwen-a-v54';
export const billQwenModel = {
  ...catalog.models.find(({ id }) => id === bill54.engine),
  name: 'Bill Cipher · Qwen 1.7B RU · A · v54',
  voiceIdentity: 'bill-qwen-a-v54',
};

// A staged installation is never visible here. A damaged installed profile must
// fail closed instead of silently switching characters or running another model.
export function selectedBillModel(root) {
  return lstatSync(path.resolve(root, billQwenDir), { throwIfNoEntry: false })
    ? billQwenModel : billModel;
}

export function billProfile(root, model = selectedBillModel(root)) {
  const relative = model === billQwenModel ? billQwenDir : billProfileDir;
  const folder = path.resolve(root, relative);
  const read = (file, max) => {
    const location = path.join(folder, file);
    const stat = lstatSync(location);
    if (!stat.isFile() || stat.nlink !== 1 || !stat.size || stat.size > max ||
        realpathSync(location) !== path.join(realpathSync(root), relative, file))
      throw Error('Invalid local Bill voice file.');
    return readFileSync(location);
  };
  const profile = JSON.parse(read('voice-profile.json', 4096));
  if (model === billQwenModel) {
    if (!isDeepStrictEqual(profile, bill54) ||
        createHash('sha256').update(read('reference.wav', 6000000)).digest('hex') !==
          bill54.references.neutral.sha256)
      throw Error('Invalid local Bill Qwen profile.');
    const adapter = path.join(folder, bill54.adapter);
    const stat = lstatSync(adapter);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size < 8 || stat.size > 16000000 ||
        realpathSync(adapter) !== path.join(realpathSync(root), relative, bill54.adapter))
      throw Error('Invalid Bill Qwen adapter.');
    // The worker verifies both SHA-256 values before loading any adapter tensor.
    return profile;
  }
  const ref = profile.references?.neutral;
  if (profile.id !== 'bill-cipher-ru' || profile.language !== 'ru' || profile.engine !== billModel.id ||
      ref?.file !== 'reference.wav' || createHash('sha256').update(read('reference.wav', 1440044))
        .digest('hex') !== ref.sha256) throw Error('Invalid local Bill voice reference.');
  return profile;
}

export const JOHNNY_STOCK_VOICE = {
  ...multilingual,
  name: 'Chatterbox Multilingual v3 · Standard',
  voiceIdentity: 'standard',
  installLanguage: 'en',
};

export function installedCharacterVoice(root, voiceId, { verifyBytes = true } = {}) {
  if (!/^(capri|johnny)-(en|ru)-v1$/.test(voiceId)) return null;
  return openCharacterStore(root).resolve({ characterId: voiceId.split('-')[0], voiceId }, { verifyBytes });
}

export function johnnyVoiceModel(language, modelId) {
  if (modelId === JOHNNY_STOCK_VOICE.id || (language !== 'en' && language !== 'ru'))
    return JOHNNY_STOCK_VOICE.languages.includes(language) ? JOHNNY_STOCK_VOICE : null;
  if (language === 'en') return { id: 'chatterbox-turbo', backend: 'chatterbox-turbo' };
  if (language === 'ru') return { id: 'qwen3-tts-1.7b-capri-ru', backend: 'qwen3-tts' };
  return null;
}

export function characterVoiceRemoved(root, modelId) {
  const voiceId = {
    'chatterbox-turbo': 'capri-en-v1',
    'qwen3-tts-1.7b-capri-ru': 'capri-ru-v1',
  }[modelId];
  return Boolean(
    voiceId && openCharacterStore(root).voiceRemoved({ characterId: 'capri', voiceId }),
  );
}

export function characterVoiceBinding(
  root,
  { language, modelId, device, profileDir, verifyBytes = true } = {},
) {
  const store = openCharacterStore(root);
  const active = store.snapshot().active;
  if (active?.characterId === 'bill-cipher') {
    const model = selectedBillModel(root);
    if (language !== 'ru' || modelId !== model.id) throw Error('Bill requires his local Russian voice.');
    const profile = billProfile(root, model);
    const ref = profile.references.neutral.sha256;
    const qwen = model === billQwenModel;
    const key = createHash('sha256').update(JSON.stringify([
      'bill-cipher', active.revision, language, model.id, device, ref, profile.id, profile.adapterSha256,
    ])).digest('hex');
    return { model, key, profile, profileDir: qwen ? billQwenDir : billProfileDir, environment: {
      CAPRI_TTS_CHARACTER: 'bill-cipher', CAPRI_CHARACTER_VOICE_BINDING: key, CAPRI_BILL_REFERENCE: ref,
      ...(qwen && { CAPRI_BILL_QWEN: profile.id }),
    } };
  }
  if (active?.characterId === 'johnny') {
    const model = johnnyVoiceModel(language, modelId);
    if (!model) throw new Error('This character has no installed voice for this language.');
    if (model.voiceIdentity === 'standard') {
      const key = createHash('sha256')
        .update(JSON.stringify(['johnny', active.revision, language, model.id, device, 'standard']))
        .digest('hex');
      return {
        model,
        key,
        profile: { id: model.id },
        environment: {
          CAPRI_TTS_CHARACTER: 'johnny',
          CAPRI_JOHNNY_MULTILINGUAL: '1',
          CAPRI_CHARACTER_VOICE_BINDING: key,
        },
      };
    }
    const pack = installedCharacterVoice(root, `johnny-${language}-v1`, { verifyBytes });
    if (!pack) throw new Error('Install the Johnny voice in Characters first.');
    const descriptor = `${pack.revision}:${pack.inventorySha256}`;
    const key = createHash('sha256').update(JSON.stringify(['johnny', active.revision, language, model.id, device, descriptor])).digest('hex');
    return {
      model,
      key,
      profileDir: path.relative(root, pack.root).split(path.sep).join('/'),
      environment: {
        CAPRI_TTS_CHARACTER: 'johnny',
        CAPRI_CHARACTER_VOICE_BINDING: key,
        [language === 'en' ? 'CAPRI_JOHNNY_EN_VOICE' : 'CAPRI_JOHNNY_RU_VOICE']: descriptor,
      },
    };
  }
  if (active && active.characterId !== 'capri')
    throw new Error('This character has no Capri voice.');
  if (
    characterVoiceRemoved(root, modelId) &&
    (modelId !== 'chatterbox-turbo' || profileDir === 'data/voices/capri/en/exports/capri-en-v1')
  )
    throw new Error('The selected character voice was removed. Reinstall it in Characters.');
  const english =
    profileDir === 'data/voices/capri/en/exports/capri-en-v1'
      ? installedCharacterVoice(root, 'capri-en-v1', { verifyBytes })
      : null;
  const russian =
    modelId === 'qwen3-tts-1.7b-capri-ru'
      ? installedCharacterVoice(root, 'capri-ru-v1', { verifyBytes })
      : null;
  const official = (item) => (item ? `${item.revision}:${item.inventorySha256}` : '');
  const profile = english
    ? path.relative(root, english.root).split(path.sep).join('/')
    : profileDir;
  const key = createHash('sha256')
    .update(
      JSON.stringify({
        characterId: 'capri',
        characterRevision: active?.revision ?? 'legacy',
        language,
        modelId,
        device,
        profile,
        english: official(english),
        russian: official(russian),
      }),
    )
    .digest('hex');
  return {
    profileDir: profile,
    key,
    environment: {
      CAPRI_CHARACTER_VOICE_BINDING: key,
      CAPRI_CHARACTER_EN_VOICE: official(english),
      CAPRI_CHARACTER_RU_VOICE: official(russian),
    },
  };
}
