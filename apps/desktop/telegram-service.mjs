// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, lstatSync, readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { noLinks } from '../../packages/installer/src/policy.mjs';
import { writeJsonAtomic } from './storage.mjs';
import {
  positiveId,
  guestIds,
  dialoguePermission,
  MAX_TELEGRAM_GUESTS,
  RESPONSE_CHOICES,
  responsePreferences,
  validConfiguration,
  roleFor,
  commandReply,
  validCustomCommands,
  proxyOptions,
  menuCommands,
  nativeClockReply,
  NOTIFICATION_COMMAND_NAMES,
  MEMORY_COMMAND_NAMES,
  MENU_ROUTES,
  inlineMenu,
  callbackRole,
  commandPrompt,
} from '../../packages/skills/src/telegram/commands.mjs';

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

export const MAX_WAITING_PER_ACCOUNT = 4;
// Bound startup draining so a flooded bot cannot keep initialization busy forever.
const MAX_STARTUP_BACKLOG_BATCHES = 100;
export const MAX_ACTIVE_UPDATE_ACCOUNTS = 4;
export const MAX_PENDING_UPDATES = 40;

/** One running inbound handler per account, bounded globally. The poller
 * reserves capacity for an entire batch before fetching, so it never drops
 * a command merely because a different account is slow.
 */
export function createUpdateDispatcher(signal, onError = () => {}) {
  const waiting = [], active = new Map();
  let closed = false, wake;
  const notify = () => {
    const resolve = wake;
    wake = undefined;
    resolve?.();
  };
  const size = () => waiting.length + active.size;
  function close() {
    closed = true;
    waiting.length = 0;
    signal.removeEventListener('abort', close);
    notify();
  }
  function kick() {
    while (!closed && !signal.aborted && active.size < MAX_ACTIVE_UPDATE_ACCOUNTS) {
      const index = waiting.findIndex((job) => !active.has(job.account));
      if (index < 0) break;
      const [{ account, run }] = waiting.splice(index, 1);
      const task = Promise.resolve()
        .then(() => {
          if (!closed && !signal.aborted) return run();
        })
        .catch((error) => {
          try { onError(error); } catch { /* No private diagnostics. */ }
        })
        .finally(() => {
          active.delete(account);
          kick();
          notify();
        });
      active.set(account, task);
    }
  }
  if (signal.aborted) close();
  else signal.addEventListener('abort', close, { once: true });
  return {
    get size() { return size(); },
    async waitForRoom(count) {
      if (!Number.isSafeInteger(count) || count < 1 || count > MAX_PENDING_UPDATES)
        throw Error('Invalid update capacity.');
      while (!closed && size() + count > MAX_PENDING_UPDATES)
        await new Promise((resolve) => { wake = resolve; });
    },
    submit(account, run) {
      if (closed || signal.aborted) return false;
      if (!positiveId(account) || typeof run !== 'function' || size() >= MAX_PENDING_UPDATES)
        throw Error('Invalid or full update dispatcher.');
      waiting.push({ account, run });
      kick();
      return true;
    },
    close,
    async drain() {
      while (active.size) await Promise.all([...active.values()]);
    },
  };
}

/** One shared inference slot, four waiting requests per authorized account.
 * No disk replay, no cross-account status, no execution before admission receipt.
 * The injected adapter must honour the run AbortSignal and native permissions.
 */
export function createDialogueQueue(run, onError = () => {}, clock = () => performance.now()) {
  const waiting = [];
  const accountOf = (job) => job?.account ?? job?.role;
  let active = null,
    task = null,
    closed = false;
  function kick() {
    if (closed || active || !waiting[0]?.ready) return;
    const job = waiting.shift();
    active = job;
    job.startedAt = clock();
    job.queueWaitMs = Math.max(0, Math.round(job.startedAt - job.enqueuedAt));
    task = Promise.resolve()
      .then(() => run(job))
      .catch(() => {
        try {
          onError();
        } catch {
          /* No content or exception details in diagnostics. */
        }
      })
      .finally(() => {
        active = null;
        task = null;
        kick();
      });
  }
  return {
    submit(job) {
      if (closed) return 'closed';
      if (
        !['owner', 'guest'].includes(job.role) ||
        typeof job.id !== 'string' ||
        !/^telegram:\d{1,16}:\d{1,16}$/u.test(job.id) ||
        (job.account !== undefined && !positiveId(job.account)) ||
        typeof job.text !== 'string' ||
        !job.text.trim() ||
        job.text.length > 2000
      )
        throw Error('Invalid dialogue request.');
      if (active?.id === job.id || waiting.some((row) => row.id === job.id)) return 'duplicate';
      if (
        waiting.length >= (MAX_TELEGRAM_GUESTS + 1) * MAX_WAITING_PER_ACCOUNT ||
        waiting.filter((row) => accountOf(row) === accountOf(job)).length >= MAX_WAITING_PER_ACCOUNT
      )
        return 'full';
      const state = active || waiting.length ? 'queued' : 'accepted';
      waiting.push({ ...job, ready: false, enqueuedAt: clock() });
      return state;
    },
    release(id, receipt) {
      const job = waiting.find((row) => row.id === id);
      if (job) {
        job.ready = true;
        job.receipt = receipt;
      }
      kick();
    },
    discard(id) {
      const index = waiting.findIndex((row) => row.id === id);
      if (index >= 0) waiting.splice(index, 1);
      kick();
    },
    status(account) {
      const queuedCount = waiting.filter((row) => accountOf(row) === account).length;
      return {
        active: !!active && accountOf(active) === account,
        queued: queuedCount > 0,
        queuedCount,
      };
    },
    diagnostics() {
      return {
        waiting: waiting.length,
        active: !!active,
        activeElapsedMs: active ? Math.max(0, Math.round(clock() - active.startedAt)) : null,
        activeQueueWaitMs: active?.queueWaitMs ?? null,
      };
    },
    cancel(account, onCancel = () => {}) {
      const index = waiting.findIndex((row) => accountOf(row) === account);
      if (index < 0) return false;
      const [job] = waiting.splice(index, 1);
      onCancel(job);
      kick();
      return true;
    },
    close() {
      if (closed) return [];
      closed = true;
      // Only confirmed, nonterminal receipts; never carry prompt text across
      // transport epochs or replay an accepted job.
      const receipts = [active, ...waiting]
        .filter(
          (job) =>
            job && !job.terminalDelivered && Number.isSafeInteger(job.receipt) && job.receipt > 0,
        )
        .map((job) => ({ account: accountOf(job), role: job.role, receipt: job.receipt }));
      waiting.length = 0;
      return receipts;
    },
    async drain() {
      while (task) await task;
    },
  };
}

function dialogueChunks(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 32000)
    throw Error('Invalid dialogue response.');
  const chunks = [];
  let rest = text.trim();
  while (rest.length) {
    if (rest.length <= 2000) {
      chunks.push(rest);
      break;
    }
    let cut = rest.lastIndexOf('\n', 2000);
    if (cut < 1000) cut = rest.lastIndexOf(' ', 2000);
    if (cut < 1000) cut = 2000;
    if (/[\uD800-\uDBFF]/u.test(rest[cut - 1])) cut--;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  return chunks;
}

// Each guest is projected onto its own immutable recipient binding. Only the
// validated host configuration is used to create these projections.
function accountConfigs(config) {
  const { guestIds: _ids, guestId: _legacy, ...shared } = config;
  return new Map([
    [config.ownerId, config],
    ...guestIds(config).map((id) => [id, { ...shared, guestId: id }]),
  ]);
}
function accountId(config, role) {
  return role === 'owner' ? config.ownerId : config.guestId;
}

