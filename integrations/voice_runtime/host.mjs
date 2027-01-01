import { readFileSync, existsSync, lstatSync } from 'node:fs';
import path from 'node:path';
import { availableParallelism } from 'node:os';
import {
  root,
  launch,
  request,
  managedProcess,
  stopManaged,
} from '../../packages/runtime/src/index.mjs';
import { LANGUAGE_PACKS } from '../../apps/desktop/renderer/language-settings.mjs';
import { waitForVoiceReady } from './readiness.mjs';
import { voiceStartupError, voiceExitKind } from './startup-error.mjs';
import { assertPrivatePath } from '../../packages/runtime/src/safe-file.mjs';
import {
  compatibleVoiceDevice,
  selectedVoiceModel,
  selectedJohnnyVoiceModel,
  voiceRuntime,
  voiceRuntimeKind,
} from '../../apps/desktop/voice-catalog-service.mjs';
import { speechModelsInstalled } from '../../apps/desktop/language-models.mjs';
import { readVoiceSettings } from '../../packages/runtime/src/voice-settings.mjs';
import { requiresPrivacyRestart } from '../../packages/runtime/src/host/processes.mjs';
import { voiceDeviceLaunch } from '../../packages/runtime/src/hardware/model-devices.mjs';
import { readModelDevices } from '../../packages/runtime/src/model-device-settings.mjs';
import { settings } from '../../packages/runtime/src/config/settings.mjs';
import { voiceWorkerEnvironment } from './environment.mjs';
import { selectedBillModel, characterVoiceBinding } from '../../packages/characters/src/voice-binding.mjs';
import { openCharacterStore } from '../../packages/characters/src/store.mjs';

export function companionVoiceSettings() {
  const value = readVoiceSettings(root);
  if (
    value.schemaVersion !== 1 ||
    !Number.isInteger(value.port) ||
    value.port < 1024 ||
    value.port > 65535 ||
    typeof value.enabled !== 'boolean'
  )
    throw new Error('Invalid companion voice settings');
  return value;
}
export const companionVoiceUrl = () => `http://127.0.0.1:${companionVoiceSettings().port}`;
export function companionVoiceInstalled(language) {
  const character = openCharacterStore(root).snapshot().active?.characterId ?? 'capri';
  return language
    ? speechModelsInstalled(root, language, character)
    : LANGUAGE_PACKS.some((pack) => pack.speechReady && speechModelsInstalled(root, pack.id, character));
}
export const companionVoiceHeaders = () => ({
  authorization: `Bearer ${readFileSync(path.join(root, 'data/speech/companion-voice-token'), 'utf8').trim()}`,
});

