// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {NativeObservationBackend,parseEventForegroundProof} from '../integrations/desktop-actions/observation-backend.mjs';
import {ResidentObservationTransport} from '../integrations/desktop-actions/observation-transport.mjs';
import {ComputerControl} from '../apps/desktop/computer-control.mjs';
const identity={windowId:'123',processId:String(process.pid)==='456'?'457':'456',startedAtTicks:'789'};
const value={ok:true,...identity,untrustedTitle:'Fixture',executable:'C:/Fixture.exe',x:10,y:10,width:400,height:300,
  displayBounds:{x:0,y:0,width:1920,height:1080},desktopSurfaces:[],untrustedControls:[]};
const proof={ok:true,...identity,kind:'foreground-proof',hostStartedAtTicks:'123456789',untrustedControls:[],
  monitorReady:true,monitorGeneration:'a'.repeat(32),foregroundEpoch:'0',callbackLagMs:0};
const policy={maxAgeMs:30000,maxReads:10,faultBaseMs:10,maxBackoffMs:40,historyLimit:8};
const script=String.raw`
const rl=require('node:readline').createInterface({input:process.stdin});
const cfg=JSON.parse(process.argv[1]);
rl.on('close',()=>process.exit(cfg.closeCode??0));
rl.on('line',id=>{
  const index=Number(id)-1;const mode=cfg.modes[index];
  if(mode==='hang')return;
  if(mode==='exit')process.exit(92);
  process.stdout.write((mode==='wrong'?String(Number(id)+1):mode==='repeat'?'1':id)+' '+JSON.stringify(cfg.values[index]??cfg.value)+'\n');
});
`;
function fixture({proofs=[],modes=[],uiaModes=[],afterFirst,timeoutMs=1500,closeCode=0}={}){
  const workers=[];let bridgeCalls=0,permitted=true,escape;
  const backend=new NativeObservationBackend({receipt:{directory:path.resolve('.'),executable:'stub'},policy,
    transportOptions:{timeoutMs,pollMs:10,closeTimeoutMs:1000},verifyArtifact:r=>r.executable,
    spawnChild:(_exe,args)=>{
      const meta=args[0]==='--metadata-event';
      if(meta)assert.deepEqual(args,['--metadata-event',String(process.pid)]);
      const child=spawn(process.execPath,['-e',script,JSON.stringify(meta?
        {value:proof,values:proofs,modes,closeCode}:{value,values:[],modes:uiaModes})],{stdio:['pipe','pipe','pipe'],windowsHide:true});
      const row={meta,child,requests:0,closed:false};workers.push(row);
      const write=child.stdin.write.bind(child.stdin);child.stdin.write=(...a)=>{row.requests++;return write(...a);};
      child.once('close',()=>row.closed=true);return child;
    }});
  const facade={requiresObservationEpoch:true,begin:o=>backend.begin(o),end:o=>backend.end(o),
    abandonObservation:o=>backend.abandonObservation(o),
    read:async(o,opts)=>{const v=await backend.read(o,opts);if(opts.observation.phase==='first')await afterFirst?.();return v;}};
  const control=new ComputerControl({observationBackend:facade,allowed:()=>permitted,canStart:()=>true,currentTurn:()=>1,
    bridge:async()=>{bridgeCalls++;throw Error('legacy forbidden');},visionAvailable:()=>false,
    registerEscape:stop=>{escape=stop;return true;},unregisterEscape:()=>{},showBorder:async()=>{},hideBorder:async()=>{}});
  return {backend,control,workers,bridgeCalls:()=>bridgeCalls,deny:()=>{permitted=false;},escape:()=>escape()};
}
const opts={stillAllowed:()=>true};
const step=(f,o,token,phase,extra={})=>f.backend.read(o,{...opts,...extra,observation:{token,phase}});
async function waitFor(fn){const end=Date.now()+4000;while(!fn()){if(Date.now()>end)throw Error('test deadline');await new Promise(r=>setTimeout(r,5));}}
test('strict event proof schema, readiness and generation required',()=>{
  assert.equal(parseEventForegroundProof(proof,String(process.pid)).foregroundEpoch,'0');
  for(const changed of [{monitorReady:false},{monitorGeneration:'bad'},{foregroundEpoch:'01'},{foregroundEpoch:'9223372036854775808'},
    {callbackLagMs:-1},{callbackLagMs:60001},{extra:true},{hostStartedAtTicks:'bad'}])
    assert.throws(()=>parseEventForegroundProof({...proof,...changed},String(process.pid)));
});
test('actual ComputerControl binds two reads and final proof; no internal proof or action capability',async()=>{
  const f=fixture();try{
    await f.control.begin('Observe fixture');
    const v=await f.control.execute({action:'observe',vision:false});
    assert.equal(v.readOnly,true);assert.equal(f.control.session.target,null);
    assert.deepEqual(f.workers.map(w=>[w.meta,w.requests]),[[true,5],[false,2]]);
    assert(!/foregroundEpoch|monitorGeneration|callbackLagMs/.test(JSON.stringify(v)));
    assert.equal(f.backend.status().logicalPending,false);assert.equal(f.backend.status().monitorReady,true);
    await f.control.execute({action:'observe',vision:false});
    assert.deepEqual(f.workers.map(w=>w.requests),[10,4]);
  }finally{await f.control.stop();}
  assert(f.workers.every(w=>w.closed));assert.equal(f.bridgeCalls(),0);
});
for(const [name,index,change] of [
  ['A-B during first read',1,{windowId:'124',foregroundEpoch:'1'}],
  ['A-B-A during first read',1,{foregroundEpoch:'2'}],
  ['rapid switches between reads',2,{foregroundEpoch:'6'}],
  ['A-B-A during second read',3,{foregroundEpoch:'2'}],
  ['late delivered event at publication',4,{foregroundEpoch:'2',callbackLagMs:40}],
  ['monitor generation changed',2,{monitorGeneration:'b'.repeat(32)}],
  ['malformed final proof',4,{monitorReady:false}],
]){
  test(name+' denies whole logical observe',async()=>{
    const proofs=Array.from({length:5},()=>proof);proofs[index]={...proof,...change};
    const f=fixture({proofs});try{
      await f.control.begin('Observe fixture');
      await assert.rejects(f.control.execute({action:'observe',vision:false}));
      assert(f.backend.status().invalid);assert.equal(f.backend.status().monitorReady,false);assert.equal(f.control.session.target,null);assert.equal(f.bridgeCalls(),0);
      assert(f.workers.every(w=>w.closed));
    }finally{await f.control.stop();}
  });
}
test('missing, skipped or foreign logical scope fails closed',async()=>{
  for(const phase of ['second','publish','foreign']){
    const f=fixture(),o={},t={};f.backend.begin(o);
    try{
      if(phase==='foreign'){await step(f,o,t,'first');await assert.rejects(step(f,o,{},'second'));}
      else await assert.rejects(step(f,o,t,phase));
      assert(f.backend.status().invalid);
    }finally{await f.backend.end(o);}
  }
});
test('epoch can advance between complete observes; regression is rejected',async()=>{
  const p={...proof,foregroundEpoch:'2'},f=fixture({proofs:[proof,proof,proof,proof,proof,p,p,p,p,p,proof]}),o={};
  f.backend.begin(o);
  try{
    for(let i=0;i<2;i++){const t={};await step(f,o,t,'first');await step(f,o,t,'second');assert.equal(await step(f,o,t,'publish'),true);}
    await assert.rejects(step(f,o,{},'first'));assert(f.backend.status().invalid);
  }finally{await f.backend.end(o);}
});
test('hook setup failure and wrong/repeated frame fail without publication',async()=>{
  for(const modes of [['exit'],['ok','wrong'],['ok','repeat']]){
    const f=fixture({modes});try{await f.control.begin('Observe fixture');await assert.rejects(f.control.execute({action:'observe',vision:false}));
      assert(f.backend.status().invalid);assert(f.workers.every(w=>w.closed));
    }finally{await f.control.stop();}
  }
});
test('message pump process death during blocked UIA cancels both lanes',async()=>{
  const f=fixture({uiaModes:['hang']}),o={};f.backend.begin(o);
  const denied=assert.rejects(step(f,o,{},'first'));
  try{await waitFor(()=>f.workers.some(w=>!w.meta&&w.requests));f.workers[0].child.kill();await denied;assert(f.backend.status().invalid);}
  finally{await f.backend.end(o);}
  assert(f.workers.every(w=>w.closed));
});
test('abort, revoke and Escape during final proof prevent publication',async()=>{
  for(const kind of ['abort','revoke','escape']){
    const f=fixture({modes:['ok','ok','ok','ok','hang']}),ctrl=new AbortController();
    try{
      await f.control.begin('Observe fixture');
      const denied=assert.rejects(f.control.execute({action:'observe',vision:false},ctrl.signal));
      await waitFor(()=>f.workers[0]?.requests===5);
      if(kind==='abort')ctrl.abort();else if(kind==='revoke')f.deny();else await f.escape();
      await denied;
    }finally{await f.control.stop();}
    assert(f.workers.every(w=>w.closed));assert.equal(f.bridgeCalls(),0);
  }
});
test('failed host work between reads abandons scope and retires both lanes',async()=>{
  const f=fixture({afterFirst:()=>{throw Error('host failed');}});
  try{await f.control.begin('Observe fixture');await assert.rejects(f.control.execute({action:'observe',vision:false}));
    assert(f.backend.status().invalid);assert(f.workers.every(w=>w.closed));
  }finally{await f.control.stop();}
});
test('confirmed closure permits new owner and new logical scope',async()=>{
  const f=fixture(),o={};f.backend.begin(o);
  const t={};await step(f,o,t,'first');await step(f,o,t,'second');await step(f,o,t,'publish');await f.backend.end(o);
  const n={};f.backend.begin(n);const u={};
  try{await step(f,n,u,'first');await step(f,n,u,'second');assert(await step(f,n,u,'publish'));}
  finally{await f.backend.end(n);}
  assert(f.workers.every(w=>w.closed));
});

