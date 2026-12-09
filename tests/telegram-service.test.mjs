// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TelegramService } from '../apps/desktop/telegram-service.mjs';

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
