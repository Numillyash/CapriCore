// SPDX-License-Identifier: GPL-3.0-only
// Explicit, interactive live transport acceptance; never run automatically in CI.
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { root } from '../../packages/runtime/src/host/paths.mjs';
import { _electron } from './sandboxed-electron.mjs';

const launchOnly = process.argv.includes('--launch-only');
if (
  process.platform !== 'win32' ||
  (!launchOnly &&
    (!process.stdin.isTTY ||
      !process.stdout.isTTY ||
      !process.argv.includes('--dedicated-test-bot')))
)
  throw new Error('Run on Windows with --launch-only, or interactively with --dedicated-test-bot.');
if (process.env.DEBUG || process.env.PWDEBUG || process.env.NODE_DEBUG)
  throw new Error('Disable debug tracing before entering credentials.');

const parent = path.join(root, '.runtime', 'telegram-live');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'run-'));
const entry = path.join(folder, 'entry.mjs');
const url = (file) => JSON.stringify(pathToFileURL(path.join(root, file)).href);
writeFileSync(
  entry,
  [
    "import { app, BrowserWindow, safeStorage, session } from 'electron';",
    "import path from 'node:path';",
    "import { mkdirSync } from 'node:fs';",
    'import { TelegramService } from ' + url('apps/desktop/telegram-service.mjs') + ';',
    'import { credentialStorage } from ' + url('apps/desktop/github-access.mjs') + ';',
    'import { CapriCore } from ' + url('packages/core/src/index.mjs') + ';',
    'import { telegramSkill } from ' + url('packages/skills/src/telegram.mjs') + ';',
    'const root = ' + JSON.stringify(folder) + ';',
    "const profile = path.join(root, 'profile');",
    'mkdirSync(profile, { recursive: true });',
    "app.setPath('userData', profile);",
    "app.setPath('sessionData', profile);",
    "console.log('Telegram host: entry loaded');",
    'void app.whenReady().then(async () => {',
    "console.log('Telegram host: Electron ready');",
    'const preview = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });',
    "await preview.loadURL('about:blank');",
    "console.log('Telegram host: renderer ready');",
    'let enabled = false;',
    "const service = new TelegramService({ root, storage: credentialStorage(safeStorage), enabled: () => enabled, fetchImpl: (url, options) => session.fromPartition('capri-telegram', { cache: false }).fetch(url, options), applyProxy: async options => { const transport = session.fromPartition('capri-telegram', { cache: false }); await transport.setProxy(options); await transport.closeAllConnections(); } });",
    'const core = new CapriCore();',
    'core.register(telegramSkill, { start:()=>service.start(), stop:()=>service.stop(), snapshot:()=>service.snapshot(), configure:(input,operation)=>service.configure(input,operation), disconnect:()=>service.disconnect(), test:(input,operation)=>service.test(input,operation), close:()=>service.close(), listCommands:()=>service.listCommands(), saveCommands:input=>service.saveCommands(input) });',
    "const call = (command,input,source='settings') => core.call({skillId:'capri.telegram',command,input},{source});",
    "globalThis.telegramLive = { configure:input=>call('configure',input), start:()=>{enabled=true;return call('start',undefined,'host');}, status:()=>call('snapshot'), test:()=>call('test'), save:input=>call('saveCommands',input), stop:async()=>{enabled=false;await call('stop',undefined,'host');await call('disconnect');await core.close();} };",
    "console.log('Telegram host: SDK registered');",
    "}).catch(error => { console.error('Telegram host initialization failed:', error?.message); app.exit(1); });",
  ].join('\n'),
);
let muted = false;
const output = new Writable({
  write(chunk, encoding, callback) {
    if (!muted) process.stdout.write(chunk, encoding);
    callback();
  },
});
const terminal = createInterface({ input: process.stdin, output, terminal: true });
let application;
let stage = 'confirmation';
try {
  if (!launchOnly) {
    const confirmation = await terminal.question(
      'Use a NEW dedicated test bot, not the existing bridge bot. Type TEST: ',
    );
    if (confirmation !== 'TEST') throw new Error('Cancelled.');
  }
  stage = 'launch';
  const env = { ...process.env, TEMP: folder, TMP: folder };
  delete env.ELECTRON_RUN_AS_NODE;
  console.log('Launching isolated Electron test host (non-blocking ESM startup)...');
  application = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: [entry],
    env,
    timeout: 60000,
  });
  stage = 'host-ready';
  // App readiness is distinct from the Playwright debugger connection.
  let ready = false;
  for (let i = 0; i < 80; i++) {
    ready = await application.evaluate(() => Boolean(globalThis.telegramLive));
    if (ready) break;
    await sleep(250);
  }
  if (!ready) throw new Error('Telegram test host did not register its SDK service.');
  console.log(
    'Electron host ready:',
    JSON.stringify(await application.evaluate(() => globalThis.telegramLive.status())),
  );
  if (launchOnly) {
    console.log('Launch-only PASS: no Telegram credentials, network or inference used.');
  } else {
    stage = 'credentials';
    const ownerId = (await terminal.question('Owner Telegram user ID: ')).trim();
    const guestId = (await terminal.question('Guest Telegram user ID (optional): ')).trim();
    const mode =
      (await terminal.question('Proxy mode [system/direct/explicit, default system]: ')).trim() ||
      'system';
    if (!['system', 'direct', 'explicit'].includes(mode)) throw new Error('Invalid proxy mode.');
    const uri =
      mode === 'explicit'
        ? (await terminal.question('Trusted proxy URL (no credentials): ')).trim()
        : '';
    process.stdout.write('Test bot token (hidden): ');
    muted = true;
    let token;
    try {
      token = (await terminal.question('')).trim();
    } finally {
      muted = false;
      process.stdout.write('\n');
    }
    stage = 'configure';
    try {
      await application.evaluate(
        async (_electron, config) => {
          await globalThis.telegramLive.configure(config);
          await globalThis.telegramLive.save([
            { name: 'hello', action: 'reply', access: 'owner', text: 'Owner test command.' },
            { name: 'check', action: 'ping', access: 'all', text: '' },
          ]);
        },
        { token, ownerId, guestId, proxy: { mode, uri } },
      );
    } finally {
      token = '';
    }
    stage = 'start';
    await application.evaluate(() => globalThis.telegramLive.start());
    let status;
    for (let i = 0; i < 80; i++) {
      status = await application.evaluate(() => globalThis.telegramLive.status());
      if (['connected', 'failed', 'conflict'].includes(status.phase)) break;
      await sleep(250);
    }
    console.log('Connection status:', JSON.stringify(status));
    if (status?.phase !== 'connected') throw new Error('Connection not established.');
    stage = 'commands';
    console.log('Send /start, /ping, /status, /hello and /check to the dedicated test bot.');
    console.log('Optional guest: /hello must not return owner text; /help must not list it.');
    await terminal.question(
      'Press Enter after checking commands and after owner has started the bot.',
    );
    stage = 'owner-notification';
    await application.evaluate(() => globalThis.telegramLive.test());
    console.log('Telegram API accepted owner-only test notification. Check actual device receipt.');
    await terminal.question('Press Enter after checking owner receipt and absence at guest.');
    console.log(
      'Final service status:',
      JSON.stringify(await application.evaluate(() => globalThis.telegramLive.status())),
    );
  }
} catch (error) {
  // Before credential input, launch diagnostics cannot contain the test token.
  console.error('Live acceptance did not complete. Stage:', stage);
  if (['launch', 'host-ready'].includes(stage)) console.error(error?.stack ?? String(error));
  process.exitCode = 1;
} finally {
  terminal.close();
  if (application) {
    try {
      await application.evaluate(() => globalThis.telegramLive?.stop());
    } catch {}
    try {
      await application.close();
    } catch {
      process.exitCode = 1;
    }
  }
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  } catch {
    console.warn('Temporary encrypted test state remains at:', folder);
  }
}