test('unhealthy native event teardown prevents successor even after process closure',async()=>{
  const f=fixture({closeCode:92}),o={},t={};f.backend.begin(o);
  await step(f,o,t,'first');await step(f,o,t,'second');await step(f,o,t,'publish');
  await assert.rejects(f.backend.end(o),{code:'OBSERVATION_CLOSE_UNCONFIRMED'});
  assert(f.backend.status().quarantined);assert(f.workers.every(w=>w.closed));assert.throws(()=>f.backend.begin({}));
});

test('event metadata transport remains independent while separate UIA transport blocks',async()=>{
  const make=cfg=>spawn(process.execPath,['-e',script,JSON.stringify(cfg)],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  const m=new ResidentObservationTransport(make({value:proof,values:[proof,{...proof,foregroundEpoch:'2'}],modes:[]}));
  const u=new ResidentObservationTransport(make({value,values:[],modes:['hang']}));
  const ctrl=new AbortController();
  const denied=assert.rejects(u.read({...opts,signal:ctrl.signal}));
  try{
    assert.equal(parseEventForegroundProof(await m.read(opts),String(process.pid)).foregroundEpoch,'0');
    assert.equal(parseEventForegroundProof(await m.read(opts),String(process.pid)).foregroundEpoch,'2');
    assert(m.usable&&u.usable);
  }finally{ctrl.abort();await denied;await Promise.all([m.close(),u.close()]);}
  assert(m.closed&&u.closed);
});
