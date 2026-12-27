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
let page;
try {
  page = await application.firstWindow();
  await page.waitForSelector('body[data-initialized="true"],body[data-initialization-failed="true"]',
    { state: 'attached' });
  assert.equal(await page.getAttribute('body', 'data-initialized'), 'true', 'Renderer bootstrap failed');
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
  await page.waitForSelector('body[data-bill-visuals]', { state: 'attached', timeout: 5000 });
  assert.equal(await page.getAttribute('body', 'data-bill-visuals'), 'ready', 'Bill visuals failed to load');
  await settings.bringToFront();
  const settingsIcon = settings.locator('#capri-guide .guide-avatar img');
  await settings.waitForFunction(() => document.querySelector('#capri-guide .guide-avatar img')
    ?.src.endsWith('/character-previews/bill-cipher.webp'));
  assert.equal(await settingsIcon.getAttribute('data-headshot'), '');
  if (await settings.locator('#capri-guide .guide-close').isVisible()) await settings.locator('#capri-guide .guide-close').click();
  await settings.locator('[data-section="avatar-gallery"]').click();
  const gallery = settings.locator('#avatar-gallery-panel');
  await gallery.locator('[data-gallery-category="poses"]').click();
  const inverted = gallery.locator('[data-gallery-item="pose-ceiling-upside-down"]');
  await inverted.click();
  const poster = gallery.locator('.avatar-gallery-poster');
  const filter = await inverted.locator('img').first().evaluate(img => img.style.filter);
  assert.match(filter, /saturate/);
  assert.equal(await poster.evaluate(img => img.style.filter), filter);
  await gallery.locator('[data-gallery-item="neutral"]').click();
  assert.equal(await poster.evaluate(img => img.style.filter), '');
  console.log('PASS Settings guide, gallery thumbnail and full pose');
  await settings.locator('[data-section="appearance"]').click();
  const manual = settings.locator('#bill-preview[open]');
  await settings.locator('#glitch-preview').click();
  await manual.waitFor({ timeout: 5000 });
  assert.match(await manual.textContent(), /02 .+240/);
  await manual.locator('button').nth(6).click();
  await manual.locator('canvas[data-effect="static"]').waitFor({ timeout: 2000 });
  await settings.keyboard.press('Escape');
  await manual.waitFor({ state: 'detached' });
  console.log('PASS Settings manual glitch playback');
  await page.bringToFront();
  if (await page.locator('#guide-close').isVisible()) await page.locator('#guide-close').click();
  await page.keyboard.press('Control+Shift+g');
  const preview = page.locator('#bill-preview[open]');
  await preview.waitFor({ timeout: 5000 });
  const buttons = preview.locator('button');
  assert.equal(await buttons.count(), 8);
  for (const [i, duration] of [420, 240, 360, 320, 1800, 2500].entries()) {
    await buttons.nth(i).click();
    assert.ok((await preview.textContent()).includes(String(duration)));
  }
  await page.waitForTimeout(1000);
  await preview.screenshot({ path: path.join(folder, 'bill-arms.png') });
  await page.keyboard.press('Escape');
  await preview.waitFor({ state: 'detached' });
  console.log('PASS Bill glitch preview. Screenshot:', path.join(folder, 'bill-arms.png'));
} catch (error) {
  // Include errors from before firstWindow() resolved, including module load failures.
  if (page && !page.isClosed()) {
    const errors = await page.pageErrors().catch(() => []);
    const messages = await page.consoleMessages().catch(() => []);
    const details = [
      ...errors.map(e => e.stack ?? e.message),
      ...messages.filter(m => m.type() === 'error').map(m => m.text()),
    ];
    console.error('Renderer:', page.url().split('?')[0], [...new Set(details)].slice(-12).join('\n'));
    await page.screenshot({ path: path.join(folder, 'failure.png'), timeout: 3000 }).catch(() => {});
  }
  throw error;
} finally {
  await application.close();
}
