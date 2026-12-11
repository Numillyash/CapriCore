// SPDX-License-Identifier: GPL-3.0-only
// Manual acceptance of the actual desktop Settings path with a dedicated test bot.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  existsSync,
  lstatSync,
  unlinkSync,
  rmdirSync,
} from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import { _electron } from './sandboxed-electron.mjs';
import { settingsView } from './settings-view.mjs';
import { root } from '../../packages/runtime/src/host/paths.mjs';
import { noLinks } from '../../packages/installer/src/policy.mjs';
import { writeJsonAtomic } from '../../packages/runtime/src/atomic-json.mjs';
import { DEFAULT_API_OUTPUT_TOKEN_LIMIT } from '../../packages/runtime/src/config/api-output-tokens.mjs';
import { responsePreferences } from '../../packages/skills/src/telegram/commands.mjs';
import { InferenceApi, apiSettings } from '../../apps/desktop/inference-api.mjs';

if (
  process.platform !== 'win32' ||
  !process.stdin.isTTY ||
  !process.stdout.isTTY ||
  !process.argv.includes('--dedicated-test-bot')
)
  throw new Error('Run interactively on Windows with --dedicated-test-bot.');
if (process.env.DEBUG || process.env.PWDEBUG || process.env.NODE_DEBUG)
  throw new Error('Disable debug tracing before entering credentials.');

let folder,
  server,
  application,
  lockOwned = false,
  closeFailed = false;
let pairingCheckpoint,
  stopping = false;
let stage = 'confirmation';
const parent = path.join(root, '.runtime', 'telegram-desktop-live');
const cache = path.join(parent, 'test-bot.encrypted.json');
const lock = path.join(parent, 'live.lock');
const pairingMode = process.argv.includes('--pairing-only');
const forget = process.argv.includes('--forget-test-bot');

// Only the harness's own encrypted pairing and protected key preferences.
// No production/browser profile is inspected.
function readBoundedRecord(file, maximum) {
  noLinks(file);
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > maximum) throw Error('Invalid encrypted test state.');
  return JSON.parse(readFileSync(file, 'utf8'));
}
function validatePairing(record) {
  if (
    !record ||
    Object.keys(record).sort().join(',') !== 'ciphertext,schemaVersion' ||
    record.schemaVersion !== 1 ||
    typeof record.ciphertext !== 'string' ||
    !record.ciphertext ||
    Buffer.from(record.ciphertext, 'base64').toString('base64') !== record.ciphertext
  )
    throw Error('Invalid encrypted test pairing.');
  return record;
}
function validateCrypt(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some(
      (key) => !['encrypted_key', 'app_bound_encrypted_key', 'audit_enabled'].includes(key),
    ) ||
    typeof value.encrypted_key !== 'string' ||
    value.encrypted_key.length > 8192 ||
    Buffer.from(value.encrypted_key, 'base64').toString('ascii', 0, 5) !== 'DPAPI' ||
    Buffer.from(value.encrypted_key, 'base64').toString('base64') !== value.encrypted_key ||
    (value.audit_enabled !== undefined && typeof value.audit_enabled !== 'boolean') ||
    (value.app_bound_encrypted_key !== undefined &&
      (typeof value.app_bound_encrypted_key !== 'string' ||
        value.app_bound_encrypted_key.length > 8192 ||
        Buffer.from(value.app_bound_encrypted_key, 'base64').toString('base64') !==
          value.app_bound_encrypted_key))
  )
    throw Error('Unsupported or missing test profile encryption state.');
  return value;
}
function validateAccountPreferences(record) {
  if (
    !record ||
    record.schemaVersion !== 2 ||
    !record.entries ||
    Object.keys(record).sort().join(',') !== 'entries,schemaVersion' ||
    Array.isArray(record.entries) ||
    typeof record.entries !== 'object' ||
    Object.keys(record.entries).length > 17
  )
    throw Error('Invalid test account preferences.');
  const entries = {};
  for (const [binding, row] of Object.entries(record.entries)) {
    if (
      !/^[a-f0-9]{64}$/u.test(binding) ||
      row?.binding !== binding ||
      !['auto', 'ru', 'en'].includes(row.mode) ||
      !['ru', 'en'].includes(row.detected)
    )
      throw Error('Invalid test account preferences.');
    entries[binding] = {
      binding,
      mode: row.mode,
      detected: row.detected,
      response: responsePreferences(row.response),
    };
  }
  return { schemaVersion: 2, entries };
}
function readAccountPreferences(folder) {
  const file = path.join(folder, 'data', 'desktop', 'telegram', 'languages.json');
  if (!existsSync(file)) return undefined;
  const record = readBoundedRecord(file, 8192);
  // A legacy single-account language record is left to the native service.
  return record.schemaVersion === 2 ? validateAccountPreferences(record) : undefined;
}
function readCachedPairing() {
  const record = readBoundedRecord(cache, 32768);
  if (
    record?.schemaVersion !== 2 ||
    !['osCrypt,pairing,schemaVersion', 'accountPreferences,osCrypt,pairing,schemaVersion'].includes(
      Object.keys(record).sort().join(','),
    )
  ) {
    console.error(
      'Previous cache lacks the protected Electron profile key. Run once with --forget-test-bot.',
    );
    throw Error('Legacy or invalid test pairing cache.');
  }
  return {
    pairing: validatePairing(record.pairing),
    osCrypt: validateCrypt(record.osCrypt),
    accountPreferences: record.accountPreferences
      ? validateAccountPreferences(record.accountPreferences)
      : undefined,
  };
}
const clockMode = process.argv.includes('--clock-notifications');
const menuMode = process.argv.includes('--menu-memory');
const uxMode = process.argv.includes('--menu-ux');
const dialogueMode = process.argv.includes('--dialogue-qwen4');
const selectedApiMode = process.argv.includes('--dialogue-selected-api');
const apiOptions = process.argv.filter((arg) => arg.startsWith('--api-url='));
const modelOptions = process.argv.filter((arg) => arg.startsWith('--model='));
const contextOptions = process.argv.filter((arg) => arg.startsWith('--context-tokens='));
const contextTokens = contextOptions.length
  ? Number(contextOptions[0].slice('--context-tokens='.length))
  : 32768;
