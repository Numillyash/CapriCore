// SPDX-License-Identifier: GPL-3.0-only
export function commandSavePlan(rows, originals) {
  const reserved = new Set([
    'start',
    'help',
    'ping',
    'status',
    'timer',
    'remind',
    'timers',
    'remaining',
    'cancel_clock',
    'notify_on',
    'notify_off',
    'notifications',
    'memory_on',
    'memory_off',
    'remember',
    'recall',
    'memories',
    'menu',
    'clock',
    'memory',
    'custom',
    'language',
    'lang_auto',
    'lang_ru',
    'lang_en',
    'response',
    'cancel',
    'new',
  ]);
  const entries = rows.map((row, index) => {
    const original = originals.get(row);
    const candidate = { ...row, name: row.name.trim().replace(/^\//, '') };
    let error = '';
    if (!/^[a-z0-9_]{1,32}$/.test(candidate.name))
      error = 'Enter a command name using lowercase letters, digits or underscores.';
    else if (reserved.has(candidate.name)) error = 'This command name is reserved.';
    else if (
      !['reply', 'ping', 'status'].includes(candidate.action) ||
      !['owner', 'all'].includes(candidate.access)
    )
      error = 'Choose a valid command action and access.';
    else if (
      candidate.action === 'reply' &&
      (!candidate.text.trim() || candidate.text.length > 1000)
    )
      error = 'Enter reply text (1–1000 characters).';
    else if (candidate.action !== 'reply' && candidate.text !== '')
      error = 'Clear reply text for this action.';
    return { index, original, candidate, error, value: error ? original : candidate };
  });
  // An invalid edit must retain its last committed version. Resolve collisions
  // repeatedly, because reverting a rename can reveal another collision.
  while (true) {
    const names = new Map();
    for (const entry of entries) {
      if (!entry.value) continue;
      const group = names.get(entry.value.name) ?? [];
      group.push(entry);
      names.set(entry.value.name, group);
    }
    let changed = false;
    for (const group of names.values()) {
      if (group.length < 2) continue;
      for (const entry of group) {
        if (entry.error || entry.original?.name === entry.candidate.name) continue;
        entry.error = 'This command name is already in use.';
        entry.value = entry.original;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return { entries, commands: entries.flatMap((entry) => (entry.value ? [entry.value] : [])) };
}

export function parseGuestIds(value) {
  return value.trim() ? value.trim().split(/[,\s]+/u) : [];
}

export function savedGuestIds(details) {
  return details.guestIds ?? (details.guestId ? [details.guestId] : []);
}

export function connectionInputError(input, savedToken = false) {
  const id = (value) => /^[1-9]\d{0,15}$/.test(value) && Number.isSafeInteger(Number(value));
  if (!(savedToken && input.token === '') && !/^\d{1,16}:[A-Za-z0-9_-]{20,128}$/.test(input.token))
    return { field: 'token', message: 'Enter a valid bot token from BotFather.' };
  if (!id(input.ownerId))
    return { field: 'owner', message: 'Enter a valid owner Telegram user ID.' };
  const guests = input.guestIds ?? (input.guestId ? [input.guestId] : []);
  if (
    !Array.isArray(guests) ||
    guests.length > 16 ||
    new Set(guests).size !== guests.length ||
    guests.some((guest) => typeof guest !== 'string' || !id(guest) || guest === input.ownerId)
  )
    return {
      field: 'guest',
      message: 'Enter up to 16 unique guest IDs, different from the owner.',
    };
  if (input.proxy.mode === 'explicit') {
    const match =
      /^(http|https|socks5):\/\/([a-zA-Z0-9.-]+|\[[0-9a-fA-F:]+\]):([0-9]{1,5})\/?$/.exec(
        input.proxy.uri,
      );
    if (!match || Number(match[3]) < 1 || Number(match[3]) > 65535)
      return {
        field: 'proxy-uri',
        message: 'Enter a proxy URL with an explicit port and no credentials.',
      };
  }
  return null;
}

/** Uses the existing settings cards, section navigation and translated UI copy. */
export class TelegramPanel {
  constructor({ api, ui, onError }) {
    Object.assign(this, { api, ui, onError });
    this.panel = document.createElement('section');
    this.panel.id = 'telegram-panel';
    this.panel.className = 'preferences-panel';
    this.panel.hidden = true;
    this.panel.dataset.panelCut = '12';
    this.panel.innerHTML = `<h2>Telegram</h2>
      <div class="preferences-content"><div class="settings-card">
        <p id="telegram-offline-notice" class="telegram-feedback" data-tone="warning" role="status" hidden></p>
        <p>Use a dedicated Telegram bot. Only explicitly allowed private accounts can connect.</p>
        <label for="telegram-token">Bot token</label>
        <input id="telegram-token" type="password" maxlength="160" autocomplete="off" spellcheck="false" data-untranslated>
        <p>Create a dedicated bot with @BotFather using /newbot, then copy its bot token here. Keep the token secret.</p>
        <p id="telegram-credential-status" class="telegram-credential-status" role="status"></p>
        <label for="telegram-owner">Owner Telegram user ID (required)</label>
        <input id="telegram-owner" type="text" inputmode="numeric" maxlength="16" autocomplete="off" data-untranslated aria-describedby="telegram-owner-hint">
        <p id="telegram-owner-hint">Enter your personal numeric Telegram user ID, not your username or bot ID. For example, open @userinfobot in Telegram, send /start and copy the number shown as your ID. This is a third-party bot; never send it your bot token.</p>
        <label for="telegram-guest">Guest Telegram user IDs (optional)</label>
        <textarea id="telegram-guest" rows="3" maxlength="320" spellcheck="false" autocomplete="off" data-untranslated aria-describedby="telegram-guest-hint"></textarea>
        <p id="telegram-guest-hint">Enter up to 16 numeric guest IDs separated by commas or new lines. Leave empty for owner-only access. Each guest has a separate chat.</p>
        <p id="telegram-guest-status" class="telegram-feedback" role="status"></p>
        <label><input id="telegram-owner-dialogue" type="checkbox">Allow owner text conversations (preview)</label>
        <p>Owner text conversations can share eligible recent Desktop dialogue with the paired Telegram account and the selected model, including an external API if selected. Text dialogue does not grant computer or file tools. Save to apply. Keep this permission off if you do not want Desktop text shared. Fresh context mode must be off.</p>
        <label><input id="telegram-guest-dialogue" type="checkbox">Allow guest text conversations (preview)</label>
        <p>Guests use the selected language model, including an external API if selected. Their chats are separate and have no access to owner memory or tools. Save the connection to apply this permission.</p>
        <label for="telegram-proxy-mode">Proxy mode</label>
        <select id="telegram-proxy-mode"><option value="system">System proxy</option><option value="direct">Direct connection</option><option value="explicit">Manual proxy</option></select>
        <label for="telegram-proxy-uri">Proxy URL (HTTP, HTTPS or SOCKS5)</label>
        <input id="telegram-proxy-uri" type="text" placeholder="http://127.0.0.1:8080" maxlength="256" autocomplete="off" data-untranslated disabled>
        <p>Use a trusted proxy without credentials. Proxy settings apply only to Telegram.</p>
        <p>Credentials are stored using secure system storage. Leave a saved token blank to keep it. Edit account IDs and proxy here.</p>
        <div class="settings-actions">
          <button id="telegram-save" type="button">Save bot connection</button>
          <button id="telegram-remove" type="button">Remove bot connection</button>
        </div>
        <p id="telegram-connection-error" class="telegram-feedback" data-tone="error" role="alert"></p>
        <p id="telegram-status" role="status"></p>
        <p id="telegram-menu-status" role="status"></p>
        <p id="telegram-test-result" class="telegram-feedback" data-tone="success" role="status"></p>
        <div class="settings-actions">
          <button id="telegram-refresh" type="button">Refresh status</button>
          <button id="telegram-test" type="button">Send test notification</button>
        </div>
      </div><div class="settings-card">
        <h3>Telegram commands</h3>
        <p>/start, /help, /ping, /status</p>
        <p>Custom commands can reply with text or invoke a supported built-in command. They cannot run programs or tools.</p>
        <div id="telegram-command-list"></div>
        <p id="telegram-commands-result" class="telegram-feedback" role="status"></p>
        <div class="settings-actions"><button id="telegram-add-command" type="button">Add command</button><button id="telegram-save-commands" type="button">Save commands</button></div>
        <p>Guest accounts cannot access owner conversation, memory, files or computer controls.</p>
        <p>Stop other polling applications using this bot before enabling Telegram.</p>
      </div></div>`;
    document.getElementById('companion').append(this.panel);
    this.get = (name) => this.panel.querySelector('#telegram-' + name);
    this.networkDisabled = false;
    this.feedbackTimers = new Map();
    this.statusEpoch = 0;
    this.statusReading = false;
    const statusTimer = setInterval(() => {
      if (!this.panel.hidden && !document.hidden) void this.refreshStatus();
    }, 1000);
    window.addEventListener(
      'pagehide',
      () => {
        clearInterval(statusTimer);
        for (const timer of this.feedbackTimers.values()) clearTimeout(timer);
        this.feedbackTimers.clear();
      },
      { once: true },
    );
    this.connectionDirty = false;
    for (const id of ['token', 'owner', 'guest', 'proxy-uri'])
      this.get(id).addEventListener('input', () => {
        this.connectionDirty = true;
        this.get(id).removeAttribute('aria-invalid');
        this.get('connection-error').textContent = '';
      });
    this.get('owner-dialogue').onchange = () => {
      this.connectionDirty = true;
    };
    this.get('guest-dialogue').onchange = () => {
      this.connectionDirty = true;
    };
    this.get('proxy-mode').onchange = () => {
      this.connectionDirty = true;
      this.get('proxy-uri').disabled = this.get('proxy-mode').value !== 'explicit';
    };
    this.get('save').onclick = () => {
      if (this.busy) return;
      const input = {
        token: this.get('token').value.trim(),
        ownerId: this.get('owner').value.trim(),
        guestIds: parseGuestIds(this.get('guest').value),
        guestDialogueEnabled: this.get('guest-dialogue').checked === true,
        ownerDialogueEnabled: this.get('owner-dialogue').checked === true,
        proxy: {
          mode: this.get('proxy-mode').value,
          uri:
            this.get('proxy-mode').value === 'explicit' ? this.get('proxy-uri').value.trim() : '',
        },
      };
      for (const id of ['token', 'owner', 'guest', 'proxy-uri'])
        this.get(id).removeAttribute('aria-invalid');
      const error = connectionInputError(input, !!this.value?.configured && !this.networkDisabled);
      this.get('connection-error').dataset.tone = 'error';
      this.get('connection-error').textContent = error ? this.ui.text(error.message) : '';
      if (error) {
        this.get(error.field).setAttribute('aria-invalid', 'true');
        this.get(error.field).focus();
        return;
      }
      if (this.networkDisabled) {
        this.get('connection-error').textContent = this.ui.text(
          'Offline verification: form is valid, but no connection was saved. Use the live Desktop test to connect.',
        );
        this.get('connection-error').dataset.tone = 'warning';
        return;
      }
      return this.action(
        async () => {
          const status = await api.configureTelegram(input);
          this.get('token').value = '';
          this.detailsLoaded = false;
          let saved;
          try {
            saved = await api.telegramConnectionDetails();
          } catch {
            /* report below */
          }
          if (
            !saved ||
            saved.ownerId !== input.ownerId ||
            JSON.stringify(savedGuestIds(saved)) !== JSON.stringify(input.guestIds) ||
            (saved.guestDialogueEnabled === true) !== input.guestDialogueEnabled ||
            (saved.ownerDialogueEnabled === true) !== input.ownerDialogueEnabled ||
            saved.proxy?.mode !== input.proxy.mode ||
            saved.proxy?.uri !== input.proxy.uri
          ) {
            this.connectionDirty = true;
            this.get('guest-status').dataset.tone = 'warning';
            this.get('guest-status').textContent = this.ui.text(
              'Connection written, but saved account details could not be verified. Keep your draft and retry.',
            );
            return status;
          }
          this.get('guest').value = savedGuestIds(saved).join('\n');
          this.showSavedGuests(saved);
          this.connectionDirty = false;
          this.detailsLoaded = true;
          return status;
        },
        undefined,
        true,
      );
    };
    this.get('remove').onclick = () =>
      this.action(async () => {
        const status = await api.disconnectTelegram();
        this.get('token').value = this.get('owner').value = this.get('guest').value = '';
        this.get('guest-status').textContent = '';
        this.get('guest-dialogue').checked = false;
        this.get('owner-dialogue').checked = false;
        this.connectionDirty = false;
        this.get('proxy-mode').value = 'system';
        this.get('proxy-uri').value = '';
        this.get('proxy-uri').disabled = true;
        return status;
      });
    this.commandRows = [];
    this.savedRows = new WeakMap();
    this.commandErrors = new Map();
    this.selectedCommand = 0;
    this.commandsLoading = false;
    this.commandsLoaded = false;
    this.commandsDirty = false;
    this.get('add-command').onclick = () => {
      if (!this.commandsLoaded || this.commandsSaving || this.commandRows.length >= 20) return;
      this.commandsDirty = true;
      this.commandRows.push({ name: '', action: 'reply', access: 'owner', text: '' });
      this.selectedCommand = this.commandRows.length - 1;
      this.renderCommands();
    };
    this.get('save-commands').onclick = async () => {
      if (!this.commandsLoaded || this.commandsSaving) return;
      this.commandsSaving = true;
      this.statusEpoch++;
      this.clearFeedback('commands-result');
      this.get('command-list').inert = true;
      this.get('save-commands').disabled = this.get('add-command').disabled = true;
      try {
        const plan = commandSavePlan(this.commandRows, this.savedRows);
        const saved = await api.saveTelegramCommands(plan.commands);
        this.markMenuPending();
        this.commandErrors.clear();
        let cursor = 0;
        for (const entry of plan.entries) {
          const row = this.commandRows[entry.index];
          const committed = entry.value ? saved[cursor++] : undefined;
          if (committed) this.savedRows.set(row, { ...committed });
          else this.savedRows.delete(row);
          if (entry.error) this.commandErrors.set(row, entry.error);
          else Object.assign(row, committed);
        }
        const invalid = this.commandErrors.size;
        this.commandsDirty = invalid > 0;
        if (invalid) this.selectedCommand = plan.entries.find((entry) => entry.error).index;
        this.setFeedback(
          'commands-result',
          invalid
            ? this.ui.text(
                'Valid commands saved. Invalid drafts were not applied; previously saved versions remain active.',
              ) +
                ' (' +
                invalid +
                ')'
            : this.ui.text('Commands saved.'),
          invalid ? 'warning' : 'success',
        );
        this.renderCommands();
      } catch (error) {
        this.onError(error.message);
      } finally {
        this.commandsSaving = false;
        this.get('command-list').inert = false;
        this.get('save-commands').disabled = false;
        this.get('add-command').disabled = this.commandRows.length >= 20;
      }
    };
    this.get('add-command').disabled = this.get('save-commands').disabled = true;
    this.get('refresh').onclick = () => this.open();
    this.get('test').onclick = () =>
      this.action(() => api.testTelegram(), 'Test notification sent.');
  }
  clearFeedback(name) {
    clearTimeout(this.feedbackTimers.get(name));
    this.feedbackTimers.delete(name);
    this.get(name).textContent = '';
  }
  setFeedback(name, message, tone = 'success') {
    this.clearFeedback(name);
    const element = this.get(name);
    element.dataset.tone = tone;
    element.textContent = message;
    if (tone === 'success') {
      const timer = setTimeout(() => {
        if (this.feedbackTimers.get(name) === timer) this.clearFeedback(name);
      }, 5000);
      this.feedbackTimers.set(name, timer);
    }
  }
  markMenuPending() {
    if (!this.value?.enabled || !['connecting', 'connected', 'waiting'].includes(this.value.phase))
      return;
    // Invalidate the previously rendered synced snapshot immediately, even if
    // the service completes the new sync before the next status read.
    this.value = { ...this.value, menuPhase: 'pending' };
    this.renderMenuStatus('pending');
  }
  renderMenuStatus(phase) {
    const menus = {
      pending: 'Telegram command menu synchronization pending.',
      synced: 'Telegram command menus synchronized.',
      partial:
        'Some command menus could not be updated. Start the bot in Telegram; synchronization will retry.',
      off: '',
    };
    this.get('menu-status').dataset.phase = phase ?? 'off';
    this.get('menu-status').textContent = this.ui.text(menus[phase] ?? '');
  }
  async refreshStatus() {
    if (this.busy || this.commandsSaving || this.statusReading) return;
    this.statusReading = true;
    const epoch = this.statusEpoch;
    try {
      const value = await this.api.telegramStatus();
      if (
        epoch !== this.statusEpoch ||
        this.busy ||
        this.commandsSaving ||
        this.panel.hidden ||
        document.hidden
      )
        return;
      if (JSON.stringify(value) !== JSON.stringify(this.value)) this.show(value);
      if (value.configured && !this.detailsLoaded) await this.loadConnectionDetails();
    } catch {
      // Do not turn a transient local IPC failure into a network failure or a popup.
      // Manual Refresh remains available for explicit diagnostics.
    } finally {
      this.statusReading = false;
    }
  }
  async action(run, success, connection = false) {
    if (this.busy) return;
    this.busy = true;
    this.statusEpoch++;
    this.clearFeedback('test-result');
    for (const id of ['save', 'remove', 'refresh', 'test']) this.get(id).disabled = true;
    try {
      const value = await run();
      this.show(value);
      if (success && value?.phase) this.setFeedback('test-result', this.ui.text(success));
    } catch (error) {
      if (connection) {
        this.get('connection-error').dataset.tone = 'error';
        this.get('connection-error').textContent = this.ui.text(
          'Connection could not be saved. Check bot credentials, proxy and secure storage. The new token has not been saved.',
        );
      } else this.onError(error.message);
    } finally {
      this.busy = false;
      for (const id of ['save', 'refresh']) this.get(id).disabled = false;
      this.get('remove').disabled = this.networkDisabled || !this.value?.configured;
      this.get('test').disabled = this.networkDisabled || this.value?.phase !== 'connected';
    }
  }
  show(value) {
    if (!value || typeof value.phase !== 'string') return;
    if (!value.configured) this.detailsLoaded = false;
    this.value = value;
    this.get('status').dataset.phase = value.phase;
    if (value.phase !== 'connected') this.clearFeedback('test-result');
    if (typeof value.networkDisabled === 'boolean') this.networkDisabled = value.networkDisabled;
    this.get('offline-notice').hidden = !this.networkDisabled;
    this.get('offline-notice').textContent = this.networkDisabled
      ? this.ui.text(
          'OFFLINE TEST MODE — Telegram network is disabled. Use synthetic values only. To connect a real bot, launch the live Desktop test.',
        )
      : '';
    this.get('save').textContent = this.ui.text(
      this.networkDisabled ? 'Validate form (offline)' : 'Save bot connection',
    );
    this.get('credential-status').dataset.saved = String(value.configured);
    this.get('token').placeholder = value.configured ? '••••••••••••••••' : '';
    this.get('credential-status').textContent = this.ui.text(
      value.configured
        ? 'Bot token saved in secure storage. Enter a new token to replace the connection.'
        : 'No bot token saved.',
    );
    const messages = {
      off: value.configured ? 'Telegram is off. Bot connection saved.' : 'Telegram is off.',
      'setup-required': 'Save a bot connection to start Telegram.',
      connecting: 'Connecting to Telegram...',
      connected: 'Telegram is connected.',
      waiting: 'Waiting for Telegram network access.',
      conflict: 'Another application is polling this bot. Stop it and enable Telegram again.',
      failed: 'Telegram connection failed. Check bot credentials and network.',
      stopped: 'Telegram is stopped. Enable the skill again to reconnect.',
    };
    const status = [this.ui.text(messages[value.phase] ?? messages.failed)];
    if (value.phase === 'connected' && value.dialogueReasons) {
      const reasons = {
        'permission-disabled': 'Text dialogue permission is disabled.',
        'fresh-context': 'Disable Fresh Context for owner dialogue.',
        'provider-unsupported': 'Selected provider does not support this dialogue role.',
        'provider-not-ready': 'Selected inference provider is not ready.',
        'chatgpt-consent': 'ChatGPT account or plan permission is unavailable.',
        unavailable: 'Text dialogue is temporarily unavailable.',
      };
      for (const role of ['owner', 'guest']) {
        const reason = value.dialogueReasons[role];
        status.push(this.ui.text(role === 'owner' ? 'Owner dialogue' : 'Guest dialogue') + ': ' +
          this.ui.text(reason === null ? 'Available' : (reasons[reason] ?? reasons.unavailable)));
      }
    }
    this.get('status').textContent = status.join(' ');
    this.renderMenuStatus(value.menuPhase);
    this.get('remove').disabled = this.networkDisabled || !value.configured;
    this.get('test').disabled = this.networkDisabled || value.phase !== 'connected';
  }
  renderCommands() {
    const list = this.get('command-list');
    list.replaceChildren();
    if (this.commandRows.length) {
      this.selectedCommand = Math.min(this.selectedCommand, this.commandRows.length - 1);
      const chooserLabel = document.createElement('label');
      chooserLabel.textContent = this.ui.text('Custom commands');
      chooserLabel.htmlFor = 'telegram-command-select';
      const chooser = document.createElement('select');
      chooser.id = 'telegram-command-select';
      for (const [i, command] of this.commandRows.entries()) {
        const option = document.createElement('option');
        option.value = String(i);
        option.textContent =
          (command.name
            ? '/' + command.name.replace(/^\//, '')
            : this.ui.text('New command') + ' ' + (i + 1)) +
          (this.commandErrors.has(command) ? ' ⚠' : '');
        chooser.append(option);
      }
      chooser.value = String(this.selectedCommand);
      chooser.onchange = () => {
        this.selectedCommand = Number(chooser.value);
        this.renderCommands();
      };
      list.append(chooserLabel, chooser);
      const index = this.selectedCommand;
      const row = this.commandRows[index];
      const card = document.createElement('div');
      card.className = 'settings-card';
      if (this.commandErrors.has(row)) {
        const warning = document.createElement('p');
        warning.setAttribute('role', 'alert');
        warning.className = 'telegram-feedback';
        warning.dataset.tone = 'error';
        warning.textContent = this.ui.text(this.commandErrors.get(row));
        card.append(warning);
      }
      const field = (label, element) => {
        const wrapper = document.createElement('div');
        const title = document.createElement('label');
        element.id = 'telegram-edit-' + label.toLowerCase().replace(/ /g, '-');
        title.htmlFor = element.id;
        if (element.tagName === 'INPUT') element.type = 'text';
        title.textContent = this.ui.text(label);
        wrapper.append(title, element);
        card.append(wrapper);
        return element;
      };
      const name = field('Command name', document.createElement('input'));
      name.value = row.name;
      name.maxLength = 33;
      name.placeholder = 'hello';
      const nameWrapper = name.parentElement;
      const nameField = document.createElement('div');
      nameField.className = 'telegram-command-name-field';
      const prefix = document.createElement('span');
      prefix.textContent = '/';
      prefix.setAttribute('aria-hidden', 'true');
      nameWrapper.append(nameField);
      nameField.append(prefix, name);
      name.setAttribute('data-untranslated', '');
      name.oninput = () => {
        name.value = name.value.replace(/^\/+/, '').slice(0, 32);
        row.name = name.value;
        this.commandsDirty = true;
        chooser.options[index].textContent = row.name
          ? '/' + row.name
          : this.ui.text('New command') + ' ' + (index + 1);
      };
      const select = (label, key, options) => {
        const control = field(label, document.createElement('select'));
        for (const [value, caption] of options) {
          const option = document.createElement('option');
          option.value = value;
          option.textContent = this.ui.text(caption);
          control.append(option);
        }
        control.value = row[key];
        return control;
      };
      const action = select('Command action', 'action', [
        ['reply', 'Text reply'],
        ['ping', 'Connection check'],
        ['status', 'Connection status'],
      ]);
      const access = select('Command access', 'access', [
        ['owner', 'Owner only'],
        ['all', 'Owner and guest'],
      ]);
      access.onchange = () => {
        row.access = access.value;
        this.commandsDirty = true;
      };
      const reply = field('Reply text', document.createElement('textarea'));
      reply.maxLength = 1000;
      reply.value = row.text;
      reply.setAttribute('data-untranslated', '');
      reply.disabled = row.action !== 'reply';
      reply.oninput = () => {
        row.text = reply.value;
        this.commandsDirty = true;
      };
      action.onchange = () => {
        row.action = action.value;
        if (row.action !== 'reply') row.text = reply.value = '';
        reply.disabled = row.action !== 'reply';
        this.commandsDirty = true;
      };
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = this.ui.text('Remove command');
      remove.onclick = () => {
        this.commandErrors.delete(row);
        this.commandRows.splice(index, 1);
        this.commandsDirty = true;
        this.renderCommands();
      };
      card.append(remove);
      list.append(card);
    }
    this.get('add-command').disabled = this.commandRows.length >= 20;
    this.get('save-commands').disabled = false;
  }
  showSavedGuests(saved) {
    const feedback = this.get('guest-status');
    feedback.dataset.tone = 'success';
    feedback.textContent =
      this.ui.text('Saved guest accounts:') + ' ' + savedGuestIds(saved).length;
  }
  async loadConnectionDetails() {
    if (
      this.connectionDirty ||
      this.busy ||
      this.detailsReading ||
      !this.value?.configured ||
      this.networkDisabled
    )
      return;
    this.detailsReading = true;
    const epoch = this.statusEpoch;
    try {
      const saved = await this.api.telegramConnectionDetails();
      if (
        saved &&
        epoch === this.statusEpoch &&
        this.value?.configured &&
        !this.connectionDirty &&
        !this.busy
      ) {
        this.get('owner').value = saved.ownerId;
        this.get('guest').value = savedGuestIds(saved).join('\n');
        this.showSavedGuests(saved);
        this.get('guest-dialogue').checked = saved.guestDialogueEnabled === true;
        this.get('owner-dialogue').checked = saved.ownerDialogueEnabled === true;
        this.get('proxy-mode').value = saved.proxy.mode;
        this.get('proxy-uri').value = saved.proxy.uri;
        this.get('proxy-uri').disabled = saved.proxy.mode !== 'explicit';
        this.detailsLoaded = true;
      }
    } catch {
      /* Never expose decrypted credentials or overwrite a draft. */
    } finally {
      this.detailsReading = false;
    }
  }
  async open() {
    await this.action(() => this.api.telegramStatus());
    await this.loadConnectionDetails();
    if (this.commandsDirty || this.commandsSaving || this.commandsLoading) return;
    this.commandsLoading = true;
    try {
      const rows = await this.api.telegramCommands();
      if (this.commandsDirty || this.commandsSaving) return;
      this.commandRows = rows.map((row) => ({ ...row }));
      this.savedRows = new WeakMap(this.commandRows.map((row) => [row, { ...row }]));
      this.commandErrors.clear();
      this.commandsLoaded = true;
      this.renderCommands();
    } catch (error) {
      this.onError(error.message);
    } finally {
      this.commandsLoading = false;
    }
  }
}
