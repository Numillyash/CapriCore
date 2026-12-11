// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { CapriCore } from '../packages/core/src/index.mjs';
import { telegramSkill } from '../packages/skills/src/telegram.mjs';
import {
  validConfiguration,
  dialoguePermission,
  validStatus,
  roleFor,
  commandReply,
} from '../packages/skills/src/telegram/commands.mjs';
const config = { token: '123:' + 'a'.repeat(30), ownerId: '111', guestId: '222' };
const status = { configured: true, enabled: true, phase: 'connected', sendFailures: 0 };
const message = (id) => ({
  chat: { id, type: 'private' },
  from: { id, is_bot: false },
  date: 101,
  text: '/ping',
});
test('strict config and sender authorization', () => {
  assert(validConfiguration(config));
  assert(validConfiguration({ ...config, guestDialogueEnabled: true }));
  assert(validConfiguration({ ...config, guestDialogueEnabled: false }));
  assert(!validConfiguration({ ...config, guestDialogueEnabled: 'true' }));
  assert(
    validConfiguration({ ...config, ownerDialogueEnabled: true, guestDialogueEnabled: false }),
  );
  assert(!validConfiguration({ ...config, ownerDialogueEnabled: 'true' }));
  for (const invalid of [
    { ...config, guestId: '111' },
    { ...config, token: 'bad' },
    { ...config, extra: true },
    { ...config, ownerId: '111x' },
  ])
    assert(!validConfiguration(invalid));
  assert.equal(roleFor(message(111), config, 100), 'owner');
  assert.equal(roleFor(message(222), config, 100), 'guest');
  for (const invalid of [
    message(333),
    { ...message(111), date: 100 },
    { ...message(111), forward_origin: {} },
    { ...message(111), chat: { id: 111, type: 'group' } },
    { ...message(111), from: { id: 222, is_bot: false } },
  ])
    assert.equal(roleFor(invalid, config, 100), null);
  assert(commandReply('/ping', 'owner', 'ru').startsWith('PONG'));
  assert(commandReply('/status', 'guest', 'ru').includes('гость'));
  assert(!commandReply('/status', 'guest', 'en').includes('owner'));
  assert.equal(commandReply('/ping', 'unknown', 'ru'), null);
  assert(commandReply('run command', 'owner', 'en').includes('Only /help'));
  assert(validStatus(status));
  assert(!validStatus({ ...status, token: config.token }));
});
test('SDK denies model/companion/telegram configuration and releases ports', async () => {
  let configured = 0,
    closed = 0;
  const core = new CapriCore();
  core.register(telegramSkill, {
    start: () => status,
    stop: () => status,
    snapshot: () => status,
    configure: () => {
      configured++;
      return status;
    },
    disconnect: () => status,
    test: () => status,
    close: () => {
      closed++;
    },
    listCommands: () => [],
    saveCommands: (value) => value,
  });
  const call = (command, input, source) =>
    core.call({ skillId: 'capri.telegram', command, input }, { source });
  for (const source of ['tool', 'chat', 'companion', 'telegram', 'guest']) {
    assert.throws(() => call('configure', config, source), /cannot invoke/);
    assert.throws(
      () =>
        call(
          'configure',
          { ...config, guestDialogueEnabled: true, ownerDialogueEnabled: true },
          source,
        ),
      /cannot invoke/,
    );
    assert.throws(() => call('test', undefined, source), /cannot invoke/);
    assert.throws(() => call('saveCommands', [], source), /cannot invoke/);
    assert.throws(() => call('listCommands', undefined, source), /cannot invoke/);
  }
  assert.throws(
    () => call('configure', { ...config, ownerId: 'bad' }, 'settings'),
    /Invalid skill input/,
  );
  assert.deepEqual(call('configure', config, 'settings'), status);
  assert.equal(configured, 1);
  assert.deepEqual(call('snapshot', undefined, 'settings'), status);
  await core.close();
  assert.equal(closed, 1);
});

