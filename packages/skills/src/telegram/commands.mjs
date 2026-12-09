// SPDX-License-Identifier: GPL-3.0-only
// Pure, host-independent validation and deterministic Telegram commands.
export function positiveId(v){return typeof v==='string'&&/^[1-9]\d{0,15}$/.test(v)&&Number.isSafeInteger(Number(v));}
export function validConfiguration(v){return !!v&&typeof v==='object'&&['guestId,ownerId,token','guestId,ownerId,proxy,token'].includes(Object.keys(v).sort().join(','))&&validProxy(v.proxy)&&typeof v.token==='string'&&/^\d{1,16}:[A-Za-z0-9_-]{20,128}$/.test(v.token)&&positiveId(v.ownerId)&&(v.guestId===''||(positiveId(v.guestId)&&v.guestId!==v.ownerId));}
export function roleFor(message,config,since){
 if(message?.chat?.type!=='private'||message.from?.is_bot!==false||String(message.chat.id)!==String(message.from.id)||message.forward_origin||message.via_bot||message.business_connection_id||!Number.isInteger(message.date)||message.date<=since||typeof message.text!=='string'||!message.text.trim()||message.text.length>2000)return null;
 const id=String(message.from.id);
 return id===config.ownerId?'owner':config.guestId&&id===config.guestId?'guest':null;
}
export function commandReply(text,role,lang,custom=[],clocksEnabled=false,memoryEnabled=false){
 if(!['owner','guest'].includes(role))return null;
 const ru=typeof lang==='string'&&(lang==='ru'||lang.startsWith('ru-'));
 const help=ru?'CapriCore Telegram (BETA). /ping — проверка связи; /status — состояние; /help — команды. Обычный диалог и управление ПК пока не подключены.':'CapriCore Telegram (BETA). /ping — connection check; /status — status; /help — commands. Conversation and PC control are not connected yet.';
 const trimmed = text.trim();
 const entry = custom.find(row => !NATIVE_COMMAND_NAMES.includes(row.name) && '/'+row.name === trimmed && (role === 'owner' || row.access === 'all'));
 if (entry) return entry.action === 'reply' ? entry.text : commandReply('/'+entry.action,role,lang);
 switch(trimmed){
 case '/start':case '/help':return [help,...(role==='owner'&&clocksEnabled ? ['/timer 5m [title]','/remind 2m text','/timers','/remaining [ID]','/cancel_clock ID','/notify_on — send future timer and reminder titles to this chat','/notify_off','/notifications'] : []),...(role==='owner'&&memoryEnabled ? ['/memory_on — allow ordinary saved memory in Telegram','/remember text','/recall query','/memories','/memory_off'] : []),...custom.filter(row=>!NATIVE_COMMAND_NAMES.includes(row.name)&&(role==='owner'||row.access==='all')).map(row=>'/'+row.name)].join('\n');
 case '/ping':return 'PONG — CapriCore Telegram online';
 case '/status':return ru?'Telegram подключён. Доступ: '+(role==='owner'?'владелец':'гость')+'.':'Telegram connected. Access: '+role+'.';
 default:return ru?'На этом этапе доступны только команды /help, /ping и /status.':'Only /help, /ping and /status are available in this preview.';
 }
}
const phaseNames=["off","setup-required","connecting","connected","waiting","conflict","failed","stopped"];
export function validStatus(v){return !!v&&typeof v==='object'&&['configured,enabled,phase,sendFailures','configured,enabled,menuPhase,phase,sendFailures'].includes(Object.keys(v).sort().join(','))&&(v.menuPhase===undefined||['off','pending','synced','partial'].includes(v.menuPhase))&&typeof v.configured==='boolean'&&typeof v.enabled==='boolean'&&phaseNames.includes(v.phase)&&Number.isSafeInteger(v.sendFailures)&&v.sendFailures>=0;}

export function validCustomCommands(value) {
  if (!Array.isArray(value) || value.length > 20) return false;
  const names = new Set(['start', 'help', 'ping', 'status']);
  for (const row of value) {
    if (!row || Object.keys(row).sort().join(',') !== 'access,action,name,text' ||
        typeof row.name !== 'string' || !/^[a-z0-9_]{1,32}$/.test(row.name) ||
        names.has(row.name) || !['owner', 'all'].includes(row.access) ||
        !['reply', 'ping', 'status'].includes(row.action) ||
        typeof row.text !== 'string' || row.text.length > 1000 ||
        (row.action === 'reply' ? !row.text.trim() : row.text !== '')) return false;
    names.add(row.name);
  }
  return true;
}

