// SPDX-License-Identifier: GPL-3.0-only
// Pure, host-independent validation and deterministic Telegram commands.
export function positiveId(v) {
  return typeof v === 'string' && /^[1-9]\d{0,15}$/.test(v) && Number.isSafeInteger(Number(v));
}
export const MAX_TELEGRAM_GUESTS = 16;
export function guestIds(config) {
  return Array.isArray(config.guestIds) ? config.guestIds : config.guestId ? [config.guestId] : [];
}
// Separate explicit consent for each role. Missing legacy flags deny dialogue.
export function dialoguePermission(config, role) {
  return role === 'owner'
    ? config?.ownerDialogueEnabled === true
    : role === 'guest'
      ? config?.guestDialogueEnabled === true
      : false;
}
export function validConfiguration(v) {
  if (
    !v ||
    typeof v !== 'object' ||
    ![
      'guestId,ownerId,token',
      'guestId,ownerId,proxy,token',
      'guestIds,ownerId,token',
      'guestIds,ownerId,proxy,token',
    ].includes(
      Object.keys(v)
        .filter((key) => !['guestDialogueEnabled', 'ownerDialogueEnabled'].includes(key))
        .sort()
        .join(','),
    ) ||
    (Object.hasOwn(v, 'guestDialogueEnabled') && typeof v.guestDialogueEnabled !== 'boolean') ||
    (Object.hasOwn(v, 'ownerDialogueEnabled') && typeof v.ownerDialogueEnabled !== 'boolean') ||
    !validProxy(v.proxy) ||
    typeof v.token !== 'string' ||
    !/^\d{1,16}:[A-Za-z0-9_-]{20,128}$/.test(v.token) ||
    !positiveId(v.ownerId)
  )
    return false;
  if (Object.hasOwn(v, 'guestIds') ? !Array.isArray(v.guestIds) : typeof v.guestId !== 'string')
    return false;
  const ids = guestIds(v);
  return (
    ids.length <= MAX_TELEGRAM_GUESTS &&
    new Set(ids).size === ids.length &&
    Array.from(ids).every((id) => positiveId(id) && id !== v.ownerId)
  );
}
export function roleFor(message, config, since) {
  if (
    message?.chat?.type !== 'private' ||
    message.from?.is_bot !== false ||
    String(message.chat.id) !== String(message.from.id) ||
    message.forward_origin ||
    message.via_bot ||
    message.business_connection_id ||
    !Number.isInteger(message.date) ||
    message.date <= since ||
    typeof message.text !== 'string' ||
    !message.text.trim() ||
    message.text.length > 2000
  )
    return null;
  const id = String(message.from.id);
  return id === config.ownerId ? 'owner' : guestIds(config).includes(id) ? 'guest' : null;
}
export function commandReply(
  text,
  role,
  lang,
  custom = [],
  clocksEnabled = false,
  memoryEnabled = false,
) {
  if (!['owner', 'guest'].includes(role)) return null;
  const ru = typeof lang === 'string' && (lang === 'ru' || lang.startsWith('ru-'));
  const help = ru
    ? 'CapriCore Telegram (BETA). /ping — проверка связи; /status — состояние; /help — команды. Обычный диалог и управление ПК пока не подключены.'
    : 'CapriCore Telegram (BETA). /ping — connection check; /status — status; /help — commands. Conversation and PC control are not connected yet.';
  const trimmed = text.trim();
  const entry = custom.find(
    (row) =>
      !NATIVE_COMMAND_NAMES.includes(row.name) &&
      '/' + row.name === trimmed &&
      (role === 'owner' || row.access === 'all'),
  );
  if (entry)
    return entry.action === 'reply' ? entry.text : commandReply('/' + entry.action, role, lang);
  switch (trimmed) {
    case '/start':
    case '/help':
      return [
        help,
        ...(role === 'owner' && clocksEnabled
          ? [
              '/timer 5m [title]',
              '/remind 2m text',
              '/timers',
              '/remaining [ID]',
              '/cancel_clock ID',
              '/notify_on — send future timer and reminder titles to this chat',
              '/notify_off',
              '/notifications',
            ]
          : []),
        ...(role === 'owner' && memoryEnabled
          ? [
              '/memory_on — allow ordinary saved memory in Telegram',
              '/remember text',
              '/recall query',
              '/memories',
              '/memory_off',
            ]
          : []),
        ...custom
          .filter(
            (row) =>
              !NATIVE_COMMAND_NAMES.includes(row.name) &&
              (role === 'owner' || row.access === 'all'),
          )
          .map((row) => '/' + row.name),
      ].join('\n');
    case '/ping':
      return 'PONG — CapriCore Telegram online';
    case '/status':
      return ru
        ? 'Telegram подключён. Доступ: ' + (role === 'owner' ? 'владелец' : 'гость') + '.'
        : 'Telegram connected. Access: ' + role + '.';
    default:
      return ru
        ? 'На этом этапе доступны только команды /help, /ping и /status.'
        : 'Only /help, /ping and /status are available in this preview.';
  }
}
const phaseNames = [
  'off',
  'setup-required',
  'connecting',
  'connected',
  'waiting',
  'conflict',
  'failed',
  'stopped',
];
export function validStatus(v) {
  return (
    !!v &&
    typeof v === 'object' &&
    [
      'configured,enabled,phase,sendFailures',
      'configured,enabled,menuPhase,phase,sendFailures',
    ].includes(Object.keys(v).sort().join(',')) &&
    (v.menuPhase === undefined || ['off', 'pending', 'synced', 'partial'].includes(v.menuPhase)) &&
    typeof v.configured === 'boolean' &&
    typeof v.enabled === 'boolean' &&
    phaseNames.includes(v.phase) &&
    Number.isSafeInteger(v.sendFailures) &&
    v.sendFailures >= 0
  );
}