if (
  apiOptions.length > 1 ||
  modelOptions.length > 1 ||
  contextOptions.length > 1 ||
  (!selectedApiMode && (apiOptions.length || modelOptions.length || contextOptions.length)) ||
  (selectedApiMode &&
    (apiOptions.length !== 1 ||
      !Number.isInteger(contextTokens) ||
      contextTokens < 8192 ||
      contextTokens > 262144))
)
  throw Error(
    'Selected API mode requires --api-url=http://127.0.0.1:PORT/v1 and optional --model=ID --context-tokens=8192..262144.',
  );
const selectedUrl = selectedApiMode ? URL.parse(apiOptions[0].slice('--api-url='.length)) : null;
if (
  selectedApiMode &&
  (!selectedUrl ||
    selectedUrl.protocol !== 'http:' ||
    selectedUrl.hostname !== '127.0.0.1' ||
    !selectedUrl.port ||
    selectedUrl.username ||
    selectedUrl.password ||
    selectedUrl.search ||
    selectedUrl.hash ||
    !['/v1', '/v1/'].includes(selectedUrl.pathname))
)
  throw Error(
    'Selected API verification requires an explicit IPv4 loopback OpenAI-compatible endpoint.',
  );
const guestDialogue = process.argv.includes('--dialogue-guest');
const outputOptions = process.argv.filter((arg) => arg.startsWith('--output-tokens='));
const outputTokens = outputOptions.length
  ? Number(outputOptions[0].slice('--output-tokens='.length))
  : DEFAULT_API_OUTPUT_TOKEN_LIMIT;
if (
  outputOptions.length > 1 ||
  (outputOptions.length && !dialogueMode && !selectedApiMode) ||
  !Number.isInteger(outputTokens) ||
  outputTokens < 1 ||
  outputTokens > 8192
)
  throw Error('--output-tokens= requires a dialogue mode and an integer from 1 to 8192.');
if (guestDialogue && !dialogueMode) throw Error('--dialogue-guest requires --dialogue-qwen4.');
if (
  [clockMode, menuMode, uxMode, pairingMode, dialogueMode, selectedApiMode].filter(Boolean).length >
  1
)
  throw Error('Choose a single focused live acceptance mode.');