export function proxyOptions(value) {
  if (!value || Object.keys(value).sort().join(',') !== 'mode,uri') throw Error('Invalid Telegram proxy settings.');
  if (['system','direct'].includes(value.mode) && value.uri === '') return {mode:value.mode};
  if (value.mode !== 'explicit' || typeof value.uri !== 'string' || value.uri.length > 256)
    throw Error('Invalid Telegram proxy settings.');
  const match = /^(http|https|socks5):\/\/([a-zA-Z0-9.-]+|\[[0-9a-fA-F:]+\]):([0-9]{1,5})\/?$/.exec(value.uri);
  if (!match || Number(match[3]) < 1 || Number(match[3]) > 65535)
    throw Error('Invalid Telegram proxy settings.');
  return {mode:'fixed_servers',proxyRules:match[1]+'://'+match[2]+':'+Number(match[3])};
}

function validProxy(value) { if (value === undefined) return true; try { proxyOptions(value); return true; } catch { return false; } }

export function menuCommands(custom, role, clocksEnabled = false, memoryEnabled = false) {
  if (!['owner', 'guest'].includes(role)) return [];
  return [
    { command: 'menu', description: 'Open CapriCore control panel' },
    { command: 'start', description: 'Start CapriCore Telegram' },
    { command: 'help', description: 'Open command categories' },
    { command: 'ping', description: 'Check connection' },
    { command: 'status', description: 'Show connection status' },
    ...(role === 'owner' && clocksEnabled ? [{ command: 'clock', description: 'Timers and reminders' }] : []),
    ...(role === 'owner' && memoryEnabled ? [{ command: 'memory', description: 'Ordinary owner memory' }] : []),
    ...(visibleCustom(custom, role).length ? [{ command: 'custom', description: 'Custom commands' }] : []),
  ];
}

const visibleCustom = (custom, role) => custom.filter((row) =>
  !NATIVE_COMMAND_NAMES.includes(row.name) && (role === 'owner' || row.access === 'all'));
export const MENU_ROUTES = Object.freeze({ '/start': 'home', '/help': 'home', '/menu': 'home', '/clock': 'clock', '/memory': 'memory', '/custom': 'custom' });