export function validCustomCommands(value) {
  if (!Array.isArray(value) || value.length > 20) return false;
  const names = new Set(['start', 'help', 'ping', 'status']);
  for (const row of value) {
    if (
      !row ||
      Object.keys(row).sort().join(',') !== 'access,action,name,text' ||
      typeof row.name !== 'string' ||
      !/^[a-z0-9_]{1,32}$/.test(row.name) ||
      names.has(row.name) ||
      !['owner', 'all'].includes(row.access) ||
      !['reply', 'ping', 'status'].includes(row.action) ||
      typeof row.text !== 'string' ||
      row.text.length > 1000 ||
      (row.action === 'reply' ? !row.text.trim() : row.text !== '')
    )
      return false;
    names.add(row.name);
  }
  return true;
}

export function proxyOptions(value) {
  if (!value || Object.keys(value).sort().join(',') !== 'mode,uri')
    throw Error('Invalid Telegram proxy settings.');
  if (['system', 'direct'].includes(value.mode) && value.uri === '') return { mode: value.mode };
  if (value.mode !== 'explicit' || typeof value.uri !== 'string' || value.uri.length > 256)
    throw Error('Invalid Telegram proxy settings.');
  const match = /^(http|https|socks5):\/\/([a-zA-Z0-9.-]+|\[[0-9a-fA-F:]+\]):([0-9]{1,5})\/?$/.exec(
    value.uri,
  );
  if (!match || Number(match[3]) < 1 || Number(match[3]) > 65535)
    throw Error('Invalid Telegram proxy settings.');
  return {
    mode: 'fixed_servers',
    proxyRules: match[1] + '://' + match[2] + ':' + Number(match[3]),
  };
}

function validProxy(value) {
  if (value === undefined) return true;
  try {
    proxyOptions(value);
    return true;
  } catch {
    return false;
  }
}

export const RESPONSE_CHOICES = Object.freeze({
  style: Object.freeze(['default', 'neutral', 'romantic', 'business', 'wild']),
  length: Object.freeze(['auto', 'brief', 'detailed']),
  followups: Object.freeze(['necessary', 'natural']),
});
export function responsePreferences(value) {
  return Object.fromEntries(
    Object.entries(RESPONSE_CHOICES).map(([key, choices]) => [
      key,
      choices.includes(value?.[key]) ? value[key] : choices[0],
    ]),
  );
}

