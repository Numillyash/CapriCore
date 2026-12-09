// SPDX-License-Identifier: GPL-3.0-only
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
        <p>Use a dedicated Telegram bot. Only explicitly allowed private accounts can connect.</p>
        <label for="telegram-token">Bot token</label>
        <input id="telegram-token" type="password" maxlength="160" autocomplete="off" spellcheck="false" data-untranslated>
        <label for="telegram-owner">Owner Telegram user ID</label>
        <input id="telegram-owner" type="text" inputmode="numeric" maxlength="16" autocomplete="off" data-untranslated>
        <label for="telegram-guest">Guest Telegram user ID (optional)</label>
        <input id="telegram-guest" type="text" inputmode="numeric" maxlength="16" autocomplete="off" data-untranslated>
        <p>Credentials are stored using secure system storage. To change the connection, enter the token and both account IDs again.</p>
        <div class="settings-actions">
          <button id="telegram-save" type="button">Save bot connection</button>
          <button id="telegram-remove" type="button">Remove bot connection</button>
        </div>
        <p id="telegram-status" role="status"></p>
        <div class="settings-actions">
          <button id="telegram-refresh" type="button">Refresh status</button>
          <button id="telegram-test" type="button">Send test notification</button>
        </div>
      </div><div class="settings-card">
        <h3>Telegram commands</h3>
        <p>/start, /help, /ping, /status</p>
        <p>Preview: connection and commands only. Guest accounts cannot access owner conversation, memory, files or computer controls.</p>
        <p>Stop other polling applications using this bot before enabling Telegram.</p>
      </div></div>`;
    document.getElementById('companion').append(this.panel);
    this.get = (name) => this.panel.querySelector('#telegram-' + name);
    this.get('save').onclick = () => this.action(() => {
      const input = {
        token: this.get('token').value.trim(),
        ownerId: this.get('owner').value.trim(),
        guestId: this.get('guest').value.trim(),
      };
      this.get('token').value = '';
      return api.configureTelegram(input);
    });
    this.get('remove').onclick = () => this.action(async () => {
      const status = await api.disconnectTelegram();
      this.get('token').value = this.get('owner').value = this.get('guest').value = '';
      return status;
    });
    this.get('refresh').onclick = () => this.open();
    this.get('test').onclick = () => this.action(() => api.testTelegram(), 'Test notification sent.');
  }
  async action(run, success) {
    if (this.busy) return;
    this.busy = true;
    for (const id of ['save', 'remove', 'refresh', 'test']) this.get(id).disabled = true;
    try {
      const value = await run();
      this.show(value);
      if (success && value?.phase) this.get('status').textContent = this.ui.text(success);
    }
    catch (error) { this.onError(error.message); }
    finally {
      this.busy = false;
      for (const id of ['save', 'refresh']) this.get(id).disabled = false;
      this.get('remove').disabled = !this.value?.configured;
      this.get('test').disabled = this.value?.phase !== 'connected';
    }
  }
  show(value) {
    if (!value || typeof value.phase !== 'string') return;
    this.value = value;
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
    this.get('status').textContent = this.ui.text(messages[value.phase] ?? messages.failed);
    this.get('remove').disabled = !value.configured;
    this.get('test').disabled = value.phase !== 'connected';
  }
  open() { return this.action(() => this.api.telegramStatus()); }
}
