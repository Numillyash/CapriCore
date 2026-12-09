// SPDX-License-Identifier: GPL-3.0-only
// Manual acceptance of the actual desktop Settings path with a dedicated test bot.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import { _electron } from './sandboxed-electron.mjs';
import { settingsView } from './settings-view.mjs';
import { root } from '../../packages/runtime/src/host/paths.mjs';

if (process.platform !== 'win32' || !process.stdin.isTTY || !process.stdout.isTTY ||
    !process.argv.includes('--dedicated-test-bot'))
  throw new Error('Run interactively on Windows with --dedicated-test-bot.');
if (process.env.DEBUG || process.env.PWDEBUG || process.env.NODE_DEBUG)
  throw new Error('Disable debug tracing before entering credentials.');

const terminal = createInterface({ input: process.stdin, output: process.stdout });
let folder, server, application;
let stage = 'confirmation';
try {
  const confirm = await terminal.question('Use only the dedicated test bot. Type TEST: ');
  if (confirm !== 'TEST') throw new Error('Cancelled.');
  stage = 'launch';
  const parent = path.join(root, '.runtime', 'telegram-desktop-live');
  mkdirSync(parent, { recursive: true });
  folder = mkdtempSync(path.join(parent, 'run-'));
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
  async function launchDesktop() {
    application = await _electron.launch({
      executablePath: createRequire(import.meta.url)('electron'),
      args: [path.join(root, 'apps/desktop/main.mjs'), '--verification', '--telegram-live-verification'],
      env,
      timeout: 60000,
    });
    const primary = await application.firstWindow();
    await primary.waitForFunction(() => document.body.dataset.phase === 'ready');
    return settingsView(application, 'telegram');
  }
  async function waitForMenu(page) {
    for (let i = 0; i < 80; i++) {
      const current = await page.evaluate(() => window.capri.telegramStatus());
      if (current.phase === 'connected' && current.menuPhase === 'synced') return current;
      if (['failed', 'conflict'].includes(current.phase)) break;
      await sleep(500);
    }
    const current = await page.evaluate(() => window.capri.telegramStatus());
    console.log('Menu/connection status:', JSON.stringify(current));
    throw new Error('Connection and command-menu synchronization not confirmed.');
  }
  let page = await launchDesktop();
  console.log('Isolated Desktop ready. Configure the dedicated bot manually in Settings.');
  console.log('Save connection, enable Telegram in Skills, then return to Telegram Settings.');
  console.log('Wait for automatic connected status; do not press Refresh status.');
  console.log('Create and SAVE a custom command (example: acceptance, Text reply, ACCEPTANCE).');
  stage = 'manual-pairing';
  await terminal.question('Press Enter after connected status and /ping, custom command, test notification checks.\n');
  const status = await page.evaluate(() => window.capri.telegramStatus());
  console.log('Service status:', JSON.stringify(status));
  if (status.networkDisabled !== false) throw new Error('Live network flag is incorrect.');
  if (await page.locator('#telegram-token').inputValue() !== '' || !(await page.locator('#telegram-token').getAttribute('placeholder'))?.includes('•'))
    throw new Error('Saved token should be represented by a mask, not a value.');
  if (!status.configured || !status.enabled || status.phase !== 'connected' || status.sendFailures !== 0)
    throw new Error('Connected state with zero send failures required.');
  stage = 'custom-command';
  let commands = await page.evaluate(() => window.capri.telegramCommands());
  while (!commands.length) {
    console.log('No saved custom command. Add one in Settings, then click Save commands.');
    const answer = await terminal.question('Press Enter after saving, or type CANCEL to stop: ');
    if (answer.trim() === 'CANCEL') throw new Error('Custom command acceptance cancelled.');
    commands = await page.evaluate(() => window.capri.telegramCommands());
  }
  stage = 'menu-sync';
  const synced = await waitForMenu(page);
  console.log('Menu synchronization:', JSON.stringify(synced));
  stage = 'automatic-status';
  await page.waitForFunction(() =>
    document.getElementById('telegram-status')?.dataset.phase === 'connected' &&
    document.getElementById('telegram-menu-status')?.dataset.phase === 'synced',
    undefined, { timeout: 10000 });
  console.log('Automatic Settings status and menu updates PASS.');
  await terminal.question('Open the command menu in Telegram and check your saved command is listed. Press Enter after checking.\n');
  stage = 'disable';
  await terminal.question('Disable Telegram using its Skills toggle, then press Enter.\n');
  const disabled = await page.evaluate(() => window.capri.telegramStatus());
  console.log('Disabled status:', JSON.stringify(disabled));
  if (disabled.enabled || disabled.phase !== 'off') throw new Error('Skill did not stop.');
  stage = 'reenable';
  await terminal.question('Enable Telegram again, return to Telegram Settings, wait for automatic connected status, verify /ping, then press Enter.\n');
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
  await page.waitForFunction(() =>
    document.getElementById('telegram-token').placeholder.includes('•') &&
    document.getElementById('telegram-status')?.dataset.phase === 'connected' &&
    document.getElementById('telegram-menu-status')?.dataset.phase === 'synced',
    undefined, { timeout: 10000 });
  assert.equal(await page.locator('#telegram-token').inputValue(), '');
  assert.equal(await page.locator('#telegram-test-result').textContent(), '');
  assert.equal(await page.locator('#telegram-commands-result').textContent(), '');
  console.log('Restart persistence PASS: encrypted configuration, enabled skill, custom commands, mask and menu restored.');
  stage = 'restart-message';
  const answer = await terminal.question('After restart, verify /ping and the custom command in Telegram. Type PASS if both reply: ');
  if (answer.trim() !== 'PASS') throw new Error('Manual restart message check not confirmed.');
  console.log('Desktop live acceptance PASS. Telegram message receipts and menu display manually confirmed.');
} catch (error) {
  console.error('Desktop live acceptance did not complete. Stage:', stage);
  if (stage === 'launch') console.error(error?.stack ?? String(error));
  else if (stage === 'automatic-status') console.error('Settings did not reflect connected and synchronized service state automatically.');
  else console.error('See the stage and sanitized status above; no credentials printed.');
  process.exitCode = 1;
} finally {
  terminal.close();
  if (application) {
    try { await application.close(); } catch { process.exitCode = 1; }
  }
  if (server) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  if (folder) {
    try { rmSync(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); }
    catch { console.warn('Temporary encrypted test state remains at:', folder); }
  }
}