/** Main-process transport; only explicitly registered owner command adapters can execute native actions. */
export class TelegramService {
  constructor({
    root,
    storage,
    enabled,
    fetchImpl,
    applyProxy = async (options) => {
      if (options.mode !== 'system') throw Error('Proxy transport unavailable.');
    },
    now = Date.now,
    wait = sleep,
    clocksEnabled = () => false,
    executeClock = async () => {
      throw Error('Clock unavailable.');
    },
    memoryEnabled = () => false,
    executeMemory = async () => {
      throw Error('Memory unavailable.');
    },
    dialogueAllowed = () => false,
    dialogueDenialReason = () => 'unavailable',
    executeDialogue = null,
    resetDialogue = null,
    onDialogueClosed = () => {},
  }) {
    Object.assign(this, {
      storage,
      enabled,
      fetchImpl,
      applyProxy,
      now,
      wait,
      clocksEnabled,
      executeClock,
      memoryEnabled,
      executeMemory,
      dialogueAllowed,
      dialogueDenialReason,
      executeDialogue,
      resetDialogue,
      onDialogueClosed,
    });
    this.file = path.join(root, 'data/secrets/telegram.json');
    this.cursorRoot = path.join(root, 'data/desktop/telegram');
    this.commandsFile = path.join(this.cursorRoot, 'commands.json');
    this.notificationsFile = path.join(this.cursorRoot, 'notifications.json');
    this.memoryAccessFile = path.join(this.cursorRoot, 'memory-access.json');
    this.languageFile = path.join(this.cursorRoot, 'languages.json');
    this.phase = 'off';
    this.sendFailures = 0;
    this.lastDialogueTiming = null;
    this.menuPhase = 'off';
    this.menuRevision = 0;
    this.connectionStage = 'idle';
    this.menuRoles = { owner: 'off', guest: 'off' };
    this.openMenus = new Map();
    this.pendingInputs = new Map();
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
  diagnostics() {
    return {
      connectionStage: this.connectionStage,
      menuRoles: { ...this.menuRoles },
      ...(this.dialogueQueue
        ? {
            dialogue: {
              ...this.dialogueQueue.diagnostics(),
              last: this.lastDialogueTiming ? { ...this.lastDialogueTiming } : null,
            },
          }
        : {}),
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
    if (this.closed || !validCustomCommands(commands))
      throw new Error('Invalid Telegram commands.');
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
    if (
      ![
        'getMe',
        'getWebhookInfo',
        'getUpdates',
        'sendMessage',
        'setMyCommands',
        'deleteMyCommands',
        'editMessageText',
        'editMessageReplyMarkup',
        'answerCallbackQuery',
        'deleteMessage',
      ].includes(method)
    )
      throw new Error('Unsupported Telegram operation.');
    // Respect explicit Bot API backoff across outbound workers, including
    // menu/notification sends. Never retry an already attempted mutation.
    const outbound = !['getMe', 'getWebhookInfo', 'getUpdates'].includes(method);
    const binding = outbound ? createHash('sha256').update(token).digest('hex') : null;
    try {
      signal?.throwIfAborted();
      while (outbound && this.outboundCooldown?.binding === binding) {
        const remaining = this.outboundCooldown.until - performance.now();
        if (remaining <= 0) break;
        await sleep(Math.ceil(remaining), undefined, { signal });
        signal?.throwIfAborted();
      }
      const deadline = AbortSignal.timeout(method === 'getUpdates' ? 35000 : 15000);
      const response = await this.fetchImpl('https://api.telegram.org/bot' + token + '/' + method, {
        method: 'POST',
        redirect: 'error',
        credentials: 'omit',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      });
      const value = await boundedJson(response);
      if (!response.ok || value.ok !== true) {
        const code = Number(value.error_code) || response.status;
        const retryAfter = value.parameters?.retry_after;
        if (outbound && code === 429) {
          const delay = Number.isFinite(retryAfter) && retryAfter >= 0 && retryAfter <= 3600
            ? Math.max(1000, retryAfter * 1000) : 5000;
          const until = performance.now() + delay;
          this.outboundCooldown = {
            binding,
            until: Math.max(until, this.outboundCooldown?.binding === binding
              ? this.outboundCooldown.until : 0),
          };
        }
        throw new TelegramError(code, retryAfter);
      }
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
    const memoryEnabled = this.memoryEnabled();
    const states = new Map();
    const results = await Promise.all(
      [...accountConfigs(config)].map(async ([id, scoped]) => {
        const role = id === config.ownerId ? 'owner' : 'guest';
        const setStatus = (state) => {
          states.set(id, state);
          if (role === 'owner') this.menuRoles.owner = state;
        };
        const desired = menuCommands(
          commands,
          role,
          clocksEnabled,
          memoryEnabled,
          this.language(scoped, role),
          this.newConversationEnabled(role),
        );
        const key = JSON.stringify(desired);
        const previous = cache.get(id);
        if (previous?.key === key && previous.ok) {
          setStatus('synced');
          return true;
        }
        if (previous?.key === key && previous.retryAt > this.now()) {
          setStatus(previous.status ?? 'retry');
          return false;
        }
        setStatus('pending');
        try {
          signal.throwIfAborted();
          const result = await this.request(
            config.token,
            'setMyCommands',
            {
              scope: { type: 'chat', chat_id: id },
              commands: desired,
            },
            signal,
          );
          if (result !== true) throw new Error('Telegram menu not confirmed.');
          cache.set(id, { key, ok: true });
          setStatus('synced');
          return true;
        } catch (error) {
          const retryAfter =
            error instanceof TelegramError &&
            error.code === 429 &&
            Number.isFinite(error.retryAfter)
              ? Math.max(60, error.retryAfter)
              : 60;
          const status =
            error instanceof TelegramError && error.code === 400 ? 'chat-unavailable' : 'retry';
          cache.set(id, { key, ok: false, retryAt: this.now() + retryAfter * 1000, status });
          setStatus(status);
          return false;
        }
      }),
    );
    const guests = guestIds(config).map((id) => states.get(id));
    this.menuRoles.guest = !guests.length
      ? 'off'
      : guests.every((state) => state === 'synced')
        ? 'synced'
        : guests.includes('chat-unavailable')
          ? 'chat-unavailable'
          : 'retry';
    if (
      !signal.aborted &&
      revision === this.menuRevision &&
      clocksEnabled === this.clocksEnabled() &&
      memoryEnabled === this.memoryEnabled()
    )
      this.menuPhase = results.every(Boolean) ? 'synced' : 'partial';
  }
  async clearMenus(previous, next, signal) {
    if (!previous) return;
    const sameBot = next && previous.token === next.token;
    const ids = [previous.ownerId, ...guestIds(previous)].filter(
      (id) =>
        !sameBot || (id === previous.ownerId ? id !== next.ownerId : !guestIds(next).includes(id)),
    );
    if (!ids.length) return;
    try {
      await this.applyProxy(proxyOptions(previous.proxy ?? { mode: 'system', uri: '' }));
      await Promise.all(
        ids.map((id) =>
          this.request(
            previous.token,
            'deleteMyCommands',
            {
              scope: { type: 'chat', chat_id: id },
            },
            signal,
          ).catch(() => {}),
        ),
      );
    } catch {
      /* Revocation remains effective locally, even if remote menu cleanup fails. */
    }
  }
  async identity(config, signal) {
    this.connectionStage = 'apply-proxy';
    await this.applyProxy(proxyOptions(config.proxy ?? { mode: 'system', uri: '' }));
    signal.throwIfAborted();
    this.connectionStage = 'get-me';
    const me = await this.request(config.token, 'getMe', {}, signal);
    const botId = String(me?.id);
    if (!positiveId(botId) || me?.is_bot !== true || botId !== config.token.split(':')[0])
      throw new Error('Invalid Telegram bot identity.');
    this.connectionStage = 'get-webhook';
    const hook = await this.request(config.token, 'getWebhookInfo', {}, signal);
    if (typeof hook?.url !== 'string' || hook.url)
      throw new Error('Use a dedicated bot without a webhook.');
    return botId;
  }
  async readConfig() {
    const record = readRecord(this.file);
    if (!record) return null;
    if (
      record.schemaVersion !== 1 ||
      typeof record.ciphertext !== 'string' ||
      !(await this.storage.available())
    )
      throw new Error('Secure Telegram storage unavailable.');
    const decoded = await this.storage.decrypt(Buffer.from(record.ciphertext, 'base64'));
    const config = JSON.parse(typeof decoded === 'string' ? decoded : decoded?.result);
    if (!validConfiguration(config)) throw new Error('Invalid Telegram configuration.');
    const { guestId: _legacy, ...canonical } = config;
    return {
      ...canonical,
      guestIds: [...guestIds(config)],
      guestDialogueEnabled: config.guestDialogueEnabled === true,
      ownerDialogueEnabled: config.ownerDialogueEnabled === true,
    };
  }
  // Settings-only host callers use this redacted view, not the SDK snapshot.
  async connectionDetails() {
    const config = await this.readConfig();
    return config
      ? {
          ownerId: config.ownerId,
          guestIds: [...config.guestIds],
          guestDialogueEnabled: config.guestDialogueEnabled === true,
          ownerDialogueEnabled: config.ownerDialogueEnabled === true,
          proxy: config.proxy ?? { mode: 'system', uri: '' },
        }
      : null;
  }
  languageBinding(config, role) {
    return createHash('sha256')
      .update(
        JSON.stringify([config.token, role, role === 'owner' ? config.ownerId : config.guestId]),
      )
      .digest('hex');
  }
  languagePreference(config, role) {
    const record = readRecord(this.languageFile);
    const binding = this.languageBinding(config, role);
    const entry =
      record?.schemaVersion === 2
        ? record.entries?.[binding]
        : record?.schemaVersion === 1
          ? record[role]
          : null;
    return entry?.binding === binding &&
      ['auto', 'ru', 'en'].includes(entry.mode) &&
      ['ru', 'en'].includes(entry.detected)
      ? {
          binding,
          mode: entry.mode,
          detected: entry.detected,
          response: responsePreferences(entry.response),
        }
      : { binding, mode: 'auto', detected: 'en', response: responsePreferences() };
  }
  language(config, role, incoming) {
    const entry = this.languagePreference(config, role);
    return entry.mode === 'auto'
      ? incoming === undefined
        ? entry.detected
        : /^ru(?:-|$)/i.test(incoming)
          ? 'ru'
          : 'en'
      : entry.mode;
  }
  setLanguage(config, role, mode, incoming) {
    if (!['owner', 'guest'].includes(role) || !['auto', 'ru', 'en'].includes(mode))
      throw Error('Invalid language.');
    const entry = this.languagePreference(config, role);
    const detected =
      typeof incoming === 'string' && incoming
        ? /^ru(?:-|$)/i.test(incoming)
          ? 'ru'
          : 'en'
        : entry.detected;
    if (entry.mode === mode && entry.detected === detected) return;
    this.saveAccountPreference(config, role, { ...entry, mode, detected });
  }
  responsePreference(config, role) {
    return this.languagePreference(config, role).response;
  }
  setResponsePreference(config, role, key, value) {
    if (
      !['owner', 'guest'].includes(role) ||
      !Object.hasOwn(RESPONSE_CHOICES, key) ||
      !RESPONSE_CHOICES[key].includes(value)
    )
      throw Error('Invalid response preference.');
    const entry = this.languagePreference(config, role);
    this.saveAccountPreference(config, role, {
      ...entry,
      response: { ...entry.response, [key]: value },
    });
  }
  saveAccountPreference(config, role, entry) {
    const entries = {};
    for (const [id, scoped] of accountConfigs(this.activeConfig ?? config)) {
      const pref = this.languagePreference(scoped, id === scoped.ownerId ? 'owner' : 'guest');
      entries[pref.binding] = pref;
    }
    entries[entry.binding] = entry;
    const record = { schemaVersion: 2, entries };
    noLinks(this.languageFile);
    writeJsonAtomic(this.languageFile, record);
    // Per-role menu content is recalculated from its own language; do not
    // invalidate the other account's active menu or input.
  }
  async changeLanguage(config, role, mode, incoming, signal) {
    this.setLanguage(config, role, mode, incoming);
    const lang = this.language(config, role);
    await this.openMenu(config, role, lang, 'language', signal);
  }
  async configure(config, { signal } = {}) {
    if (this.closed || this.edit || !validConfiguration(config))
      throw new Error('Invalid or busy Telegram configuration.');
    // Accept old callers but persist one canonical guest list.
    const { guestId: _legacy, ...canonical } = config;
    config = {
      ...canonical,
      guestIds: [...guestIds(config)],
      guestDialogueEnabled: config.guestDialogueEnabled === true,
      ownerDialogueEnabled: config.ownerDialogueEnabled === true,
    };
    const edit = (this.edit = new AbortController());
    const effective = signal ? AbortSignal.any([signal, edit.signal]) : edit.signal;
    let committed = false;
    try {
      // Freeze and capture only acknowledged work synchronously before aborting.
      const interruptedConfig = this.activeConfig;
      const interrupted = this.dialogueQueue?.close() ?? [];
      await this.stop();
      const previous = await this.readConfig().catch(() => null);
      if (!(await this.storage.available())) throw new Error('Secure storage unavailable.');
      effective.throwIfAborted();
      await this.identity(config, effective);
      effective.throwIfAborted();
      const encrypted = await this.storage.encrypt(JSON.stringify(config));
      effective.throwIfAborted();
      if (!previous || this.notificationBinding(previous) !== this.notificationBinding(config)) {
        this.clearNotificationState();
        this.clearMemoryAccess();
      }
      noLinks(this.file);
      writeJsonAtomic(this.file, {
        schemaVersion: 1,
        ciphertext: Buffer.from(encrypted).toString('base64'),
      });
      committed = true;
      this.phase = 'stopped';
      await this.clearMenus(previous, config, effective);
      await this.reportInterruptedDialogue(interruptedConfig, config, interrupted, effective);
    } catch {
      // Preserve previous saved config on failure, but leave polling stopped.
      this.phase = 'failed';
      throw new Error(
        'Telegram connection could not be saved. Check token, proxy, webhook and secure storage.',
      );
    } finally {
      if (this.edit === edit) this.edit = null;
    }
    if (committed && this.enabled() && !this.closed) await this.start();
    return this.snapshot();
  }
  // A configuration change deliberately cancels the old transport epoch.
  // Edit existing acceptance receipts only after successful configuration
  // commit, and only for the same bot, same recipient role and retained text
  // permission. Do not send new messages or retry inference. Best effort,
  // bounded feedback; a failure must never roll back saved authorization.
  async reportInterruptedDialogue(previous, next, receipts, signal) {
    if (
      !receipts.length ||
      !previous ||
      previous.token !== next.token ||
      signal.aborted ||
      this.closed ||
      !this.enabled()
    )
      return;
    const before = accountConfigs(previous),
      after = accountConfigs(next);
    const eligible = receipts.filter(
      (row) =>
        before.has(row.account) &&
        after.has(row.account) &&
        (row.account === previous.ownerId ? 'owner' : 'guest') === row.role &&
        (row.account === next.ownerId ? 'owner' : 'guest') === row.role &&
        dialoguePermission(before.get(row.account), row.role) &&
        dialoguePermission(after.get(row.account), row.role),
    );
    if (!eligible.length) return;
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
    try {
      // clearMenus may have temporarily applied the previous proxy.
      await this.applyProxy(proxyOptions(next.proxy ?? { mode: 'system', uri: '' }));
      for (const row of eligible) {
        if (deadline.aborted || this.closed || !this.enabled()) break;
        try {
          const scoped = after.get(row.account);
          const ru = this.language(scoped, row.role) === 'ru';
          const result = await this.request(
            next.token,
            'editMessageText',
            {
              chat_id: row.account,
              message_id: row.receipt,
              text: ru
                ? 'Запрос прерван изменением настроек подключения. Ответ мог быть доставлен частично или полностью. Автоматического повтора не будет.'
                : 'Request interrupted by connection settings change. A reply may have been partly or fully delivered. It will not be retried automatically.',
            },
            deadline,
          );
          if (
            !Number.isSafeInteger(result?.message_id) ||
            result.message_id !== row.receipt ||
            String(result?.chat?.id) !== row.account
          )
            throw Error('Receipt edit not confirmed.');
        } catch {
          this.sendFailures++;
        }
      }
    } catch {
      this.sendFailures++;
    }
  }
  async disconnect() {
    if (this.edit || this.closed) throw new Error('Telegram configuration is busy.');
    const edit = (this.edit = new AbortController());
    try {
      await this.stop();
      const previous = await this.readConfig().catch(() => null);
      await this.clearMenus(previous, null, edit.signal);
      noLinks(this.file);
      if (existsSync(this.file)) unlinkSync(this.file);
      this.clearNotificationState();
      this.clearMemoryAccess();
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
    if (!existsSync(this.file)) {
      this.phase = 'setup-required';
      return this.snapshot();
    }
    const controller = (this.controller = new AbortController());
    this.phase = 'connecting';
    this.connectionStage = 'read-configuration';
    this.menuRoles = { owner: 'pending', guest: 'off' };
    this.menuPhase = 'pending';
    this.task = this.run(controller.signal)
      .catch(() => {
        if (!controller.signal.aborted) this.phase = 'failed';
      })
      .finally(async () => {
        clearInterval(this.notificationTimer);
        controller.abort();
        this.updateDispatcher?.close();
        this.dialogueQueue?.close();
        await this.updateDispatcher?.drain();
        this.updateDispatcher = null;
        await this.notificationTask?.catch(() => {});
        await this.dialogueQueue?.drain();
        this.dialogueQueue = null;
        try {
          this.onDialogueClosed();
        } catch {
          /* Host cleanup must not prevent transport teardown. */
        }
        this.openMenus.clear();
        this.pendingInputs.clear();
        this.activeConfig = null;
        this.accounts = null;
        if (this.controller === controller) this.controller = null;
        this.task = null;
      });
    this.notificationTimer = setInterval(() => {
      void this.pumpNotifications().catch(() => {});
    }, 1000);
    this.notificationTimer.unref?.();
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
    if (
      record &&
      (record.schemaVersion !== 1 ||
        record.botId !== botId ||
        !Number.isSafeInteger(record.offset) ||
        record.offset < 0)
    )
      throw new Error('Invalid Telegram cursor.');
    let offset = record?.offset ?? 0;
    return {
      get offset() {
        return offset;
      },
      advance(next) {
        noLinks(file);
        writeJsonAtomic(file, { schemaVersion: 1, botId, offset: next });
        offset = next;
      },
    };
  }
  async send(config, role, text, signal, markup) {
    signal.throwIfAborted();
    if (!this.enabled() || this.closed) throw new Error('Telegram disabled.');
    const id = role === 'owner' ? config.ownerId : role === 'guest' ? config.guestId : '';
    if (!positiveId(id) || typeof text !== 'string' || text.length > 2000)
      throw new Error('Invalid Telegram message.');
    const receipt = await this.request(
      config.token,
      'sendMessage',
      {
        chat_id: id,
        text,
        link_preview_options: { is_disabled: true },
        ...(markup ? { reply_markup: markup } : {}),
      },
      signal,
    );
    if (!Number.isSafeInteger(receipt?.message_id) || String(receipt?.chat?.id) !== id)
      throw new Error('Telegram delivery not confirmed.');
    return receipt;
  }

  clearMemoryAccess() {
    noLinks(this.memoryAccessFile);
    if (existsSync(this.memoryAccessFile)) unlinkSync(this.memoryAccessFile);
  }
  memoryAccess(config) {
    const record = readRecord(this.memoryAccessFile);
    return (
      record?.schemaVersion === 1 &&
      record.binding === this.notificationBinding(config) &&
      record.enabled === true
    );
  }
  async memoryReply(text, role, lang, config, requestId, signal) {
    const match = /^\/([a-z0-9_]+)(?:\s+([\s\S]*))?$/u.exec(text.trim());
    if (!match || !MEMORY_COMMAND_NAMES.includes(match[1])) return null;
    const ru = lang === 'ru' || (typeof lang === 'string' && lang.startsWith('ru-'));
    const say = (en, russian) => (ru ? russian : en);
    if (role !== 'owner') return say('Command unavailable.', 'Команда недоступна.');
    const name = match[1],
      arg = (match[2] ?? '').trim();
    if (['memory_on', 'memory_off', 'memories'].includes(name) && arg) return 'Usage: /' + name;
    if (name === 'memory_off') {
      this.clearMemoryAccess();
      return say(
        'Telegram memory access revoked. Saved facts were not deleted.',
        'Доступ к памяти из Telegram отключён. Сохранённые факты не удалены.',
      );
    }
    if (!this.memoryEnabled())
      return say(
        'Enable the ordinary owner memory skill in CapriCore Settings.',
        'Включите навык обычной памяти владельца в настройках CapriCore.',
      );
    if (name === 'memory_on') {
      signal?.throwIfAborted();
      noLinks(this.memoryAccessFile);
      writeJsonAtomic(this.memoryAccessFile, {
        schemaVersion: 1,
        binding: this.notificationBinding(config),
        enabled: true,
      });
      return say(
        'Telegram access to ordinary saved facts enabled. These facts can be sent to this chat. Private Memory remains inaccessible. /memory_off revokes access.',
        'Доступ к обычной памяти включён. Сохранённые факты могут передаваться в этот чат. Private Memory недоступна. /memory_off отключает доступ.',
      );
    }
    if (!this.memoryAccess(config))
      return say(
        'Memory access is off. /memory_on explicitly allows ordinary saved facts in this chat.',
        'Доступ к памяти выключен. /memory_on разрешает передачу обычных сохранённых фактов в этот чат.',
      );
    if (name === 'remember' && (!arg || arg.length > 1200 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(arg)))
      return say(
        'Usage: /remember one short fact (up to 1200 characters, no credentials).',
        'Формат: /remember один короткий факт (до 1200 символов, без секретов).',
      );
    if (name === 'recall' && (!arg || arg.length > 200 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(arg)))
      return say(
        'Usage: /recall search text (up to 200 characters).',
        'Формат: /recall поисковый текст (до 200 символов).',
      );
    try {
      signal?.throwIfAborted();
      const result = await this.executeMemory(
        requestId,
        name === 'remember' ? 'save' : 'read',
        name === 'remember' ? arg : undefined,
        signal,
      );
      signal?.throwIfAborted();
      if (!this.memoryEnabled() || !this.memoryAccess(config))
        return say('Memory access revoked.', 'Доступ к памяти отозван.');
      if (name === 'remember') {
        if (result?.saved !== true) throw Error('Memory write not confirmed.');
        return say('Saved in ordinary owner memory.', 'Сохранено в обычной памяти владельца.');
      }
      if (!Array.isArray(result?.items) || result.unavailable)
        throw Error('Memory read unavailable.');
      const normalize = (value) => value.normalize('NFKC').toLowerCase();
      const rows = result.items.filter(
        (item) =>
          typeof item?.text === 'string' &&
          (name !== 'recall' || normalize(item.text).includes(normalize(arg))),
      );
      if (!rows.length)
        return say(
          'No matching saved facts in the available memory snapshot.',
          'В доступном снимке памяти нет подходящих сохранённых фактов.',
        );
      const lines = rows
        .slice(0, 5)
        .map((item) => '- ' + (item.text.length > 300 ? item.text.slice(0, 299) + '…' : item.text));
      return [
        say('Saved facts:', 'Сохранённые факты:'),
        ...lines,
        ...(rows.length > 5 ||
        result.truncated ||
        rows.slice(0, 5).some((item) => item.text.length > 300)
          ? [
              say(
                'Results limited; see Desktop Memory for full contents.',
                'Результаты ограничены; полный список в памяти Desktop.',
              ),
            ]
          : []),
      ].join('\n');
    } catch {
      return say(
        'Memory operation not confirmed. Check Desktop Memory and skill settings.',
        'Операция с памятью не подтверждена. Проверьте память Desktop и настройки навыка.',
      );
    }
  }
  notificationBinding(config) {
    return createHash('sha256')
      .update(JSON.stringify([config.token, config.ownerId]))
      .digest('hex');
  }
  clearNotificationState() {
    noLinks(this.notificationsFile);
    if (existsSync(this.notificationsFile)) unlinkSync(this.notificationsFile);
  }
  notificationState(config) {
    const binding = this.notificationBinding(config);
    const record = readRecord(this.notificationsFile, 2 * 1024 * 1024);
    if (!record || record.binding !== binding)
      return { schemaVersion: 1, binding, enabled: false, enabledAt: 0, language: 'en', items: [] };
    const states = ['pending', 'sending', 'sent', 'uncertain', 'failed', 'cancelled', 'expired'];
    if (
      record.schemaVersion !== 1 ||
      typeof record.enabled !== 'boolean' ||
      !Number.isSafeInteger(record.enabledAt) ||
      !['en', 'ru'].includes(record.language) ||
      !Array.isArray(record.items) ||
      record.items.length > 1000 ||
      !record.items.every(
        (item) =>
          item &&
          /^[a-f0-9]{64}$/u.test(item.id) &&
          states.includes(item.state) &&
          Number.isFinite(item.dueAt) &&
          Number.isFinite(item.nextAt) &&
          Number.isSafeInteger(item.attempts) &&
          item.attempts >= 0 &&
          typeof item.text === 'string' &&
          item.text.length <= 1200,
      ) ||
      new Set(record.items.map((item) => item.id)).size !== record.items.length
    )
      throw new Error('Invalid Telegram notification state.');
    return record;
  }
  saveNotificationState(record) {
    noLinks(this.notificationsFile);
    writeJsonAtomic(this.notificationsFile, record);
  }
  notificationReply(text, role, lang, config) {
    const match = /^\/([a-z0-9_]+)(?:\s|$)/u.exec(text.trim());
    if (!match || !NOTIFICATION_COMMAND_NAMES.includes(match[1])) return null;
    const ru = lang === 'ru' || (typeof lang === 'string' && lang.startsWith('ru-'));
    if (role !== 'owner') return ru ? 'Команда недоступна.' : 'Command unavailable.';
    const name = match[1];
    if (text.trim() !== '/' + name) return 'Usage: /' + name;
    if (name === 'notify_on' && !this.clocksEnabled())
      return ru
        ? 'Включите навык таймеров в настройках CapriCore.'
        : 'Enable Timers and reminders in CapriCore Settings.';
    const record = this.notificationState(config);
    if (name === 'notify_on') {
      if (!record.enabled) record.enabledAt = this.now();
      record.enabled = true;
      record.language = ru ? 'ru' : 'en';
      this.saveNotificationState(record);
      return ru
        ? 'Уведомления включены. Названия будущих таймеров и текст напоминаний будут отправляться в этот чат. /notify_off — отключить.'
        : 'Notifications enabled. Future timer titles and reminder text will be sent to this chat. Use /notify_off to disable.';
    }
    if (name === 'notify_off') {
      record.enabled = false;
      for (const item of record.items) {
        if (item.state === 'pending') item.state = 'cancelled';
        // A request already in flight cannot be recalled.
        if (item.state !== 'sending') item.text = '';
      }
      this.saveNotificationState(record);
      return ru
        ? 'Уведомления отключены. Очередь отменена.'
        : 'Notifications disabled. Pending notifications cancelled.';
    }
    const count = (state) => record.items.filter((item) => item.state === state).length;
    return [
      (ru ? 'Уведомления: ' : 'Notifications: ') +
        (record.enabled ? (ru ? 'вкл.' : 'on') : ru ? 'выкл.' : 'off'),
      (ru ? 'Ожидают: ' : 'Pending: ') + (count('pending') + count('sending')),
      (ru ? 'Доставлены: ' : 'Sent: ') + count('sent'),
      (ru ? 'Не подтверждены: ' : 'Uncertain: ') + count('uncertain'),
      (ru ? 'Не доставлены: ' : 'Failed/expired: ') + (count('failed') + count('expired')),
    ].join('\n');
  }
  /** Durably enqueue native due events without waiting for any network or model. */
  async enqueueClockNotification(object) {
    if (
      this.closed ||
      !this.enabled() ||
      !this.clocksEnabled() ||
      this.edit ||
      !existsSync(this.file)
    )
      return false;
    const config = this.activeConfig ?? (await this.readConfig());
    if (!config || this.closed || !this.enabled() || !this.clocksEnabled() || this.edit)
      return false;
    const record = this.notificationState(config);
    if (
      !record.enabled ||
      !['timer', 'reminder'].includes(object?.kind) ||
      !Number.isFinite(object.dueAt) ||
      object.dueAt < record.enabledAt ||
      this.now() - object.dueAt > 86400000
    )
      return false;
    if (
      !/^[a-f0-9]{64}$/u.test(object.deliveryId) ||
      typeof object.title !== 'string' ||
      object.title.length > 1000
    )
      throw new Error('Invalid native clock delivery.');
    if (record.items.some((item) => item.id === object.deliveryId)) return true;
    // Keep deduplication receipts longer than the 24-hour delivery window.
    record.items = record.items.filter(
      (item) =>
        ['pending', 'sending'].includes(item.state) || this.now() - item.dueAt <= 30 * 86400000,
    );
    if (record.items.length >= 1000) throw new Error('Telegram notification journal is full.');
    const preference = this.languagePreference(config, 'owner');
    const ru = (preference.mode === 'auto' ? preference.detected : preference.mode) === 'ru';
    const prefix =
      object.kind === 'reminder'
        ? ru
          ? 'Напоминание'
          : 'Reminder'
        : ru
          ? 'Таймер завершён'
          : 'Timer finished';
    record.items.push({
      id: object.deliveryId,
      dueAt: object.dueAt,
      nextAt: this.now(),
      attempts: 0,
      text: prefix + (object.title ? ': ' + object.title : '.'),
      state: 'pending',
    });
    this.saveNotificationState(record);
    return true;
  }
  pumpNotifications() {
    if (this.notificationTask) return this.notificationTask;
    const task = this.deliverNextNotification().finally(() => {
      if (this.notificationTask === task) this.notificationTask = null;
    });
    this.notificationTask = task;
    return task;
  }
  async deliverNextNotification() {
    const config = this.activeConfig;
    const signal = this.controller?.signal;
    if (
      !config ||
      !signal ||
      signal.aborted ||
      this.closed ||
      !this.enabled() ||
      !this.clocksEnabled() ||
      this.phase !== 'connected' ||
      this.edit
    )
      return;
    const record = this.notificationState(config);
    let changed = false;
    for (const item of record.items) {
      // A crashed process may have sent the message before its receipt was saved.
      if (item.state === 'sending') {
        item.state = 'uncertain';
        item.text = '';
        changed = true;
      } else if (item.state === 'pending' && this.now() - item.dueAt > 86400000) {
        item.state = 'expired';
        item.text = '';
        changed = true;
      }
    }
    const item =
      record.enabled &&
      record.items.find((row) => row.state === 'pending' && row.nextAt <= this.now());
    if (!item) {
      if (changed) this.saveNotificationState(record);
      return;
    }
    item.state = 'sending';
    item.attempts++;
    this.saveNotificationState(record);
    let state = 'sent',
      retryAt = 0;
    try {
      await this.send(config, 'owner', item.text, signal);
    } catch (error) {
      this.sendFailures++;
      // Only an explicit rate-limit rejection is safe to retry automatically.
      if (
        error instanceof TelegramError &&
        error.code === 429 &&
        Number.isFinite(error.retryAfter) &&
        error.retryAfter >= 0 &&
        error.retryAfter <= 3600 &&
        item.attempts < 5
      ) {
        state = 'pending';
        retryAt = this.now() + Math.max(1000, error.retryAfter * 1000);
      } else if (error instanceof TelegramError && error.code >= 400 && error.code < 500) {
        state = 'failed';
      } else state = 'uncertain';
    }
    // A concurrent enqueue or opt-out may have changed the file during the network call.
    const latest = this.notificationState(config);
    const current = latest.items.find((row) => row.id === item.id && row.state === 'sending');
    if (!current) return;
    current.state = state === 'pending' && !latest.enabled ? 'cancelled' : state;
    if (current.state === 'pending') current.nextAt = retryAt;
    else current.text = '';
    this.saveNotificationState(latest);
  }
  async test(_input, { signal } = {}) {
    const controller = this.controller;
    const config = this.activeConfig;
    if (!controller || !config || this.phase !== 'connected' || !this.enabled() || this.closed)
      throw new Error('Enable Telegram and wait for connection first.');
    const now = this.now();
    if (this.testAt !== undefined && now - this.testAt < 5000)
      throw new Error('Wait before sending another test.');
    this.testAt = now;
    try {
      await this.send(
        config,
        'owner',
        'CapriCore Telegram: test notification.',
        signal ? AbortSignal.any([signal, controller.signal]) : controller.signal,
      );
    } catch {
      this.sendFailures++;
      throw new Error(
        'Telegram test delivery was not confirmed. It will not be automatically repeated.',
      );
    }
    return this.snapshot();
  }

  menuView(page, role, lang, config) {
    return inlineMenu(page, {
      role,
      lang,
      custom: this.listCommands(),
      clocksEnabled: this.clocksEnabled(),
      memoryEnabled: this.memoryEnabled(),
      memoryAccess: role === 'owner' && !!config && this.memoryAccess(config),
      notificationsEnabled: role === 'owner' && !!config && this.notificationState(config).enabled,
      languageMode: config ? this.languagePreference(config, role).mode : 'auto',
      response: config ? this.responsePreference(config, role) : undefined,
      newConversationEnabled: this.newConversationEnabled(role),
    });
  }
  async retireKeyboard(config, role, id, signal) {
    if (!id) return;
    try {
      await this.request(
        config.token,
        'editMessageReplyMarkup',
        {
          chat_id: role === 'owner' ? config.ownerId : config.guestId,
          message_id: id,
          reply_markup: { inline_keyboard: [] },
        },
        signal,
      );
    } catch {
      /* History cleanup must not replay a completed action. */
    }
  }
  async openMenu(config, role, lang, page, signal) {
    const pending = this.pendingInputs.get(accountId(config, role));
    this.pendingInputs.delete(accountId(config, role));
    const previous = this.openMenus.get(accountId(config, role));
    const revision = this.menuRevision;
    const target = this.menuView(page, role, lang, config) ? page : 'home';
    const view = this.menuView(target, role, lang, config);
    const receipt = await this.send(config, role, view.text, signal, view.markup);
    this.openMenus.set(accountId(config, role), {
      id: receipt.message_id,
      page: target,
      lang,
      revision,
    });
    // Old messages are history, not active control panels. Best effort only:
    // Telegram can reject editing an old/deleted message; its callbacks remain invalid.
    if (previous && previous.id !== receipt.message_id)
      await this.retireKeyboard(config, role, previous.id, signal);
    if (pending) await this.retireKeyboard(config, role, pending.id, signal);
  }
  async editMenu(config, role, entry, page, signal) {
    const next = this.menuView(page, role, entry.lang, config);
    if (!next) return;
    const id = role === 'owner' ? config.ownerId : config.guestId;
    const receipt = await this.request(
      config.token,
      'editMessageText',
      {
        chat_id: id,
        message_id: entry.id,
        text: next.text,
        reply_markup: next.markup,
        link_preview_options: { is_disabled: true },
      },
      signal,
    );
    if (receipt?.message_id !== entry.id || String(receipt?.chat?.id) !== id)
      throw Error('Menu update not confirmed.');
    this.openMenus.set(accountId(config, role), { ...entry, page });
  }
  promptAllowed(command, role, config) {
    if (role !== 'owner' || !this.enabled() || this.closed) return false;
    if (['timer', 'remind', 'cancel_clock'].includes(command)) return this.clocksEnabled();
    if (['remember', 'recall'].includes(command))
      return this.memoryEnabled() && this.memoryAccess(config);
    return false;
  }
  async startInput(config, role, lang, command, signal) {
    if (!this.promptAllowed(command, role, config)) return false;
    const text = commandPrompt(command, lang);
    if (!text) return false;
    const previous = this.pendingInputs.get(accountId(config, role));
    const menu = this.openMenus.get(accountId(config, role));
    const revision = this.menuRevision;
    const page = ['remember', 'recall'].includes(command) ? 'memory' : 'clock';
    const ru = lang === 'ru' || (typeof lang === 'string' && lang.startsWith('ru-'));
    const receipt = await this.send(config, role, text, signal, {
      inline_keyboard: [
        [{ text: ru ? '❌ Отмена' : '❌ Cancel', callback_data: 'capri:a:cancel_input' }],
      ],
    });
    this.pendingInputs.set(accountId(config, role), {
      id: receipt.message_id,
      command,
      revision,
      page,
      lang,
      expires: this.now() + 120000,
    });
    this.openMenus.delete(accountId(config, role));
    if (menu) await this.retireKeyboard(config, role, menu.id, signal);
    if (previous) await this.retireKeyboard(config, role, previous.id, signal);
    return true;
  }
  resolveInput(message, role, config, botId) {
    const pending = this.pendingInputs.get(accountId(config, role));
    if (!pending) return null;
    const reply = message.reply_to_message;
    // Never consume unrelated prose or a reply to an arbitrary message.
    if (message.text.trim().startsWith('/')) {
      this.pendingInputs.delete(accountId(config, role));
      return null;
    }
    if (
      reply?.message_id !== pending.id ||
      reply.from?.is_bot !== true ||
      String(reply.from.id) !== botId ||
      String(reply.chat?.id) !== (role === 'owner' ? config.ownerId : config.guestId)
    )
      return null;
    this.pendingInputs.delete(accountId(config, role));
    if (
      pending.revision !== this.menuRevision ||
      this.now() >= pending.expires ||
      !this.promptAllowed(pending.command, role, config)
    )
      return { expired: true };
    return { text: '/' + pending.command + ' ' + message.text.trim() };
  }
  async dispatchText(text, role, lang, config, requestId, signal) {
    if (text.trim() === '/new') return this.resetDialogueContext(config, role, lang, signal);
    return (
      (await this.memoryReply(text, role, lang, config, requestId, signal)) ??
      this.notificationReply(text, role, lang, config) ??
      (await nativeClockReply(text, {
        role,
        lang,
        enabled: this.clocksEnabled(),
        execute: this.executeClock,
        requestId,
        signal,
      })) ??
      commandReply(
        text,
        role,
        lang,
        this.listCommands(),
        this.clocksEnabled(),
        this.memoryEnabled(),
      )
    );
  }
  resultPage(entry, command) {
    if (['/memory_on', '/memory_off'].includes(command)) return 'memory';
    if (['/notify_on', '/notify_off'].includes(command)) return 'notifications';
    return entry.page;
  }
  async sendMenuResult(config, role, lang, text, page, signal) {
    await this.send(config, role, text, signal);
    if (page) await this.openMenu(config, role, lang, page, signal);
  }
  async handleMenuCallback(query, config, botId, requestId, signal) {
    const role = callbackRole(query, config, botId);
    if (!role) return;
    if (query.data === 'capri:a:cancel_input') {
      const pending = this.pendingInputs.get(accountId(config, role));
      const valid = role === 'owner' && pending?.id === query.message.message_id;
      await this.request(
        config.token,
        'answerCallbackQuery',
        {
          callback_query_id: query.id,
          ...(!valid ? { text: 'Input already closed.' } : {}),
        },
        signal,
      );
      if (
        valid &&
        !signal.aborted &&
        this.enabled() &&
        !this.closed &&
        this.pendingInputs.get(accountId(config, role)) === pending
      )
        await this.openMenu(config, role, pending.lang, pending.page, signal);
      return;
    }
    const entry = this.openMenus.get(accountId(config, role));
    const active =
      entry && entry.id === query.message.message_id && entry.revision === this.menuRevision;
    const view = active ? this.menuView(entry.page, role, entry.lang, config) : null;
    const action =
      view && Object.hasOwn(view.actions, query.data) ? view.actions[query.data] : null;
    await this.request(
      config.token,
      'answerCallbackQuery',
      {
        callback_query_id: query.id,
        ...(!action ? { text: 'Menu changed or expired. Open /menu again.' } : {}),
      },
      signal,
    );
    if (!action || signal.aborted || this.closed || !this.enabled()) return;
    if (
      this.openMenus.get(accountId(config, role)) !== entry ||
      entry.revision !== this.menuRevision ||
      !Object.hasOwn(this.menuView(entry.page, role, entry.lang, config)?.actions ?? {}, query.data)
    )
      return;
    this.pendingInputs.delete(accountId(config, role));
    if (action.language) {
      await this.changeLanguage(config, role, action.language, query.from.language_code, signal);
    } else if (action.response) {
      this.setResponsePreference(config, role, action.response.key, action.response.value);
      // A fresh menu invalidates the old keyboard without editing unchanged text.
      await this.openMenu(config, role, entry.lang, 'response', signal);
    } else if (action.page) {
      await this.editMenu(config, role, entry, action.page, signal);
    } else if (action.prompt) {
      await this.startInput(config, role, entry.lang, action.prompt, signal);
    } else {
      const text = await this.dispatchText(
        action.command,
        role,
        entry.lang,
        config,
        requestId,
        signal,
      );
      await this.sendMenuResult(
        config,
        role,
        entry.lang,
        text,
        this.resultPage(entry, action.command),
        signal,
      );
    }
  }

  newConversationEnabled(role) {
    return (
      typeof this.resetDialogue === 'function' &&
      typeof this.executeDialogue === 'function' &&
      this.dialogueAllowed(role, dialoguePermission(this.activeConfig, role)) === true
    );
  }
  dialogueScope(config, role) {
    return role === 'owner'
      ? 'owner'
      : createHash('sha256')
          .update(JSON.stringify([config.token, config.guestId, this.dialogueEpoch]))
          .digest('hex');
  }
  async resetDialogueContext(config, role, lang, signal) {
    const ru = lang === 'ru' || (typeof lang === 'string' && lang.startsWith('ru-'));
    const say = (en, russian) => (ru ? russian : en);
    if (
      !this.dialogueQueue ||
      !this.dialoguePermitted(role, config, signal) ||
      !this.newConversationEnabled(role)
    )
      return say('New conversation is unavailable.', 'Новый диалог недоступен.');
    const state = this.dialogueQueue.status(accountId(config, role));
    if (state.active || state.queued)
      return say(
        'Finish your active and waiting requests first. /cancel removes the oldest waiting request. Then use /new.',
        'Сначала завершите свои активные и ожидающие запросы. /cancel отменяет первый ожидающий запрос. Затем используйте /new.',
      );
    try {
      // The host serializes reset with active dialogue and confirms durable
      // owner history exclusion before success. Never trust a supplied scope.
      if (
        (await this.resetDialogue({ role, scope: this.dialogueScope(config, role), signal })) !==
        true
      )
        return say(
          'Conversation is busy or unavailable. Try /new again when idle.',
          'Диалог занят или недоступен. Повторите /new, когда он освободится.',
        );
      return say(
        'New conversation started. Previous dialogue is no longer used as context. Your settings and saved memory are unchanged.',
        'Новый диалог начат. Предыдущий диалог больше не используется как контекст. Настройки и сохранённая память не изменены.',
      );
    } catch {
      return say('New conversation could not be started.', 'Не удалось начать новый диалог.');
    }
  }
  transportPermitted(role, config, signal) {
    return (
      !!config &&
      !signal.aborted &&
      !this.closed &&
      this.enabled() &&
      this.accounts?.get(accountId(config, role)) === config
    );
  }
  dialoguePermitted(role, config, signal) {
    return (
      this.transportPermitted(role, config, signal) &&
      typeof this.executeDialogue === 'function' &&
      this.dialogueAllowed(role, dialoguePermission(config, role)) === true
    );
  }
  async retireDialogueReceipt(config, role, receipt, signal) {
    if (
      !Number.isSafeInteger(receipt) ||
      receipt <= 0 ||
      signal.aborted ||
      !config ||
      this.accounts?.get(accountId(config, role)) !== config ||
      !this.enabled() ||
      this.closed
    )
      return;
    try {
      await this.request(
        config.token,
        'deleteMessage',
        {
          chat_id: role === 'owner' ? config.ownerId : config.guestId,
          message_id: receipt,
        },
        signal,
      );
    } catch {
      /* Cleanup failure never retries a completed turn. */
    }
  }
  dialogueFailureText(role, lang, reason, completed = false) {
    const ru = lang === 'ru' || (typeof lang === 'string' && lang.startsWith('ru-'));
    const say = (en, russian) => ru ? russian : en;
    // Guests never receive provider names, owner settings or internal errors.
    const generic = completed
      ? say('Dialogue did not complete. Check CapriCore before retrying.',
          'Диалог не завершён. Проверьте CapriCore перед повтором.')
      : say('Text dialogue is disabled or unavailable. Check CapriCore Settings.',
          'Текстовый диалог отключён или недоступен. Проверьте настройки CapriCore.');
    if (role !== 'owner') return generic;
    switch (reason) {
      case 'permission-disabled':
        return say('Text dialogue permission is disabled. Enable owner dialogue in CapriCore Settings.',
          'Разрешение текстового диалога отключено. Включите диалог владельца в настройках CapriCore.');
      case 'fresh-context':
        return say('Disable Fresh Context in CapriCore Settings before using owner Telegram dialogue.',
          'Отключите свежий контекст в настройках CapriCore для диалога владельца в Telegram.');
      case 'provider-unsupported':
        return say('The selected inference provider or profile does not support Telegram dialogue.',
          'Выбранный провайдер или профиль не поддерживает диалог Telegram.');
      case 'provider-not-ready':
        return say('The selected inference provider is not ready. Check CapriCore Settings.',
          'Выбранный провайдер не готов. Проверьте настройки CapriCore.');
      case 'busy':
        return say('CapriCore is busy. Try again when the active task finishes.',
          'CapriCore занят. Повторите после завершения активной задачи.');
      case 'chatgpt-consent':
      case 'CAPRI_CHATGPT_CONSENT':
        return say('ChatGPT access or plan permission is unavailable. Check your signed-in account in CapriCore Settings.',
          'Доступ к ChatGPT или разрешение подписки недоступны. Проверьте аккаунт в настройках CapriCore.');
      case 'CAPRI_CHATGPT_LIMIT':
        return say('ChatGPT plan usage is limited or unavailable. Check Manage usage in ChatGPT before retrying.',
          'Лимит использования ChatGPT достигнут или подписка временно недоступна. Проверьте Usage в ChatGPT.');
      case 'CAPRI_CHATGPT_CONNECTION':
        return say('The ChatGPT connection did not complete. Check the connection before retrying.',
          'Запрос ChatGPT не завершён. Проверьте подключение перед повтором.');
      case 'CAPRI_CHATGPT_RESPONSE':
        return say('The ChatGPT response was incomplete or unsupported. No reply was accepted.',
          'Ответ ChatGPT неполный или неподдерживаемый. Ответ не принят.');
      default:
        return generic;
    }
  }
  async runDialogue(job, config, signal) {
    if (!this.transportPermitted(job.role, config, signal)) return;
    let chunks,
      outcome = 'complete',
      deliveryAllowed = () => true;
    const failureText = () =>
      this.language(config, job.role) === 'ru'
        ? 'Диалог не завершён. Проверьте CapriCore перед повтором.'
        : 'Dialogue did not complete. Check CapriCore before retrying.';
    const started = performance.now();
    let inferenceMs = 0;
    try {
      if (!this.dialoguePermitted(job.role, config, signal)) throw Error('Dialogue unavailable.');
      // Only a native host-injected adapter can handle a turn. Never pass bot
      // credentials, recipient IDs, or the other role's conversation history.
      const result = await this.executeDialogue({
        role: job.role,
        requestId: job.id,
        text: job.text,
        response: this.responsePreference(config, job.role),
        scope: this.dialogueScope(config, job.role),
        signal,
      });
      if (result?.status !== 'complete') throw Error('Unconfirmed dialogue result.');
      chunks = dialogueChunks(result.text);
      if (typeof result.deliveryAllowed === 'function') deliveryAllowed = result.deliveryAllowed;
    } catch (error) {
      outcome = 'inference-failed';
      const reason = error?.reason === 'busy' ? 'busy' : error?.code;
      chunks = [this.dialogueFailureText(job.role, this.language(config, job.role), reason, true)];
    }
    inferenceMs = Math.max(0, Math.round(performance.now() - started));
    const deliveryStarted = performance.now();
    // Never replay inference after an unconfirmed Telegram delivery.
    try {
      for (const chunk of chunks) {
        if (!this.transportPermitted(job.role, config, signal)) {
          outcome = 'revoked';
          return;
        }
        if (
          outcome === 'complete' &&
          (!this.dialoguePermitted(job.role, config, signal) || deliveryAllowed() !== true)
        ) {
          outcome = 'revoked';
          // Only a fixed failure message may be delivered to a still-authorized
          // transport recipient. Never deliver obsolete generated text.
          await this.send(config, job.role, failureText(), signal);
          break;
        }
        await this.send(config, job.role, chunk, signal);
      }
      // Delivery is terminal even if deleting the old acknowledgement fails.
      job.terminalDelivered = true;
      await this.retireDialogueReceipt(config, job.role, job.receipt, signal);
    } catch (error) {
      outcome = signal.aborted ? 'revoked' : 'delivery-failed';
      throw error;
    } finally {
      // Local aggregate diagnostics only: no IDs, message text, prompts or tokens.
      this.lastDialogueTiming = {
        queueWaitMs: job.queueWaitMs ?? 0,
        inferenceMs,
        deliveryMs: Math.max(0, Math.round(performance.now() - deliveryStarted)),
        outcome,
      };
    }
  }
  async handleDialogueText(text, role, lang, config, requestId, signal) {
    if (!this.dialogueQueue || typeof this.executeDialogue !== 'function') return false;
    const command = text.trim();
    const ru = lang === 'ru' || (typeof lang === 'string' && lang.startsWith('ru-'));
    const say = (en, russian) => (ru ? russian : en);
    if (command === '/status' || command === '/cancel') {
      if (!this.dialoguePermitted(role, config, signal)) return false;
      const queue = this.dialogueQueue;
      if (command === '/status') {
        const state = queue.status(accountId(config, role));
        await this.send(
          config,
          role,
          commandReply('/status', role, lang) +
            '\n' +
            say('Your dialogue: ', 'Ваш диалог: ') +
            (state.active
              ? state.queued
                ? say('running + queued', 'выполняется + в очереди')
                : say('running', 'выполняется')
              : state.queued
                ? say('queued', 'в очереди')
                : say('idle', 'свободен')) +
            '\n' +
            say('Your waiting requests: ', 'Ваших ожидающих запросов: ') +
            state.queuedCount +
            '/' +
            MAX_WAITING_PER_ACCOUNT,
          signal,
        );
      } else {
        let cancelledJob;
        const cancelled = queue.cancel(accountId(config, role), (job) => {
          cancelledJob = job;
        });
        await this.send(
          config,
          role,
          cancelled
            ? say(
                'Your oldest waiting request was cancelled. Remaining: ',
                'Ваш первый ожидающий запрос отменён. Осталось: ',
              ) + queue.status(accountId(config, role)).queuedCount
            : say(
                'No queued request. Active generation is not cancelled.',
                'Нет ожидающего запроса. Активная генерация не прерывается.',
              ),
          signal,
        );
        if (cancelledJob)
          await this.retireDialogueReceipt(config, role, cancelledJob.receipt, signal);
      }
      return true;
    }
    if (command.startsWith('/') || !this.transportPermitted(role, config, signal)) return false;
    if (!this.dialoguePermitted(role, config, signal)) {
      await this.send(
        config,
        role,
        this.dialogueFailureText(role, lang, this.dialogueDenialReason(role, dialoguePermission(config, role))),
        signal,
      );
      return true;
    }
    const queue = this.dialogueQueue;
    const state = queue.submit({
      id: requestId,
      role,
      account: accountId(config, role),
      text: command,
    });
    const admitted = ['accepted', 'queued'].includes(state);
    const reply =
      state === 'accepted'
        ? say('Request accepted.', 'Запрос принят.')
        : state === 'queued'
          ? say(
              'Request queued. Your waiting requests: ',
              'Запрос в очереди. Ваших ожидающих запросов: ',
            ) +
            queue.status(accountId(config, role)).queuedCount +
            '/' +
            MAX_WAITING_PER_ACCOUNT +
            say(
              '. /cancel removes the oldest waiting request.',
              '. /cancel отменяет первый ожидающий запрос.',
            )
          : state === 'full'
            ? say(
                'Your queue is full (up to 4 waiting requests). Wait for a reply or use /cancel.',
                'Ваша очередь заполнена (до 4 ожидающих запросов). Дождитесь ответа или используйте /cancel.',
              )
            : state === 'duplicate'
              ? say('This request is already in the queue.', 'Этот запрос уже принят.')
              : say('Request not accepted. Check /status.', 'Запрос не принят. Проверьте /status.');
    let receipt;
    try {
      receipt = await this.send(config, role, reply, signal);
    } catch (error) {
      if (admitted) queue.discard(requestId);
      throw error;
    }
    if (admitted) queue.release(requestId, receipt.message_id);
    return true;
  }
  async dispatchUpdate(update, config, role, botId, signal) {
    if (!this.transportPermitted(role, config, signal)) return;
    const requestId = 'telegram:' + botId + ':' + update.update_id;
    if (update.callback_query) {
      await this.handleMenuCallback(update.callback_query, config, botId, requestId, signal);
      return;
    }
    const incoming = update.message.from.language_code;
    this.setLanguage(config, role, this.languagePreference(config, role).mode, incoming);
    const lang = this.language(config, role);
    const command = update.message.text.trim();
    const languageCommand = /^\/language (auto|ru|en)$/u.exec(command);
    if (languageCommand) {
      await this.changeLanguage(config, role, languageCommand[1], incoming, signal);
      return;
    }
    const pending = this.pendingInputs.get(accountId(config, role));
    const input = this.resolveInput(update.message, role, config, botId);
    if (pending && !this.pendingInputs.has(accountId(config, role)))
      await this.retireKeyboard(config, role, pending.id, signal);
    signal.throwIfAborted();
    if (input?.expired) {
      await this.sendMenuResult(
        config,
        role,
        lang,
        'Input expired. Choose the action again.',
        pending.page,
        signal,
      );
      return;
    }
    if (Object.hasOwn(MENU_ROUTES, command)) {
      await this.openMenu(config, role, lang, MENU_ROUTES[command], signal);
      return;
    }
    if (
      /^\/(timer|remind|cancel_clock|remember|recall)$/u.test(command) &&
      (await this.startInput(config, role, lang, command.slice(1), signal))
    )
      return;
    if (
      !input &&
      (await this.handleDialogueText(
        update.message.text,
        role,
        lang,
        config,
        requestId,
        signal,
      ))
    )
      return;
    signal.throwIfAborted();
    const entry = this.openMenus.get(accountId(config, role));
    const text = await this.dispatchText(
      input?.text ?? update.message.text,
      role,
      lang,
      config,
      requestId,
      signal,
    );
    const target =
      input?.text || (pending && !this.pendingInputs.has(accountId(config, role)))
        ? pending.page
        : entry
          ? this.resultPage(entry, command)
          : null;
    await this.sendMenuResult(config, role, lang, text, target, signal);
  }
  async run(signal) {
    const baseConfig = await this.readConfig();
    if (!baseConfig) {
      this.phase = 'setup-required';
      return;
    }
    signal.throwIfAborted();
    const botId = await this.identity(baseConfig, signal);
    signal.throwIfAborted();
    this.connectionStage = 'cursor';
    const cursor = this.cursor(botId);
    // A successful empty short poll defines the new transport epoch. Never dispatch
    // pending updates during startup, including messages in the same wall-clock second.
    let readySecond = null;
    let backlogBatches = 0;
    this.activeConfig = baseConfig;
    this.accounts = accountConfigs(baseConfig);
    this.dialogueEpoch = randomUUID();
    this.dialogueQueue = createDialogueQueue(
      (job) => this.runDialogue(job, this.accounts.get(job.account), signal),
      () => {
        this.sendFailures++;
      },
    );
    const dispatcher = this.updateDispatcher = createUpdateDispatcher(signal, (error) => {
      this.sendFailures++;
      if (!signal.aborted && error instanceof TelegramError && error.code === 401) {
        this.phase = 'failed';
        // Stop polling and all queued work on the same transport epoch.
        this.controller?.abort();
      }
    });
    this.connectionStage = 'backlog';
    const menuCache = new Map();
    while (!signal.aborted && this.enabled() && !this.closed) {
      await dispatcher.waitForRoom(10);
      if (signal.aborted || !this.enabled() || this.closed) return;
      await this.syncMenus(baseConfig, signal, menuCache);
      if (signal.aborted || !this.enabled() || this.closed) return;
      let updates;
      try {
        updates = await this.request(
          baseConfig.token,
          'getUpdates',
          {
            offset: cursor.offset,
            limit: 10,
            timeout: readySecond === null ? 0 : 20,
            allowed_updates: ['message', 'callback_query'],
          },
          signal,
        );
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof TelegramError && [401, 403, 409].includes(error.code)) {
          this.phase = error.code === 409 ? 'conflict' : 'failed';
          return;
        }
        let delay = 5000;
        if (error instanceof TelegramError && error.code === 429) {
          if (
            !Number.isFinite(error.retryAfter) ||
            error.retryAfter < 0 ||
            error.retryAfter > 3600
          ) {
            this.phase = 'failed';
            return;
          }
          delay = Math.max(1000, error.retryAfter * 1000);
        }
        this.phase = 'waiting';
        await this.wait(delay, undefined, { signal }).catch(() => {});
        continue;
      }
      if (signal.aborted || !this.enabled() || this.closed) return;
      if (!Array.isArray(updates) || updates.length > 10)
        throw new Error('Invalid Telegram updates.');
      if (readySecond === null) {
        if (updates.length) {
          const previousOffset = cursor.offset;
          for (const update of updates) {
            if (signal.aborted || !this.enabled() || this.closed) return;
            if (
              !Number.isSafeInteger(update?.update_id) ||
              update.update_id < cursor.offset ||
              update.update_id >= Number.MAX_SAFE_INTEGER
            )
              continue;
            // Keep the durable at-most-once cursor even for discarded updates.
            cursor.advance(update.update_id + 1);
          }
          if (cursor.offset === previousOffset || ++backlogBatches >= MAX_STARTUP_BACKLOG_BATCHES)
            throw new Error('Telegram startup backlog could not be drained.');
          continue;
        }
        // The empty response confirms the preceding offset. Allow this second,
        // not earlier seconds, in subsequent polls; no wall-clock-only replay.
        readySecond = Math.floor(this.now() / 1000);
        this.connectionStage = 'polling';
        this.phase = 'connected';
        continue;
      }
      this.phase = 'connected';
      for (const update of updates) {
        if (signal.aborted || !this.enabled() || this.closed) return;
        if (
          !Number.isSafeInteger(update?.update_id) ||
          update.update_id < cursor.offset ||
          update.update_id >= Number.MAX_SAFE_INTEGER
        )
          continue;
        // Durable at-most-once cursor. No replay if a response was uncertain.
        cursor.advance(update.update_id + 1);
        const sender = update.callback_query
          ? update.callback_query.from?.id : update.message?.from?.id;
        const config = this.accounts.get(String(sender));
        if (!config) continue;
        const role = update.callback_query
          ? callbackRole(update.callback_query, config, botId)
          : roleFor(update.message, baseConfig, readySecond - 1);
        if (!role) continue;
        dispatcher.submit(accountId(config, role),
          () => this.dispatchUpdate(update, config, role, botId, signal));
      }
    }
  }
}
