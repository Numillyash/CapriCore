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
        <label for="telegram-proxy-mode">Proxy mode</label>
        <select id="telegram-proxy-mode"><option value="system">System proxy</option><option value="direct">Direct connection</option><option value="explicit">Manual proxy</option></select>
        <label for="telegram-proxy-uri">Proxy URL (HTTP, HTTPS or SOCKS5)</label>
        <input id="telegram-proxy-uri" type="text" placeholder="http://127.0.0.1:8080" maxlength="256" autocomplete="off" data-untranslated disabled>
        <p>Use a trusted proxy without credentials. Proxy settings apply only to Telegram.</p>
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
        <p>Custom commands can reply with text or invoke a supported built-in command. They cannot run programs or tools.</p>
        <div id="telegram-command-list"></div>
        <div class="settings-actions"><button id="telegram-add-command" type="button">Add command</button><button id="telegram-save-commands" type="button">Save commands</button></div>
        <p>Preview: connection and commands only. Guest accounts cannot access owner conversation, memory, files or computer controls.</p>
        <p>Stop other polling applications using this bot before enabling Telegram.</p>
      </div></div>`;
    document.getElementById('companion').append(this.panel);
    this.get = (name) => this.panel.querySelector('#telegram-' + name);
    this.get('proxy-mode').onchange = () => { this.get('proxy-uri').disabled = this.get('proxy-mode').value !== 'explicit'; };
    this.get('save').onclick = () => this.action(() => {
      const input = {
        token: this.get('token').value.trim(),
        ownerId: this.get('owner').value.trim(),
        guestId: this.get('guest').value.trim(),
        proxy: { mode: this.get('proxy-mode').value, uri: this.get('proxy-mode').value === 'explicit' ? this.get('proxy-uri').value.trim() : '' },
      };
      this.get('token').value = '';
      return api.configureTelegram(input);
    });
    this.get('remove').onclick = () => this.action(async () => {
      const status = await api.disconnectTelegram();
      this.get('token').value = this.get('owner').value = this.get('guest').value = '';
      return status;
    });
    this.commandRows = [];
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
      this.get('command-list').inert = true;
      this.get('save-commands').disabled = this.get('add-command').disabled = true;
      try {
        this.commandRows = await api.saveTelegramCommands(this.commandRows.map(row=>({...row, name:row.name.trim().replace(/^\//,'')})));
        this.commandsDirty = false;
        this.renderCommands();
      } catch (error) { this.onError(error.message); }
      finally {
        this.commandsSaving = false;
        this.get('command-list').inert = false;
        this.get('save-commands').disabled = false;
        this.get('add-command').disabled = this.commandRows.length >= 20;
      }
    };
    this.get('add-command').disabled = this.get('save-commands').disabled = true;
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
        option.textContent = command.name ? '/' + command.name.replace(/^\//, '') : this.ui.text('New command') + ' ' + (i + 1);
        chooser.append(option);
      }
      chooser.value = String(this.selectedCommand);
      chooser.onchange = () => { this.selectedCommand = Number(chooser.value); this.renderCommands(); };
      list.append(chooserLabel, chooser);
      const index = this.selectedCommand;
      const row = this.commandRows[index];
      const card = document.createElement('div');
      card.className = 'settings-card';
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
      name.placeholder = '/hello';
      name.setAttribute('data-untranslated', '');
      name.oninput = () => { row.name = name.value; this.commandsDirty = true; chooser.options[index].textContent = row.name ? '/' + row.name.replace(/^\//, '') : this.ui.text('New command') + ' ' + (index + 1); };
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
      const action = select('Command action', 'action', [['reply','Text reply'],['ping','Connection check'],['status','Connection status']]);
      const access = select('Command access', 'access', [['owner','Owner only'],['all','Owner and guest']]);
      access.onchange = () => { row.access = access.value; this.commandsDirty = true; };
      const reply = field('Reply text', document.createElement('textarea'));
      reply.maxLength = 1000;
      reply.value = row.text;
      reply.setAttribute('data-untranslated', '');
      reply.disabled = row.action !== 'reply';
      reply.oninput = () => { row.text = reply.value; this.commandsDirty = true; };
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
  async open() {
    await this.action(() => this.api.telegramStatus());
    if (this.commandsDirty || this.commandsSaving || this.commandsLoading) return;
    this.commandsLoading = true;
    try {
      const rows = await this.api.telegramCommands();
      if (this.commandsDirty || this.commandsSaving) return;
      this.commandRows = rows;
      this.commandsLoaded = true;
      this.renderCommands();
    } catch (error) { this.onError(error.message); }
    finally { this.commandsLoading = false; }
  }
}