test('custom commands are validated, role scoped and never execute arbitrary actions', async () => {
  const { validCustomCommands } = await import('../packages/skills/src/telegram/commands.mjs');
  const row = { name: 'hello', action: 'reply', access: 'owner', text: 'Hello' };
  const alias = { name: 'check', action: 'ping', access: 'all', text: '' };
  assert(validCustomCommands([row, alias]));
  for (const bad of [
    [row, row],
    [{ ...row, name: 'help' }],
    [{ ...row, action: 'shell' }],
    [{ ...row, text: '' }],
  ])
    assert(!validCustomCommands(bad));
  assert.equal(commandReply('/hello', 'owner', 'en', [row]), 'Hello');
  assert.notEqual(commandReply('/hello', 'guest', 'en', [row]), 'Hello');
  assert(!commandReply('/help', 'guest', 'en', [row, alias]).includes('/hello'));
  assert(commandReply('/check', 'guest', 'en', [alias]).startsWith('PONG'));
});

test('Telegram proxy configuration validates trusted endpoints', async () => {
  const { proxyOptions } = await import('../packages/skills/src/telegram/commands.mjs');
  assert.deepEqual(proxyOptions({ mode: 'system', uri: '' }), { mode: 'system' });
  assert.deepEqual(proxyOptions({ mode: 'direct', uri: '' }), { mode: 'direct' });
  assert.equal(
    proxyOptions({ mode: 'explicit', uri: 'http://127.0.0.1:8080' }).proxyRules,
    'http://127.0.0.1:8080',
  );
  assert.equal(
    proxyOptions({ mode: 'explicit', uri: 'socks5://127.0.0.1:1080' }).proxyRules,
    'socks5://127.0.0.1:1080',
  );
  for (const uri of [
    'http://u:p@localhost:8080',
    'http://localhost:8080/path',
    'http://localhost:8080?x',
    'http://localhost',
    'file:///tmp/x',
    'http://localhost:99999',
  ])
    assert.throws(() => proxyOptions({ mode: 'explicit', uri }));
});

import {
  commandSavePlan,
  connectionInputError,
  parseGuestIds,
  savedGuestIds,
  TelegramPanel,
} from '../apps/desktop/renderer/telegram-panel.mjs';
test('partial save preserves committed versions and rejects colliding renames', () => {
  const row = (name, text = 'ok') => ({ name, action: 'reply', access: 'owner', text });
  const rename = row('b'),
    invalid = row('', '');
  const plan = commandSavePlan(
    [rename, invalid, row('a'), row('/c')],
    new Map([
      [rename, row('a')],
      [invalid, row('b')],
    ]),
  );
  assert.deepEqual(
    plan.commands.map((x) => x.name),
    ['a', 'b', 'c'],
  );
  assert.equal(plan.entries.filter((x) => x.error).length, 3);
  assert.equal(
    connectionInputError({
      ownerId: '',
      guestId: '',
      token: '',
      proxy: { mode: 'system', uri: '' },
    }).field,
    'token',
  );
  assert.equal(
    connectionInputError({
      ownerId: '',
      guestId: '',
      token: config.token,
      proxy: { mode: 'system', uri: '' },
    }).field,
    'owner',
  );
});

test('menus expose only role-authorized names, never reply text', async () => {
  const { menuCommands } = await import('../packages/skills/src/telegram/commands.mjs');
  const custom = [
    { name: 'private', action: 'reply', access: 'owner', text: 'SECRET' },
    { name: 'shared', action: 'ping', access: 'all', text: '' },
  ];
  assert.equal(menuCommands(custom, 'owner').length, 8);
  assert(menuCommands(custom, 'owner').some((x) => x.command === 'custom'));
  assert.equal(menuCommands(custom, 'guest').length, 8);
  assert(!menuCommands(custom, 'guest').some((x) => x.command === 'private'));
  assert(!JSON.stringify(menuCommands(custom, 'owner')).includes('SECRET'));
  assert.deepEqual(menuCommands(custom, 'unknown'), []);
});

