// SPDX-License-Identifier: GPL-3.0-only
// Real Settings renderer with an isolated verification profile and no live bot or model.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import path from 'node:path';
import { _electron } from './sandboxed-electron.mjs';
import { settingsView } from './settings-view.mjs';
import { root } from '../../packages/runtime/src/host/paths.mjs';

const parent = path.join(root, '.runtime', 'desktop-verification');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'telegram-'));
const server = createServer((_request, response) => {
  response.setHeader('content-type', 'application/json');
  response.end('{"data":[]}');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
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
const report = { passed: false, folder, checks: [] };
let application;
try {
  application = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: [path.join(root, 'apps/desktop/main.mjs'), '--verification'],
    env,
    timeout: 60000,
  });
  const primary = await application.firstWindow();
  await primary.waitForFunction(() => document.body.dataset.phase === 'ready');
  const page = await settingsView(application, 'telegram');
  await page.waitForFunction(() => {
    const status = document.getElementById('telegram-status');
    return status?.textContent.trim().length > 0;
  });
  const status = await page.evaluate(() => window.capri.telegramStatus());
  assert.equal(status.enabled, false);
  assert.equal(status.configured, false);
  assert.equal(status.phase, 'off');
  assert.equal(status.networkDisabled, true);
  assert.equal(await page.locator('#telegram-offline-notice').isVisible(), true);
  assert.match(await page.locator('#telegram-save').textContent(), /offline/i);
  assert.equal(await page.locator('#telegram-panel').isVisible(), true);
  assert.equal(await page.locator('#telegram-token').getAttribute('type'), 'password');
  assert.equal(await page.locator('#telegram-token').inputValue(), '');
  assert.equal(await page.locator('#telegram-owner-dialogue').isChecked(), false);
  assert.equal(await page.locator('#telegram-guest-dialogue').isChecked(), false);
  assert.equal(await page.locator('#telegram-test').isDisabled(), true);
  assert.equal(await page.locator('#telegram-remove').isDisabled(), true);
  report.checks.push(
    'Actual Settings panel, default-off status, masked empty token, disabled test/remove',
  );
  await page.screenshot({ path: path.join(folder, 'telegram-settings.png') });
  await page.locator('#telegram-save').click();
  assert.match(
    await page.locator('#telegram-connection-error').textContent(),
    /bot token from BotFather/,
  );
  assert.equal(await page.locator('#telegram-token').getAttribute('aria-invalid'), 'true');
  assert.equal(await page.locator('#telegram-owner').getAttribute('aria-invalid'), null);
  assert.match(await page.locator('#telegram-owner-hint').textContent(), /@userinfobot/);
  await page.locator('#telegram-token').fill('123:' + 'a'.repeat(30));
  await page.locator('#telegram-save').click();
  assert.match(
    await page.locator('#telegram-connection-error').textContent(),
    /owner Telegram user ID/,
  );
  assert.equal(await page.locator('#telegram-token').inputValue(), '123:' + 'a'.repeat(30));
  await page.locator('#telegram-owner').fill('111');
  await page.locator('#telegram-guest').fill('222, 222');
  await page.locator('#telegram-save').click();
  assert.match(await page.locator('#telegram-connection-error').textContent(), /unique guest IDs/);
  await page.locator('#telegram-guest').fill('222, 333\n444');
  await page.locator('#telegram-save').click();
  assert.match(
    await page.locator('#telegram-connection-error').textContent(),
    /no connection was saved/,
  );
  assert.equal(await page.locator('#telegram-token').inputValue(), '123:' + 'a'.repeat(30));
  assert.equal((await page.evaluate(() => window.capri.telegramStatus())).configured, false);
  await page.locator('#telegram-token').fill('');
  await page.locator('#telegram-owner').fill('');
  report.checks.push('Offline mode is explicit; valid synthetic input never saves credentials');
  report.checks.push(
    'Token-first validation, owner ID instructions and missing owner without dropping typed token',
  );
  await page.locator('#telegram-add-command').click();
  await page.locator('#telegram-edit-command-name').fill('hello');
  await page.locator('#telegram-edit-reply-text').fill('Synthetic fixture');
  await page.locator('#telegram-add-command').click();
  await page.locator('#telegram-edit-command-name').fill('check');
  await page.locator('#telegram-edit-command-action').selectOption('ping');
  await page.locator('#telegram-edit-command-access').selectOption('all');
  await page.locator('#telegram-save-commands').click();
  await page.waitForFunction(async () => (await window.capri.telegramCommands()).length === 2);
  assert.deepEqual(await page.evaluate(() => window.capri.telegramCommands()), [
    { name: 'hello', action: 'reply', access: 'owner', text: 'Synthetic fixture' },
    { name: 'check', action: 'ping', access: 'all', text: '' },
  ]);
  await page.locator('#telegram-command-select').selectOption('0');
  assert.equal(await page.locator('#telegram-edit-command-name').inputValue(), 'hello');
  await page.screenshot({ path: path.join(folder, 'telegram-commands.png') });
  await page.locator('#telegram-command-list button').click();
  await page.locator('#telegram-save-commands').click();
  await page.waitForFunction(async () => (await window.capri.telegramCommands()).length === 1);
  assert.equal((await page.evaluate(() => window.capri.telegramCommands()))[0].name, 'check');
  report.checks.push(
    'Create, edit, select, save and remove custom commands through actual Settings IPC',
  );
  await page.locator('#telegram-add-command').click();
  await page.locator('#telegram-edit-command-name').fill('unfinished');
  await page.locator('#telegram-add-command').click();
  assert.equal(
    await page.locator('#telegram-edit-command-name').getAttribute('placeholder'),
    'hello',
  );
  await page.locator('#telegram-edit-command-name').fill('/test2');
  assert.equal(await page.locator('#telegram-edit-command-name').inputValue(), 'test2');
  await page.locator('#telegram-edit-reply-text').fill('TEST2');
  await page.locator('#telegram-save-commands').click();
  await page.waitForFunction(() =>
    document.getElementById('telegram-commands-result').textContent.includes('Invalid drafts'),
  );
  assert.deepEqual(
    (await page.evaluate(() => window.capri.telegramCommands())).map((row) => row.name),
    ['check', 'test2'],
  );
  assert.equal(await page.locator('#telegram-edit-command-name').inputValue(), 'unfinished');
  await page.locator('#telegram-edit-reply-text').fill('fixed');
  await page.locator('#telegram-save-commands').click();
  await page.waitForFunction(
    () => document.getElementById('telegram-commands-result').textContent === 'Commands saved.',
  );
  assert.deepEqual(
    (await page.evaluate(() => window.capri.telegramCommands())).map((row) => row.name),
    ['check', 'unfinished', 'test2'],
  );
  report.checks.push(
    'Partial command save preserves invalid draft and applies independent valid commands',
  );
  await page.waitForFunction(
    () => document.getElementById('telegram-commands-result').textContent === '',
    undefined,
    { timeout: 8000 },
  );
  assert.equal(await page.locator('#telegram-commands-result').isVisible(), false);
  report.checks.push('Successful command save feedback expires automatically without Refresh');
  report.passed = true;
  if (process.argv.includes('--inspect')) {
    console.log('Isolated verification window. Do not enter real credentials.');
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    try {
      await terminal.question('Press Enter to close the test window.\n');
    } finally {
      terminal.close();
    }
  }
} finally {
  writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await application?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  console.log(JSON.stringify(report));
}
