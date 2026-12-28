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
let page, settings;
// Exercise a real Electron canvas. A changed label or timer alone is not playback.
async function preparePreview(dialog) {
  const allow = dialog.locator('input[type="checkbox"]');
  if (await allow.isVisible() && !await allow.isChecked()) {
    assert.equal(await dialog.locator('canvas').getAttribute('data-effect'), 'idle');
    await allow.check();
    console.log('Reduced motion detected, enabled Bill only in verification profile');
  }
  assert.match(await dialog.textContent(), /06 .+1800/);
  await dialog.locator('canvas[data-effect="idle"]').waitFor({ timeout: 8000 });
}
async function checkPlayback(view, index, name) {
  const values = await view.evaluate(async (dialog, index) => {
    const canvas = dialog.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    const snapshot = () => ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const base = snapshot();
    const button = dialog.querySelectorAll('button')[index];
    button.click();
    let changed = 0, previous = base, frames = 0;
    for (let n = 0; n < 65; n++) {
      const current = snapshot();
      let pixels = 0;
      for (let i = 0; i < base.length; i += 4) {
        if (Math.abs(current[i] - previous[i]) + Math.abs(current[i+1] - previous[i+1]) +
            Math.abs(current[i+2] - previous[i+2]) + Math.abs(current[i+3] - previous[i+3]) > 50)
          pixels++;
      }
      changed = Math.max(changed, pixels);
      if (pixels > 200 && canvas.dataset.effect !== 'idle') frames++;
      if (frames >= 2) break;
      previous = current;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    return { changed, frames, effect: canvas.dataset.effect, label: dialog.firstChild.textContent,
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches };
  }, index);
  console.log(name, values);
  assert.ok(values.frames >= 2, 'No visible pixel change in ' + name);
}

try {
  page = await application.firstWindow();
  await page.waitForSelector('body[data-initialized="true"],body[data-initialization-failed="true"]',
    { state: 'attached' });
  assert.equal(await page.getAttribute('body', 'data-initialized'), 'true', 'Renderer bootstrap failed');
  console.log('PASS desktop initialized');
  settings = await settingsView(application, 'characters');
  for (const surface of [page, settings]) {
    const status = await surface.evaluate(() => ({
      url: location.pathname, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      visibility: document.visibilityState,
    }));
    console.log('Native renderer state', status);
  }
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
  await gallery.locator('[data-gallery-category="animations"]').click();
  const idleKey = 'capri.bill.allowReducedIdle.v1';
  const previous = await settings.evaluate(key => localStorage.getItem(key), idleKey);
  const toggle = gallery.locator('#bill-reduced-idle');
  const play = gallery.locator('#avatar-gallery-play');
  try {
    await settings.evaluate(key => localStorage.removeItem(key), idleKey);
    await settings.emulateMedia({ reducedMotion: 'no-preference' });
    await toggle.waitFor({ state: 'hidden' });
    for (const id of [
      'bill-cane-dance',
      'bill-cane-hover',
      'bill-all-seeing-eye',
      'bill-tip-hat',
      'bill-power',
      'bill-juggle',
      'bill-laugh',
      'bill-ponder',
      'bill-knock',
      'bill-recline',
    ]) {
      await gallery.locator('[data-gallery-item="' + id + '"]').click();
      const canvas = gallery.locator('.avatar-gallery-canvas');
      await canvas.waitFor({ state: 'visible', timeout: 5000 });
      const first = await canvas.evaluate(el => el.toDataURL());
      await settings.waitForTimeout(id === 'bill-power' ? 3100 : id === 'bill-knock' ? 3500 : 1800);
      assert.ok(await canvas.evaluate(el => el.toDataURL()) !== first, id + ' stalled');
      await gallery.locator('#avatar-gallery-play').click();
      console.log('PASS Bill gallery', id);
    }
    await settings.emulateMedia({ reducedMotion: 'reduce' });
    await toggle.waitFor({ state: 'visible', timeout: 5000 });
    await gallery.locator('[data-gallery-item="bill-all-seeing-eye"]').click();
    const canvas = gallery.locator('.avatar-gallery-canvas');
    assert.equal(await canvas.isVisible(), false);
    assert.equal(await play.isEnabled(), true);
    await play.click();
    await canvas.waitFor({ state: 'visible', timeout: 5000 });
    const first = await canvas.evaluate(el => el.toDataURL());
    await settings.waitForTimeout(1400);
    assert.ok(await canvas.evaluate(el => el.toDataURL()) !== first, 'Reduced motion preview stalled');
    await play.click();
    assert.equal(await toggle.isChecked(), false);
    await toggle.check();
    await page.waitForFunction(key => localStorage.getItem(key) === '1', idleKey, { timeout: 5000 });
    await gallery.locator('[data-gallery-item="bill-laugh"]').click();
    await canvas.waitFor({ state: 'visible', timeout: 5000 });
    await play.click();
    await toggle.uncheck();
    await page.waitForFunction(key => localStorage.getItem(key) === null, idleKey, { timeout: 5000 });
    console.log('PASS Bill reduced motion manual playback and shared idle preference');
  } finally {
    await settings.evaluate(([key, value]) => {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }, [idleKey, previous]);
    await settings.emulateMedia({ reducedMotion: null });
  }
  await settings.locator('[data-section="appearance"]').click();
  const manual = settings.locator('#bill-preview[open]');
  await page.evaluate(() => {
    window.billPreviewEvents = [];
    window.stopBillPreviewProbe = window.capri.onEvent(event => {
      if (event.type === 'glitch.preview') window.billPreviewEvents.push(event.billVariant);
    });
  });
  await settings.locator('#glitch-preview').click();
  await manual.waitFor({ timeout: 5000 });
  await preparePreview(manual);
  await manual.locator('canvas[data-effect="idle"]').waitFor({ timeout: 3000 });
  await checkPlayback(manual, 1, 'Settings static');
  await page.waitForFunction(() => window.billPreviewEvents.includes('static'), undefined, { timeout: 5000 });
  console.log('PASS Live preview IPC', await page.evaluate(() => {
    window.stopBillPreviewProbe?.();
    return window.billPreviewEvents;
  }));
  await settings.keyboard.press('Escape');
  await manual.waitFor({ state: 'detached' });
  console.log('PASS Settings manual glitch playback');
  await page.bringToFront();
  if (await page.locator('#guide-close').isVisible()) await page.locator('#guide-close').click();
  // The verification backend can be offline. Never replace sleeping art with an open eye.
  const layout = await page.evaluate(async () => {
    const sprite = document.getElementById('sprite');
    const warnings = document.getElementById('resource-warnings');
    const wait = () => new Promise(resolve => setTimeout(resolve, 450));
    const measure = () => {
      const art = document.querySelector('#sprite-region > .bill-portrait');
      const rect = sprite.getBoundingClientRect();
      if (!art) {
        if (document.body.dataset.sleeping === 'true' || sprite.src.includes('pose-sleep') ||
            document.body.dataset.presence === 'core') return null;
        throw Error('Missing awake Bill portrait');
      }
      const layer = art.getBoundingClientRect();
      return { top: rect.top, error: Math.max(...['x','y','width','height']
        .map(k => Math.abs(rect[k] - layer[k]))) };
    };
    const hidden = warnings.hidden;
    const warning = document.createElement('div');
    warning.style.minHeight = '56px';
    warning.textContent = 'VRAM 95%';
    const before = measure();
    try {
      warnings.append(warning);
      warnings.hidden = false;
      await wait();
      const during = measure();
      return { before, during };
    } finally {
      warning.remove();
      warnings.hidden = hidden;
      await wait();
    }
  });
  if (layout.before && layout.during) {
    assert.ok(layout.before.error < 1 && layout.during.error < 1, 'Bill portrait left the sprite bounds');
    console.log('PASS Bill warning alignment', layout);
  } else console.log('SKIP awake eye alignment (sleeping or collapsed)', layout);
  await page.keyboard.press('Control+Shift+g');
  const preview = page.locator('#bill-preview[open]');
  await preview.waitFor({ timeout: 5000 });
  await preparePreview(preview);
  const buttons = preview.locator('button');
  assert.equal(await buttons.count(), 12);
  for (const [i, duration] of [420, 240, 360, 320, 1800, 2500, 700, 2100, 2400, 7700].entries()) {
    await checkPlayback(preview, i, 'Main preview ' + (i + 1));
    if (i === 5 || i === 9) {
      await page.waitForTimeout(1000);
      await preview.screenshot({ path: path.join(folder, i === 5 ? 'bill-arms.png' : 'bill-cascade.png') });
    }
    await preview.locator('canvas[data-effect="idle"]').waitFor({ timeout: 18000 });
    assert.ok((await preview.textContent()).includes(String(duration)));
  }
  await page.keyboard.press('Escape');
  await preview.waitFor({ state: 'detached' });
  console.log('PASS Bill glitch preview. Screenshot:', path.join(folder, 'bill-arms.png'));
} catch (error) {
  // Include errors from before firstWindow() resolved, including module load failures.
  for (const view of [page, settings]) {
    if (!view || view.isClosed()) continue;
    const errors = await view.pageErrors().catch(() => []);
    const messages = await view.consoleMessages().catch(() => []);
    const details = [
      ...errors.map(e => e.stack ?? e.message),
      ...messages.filter(m => m.type() === 'error').map(m => m.text()),
    ];
    console.error('Renderer:', view.url().split('?')[0], [...new Set(details)].slice(-12).join('\n'));
    await view.screenshot({ path: path.join(folder, view === settings ? 'failure-settings.png' : 'failure.png'), timeout: 3000 }).catch(() => {});
  }
  throw error;
} finally {
  await application.close();
}