export async function startCompanionVoice({ language = 'en', signal, modelId } = {}) {
  if (!LANGUAGE_PACKS.some((pack) => pack.id === language && pack.speechReady))
    throw new Error('Unsupported spoken language');
  signal?.throwIfAborted();
  const config = companionVoiceSettings();
  // The explicit Turbo override is used only to validate a new training
  // candidate; normal speech always follows the saved per-language choice.
  if (modelId !== undefined && (modelId !== 'chatterbox-turbo' || language !== 'en'))
    throw new Error('Unsupported voice validation override.');
  const activeCharacter = openCharacterStore(root).snapshot().active?.characterId;
  const preferred = modelId
    ? { id: modelId, backend: 'chatterbox-turbo' }
    : activeCharacter === 'bill-cipher' ? selectedBillModel(root)
    : activeCharacter === 'johnny'
      ? selectedJohnnyVoiceModel(root, language)
      : selectedVoiceModel(root, language);
  if (!preferred) throw new Error('This character has no installed voice for this language.');
  const preferredDevice = readModelDevices(root).voice;
  const binding = characterVoiceBinding(root, {
    language,
    modelId: modelId ?? preferred.id,
    device: preferredDevice,
    profileDir: config.profileDir,
  });
  const selected = binding.model ?? preferred;
  const deviceKey = compatibleVoiceDevice(root, selected, preferredDevice);
  const expectedEngine = voiceRuntimeKind(selected);
  let expected = binding.profile;
  if (!expected) {
    const profile = path.resolve(root, binding.profileDir);
    if (!profile.startsWith(root + path.sep))
      throw new Error('Voice profile must stay in this project.');
    expected = JSON.parse(readFileSync(path.join(profile, 'voice-profile.json'), 'utf8'));
  }
  const { python, env: runtimeEnv } = voiceRuntime(root, selected, deviceKey);
  if (!existsSync(python))
    throw Object.assign(new Error('Install the voice environment with setup-voice-training.cmd.'), {
      code: 'CAPRI_VOICE_PYTHON_MISSING',
    });
  const marker = managedProcess('companion-voice');
  if (
    marker &&
    ((marker.deviceKey ?? 'auto') !== deviceKey ||
      requiresPrivacyRestart(marker) ||
      marker.isolatedEnvironment !== true)
  )
    await stopManaged('companion-voice');
  const health = async () =>
    request(`${companionVoiceUrl()}/health`, {
      headers: companionVoiceHeaders(),
      timeout: 3000,
      signal,
    });
  let current = await health().catch((error) => {
    // Another Capri installation may already own this port. Do not load a second
    // CUDA model just to discover that binding the HTTP socket will fail.
    if (/^HTTP (?:401|403) from /.test(error.message))
      throw Object.assign(
        new Error(
          'Voice port belongs to another installation. Close its voice service before starting this one.',
        ),
        { code: 'CAPRI_VOICE_PORT_BUSY' },
      );
    return null;
  });
  signal?.throwIfAborted();
  if (current && !managedProcess('companion-voice'))
    throw Object.assign(new Error('Voice port belongs to an unmanaged process.'), {
      code: 'CAPRI_VOICE_PORT_BUSY',
    });
  if (
    current &&
    (current.protocolVersion !== 2 ||
      current.voiceBinding !== binding.key ||
      current.activeEngine !== expectedEngine ||
      current.profile !== expected.id ||
      current.adapterSha256 !== expected.adapterSha256)
  ) {
    await stopManaged('companion-voice');
    current = null;
  }
  signal?.throwIfAborted();
  const startedAt = Date.now();
  let worker = managedProcess('companion-voice');
  let workerExitCode;
  const diagnoseWorkerFailure = (error) => {
    signal?.throwIfAborted();
    if (workerExitCode !== undefined && error.exitCode === undefined)
      error.exitCode = workerExitCode;
    for (const record of ['voice-startup-status.json', 'voice-startup-error.json']) {
      try {
        const file = path.join(root, 'data/run', record);
        assertPrivatePath(file);
        const info = lstatSync(file);
        if (!info.isFile() || info.nlink !== 1 || info.size > 4096) continue;
        const diagnosed = voiceStartupError(
          JSON.parse(readFileSync(file, 'utf8')),
          { pid: worker?.pid ?? error.servicePid, startedAt },
          error,
        );
        if (diagnosed) {
          diagnosed.exitKind = voiceExitKind(diagnosed.exitCode);
          return diagnosed;
        }
      } catch {
        // Preserve the original process error if diagnostics are unavailable.
      }
    }
    error.exitKind = voiceExitKind(error.exitCode);
    error.startupElapsedMs = Date.now() - startedAt;
    error.startupStage = 'voice-unreported';
    return error;
  };
  if (!current && !worker) {
    const device = await voiceDeviceLaunch(root, python, runtimeEnv, {
      qwen: selected.backend === 'qwen3-tts',
      deviceKey,
    });
    worker = await launch(
      'companion-voice',
      python,
      [
        '-m',
        'integrations.voice_runtime.server',
        '--language',
        language,
        ...(modelId ? ['--validate-turbo'] : []),
      ],
      undefined,
      {
        cleanEnv: true,
        onExit: (code) => {
          if (Number.isInteger(code)) workerExitCode = code;
        },
        env: {
          ...voiceWorkerEnvironment(),
          ...runtimeEnv,
          ...device.env,
          ...binding.environment,
          CAPRI_CPU_THREADS: String(
            Math.max(1, Math.min(settings.cpuThreads ?? 8, availableParallelism())),
          ),
        },
        deviceKey: device.key,
      },
    ).catch((error) => {
      throw diagnoseWorkerFailure(error);
    });
  }
  const result = await waitForVoiceReady({
    health,
    isRunning: () => managedProcess('companion-voice') !== null,
    signal,
  }).catch((error) => {
    throw diagnoseWorkerFailure(error);
  });
  if (
    result?.ready !== true ||
    result.protocolVersion !== 2 ||
    result.voiceBinding !== binding.key ||
    result.engine !== 'chatterbox-turbo' ||
    result.profile !== expected.id ||
    result.adapterSha256 !== expected.adapterSha256 ||
    result.activeEngine !== expectedEngine
  )
    throw Object.assign(
      new Error(
        'Running voice service does not match the selected profile. Restart Capri with stop.cmd.',
      ),
      { code: 'CAPRI_VOICE_PROFILE_MISMATCH' },
    );
  return result;
}