export function menuCommands(
  custom,
  role,
  clocksEnabled = false,
  memoryEnabled = false,
  lang = 'en',
  newConversationEnabled = false,
) {
  if (!['owner', 'guest'].includes(role)) return [];
  const say = (en, ru) => (isRussian(lang) ? ru : en);
  return [
    {
      command: 'menu',
      description: say('Open CapriCore control panel', 'Панель управления CapriCore'),
    },
    {
      command: 'start',
      description: say('Start CapriCore Telegram', 'Запустить CapriCore Telegram'),
    },
    { command: 'help', description: say('Open command categories', 'Разделы команд') },
    { command: 'ping', description: say('Check connection', 'Проверить связь') },
    { command: 'status', description: say('Show connection status', 'Статус подключения') },
    { command: 'language', description: say('Bot interface language', 'Язык интерфейса бота') },
    {
      command: 'response',
      description: say('Personal response settings', 'Личные настройки ответов'),
    },
    ...(newConversationEnabled
      ? [{ command: 'new', description: say('Start a new conversation', 'Начать новый диалог') }]
      : []),
    ...(role === 'owner' && clocksEnabled
      ? [{ command: 'clock', description: say('Timers and reminders', 'Таймеры и напоминания') }]
      : []),
    ...(role === 'owner' && memoryEnabled
      ? [
          {
            command: 'memory',
            description: say('Ordinary owner memory', 'Обычная память владельца'),
          },
        ]
      : []),
    ...(visibleCustom(custom, role).length
      ? [{ command: 'custom', description: say('Custom commands', 'Свои команды') }]
      : []),
  ];
}

const visibleCustom = (custom, role) =>
  custom.filter(
    (row) => !NATIVE_COMMAND_NAMES.includes(row.name) && (role === 'owner' || row.access === 'all'),
  );
export const MENU_ROUTES = Object.freeze({
  '/start': 'home',
  '/help': 'home',
  '/menu': 'home',
  '/clock': 'clock',
  '/memory': 'memory',
  '/custom': 'custom',
  '/language': 'language',
  '/response': 'response',
});

