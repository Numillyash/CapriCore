// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TelegramService } from '../apps/desktop/telegram-service.mjs';
import { TimeService } from '../packages/runtime/src/time/service.mjs';
import { nativeClockReply } from '../packages/skills/src/telegram/commands.mjs';
import { timerSkill, timerClient } from '../packages/skills/src/timers/index.mjs';
import { CapriCore } from '../packages/core/src/index.mjs';

test('main-process bot: encrypted configuration, authorized commands, owner-only test, disable', async () => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'capri-telegram-'));
  let enabled=false, stored=null, updates=true;
  const calls=[], sends=[], menus=[], deleted=[];
  const cfg={token:'123:'+'a'.repeat(30),ownerId:'111',guestId:'222'};
  const storage={
    available:async()=>true,
    encrypt:async value=>{stored=value;return Buffer.from('fake-ciphertext');},
    decrypt:async bytes=>{assert.equal(bytes.toString(),'fake-ciphertext');return stored;},
  };
  const msg=id=>({chat:{id,type:'private'},from:{id,is_bot:false},date:102,text:'/ping'});
  const api=async(url,options)=>{
    assert(url.startsWith('https://api.telegram.org/bot'));
    assert.equal(options.redirect,'error');
    const method=url.split('/').at(-1), body=JSON.parse(options.body);
    calls.push(method);
    let result;
    if(method==='getMe')result={id:123,is_bot:true};
    else if(method==='getWebhookInfo')result={url:''};
    else if(method==='setMyCommands'){menus.push(body);result=true;}
    else if(method==='deleteMyCommands'){deleted.push(body);result=true;}
    else if(method==='getUpdates'){
      if(updates){updates=false;result=[{update_id:1,message:msg(111)},{update_id:2,message:msg(222)},{update_id:3,message:msg(333)}];}
      else return new Promise((_,reject)=>{
        if(options.signal.aborted)reject(new Error('abort'));
        else options.signal.addEventListener('abort',()=>reject(new Error('abort')),{once:true});
      });
    }else if(method==='sendMessage'){
      sends.push(body);
      result={message_id:sends.length,chat:{id:Number(body.chat_id)}};
    }else throw Error('Unexpected method');
    return Response.json({ok:true,result});
  };
  const service=new TelegramService({root,storage,enabled:()=>enabled,fetchImpl:api,now:()=>101000});
  try {
    assert.equal((await service.start()).phase,'off');
    assert.equal(calls.length,0);
    const custom=[{name:'hello',action:'reply',access:'owner',text:'Hello'}];
    assert.deepEqual(service.saveCommands(custom),custom);
    assert.deepEqual(service.listCommands(),custom);
    assert.throws(()=>service.saveCommands([{...custom[0],action:'shell'}]));
    const saved=await service.configure(cfg);
    assert(saved.configured&&!saved.enabled);
    assert(!JSON.stringify(saved).includes(cfg.token));
    assert(!fs.readFileSync(service.file,'utf8').includes(cfg.token));
    assert(!calls.includes('getUpdates'));
    enabled=true;await service.start();
    for(let i=0;i<100&&sends.length<2;i++)await new Promise(r=>setTimeout(r,5));
    assert.deepEqual(sends.map(x=>x.chat_id),['111','222']);
    assert(sends.every(x=>x.text.startsWith('PONG')));
    assert.equal(service.snapshot().menuPhase,'synced');
    assert.deepEqual(menus.map(x=>x.scope.chat_id).sort(),['111','222']);
    assert(menus.find(x=>x.scope.chat_id==='111').commands.some(x=>x.command==='hello'));
    assert(!menus.find(x=>x.scope.chat_id==='222').commands.some(x=>x.command==='hello'));
    assert(!JSON.stringify(menus).includes('Hello'));
    await service.test();
    assert.deepEqual(sends.map(x=>x.chat_id),['111','222','111']);
    enabled=false;await service.stop();
    assert.equal(service.snapshot().phase,'off');
    assert.equal(service.activeConfig,null);
    await service.disconnect();assert(!fs.existsSync(service.file));
    assert.deepEqual(deleted.map(x=>x.scope.chat_id).sort(),['111','222']);
  } finally {await service.close();fs.rmSync(root,{recursive:true,force:true});}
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
  const reply = (text, requestId, role = 'owner') => nativeClockReply(text, { role, enabled, execute, requestId });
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
    await assert.rejects(async () => client.execute('deny', { action: 'stopwatch' }, { source: 'telegram' }), /Unsupported/);
  } finally {
    await core.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