/** Menu rendering and callback allowlist are derived from the same current capability snapshot. */
export function inlineMenu(page, { role, lang, custom = [], clocksEnabled = false, memoryEnabled = false }) {
  if (!['owner', 'guest'].includes(role)) return null;
  const ru = isRussian(lang), say = (en, russian) => ru ? russian : en;
  const rows = [], actions = {};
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
  const copy = (label, text) => ({ text: label, copy_text: { text } });
  const owner = role === 'owner';
  const customRows = visibleCustom(custom, role);
  const allowClock = owner && clocksEnabled, allowMemory = owner && memoryEnabled;
  let text;
  if (page === 'home') {
    text = say('CapriCore · Control panel\nChoose a category.', 'CapriCore · Панель управления\nВыберите раздел.');
    if (allowClock) rows.push([nav(say('⏱ Timers and reminders', '⏱ Таймеры и напоминания'), 'clock')]);
    if (allowMemory) rows.push([nav(say('🧠 Memory', '🧠 Память'), 'memory')]);
    if (customRows.length) rows.push([nav(say('⚙ Custom commands', '⚙ Свои команды'), 'custom')]);
    rows.push([act(say('Connection check', 'Проверка связи'), 'ping'), act(say('Status', 'Статус'), 'status')]);
  } else if (page === 'clock' && allowClock) {
    text = say('⏱ Timers and reminders\nCopy a template, paste it into the chat and edit the parameters before sending.\n/timer 5m [title]\n/remind 2m text\n/cancel_clock ID', '⏱ Таймеры и напоминания\nСкопируйте шаблон, вставьте в чат и измените параметры перед отправкой.\n/timer 5m [название]\n/remind 2m текст\n/cancel_clock ID');
    rows.push([copy(say('Copy timer template', 'Шаблон таймера'), '/timer 5m'), copy(say('Copy reminder template', 'Шаблон напоминания'), '/remind 2m ')]);
    rows.push([act(say('Active clocks', 'Активные таймеры'), 'timers'), act(say('Remaining time', 'Осталось времени'), 'remaining')]);
    rows.push([copy(say('Copy cancel command', 'Шаблон отмены'), '/cancel_clock ')]);
    rows.push([nav(say('🔔 Notifications', '🔔 Уведомления'), 'notifications')]);
  } else if (page === 'notifications' && allowClock) {
    text = say('🔔 Notifications\nEnable only if future clock titles and reminder text may be sent to this chat. Copy and send /notify_on or /notify_off to change permission.', '🔔 Уведомления\nРазрешайте только если названия таймеров и текст напоминаний можно передавать в этот чат. Скопируйте и отправьте /notify_on или /notify_off.');
    rows.push([copy(say('Copy enable', 'Включить: копировать'), '/notify_on'), copy(say('Copy disable', 'Выключить: копировать'), '/notify_off')]);
    rows.push([act(say('Delivery status', 'Статус доставки'), 'notifications')]);
    rows.push([nav(say('‹ Timers', '‹ Таймеры'), 'clock')]);
  } else if (page === 'memory' && allowMemory) {
    text = say('🧠 Ordinary memory\nCopy and send /memory_on to authorize saved facts in this chat. Private Memory is excluded.\n/remember text\n/recall query\n/memory_off revokes access.', '🧠 Обычная память\nСкопируйте и отправьте /memory_on, чтобы разрешить передачу сохранённых фактов в этот чат. Private Memory недоступна.\n/remember текст\n/recall запрос\n/memory_off отзывает доступ.');
    rows.push([copy(say('Copy save template', 'Шаблон записи'), '/remember '), copy(say('Copy search template', 'Шаблон поиска'), '/recall ')]);
    rows.push([act(say('Saved facts', 'Сохранённые факты'), 'memories')]);
    rows.push([copy(say('Copy enable access', 'Разрешить: копировать'), '/memory_on'), copy(say('Copy revoke access', 'Отозвать: копировать'), '/memory_off')]);
  } else if (page === 'custom' && customRows.length) {
    text = say('⚙ Custom commands\nChoose an action.', '⚙ Свои команды\nВыберите действие.');
    for (const row of customRows) rows.push([act('/' + row.name, row.name)]);
  } else return null;
  if (page !== 'home') rows.push([nav(say('‹ Main menu', '‹ Главное меню'), 'home')]);
  return { text, markup: { inline_keyboard: rows }, actions };
}