/** Menu rendering and callback allowlist are derived from the same current capability snapshot. */
export function inlineMenu(
  page,
  {
    role,
    lang,
    custom = [],
    clocksEnabled = false,
    memoryEnabled = false,
    memoryAccess = false,
    notificationsEnabled = false,
    languageMode = 'auto',
    response = {},
    newConversationEnabled = false,
  },
) {
  if (!['owner', 'guest'].includes(role)) return null;
  const ru = isRussian(lang),
    say = (en, russian) => (ru ? russian : en);
  const rows = [],
    actions = {};
  const nav = (label, target) => {
    const data = 'capri:n:' + target;
    actions[data] = { page: target };
    return { text: label, callback_data: data };
  };
  const act = (label, command) => {
    const data = 'capri:a:' + command;
    actions[data] = { command: '/' + command };
    return { text: label, callback_data: data };
  };
  const prompt = (label, command) => {
    const data = 'capri:p:' + command;
    actions[data] = { prompt: command };
    return { text: label, callback_data: data };
  };
  const owner = role === 'owner';
  const customRows = visibleCustom(custom, role);
  const allowClock = owner && clocksEnabled,
    allowMemory = owner && memoryEnabled;
  let text;
  if (page === 'home') {
    text = say(
      'CapriCore · Control panel\nChoose a category.',
      'CapriCore · Панель управления\nВыберите раздел.',
    );
    if (allowClock)
      rows.push([nav(say('⏱ Timers and reminders', '⏱ Таймеры и напоминания'), 'clock')]);
    if (allowMemory) rows.push([nav(say('🧠 Memory', '🧠 Память'), 'memory')]);
    if (customRows.length) rows.push([nav(say('⚙ Custom commands', '⚙ Свои команды'), 'custom')]);
    rows.push([nav(say('🌐 Language', '🌐 Язык'), 'language')]);
    rows.push([nav(say('💬 Response settings', '💬 Настройки ответов'), 'response')]);
    if (newConversationEnabled) rows.push([act(say('New conversation', 'Новый диалог'), 'new')]);
    rows.push([
      act(say('Connection check', 'Проверка связи'), 'ping'),
      act(say('Status', 'Статус'), 'status'),
    ]);
  } else if (page === 'language') {
    text =
      say('Bot interface language: ', 'Язык интерфейса бота: ') +
      languageMode +
      '\n' +
      say(
        'Choose your own interface language. Model replies follow your conversation.',
        'Выберите язык своего интерфейса. Ответы модели следуют языку разговора.',
      );
    rows.push(
      ['auto', 'ru', 'en'].map((mode) => {
        const data = 'capri:a:lang_' + mode;
        actions[data] = { language: mode };
        return {
          text:
            (mode === languageMode ? '✓ ' : '') +
            { auto: 'Auto', ru: 'Русский', en: 'English' }[mode],
          callback_data: data,
        };
      }),
    );
  } else if (page === 'response') {
    const current = responsePreferences(response);
    const labels = {
      default: owner ? say('Desktop default', 'Как в Desktop') : say('Default', 'По умолчанию'),
      neutral: say('Neutral', 'Нейтральный'),
      romantic: say('Romantic', 'Романтический'),
      business: say('Business', 'Деловой'),
      wild: say('Wild', 'Дерзкий'),
      auto: say('Auto', 'Авто'),
      brief: say('Brief', 'Кратко'),
      detailed: say('Detailed', 'Подробно'),
      necessary: say('Only when needed', 'Только по необходимости'),
      natural: say('Natural', 'Естественные'),
    };
    text =
      say('💬 Personal response settings', '💬 Личные настройки ответов') +
      '\n' +
      say('Style: ', 'Стиль: ') +
      labels[current.style] +
      '\n' +
      say('Length: ', 'Длина: ') +
      labels[current.length] +
      '\n' +
      say('Follow-up questions: ', 'Встречные вопросы: ') +
      labels[current.followups] +
      '\n' +
      say('Applies only to your Telegram replies.', 'Действует только на ваши ответы в Telegram.');
    const option = (key, value) => {
      const data = 'capri:a:resp_' + key + '_' + value;
      actions[data] = { response: { key, value } };
      return { text: (current[key] === value ? '✓ ' : '') + labels[value], callback_data: data };
    };
    rows.push([option('style', 'default'), option('style', 'neutral')]);
    rows.push([option('style', 'romantic'), option('style', 'business'), option('style', 'wild')]);
    rows.push(RESPONSE_CHOICES.length.map((value) => option('length', value)));
    rows.push(RESPONSE_CHOICES.followups.map((value) => option('followups', value)));
  } else if (page === 'clock' && allowClock) {
    text = say(
      '⏱ Timers and reminders\nChoose an action. Direct commands also work: /timer 5m [title], /remind 2m text.',
      '⏱ Таймеры и напоминания\nВыберите действие. Прямые команды также работают: /timer 5m [название], /remind 2m текст.',
    );
    rows.push([
      prompt(say('Create timer', 'Создать таймер'), 'timer'),
      prompt(say('Create reminder', 'Напоминание'), 'remind'),
    ]);
    rows.push([
      act(say('Active clocks', 'Активные таймеры'), 'timers'),
      act(say('Remaining time', 'Осталось времени'), 'remaining'),
    ]);
    rows.push([prompt(say('Cancel clock', 'Отменить таймер'), 'cancel_clock')]);
    rows.push([nav(say('🔔 Notifications', '🔔 Уведомления'), 'notifications')]);
  } else if (page === 'notifications' && allowClock) {
    text = say(
      '🔔 Notifications\nDelivery: ' +
        (notificationsEnabled ? 'ON' : 'OFF') +
        '\nFuture timer titles and reminder text are sent only when enabled.',
      '🔔 Уведомления\nДоставка: ' +
        (notificationsEnabled ? 'ВКЛ' : 'ВЫКЛ') +
        '\nНазвания таймеров и текст напоминаний отправляются только с разрешения.',
    );
    rows.push([
      notificationsEnabled
        ? act(say('Disable delivery', 'Отключить доставку'), 'notify_off')
        : nav(say('Enable delivery', 'Включить доставку'), 'notify_confirm'),
    ]);
    rows.push([act(say('Delivery status', 'Статус доставки'), 'notifications')]);
    rows.push([nav(say('‹ Timers', '‹ Таймеры'), 'clock')]);
  } else if (page === 'notify_confirm' && allowClock && !notificationsEnabled) {
    text = say(
      'Allow future timer titles and reminder text to be sent to this Telegram chat?',
      'Разрешить передачу названий будущих таймеров и текста напоминаний в этот чат Telegram?',
    );
    rows.push([
      act(say('Confirm enable', 'Подтвердить'), 'notify_on'),
      nav(say('❌ Cancel', '❌ Отмена'), 'notifications'),
    ]);
  } else if (page === 'memory' && allowMemory) {
    text = say(
      '🧠 Ordinary memory\nTelegram access: ' +
        (memoryAccess ? 'ON' : 'OFF') +
        '\nPrivate Memory is excluded.',
      '🧠 Обычная память\nДоступ из Telegram: ' +
        (memoryAccess ? 'ВКЛ' : 'ВЫКЛ') +
        '\nPrivate Memory недоступна.',
    );
    if (memoryAccess) {
      rows.push([
        prompt(say('Save fact', 'Запомнить'), 'remember'),
        prompt(say('Search facts', 'Найти'), 'recall'),
      ]);
      rows.push([act(say('Saved facts', 'Сохранённые факты'), 'memories')]);
      rows.push([act(say('Revoke access', 'Отозвать доступ'), 'memory_off')]);
    } else rows.push([nav(say('Allow access', 'Разрешить доступ'), 'memory_confirm')]);
  } else if (page === 'memory_confirm' && allowMemory && !memoryAccess) {
    text = say(
      'Allow ordinary saved facts from CapriCore to be sent to this Telegram chat? Private Memory remains inaccessible.',
      'Разрешить передачу обычных сохранённых фактов CapriCore в этот чат Telegram? Private Memory останется недоступной.',
    );
    rows.push([
      act(say('Confirm access', 'Подтвердить'), 'memory_on'),
      nav(say('❌ Cancel', '❌ Отмена'), 'memory'),
    ]);
  } else if (page === 'custom' && customRows.length) {
    text = say('⚙ Custom commands\nChoose an action.', '⚙ Свои команды\nВыберите действие.');
    for (const row of customRows) rows.push([act('/' + row.name, row.name)]);
  } else return null;
  if (page !== 'home') rows.push([nav(say('‹ Main menu', '‹ Главное меню'), 'home')]);
  return { text, markup: { inline_keyboard: rows }, actions };
}