test('Telegram success feedback expires, but warnings persist and replacement cancels expiry', (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const panel = Object.create(TelegramPanel.prototype);
  const elements = new Map();
  panel.feedbackTimers = new Map();
  panel.get = (name) => {
    if (!elements.has(name)) elements.set(name, { textContent: '', dataset: {} });
    return elements.get(name);
  };
  panel.setFeedback('test-result', 'sent');
  panel.setFeedback('commands-result', 'saved');
  context.mock.timers.tick(4000);
  assert.equal(panel.get('test-result').textContent, 'sent');
  panel.setFeedback('commands-result', 'invalid draft', 'warning');
  context.mock.timers.tick(1000);
  assert.equal(panel.get('test-result').textContent, '');
  assert.equal(panel.get('commands-result').textContent, 'invalid draft');
  panel.setFeedback('test-result', 'first');
  context.mock.timers.tick(3000);
  panel.setFeedback('test-result', 'second');
  context.mock.timers.tick(2000);
  assert.equal(panel.get('test-result').textContent, 'second');
  context.mock.timers.tick(3000);
  assert.equal(panel.get('test-result').textContent, '');
  assert.equal(panel.get('commands-result').textContent, 'invalid draft');
  panel.clearFeedback('commands-result');
  assert.equal(panel.feedbackTimers.size, 0);
});

test('saving commands visibly invalidates the previously synchronized menu snapshot', () => {
  const panel = Object.create(TelegramPanel.prototype);
  const menu = { textContent: '', dataset: {} };
  panel.get = () => menu;
  panel.ui = { text: (value) => value };
  panel.value = { enabled: true, phase: 'connected', menuPhase: 'synced' };
  const old = panel.value;
  panel.markMenuPending();
  assert.equal(old.menuPhase, 'synced');
  assert.equal(panel.value.menuPhase, 'pending');
  assert.equal(menu.dataset.phase, 'pending');
  assert.match(menu.textContent, /pending/);
  panel.renderMenuStatus('synced');
  assert.equal(menu.dataset.phase, 'synced');
  assert.match(menu.textContent, /synchronized/);
});

test('native clock menu follows enabled skill, guest scope and reserved legacy aliases', async () => {
  const { menuCommands, commandReply, nativeClockReply } =
    await import('../packages/skills/src/telegram/commands.mjs');
  const custom = [{ name: 'timer', action: 'reply', access: 'all', text: 'old alias' }];
  assert.equal(menuCommands(custom, 'owner', false).length, 7);
  assert.equal(menuCommands(custom, 'owner', true).length, 8);
  assert(menuCommands(custom, 'owner', true).some((row) => row.command === 'clock'));
  assert(!menuCommands(custom, 'guest', true).some((row) => row.command === 'clock'));
  assert.equal(menuCommands(custom, 'guest', true).length, 7);
  assert.match(commandReply('/help', 'owner', 'en', custom, true), /\/timer 5m/);
  assert(!commandReply('/help', 'guest', 'en', custom, true).includes('/timer'));
  let calls = 0;
  const execute = async () => {
    calls++;
    throw Error('Should not run.');
  };
  for (const [role, enabled, text] of [
    ['guest', true, '/timer 5m'],
    ['owner', false, '/timer 5m'],
    ['owner', true, '/timer 0s'],
    ['owner', true, '/remind 1m'],
    ['owner', true, '/cancel_clock'],
  ])
    assert.equal(typeof (await nativeClockReply(text, { role, enabled, execute })), 'string');
  assert.equal(calls, 0);
  assert.equal(
    await nativeClockReply('start a timer', { role: 'owner', enabled: true, execute }),
    null,
  );
});

test('ordinary memory commands follow the enabled skill and never appear in guest menus', async () => {
  const { menuCommands, commandReply } =
    await import('../packages/skills/src/telegram/commands.mjs');
  const custom = [{ name: 'remember', action: 'reply', access: 'all', text: 'old alias' }];
  assert.equal(menuCommands(custom, 'owner', false, false).length, 7);
  assert.equal(menuCommands(custom, 'owner', false, true).length, 8);
  assert.equal(menuCommands(custom, 'guest', true, true).length, 7);
  assert.match(commandReply('/help', 'owner', 'en', [], false, true), /\/recall query/);
  assert(!commandReply('/help', 'guest', 'en', custom, true, true).includes('/remember'));
});

