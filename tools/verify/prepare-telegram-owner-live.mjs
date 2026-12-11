// SPDX-License-Identifier: GPL-3.0-only
// P2d: ordinary startup in a separate worktree, never a production profile.
// This helper seeds a keyless loopback API and synthetic test markers. It
// does not start/stop Electron, OpenClaw, Telegram, or any language model.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { root } from '../../packages/runtime/src/host/paths.mjs';
import { noLinks } from '../../packages/installer/src/policy.mjs';
import { writeJsonAtomic } from '../../packages/runtime/src/atomic-json.mjs';

const args = process.argv.slice(2);
const inspect = args.includes('--inspect');
const prepare = args.includes('--prepare');
const reuse = args.includes('--reuse-test-pairing');
const modelArgs = args.filter((arg) => arg.startsWith('--model='));
const known = new Set(['--prepare', '--inspect', '--dedicated-test-bot', '--reuse-test-pairing']);
if (
  process.platform !== 'win32' ||
  prepare === inspect ||
  !args.includes('--dedicated-test-bot') ||
  args.some((arg) => !known.has(arg) && !arg.startsWith('--model=')) ||
  modelArgs.length > 1 ||
  (inspect && (reuse || modelArgs.length))
)
  throw Error(
    'Run on Windows in CapriCore-P2d: --prepare or --inspect, with --dedicated-test-bot.',
  );
if (
  path.basename(root).toLowerCase() !== 'capricore-p2d' ||
  realpathSync(process.cwd()).toLowerCase() !== realpathSync(root).toLowerCase() ||
  !lstatSync(path.join(root, '.git'), { throwIfNoEntry: false })?.isFile()
)
  throw Error(
    'A separate linked Git worktree named CapriCore-P2d is required. Never run this in the main installation.',
  );
noLinks(root);
const commonGit = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
  cwd: root,
  encoding: 'utf8',
}).trim();
const originalRoot = path.dirname(commonGit);
if (
  path.basename(commonGit).toLowerCase() !== '.git' ||
  realpathSync(originalRoot).toLowerCase() === realpathSync(root).toLowerCase()
)
  throw Error('The main Git checkout must be distinct from the test worktree.');
const data = path.join(root, 'data');
const configFile = path.join(root, 'config', 'core.local.json');
const planFile = path.join(root, '.runtime', 'p2d-acceptance.json');
const transcriptFile = path.join(data, 'desktop', 'transcript.json');
const gatewayPort = 19789,
  ollamaPort = 12435;
const baseUrl = 'http://127.0.0.1:8081/v1';
function readRecord(file, limit) {
  noLinks(file);
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > limit) throw Error('Invalid bounded test record.');
  return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}
