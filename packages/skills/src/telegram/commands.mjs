// SPDX-License-Identifier: GPL-3.0-only
// Pure, host-independent validation and deterministic Telegram commands.
export function positiveId(v){return typeof v==='string'&&/^[1-9]\d{0,15}$/.test(v)&&Number.isSafeInteger(Number(v));}
export function validConfiguration(v){return !!v&&typeof v==='object'&&Object.keys(v).sort().join(',')==='guestId,ownerId,token'&&typeof v.token==='string'&&/^\d{1,16}:[A-Za-z0-9_-]{20,128}$/.test(v.token)&&positiveId(v.ownerId)&&(v.guestId===''||(positiveId(v.guestId)&&v.guestId!==v.ownerId));}
export function roleFor(message,config,since){
 if(message?.chat?.type!=='private'||message.from?.is_bot!==false||String(message.chat.id)!==String(message.from.id)||message.forward_origin||message.via_bot||message.business_connection_id||!Number.isInteger(message.date)||message.date<=since||typeof message.text!=='string'||!message.text.trim()||message.text.length>2000)return null;
 const id=String(message.from.id);
 return id===config.ownerId?'owner':config.guestId&&id===config.guestId?'guest':null;
}
export function commandReply(text,role,lang){
 if(!['owner','guest'].includes(role))return null;
 const ru=typeof lang==='string'&&(lang==='ru'||lang.startsWith('ru-'));
 const help=ru?'CapriCore Telegram (BETA). /ping — проверка связи; /status — состояние; /help — команды. Обычный диалог и управление ПК пока не подключены.':'CapriCore Telegram (BETA). /ping — connection check; /status — status; /help — commands. Conversation and PC control are not connected yet.';
 switch(text.trim()){
 case '/start':case '/help':return help;
 case '/ping':return 'PONG — CapriCore Telegram online';
 case '/status':return ru?'Telegram подключён. Доступ: '+(role==='owner'?'владелец':'гость')+'.':'Telegram connected. Access: '+role+'.';
 default:return ru?'На этом этапе доступны только команды /help, /ping и /status.':'Only /help, /ping and /status are available in this preview.';
 }
}
const phaseNames=["off","setup-required","connecting","connected","waiting","conflict","failed","stopped"];
export function validStatus(v){return !!v&&typeof v==='object'&&Object.keys(v).sort().join(',')==='configured,enabled,phase,sendFailures'&&typeof v.configured==='boolean'&&typeof v.enabled==='boolean'&&phaseNames.includes(v.phase)&&Number.isSafeInteger(v.sendFailures)&&v.sendFailures>=0;}
