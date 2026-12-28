// SPDX-License-Identifier: GPL-3.0-only
import { billName } from '../bill-layout.mjs';
import { meshControls } from './character-mesh-options.mjs';
import { CharacterMesh } from './character-mesh.mjs';
const previewPath = /^capri:\/\/desktop\/character-previews\/[a-z][a-z0-9-]{0,39}\.webp$/;
const transferActions = new Set(['install', 'repair', 'voice-install']);
const statusLabels = {
  absent: 'Not installed',
  installed: 'Installed',
  damaged: 'Unavailable',
  incompatible: 'Unavailable',
  queued: 'waiting',
  pausing: 'waiting',
  paused: 'Paused',
  activate: 'Switching character…',
  downloading: 'Downloading…',
  verifying: 'Verifying files…',
  installing: 'Installing…',
  removing: 'Removing…',
};

export function slidePosition(index, selected, length, direction) {
  const distance = index - selected;
  const wrapped =
    Math.abs(distance) > length / 2 ? distance - Math.sign(distance) * length : distance;
  return wrapped * (direction === 'rtl' ? -1 : 1);
}

function element(tag, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function operationError(error) {
  return String(error?.message ?? error).replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    '',
  );
}

export class CharactersPanel {
  value = { entries: [] };
  cards = new Map();
  visible = false;