function marker(prefix) {
  return prefix + '_' + randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
}
function loadPlan() {
  const plan = readRecord(planFile, 4096);
  assert.equal(plan.schemaVersion, 1);
  for (const [key, prefix] of [
    ['desktop', 'DESKTOP'],
    ['telegram', 'TELEGRAM'],
    ['guest', 'GUEST'],
    ['post', 'POST'],
  ])
    assert.match(plan[key], new RegExp('^' + prefix + '_[A-F0-9]{12}$'));
  return plan;
}
function showPlan(plan) {
  console.log('Use synthetic messages only. The four markers are:');
  for (const key of ['desktop', 'telegram', 'guest', 'post']) console.log(key + ': ' + plan[key]);
  console.log('See docs/telegram-development.md, P2d ordinary startup acceptance.');
}
async function checkPorts() {
  const listeners = [];
  try {
    for (const port of [gatewayPort, gatewayPort + 1, gatewayPort + 2, ollamaPort]) {
      const server = createServer();
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', resolve);
      });
      listeners.push(server);
    }
  } finally {
    await Promise.all(listeners.map((server) => new Promise((resolve) => server.close(resolve))));
  }
}
function pairingCache() {
  const file = path.join(
    originalRoot,
    '.runtime',
    'telegram-desktop-live',
    'test-bot.encrypted.json',
  );
  const saved = readRecord(file, 32768);
  assert.equal(saved.schemaVersion, 2);
  assert(
    ['osCrypt,pairing,schemaVersion', 'accountPreferences,osCrypt,pairing,schemaVersion'].includes(
      Object.keys(saved).sort().join(','),
    ),
  );
  const pairing = saved.pairing,
    crypt = saved.osCrypt;
  assert.equal(pairing?.schemaVersion, 1);
  assert.equal(Object.keys(pairing).sort().join(','), 'ciphertext,schemaVersion');
  assert(
    typeof pairing.ciphertext === 'string' &&
      pairing.ciphertext.length > 0 &&
      Buffer.from(pairing.ciphertext, 'base64').toString('base64') === pairing.ciphertext,
  );
  assert(crypt && typeof crypt === 'object' && !Array.isArray(crypt));
  assert(
    Object.keys(crypt).every((key) =>
      ['encrypted_key', 'app_bound_encrypted_key', 'audit_enabled'].includes(key),
    ),
  );
  assert(
    typeof crypt.encrypted_key === 'string' &&
      crypt.encrypted_key.length <= 8192 &&
      Buffer.from(crypt.encrypted_key, 'base64').toString('ascii', 0, 5) === 'DPAPI' &&
      Buffer.from(crypt.encrypted_key, 'base64').toString('base64') === crypt.encrypted_key,
  );
  if (crypt.app_bound_encrypted_key !== undefined)
    assert(
      typeof crypt.app_bound_encrypted_key === 'string' &&
        crypt.app_bound_encrypted_key.length <= 8192 &&
        Buffer.from(crypt.app_bound_encrypted_key, 'base64').toString('base64') ===
          crypt.app_bound_encrypted_key,
    );
  if (crypt.audit_enabled !== undefined) assert(typeof crypt.audit_enabled === 'boolean');
  return { pairing, crypt };
}
if (prepare) {
  for (const target of [data, configFile, planFile])
    if (existsSync(target)) throw Error('Test state already exists. Refusing to overwrite it.');
  for (const variable of [
    'OPENCLAW_STATE_DIR',
    'OPENCLAW_CONFIG_PATH',
    'OPENCLAW_WORKSPACE_DIR',
    'OPENCLAW_HOME',
    'OPENCLAW_GATEWAY_TOKEN',
    'CAPRI_PROJECT_ROOT',
    'ELECTRON_RUN_AS_NODE',
    'CAPRI_DESKTOP_VERIFICATION_DIR',
    'CAPRI_DESKTOP_VERIFICATION_PORT',
  ])
    if (Object.hasOwn(process.env, variable))
      throw Error('Use a clean PowerShell without inherited ' + variable + '.');
  const savedPairing = reuse ? pairingCache() : null;
  await checkPorts();
  const response = await fetch(baseUrl + '/models', {
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error('Existing loopback API is not ready.');
  const result = await response.json();
  const models = Array.isArray(result?.data)
    ? result.data
        .map((row) => row?.id)
        .filter(
          (id) =>
            typeof id === 'string' &&
            id.length > 0 &&
            id.length <= 128 &&
            !/[\s\x00-\x1f]/u.test(id),
        )
    : [];
  const model = modelArgs.length
    ? modelArgs[0].slice('--model='.length)
    : models.length === 1
      ? models[0]
      : null;
  if (!models.includes(model)) throw Error('Specify an advertised model with --model=ID.');
  const { InferenceApi, apiSettings } = await import('../../apps/desktop/inference-api.mjs');
  const { skillPreferences } = await import('../../packages/skills/src/settings-catalog.mjs');
  const api = new InferenceApi({
    root,
    storage: {
      available: async () => false,
      encrypt: async () => assert.fail('This acceptance uses a keyless loopback API only.'),
      decrypt: async () => assert.fail('No existing API credentials may be read.'),
    },
  });
  const profile = await api.saveProfile({
    name: 'P2d loopback API',
    settings: apiSettings({
      enabled: true,
      baseUrl,
      model,
      tools: false,
      vision: false,
      contextTokens: 131072,
      outputTokenLimit: 4096,
    }),
  });
  await api.selectProfile(profile);
  writeJsonAtomic(configFile, {
    gatewayPort,
    ollamaPort,
    modelSetupRequired: true,
    preloadModels: false,
  });
  const skills = skillPreferences();
  for (const id of Object.keys(skills)) skills[id].enabled = id === 'capri.telegram';
  writeJsonAtomic(path.join(data, 'desktop', 'skills.json'), skillPreferences(skills));
  writeJsonAtomic(path.join(data, 'desktop', 'inference-startup.json'), {
    skipLocalModelOnApi: true,
  });
  if (savedPairing) {
    writeJsonAtomic(path.join(data, 'secrets', 'telegram.json'), savedPairing.pairing);
    writeJsonAtomic(path.join(data, 'desktop', 'profile', 'Local State'), {
      os_crypt: savedPairing.crypt,
    });
    console.log('Copied only the dedicated test-bot encrypted pairing and protected profile key.');
    console.log(
      'If decryption fails in ordinary mode, re-pair the dedicated test bot through Settings.',
    );
  }
  const plan = {
    schemaVersion: 1,
    desktop: marker('DESKTOP'),
    telegram: marker('TELEGRAM'),
    guest: marker('GUEST'),
    post: marker('POST'),
  };
  writeJsonAtomic(planFile, plan);
  console.log(
    'Isolated P2d preparation complete. Gateway 19789, API proxy 19791, local inference 12435.',
  );
  console.log(
    'All skills except Telegram disabled for this acceptance. Existing Qwen process untouched.',
  );
  showPlan(plan);
} else {
  const plan = loadPlan();
  // Capri (not another character) is required for the fixed acceptance path.
  const transcript = readRecord(transcriptFile, 2 * 1024 * 1024);
  assert.equal(transcript.schemaVersion, 1);
  assert.equal(transcript.gatewayResetPending, undefined, 'Unfinished shared reset.');
  const rows = transcript.messages;
  assert(Array.isArray(rows) && rows.length > 0);
  const contains = (row, code) => typeof row.text === 'string' && row.text.includes(code);
  const archived = rows.filter((row) => row.contextExcluded === true);
  const active = rows.filter((row) => row.contextExcluded !== true);
  const has = (entries, role, source, code) =>
    entries.some(
      (row) =>
        row.role === role &&
        row.source === source &&
        row.status === 'complete' &&
        contains(row, code),
    );
  assert(
    has(archived, 'user', 'desktop', plan.desktop),
    'Desktop seed missing from archived journal.',
  );
  assert(
    has(archived, 'assistant', 'telegram', plan.desktop),
    'Desktop-to-Telegram recall missing from archive.',
  );
  assert(
    has(archived, 'user', 'telegram', plan.telegram),
    'Telegram seed missing from archived journal.',
  );
  assert(
    has(archived, 'assistant', 'desktop', plan.telegram),
    'Telegram-to-Desktop recall missing from archive.',
  );
  assert(!rows.some((row) => contains(row, plan.guest)), 'Guest marker leaked into owner journal.');
  assert(
    !active.some((row) => contains(row, plan.desktop) || contains(row, plan.telegram)),
    'Old marker in active context after reset.',
  );
  assert(
    has(active, 'user', 'telegram', plan.post),
    'Post-reset marker missing from active journal.',
  );
  assert(
    has(active, 'assistant', 'desktop', plan.post),
    'Post-restart Desktop recall missing from active journal.',
  );
  console.log(
    'P2d journal evidence PASS: both directions, archived old rows, active new marker, no guest marker, no pending reset.',
  );
  console.log(
    'Manual Telegram replies, permissions, actual restart, and provider/gateway lifecycle must also pass; this is not full P2d acceptance by itself.',
  );
}
