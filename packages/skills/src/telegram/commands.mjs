// SPDX-License-Identifier: GPL-3.0-only
// Pure, host-independent validation and deterministic Telegram commands.
export function positiveId(v){return typeof v==='string'&&/^[1-9]\d{0,15}$/.test(v)&&Number.isSafeInteger(Number(v));}
export function validConfiguration(v){return !!v&&typeof v==='object'&&['guestId,ownerId,token','guestId,ownerId,proxy,token'].includes(Object.keys(v).sort().join(','))&&validProxy(v.proxy)&&typeof v.token==='string'&&/^\d{1,16}:[A-Za-z0-9_-]{20,128}$/.test(v.token)&&positiveId(v.ownerId)&&(v.guestId===''||(positiveId(v.guestId)&&v.guestId!==v.ownerId));}
export function roleFor(message,config,since){
 if(message?.chat?.type!=='private'||message.from?.is_bot!==false||String(message.chat.id)!==String(message.from.id)||message.forward_origin||message.via_bot||message.business_connection_id||!Number.isInteger(message.date)||message.date<=since||typeof message.text!=='string'||!message.text.trim()||message.text.length>2000)return null;
 const id=String(message.from.id);
 return id===config.ownerId?'owner':config.guestId&&id===config.guestId?'guest':null;
}
export function commandReply(text,role,lang,custom=[]){
 if(!['owner','guest'].includes(role))return null;
 const ru=typeof lang==='string'&&(lang==='ru'||lang.startsWith('ru-'));
 const help=ru?'CapriCore Telegram (BETA). /ping — проверка связи; /status — состояние; /help — команды. Обычный диалог и управление ПК пока не подключены.':'CapriCore Telegram (BETA). /ping — connection check; /status — status; /help — commands. Conversation and PC control are not connected yet.';
 const trimmed = text.trim();
 const entry = custom.find(row => '/'+row.name === trimmed && (role === 'owner' || row.access === 'all'));
 if (entry) return entry.action === 'reply' ? entry.text : commandReply('/'+entry.action,role,lang);
 switch(trimmed){
 case '/start':case '/help':return [help,...custom.filter(row=>role==='owner'||row.access==='all').map(row=>'/'+row.name)].join('\n');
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

export function menuCommands(custom,role) {
  if (!['owner','guest'].includes(role)) return [];
  const builtins = [
    {command:'start',description:'Start CapriCore Telegram'},
    {command:'help',description:'List available commands'},
    {command:'ping',description:'Check connection'},
    {command:'status',description:'Show connection status'},
  ];
  const descriptions = {reply:'Custom reply',ping:'Check connection',status:'Show connection status'};
  return [...builtins,...custom.filter(row=>role==='owner'||row.access==='all').map(row=>({command:row.name,description:descriptions[row.action]}))];
}
