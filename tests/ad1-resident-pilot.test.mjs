// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {readFileSync} from 'node:fs';
import {residentPilotSource} from '../tools/verify/ad1-resident-source.mjs';
import {decodeResidentFrame,PilotTransport} from '../tools/verify/ad1-resident-transport.mjs';
const value={ok:true,windowId:'1',processId:'2',startedAtTicks:'3',untrustedControls:[]};
const frame=id=>id+' '+JSON.stringify(value)+'\n';
function child(){
  const c=new EventEmitter();
  c.stdout=new PassThrough();c.stderr=new PassThrough();c.stdin=new PassThrough();
  c.kills=0;c.kill=()=>{c.kills++;c.emit('close',1,null);};
  c.stdin.on('finish',()=>c.emit('close',0,null));return c;
}
test('stock algorithm preserved except selector and entry point',()=>{
  const stock=readFileSync(new URL('../integrations/desktop-actions/native/DesktopActions.cs',import.meta.url),'utf8');
  const generated=residentPilotSource(stock);
  const a=stock.slice(0,stock.indexOf('    [STAThread] static void Main(){'));
  assert(generated.startsWith(a.replace('var window=ComputerObservationWindow(q);','var window=PilotWindow();')));
  assert(generated.includes('var surfaces=Taskbars(window);'));
  const entry=generated.slice(generated.indexOf('    [STAThread] static void Main(string[] args)'));
  assert(entry.includes('"computer_state"'));assert(!entry.includes('Execute(command)'));
  assert.throws(()=>residentPilotSource(stock.replace('var window=ComputerObservationWindow(q);','broken')));
});
test('bounded frame with exact ID and valid envelope',()=>{
  assert.deepEqual(decodeResidentFrame(frame(1).trimEnd(),1),value);
  for(const s of ['2 '+JSON.stringify(value),'1 null','1 bad','1 '+'x'.repeat(65537)])assert.throws(()=>decodeResidentFrame(s,1));
});
test('fragmented replies and single pending request',async()=>{
  const c=child(),t=new PilotTransport(c),p=t.read();assert.throws(()=>t.read());
  c.stdout.write(frame(1).slice(0,9));c.stdout.write(frame(1).slice(9));
  assert.deepEqual(await p,value);
  const q=t.read();c.stdout.write(frame(2));assert.deepEqual(await q,value);
  await t.close();assert(t.closed&&t.exitCode===0);
});
test('wrong ID, extra frame and unsolicited bytes retire transport',async()=>{
  for(const reply of [frame(2),frame(1)+frame(2)]){
    const c=child(),t=new PilotTransport(c),p=t.read();
    c.stdout.write(reply);await assert.rejects(p);assert(t.dead&&c.kills===1);await t.close();
  }
  const c=child(),t=new PilotTransport(c);c.stdout.write('unexpected');assert(t.dead);await t.close();
});
test('revocation at delivery refuses valid reply',async()=>{
  const c=child();let allowed=true;
  const t=new PilotTransport(c,{stillAllowed:()=>allowed}),p=t.read();
  allowed=false;c.stdout.write(frame(1));await assert.rejects(p);assert(t.dead&&c.kills===1);await t.close();
});
test('abort and timeout retire without fallback',async()=>{
  for(const cancel of [true,false]){
    const c=child(),t=new PilotTransport(c,{timeoutMs:10}),a=new AbortController();
    const p=t.read({signal:a.signal});if(cancel)a.abort();
    await assert.rejects(p);assert(t.dead&&c.kills===1);await t.close();
  }
});