test('hierarchical menu renders only available categories and safe callbacks', async () => {
  const { inlineMenu, callbackRole } = await import('../packages/skills/src/telegram/commands.mjs');
  const custom = [{ name: 'hello', action: 'reply', access: 'owner', text: 'private reply' }];
  const options = { role: 'owner', lang: 'ru', clocksEnabled: true, memoryEnabled: true, custom };
  const home = inlineMenu('home', options);
  assert.deepEqual(Object.keys(home.actions), [
    'capri:n:clock',
    'capri:n:memory',
    'capri:n:custom',
    'capri:n:language',
    'capri:n:response',
    'capri:a:ping',
    'capri:a:status',
  ]);
  assert.equal(
    inlineMenu('language', { ...options, role: 'guest' }).actions['capri:a:lang_ru'].language,
    'ru',
  );
  const clock = inlineMenu('clock', options);
  assert.equal(clock.actions['capri:a:timers'].command, '/timers');
  assert.equal(clock.actions['capri:p:timer'].prompt, 'timer');
  assert(!clock.actions['capri:a:timer']);
  const notices = inlineMenu('notifications', options);
  assert(!notices.actions['capri:a:notify_on']);
  const memory = inlineMenu('memory', options);
  assert(!memory.actions['capri:a:remember']);
  assert(!memory.actions['capri:a:memory_on']);
  assert(!memory.actions['capri:a:memories']);
  assert.equal(memory.actions['capri:n:memory_confirm'].page, 'memory_confirm');
  assert.equal(
    inlineMenu('memory_confirm', options).actions['capri:a:memory_on'].command,
    '/memory_on',
  );
  const granted = inlineMenu('memory', { ...options, memoryAccess: true });
  assert.equal(granted.actions['capri:p:remember'].prompt, 'remember');
  assert.equal(granted.actions['capri:a:memory_off'].command, '/memory_off');
  assert.match(granted.text, /ВКЛ/);
  assert(!JSON.stringify(inlineMenu('custom', options)).includes('private reply'));
  const guest = { ...options, role: 'guest' };
  assert.equal(inlineMenu('clock', guest), null);
  assert.equal(inlineMenu('memory', guest), null);
  assert.equal(inlineMenu('custom', guest), null);
  assert.equal(inlineMenu('clock', { ...options, clocksEnabled: false }), null);
  const query = {
    id: 'query',
    data: 'capri:n:clock',
    from: { id: 111, is_bot: false },
    message: {
      chat: { id: 111, type: 'private' },
      from: { id: 123, is_bot: true },
      message_id: 7,
      date: 101,
    },
  };
  assert.equal(callbackRole(query, config, '123'), 'owner');
  assert.equal(callbackRole({ ...query, from: { id: 222, is_bot: false } }, config, '123'), null);
  assert.equal(callbackRole({ ...query, data: 'capri:a:../../shell' }, config, '123'), null);
});

test('saved token placeholder is not required as an input and language menu is localized', async () => {
  const input = { token: '', ownerId: '111', guestId: '222', proxy: { mode: 'system', uri: '' } };
  assert.equal(connectionInputError(input, true), null);
  assert.equal(connectionInputError(input, false).field, 'token');
  const { menuCommands } = await import('../packages/skills/src/telegram/commands.mjs');
  assert.equal(
    menuCommands([], 'guest', false, false, 'ru').find((row) => row.command === 'language')
      .description,
    'Язык интерфейса бота',
  );
});

test('multi-guest configuration validates every account and accepts legacy pairing', () => {
  const { guestId, ...base } = config;
  const multi = { ...base, guestIds: ['222', '333'] };
  assert(validConfiguration(config));
  assert(validConfiguration(multi));
  assert(validConfiguration({ ...base, guestIds: [] }));
  for (const guestIds of [
    ['111'],
    ['222', '222'],
    ['bad'],
    [222],
    Array.from({ length: 17 }, (_, i) => String(500 + i)),
  ])
    assert(!validConfiguration({ ...base, guestIds }));
  assert(!validConfiguration({ ...multi, guestId }));
  assert.equal(roleFor(message(222), multi, 100), 'guest');
  assert.equal(roleFor(message(333), multi, 100), 'guest');
  assert.equal(roleFor(message(444), multi, 100), null);
  const input = { ...multi, token: '', proxy: { mode: 'system', uri: '' } };
  assert.equal(connectionInputError(input, true), null);
  assert.equal(connectionInputError({ ...input, guestIds: ['222', '222'] }, true).field, 'guest');
});

