// SPDX-License-Identifier: GPL-3.0-only
// Actual owned Node child processes; no desktop reads/input.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {NativeObservationBackend} from '../integrations/desktop-actions/observation-backend.mjs';
import {ResidentObservationTransport} from '../integrations/desktop-actions/observation-transport.mjs';

const identity={windowId:'123',processId:String(process.pid)==='456'?'457':'456',startedAtTicks:'789'};
const value={ok:true,...identity,untrustedControls:[]};
const proof={...value,kind:'foreground-proof',hostStartedAtTicks:'123456789'};
const policy={maxAgeMs:30000,maxReads:10,faultBaseMs:10,maxBackoffMs:40,historyLimit:8};
const opts={stillAllowed:()=>true};
const script=String.raw`
const rl=require('node:readline').createInterface({input:process.stdin});
const cfg=JSON.parse(process.argv[1]);
rl.on('line',id=>{
  const i=Number(id)-1;
  const mode=cfg.modes[i]??'ok';
  if(mode==='hang')return;
  if(mode==='exit'){process.exit(3);return;}
  const v=cfg.values[i]??cfg.value;
  const seq=mode==='wrong'?String(Number(id)+1):mode==='repeat'?'1':id;
  process.stdout.write(seq+' '+JSON.stringify(v)+'\n');
  if(mode==='extra')process.stdout.write(seq+' '+JSON.stringify(v)+'\n');
});
`;
function fixture({proofs=[],metadataModes=[],uiaModes=[],timeoutMs=1500,unconfirmed=false}={}){
  const launches=[];
  const receipt={directory:path.resolve('.'),executable:'trusted-test-exe'};
  const b=new NativeObservationBackend({receipt,policy,probeMode:'resident',transportOptions:{timeoutMs,pollMs:10,closeTimeoutMs:unconfirmed?100:1000},
    verifyArtifact:r=>r.executable,
    spawnChild:(exe,args)=>{
      assert.equal(exe,receipt.executable);
      const meta=args[0]==='--metadata';
      if(meta)assert.deepEqual(args,['--metadata',String(process.pid)]);
      else assert.deepEqual(args,[identity.windowId,identity.processId,identity.startedAtTicks,String(process.pid),proof.hostStartedAtTicks]);
      let child;
      if(meta&&unconfirmed){
        // Owned transport double: emits a valid frame but never proves closure.
        child=new EventEmitter();
        child.stdin=new PassThrough();child.stdout=new PassThrough();child.stderr=new PassThrough();
        child.stdin.on('data',data=>child.stdout.write(String(data).trim()+' '+JSON.stringify(proof)+'\n'));
        child.kill=()=>true;
      }else child=spawn(process.execPath,['-e',script,JSON.stringify(meta?
        {value:proof,values:proofs,modes:metadataModes}:{value,values:[],modes:uiaModes})],
        {windowsHide:true,stdio:['pipe','pipe','pipe']});
      const row={meta,child,closed:false,requests:0};
      const write=child.stdin.write.bind(child.stdin);
      child.stdin.write=(...args)=>{row.requests++;return write(...args);};
      child.once('close',()=>{row.closed=true;});
      launches.push(row);return child;
    }});
  return {b,launches};
}
async function waitFor(fn){
  const deadline=Date.now()+3000;
  while(!fn()){if(Date.now()>deadline)throw Error('test deadline');await new Promise(r=>setTimeout(r,5));}
}
async function closed(f){await waitFor(()=>f.launches.every(x=>x.closed));}
test('resident metadata reused; four fresh proof requests and two native reads; both close before next owner',async()=>{
  const f=fixture(),a={},next={};f.b.begin(a);
  try{
    assert.deepEqual(await f.b.read(a,opts),value);
    assert.deepEqual(await f.b.read(a,opts),value);
    assert.deepEqual(f.launches.map(x=>[x.meta,x.requests]),[[true,4],[false,2]]);
    assert(f.b.status().metadataPresent);assert(!f.b.status().probePresent);
  }finally{await f.b.end(a);}
  await closed(f);f.b.begin(next);await f.b.read(next,opts);await f.b.end(next);
  assert.deepEqual(f.launches.map(x=>[x.meta,x.requests]),[[true,4],[false,2],[true,2],[false,1]]);
  await closed(f);
});
test('fresh after proof rejects changed HWND, PID, creation ticks or host ticks',async()=>{
  for(const changed of [{windowId:'124'},{processId:'987654'},{startedAtTicks:'790'},{hostStartedAtTicks:'999'}]){
    const f=fixture({proofs:[proof,{...proof,...changed}]}),a={};f.b.begin(a);
    try{await assert.rejects(f.b.read(a,opts));assert(f.b.status().invalid);await closed(f);}
    finally{await f.b.end(a);}
  }
});
test('metadata death before first proof rejects without starting UIA',async()=>{
  const f=fixture({metadataModes:['exit']}),a={};f.b.begin(a);
  try{await assert.rejects(f.b.read(a,opts));assert.equal(f.launches.length,1);assert(f.b.status().invalid);}
  finally{await f.b.end(a);}await closed(f);
});
test('metadata death after UIA reply prevents publication',async()=>{
  const f=fixture({metadataModes:['ok','exit']}),a={};f.b.begin(a);
  try{await assert.rejects(f.b.read(a,opts));assert(f.b.status().invalid);assert.equal(f.launches.length,2);}
  finally{await f.b.end(a);}await closed(f);
});
test('metadata failure independently cancels blocked UIA and rejects successor until closure',async()=>{
  const f=fixture({uiaModes:['hang']}),a={},next={};f.b.begin(a);
  const p=f.b.read(a,opts);const denied=assert.rejects(p);
  try{
    await waitFor(()=>f.launches.some(x=>!x.meta&&x.requests===1));
    f.launches[0].child.kill();
    await denied;assert(f.b.status().invalid);
    assert.throws(()=>f.b.begin(next));
  }finally{await f.b.end(a);}
  await closed(f);f.b.begin(next);await f.b.end(next);
});
test('unexpected idle metadata exit invalidates owner and closes idle UIA',async()=>{
  const f=fixture(),a={};f.b.begin(a);
  try{
    await f.b.read(a,opts);f.launches[0].child.kill();await closed(f);
    assert(f.b.status().invalid);await assert.rejects(f.b.read(a,opts));
  }finally{await f.b.end(a);}
});
test('metadata wrong and repeated sequence and timed out after proof fail closed',async()=>{
  for(const mode of ['wrong','repeat','hang']){
    const f=fixture({metadataModes:['ok',mode],timeoutMs:1000}),a={};f.b.begin(a);
    try{await assert.rejects(f.b.read(a,opts));assert(f.b.status().invalid);}
    finally{await f.b.end(a);}await closed(f);
  }
});
test('metadata permission revocation during blocked post proof retires both lanes',async()=>{
  const f=fixture({metadataModes:['ok','hang']}),a={};let allowed=true;f.b.begin(a);
  const p=f.b.read(a,{stillAllowed:()=>allowed});const denied=assert.rejects(p);
  try{await waitFor(()=>f.launches[0]?.requests===2);allowed=false;await denied;assert(f.b.status().invalid);}
  finally{await f.b.end(a);}await closed(f);
});
test('abort during first metadata proof closes lane; stop during post proof blocks overlap',async()=>{
  for(const post of [false,true]){
    const f=fixture({metadataModes:post?['ok','hang']:['hang']}),a={},next={},ctrl=new AbortController();f.b.begin(a);
    const p=f.b.read(a,{...opts,signal:ctrl.signal});const denied=assert.rejects(p);
    try{
      await waitFor(()=>f.launches[0]?.requests===(post?2:1));
      if(post){const end=f.b.end(a);assert.throws(()=>f.b.begin(next));await denied;await end;}
      else {ctrl.abort();await denied;await f.b.end(a);}
    }finally{await f.b.end(a);}
    await closed(f);f.b.begin(next);await f.b.end(next);
  }
});
test('wrong owner and concurrent operation cannot start or dispatch another metadata request',async()=>{
  const f=fixture({metadataModes:['hang']}),a={},ctrl=new AbortController();f.b.begin(a);
  try{
    await assert.rejects(f.b.read({},opts));assert.equal(f.launches.length,0);
    const p=f.b.read(a,{...opts,signal:ctrl.signal});const denied=assert.rejects(p);
    await assert.rejects(f.b.read(a,opts),{code:'OBSERVATION_BUSY'});
    assert.equal(f.launches.length,1);ctrl.abort();await denied;
  }finally{await f.b.end(a);}await closed(f);
});
test('unconfirmed metadata closure quarantines backend even when UIA closes',async()=>{
  const f=fixture({unconfirmed:true}),a={};f.b.begin(a);
  await f.b.read(a,opts);
  await assert.rejects(f.b.end(a),{code:'OBSERVATION_CLOSE_UNCONFIRMED'});
  assert(f.b.status().quarantined);assert(f.launches[1].closed);
  assert.throws(()=>f.b.begin({}));
});
test('independent metadata transport replies while a separate UIA transport is blocked',async()=>{
  const make=cfg=>spawn(process.execPath,['-e',script,JSON.stringify(cfg)],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  const m=new ResidentObservationTransport(make({value:proof,values:[],modes:[]}));
  const u=new ResidentObservationTransport(make({value,values:[],modes:['hang']}));
  const ctrl=new AbortController();
  const blocked=u.read({...opts,signal:ctrl.signal});const denied=assert.rejects(blocked);
  try{assert.deepEqual(await m.read(opts),proof);assert.deepEqual(await m.read(opts),proof);assert(m.usable&&u.usable);}
  finally{ctrl.abort();await denied;await Promise.all([m.close(),u.close()]);}
  assert(m.closed&&u.closed);
});