export function callbackRole(query, config, botId) {
  const message = query?.message;
  if (typeof query?.id !== 'string' || !query.id || query.id.length > 128 ||
      typeof query.data !== 'string' || !/^capri:[na]:[a-z0-9_]{1,32}$/u.test(query.data) ||
      query.inline_message_id || query.game_short_name ||
      query.from?.is_bot !== false || message?.chat?.type !== 'private' ||
      String(message.chat.id) !== String(query.from.id) ||
      message.from?.is_bot !== true || String(message.from.id) !== botId ||
      !Number.isSafeInteger(message.message_id) || message.message_id <= 0 ||
      !Number.isInteger(message.date) || message.date <= 0 ||
      message.forward_origin || message.via_bot || message.business_connection_id) return null;
  const id = String(query.from.id);
  return id === config.ownerId ? 'owner' : id === config.guestId ? 'guest' : null;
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
export const NOTIFICATION_COMMAND_NAMES = Object.freeze(notificationCommands.map(({ command }) => command));
const memoryCommands = [
  { command: 'memory_on', description: 'Allow ordinary saved memory in this Telegram chat' },
  { command: 'memory_off', description: 'Revoke Telegram access to saved memory' },
  { command: 'remember', description: 'Save an explicit fact: /remember text' },
  { command: 'recall', description: 'Search saved facts: /recall query' },
  { command: 'memories', description: 'List recent ordinary saved facts' },
];
export const MEMORY_COMMAND_NAMES = Object.freeze(memoryCommands.map(({ command }) => command));
export const NATIVE_COMMAND_NAMES = Object.freeze([...CLOCK_COMMAND_NAMES, ...NOTIFICATION_COMMAND_NAMES, ...MEMORY_COMMAND_NAMES, 'menu', 'clock', 'memory', 'custom']);
const isRussian = (language) => typeof language === 'string' && (language === 'ru' || language.startsWith('ru-'));
const clockId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const active = (object) => ['running', 'paused', 'due'].includes(object.state);
const timeText = (ms) => {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0')).join(':');
};
function clockList(objects, ru) {
  const visible = objects.filter(active).slice(0, 10);
  if (!visible.length) return ru ? 'Нет активных таймеров и напоминаний.' : 'No active clocks.';
  const kinds = ru ? { timer: 'Таймер', reminder: 'Напоминание', stopwatch: 'Секундомер' } : { timer: 'Timer', reminder: 'Reminder', stopwatch: 'Stopwatch' };
  const states = ru ? { running: 'идёт', paused: 'пауза', due: 'завершён' } : { running: 'running', paused: 'paused', due: 'due' };
  return [ru ? 'Активные часы:' : 'Active clocks:', ...visible.map((row) =>
    kinds[row.kind] + (row.title ? ': ' + row.title.replace(/\s+/gu, ' ').slice(0, 65) : '') +
    ' · ' + states[row.state] + ' · ' +
    (Number.isFinite(row.remainingMs) ? timeText(row.remainingMs) : row.displayElapsed || '—') + '\nID: ' + row.id),
    ...(objects.filter(active).length > visible.length ? [ru ? 'Показаны первые 10.' : 'Showing the first 10.'] : []),
  ].join('\n');
}

/** Fixed command grammar. No LLM, arbitrary tools, settings changes or guest access. */
export async function nativeClockReply(text, { role, lang, enabled, execute, requestId, signal }) {
  const match = /^\/([a-z0-9_]+)(?:[ \t]+([\s\S]*))?$/u.exec(text.trim());
  if (!match || !CLOCK_COMMAND_NAMES.includes(match[1])) return null;
  const ru = isRussian(lang);
  if (role !== 'owner') return ru ? 'Команда недоступна.' : 'Command unavailable.';
  if (!enabled) return ru ? 'Включите навык таймеров в настройках CapriCore.' : 'Enable Timers and reminders in CapriCore Settings.';
  const [name, argument] = [match[1], (match[2] ?? '').trim()];
  let args;
  if (name === 'timer' || name === 'remind') {
    const duration = /^([1-9]\d{0,7})([smhd])(?:[ \t]+([^\r\n]+))?$/u.exec(argument);
    const title = duration?.[3]?.trim() ?? '';
    const seconds = duration ? Number(duration[1]) * { s: 1, m: 60, h: 3600, d: 86400 }[duration[2]] : 0;
    if (!duration || seconds > 366 * 86400 || title.length > 1000 || (name === 'remind' && !title))
      return ru ? 'Формат: /timer 5m [название] или /remind 2m текст. Единицы: s, m, h, d.' : 'Use /timer 5m [title] or /remind 2m text. Units: s, m, h, d.';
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
      const timers = rows.filter((row) => row?.kind === 'timer' && active(row) && Number.isFinite(row.remainingMs));
      if (timers.length !== 1) return clockList(timers, ru);
      return (ru ? 'Осталось: ' : 'Remaining: ') + timeText(timers[0].remainingMs) + '\nID: ' + timers[0].id;
    }
    if (result?.ok !== true || !clockId.test(result.object?.id ?? '') ||
        (name === 'cancel_clock' ? result.object.state !== 'cancelled' : result.object.kind !== (name === 'remind' ? 'reminder' : 'timer')))
      throw new Error('Clock operation not confirmed.');
    return (name === 'cancel_clock'
      ? (ru ? 'Отменено.' : 'Cancelled.')
      : (ru ? 'Создано: ' : 'Created: ') + timeText(result.object.remainingMs ?? args.seconds * 1000)) +
      '\nID: ' + result.object.id;
  } catch {
    return ru ? 'Операция не подтверждена. Проверьте /timers и настройки CapriCore; не повторяйте её вслепую.' : 'Operation not confirmed. Check /timers and CapriCore Settings before retrying.';
  }
}