test('Settings restores the entire redacted guest list and displays its saved count', async () => {
  const panel = Object.create(TelegramPanel.prototype);
  const elements = new Map();
  panel.get = (name) => {
    if (!elements.has(name)) elements.set(name, { value: '', textContent: '', dataset: {} });
    return elements.get(name);
  };
  panel.ui = { text: (value) => value };
  panel.value = { configured: true };
  panel.statusEpoch = 0;
  panel.api = {
    telegramConnectionDetails: async () => ({
      ownerId: '111',
      guestIds: ['222', '333', '444'],
      guestDialogueEnabled: true,
      ownerDialogueEnabled: false,
      proxy: { mode: 'system', uri: '' },
    }),
  };
  await panel.loadConnectionDetails();
  assert.equal(panel.get('guest').value, '222\n333\n444');
  assert.equal(panel.get('guest-dialogue').checked, true);
  assert.equal(panel.get('owner-dialogue').checked, false);
  assert.equal(panel.get('guest-status').textContent, 'Saved guest accounts: 3');
  assert.deepEqual(parseGuestIds('222,333\n444'), ['222', '333', '444']);
  assert.deepEqual(savedGuestIds({ guestId: '222' }), ['222']);
  assert.deepEqual(savedGuestIds({ guestIds: [] }), []);
  assert.equal(panel.detailsLoaded, true);
});

test('response menu is localized, exposes only fixed personal preferences and never grants tools', async () => {
  const { inlineMenu, responsePreferences, menuCommands } =
    await import('../packages/skills/src/telegram/commands.mjs');
  for (const role of ['owner', 'guest']) {
    const view = inlineMenu('response', {
      role,
      lang: 'ru',
      response: { style: 'wild', length: 'brief', followups: 'necessary' },
    });
    assert.match(view.text, /Дерзкий/);
    assert.deepEqual(view.actions['capri:a:resp_style_business'], {
      response: { key: 'style', value: 'business' },
    });
    assert.deepEqual(view.actions['capri:a:resp_length_detailed'], {
      response: { key: 'length', value: 'detailed' },
    });
    assert.deepEqual(view.actions['capri:a:resp_followups_natural'], {
      response: { key: 'followups', value: 'natural' },
    });
    assert(!Object.values(view.actions).some((action) => action.command || action.prompt));
    assert(menuCommands([], role).some((row) => row.command === 'response'));
  }
  assert.deepEqual(responsePreferences({ style: 'shell', length: 12, followups: 'always' }), {
    style: 'default',
    length: 'auto',
    followups: 'necessary',
  });
});

test('new conversation is localized and visible only with trusted reset capability', async () => {
  const { inlineMenu, menuCommands, NATIVE_COMMAND_NAMES } =
    await import('../packages/skills/src/telegram/commands.mjs');
  for (const role of ['owner', 'guest']) {
    assert(!menuCommands([], role).some((row) => row.command === 'new'));
    assert.equal(
      menuCommands([], role, false, false, 'ru', true).find((row) => row.command === 'new')
        .description,
      'Начать новый диалог',
    );
    assert.equal(
      inlineMenu('home', { role, lang: 'en', newConversationEnabled: true }).actions['capri:a:new']
        .command,
      '/new',
    );
    assert(!inlineMenu('home', { role, lang: 'en' }).actions['capri:a:new']);
  }
  assert(NATIVE_COMMAND_NAMES.includes('new'));
  const custom = [{ name: 'new', action: 'reply', access: 'all', text: 'Not a reset' }];
  assert(!menuCommands(custom, 'guest').some((row) => row.command === 'custom'));
});

test('owner and guest dialogue permission are independent and legacy flags default off', () => {
  for (const ownerDialogueEnabled of [undefined, false, true]) {
    for (const guestDialogueEnabled of [undefined, false, true]) {
      const config = { ownerDialogueEnabled, guestDialogueEnabled };
      assert.equal(dialoguePermission(config, 'owner'), ownerDialogueEnabled === true);
      assert.equal(dialoguePermission(config, 'guest'), guestDialogueEnabled === true);
      assert.equal(dialoguePermission(config, 'unknown'), false);
    }
  }
  assert.equal(dialoguePermission(null, 'owner'), false);
});