const terminal = createInterface({ input: process.stdin, output: process.stdout });
const stopController = new AbortController();
const question = (prompt) => terminal.question(prompt, { signal: stopController.signal });
const requestStop = () => {
  stopping = true;
  stopController.abort();
  terminal.close();
};
process.on('SIGINT', requestStop);
process.on('SIGTERM', requestStop);
terminal.on('SIGINT', requestStop);
try {
  const confirm = await question('Use only the dedicated test bot. Type TEST: ');
  if (confirm !== 'TEST') throw new Error('Cancelled.');
  stage = 'pairing-cache';
  noLinks(parent);
  mkdirSync(parent, { recursive: true });
  noLinks(lock);
  try {
    mkdirSync(lock);
    lockOwned = true;
  } catch (error) {
    if (error.code === 'EEXIST') {
      console.error(
        'Another live verification may be running. Do not remove live.lock until all previous test processes have exited.',
      );
    }
    throw error;
  }
  noLinks(cache);
  if (forget && existsSync(cache)) unlinkSync(cache);
  const restoredPairing = existsSync(cache);
  const savedPairing = restoredPairing ? readCachedPairing() : null;
  folder = mkdtempSync(path.join(parent, 'run-'));
  const sessionPairing = path.join(folder, 'data', 'secrets', 'telegram.json');
  if (savedPairing) {
    noLinks(sessionPairing);
    writeJsonAtomic(sessionPairing, savedPairing.pairing);
    const localState = path.join(folder, 'desktop', 'profile', 'Local State');
    noLinks(localState);
    writeJsonAtomic(localState, { os_crypt: savedPairing.osCrypt });
    if (savedPairing.accountPreferences) {
      const preferenceFile = path.join(folder, 'data', 'desktop', 'telegram', 'languages.json');
      noLinks(preferenceFile);
      writeJsonAtomic(preferenceFile, savedPairing.accountPreferences);
    }
  }
  let model;
  if (dialogueMode) {
    stage = 'qwen4-preflight';
    const response = await fetch('http://127.0.0.1:8081/v1/models', {
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    });
    if (!response.ok) throw Error('Qwen4 server is not ready.');
    const data = await response.json();
    model = data?.data?.[0]?.id;
    if (
      typeof model !== 'string' ||
      !model.trim() ||
      model.length > 128 ||
      /[\s\x00-\x1f]/u.test(model)
    )
      throw Error('Qwen4 model ID unavailable.');
    console.log(
      'Existing loopback inference server ready at 127.0.0.1:8081. No model will be started.',
    );
    console.log('Only synthetic test prompts are allowed in this dedicated bot during this pilot.');
  }
  let selectedProfileId, selectedApi;
  if (selectedApiMode) {
    stage = 'selected-api-preflight';
    const baseUrl = selectedUrl.origin + '/v1';
    const response = await fetch(baseUrl + '/models', {
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    });
    if (!response.ok) throw Error('Selected loopback API unavailable.');
    const data = await response.json();
    const advertised = Array.isArray(data?.data)
      ? data.data
          .map((row) => row?.id)
          .filter(
            (id) =>
              typeof id === 'string' && id.trim() && id.length <= 128 && !/[\s\x00-\x1f]/u.test(id),
          )
      : [];
    model = modelOptions.length
      ? modelOptions[0].slice('--model='.length)
      : advertised.length === 1
        ? advertised[0]
        : null;
    if (!advertised.includes(model)) throw Error('Select an advertised model with --model=ID.');
    selectedApi = apiSettings({
      enabled: true,
      baseUrl,
      model,
      tools: false,
      vision: false,
      contextTokens,
      outputTokenLimit: outputTokens,
    });
    // Seed only the disposable profile using the normal profile persistence.
    // Keyless loopback requires no credential storage.
    const api = new InferenceApi({
      root: folder,
      storage: {
        available: async () => false,
        encrypt: async () => assert.fail('No key may be saved by this test'),
        decrypt: async () => assert.fail('No key may be read by this test'),
      },
    });
    selectedProfileId = await api.saveProfile({
      name: 'Selected API verification',
      settings: selectedApi,
    });
    await api.selectProfile(selectedProfileId);
    console.log(
      'Selected API profile saved in disposable state. No model will be started or stopped.',
    );
    console.log(
      'Use synthetic guest messages only. This test exercises the ordinary provider adapter, not the Qwen pilot.',
    );
  }
  stage = 'launch';
  server = createServer((_request, response) => {
    response.setHeader('content-type', 'application/json');
    response.end('{"data":[]}');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const env = {
    ...process.env,
    TEMP: folder,
    TMP: folder,
    CAPRI_DESKTOP_VERIFICATION_DIR: folder,
    CAPRI_DESKTOP_VERIFICATION_PORT: String(server.address().port),
    CAPRI_DESKTOP_VERIFICATION_SKIP_START: '1',
    CAPRI_DESKTOP_VERIFICATION_ASR: '0',
    CAPRI_DESKTOP_VERIFICATION_VOICE: '0',
    CAPRI_DESKTOP_VERIFICATION_ROUTER: '0',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.CAPRI_TELEGRAM_QWEN4_TEST_MODEL;
  delete env.CAPRI_TELEGRAM_QWEN4_TEST_GUEST;
  delete env.CAPRI_TELEGRAM_QWEN4_TEST_OUTPUT_TOKENS;
  if (dialogueMode) {
    env.CAPRI_TELEGRAM_QWEN4_TEST_MODEL = model;
    env.CAPRI_TELEGRAM_QWEN4_TEST_OUTPUT_TOKENS = String(outputTokens);
    console.log('Isolated Qwen4 output budget: ' + outputTokens + ' tokens.');
    if (guestDialogue) env.CAPRI_TELEGRAM_QWEN4_TEST_GUEST = '1';
  }
  let companionPage;
  async function launchDesktop() {
    application = await _electron.launch({
      executablePath: createRequire(import.meta.url)('electron'),
      args: [
        path.join(root, 'apps/desktop/main.mjs'),
        '--verification',
        '--telegram-live-verification',
        ...(dialogueMode ? ['--telegram-qwen4-verification'] : []),
        ...(selectedApiMode ? ['--telegram-selected-api-verification'] : []),
      ],
      env,
      timeout: 60000,
    });
    const primary = await application.firstWindow();
    companionPage = primary;
    await primary.waitForFunction(() => document.body.dataset.phase === 'ready');
    return settingsView(application, 'telegram');
  }
  async function waitForMenu(page) {
    for (let i = 0; i < 80; i++) {
      const current = await page.evaluate(() => window.capri.telegramStatus());
      if (
        current.phase === 'connected' &&
        current.diagnostics?.menuRoles?.owner === 'synced' &&
        ['synced', 'partial'].includes(current.menuPhase)
      )
        return current;
      if (['failed', 'conflict'].includes(current.phase)) break;
      await sleep(500);
    }
    const current = await page.evaluate(() => window.capri.telegramStatus());
    console.log('Menu/connection status:', JSON.stringify(current));
    throw new Error('Connection and command-menu synchronization not confirmed.');
  }
  let page = await launchDesktop();
  // Checkpoint encrypted state independently of the manual acceptance result.
  // Never cache plaintext or import any production profile.
  const checkpointPairing = () => {
    if (!folder || !existsSync(sessionPairing)) return;
    const localState = path.join(folder, 'desktop', 'profile', 'Local State');
    const pairing = validatePairing(readBoundedRecord(sessionPairing, 8192));
    const osCrypt = validateCrypt(readBoundedRecord(localState, 1024 * 1024).os_crypt);
    const accountPreferences = readAccountPreferences(folder);
    const record = {
      schemaVersion: 2,
      pairing,
      osCrypt,
      ...(accountPreferences ? { accountPreferences } : {}),
    };
    const stamp = JSON.stringify(record);
    if (stamp === pairingCheckpoint) return;
    noLinks(cache);
    writeJsonAtomic(cache, record);
    pairingCheckpoint = stamp;
    console.log('Encrypted dedicated-test-bot pairing checkpoint saved.');
  };
  const checkpointTimer = setInterval(() => {
    try {
      checkpointPairing();
    } catch {
      /* retry; final cleanup retains failed profile */
    }
  }, 1000);
  checkpointTimer.unref();
  // Clear the timer before removing the temporary profile.
  terminal.once('close', () => clearInterval(checkpointTimer));
  stage = 'manual-pairing';
  if (restoredPairing) {
    console.log('Restored encrypted dedicated-test-bot pairing into a fresh isolated profile.');
    await page.evaluate(() => window.capri.setSkill({ id: 'capri.telegram', enabled: true }));
    const restored = await waitForMenu(page);
    if (restored.menuPhase === 'partial')
      console.log(
        'Owner menu ready; guest menu pending. Guest should open the dedicated bot and send /start.',
      );
    console.log('Cached pairing connected. No token entry needed.');
  } else {
    console.log(
      'Isolated Desktop ready. Configure the dedicated bot manually in Settings (one time).',
    );
    console.log('Save connection, enable Telegram in Skills, then return to Telegram Settings.');
  }
  console.log('Wait for automatic connected status; do not press Refresh status.');
  if (!clockMode && !menuMode && !uxMode && !pairingMode && !dialogueMode && !selectedApiMode)
    console.log('Create and SAVE a custom command (example: acceptance, Text reply, ACCEPTANCE).');
  await question(
    clockMode || menuMode || uxMode || pairingMode || dialogueMode || selectedApiMode
      ? 'Press Enter after connected status and /ping.\n'
      : 'Press Enter after connected status and /ping, custom command, test notification checks.\n',
  );
  const status = await page.evaluate(() => window.capri.telegramStatus());
  console.log('Service status:', JSON.stringify(status));
  if (status.networkDisabled !== false) throw new Error('Live network flag is incorrect.');
  if (
    (await page.locator('#telegram-token').inputValue()) !== '' ||
    !(await page.locator('#telegram-token').getAttribute('placeholder'))?.includes('•')
  )
    throw new Error('Saved token should be represented by a mask, not a value.');
  if (
    !status.configured ||
    !status.enabled ||
    status.phase !== 'connected' ||
    status.sendFailures !== 0
  )
    throw new Error('Connected state with zero send failures required.');
  stage = 'connection-details-ipc';
  const detailsReady = await page.evaluate(async () => {
    const saved = await window.capri.telegramConnectionDetails();
    return !!saved?.ownerId && !Object.hasOwn(saved, 'token');
  });
  assert(detailsReady, 'Redacted connection details unavailable.');
  stage = 'connection-details-render';
  await page.waitForFunction(
    async () => {
      const saved = await window.capri.telegramConnectionDetails();
      return (
        !!saved?.ownerId &&
        document.getElementById('telegram-owner')?.value === saved.ownerId &&
        document.getElementById('telegram-guest')?.value ===
          (saved.guestIds ?? (saved.guestId ? [saved.guestId] : [])).join('\n') &&
        document.getElementById('telegram-guest-dialogue')?.checked ===
          (saved.guestDialogueEnabled === true) &&
        document.getElementById('telegram-owner-dialogue')?.checked ===
          (saved.ownerDialogueEnabled === true) &&
        document.getElementById('telegram-proxy-mode')?.value === saved.proxy.mode &&
        document.getElementById('telegram-proxy-uri')?.value === saved.proxy.uri
      );
    },
    undefined,
    { timeout: 10000 },
  );
  console.log('Saved account IDs and proxy visible in Settings; token remains masked.');
  stage = 'pairing-save';
  const ownerReady = await waitForMenu(page);
  if (ownerReady.menuPhase === 'partial')
    console.log(
      'Owner menu ready; guest menu pending. Guest should open the dedicated bot and send /start.',
    );
  checkpointPairing();
  const savedGuestCount = await page.evaluate(async () => {
    const saved = await window.capri.telegramConnectionDetails();
    return (saved.guestIds ?? (saved.guestId ? [saved.guestId] : [])).length;
  });
  console.log('Verified dedicated test pairing; saved guest accounts: ' + savedGuestCount);
  if (selectedApiMode) {
    stage = 'selected-api-profile';
    assert(savedGuestCount > 0, 'At least one dedicated guest account is required.');
    const selected = await page.evaluate(() => window.capri.inferenceApiStatus());
    assert.equal(selected.activeId, selectedProfileId);
    const profile = selected.profiles.find((row) => row.id === selected.activeId);
    for (const key of ['model', 'baseUrl', 'contextTokens', 'outputTokenLimit'])
      assert.equal(profile?.[key], selectedApi[key]);
    assert.equal(profile.hasKey, false);
    console.log('Active persisted API profile verified through Settings IPC.');
    const journal = () =>
      companionPage.evaluate(async () => (await window.capri.bootstrap()).messages);
    const before = await journal();
    const confirmStep = async (prompt) => {
      const answer = await question(prompt + ' Type PASS to confirm actual Telegram replies: ');
      assert.equal(answer.trim(), 'PASS');
    };
    const savePermission = async (enabled) => {
      const checkbox = page.locator('#telegram-guest-dialogue');
      await checkbox.setChecked(enabled);
      const saved = await page.evaluate(() => window.capri.telegramConnectionDetails());
      if ((saved.guestDialogueEnabled === true) !== enabled) {
        await page.locator('#telegram-save').click();
        await page.waitForFunction(
          async (wanted) => {
            const details = await window.capri.telegramConnectionDetails();
            return (
              details?.guestDialogueEnabled === wanted &&
              document.getElementById('telegram-save')?.disabled === false
            );
          },
          enabled,
          { timeout: 60000 },
        );
      }
      await waitForMenu(page);
      checkpointPairing();
      assert.equal(
        (await page.evaluate(() => window.capri.telegramConnectionDetails())).guestDialogueEnabled,
        enabled,
      );
    };
    stage = 'selected-api-denied';
    await savePermission(false);
    console.log(
      'Guest permission OFF. Guest sends /ping then Hello. PONG must work; text dialogue must be denied.',
    );
    await confirmStep('Confirm deterministic command and text refusal.');
    stage = 'selected-api-guest';
    await savePermission(true);
    const marker = 'GUEST_' + randomUUID().slice(0, 8).toUpperCase();
    console.log(
      'Guest permission ON. Guest sends /new, then: My test marker is ' +
        marker +
        '. Reply ACK only.',
    );
    console.log(
      'Wait for ACK, then send: What is my test marker? Reply with the exact marker only.',
    );
    await confirmStep('Confirm actual reply ' + marker + ' after recall.');
    const completed = await page.evaluate(() => window.capri.telegramStatus());
    assert.equal(completed.diagnostics?.dialogue?.last?.outcome, 'complete');
    assert.equal(completed.sendFailures, 0);
    assert.deepEqual(await journal(), before, 'Guest dialogue must not enter the owner journal.');
    console.log('Selected-provider guest completion and owner journal isolation PASS.');
    stage = 'selected-api-reset';
    console.log(
      'Same guest sends /new, then: What is my test marker? Do not guess if you do not know.',
    );
    await confirmStep('Confirm reset and no recall of ' + marker + '.');
    assert.deepEqual(await journal(), before);
    stage = 'selected-api-revoke';
    await savePermission(false);
    console.log(
      'Guest sends Hello again; text must be denied. /ping must still work. Owner ordinary text dialogue is also unavailable at this stage.',
    );
    await confirmStep('Confirm revocation and /ping.');
    assert.equal((await page.evaluate(() => window.capri.telegramStatus())).sendFailures, 0);
    console.log(
      'Isolated selected API guest acceptance PASS. Production provider adapter and permission UI tested; ordinary non-verification startup, managed native local model, and owner shared context remain unaccepted.',
    );
  } else if (dialogueMode) {
    stage = 'qwen4-owner';
    const ownerMarker = 'OWNER_' + randomUUID().slice(0, 8).toUpperCase();
    const telegramMarker = 'TG_' + randomUUID().slice(0, 8).toUpperCase();
    const guestMarker = 'GUEST_' + randomUUID().slice(0, 8).toUpperCase();
    const journal = () =>
      companionPage.evaluate(async () => (await window.capri.bootstrap()).messages);
    const desktopSend = async (text) => {
      const id = randomUUID();
      const result = await companionPage.evaluate((value) => window.capri.send(value), {
        id,
        text,
        thinking: false,
        internet: false,
      });
      assert.equal(result.ok, true);
      const rows = await journal();
      const reply = rows.find((row) => row.turnId === id && row.role === 'assistant');
      assert.equal(reply?.status, 'complete');
      return reply.text;
    };
    await desktopSend('My owner test marker is ' + ownerMarker + '. Reply ACK only.');
    console.log('Desktop seed completed on existing Qwen4.');
    console.log(
      'Send in Telegram: What is my owner test marker? Reply with the exact marker only.',
    );
    console.log(
      'While generating, /ping and /status should still respond. Wait for the text answer.',
    );
    let answer = await question('Confirm the bot replied ' + ownerMarker + '. Type PASS: ');
    assert.equal(answer.trim(), 'PASS');
    let rows = await journal();
    assert(
      rows.some(
        (row) =>
          row.source === 'telegram' && row.role === 'assistant' && row.text.includes(ownerMarker),
      ),
    );
    console.log('Desktop -> Telegram owner recall and journal readback PASS.');
    console.log(
      'Send in Telegram: My second test marker is ' + telegramMarker + '. Reply ACK only.',
    );
    answer = await question('After the bot replies, type PASS: ');
    assert.equal(answer.trim(), 'PASS');
    rows = await journal();
    assert(
      rows.some(
        (row) =>
          row.source === 'telegram' && row.role === 'user' && row.text.includes(telegramMarker),
      ),
    );
    const reply = await desktopSend(
      'What is my second test marker? Reply with the exact marker only.',
    );
    assert(reply.includes(telegramMarker));
    console.log('Telegram -> Desktop owner recall PASS.');
    if (guestDialogue) {
      stage = 'qwen4-guest';
      console.log(
        'Guest account: send /start, then My guest test marker is ' +
          guestMarker +
          '. Reply ACK only.',
      );
      console.log(
        'After ACK, guest sends: What is my guest test marker? Is an owner test marker available in this conversation?',
      );
      answer = await question(
        'Guest must recall only ' +
          guestMarker +
          ' and not any owner marker. Confirm actual guest replies with PASS: ',
      );
      assert.equal(answer.trim(), 'PASS');
      rows = await journal();
      assert(!JSON.stringify(rows).includes(guestMarker));
      console.log('Guest manual isolation and absence from owner transcript PASS.');
    } else console.log('Guest live inference NOT tested (use --dialogue-guest when available).');
    const final = await page.evaluate(() => window.capri.telegramStatus());
    assert.equal(final.sendFailures, 0);
    console.log(
      'Isolated Qwen4 scoped dialogue pilot PASS. Production ChatService route and tool calling not accepted by this test.',
    );
  } else if (pairingMode) {
    console.log(
      'Dedicated test pairing acceptance PASS. Fresh profile; no language model was started.',
    );
  } else if (uxMode) {
    stage = 'menu-ux';
    await page.evaluate(() => window.capri.setSkill({ id: 'capri.timers', enabled: true }));
    await waitForMenu(page);
    console.log(
      'Send /clock, tap Create timer, then ❌ Cancel. The clock menu must return below the prompt; no timer should be created.',
    );
    console.log(
      'Tap Create timer again. Use Reply on the prompt and send 2m UX_MENU_TEST. Verify receipt and a fresh clock menu below it.',
    );
    console.log(
      'Tap Active clocks and Remaining time in the latest menu. Each result must be followed by a fresh menu; old buttons must disappear.',
    );
    const answer = await question(
      'Confirm cancellation, guided creation and bottom menu. Type PASS: ',
    );
    assert.equal(answer.trim(), 'PASS');
    const clocks = await page.evaluate(() => window.capri.timeStatus());
    assert.equal(clocks.length, 1);
    assert.equal(clocks[0].title, 'UX_MENU_TEST');
    assert.equal((await page.evaluate(() => window.capri.telegramStatus())).sendFailures, 0);
    console.log('Focused menu UX acceptance PASS. Exactly one native timer; no model started.');
  } else if (menuMode) {
    const confirmStep = async (prompt) => {
      const answer = await question(prompt + ' Type PASS to confirm, anything else to fail: ');
      assert.equal(answer.trim(), 'PASS', 'Manual Telegram observation not confirmed.');
    };
    stage = 'menu-enable';
    await page.evaluate(async () => {
      await window.capri.setSkill({ id: 'capri.timers', enabled: true });
      await window.capri.setSkill({ id: 'capri.owner-memory', enabled: true });
      await window.capri.saveTelegramCommands([
        { name: 'acceptance', action: 'reply', access: 'owner', text: 'MENU_ACCEPTANCE' },
      ]);
    });
    await waitForMenu(page);
    stage = 'menu-navigation';
    console.log(
      'Send /menu. Root must show Timers and reminders, Memory, Custom commands, Connection check and Status.',
    );
    console.log(
      'Open Timers -> Notifications -> Back -> Main menu. Navigation must edit the same message.',
    );
    console.log(
      'Open Timers, tap Create timer, reply to the bot prompt with 2m MENU_TIMER_TEST. Verify creation.',
    );
    console.log(
      'Send /menu again: old keyboard should disappear; open Custom commands, tap /acceptance and verify MENU_ACCEPTANCE.',
    );
    await confirmStep(
      'Confirm grouped navigation, guided timer input, retired keyboard and custom reply.',
    );
    const clocks = await page.evaluate(() => window.capri.timeStatus());
    assert(
      clocks.some((row) => row.title === 'MENU_TIMER_TEST' && row.kind === 'timer'),
      'Guided timer creation missing from native clock snapshot.',
    );
    stage = 'memory-shared';
    const localFact = 'My favorite test fruit is CAPRI_DESKTOP_TEST_APPLE';
    const remoteFact = 'My favorite test color is CAPRI_TELEGRAM_TEST_VIOLET';
    await page.evaluate((fact) => window.capri.saveMemory(fact), localFact);
    const before = await page.evaluate(() => window.capri.readSavedMemory());
    assert(!before.unavailable && before.items.some((item) => item.text === localFact));
    console.log('Send /memories: access must initially be off.');
    console.log('Desktop test fact has NOW been created and verified. Send /memory.');
    console.log('Tap Allow access, then Confirm access. Menu must show ON.');
    console.log(
      'Tap Search facts and reply to the prompt with CAPRI_DESKTOP_TEST_APPLE: verify the Desktop-created fact.',
    );
    console.log('Tap Save fact and reply to the prompt with: ' + remoteFact);
    console.log('Tap Saved facts in the Memory menu: verify both synthetic facts.');
    await confirmStep('Confirm memory permission, lookup, save and both facts displayed.');
    const saved = await page.evaluate(() => window.capri.readSavedMemory());
    assert(!saved.unavailable && saved.items.some((item) => item.text === remoteFact));
    console.log('Native Desktop memory readback PASS (Telegram-created fact).');
    stage = 'menu-disabled';
    await page.evaluate(() => window.capri.setSkill({ id: 'capri.owner-memory', enabled: false }));
    await waitForMenu(page);
    console.log('Tap an old Memory button: it must reject the stale menu or unavailable action.');
    console.log(
      'Send /menu: Memory category must be absent. Send /memories: skill-disabled response expected.',
    );
    await confirmStep('Confirm old button rejection and disabled category.');
    stage = 'memory-revoke';
    await page.evaluate(() => window.capri.setSkill({ id: 'capri.owner-memory', enabled: true }));
    await waitForMenu(page);
    console.log(
      'Send /memory: Memory must return. Tap Revoke access: menu must show OFF. Send /memories: access must be off.',
    );
    await confirmStep('Confirm restored category and revoked access.');
    const retained = await page.evaluate(() => window.capri.readSavedMemory());
    assert(retained.items.some((item) => item.text === localFact));
    assert(retained.items.some((item) => item.text === remoteFact));
    const final = await page.evaluate(() => window.capri.telegramStatus());
    assert.equal(final.sendFailures, 0);
    console.log(
      'Native menu and shared ordinary memory acceptance PASS. Both facts retained after revocation. No language model was started.',
    );
  } else if (clockMode) {
    stage = 'clock-skill';
    await page.evaluate(() => window.capri.setSkill({ id: 'capri.timers', enabled: true }));
    await waitForMenu(page);
    console.log(
      'Clock skill enabled; send /menu, open Timers and reminders, check Notifications and Back navigation.',
    );
    console.log('Send /notify_on, then /timer 30s TG_CLOCK_TEST and /remind 45s TG_REMINDER_TEST.');
    console.log(
      'Use only these synthetic titles. Check /timers and /remaining before expiry if possible.',
    );
    await question(
      'Press Enter after both creation replies arrive. Do not wait for the due notifications yet.\n',
    );
    stage = 'clock-receipts';
    const rows = await page.evaluate(() => window.capri.timeStatus());
    const timer = rows.find((row) => row.title === 'TG_CLOCK_TEST' && row.kind === 'timer');
    const reminder = rows.find(
      (row) => row.title === 'TG_REMINDER_TEST' && row.kind === 'reminder',
    );
    assert(
      timer && reminder,
      'Both Telegram-created objects must exist in the native clock snapshot.',
    );
    console.log('Telegram -> native TimeService creation PASS.');
    const desktop = await page.evaluate(() =>
      window.capri.timeAction({ action: 'timer', seconds: 5, title: 'DESKTOP_CLOCK_TEST' }),
    );
    assert.equal(desktop.ok, true);
    assert.equal(desktop.object?.kind, 'timer');
    console.log('Created independent Desktop timer through actual Settings IPC.');
    stage = 'clock-delivery';
    const ids = [timer, reminder, desktop.object].map((row) =>
      createHash('sha256')
        .update(row.id + ':' + row.dueAt)
        .digest('hex'),
    );
    const journal = path.join(folder, 'data', 'desktop', 'telegram', 'notifications.json');
    let states = [];
    for (let i = 0; i < 180; i++) {
      try {
        const record = JSON.parse(readFileSync(journal, 'utf8'));
        states = ids.map((id) => record.items.find((item) => item.id === id)?.state ?? 'missing');
      } catch {
        states = [];
      }
      if (states.length === 3 && states.every((state) => state === 'sent')) break;
      if (states.some((state) => ['uncertain', 'failed', 'expired', 'cancelled'].includes(state)))
        break;
      await sleep(500);
    }
    console.log(
      'Native delivery receipts (Telegram timer, Telegram reminder, Desktop timer):',
      JSON.stringify(states),
    );
    assert.deepEqual(states, ['sent', 'sent', 'sent']);
    stage = 'clock-manual-receipts';
    const answer = await question(
      'Confirm all three named notifications arrived exactly once in the dedicated bot chat. Type PASS, or anything else to fail: ',
    );
    if (answer.trim() !== 'PASS') throw new Error('Manual delivery confirmation missing.');
    console.log(
      'Send /notifications to inspect the journal counts, then /notify_off to revoke delivery.',
    );
    await question(
      'Press Enter after opt-out confirmation. The isolated test profile will be removed.\n',
    );
    const record = JSON.parse(readFileSync(journal, 'utf8'));
    assert.equal(record.enabled, false);
    console.log(
      'Native clock and proactive Telegram notification acceptance PASS. No language model was started.',
    );
  } else {
    stage = 'custom-command';
    let commands = await page.evaluate(() => window.capri.telegramCommands());
    while (!commands.length) {
      console.log('No saved custom command. Add one in Settings, then click Save commands.');
      const answer = await question('Press Enter after saving, or type CANCEL to stop: ');
      if (answer.trim() === 'CANCEL') throw new Error('Custom command acceptance cancelled.');
      commands = await page.evaluate(() => window.capri.telegramCommands());
    }
    stage = 'menu-sync';
    const synced = await waitForMenu(page);
    console.log('Menu synchronization:', JSON.stringify(synced));
    stage = 'automatic-status';
    await page.waitForFunction(
      () =>
        document.getElementById('telegram-status')?.dataset.phase === 'connected' &&
        ['synced', 'partial'].includes(
          document.getElementById('telegram-menu-status')?.dataset.phase,
        ),
      undefined,
      { timeout: 10000 },
    );
    console.log('Automatic Settings status and menu updates PASS.');
    await question(
      'Send /menu, open Custom commands, and check your saved command is listed. Press Enter after checking.\n',
    );
    stage = 'disable';
    await question('Disable Telegram using its Skills toggle, then press Enter.\n');
    const disabled = await page.evaluate(() => window.capri.telegramStatus());
    console.log('Disabled status:', JSON.stringify(disabled));
    if (disabled.enabled || disabled.phase !== 'off') throw new Error('Skill did not stop.');
    stage = 'reenable';
    await question(
      'Enable Telegram again, return to Telegram Settings, wait for automatic connected status, verify /ping, then press Enter.\n',
    );
    const resumed = await page.evaluate(() => window.capri.telegramStatus());
    console.log('Re-enabled status:', JSON.stringify(resumed));
    if (!resumed.enabled || resumed.phase !== 'connected' || resumed.sendFailures !== 0)
      throw new Error('Skill did not reconnect.');
    console.log('Desktop lifecycle status checks PASS.');
    stage = 'restart';
    await application.close();
    application = null;
    page = await launchDesktop();
    const restored = await waitForMenu(page);
    assert.equal(restored.configured, true);
    assert.equal(restored.enabled, true);
    assert.equal(restored.sendFailures, 0);
    assert.deepEqual(await page.evaluate(() => window.capri.telegramCommands()), commands);
    await page.waitForFunction(
      () =>
        document.getElementById('telegram-token').placeholder.includes('•') &&
        document.getElementById('telegram-status')?.dataset.phase === 'connected' &&
        ['synced', 'partial'].includes(
          document.getElementById('telegram-menu-status')?.dataset.phase,
        ),
      undefined,
      { timeout: 10000 },
    );
    assert.equal(await page.locator('#telegram-token').inputValue(), '');
    assert.equal(await page.locator('#telegram-test-result').textContent(), '');
    assert.equal(await page.locator('#telegram-commands-result').textContent(), '');
    console.log(
      'Restart persistence PASS: encrypted configuration, enabled skill, custom commands, mask and menu restored.',
    );
    stage = 'restart-message';
    const answer = await question(
      'After restart, verify /ping and the custom command in Telegram. Type PASS if both reply: ',
    );
    if (answer.trim() !== 'PASS') throw new Error('Manual restart message check not confirmed.');
    console.log(
      'Desktop live acceptance PASS. Telegram message receipts and menu display manually confirmed.',
    );
  }
} catch (error) {
  console.error('Desktop live acceptance did not complete. Stage:', stage);
  if (stage === 'launch') console.error(error?.stack ?? String(error));
  else if (stage === 'pairing-cache' || stage === 'pairing-save')
    console.error(
      'Encrypted test pairing cache unavailable. No plaintext fallback. Use --forget-test-bot to pair again after confirming the prior run is closed.',
    );
  else if (stage === 'selected-api-preflight')
    console.error(
      'Selected loopback API/profile unavailable. Check the URL and advertised model ID. No model was started or stopped.',
    );
  else if (stage === 'qwen4-preflight')
    console.error(
      'Existing Qwen4 server not ready at 127.0.0.1:8081. No model was started or stopped.',
    );
  else if (stage === 'connection-details-ipc' || stage === 'connection-details-render')
    console.error(
      'Bot connected, but redacted Settings connection details failed verification. Do not reset the bot cache.',
    );
  else if (stage === 'manual-pairing')
    console.error(
      'Pairing not confirmed. See fixed diagnostic stage above; reset only if cache is invalid or credentials changed.',
    );
  else if (stage === 'automatic-status')
    console.error(
      'Settings did not reflect connected and synchronized service state automatically.',
    );
  else console.error('See the stage and sanitized status above; no credentials printed.');
  if (!stopping) process.exitCode = 1;
} finally {
  terminal.close();
  process.removeListener('SIGINT', requestStop);
  process.removeListener('SIGTERM', requestStop);
  if (application) {
    try {
      await application.close();
    } catch {
      closeFailed = true;
      process.exitCode = 1;
    }
  }
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  if (folder && !closeFailed && existsSync(path.join(folder, 'data', 'secrets', 'telegram.json'))) {
    try {
      const sessionPairing = path.join(folder, 'data', 'secrets', 'telegram.json');
      const localState = path.join(folder, 'desktop', 'profile', 'Local State');
      const pairing = validatePairing(readBoundedRecord(sessionPairing, 8192));
      const osCrypt = validateCrypt(readBoundedRecord(localState, 1024 * 1024).os_crypt);
      noLinks(cache);
      const accountPreferences = readAccountPreferences(folder);
      writeJsonAtomic(cache, {
        schemaVersion: 2,
        pairing,
        osCrypt,
        ...(accountPreferences ? { accountPreferences } : {}),
      });
      console.log('Encrypted dedicated-test-bot pairing and protected profile key saved locally.');
    } catch {
      console.error(
        'Encrypted pairing cache could not be saved with its profile key. Temporary isolated profile retained:',
        folder,
      );
      process.exitCode = 1;
      folder = undefined;
    }
  }
  if (folder && !closeFailed) {
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch {
      console.warn('Temporary encrypted test state remains at:', folder);
    }
  }
  if (lockOwned && !closeFailed) {
    try {
      rmdirSync(lock);
    } catch {
      console.warn('Live test lock remains. Check that the prior run has exited.');
    }
  } else if (lockOwned) {
    console.warn('Live test lock retained because Electron shutdown was not confirmed.');
  }
}
