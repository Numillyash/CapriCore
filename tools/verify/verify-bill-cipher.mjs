// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { _electron as electron } from './sandboxed-electron.mjs';
import { root } from '../../packages/runtime/src/host/paths.mjs';
import { settingsView } from './settings-view.mjs';

const output = path.join(root, '.runtime', 'bill-cipher-verification');
mkdirSync(output, { recursive: true });
const folder = mkdtempSync(path.join(output, 'run-'));
console.log('Verification profile:', folder);
mkdirSync(path.join(folder, 'data'));
writeFileSync(path.join(folder, 'data/characters.json'), JSON.stringify({
  schemaVersion: 1, initialized: true, active: null, installed: [],
}));
const env = {
  ...process.env,
  CAPRI_DESKTOP_VERIFICATION_DIR: folder,
  CAPRI_DESKTOP_VERIFICATION_SKIP_START: '1',
  CAPRI_DESKTOP_VERIFICATION_CHARACTERS: '1',
  CAPRI_DESKTOP_VERIFICATION_ASR: '0',
  CAPRI_DESKTOP_VERIFICATION_VOICE: '0',
};
delete env.ELECTRON_RUN_AS_NODE;
const application = await electron.launch({
  executablePath: env.CAPRI_VERIFICATION_ELECTRON ?? createRequire(import.meta.url)('electron'),
  args: [path.join(root, 'apps/desktop/main.mjs'), '--verification'],
  env,
  timeout: 60000,
});
try {
  const page = await application.firstWindow();
  await page.waitForSelector('body[data-initialized="true"]');
  console.log('PASS desktop initialized');
  const settings = await settingsView(application, 'characters');
  const result = await settings.evaluate(async () => {
    const characterId = 'bill-cipher';
    const state = await window.capri.characters({ action: 'snapshot' });
    const bill = state.entries.find(entry => entry.id === characterId);
    if (!bill || bill.localArchiveFile) throw Error('Bill source is not registered');
    return window.capri.characters({ action: 'install', characterId, confirmed: true, activate: true });
  });
  assert.equal(result.active?.characterId, 'bill-cipher');
  console.log('PASS installed and activated');
  await page.waitForFunction(() => {
    const sprite = document.getElementById('sprite');
    return sprite?.complete && sprite.naturalWidth === 1254 &&
      new URL(sprite.src).pathname.startsWith('/characters/bill-cipher/');
  }, undefined, { timeout: 60000 });
  await page.waitForFunction(() => /двигает моё окно|moving my window/.test(document.querySelector('#welcome p')?.textContent));
  const guide = await page.evaluate(async () => {
    const icon = document.querySelector('#capri-guide .guide-avatar img');
    await icon.decode();
    return {
      path: new URL(icon.src).pathname,
      full: icon.hasAttribute('data-headshot'),
      label: document.querySelector('[data-character-name]').textContent,
    };
  });
  assert.equal(guide.path, '/character-previews/bill-cipher.webp');
  assert.equal(guide.full, true);
  assert.match(guide.label, /BILL CIPHER|БИЛЛ ШИФР/);
  console.log('PASS Bill guide portrait and name:', guide.label);
  await page.screenshot({ path: path.join(folder, 'bill.png') });
  const persona = await settings.evaluate(() => window.capri.getPersonality());
  assert.match(persona.text, /Ты Билл Шифр/);
  assert.match(persona.text, /Реальность — иллюзия, вселенная — голограмма, скупай золото, пока!/);
  console.log('PASS Bill sprite and personality. Screenshot:', path.join(folder, 'bill.png'));
} finally {
  await application.close();
}
