// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  TelegramService,
  createDialogueQueue,
  createUpdateDispatcher,
  MAX_ACTIVE_UPDATE_ACCOUNTS,
  MAX_PENDING_UPDATES,
  MAX_WAITING_PER_ACCOUNT,
} from '../apps/desktop/telegram-service.mjs';
import { TimeService } from '../packages/runtime/src/time/service.mjs';
import { nativeClockReply } from '../packages/skills/src/telegram/commands.mjs';
import { timerSkill, timerClient } from '../packages/skills/src/timers/index.mjs';
import { CapriCore } from '../packages/core/src/index.mjs';

test('main-process bot: encrypted configuration, authorized commands, owner-only test, disable', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-'));
  let enabled = false,
    stored = null,
    updates = true;
  const calls = [],
    sends = [],
    menus = [],
    deleted = [];
  const cfg = { token: '123:' + 'a'.repeat(30), ownerId: '111', guestId: '222' };
  const storage = {
    available: async () => true,
    encrypt: async (value) => {
      stored = value;
      return Buffer.from('fake-ciphertext');
    },
    decrypt: async (bytes) => {
      assert.equal(bytes.toString(), 'fake-ciphertext');
      return stored;
    },
  };
  const msg = (id) => ({
    chat: { id, type: 'private' },
    from: { id, is_bot: false },
    date: 102,
    text: '/ping',
  });
  const api = async (url, options) => {
    assert(url.startsWith('https://api.telegram.org/bot'));
    assert.equal(options.redirect, 'error');
    const method = url.split('/').at(-1),
      body = JSON.parse(options.body);
    calls.push(method);
    let result;
    if (method === 'getMe') result = { id: 123, is_bot: true };
    else if (method === 'getWebhookInfo') result = { url: '' };
    else if (method === 'setMyCommands') {
      menus.push(body);
      result = true;
    } else if (method === 'deleteMyCommands') {
      deleted.push(body);
      result = true;
    } else if (method === 'getUpdates') {
      if (body.timeout === 0) result = [];
      else if (updates) {
        updates = false;
        result = [
          { update_id: 1, message: msg(111) },
          { update_id: 2, message: msg(222) },
          { update_id: 3, message: msg(333) },
        ];
      } else
        return new Promise((_, reject) => {
          if (options.signal.aborted) reject(new Error('abort'));
          else
            options.signal.addEventListener('abort', () => reject(new Error('abort')), {
              once: true,
            });
        });
    } else if (method === 'sendMessage') {
      sends.push(body);
      result = { message_id: sends.length, chat: { id: Number(body.chat_id) } };
    } else throw Error('Unexpected method');
    return Response.json({ ok: true, result });
  };
  const service = new TelegramService({
    root,
    storage,
    enabled: () => enabled,
    fetchImpl: api,
    now: () => 101000,
  });
  try {
    assert.equal((await service.start()).phase, 'off');
    assert.equal(calls.length, 0);
    const custom = [{ name: 'hello', action: 'reply', access: 'owner', text: 'Hello' }];
    assert.deepEqual(service.saveCommands(custom), custom);
    assert.deepEqual(service.listCommands(), custom);
    assert.throws(() => service.saveCommands([{ ...custom[0], action: 'shell' }]));
    const saved = await service.configure(cfg);
    assert(saved.configured && !saved.enabled);
    assert.deepEqual(await service.connectionDetails(), {
      ownerId: '111',
      guestIds: ['222'],
      guestDialogueEnabled: false,
      ownerDialogueEnabled: false,
      proxy: { mode: 'system', uri: '' },
    });
    assert(!JSON.stringify(await service.connectionDetails()).includes(cfg.token));
    assert(!JSON.stringify(saved).includes(cfg.token));
    assert(!fs.readFileSync(service.file, 'utf8').includes(cfg.token));
    assert(!calls.includes('getUpdates'));
    enabled = true;
    await service.start();
    for (let i = 0; i < 100 && sends.length < 2; i++) await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(
      sends.map((x) => x.chat_id),
      ['111', '222'],
    );
    assert(sends.every((x) => x.text.startsWith('PONG')));
    assert.equal(service.snapshot().menuPhase, 'synced');
    assert.deepEqual(menus.map((x) => x.scope.chat_id).sort(), ['111', '222']);
    assert(
      menus.find((x) => x.scope.chat_id === '111').commands.some((x) => x.command === 'custom'),
    );
    assert(
      !menus.find((x) => x.scope.chat_id === '222').commands.some((x) => x.command === 'custom'),
    );
    assert(!JSON.stringify(menus).includes('Hello'));
    await service.test();
    assert.deepEqual(
      sends.map((x) => x.chat_id),
      ['111', '222', '111'],
    );
    enabled = false;
    await service.stop();
    assert.equal(service.snapshot().phase, 'off');
    assert.equal(service.activeConfig, null);
    await service.disconnect();
    assert(!fs.existsSync(service.file));
    assert.deepEqual(deleted.map((x) => x.scope.chat_id).sort(), ['111', '222']);
  } finally {
    await service.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Telegram structured commands operate on the native durable clock via source-scoped SDK', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-clock-'));
  const core = new CapriCore();
  const clock = new TimeService({ file: path.join(root, 'time.sqlite') });
  core.register(timerSkill, {
    createTimeService: () => clock,
    formatElapsed: String,
    formatClock: String,
  });
  const client = timerClient(core);
  let enabled = true;
  const execute = (id, args, signal) => client.execute(id, args, { source: 'telegram', signal });
  const reply = (text, requestId, role = 'owner') =>
    nativeClockReply(text, { role, enabled, execute, requestId });
  try {
    assert.match(await reply('/timer 5m Tea', 'telegram:123:1'), /Created: 00:05:00/);
    const timer = client.snapshot()[0];
    assert.equal(timer.title, 'Tea');
    assert.equal(timer.kind, 'timer');
    assert.match(await reply('/timer 5m Tea', 'telegram:123:1'), new RegExp(timer.id));
    assert.equal(client.snapshot().length, 1);
    assert.match(await reply('/remind 2m Test', 'telegram:123:2'), /Created:/);
    assert.equal(client.snapshot().length, 2);
    assert.match(await reply('/timers', 'telegram:123:3'), /Tea/);
    assert.match(await reply('/remaining ' + timer.id, 'telegram:123:4'), /Remaining:/);
    assert.match(await reply('/timers', 'telegram:123:5', 'guest'), /unavailable/);
    enabled = false;
    assert.match(await reply('/timer 2m', 'telegram:123:6'), /Enable/);
    assert.equal(client.snapshot().length, 2);
    enabled = true;
    assert.match(await reply('/cancel_clock ' + timer.id, 'telegram:123:7'), /Cancelled/);
    assert.equal(client.snapshot().find((row) => row.id === timer.id).state, 'cancelled');
    await assert.rejects(
      async () => client.execute('deny', { action: 'stopwatch' }, { source: 'telegram' }),
      /Unsupported/,
    );
  } finally {
    await core.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('native clock due events queue owner Telegram notifications independently, with consent and durable receipts', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-due-'));
  let wall = 101000,
    mono = 0,
    stored,
    outcome = 'ok',
    enabled = true,
    clocksEnabled = true;
  const config = { token: '123:' + 'a'.repeat(30), ownerId: '111', guestId: '222' };
  const sends = [],
    local = [];
  const storage = {
    available: async () => true,
    encrypt: async (value) => {
      stored = value;
      return Buffer.from('fake-ciphertext');
    },
    decrypt: async () => stored,
  };
  const api = async (url, options) => {
    const method = url.split('/').at(-1),
      body = JSON.parse(options.body);
    let result = true;
    if (method === 'getMe') result = { id: 123, is_bot: true };
    else if (method === 'getWebhookInfo') result = { url: '' };
    else if (method === 'getUpdates') {
      if (body.timeout === 0) result = [];
      else
        return new Promise((_, reject) => {
          if (options.signal.aborted) reject(Error('abort'));
          else options.signal.addEventListener('abort', () => reject(Error('abort')), { once: true });
        });
    } else if (method === 'sendMessage') {
      sends.push(body);
      if (outcome === 'rate')
        return Response.json(
          { ok: false, error_code: 429, parameters: { retry_after: 2 } },
          { status: 429 },
        );
      if (outcome === 'ambiguous') throw Error('unconfirmed response');
      result = { message_id: sends.length, chat: { id: Number(body.chat_id) } };
    }
    return Response.json({ ok: true, result });
  };
  const options = {
    root,
    storage,
    enabled: () => enabled,
    clocksEnabled: () => clocksEnabled,
    fetchImpl: api,
    now: () => wall,
  };
  let service = new TelegramService(options);
  const clock = new TimeService({
    file: path.join(root, 'time.sqlite'),
    now: () => wall,
    monotonic: () => mono,
    deliver: async (object) => {
      local.push(object);
      await service.enqueueClockNotification(object);
    },
  });
  const advance = (ms) => {
    wall += ms;
    mono += ms;
  };
  const start = async () => {
    await service.start();
    for (let i = 0; i < 100 && service.snapshot().phase !== 'connected'; i++)
      await new Promise((r) => setTimeout(r, 5));
    assert.equal(service.snapshot().phase, 'connected');
  };
  const createDue = async (id, title) => {
    await clock.execute(id, { action: 'remind', seconds: 1, title });
    advance(1100);
    await clock.tick();
  };
  try {
    await service.configure(config);
    await start();
    clearInterval(service.notificationTimer);
    await createDue('before-consent', 'Private before opt-in');
    assert.equal(local.length, 1);
    assert.equal(service.notificationState(config).items.length, 0);
    assert.match(service.notificationReply('/notify_on', 'guest', 'en', config), /unavailable/);
    assert.equal(service.notificationState(config).enabled, false);
    assert.match(service.notificationReply('/notify_on', 'owner', 'en', config), /enabled/);
    await createDue('after-consent', 'Tea');
    assert.equal(local.length, 2);
    assert.equal(sends.length, 0);
    assert.equal(service.notificationState(config).items[0].state, 'pending');
    assert.equal(await service.enqueueClockNotification(local.at(-1)), true);
    assert.equal(service.notificationState(config).items.length, 1);
    outcome = 'rate';
    await service.pumpNotifications();
    assert.equal(service.notificationState(config).items[0].state, 'pending');
    await service.pumpNotifications();
    assert.equal(sends.length, 1);
    advance(2100);
    outcome = 'ok';
    await service.pumpNotifications();
    assert.equal(service.notificationState(config).items[0].state, 'sent');
    assert.equal(service.notificationState(config).items[0].text, '');
    assert(sends.every((message) => message.chat_id === '111'));
    assert.equal(sends.at(-1).text, 'Reminder: Tea');
    await createDue('uncertain', 'Uncertain');
    outcome = 'ambiguous';
    await service.pumpNotifications();
    assert.equal(service.notificationState(config).items.at(-1).state, 'uncertain');
    const beforeRestart = sends.length;
    await createDue('restart', 'After restart');
    await service.close();
    service = new TelegramService(options);
    await start();
    clearInterval(service.notificationTimer);
    outcome = 'ok';
    await service.pumpNotifications();
    assert.equal(sends.length, beforeRestart + 1);
    assert.equal(sends.at(-1).text, 'Reminder: After restart');
    await service.pumpNotifications();
    assert.equal(sends.length, beforeRestart + 1);
    assert.equal(service.notificationState(config).items[1].state, 'uncertain');
    await createDue('optout', 'Cancelled by opt-out');
    assert.match(service.notificationReply('/notify_off', 'owner', 'en', config), /disabled/);
    await service.pumpNotifications();
    assert.equal(sends.length, beforeRestart + 1);
    assert.equal(service.notificationState(config).items.at(-1).state, 'cancelled');
    assert.equal(service.notificationState({ ...config, ownerId: '333' }).enabled, false);
    assert(!fs.readFileSync(service.notificationsFile, 'utf8').includes(config.token));
    assert(!fs.readFileSync(service.notificationsFile, 'utf8').includes('Cancelled by opt-out'));
  } finally {
    clock.close();
    await service.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Telegram ordinary memory uses native storage, explicit consent and source-scoped SDK', async () => {
  const { ownerMemorySkill } = await import('../packages/skills/src/owner-memory.mjs');
  const { saveOwnerNote, listOwnerFacts } = await import('../apps/desktop/owner-notes.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-memory-'));
  const core = new CapriCore();
  core.register(ownerMemorySkill, {
    save: (note) => saveOwnerNote(root, note),
    read: () => listOwnerFacts(root),
    recall: () => null,
    clear: () => {
      throw Error('Must not clear.');
    },
  });
  const config = { token: '123:' + 'a'.repeat(30), ownerId: '111', guestId: '222' };
  let enabled = true,
    calls = 0;
  const options = {
    root,
    enabled: () => true,
    memoryEnabled: () => enabled,
    executeMemory: (requestId, command, input, signal) => {
      calls++;
      return core.call(
        { skillId: 'capri.owner-memory', command, input, requestId },
        { source: 'telegram', signal },
      );
    },
  };
  let service = new TelegramService(options);
  let sequence = 0;
  const reply = (text, role = 'owner', cfg = config) =>
    service.memoryReply(
      text,
      role,
      'en',
      cfg,
      'telegram:123:' + ++sequence,
      new AbortController().signal,
    );
  try {
    assert.match(await reply('/memories'), /access is off/);
    assert.match(await reply('/memory_on', 'guest'), /unavailable/);
    assert.match(await reply('/remember TEST', 'guest'), /unavailable/);
    assert.equal(calls, 0);
    assert.match(await reply('/memory_on'), /enabled/);
    assert.match(await reply('/remember My favorite color is violet'), /Saved/);
    const local = core.call(
      { skillId: 'capri.owner-memory', command: 'read' },
      { source: 'settings' },
    );
    assert.equal(local.items[0].text, 'My favorite color is violet');
    core.call(
      { skillId: 'capri.owner-memory', command: 'save', input: 'My favorite fruit is apple' },
      { source: 'settings' },
    );
    assert.match(await reply('/recall APPLE'), /favorite fruit is apple/);
    assert.match(await reply('/memories'), /violet/);
    assert.match(await reply('/remember password test'), /not confirmed/);
    assert.equal(listOwnerFacts(root).items.length, 2);
    assert.match(await reply('/recall nonexistent'), /No matching/);
    assert.match(await reply('/memories', 'owner', { ...config, ownerId: '333' }), /access is off/);
    assert.throws(
      () => core.call({ skillId: 'capri.owner-memory', command: 'clear' }, { source: 'telegram' }),
      /cannot invoke/,
    );
    assert.throws(
      () => core.call({ skillId: 'capri.owner-memory', command: 'read' }, { source: 'guest' }),
      /cannot invoke/,
    );
    await service.close();
    service = new TelegramService(options);
    assert.match(await reply('/recall violet'), /favorite color is violet/);
    enabled = false;
    assert.match(await reply('/memories'), /Enable/);
    assert.match(await reply('/memory_off'), /revoked/);
    enabled = true;
    assert.match(await reply('/memories'), /access is off/);
    assert.equal(listOwnerFacts(root).items.length, 2);
  } finally {
    await service.close();
    await core.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('inline navigation edits one menu, dispatches permitted actions, rejects stale and forged callbacks', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-menu-'));
  const config = { token: '123:' + 'a'.repeat(30), ownerId: '111', guestId: '222' };
  const requests = [];
  let clocks = true,
    reads = 0;
  const service = new TelegramService({
    root,
    enabled: () => true,
    clocksEnabled: () => clocks,
    executeClock: async (_id, args) => {
      reads++;
      assert.equal(args.action, 'status');
      return { objects: [] };
    },
    fetchImpl: async (url, options) => {
      const method = url.split('/').at(-1),
        body = JSON.parse(options.body);
      requests.push({ method, body });
      return Response.json({
        ok: true,
        result:
          method === 'answerCallbackQuery'
            ? true
            : {
                message_id: body.message_id ?? requests.length,
                chat: { id: Number(body.chat_id) },
              },
      });
    },
  });
  const signal = new AbortController().signal;
  const callback = (data, id, from = 111) => ({
    id: 'callback-id',
    data,
    from: { id: from, is_bot: false },
    message: {
      message_id: id,
      date: 100,
      chat: { id: from, type: 'private' },
      from: { id: 123, is_bot: true },
    },
  });
  const tap = (data, id = 1, from = 111) =>
    service.handleMenuCallback(callback(data, id, from), config, '123', 'telegram:123:1', signal);
  try {
    await service.openMenu(config, 'owner', 'en', 'home', signal);
    assert.equal(requests[0].method, 'sendMessage');
    await tap('capri:n:clock');
    assert.equal(requests.at(-1).method, 'editMessageText');
    assert.equal(requests.at(-1).body.message_id, 1);
    await tap('capri:a:timers');
    assert.equal(reads, 1);
    assert.equal(requests.at(-1).method, 'editMessageReplyMarkup');
    assert.equal(requests.at(-1).body.message_id, 1);
    const moved = service.openMenus.get('111').id;
    assert.notEqual(moved, 1);
    assert(
      requests.some((r) => r.method === 'sendMessage' && r.body.reply_markup?.inline_keyboard),
    );
    await tap('capri:a:notify_on', moved);
    assert.equal(requests.at(-1).method, 'answerCallbackQuery');
    assert.equal(service.notificationState(config).enabled, false);
    await tap('capri:a:timers', 1, 222);
    assert.equal(reads, 1);
    clocks = false;
    service.invalidateMenu();
    await tap('capri:a:timers', moved);
    assert.equal(reads, 1);
    assert.match(requests.at(-1).body.text, /expired/);
    await service.openMenu(config, 'guest', 'en', 'clock', signal);
    const guest = service.openMenus.get('222');
    assert.equal(guest.page, 'home');
    await tap('capri:n:clock', guest.id, 222);
    assert.equal(requests.at(-1).method, 'answerCallbackQuery');
    assert.equal(reads, 1);
  } finally {
    await service.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('menu prompts require a specific reply, permission changes are explicit, old keyboards retire', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-guided-'));
  const config = { token: '123:' + 'a'.repeat(30), ownerId: '111', guestId: '222' };
  const requests = [];
  let now = 100000;
  const service = new TelegramService({
    root,
    enabled: () => true,
    clocksEnabled: () => true,
    memoryEnabled: () => true,
    now: () => now,
    fetchImpl: async (url, options) => {
      const method = url.split('/').at(-1),
        body = JSON.parse(options.body);
      requests.push({ method, body });
      return Response.json({
        ok: true,
        result:
          method === 'answerCallbackQuery'
            ? true
            : {
                message_id: body.message_id ?? requests.length,
                chat: { id: Number(body.chat_id) },
              },
      });
    },
  });
  const signal = new AbortController().signal;
  const tap = (
    data,
    id = service.openMenus.get('111')?.id ?? service.pendingInputs.get('111')?.id,
  ) =>
    service.handleMenuCallback(
      {
        id: 'query',
        data,
        from: { id: 111, is_bot: false },
        message: {
          message_id: id,
          date: 101,
          chat: { id: 111, type: 'private' },
          from: { id: 123, is_bot: true },
        },
      },
      config,
      '123',
      'telegram:123:1',
      signal,
    );
  try {
    await service.openMenu(config, 'owner', 'en', 'clock', signal);
    await tap('capri:p:timer');
    const pending = service.pendingInputs.get('111');
    assert.equal(
      requests.find(
        (r) =>
          r.body.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data === 'capri:a:cancel_input',
      ).body.reply_markup.inline_keyboard[0][0].text,
      '❌ Cancel',
    );
    assert.equal(service.openMenus.has('111'), false);
    const reply = {
      text: '5m Tea',
      reply_to_message: {
        message_id: pending.id,
        chat: { id: 111 },
        from: { id: 123, is_bot: true },
      },
    };
    assert.equal(service.resolveInput({ text: 'unrelated' }, 'owner', config, '123'), null);
    assert.equal(service.resolveInput(reply, 'guest', config, '123'), null);
    assert.deepEqual(service.resolveInput(reply, 'owner', config, '123'), {
      text: '/timer 5m Tea',
    });
    assert.equal(service.resolveInput(reply, 'owner', config, '123'), null);
    await service.sendMenuResult(config, 'owner', 'en', 'Created', pending.page, signal);
    await tap('capri:p:timer');
    const cancelled = service.pendingInputs.get('111');
    await tap('capri:a:cancel_input', cancelled.id);
    assert.equal(service.pendingInputs.has('111'), false);
    assert.equal(service.openMenus.get('111').page, 'clock');
    assert.equal(
      service.resolveInput(
        { ...reply, reply_to_message: { ...reply.reply_to_message, message_id: cancelled.id } },
        'owner',
        config,
        '123',
      ),
      null,
    );
    await tap('capri:p:timer');
    const later = service.pendingInputs.get('111');
    now += 120001;
    assert.deepEqual(
      service.resolveInput(
        { ...reply, reply_to_message: { ...reply.reply_to_message, message_id: later.id } },
        'owner',
        config,
        '123',
      ),
      { expired: true },
    );
    await service.openMenu(config, 'owner', 'en', 'clock', signal);
    const old = service.openMenus.get('111').id;
    await service.openMenu(config, 'owner', 'en', 'memory', signal);
    assert.equal(requests.at(-1).method, 'editMessageReplyMarkup');
    assert.equal(requests.at(-1).body.message_id, old);
    assert.deepEqual(requests.at(-1).body.reply_markup.inline_keyboard, []);
    await tap('capri:a:memory_on');
    assert.equal(service.memoryAccess(config), false);
    await tap('capri:n:memory_confirm');
    assert.equal(service.memoryAccess(config), false);
    await tap('capri:a:memory_on');
    assert.equal(service.memoryAccess(config), true);
    assert.match(requests.filter((r) => r.method === 'sendMessage').at(-1).body.text, /access: ON/);
    await tap('capri:a:memory_off');
    assert.equal(service.memoryAccess(config), false);
    assert.match(
      requests.filter((r) => r.method === 'sendMessage').at(-1).body.text,
      /access: OFF/,
    );
  } finally {
    await service.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('guest menu failure does not invalidate owner connection; startup diagnostics contain fixed stages', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-guest-menu-'));
  const config = { token: '123:' + 'a'.repeat(30), ownerId: '111', guestId: '222' };
  let stored,
    enabled = false,
    failRead = false;
  const service = new TelegramService({
    root,
    enabled: () => enabled,
    storage: {
      available: async () => true,
      encrypt: async (value) => {
        stored = value;
        return Buffer.from('mock');
      },
      decrypt: async () => {
        if (failRead) throw Error('sensitive diagnostic');
        return stored;
      },
    },
    fetchImpl: async (url, options) => {
      const method = url.split('/').at(-1),
        body = JSON.parse(options.body);
      if (method === 'getMe') return Response.json({ ok: true, result: { id: 123, is_bot: true } });
      if (method === 'getWebhookInfo') return Response.json({ ok: true, result: { url: '' } });
      if (method === 'setMyCommands')
        return body.scope.chat_id === '222'
          ? Response.json({ ok: false, error_code: 400 }, { status: 400 })
          : Response.json({ ok: true, result: true });
      if (method === 'getUpdates') {
        if (body.timeout === 0) return Response.json({ ok: true, result: [] });
        return new Promise((_, reject) => {
          if (options.signal.aborted) reject(Error('abort'));
          else
            options.signal.addEventListener('abort', () => reject(Error('abort')), { once: true });
        });
      }
      throw Error('Unexpected request');
    },
  });
  try {
    await service.configure(config);
    enabled = true;
    await service.start();
    for (let i = 0; i < 100 && service.snapshot().phase !== 'connected'; i++)
      await new Promise((r) => setTimeout(r, 5));
    assert.equal(service.snapshot().phase, 'connected');
    assert.equal(service.snapshot().menuPhase, 'partial');
    assert.equal(service.diagnostics().connectionStage, 'polling');
    assert.deepEqual(service.diagnostics().menuRoles, {
      owner: 'synced',
      guest: 'chat-unavailable',
    });
    await service.stop();
    failRead = true;
    await service.start();
    await service.task;
    assert.equal(service.snapshot().phase, 'failed');
    assert.equal(service.diagnostics().connectionStage, 'read-configuration');
    assert(!JSON.stringify(service.diagnostics()).includes('sensitive'));
  } finally {
    await service.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('dialogue FIFO gates admission, limits waiting by account and cancels only own queue', async () => {
  const started = [],
    releases = [];
  const queue = createDialogueQueue((job) => {
    started.push(job.id);
    return new Promise((resolve) => releases.push(resolve));
  });
  const job = (id, role) => ({ id: 'telegram:123:' + id, role, text: 'synthetic' });
  assert.equal(queue.submit(job(1, 'owner')), 'accepted');
  assert.equal(queue.submit(job(2, 'guest')), 'queued');
  queue.release(job(2).id);
  await Promise.resolve();
  assert.deepEqual(started, []);
  queue.release(job(1).id);
  await Promise.resolve();
  assert.deepEqual(started, [job(1).id]);
  for (const id of [3, 5, 6]) assert.equal(queue.submit(job(id, 'guest')), 'queued');
  assert.equal(queue.submit(job(7, 'guest')), 'full');
  assert.equal(queue.submit(job(4, 'owner')), 'queued');
  assert.deepEqual(queue.status('owner'), { active: true, queued: true, queuedCount: 1 });
  assert.deepEqual(queue.status('guest'), { active: false, queued: true, queuedCount: 4 });
  assert.equal(queue.cancel('owner'), true);
  assert.equal(queue.cancel('owner'), false);
  assert.deepEqual(queue.status('guest'), { active: false, queued: true, queuedCount: 4 });
  releases.shift()();
  for (let i = 0; i < 10 && started.length < 2; i++) await Promise.resolve();
  assert.deepEqual(started, [job(1).id, job(2).id]);
  queue.close();
  assert.equal(queue.submit(job(5, 'owner')), 'closed');
  releases.shift()();
  await queue.drain();
});

test('native dialogue transport passes trusted scoped requests without blocking polling or deterministic commands', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-dialogue-'));
  const config = { token: '123:' + 'a'.repeat(30), ownerId: '111', guestIds: ['222', '333'] };
  let stored,
    enabled = false,
    batch = 0,
    release;
  const sends = [],
    turns = [],
    retired = [];
  const message = (id, text) => ({
    chat: { id, type: 'private' },
    from: { id, is_bot: false },
    date: 102,
    text,
  });
  const updates = [
    [{ update_id: 1, message: message(111, 'Owner test') }],
    [
      { update_id: 2, message: message(222, 'Guest test') },
      { update_id: 3, message: message(111, '/ping') },
      { update_id: 4, message: message(222, '/status') },
      { update_id: 5, message: message(333, 'Second guest test') },
      { update_id: 6, message: message(444, 'Unauthorized') },
      { update_id: 7, message: message(333, '/status') },
    ],
  ];
  const service = new TelegramService({
    root,
    enabled: () => enabled,
    now: () => 101000,
    storage: {
      available: async () => true,
      encrypt: async (value) => {
        stored = value;
        return Buffer.from('mock');
      },
      decrypt: async () => stored,
    },
    dialogueAllowed: (role) => ['owner', 'guest'].includes(role),
    executeDialogue: async (turn) => {
      turns.push(turn);
      if (turn.role === 'owner')
        await new Promise((resolve, reject) => {
          release = resolve;
          turn.signal.addEventListener('abort', () => reject(Error('abort')), { once: true });
        });
      return {
        status: 'complete',
        text:
          turn.role === 'owner'
            ? 'Owner answer'
            : turn.text === 'Guest test'
              ? 'Guest answer'
              : 'Second guest answer',
      };
    },
    fetchImpl: async (url, options) => {
      const method = url.split('/').at(-1),
        body = JSON.parse(options.body);
      let result = true;
      if (method === 'getMe') result = { id: 123, is_bot: true };
      else if (method === 'getWebhookInfo') result = { url: '' };
      else if (method === 'getUpdates') {
        if (body.timeout === 0) result = [];
        else if (batch < updates.length) result = updates[batch++];
        else
          return new Promise((_, reject) => {
            if (options.signal.aborted) reject(Error('abort'));
            else
              options.signal.addEventListener('abort', () => reject(Error('abort')), {
                once: true,
              });
          });
      } else if (method === 'sendMessage') {
        sends.push(body);
        result = { message_id: sends.length, chat: { id: Number(body.chat_id) } };
      } else if (method === 'deleteMessage') retired.push(body);
      return Response.json({ ok: true, result });
    },
  });
  const waitUntil = async (predicate) => {
    for (let i = 0; i < 200 && !predicate(); i++) await new Promise((r) => setTimeout(r, 5));
    assert(predicate());
  };
  try {
    await service.configure(config);
    enabled = true;
    await service.start();
    await waitUntil(
      () => release && sends.some((row) => row.text.includes('Your dialogue: queued')) &&
        sends.some((row) => row.chat_id === '111' && row.text.startsWith('PONG')),
    );
    assert.equal(turns.length, 1);
    assert(sends.some((row) => row.chat_id === '111' && row.text.startsWith('PONG')));
    assert(!sends.some((row) => row.chat_id === '444'));
    release();
    await waitUntil(() => sends.some((row) => row.text === 'Second guest answer'));
    assert.deepEqual(
      turns.map((row) => row.role),
      ['owner', 'guest', 'guest'],
    );
    assert.notEqual(turns[1].scope, turns[2].scope);
    assert(sends.some((row) => row.chat_id === '333' && row.text === 'Second guest answer'));
    assert(!sends.some((row) => row.chat_id === '222' && row.text === 'Second guest answer'));
    assert(!sends.some((row) => row.chat_id === '333' && row.text === 'Guest answer'));
    assert.deepEqual(await service.connectionDetails(), {
      ownerId: '111',
      guestIds: ['222', '333'],
      guestDialogueEnabled: false,
      ownerDialogueEnabled: false,
      proxy: { mode: 'system', uri: '' },
    });
    assert.deepEqual(turns[0].response, {
      style: 'default',
      length: 'auto',
      followups: 'necessary',
    });
    assert.deepEqual(turns[1].response, {
      style: 'default',
      length: 'auto',
      followups: 'necessary',
    });
    assert.equal(turns[0].scope, 'owner');
    assert.match(turns[1].scope, /^[a-f0-9]{64}$/u);
    assert(!JSON.stringify(turns).includes(config.token));
    assert(sends.some((row) => row.chat_id === '111' && row.text === 'Owner answer'));
    assert(sends.some((row) => row.chat_id === '222' && row.text === 'Guest answer'));
    assert(!sends.some((row) => row.chat_id === '222' && row.text === 'Owner answer'));
    await waitUntil(() => retired.length === 3);
    assert.deepEqual(
      retired.map((row) => row.chat_id),
      ['111', '222', '333'],
    );
    await waitUntil(() => service.diagnostics().dialogue?.active === false);
    const timing = service.diagnostics().dialogue;
    assert.equal(timing.waiting, 0);
    assert.equal(timing.last.outcome, 'complete');
    for (const field of ['queueWaitMs', 'inferenceMs', 'deliveryMs'])
      assert(Number.isSafeInteger(timing.last[field]) && timing.last[field] >= 0);
    assert(!JSON.stringify(timing).includes('Second guest test'));
    assert(!JSON.stringify(timing).includes(config.token));
    const guest1 = service.accounts.get('222'),
      guest2 = service.accounts.get('333');
    service.setLanguage(config, 'owner', 'ru', 'en');
    service.setLanguage(guest1, 'guest', 'en', 'ru');
    service.setLanguage(guest2, 'guest', 'ru', 'en');
    assert.equal(service.language(config, 'owner', 'en'), 'ru');
    assert.equal(service.language(guest1, 'guest', 'ru'), 'en');
    assert.equal(service.language(guest2, 'guest'), 'ru');
    service.setResponsePreference(guest1, 'guest', 'style', 'wild');
    service.setResponsePreference(guest2, 'guest', 'length', 'brief');
    service.setResponsePreference(guest2, 'guest', 'followups', 'natural');
    assert.equal(service.responsePreference(guest1, 'guest').style, 'wild');
    assert.deepEqual(service.responsePreference(guest2, 'guest'), {
      style: 'default',
      length: 'brief',
      followups: 'natural',
    });
    assert.equal(service.responsePreference(config, 'owner').style, 'default');
    assert.throws(() => service.setResponsePreference(guest1, 'guest', 'tools', 'on'));
    service.setLanguage(guest1, 'guest', 'ru', 'ru');
    assert.equal(service.responsePreference(guest1, 'guest').style, 'wild');
    service.setLanguage(guest1, 'guest', 'en', 'ru');
    service.setLanguage(config, 'owner', 'auto', 'ru');
    assert.equal(service.language(config, 'owner'), 'ru');
    assert.equal(service.language(guest1, 'guest'), 'en');
  } finally {
    await service.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('multi-guest FIFO status and cancellation are account scoped', async () => {
  const started = [];
  let release;
  const queue = createDialogueQueue((job) => {
    started.push(job.account);
    return new Promise((resolve) => {
      release = resolve;
    });
  });
  const job = (id, account) => ({
    id: 'telegram:123:' + id,
    account,
    role: 'guest',
    text: 'synthetic',
  });
  assert.equal(queue.submit(job(1, '222')), 'accepted');
  queue.release(job(1).id);
  await Promise.resolve();
  assert.equal(queue.submit(job(2, '333')), 'queued');
  assert.equal(queue.submit(job(3, '444')), 'queued');
  for (const id of [4, 5, 6]) assert.equal(queue.submit(job(id, '333')), 'queued');
  assert.equal(queue.submit(job(7, '333')), 'full');
  assert.deepEqual(queue.status('222'), { active: true, queued: false, queuedCount: 0 });
  assert.deepEqual(queue.status('333'), { active: false, queued: true, queuedCount: 4 });
  let cancelled;
  assert.equal(
    queue.cancel('333', (job) => {
      cancelled = job.id;
    }),
    true,
  );
  assert.equal(cancelled, 'telegram:123:2');
  assert.equal(queue.status('333').queuedCount, 3);
  assert.deepEqual(queue.status('444'), { active: false, queued: true, queuedCount: 1 });
  queue.release(job(3).id);
  release();
  for (let i = 0; i < 10 && started.length < 2; i++) await Promise.resolve();
  assert.deepEqual(started, ['222', '444']);
  queue.close();
  release();
  await queue.drain();
});

test('encrypted multi-guest pairing survives fresh service instances, legacy migration and revocation', async () => {
  const { createCipheriv, createDecipheriv, randomBytes } = await import('node:crypto');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-pairing-'));
  const key = randomBytes(32);
  const storage = {
    available: async () => true,
    encrypt: async (text) => {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]);
    },
    decrypt: async (data) => {
      const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
      decipher.setAuthTag(data.subarray(12, 28));
      return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
  const make = () =>
    new TelegramService({
      root,
      storage,
      enabled: () => false,
      fetchImpl: async (url) => {
        const method = url.split('/').at(-1);
        const result =
          method === 'getMe'
            ? { id: 123, is_bot: true }
            : method === 'getWebhookInfo'
              ? { url: '' }
              : true;
        return Response.json({ ok: true, result });
      },
    });
  const token = '123:' + 'a'.repeat(30);
  const proxy = { mode: 'system', uri: '' };
  let service = make();
  try {
    fs.mkdirSync(path.dirname(service.file), { recursive: true });
    fs.writeFileSync(
      service.file,
      JSON.stringify({
        schemaVersion: 1,
        ciphertext: (
          await storage.encrypt(JSON.stringify({ token, ownerId: '111', guestId: '222' }))
        ).toString('base64'),
      }),
    );
    assert.deepEqual(await service.connectionDetails(), {
      ownerId: '111',
      guestIds: ['222'],
      guestDialogueEnabled: false,
      ownerDialogueEnabled: false,
      proxy,
    });
    const guestIds = ['222', '333', '444'];
    await service.configure({
      token,
      ownerId: '111',
      guestIds,
      proxy,
      guestDialogueEnabled: true,
      ownerDialogueEnabled: true,
    });
    await service.close();
    service = make();
    assert.deepEqual(await service.connectionDetails(), {
      ownerId: '111',
      guestIds,
      guestDialogueEnabled: true,
      ownerDialogueEnabled: true,
      proxy,
    });
    assert.deepEqual((await service.readConfig()).guestIds, guestIds);
    assert(!Object.hasOwn(await service.readConfig(), 'guestId'));
    const record = JSON.parse(fs.readFileSync(service.file, 'utf8'));
    const persisted = JSON.parse(await storage.decrypt(Buffer.from(record.ciphertext, 'base64')));
    assert.deepEqual(persisted.guestIds, guestIds);
    assert(!Object.hasOwn(persisted, 'guestId'));
    assert(!fs.readFileSync(service.file, 'utf8').includes(token));
    await service.configure({ token, ownerId: '111', guestIds: ['222', '444'], proxy });
    await service.close();
    service = make();
    assert.deepEqual((await service.connectionDetails()).guestIds, ['222', '444']);
    assert.equal((await service.connectionDetails()).guestDialogueEnabled, false);
    assert.equal((await service.connectionDetails()).ownerDialogueEnabled, false);
  } finally {
    await service.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('response callback is account scoped and survives a new service instance', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-response-'));
  const config = { token: '123:' + 'a'.repeat(30), ownerId: '111', guestId: '222' };
  const requests = [];
  const make = () =>
    new TelegramService({
      root,
      enabled: () => true,
      fetchImpl: async (url, options) => {
        const method = url.split('/').at(-1),
          body = JSON.parse(options.body);
        requests.push({ method, body });
        return Response.json({
          ok: true,
          result:
            method === 'answerCallbackQuery'
              ? true
              : {
                  message_id: body.message_id ?? requests.length,
                  chat: { id: Number(body.chat_id) },
                },
        });
      },
    });
  let service = make();
  try {
    const signal = new AbortController().signal;
    await service.openMenu(config, 'guest', 'en', 'response', signal);
    const id = service.openMenus.get('222').id;
    const callback = (from, data) => ({
      id: 'cb',
      data,
      from: { id: from, is_bot: false },
      message: {
        message_id: id,
        date: 101,
        chat: { id: from, type: 'private' },
        from: { id: 123, is_bot: true },
      },
    });
    await service.handleMenuCallback(
      callback(222, 'capri:a:resp_style_wild'),
      config,
      '123',
      'telegram:123:1',
      signal,
    );
    assert.equal(service.responsePreference(config, 'guest').style, 'wild');
    assert.equal(service.responsePreference(config, 'owner').style, 'default');
    await service.handleMenuCallback(
      callback(222, 'capri:a:resp_style_business'),
      config,
      '123',
      'telegram:123:2',
      signal,
    );
    assert.equal(service.responsePreference(config, 'guest').style, 'wild');
    await service.close();
    service = make();
    assert.equal(service.responsePreference(config, 'guest').style, 'wild');
  } finally {
    await service.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('five-message burst runs in FIFO order without parallel inference, with account-local bounds', async () => {
  let now = 1000,
    finish;
  const seen = [];
  const queue = createDialogueQueue(
    (job) => {
      seen.push([job.id, job.queueWaitMs]);
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
    () => assert.fail('unexpected queue failure'),
    () => now,
  );
  const job = (id, account = '111') => ({
    id: 'telegram:123:' + id,
    account,
    role: account === '111' ? 'owner' : 'guest',
    text: 'synthetic',
  });
  assert.equal(MAX_WAITING_PER_ACCOUNT, 4);
  assert.equal(queue.submit(job(1)), 'accepted');
  queue.release(job(1).id);
  await Promise.resolve();
  for (let id = 2; id <= 5; id++) {
    assert.equal(queue.submit(job(id)), 'queued');
    queue.release(job(id).id);
  }
  assert.equal(queue.submit(job(6)), 'full');
  assert.equal(queue.submit(job(7, '222')), 'queued');
  queue.release(job(7, '222').id);
  assert.equal(queue.status('111').queuedCount, 4);
  assert.equal(queue.status('222').queuedCount, 1);
  assert.equal(queue.diagnostics().waiting, 5);
  for (let index = 1; index <= 6; index++) {
    assert.equal(seen.length, index);
    now += 100;
    finish();
    for (let i = 0; i < 20 && seen.length === index && index < 6; i++) await Promise.resolve();
  }
  await queue.drain();
  assert.deepEqual(
    seen.map((row) => row[0]),
    [1, 2, 3, 4, 5, 7].map((id) => 'telegram:123:' + id),
  );
  assert.deepEqual(
    seen.map((row) => row[1]),
    [0, 100, 200, 300, 400, 500],
  );
  assert.deepEqual(queue.status('111'), { active: false, queued: false, queuedCount: 0 });
  queue.close();
});

test('new conversation command checks account-local queue and host permission without inference', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-new-'));
  const resets = [];
  let allowed = true,
    confirmed = true;
  const service = new TelegramService({
    root,
    enabled: () => true,
    dialogueAllowed: () => allowed,
    executeDialogue: () => assert.fail('Reset must not call inference'),
    resetDialogue: (input) => {
      resets.push(input);
      return confirmed;
    },
  });
  const owner = { token: '123:' + 'a'.repeat(30), ownerId: '111', guestId: '' };
  const a = { ...owner, guestId: '222' },
    b = { ...owner, guestId: '333' };
  service.accounts = new Map([
    ['111', owner],
    ['222', a],
    ['333', b],
  ]);
  service.dialogueEpoch = 'synthetic-epoch';
  service.dialogueQueue = createDialogueQueue(() => assert.fail('No inference expected'));
  const signal = new AbortController().signal;
  const invoke = (config, role, lang = 'en') =>
    service.dispatchText('/new', role, lang, config, 'telegram:123:9', signal);
  try {
    assert.match(await invoke(a, 'guest'), /New conversation started/);
    assert.equal(resets[0].scope, service.dialogueScope(a, 'guest'));
    assert.match(resets[0].scope, /^[a-f0-9]{64}$/u);
    assert.match(await invoke(b, 'guest', 'ru'), /Новый диалог начат/);
    assert.notEqual(resets[0].scope, resets[1].scope);
    assert.equal(
      service.dialogueQueue.submit({
        id: 'telegram:123:1',
        role: 'guest',
        account: '222',
        text: 'Pending',
      }),
      'accepted',
    );
    assert.match(await invoke(a, 'guest'), /Finish your active and waiting requests/);
    assert.equal(resets.length, 2);
    assert.match(await invoke(b, 'guest'), /New conversation started/);
    assert.match(await invoke(owner, 'owner'), /New conversation started/);
    assert.equal(resets.at(-1).scope, 'owner');
    confirmed = false;
    assert.match(await invoke(owner, 'owner'), /busy or unavailable/);
    allowed = false;
    assert.match(await invoke(b, 'guest'), /unavailable/);
    assert.match(await invoke({ ...a }, 'guest'), /unavailable/);
    assert.equal(resets.length, 5);
    assert.equal(service.dialogueQueue.status('222').queuedCount, 1);
  } finally {
    service.dialogueQueue.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('guest dialogue permission is explicit, and obsolete generated content never reaches a still-paired recipient', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-dialogue-policy-'));
  const config = {
    token: '123:' + 'a'.repeat(30),
    ownerId: '111',
    guestId: '222',
    guestDialogueEnabled: false,
  };
  const sent = [],
    signal = new AbortController().signal;
  let calls = 0,
    delivery = true,
    available = true;
  const service = new TelegramService({
    root,
    enabled: () => true,
    dialogueAllowed: (role, permitted) => role === 'guest' && permitted && available,
    executeDialogue: async () => {
      calls++;
      return {
        status: 'complete',
        text: 'Sensitive stale answer',
        deliveryAllowed: () => delivery,
      };
    },
    resetDialogue: () => true,
  });
  service.send = async (_config, _role, text) => {
    sent.push(text);
    return { message_id: 1 };
  };
  service.retireDialogueReceipt = async () => {};
  service.activeConfig = config;
  service.accounts = new Map([['222', config]]);
  service.dialogueEpoch = 'test';
  service.dialogueQueue = createDialogueQueue(() =>
    assert.fail('Only explicit runDialogue in this test'),
  );
  const job = { role: 'guest', account: '222', id: 'telegram:123:1', text: 'Hello' };
  try {
    assert.equal(service.newConversationEnabled('guest'), false);
    assert.equal(
      await service.handleDialogueText('Hello', 'guest', 'en', config, job.id, signal),
      true,
    );
    assert.match(sent.at(-1), /disabled or unavailable/);
    await service.runDialogue(job, config, signal);
    assert.equal(calls, 0);
    assert.match(sent.at(-1), /did not complete/);
    config.guestDialogueEnabled = true;
    assert.equal(service.newConversationEnabled('guest'), true);
    assert.equal(service.newConversationEnabled('owner'), false);
    delivery = false;
    await service.runDialogue(job, config, signal);
    assert.equal(calls, 1);
    assert.match(sent.at(-1), /did not complete/);
    assert(!sent.includes('Sensitive stale answer'));
    delivery = true;
    await service.runDialogue(job, config, signal);
    assert.equal(calls, 2);
    assert.equal(sent.at(-1), 'Sensitive stale answer');
    available = false;
    await service.runDialogue(job, config, signal);
    assert.equal(calls, 2);
    assert.match(sent.at(-1), /did not complete/);
    const count = sent.length;
    service.accounts.clear();
    await service.runDialogue(job, config, signal);
    assert.equal(sent.length, count);
  } finally {
    service.dialogueQueue.close();
    await service.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('native transport passes role-specific consent for owner and guest without cross-authorization', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-owner-consent-'));
  const config = { token: '123:' + 'a'.repeat(30), ownerId: '111', guestId: '222' };
  const signal = new AbortController().signal;
  const service = new TelegramService({
    root,
    enabled: () => true,
    dialogueAllowed: (_role, permitted) => permitted === true,
    executeDialogue: async () => assert.fail('Permission test must not call inference'),
    resetDialogue: () => true,
  });
  service.activeConfig = config;
  service.accounts = new Map([
    ['111', config],
    ['222', config],
  ]);
  try {
    for (const ownerDialogueEnabled of [false, true])
      for (const guestDialogueEnabled of [false, true]) {
        Object.assign(config, { ownerDialogueEnabled, guestDialogueEnabled });
        assert.equal(service.newConversationEnabled('owner'), ownerDialogueEnabled);
        assert.equal(service.newConversationEnabled('guest'), guestDialogueEnabled);
        assert.equal(service.dialoguePermitted('owner', config, signal), ownerDialogueEnabled);
        assert.equal(service.dialoguePermitted('guest', config, signal), guestDialogueEnabled);
      }
  } finally {
    await service.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('closing a dialogue queue returns only confirmed nonterminal receipt metadata once', async () => {
  let active, finish;
  const queue = createDialogueQueue((job) => {
    active = job;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  const job = (id, account, role) => ({
    id: 'telegram:123:' + id,
    account,
    role,
    text: 'PRIVATE_PROMPT',
  });
  queue.submit(job(1, '111', 'owner'));
  queue.release('telegram:123:1', 41);
  await Promise.resolve();
  active.terminalDelivered = true;
  queue.submit(job(2, '111', 'owner'));
  queue.release('telegram:123:2', 42);
  queue.submit(job(3, '222', 'guest'));
  queue.submit(job(4, '222', 'guest'));
  queue.release('telegram:123:4', 44);
  assert.deepEqual(queue.close(), [
    { account: '111', role: 'owner', receipt: 42 },
    { account: '222', role: 'guest', receipt: 44 },
  ]);
  assert.deepEqual(queue.close(), []);
  finish();
  await queue.drain();
});

test('reconfiguration edits retained authorized receipts only, cancels old work without replay', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-reconfigure-'));
  const config = {
    token: '123:' + 'a'.repeat(30),
    ownerId: '111',
    guestIds: ['222', '333'],
    ownerDialogueEnabled: true,
    guestDialogueEnabled: true,
  };
  let stored,
    batch = 0,
    started = false;
  const turns = [],
    sent = [],
    edits = [];
  const message = (id, text) => ({
    chat: { id, type: 'private' },
    from: { id, is_bot: false, language_code: 'en' },
    date: 102,
    text,
  });
  const updates = [
    { update_id: 1, message: message(111, 'Active owner') },
    { update_id: 2, message: message(111, 'Waiting owner') },
    { update_id: 3, message: message(222, 'Waiting removed guest') },
    { update_id: 4, message: message(333, 'Waiting disabled guest') },
  ];
  const service = new TelegramService({
    root,
    enabled: () => true,
    now: () => 101000,
    storage: {
      available: async () => true,
      encrypt: async (value) => {
        stored = value;
        return Buffer.from('mock');
      },
      decrypt: async () => stored,
    },
    dialogueAllowed: (_role, permitted) => permitted,
    executeDialogue: async (turn) => {
      turns.push(turn);
      started = true;
      await new Promise((resolve) => {
        if (turn.signal.aborted) resolve();
        else turn.signal.addEventListener('abort', resolve, { once: true });
      });
      // Simulate an adapter that returns obsolete content even after abort.
      return { status: 'complete', text: 'STALE_GENERATED_CONTENT' };
    },
    fetchImpl: async (url, options) => {
      const method = url.split('/').at(-1),
        body = JSON.parse(options.body);
      let result = true;
      if (method === 'getMe') result = { id: 123, is_bot: true };
      else if (method === 'getWebhookInfo') result = { url: '' };
      else if (method === 'getUpdates') {
        if (body.timeout === 0) result = [];
        else if (batch++ === 0) result = updates;
        else
          return new Promise((_, reject) => {
            if (options.signal.aborted) reject(Error('abort'));
            else
              options.signal.addEventListener('abort', () => reject(Error('abort')), {
                once: true,
              });
          });
      } else if (method === 'sendMessage') {
        sent.push(body);
        result = { message_id: sent.length, chat: { id: Number(body.chat_id) } };
      } else if (method === 'editMessageText') {
        edits.push(body);
        result = { message_id: body.message_id, chat: { id: Number(body.chat_id) } };
      }
      return Response.json({ ok: true, result });
    },
  });
  const waitUntil = async (predicate) => {
    for (let i = 0; i < 200 && !predicate(); i++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    assert(predicate());
  };
  try {
    await service.configure(config);
    await waitUntil(
      () => started && service.dialogueQueue?.diagnostics().waiting === 3 && sent.length === 4,
    );
    // Polling now overlaps dispatch. Wait for actual receipt completion.
    await waitUntil(() => batch >= 2 && service.updateDispatcher?.size === 0);
    const ownerReceipts = sent.flatMap((row, i) => row.chat_id === '111' ? [['111', i + 1]] : []);
    assert.equal(ownerReceipts.length, 2);
    await service.configure({ ...config, guestIds: ['333'], guestDialogueEnabled: false });
    await waitUntil(() => service.phase === 'connected');
    assert.equal(turns.length, 1);
    assert.deepEqual(
      edits.map((row) => [row.chat_id, row.message_id]),
      ownerReceipts,
    );
    assert(edits.every((row) => /interrupted by connection settings change/.test(row.text)));
    assert(!JSON.stringify(sent).includes('STALE_GENERATED_CONTENT'));
    assert.equal(service.dialogueQueue.diagnostics().waiting, 0);
    assert.equal(service.dialogueQueue.diagnostics().active, false);
    assert.equal(service.accounts.has('222'), false);
    assert.equal((await service.connectionDetails()).ownerDialogueEnabled, true);
    assert.equal((await service.connectionDetails()).guestDialogueEnabled, false);
    // Different bot and role change must never target old receipt IDs.
    const signal = new AbortController().signal;
    const receipt = [{ account: '111', role: 'owner', receipt: 1 }];
    await service.reportInterruptedDialogue(
      config,
      { ...config, token: '456:' + 'b'.repeat(30) },
      receipt,
      signal,
    );
    await service.reportInterruptedDialogue(
      config,
      { ...config, ownerId: '222', guestIds: ['111', '333'] },
      receipt,
      signal,
    );
    assert.equal(edits.length, 2);
  } finally {
    await service.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('F2 readiness boundary accepts first same-second command without replaying old clocks on startup or restart', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-f2-'));
  let enabled = false, stored, wall = 101100, stage, service;
  const calls = [], sends = [], observations = [];
  const cfg = { token: '123:' + 'a'.repeat(30), ownerId: '111', guestId: '222' };
  const msg = (update_id, date, text, id = 111) => ({
    update_id,
    message: { chat: { id, type: 'private' }, from: { id, is_bot: false, language_code: 'en' }, date, text },
  });
  const api = async (url, options) => {
    const method = url.split('/').at(-1), body = JSON.parse(options.body);
    let result = true;
    if (method === 'getMe') result = { id: 123, is_bot: true };
    else if (method === 'getWebhookInfo') result = { url: '' };
    else if (method === 'getUpdates') {
      const connected = service.snapshot().phase === 'connected';
      if (stage.backlog) {
        result = stage.backlog;
        stage.backlog = null;
        // An update sent after the UI announces readiness can arrive with the backlog.
        if (connected) {
          result = [...result, ...stage.live];
          stage.live = null;
        }
      } else if (!connected && stage.live) {
        result = [];
      } else if (stage.live) {
        result = stage.live;
        stage.live = null;
      } else {
        stage.done = true;
        return new Promise((_, reject) => {
          if (options.signal.aborted) reject(Error('abort'));
          else options.signal.addEventListener('abort', () => reject(Error('abort')), { once: true });
        });
      }
    } else if (method === 'sendMessage') {
      sends.push(body);
      result = { message_id: sends.length, chat: { id: Number(body.chat_id) } };
    }
    return Response.json({ ok: true, result });
  };
  service = new TelegramService({
    root,
    storage: {
      available: async () => true,
      encrypt: async (value) => { stored = value; return Buffer.from('fake-ciphertext'); },
      decrypt: async () => stored,
    },
    enabled: () => enabled,
    clocksEnabled: () => true,
    executeClock: async (requestId, args) => {
      calls.push({ requestId, title: args.title });
      return { ok: true, object: { id: '12345678-1234-4234-8234-123456789abc', kind: 'timer', remainingMs: 60000 } };
    },
    fetchImpl: api,
    now: () => wall,
  });
  try {
    await service.configure(cfg);
    enabled = true;
    for (const [second, first] of [[101, 1], [201, 6]]) {
      wall = second * 1000 + 100;
      const live = msg(first + 2, second, '/timer 1m LIVE_' + second);
      stage = {
        backlog: [
          ...(first > 1 ? [msg(3, second, '/timer 1m REPLAY')] : []),
          msg(first, second - 1, '/timer 1m OLD'),
          msg(first + 1, second, '/timer 1m BEFORE_READY'),
        ],
        live: [live, live, msg(first + 3, second + 1, '/ping', 222), msg(first + 4, second - 1, '/timer 1m LATE_OLD')],
        done: false,
      };
      const before = sends.length;
      await service.start();
      for (let i = 0; i < 200 && (!stage.done || service.updateDispatcher?.size); i++)
        await new Promise((resolve) => setTimeout(resolve, 5));
      assert(stage.done && service.updateDispatcher?.size === 0, 'poller did not complete the synthetic update batch');
      observations.push(sends.slice(before));
      await service.stop();
    }
    assert.deepEqual(calls, [
      { requestId: 'telegram:123:3', title: 'LIVE_101' },
      { requestId: 'telegram:123:8', title: 'LIVE_201' },
    ], 'F2: only commands sent after readiness execute, including in the same second, exactly once');
    for (const replies of observations) {
      assert.equal(replies.length, 2);
      assert.match(replies.find((row) => row.chat_id === '111')?.text ?? '', /^Created:/);
      assert.match(replies.find((row) => row.chat_id === '222')?.text ?? '', /^PONG/);
    }
  } finally {
    await service.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('F2 startup waits for confirmed empty poll across rate limits and conflict, drains multiple pages and rejects stalled cursor', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-f2-startup-'));
  let stored,
    enabled = false,
    step = 0;
  const config = { token: '123:' + 'a'.repeat(30), ownerId: '111', guestId: '222' };
  const polls = [],
    sends = [],
    waits = [];
  const update = (id, sender = 111) => ({
    update_id: id,
    message: {
      chat: { id: sender, type: 'private' },
      from: { id: sender, is_bot: false, language_code: 'en' },
      date: 101,
      text: '/ping',
    },
  });
  const service = new TelegramService({
    root,
    enabled: () => enabled,
    now: () => 101100,
    wait: async (delay) => {
      waits.push({ delay, phase: service.snapshot().phase });
    },
    storage: {
      available: async () => true,
      encrypt: async (value) => {
        stored = value;
        return Buffer.from('mock');
      },
      decrypt: async () => stored,
    },
    fetchImpl: async (url, options) => {
      const method = url.split('/').at(-1),
        body = JSON.parse(options.body);
      let result = true;
      if (method === 'getMe') result = { id: 123, is_bot: true };
      else if (method === 'getWebhookInfo') result = { url: '' };
      else if (method === 'getUpdates') {
        polls.push({
          phase: service.snapshot().phase,
          timeout: body.timeout,
          offset: body.offset,
        });
        switch (step++) {
          case 0:
            return Response.json(
              { ok: false, error_code: 429, parameters: { retry_after: 2 } },
              { status: 429 },
            );
          case 1:
            return Response.json({ ok: false, error_code: 409 }, { status: 409 });
          case 2:
            result = Array.from({ length: 10 }, (_, i) => update(i + 1));
            break;
          case 3:
            result = [update(11, 222)];
            break;
          case 4:
            result = [];
            break;
          case 5:
            result = [update(12, 222), update(13, 444)];
            break;
          case 7:
            result = [update(11)]; // Already behind the durable cursor.
            break;
          default:
            return new Promise((_, reject) => {
              if (options.signal.aborted) reject(Error('abort'));
              else options.signal.addEventListener('abort', () => reject(Error('abort')), { once: true });
            });
        }
      } else if (method === 'sendMessage') {
        sends.push(body);
        result = { message_id: sends.length, chat: { id: Number(body.chat_id) } };
      }
      return Response.json({ ok: true, result });
    },
  });
  try {
    await service.configure(config);
    enabled = true;
    await service.start();
    await service.task;
    assert.equal(service.snapshot().phase, 'conflict');
    assert.deepEqual(waits, [{ delay: 2000, phase: 'waiting' }]);
    assert.deepEqual(sends, []);
    await service.start();
    for (let i = 0; i < 200 && (step < 7 || service.updateDispatcher?.size); i++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(step, 7);
    assert.deepEqual(polls, [
      { phase: 'connecting', timeout: 0, offset: 0 },
      { phase: 'waiting', timeout: 0, offset: 0 },
      { phase: 'connecting', timeout: 0, offset: 0 },
      { phase: 'connecting', timeout: 0, offset: 11 },
      { phase: 'connecting', timeout: 0, offset: 12 },
      { phase: 'connected', timeout: 20, offset: 12 },
      { phase: 'connected', timeout: 20, offset: 14 },
    ]);
    assert.deepEqual(sends.map((row) => row.chat_id), ['222']);
    assert.match(sends[0].text, /^PONG/);
    await service.stop();
    await service.start();
    await service.task;
    assert.equal(service.snapshot().phase, 'failed');
    assert.deepEqual(polls.at(-1), { phase: 'connecting', timeout: 0, offset: 14 });
    assert.equal(service.cursor('123').offset, 14);
    assert.equal(sends.length, 1);
  } finally {
    await service.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('F3 owner dialogue denial reports a fixed localized reason while guests get no provider or private configuration details', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-f3-reason-'));
  const config = {
    token: '123:' + 'a'.repeat(30),
    ownerId: '111',
    guestId: '222',
    ownerDialogueEnabled: true,
    guestDialogueEnabled: true,
  };
  const sent = [];
  let reason = 'fresh-context';
  const signal = new AbortController().signal;
  const service = new TelegramService({
    root,
    enabled: () => true,
    dialogueAllowed: () => false,
    dialogueDenialReason: () => reason,
    executeDialogue: async () => assert.fail('Denied dialogue must not execute inference'),
  });
  service.activeConfig = config;
  service.accounts = new Map([['111', config], ['222', config]]);
  service.dialogueQueue = createDialogueQueue(() => assert.fail('Denied dialogue must not enter queue'));
  service.send = async (_config, role, text) => {
    sent.push({ role, text });
    return { message_id: sent.length };
  };
  const invoke = async (role, lang) => {
    assert.equal(await service.handleDialogueText('Hello', role, lang, config, 'telegram:123:1', signal), true);
    assert.equal(sent.at(-1).role, role);
    return sent.at(-1).text;
  };
  try {
    assert.match(await invoke('owner', 'en'), /fresh context/i);
    assert.match(await invoke('owner', 'ru'), /свеж[а-яё]* контекст|нов[а-яё]* контекст/iu);
    reason = 'provider-unsupported';
    assert.match(await invoke('owner', 'en'), /provider|profile/i);
    reason = 'provider-not-ready';
    assert.match(await invoke('owner', 'en'), /not ready|not available yet/i);
    reason = 'permission-disabled';
    assert.match(await invoke('owner', 'en'), /permission|enable.*dialogue/i);
    reason = 'busy';
    assert.match(await invoke('owner', 'en'), /busy/i);
    reason = 'chatgpt-consent';
    assert.match(await invoke('owner', 'en'), /ChatGPT/);
    const guest = await invoke('guest', 'en');
    assert(!/chatgpt|provider|profile|fresh context|consent/i.test(guest));
    reason = 'PRIVATE_PROVIDER_EXCEPTION_' + config.token;
    for (const role of ['owner', 'guest'])
      assert(!/PRIVATE_PROVIDER_EXCEPTION|123:/.test(await invoke(role, 'en')));
    assert.equal(service.dialogueQueue.diagnostics().waiting, 0);
    assert.equal(service.dialogueQueue.diagnostics().active, false);
  } finally {
    service.dialogueQueue.close();
    await service.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

for (const mode of ['success', '429', 'revoke', 'cross-batch', '401']) {
  test('F4 independent account progresses while another send is blocked: ' + mode, async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capri-telegram-f4-'));
    const cfg = { token: '123:' + 'a'.repeat(30), ownerId: '111', guestId: '222' };
    let enabled = false, stored, deliveredBatch = 0, release, messageId = 0, rateAt = null;
    const attempts = [], completed = [];
    const blockedAccount = mode === 'revoke' ? '222' : '111';
    const otherAccount = blockedAccount === '111' ? '222' : '111';
    const message = (update_id, id, text) => ({
      update_id,
      message: { chat: { id: Number(id), type: 'private' },
        from: { id: Number(id), is_bot: false, language_code: 'en' }, date: 101, text },
    });
    const pause = (signal) => new Promise((resolve, reject) => {
      const cancel = () => reject(new DOMException('Aborted', 'AbortError'));
      if (signal.aborted) { cancel(); return; }
      signal.addEventListener('abort', cancel, { once: true });
      release = () => { signal.removeEventListener('abort', cancel); resolve(); };
    });
    const until = async (predicate) => {
      for (let i = 0; i < 400 && !predicate(); i++)
        await new Promise((resolve) => setTimeout(resolve, 5));
      return predicate();
    };
    const service = new TelegramService({
      root, enabled: () => enabled, now: () => 101100,
      storage: {
        available: async () => true,
        encrypt: async (value) => { stored = value; return Buffer.from('mock'); },
        decrypt: async () => stored,
      },
      fetchImpl: async (url, options) => {
        const method = url.split('/').at(-1), body = JSON.parse(options.body);
        let result = true;
        if (method === 'getMe') result = { id: 123, is_bot: true };
        else if (method === 'getWebhookInfo') result = { url: '' };
        else if (method === 'getUpdates') {
          if (body.timeout === 0) result = [];
          else if (deliveredBatch === 0) {
            deliveredBatch++;
            result = [
              message(1, blockedAccount, '/f4first'),
              message(2, blockedAccount, '/f4second'),
              ...(mode === 'cross-batch' ? [] : [
                message(3, otherAccount, '/ping'),
                message(3, otherAccount, '/ping'), // duplicate update
                message(4, '333', '/ping'), // unpaired sender
              ]),
            ];
          } else if (mode === 'cross-batch' && deliveredBatch === 1) {
            deliveredBatch++;
            result = [message(3, otherAccount, '/ping'), message(3, otherAccount, '/ping'),
              message(4, '333', '/ping')];
          } else {
            return new Promise((_, reject) => {
              const cancel = () => reject(new DOMException('Aborted', 'AbortError'));
              if (options.signal.aborted) cancel();
              else options.signal.addEventListener('abort', cancel, { once: true });
            });
          }
        } else if (method === 'sendMessage') {
          const row = { account: body.chat_id, text: body.text };
          attempts.push(row);
          if (body.text === 'F4 FIRST') {
            await pause(options.signal);
            if (mode === '429') {
              rateAt = performance.now();
              return Response.json({ ok: false, error_code: 429, parameters: { retry_after: 1 } }, { status: 429 });
            }
            if (mode === '401') return Response.json({ ok: false, error_code: 401 }, { status: 401 });
          }
          options.signal.throwIfAborted();
          if (mode === '429' && body.text === 'F4 SECOND')
            assert(performance.now() - rateAt >= 990, 'Bot-wide backoff was not honored');
          completed.push(row);
          result = { message_id: ++messageId, chat: { id: Number(body.chat_id) } };
        }
        return Response.json({ ok: true, result });
      },
    });
    try {
      service.saveCommands([
        { name: 'f4first', access: 'all', action: 'reply', text: 'F4 FIRST' },
        { name: 'f4second', access: 'all', action: 'reply', text: 'F4 SECOND' },
      ]);
      await service.configure(cfg);
      enabled = true;
      await service.start();
      assert(await until(() => Boolean(release)), 'Blocked send fixture did not start');
      const otherCompleted = await until(() => completed.some((row) =>
        row.account === otherAccount && row.text.startsWith('PONG')));
      const beforeRelease = attempts.filter((row) => row.account === blockedAccount).map((row) => row.text);
      if (mode === 'revoke') {
        // Reconfiguration aborts the old epoch and removes the blocked guest.
        await service.configure({ token: cfg.token, ownerId: cfg.ownerId, guestIds: [] });
        await until(() => service.snapshot().phase === 'connected');
        assert.equal(service.accounts.has(blockedAccount), false);
        assert.equal(completed.some((row) => row.account === blockedAccount), false);
        assert.deepEqual(attempts.filter((row) => row.account === blockedAccount).map((row) => row.text), ['F4 FIRST']);
      } else if (mode === '401') {
        release();
        await service.task;
        assert.equal(service.phase, 'failed');
        assert.equal(service.updateDispatcher, null);
        assert.deepEqual(attempts.filter((row) => row.account === blockedAccount).map((row) => row.text), ['F4 FIRST']);
      } else {
        release();
        assert(await until(() => completed.some((row) => row.text === 'F4 SECOND')),
          'Second same-account command did not finish');
        assert.deepEqual(attempts.filter((row) => row.account === blockedAccount).map((row) => row.text),
          ['F4 FIRST', 'F4 SECOND'], 'Same-account FIFO; no automatic replay on 429');
        assert.deepEqual(completed.filter((row) => row.account === blockedAccount).map((row) => row.text),
          mode === '429' ? ['F4 SECOND'] : ['F4 FIRST', 'F4 SECOND']);
      }
      assert.equal(otherCompleted, true,
        'F4: another paired account must receive PONG before the blocked send is released');
      assert.deepEqual(beforeRelease, ['F4 FIRST'], 'Same-account commands must remain sequential');
      assert.equal(attempts.filter((row) => row.account === otherAccount && row.text.startsWith('PONG')).length, 1);
      assert.equal(attempts.some((row) => row.account === '333'), false);
      assert.equal(service.cursor('123').offset, 5);
    } finally {
      await service.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}

test('F4 bounded dispatcher applies backpressure, preserves account FIFO and drops only unstarted work on abort', async () => {
  const controller = new AbortController();
  const dispatcher = createUpdateDispatcher(controller.signal);
  const started = [], finished = [], releases = new Map();
  const submit = (account, id) => dispatcher.submit(account, async () => {
    started.push(id);
    await new Promise((resolve) => releases.set(id, resolve));
    finished.push(id);
  });
  const flush = async (predicate) => {
    for (let i = 0; i < 200 && !predicate(); i++)
      await new Promise((resolve) => setTimeout(resolve, 1));
    assert(predicate());
  };
  try {
    assert(submit('111', 'A1'));
    assert(submit('111', 'A2'));
    for (let i = 0; i < MAX_PENDING_UPDATES - 2; i++)
      assert(submit(String(222 + i), 'B' + i));
    assert.equal(dispatcher.size, MAX_PENDING_UPDATES);
    assert.throws(() => submit('999', 'OVERFLOW'), /full/);
    await flush(() => started.length === MAX_ACTIVE_UPDATE_ACCOUNTS);
    assert.deepEqual(started, ['A1', 'B0', 'B1', 'B2']);
    let room = false;
    const capacity = dispatcher.waitForRoom(1).then(() => { room = true; });
    await Promise.resolve();
    assert.equal(room, false);
    releases.get('B0')();
    await capacity;
    await flush(() => started.includes('B3'));
    assert.equal(started.includes('A2'), false);
    releases.get('A1')();
    await flush(() => started.includes('A2'));
    assert.deepEqual(finished, ['B0', 'A1']);
    const before = started.length;
    controller.abort();
    assert.equal(dispatcher.submit('999', () => assert.fail('closed')), false);
    for (const resolve of releases.values()) resolve();
    await dispatcher.drain();
    assert.equal(started.length, before);
    assert.equal(dispatcher.size, 0);
  } finally {
    controller.abort();
    for (const resolve of releases.values()) resolve();
    await dispatcher.drain();
  }
});
