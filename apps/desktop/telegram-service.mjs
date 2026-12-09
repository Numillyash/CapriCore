// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, lstatSync, readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { noLinks } from '../../packages/installer/src/policy.mjs';
import { writeJsonAtomic } from './storage.mjs';
import { positiveId, validConfiguration, roleFor, commandReply, validCustomCommands, proxyOptions, menuCommands, nativeClockReply } from '../../packages/skills/src/telegram/commands.mjs';

class TelegramError extends Error {
  constructor(code, retryAfter) {
    super('Telegram request failed.');
    this.code = code;
    this.retryAfter = retryAfter;
  }
}
function readRecord(file, maximum = 8192) {
  noLinks(file);
  if (!existsSync(file)) return null;
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > maximum) throw new Error('Invalid Telegram state.');
  return JSON.parse(readFileSync(file, 'utf8'));
}
async function boundedJson(response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Invalid Telegram response.');
  const parts = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 512 * 1024) throw new Error('Telegram response exceeds limit.');
      parts.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** Main-process transport; only explicitly registered owner command adapters can execute native actions. */
export class TelegramService {
  constructor({ root, storage, enabled, fetchImpl, applyProxy = async (options) => { if (options.mode !== 'system') throw Error('Proxy transport unavailable.'); }, now = Date.now, wait = sleep, clocksEnabled = () => false, executeClock = async () => { throw Error('Clock unavailable.'); } }) {
    Object.assign(this, { storage, enabled, fetchImpl, applyProxy, now, wait, clocksEnabled, executeClock });
    this.file = path.join(root, 'data/secrets/telegram.json');
    this.cursorRoot = path.join(root, 'data/desktop/telegram');
    this.commandsFile = path.join(this.cursorRoot, 'commands.json');
    this.phase = 'off';
    this.sendFailures = 0;
    this.menuPhase = 'off';
    this.menuRevision = 0;
    this.closed = false;
  }
  snapshot() {
    return {
      configured: existsSync(this.file),
      enabled: !this.closed && this.enabled(),
      phase: this.closed || !this.enabled() ? 'off' : this.phase,
      sendFailures: this.sendFailures,
      menuPhase: this.closed || !this.enabled() ? 'off' : this.menuPhase,
    };
  }
  listCommands() {
    const record = readRecord(this.commandsFile, 160000);
    if (!record) return [];
    if (record.schemaVersion !== 1 || !validCustomCommands(record.commands))
      throw new Error('Invalid Telegram commands.');
    return record.commands;
  }
  saveCommands(commands) {
    if (this.closed || !validCustomCommands(commands)) throw new Error('Invalid Telegram commands.');
    noLinks(this.commandsFile);
    writeJsonAtomic(this.commandsFile, { schemaVersion: 1, commands });
    this.invalidateMenu();
    return this.listCommands();
  }
  invalidateMenu() {
    this.menuRevision++;
    if (this.activeConfig) this.menuPhase = 'pending';
  }
  async request(token, method, body, signal) {
    // All call sites below use fixed methods and trusted local recipient bindings.
    if (!['getMe', 'getWebhookInfo', 'getUpdates', 'sendMessage', 'setMyCommands', 'deleteMyCommands'].includes(method))
      throw new Error('Unsupported Telegram operation.');
    const deadline = AbortSignal.timeout(method === 'getUpdates' ? 35000 : 15000);
    try {
      const response = await this.fetchImpl('https://api.telegram.org/bot' + token + '/' + method, {
        method: 'POST',
        redirect: 'error',
        credentials: 'omit',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      });
      const value = await boundedJson(response);
      if (!response.ok || value.ok !== true)
        throw new TelegramError(Number(value.error_code) || response.status, value.parameters?.retry_after);
      return value.result;
    } catch (error) {
      // Never pass fetch errors, URLs, response content, or credentials to IPC/logs.
      if (error instanceof TelegramError) throw error;
      throw new Error('Telegram connection failed.');
    }
  }
  async syncMenus(config, signal, cache) {
    const revision = this.menuRevision;
    const commands = this.listCommands();
    const clocksEnabled = this.clocksEnabled();
    const results = await Promise.all(['owner','guest'].filter(role => role === 'owner' || config.guestId).map(async role => {
      const id = role === 'owner' ? config.ownerId : config.guestId;
      const desired = menuCommands(commands, role, clocksEnabled);
      const key = JSON.stringify(desired);
      const previous = cache.get(id);
      if (previous?.key === key && previous.ok) return true;
      if (previous?.key === key && previous.retryAt > this.now()) return false;
      try {
        signal.throwIfAborted();
        const result = await this.request(config.token, 'setMyCommands', {
          scope: { type: 'chat', chat_id: id }, commands: desired,
        }, signal);
        if (result !== true) throw new Error('Telegram menu not confirmed.');
        cache.set(id, {key,ok:true});
        return true;
      } catch (error) {
        const retryAfter = error instanceof TelegramError && error.code === 429 && Number.isFinite(error.retryAfter)
          ? Math.max(60, error.retryAfter) : 60;
        cache.set(id, {key,ok:false,retryAt:this.now()+retryAfter*1000});
        return false;
      }
    }));
    if (!signal.aborted && revision === this.menuRevision && clocksEnabled === this.clocksEnabled())
      this.menuPhase = results.every(Boolean) ? 'synced' : 'partial';
  }
  async clearMenus(previous, next, signal) {
    if (!previous) return;
    const sameBot = next && previous.token === next.token;
    const ids = [previous.ownerId, previous.guestId].filter(Boolean).filter(id =>
      !sameBot || (id === previous.ownerId ? id !== next.ownerId : id !== next.guestId));
    if (!ids.length) return;
    try {
      await this.applyProxy(proxyOptions(previous.proxy ?? {mode:'system',uri:''}));
      await Promise.all(ids.map(id => this.request(previous.token,'deleteMyCommands',{
        scope:{type:'chat',chat_id:id},
      },signal).catch(()=>{})));
    } catch { /* Revocation remains effective locally, even if remote menu cleanup fails. */ }
  }
  async identity(config, signal) {
    await this.applyProxy(proxyOptions(config.proxy ?? {mode:'system',uri:''}));
    signal.throwIfAborted();
    const me = await this.request(config.token, 'getMe', {}, signal);
    const botId = String(me?.id);
    if (!positiveId(botId) || me?.is_bot !== true || botId !== config.token.split(':')[0])
      throw new Error('Invalid Telegram bot identity.');
    const hook = await this.request(config.token, 'getWebhookInfo', {}, signal);
    if (typeof hook?.url !== 'string' || hook.url) throw new Error('Use a dedicated bot without a webhook.');
    return botId;
  }
  async readConfig() {
    const record = readRecord(this.file);
    if (!record) return null;
    if (record.schemaVersion !== 1 || typeof record.ciphertext !== 'string' || !(await this.storage.available()))
      throw new Error('Secure Telegram storage unavailable.');
    const decoded = await this.storage.decrypt(Buffer.from(record.ciphertext, 'base64'));
    const config = JSON.parse(typeof decoded === 'string' ? decoded : decoded?.result);
    if (!validConfiguration(config)) throw new Error('Invalid Telegram configuration.');
    return config;
  }
  async configure(config, { signal } = {}) {
    if (this.closed || this.edit || !validConfiguration(config)) throw new Error('Invalid or busy Telegram configuration.');
    const edit = this.edit = new AbortController();
    const effective = signal ? AbortSignal.any([signal, edit.signal]) : edit.signal;
    let committed = false;
    try {
      await this.stop();
      const previous = await this.readConfig().catch(()=>null);
      if (!(await this.storage.available())) throw new Error('Secure storage unavailable.');
      effective.throwIfAborted();
      await this.identity(config, effective);
      effective.throwIfAborted();
      const encrypted = await this.storage.encrypt(JSON.stringify(config));
      effective.throwIfAborted();
      noLinks(this.file);
      writeJsonAtomic(this.file, { schemaVersion: 1, ciphertext: Buffer.from(encrypted).toString('base64') });
      committed = true;
      this.phase = 'stopped';
      await this.clearMenus(previous, config, effective);
    } catch {
      // Preserve previous saved config on failure, but leave polling stopped.
      this.phase = 'failed';
      throw new Error('Telegram connection could not be saved. Check token, proxy, webhook and secure storage.');
    } finally {
      if (this.edit === edit) this.edit = null;
    }
    if (committed && this.enabled() && !this.closed) await this.start();
    return this.snapshot();
  }
  async disconnect() {
    if (this.edit || this.closed) throw new Error('Telegram configuration is busy.');
    const edit = this.edit = new AbortController();
    try {
      await this.stop();
      const previous = await this.readConfig().catch(()=>null);
      await this.clearMenus(previous, null, edit.signal);
      noLinks(this.file);
      if (existsSync(this.file)) unlinkSync(this.file);
      this.phase = 'setup-required';
      return this.snapshot();
    } finally {
      if (this.edit === edit) this.edit = null;
    }
  }
  async start() {
    if (this.closed || !this.enabled() || this.edit) return this.snapshot();
    if (this.task && this.controller?.signal.aborted) await this.task;
    if (this.task || this.closed || !this.enabled() || this.edit) return this.snapshot();
    if (!existsSync(this.file)) { this.phase = 'setup-required'; return this.snapshot(); }
    const controller = this.controller = new AbortController();
    this.phase = 'connecting';
    this.menuPhase = 'pending';
    this.task = this.run(controller.signal).catch(() => {
      if (!controller.signal.aborted) this.phase = 'failed';
    }).finally(() => {
      this.activeConfig = null;
      if (this.controller === controller) this.controller = null;
      this.task = null;
    });
    return this.snapshot();
  }
  async stop() {
    this.controller?.abort();
    if (this.task) await this.task;
    this.phase = 'stopped';
    this.menuPhase = 'off';
    return this.snapshot();
  }
  async close() {
    this.closed = true;
    this.edit?.abort();
    await this.stop();
  }
  cursor(botId) {
    const file = path.join(this.cursorRoot, botId + '.json');
    const record = readRecord(file);
    if (record && (record.schemaVersion !== 1 || record.botId !== botId ||
      !Number.isSafeInteger(record.offset) || record.offset < 0))
      throw new Error('Invalid Telegram cursor.');
    let offset = record?.offset ?? 0;
    return {
      get offset() { return offset; },
      advance(next) {
        noLinks(file);
        writeJsonAtomic(file, { schemaVersion: 1, botId, offset: next });
        offset = next;
      },
    };
  }
  async send(config, role, text, signal) {
    signal.throwIfAborted();
    if (!this.enabled() || this.closed) throw new Error('Telegram disabled.');
    const id = role === 'owner' ? config.ownerId : role === 'guest' ? config.guestId : '';
    if (!positiveId(id) || typeof text !== 'string' || text.length > 2000) throw new Error('Invalid Telegram message.');
    const receipt = await this.request(config.token, 'sendMessage', {
      chat_id: id, text, link_preview_options: { is_disabled: true },
    }, signal);
    if (!Number.isSafeInteger(receipt?.message_id) || String(receipt?.chat?.id) !== id)
      throw new Error('Telegram delivery not confirmed.');
  }
  async test(_input, { signal } = {}) {
    const controller = this.controller;
    const config = this.activeConfig;
    if (!controller || !config || this.phase !== 'connected' || !this.enabled() || this.closed)
      throw new Error('Enable Telegram and wait for connection first.');
    const now = this.now();
    if (this.testAt !== undefined && now - this.testAt < 5000) throw new Error('Wait before sending another test.');
    this.testAt = now;
    try {
      await this.send(config, 'owner', 'CapriCore Telegram: test notification.',
        signal ? AbortSignal.any([signal, controller.signal]) : controller.signal);
    } catch {
      this.sendFailures++;
      throw new Error('Telegram test delivery was not confirmed. It will not be automatically repeated.');
    }
    return this.snapshot();
  }
  async run(signal) {
    const config = await this.readConfig();
    if (!config) { this.phase = 'setup-required'; return; }
    signal.throwIfAborted();
    const botId = await this.identity(config, signal);
    signal.throwIfAborted();
    const cursor = this.cursor(botId);
    // Drop messages dated at or before this startup second, even on first pairing.
    const since = Math.floor(this.now() / 1000);
    this.activeConfig = config;
    this.phase = 'connected';
    const menuCache = new Map();
    while (!signal.aborted && this.enabled() && !this.closed) {
      await this.syncMenus(config, signal, menuCache);
      if (signal.aborted || !this.enabled() || this.closed) return;
      let updates;
      try {
        updates = await this.request(config.token, 'getUpdates', {
          offset: cursor.offset, limit: 10, timeout: 20, allowed_updates: ['message'],
        }, signal);
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof TelegramError && [401, 403, 409].includes(error.code)) {
          this.phase = error.code === 409 ? 'conflict' : 'failed';
          return;
        }
        let delay = 5000;
        if (error instanceof TelegramError && error.code === 429) {
          if (!Number.isFinite(error.retryAfter) || error.retryAfter < 0 || error.retryAfter > 3600) {
            this.phase = 'failed'; return;
          }
          delay = Math.max(1000, error.retryAfter * 1000);
        }
        this.phase = 'waiting';
        await this.wait(delay, undefined, { signal }).catch(() => {});
        continue;
      }
      if (!Array.isArray(updates) || updates.length > 10) throw new Error('Invalid Telegram updates.');
      this.phase = 'connected';
      for (const update of updates) {
        if (signal.aborted || !this.enabled() || this.closed) return;
        if (!Number.isSafeInteger(update.update_id) || update.update_id < cursor.offset ||
            update.update_id >= Number.MAX_SAFE_INTEGER) continue;
        // Durable at-most-once cursor. No replay if a response was uncertain.
        cursor.advance(update.update_id + 1);
        const role = roleFor(update.message, config, since);
        if (!role) continue;
        try {
          const lang = update.message.from.language_code;
          const clocksEnabled = this.clocksEnabled();
          const text = await nativeClockReply(update.message.text, {
            role, lang, enabled: clocksEnabled,
            execute: this.executeClock,
            requestId: 'telegram:' + botId + ':' + update.update_id,
            signal,
          }) ?? commandReply(update.message.text, role, lang, this.listCommands(), clocksEnabled);
          await this.send(config, role, text, signal);
        } catch (error) {
          this.sendFailures++;
          if (signal.aborted) return;
          if (error instanceof TelegramError && error.code === 401) { this.phase = 'failed'; return; }
        }
      }
    }
  }
}