export function callbackRole(query, config, botId) {
  const message = query?.message;
  if (
    typeof query?.id !== 'string' ||
    !query.id ||
    query.id.length > 128 ||
    typeof query.data !== 'string' ||
    !/^capri:[nap]:[a-z0-9_]{1,32}$/u.test(query.data) ||
    query.inline_message_id ||
    query.game_short_name ||
    query.from?.is_bot !== false ||
    message?.chat?.type !== 'private' ||
    String(message.chat.id) !== String(query.from.id) ||
    message.from?.is_bot !== true ||
    String(message.from.id) !== botId ||
    !Number.isSafeInteger(message.message_id) ||
    message.message_id <= 0 ||
    !Number.isInteger(message.date) ||
    message.date <= 0 ||
    message.forward_origin ||
    message.via_bot ||
    message.business_connection_id
  )
    return null;
  const id = String(query.from.id);
  return id === config.ownerId ? 'owner' : guestIds(config).includes(id) ? 'guest' : null;
}

const clockCommands = [
  { command: 'timer', description: 'Start a timer: /timer 5m [title]' },
  { command: 'remind', description: 'Create a reminder: /remind 2m text' },
  { command: 'timers', description: 'List active timers, reminders and stopwatches' },
  { command: 'remaining', description: 'Read remaining time: /remaining [ID]' },
  { command: 'cancel_clock', description: 'Cancel a clock: /cancel_clock ID' },
];
export const CLOCK_COMMAND_NAMES = Object.freeze(clockCommands.map(({ command }) => command));
const notificationCommands = [
  { command: 'notify_on', description: 'Allow future timer and reminder titles in Telegram' },
  { command: 'notify_off', description: 'Disable automatic Telegram notifications' },
  { command: 'notifications', description: 'Show notification delivery status' },
];
export const NOTIFICATION_COMMAND_NAMES = Object.freeze(
  notificationCommands.map(({ command }) => command),
);
const memoryCommands = [
  { command: 'memory_on', description: 'Allow ordinary saved memory in this Telegram chat' },
  { command: 'memory_off', description: 'Revoke Telegram access to saved memory' },
  { command: 'remember', description: 'Save an explicit fact: /remember text' },
  { command: 'recall', description: 'Search saved facts: /recall query' },
  { command: 'memories', description: 'List recent ordinary saved facts' },
];
export const MEMORY_COMMAND_NAMES = Object.freeze(memoryCommands.map(({ command }) => command));
export const NATIVE_COMMAND_NAMES = Object.freeze([
  ...CLOCK_COMMAND_NAMES,
  ...NOTIFICATION_COMMAND_NAMES,
  ...MEMORY_COMMAND_NAMES,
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
const isRussian = (language) =>
  typeof language === 'string' && (language === 'ru' || language.startsWith('ru-'));
const clockId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const active = (object) => ['running', 'paused', 'due'].includes(object.state);
const timeText = (ms) => {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
};
function clockList(objects, ru) {
  const visible = objects.filter(active).slice(0, 10);
  if (!visible.length) return ru ? 'Нет активных таймеров и напоминаний.' : 'No active clocks.';
  const kinds = ru
    ? { timer: 'Таймер', reminder: 'Напоминание', stopwatch: 'Секундомер' }
    : { timer: 'Timer', reminder: 'Reminder', stopwatch: 'Stopwatch' };
  const states = ru
    ? { running: 'идёт', paused: 'пауза', due: 'завершён' }
    : { running: 'running', paused: 'paused', due: 'due' };
  return [
    ru ? 'Активные часы:' : 'Active clocks:',
    ...visible.map(
      (row) =>
        kinds[row.kind] +
        (row.title ? ': ' + row.title.replace(/\s+/gu, ' ').slice(0, 65) : '') +
        ' · ' +
        states[row.state] +
        ' · ' +
        (Number.isFinite(row.remainingMs) ? timeText(row.remainingMs) : row.displayElapsed || '—') +
        '\nID: ' +
        row.id,
    ),
    ...(objects.filter(active).length > visible.length
      ? [ru ? 'Показаны первые 10.' : 'Showing the first 10.']
      : []),
  ].join('\n');
}

/** Fixed command grammar. No LLM, arbitrary tools, settings changes or guest access. */
export async function nativeClockReply(text, { role, lang, enabled, execute, requestId, signal }) {
  const match = /^\/([a-z0-9_]+)(?:[ \t]+([\s\S]*))?$/u.exec(text.trim());
  if (!match || !CLOCK_COMMAND_NAMES.includes(match[1])) return null;
  const ru = isRussian(lang);
  if (role !== 'owner') return ru ? 'Команда недоступна.' : 'Command unavailable.';
  if (!enabled)
    return ru
      ? 'Включите навык таймеров в настройках CapriCore.'
      : 'Enable Timers and reminders in CapriCore Settings.';
  const [name, argument] = [match[1], (match[2] ?? '').trim()];
  let args;
  if (name === 'timer' || name === 'remind') {
    const duration = /^([1-9]\d{0,7})([smhd])(?:[ \t]+([^\r\n]+))?$/u.exec(argument);
    const title = duration?.[3]?.trim() ?? '';
    const seconds = duration
      ? Number(duration[1]) * { s: 1, m: 60, h: 3600, d: 86400 }[duration[2]]
      : 0;
    if (!duration || seconds > 366 * 86400 || title.length > 1000 || (name === 'remind' && !title))
      return ru
        ? 'Формат: /timer 5m [название] или /remind 2m текст. Единицы: s, m, h, d.'
        : 'Use /timer 5m [title] or /remind 2m text. Units: s, m, h, d.';
    args = { action: name, seconds, ...(title ? { title } : {}) };
  } else if (name === 'timers') {
    if (argument) return 'Usage: /timers';
    args = { action: 'status' };
  } else if (name === 'remaining') {
    if (argument && !clockId.test(argument)) return 'Usage: /remaining [ID from /timers]';
    args = argument ? { action: 'status', id: argument } : { action: 'status' };
  } else {
    if (!clockId.test(argument)) return 'Usage: /cancel_clock ID (from /timers)';
    args = { action: 'cancel', id: argument };
  }
  try {
    signal?.throwIfAborted();
    const result = await execute(requestId, args, signal);
    signal?.throwIfAborted();
    if (name === 'timers') {
      if (!Array.isArray(result?.objects)) throw new Error('Missing clock result.');
      return clockList(result.objects, ru);
    }
    if (name === 'remaining') {
      const rows = argument ? [result] : result?.objects;
      if (!Array.isArray(rows)) throw new Error('Missing clock result.');
      const timers = rows.filter(
        (row) => row?.kind === 'timer' && active(row) && Number.isFinite(row.remainingMs),
      );
      if (timers.length !== 1) return clockList(timers, ru);
      return (
        (ru ? 'Осталось: ' : 'Remaining: ') +
        timeText(timers[0].remainingMs) +
        '\nID: ' +
        timers[0].id
      );
    }
    if (
      result?.ok !== true ||
      !clockId.test(result.object?.id ?? '') ||
      (name === 'cancel_clock'
        ? result.object.state !== 'cancelled'
        : result.object.kind !== (name === 'remind' ? 'reminder' : 'timer'))
    )
      throw new Error('Clock operation not confirmed.');
    return (
      (name === 'cancel_clock'
        ? ru
          ? 'Отменено.'
          : 'Cancelled.'
        : (ru ? 'Создано: ' : 'Created: ') +
          timeText(result.object.remainingMs ?? args.seconds * 1000)) +
      '\nID: ' +
      result.object.id
    );
  } catch {
    return ru
      ? 'Операция не подтверждена. Проверьте /timers и настройки CapriCore; не повторяйте её вслепую.'
      : 'Operation not confirmed. Check /timers and CapriCore Settings before retrying.';
  }
}

/** Fixed input prompts: only a reply to the specific bot message can supply an argument. */
export function commandPrompt(command, lang) {
  const ru = isRussian(lang);
  const prompts = {
    timer: [
      'Reply with duration and optional title, e.g. 5m Tea.',
      'Ответьте длительностью и необязательным названием, например 5m Чай.',
    ],
    remind: [
      'Reply with duration and reminder text, e.g. 2m Check test.',
      'Ответьте длительностью и текстом, например 2m Проверить тест.',
    ],
    cancel_clock: [
      'Reply with the exact clock ID from Active clocks.',
      'Ответьте точным ID из списка активных таймеров.',
    ],
    remember: [
      'Reply with one fact to save (no credentials).',
      'Ответьте одним фактом для сохранения (без секретов).',
    ],
    recall: ['Reply with search text.', 'Ответьте поисковым текстом.'],
  };
  return Object.hasOwn(prompts, command)
    ? prompts[command][ru ? 1 : 0] +
        (ru ? '\nИспользуйте «Ответить» на это сообщение.' : '\nUse Reply on this message.')
    : null;
}