  constructor(panel, {
    ui, command, confirm, openGallery, openVoice, character3dEnabled = true, character3dSoftware = false,
  }) {
    Object.assign(this, {
      panel, ui, command, confirm, openGallery, openVoice, character3dEnabled, character3dSoftware,
    });
    for (const name of [
      'stage',
      'details',
      'status',
      'progress',
      'previous',
      'next',
      'welcome',
      'cancel',
    ])
      this[name] = panel.querySelector('[data-characters="' + name + '"]');
    this.switchNotice = element('div', 'character-switch-notice');
    this.switchNotice.dataset.characters = 'switch-notice';
    this.switchNotice.hidden = true;
    this.switchNotice.setAttribute('role', 'status');
    this.switchNotice.setAttribute('aria-atomic', 'true');
    this.switchTitle = element('strong');
    this.switchDetail = element('p');
    this.switchNotice.append(this.switchTitle, this.switchDetail);
    this.previous.onclick = () => this.move(-1);
    this.next.onclick = () => this.move(1);
    this.cancel.onclick = () => void this.perform({ action: 'cancel' });
    this.pause = element('button');
    this.pause.type = 'button';
    this.pause.dataset.characters = 'pause';
    this.pause.hidden = true;
    this.pause.onclick = () => {
      void this.perform({ action: this.value.operation?.phase === 'paused' ? 'resume' : 'pause' });
    };
    this.cancel.before(this.pause);
    this.stage.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'Home') this.select(this.value.entries[0]?.id);
      else if (event.key === 'End') this.select(this.value.entries.at(-1)?.id);
      else this.move((event.key === 'ArrowLeft' ? -1 : 1) * (this.direction === 'rtl' ? -1 : 1));
    });
    this.stage.addEventListener('pointerdown', (event) => {
      this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    });
    this.stage.addEventListener('pointerup', (event) => {
      const from = this.pointer;
      this.pointer = null;
      if (from?.id !== event.pointerId) return;
      const dx = event.clientX - from.x;
      if (Math.abs(dx) < 36 || Math.abs(dx) < Math.abs(event.clientY - from.y)) return;
      this.swipeAt = performance.now();
      this.move(Math.sign(-dx) * (this.direction === 'rtl' ? -1 : 1));
    });
    this.stage.addEventListener('pointercancel', () => {
      this.pointer = null;
    });
  }

  get direction() {
    return getComputedStyle(this.stage).direction;
  }

  setActive(visible) {
    if (visible === this.visible) return;
    this.visible = visible;
    if (visible) {
      this.selectAvailable(this.value.active?.characterId, this.selectedId);
      this.render(true);
      void this.refresh();
    } else {
      this.stopPreview();
      for (const { image } of this.cards.values()) image.removeAttribute('src');
    }
  }

  async refresh() {
    const seen = this.value;
    try {
      const snapshot = await this.command({ action: 'snapshot' });
      if (this.value === seen) this.show(snapshot);
    } catch (error) {
      this.showError(error);
    }
  }

  displayName(entry) {
    return entry?.id === 'bill-cipher' ? billName(this.ui.language) : entry?.name;
  }

  show(value) {
    if (!Array.isArray(value?.entries)) return;
    this.value = value;
    this.selectAvailable(this.selectedId, value.active?.characterId);
    if (this.visible) this.render();
  }

  selectAvailable(preferred, alternate) {
    const { entries } = this.value;
    this.selectedId =
      [preferred, alternate].find((id) => entries.some((entry) => entry.id === id)) ?? entries[0]?.id;
  }

  translate() {
    if (this.visible) this.render(true);
  }

  select(id) {
    if (this.selectedId === id || !this.value.entries.some((entry) => entry.id === id)) return;
    if (this.switchFeedback?.phase !== 'working') this.switchFeedback = null;
    this.selectedId = id;
    this.render();
  }

  move(delta) {
    const { entries } = this.value;
    if (entries.length < 2) return;
    const index = entries.findIndex(({ id }) => id === this.selectedId);
    this.select(entries[(index + delta + entries.length) % entries.length].id);
  }

  picture(entry) {
    let card = this.cards.get(entry.id);
    if (!card) {
      const button = element('button', 'character-slide settings-visual-control');
      button.type = 'button';
      const image = element('img', 'character-slide-image');
      image.alt = '';
      image.draggable = false;
      image.decoding = 'async';
      const name = element('strong', 'character-slide-name');
      name.id = 'character-preview-name-' + entry.id;
      const badge = element('small', 'character-slide-badge');
      button.append(image, name, badge);
      button.onclick = () => {
        if (!this.swipeAt || performance.now() - this.swipeAt > 250) {
          this.select(entry.id);
          this.stage.focus({ preventScroll: true });
        }
      };
      this.stage.append(button);
      this.cards.set(entry.id, (card = { button, image, name, badge }));
    }
    const preview = previewPath.test(entry.previewUrl ?? '') ? entry.previewUrl : null;
    if (preview && card.image.getAttribute('src') !== preview) card.image.src = preview;
    if (!preview) card.image.removeAttribute('src');
    card.image.hidden = !preview;
    card.name.textContent = this.displayName(entry) + (entry.id === 'johnny' ? ' · 3D' : '');
    return card;
  }

  render(force = false) {
    const { active, entries, firstRun, operation } = this.value;
    const selected = entries.findIndex(({ id }) => id === this.selectedId);
    this.previous.disabled = this.next.disabled = entries.length < 2;
    this.welcome.hidden = !firstRun;
    const previous = document.activeElement;
    const focusId = this.details.contains(previous) && previous.dataset.characterAction;
    const direction = this.direction;
    for (const [id, card] of this.cards) {
      if (entries.some((entry) => entry.id === id)) continue;
      card.button.remove();
      this.cards.delete(id);
    }
    entries.forEach((entry, index) => {
      const isActive = entry.id === active?.characterId;
      const { button, badge } = this.picture(entry);
      const position = slidePosition(index, selected, entries.length, direction);
      button.style.setProperty('--character-position', position);
      button.dataset.position = position === 0 ? 'center' : position < 0 ? 'left' : 'right';
      button.dataset.active = String(isActive);
      button.hidden = Math.abs(position) > 1;
      button.tabIndex = -1;
      button.setAttribute('aria-pressed', String(index === selected));
      badge.textContent = this.ui.text(isActive ? 'Active' : entry.placeholder ? 'Mannequin' : '');
      badge.hidden = !badge.textContent;
      if (position === 0) this.stage.setAttribute('aria-describedby', this.cards.get(entry.id).name.id);
    });
    const entry = entries[selected];
    const isActive = active?.characterId === entry?.id;
    const paused = operation?.phase === 'paused';
    const processing = operation?.phase === 'working' || paused;
    const switching =
      this.switchFeedback?.phase === 'working' || (processing && operation.action === 'activate');
    const signature = JSON.stringify([
      this.ui.language,
      entry,
      isActive,
      processing,
      switching,
      firstRun,
    ]);
    if (entry && (force || signature !== this.signature)) {
      this.signature = signature;
      this.renderDetails(entry, isActive, processing, switching);
      if (focusId) {
        const item = [...this.details.querySelectorAll('button')].find(
          (button) => button.dataset.characterAction === focusId && !button.disabled,
        );
        (item ?? this.stage).focus({ preventScroll: true });
      }
    } else if (!entry) {
      this.signature = null;
      this.stage.removeAttribute('aria-describedby');
      this.stopPreview();
      this.details.replaceChildren();
    }
    const total = operation?.totalBytes;
    const inlineSwitch = operation?.action === 'activate' && Boolean(this.switchFeedback);
    this.progress.hidden = !processing || inlineSwitch;
    if (!this.progress.hidden && total > 0) {
      this.progress.max = total;
      this.progress.value = operation.receivedBytes ?? 0;
    } else this.progress.removeAttribute('value');
    const pausing = processing && operation.stage === 'pausing';
    const downloading = processing && operation.stage === 'downloading';
    this.pause.hidden = !downloading && !pausing && !paused;
    this.pause.disabled = pausing;
    this.pause.textContent = this.ui.text(paused ? 'Resume' : 'Pause');
    this.cancel.hidden =
      !processing || !transferActions.has(operation?.action) || operation.stage === 'installed';
    const stage =
      statusLabels[operation?.stage] ??
      (operation?.action === 'remove' || operation?.action === 'voice-remove'
        ? 'Removing…'
        : 'Installing…');
    const output = !inlineSwitch && (operation?.error || (processing && stage));
    const text = output ? this.ui.text(output) : '';
    if (text !== this.status.textContent) this.status.textContent = text;
    this.status.hidden = !text;
    this.renderSwitchNotice();
  }

  renderSwitchNotice(reveal = false) {
    const feedback = this.switchFeedback;
    this.switchNotice.hidden = !feedback;
    if (!feedback) return;
    const { characterId, phase, message } = feedback;
    const { entries, operation } = this.value;
    const entry = entries.find(({ id }) => id === characterId);
    const heading =
      phase === 'error' ? 'Failed' : phase === 'complete' ? 'Active' : 'Switching character…';
    const title = [this.ui.text(heading), this.displayName(entry)].filter(Boolean).join(' · ');
    const detail =
      message ??
      (phase === 'working' &&
      operation?.phase === 'working' &&
      (operation.characterId === characterId || operation.stage === 'stopping')
        ? operation.detail
        : '');
    this.switchNotice.dataset.phase = phase;
    if (this.switchTitle.textContent !== title) this.switchTitle.textContent = title;
    const detailText = detail ? this.ui.text(detail) : '';
    if (this.switchDetail.textContent !== detailText) this.switchDetail.textContent = detailText;
    this.switchDetail.hidden = !detailText;
    if (reveal && this.visible && this.switchNotice.isConnected)
      this.switchNotice.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }

  bytes(count) {
    if (!Number.isFinite(count) || count < 0) return '—';
    const [value, unit] =
      count >= 1024 ** 3
        ? [count / 1024 ** 3, 'GiB']
        : count >= 1024 ** 2
          ? [count / 1024 ** 2, 'MiB']
          : [count / 1024, 'KiB'];
    return (
      new Intl.NumberFormat(this.ui.language, { maximumFractionDigits: 1 }).format(value) +
      ' ' +
      unit
    );
  }

  renderDetails(entry, isActive, processing, switching) {
    this.stopPreview();
    const {
      id: characterId,
      revision,
      installed,
      state,
      installedBytes,
      archiveBytes,
      localArchiveFile,
      voices = [],
    } = entry;
    const header = element('header', 'character-package-header');
    const heading = element('h3');
    heading.textContent = this.displayName(entry);
    const meta = element('p', 'settings-help');
    const label = statusLabels[state] ?? (installed ? 'Installed' : 'Not installed');
    meta.textContent = [
      this.ui.text(label),
      revision,
      this.bytes(installed ? installedBytes : archiveBytes),
    ].join(' · ');
    const description = element('p', 'settings-help');
    description.textContent =
      localArchiveFile && (!installed || state === 'damaged')
        ? this.ui.text('Select the compatible local character archive {file}.', {
            file: localArchiveFile,
          })
        : this.ui.text(isActive && entry.placeholder ? 'Mannequin' : '');
    const actions = element('div', 'settings-actions');
    const available =
      state !== 'incompatible' && entry.access !== 'needsAccount' && entry.access !== 'notOwned';
    const locked = processing || switching;
    const disabled = locked || !available;
    const button = (label, action, { disabled = false, danger = false, voice } = {}) => {
      const control = element('button', danger ? 'danger-action' : '');
      control.type = 'button';
      control.textContent = this.ui.text(label);
      control.disabled = disabled;
      control.dataset.characterAction = voice ? action + ':' + voice.id : action;
      control.onclick = () => {
        if (action === 'gallery') this.openGallery();
        else if (action === 'voice') this.openVoice();
        else void this.request(action, entry, voice);
      };
      return control;
    };
    if (state === 'damaged') actions.append(button('Repair character', 'repair', { disabled }));
    else if (!installed)
      actions.append(
        button(localArchiveFile ? 'Choose a local character package' : 'Install and enable', 'install', {
          disabled,
        }),
      );
    else if (!isActive)
      actions.append(button('Use character', 'activate', { disabled: switching || !available }));
    if (isActive && installed) actions.append(button('Avatar gallery', 'gallery'));
    if (isActive && installed)
      actions.append(button('Spoken replies', 'voice'));
    if (installed || state === 'damaged')
      actions.append(button('Remove', 'remove', { disabled: locked, danger: true }));
    header.append(heading, meta);
    const children = [header];
    if (description.textContent) children.push(description);
    children.push(actions, this.switchNotice);
    if (characterId === 'johnny' && installed) {
      const preview = installed && isActive ? element('div', 'character-light-preview') : null;
      const form = meshControls(this.ui, preview);
      children.push(form);
      if (preview) {
        const image = element('img');
        image.src = this.cards.get(characterId).image.src;
        image.alt = this.displayName(entry);
        preview.append(image);
      }
      if (preview && !this.character3dEnabled)
        preview.title = this.ui.text('Johnny is shown as a 2D sprite while software rendering is on.');
      if (preview && this.character3dEnabled) {
        const lighting = form.querySelector('.character-lighting');
        const update = () => {
          if (this.visible && lighting.open && this.previewVisible) {
            this.previewMesh ??= new CharacterMesh(
              preview,
              () => ({ visible: true, mode: 'idle' }),
              () => {
                preview.title = this.ui.text('3D preview unavailable');
              },
              { software: this.character3dSoftware },
            );
          } else {
            this.previewMesh?.dispose();
            this.previewMesh = null;
          }
        };
        lighting.ontoggle = update;
        this.previewObserver = new IntersectionObserver(([entry], observer) => {
          if (this.previewObserver !== observer) return;
          this.previewVisible = entry.isIntersecting;
          update();
        });
        this.previewObserver.observe(preview);
      }
    }
    const voiceTitle = element('h4');
    voiceTitle.textContent = this.ui.text('Voice models');
    children.push(voiceTitle);
    if (!voices.length) {
      const fallback = element('p', 'settings-help');
      fallback.textContent = entry.id === 'bill-cipher'
        ? 'Chatterbox Multilingual v3 · RU · ' + this.ui.text('Spoken replies')
        : [this.ui.text('Local'), this.ui.text('Not installed')].join(' · ');
      children.push(fallback);
    } else {
      const list = element('ul', 'character-voices');
      for (const voice of voices) {
        const row = element('li');
        const text = element('span');
        text.textContent = [
          voice.name ?? voice.id,
          voice.language,
          this.bytes(voice.installed ? voice.installedBytes : voice.archiveBytes),
        ]
          .filter(Boolean)
          .join(' · ');
        row.append(text);
        if (voice.installed)
          row.append(
            button('Remove', 'voice-remove', { voice, disabled: locked, danger: true }),
          );
        else row.append(button('Install', 'voice-install', { voice, disabled }));
        list.append(row);
      }
      children.push(list);
    }
    this.details.replaceChildren(...children);
  }

  stopPreview() {
    const lighting = this.details.querySelector('.character-lighting');
    if (lighting) lighting.ontoggle = null;
    this.previewObserver?.disconnect();
    this.previewObserver = null;
    this.previewVisible = false;
    this.previewMesh?.dispose();
    this.previewMesh = null;
  }

  async request(action, entry, voice) {
    const { id: characterId, revision } = entry;
    const target = {
      characterId,
      revision,
      ...(voice && { voiceId: voice.id, voiceRevision: voice.revision }),
    };
    if (action === 'activate') return this.perform({ action, ...target });
    if (this.pending) return;
    this.pending = true;
    try {
      const dropping = action === 'remove' || action === 'voice-remove';
      let bytes;
      bytes = await this.command({ action: 'plan', ...target });
      const detail = dropping
        ? [
            this.ui.text(
              'Downloaded character files will be removed. Your conversations and settings are kept.',
            ),
            Number.isFinite(bytes?.reclaimableBytes) && this.bytes(bytes.reclaimableBytes),
          ]
            .filter(Boolean)
            .join(' ')
        : bytes &&
          [
            ...(bytes.localArchiveFile && entry.localArchiveFile
              ? [
                  this.ui.text('Select the compatible local character archive {file}.', {
                    file: bytes.localArchiveFile,
                  }),
                ]
              : [
                  this.ui.text('Approximate download: {size}', {
                    size: this.bytes(bytes.downloadBytes),
                  }),
                ]),
            this.ui.text('Required free space') + ' · ' + this.bytes(bytes.peakBytes),
          ].join('\n');
      const choice = await this.confirm.ask({
        title: voice?.name ?? this.displayName(entry),
        detail,
        danger: dropping,
        confirmLabel: dropping ? 'Remove' : action === 'repair' ? 'Repair character' : 'Install',
      });
      if (choice === 'confirm')
        await this.perform({
          action,
          ...target,
          confirmed: true,
          ...(action === 'install' && { activate: true }),
        });
    } catch (error) {
      this.showError(error);
    } finally {
      this.pending = false;
    }
  }

  async perform(request) {
    const switching = request.action === 'activate';
    const activeSwitch = this.switchFeedback;
    if (switching) {
      if (this.switchFeedback?.phase === 'working') return;
      this.switchFeedback = { phase: 'working', characterId: request.characterId };
      if (this.visible) this.render();
      this.renderSwitchNotice(true);
    }
    try {
      const result = await this.command(request);
      if (!switching && activeSwitch !== this.switchFeedback && this.switchFeedback?.phase === 'working')
        return;
      if (result?.entries) this.show(result);
      else if (result?.snapshot?.entries) this.show(result.snapshot);
      else if (request.action !== 'cancel') await this.refresh();
      if (switching) {
        if (this.value.active?.characterId !== request.characterId)
          throw new Error(
            this.value.operation?.characterId === request.characterId && this.value.operation.error
              ? this.value.operation.error
              : 'Wait for the current operation to finish.',
          );
        this.switchFeedback = { phase: 'complete', characterId: request.characterId };
        if (this.visible) this.render();
      }
    } catch (error) {
      if (switching) {
        this.switchFeedback = {
          phase: 'error',
          characterId: request.characterId,
          message: operationError(error),
        };
        if (this.visible) this.render();
        this.renderSwitchNotice(true);
      } else this.showError(error);
    }
  }

  showError(error) {
    this.status.textContent = this.ui.text(operationError(error));
    this.status.hidden = false;
  }
}
