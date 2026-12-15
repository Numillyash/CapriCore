// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {NativeObservationBackend} from '../integrations/desktop-actions/observation-backend.mjs';
import {takeL2Evidence,parseL2Result} from '../integrations/desktop-actions/observation-l2-contract.mjs';
const identity={windowId:'123',processId:String(process.pid)==='456'?'457':'456',startedAtTicks:'789'};
const runtimeId='42.123',digest='a'.repeat(64);
const control={id:runtimeId,type:'ControlType.Button',pageContent:false,browserAddress:false};
const native={ok:true,...identity,controlsTruncated:false,untrustedControls:[control],l2Evidence:[{runtimeId,digest}]};
const proof={ok:true,...identity,kind:'foreground-proof',hostStartedAtTicks:'123456789',untrustedControls:[],
  monitorReady:true,monitorGeneration:'a'.repeat(32),foregroundEpoch:'0',callbackLagMs:0};
const result={ok:true,...identity,kind:'l2-button',untrustedControls:[],status:'matched'};
const policy={maxAgeMs:30000,maxReads:10,faultBaseMs:10,maxBackoffMs:40,historyLimit:8};
const script=String.raw`
const rl=require('node:readline').createInterface({input:process.stdin});
const cfg=JSON.parse(process.argv[1]);
rl.on('line',id=>{
  const v=cfg.values[Number(id)-1]??cfg.value;
  if(v==='hang')return;
  process.stdout.write(id+' '+JSON.stringify(v)+'\n');
});
`;
function fixture({proofs=[],l3=native,l2=result,enabled=true,unconfirmed=false,edit=false,l2Replies=[],resident=false,targetedPolicy={}}={}){
  const workers=[];
  const b=new NativeObservationBackend({receipt:{directory:path.resolve('.'),executable:'stub'},policy,enableTargetedRead:enabled,targetedMode:resident?'resident':'one-shot',targetedPolicy,
    transportOptions:{timeoutMs:2000,pollMs:10,closeTimeoutMs:unconfirmed?100:1000},verifyArtifact:r=>r.executable,
    spawnChild:(_e,args)=>{
      const kind=args[0]==='--metadata-event'?'metadata':['--l2','--l2-edit','--l2-resident','--l2-edit-resident'].includes(args[0])?'l2':'l3';
      if(kind==='l2')assert.deepEqual(args,[(edit?'--l2-edit':'--l2')+(resident?'-resident':''),identity.windowId,identity.processId,identity.startedAtTicks,String(process.pid),proof.hostStartedAtTicks,runtimeId,digest]);
      if(kind==='l3'&&enabled)assert.equal(args[0],'--l3-evidence');
      const targetReply=l2Replies[workers.filter(w=>w.kind==='l2').length]??l2;
      let child;
      if(kind==='l2'&&unconfirmed){
        // No real process: simulate a transport that can reply but never
        // confirms process closure, even after kill.
        child=new EventEmitter();
        child.stdin=new PassThrough();child.stdout=new PassThrough();child.stderr=new PassThrough();
        child.stdin.on('data',data=>child.stdout.write(String(data).trim()+' '+JSON.stringify(l2)+'\n'));
        child.kill=()=>true;
      }else child=spawn(process.execPath,['-e',script,JSON.stringify({value:kind==='metadata'?proof:kind==='l2'?targetReply:l3,values:kind==='metadata'?proofs:kind==='l2'&&resident?l2Replies:[]})],{stdio:['pipe','pipe','pipe'],windowsHide:true});
      const w={kind,requests:0,closed:false,child};workers.push(w);
      const write=child.stdin.write.bind(child.stdin);child.stdin.write=(...a)=>{w.requests++;return write(...a);};child.once('close',()=>w.closed=true);
      return child;
    }});
  return {b,workers};
}
const opts={stillAllowed:()=>true};
async function observe(f,o){
  const token={};let v;
  for(const phase of ['first','second','publish'])v=await f.b.read(o,{...opts,observation:{token,phase}});
  return v;
}
async function waitFor(fn){const end=Date.now()+4000;while(!fn()){if(Date.now()>end)throw Error('test deadline');await new Promise(r=>setTimeout(r,5));}}
test('L2 evidence schema and public stripping require unique selected main-window button',()=>{
  const parsed=takeL2Evidence(native);assert(!Object.hasOwn(parsed.publicValue,'l2Evidence'));assert.equal(parsed.evidence.get(runtimeId),digest);
  for(const bad of [{...native,controlsTruncated:true},{...native,l2Evidence:[{runtimeId,digest:'bad'}]},
    {...native,l2Evidence:[{runtimeId,digest,extra:true}]},{...native,untrustedControls:[control,control]},
    {...native,untrustedControls:[{...control,surface:'taskbar'}]},{...native,untrustedControls:[{...control,pageContent:true}]},
    {...native,l2Evidence:Array(17).fill({runtimeId,digest})}])assert.throws(()=>takeL2Evidence(bad));
  assert.deepEqual(parseL2Result(result,identity),{status:'matched'});
  assert.throws(()=>parseL2Result({...result,actionAuthorized:true},identity));
});
test('explicit opt-in only, historical modes cannot enable L2',()=>{
  assert.throws(()=>new NativeObservationBackend({receipt:{directory:path.resolve('.'),executable:'x'},policy,probeMode:'resident',enableTargetedRead:true}));
});
test('fresh bind and recheck use separate closed workers and three proofs each; no evidence exposed',async()=>{
  const f=fixture(),o={};f.b.begin(o);
  try{
    const token={};
    const first=await f.b.read(o,{...opts,observation:{token,phase:'first'}});
    assert(!Object.hasOwn(first,'l2Evidence'));await assert.rejects(f.b.bindTarget(o,runtimeId,opts));
    const second=await f.b.read(o,{...opts,observation:{token,phase:'second'}});
    assert(!Object.hasOwn(second,'l2Evidence'));await f.b.read(o,{...opts,observation:{token,phase:'publish'}});
    const bound=await f.b.bindTarget(o,runtimeId,opts);assert.equal(bound.status,'matched');assert.equal(bound.readOnly,true);
    assert.deepEqual(Object.keys(bound.token),[]);assert(f.workers[2].closed);
    assert.deepEqual(await f.b.readTarget(o,bound.token,opts),{status:'matched',readOnly:true,kind:'button-state'});
    assert.deepEqual(f.workers.map(w=>[w.kind,w.requests]),[['metadata',11],['l3',2],['l2',1],['l2',1]]);
    assert(f.workers.filter(w=>w.kind==='l2').every(w=>w.closed));assert(!f.b.status().l2Present);
  }finally{await f.b.end(o);}assert(f.workers.every(w=>w.closed));
});
test('owner, fabricated token, absent runtime, new observe and successor cannot reuse binding',async()=>{
  const f=fixture(),o={},n={};f.b.begin(o);
  let token;try{
    await assert.rejects(f.b.bindTarget(o,runtimeId,opts));await observe(f,o);
    await assert.rejects(f.b.bindTarget({},runtimeId,opts));await assert.rejects(f.b.bindTarget(o,'99',opts));
    token=(await f.b.bindTarget(o,runtimeId,opts)).token;
    await assert.rejects(f.b.readTarget(o,{},opts));await observe(f,o);
    await assert.rejects(f.b.readTarget(o,token,opts));
  }finally{await f.b.end(o);}
  f.b.begin(n);try{await observe(f,n);await assert.rejects(f.b.readTarget(n,token,opts));}finally{await f.b.end(n);}
});
test('epoch change since accepted L3 rejects before native targeted dispatch',async()=>{
  const f=fixture({proofs:[proof,proof,proof,proof,proof,{...proof,foregroundEpoch:'2'}]}),o={};f.b.begin(o);
  try{await observe(f,o);await assert.rejects(f.b.bindTarget(o,runtimeId,opts),{code:'OBSERVATION_FOREGROUND_CHANGED'});
    assert(f.b.status().invalid);assert(!f.workers.some(w=>w.kind==='l2'));
  }finally{await f.b.end(o);}
});
test('epoch drift during targeted read or final proof denies result',async()=>{
  for(const index of [6,7]){
    const proofs=Array.from({length:8},()=>proof);proofs[index]={...proof,foregroundEpoch:'2'};
    const f=fixture({proofs}),o={};f.b.begin(o);
    try{await observe(f,o);await assert.rejects(f.b.bindTarget(o,runtimeId,opts));assert(f.b.status().invalid);}
    finally{await f.b.end(o);}assert(f.workers.every(w=>w.closed));
  }
});
test('nonmatched results never mint token or retain latest evidence',async()=>{
  for(const status of ['missing','ambiguous','identity-mismatch','unavailable','unsupported','provider-error','budget']){
    const f=fixture({l2:{...result,status}}),o={};f.b.begin(o);
    try{await observe(f,o);const v=await f.b.bindTarget(o,runtimeId,opts);assert.equal(v.status,status);assert(!Object.hasOwn(v,'token'));
      await assert.rejects(f.b.bindTarget(o,runtimeId,opts));
    }finally{await f.b.end(o);}
  }
});
test('abort and revoke while L2 blocked close all owned lanes',async()=>{
  for(const abort of [true,false]){
    const f=fixture({l2:'hang'}),o={},ctrl=new AbortController();let allowed=true;f.b.begin(o);
    try{await observe(f,o);const denied=assert.rejects(f.b.bindTarget(o,runtimeId,{signal:ctrl.signal,stillAllowed:()=>allowed}));
      await waitFor(()=>f.workers.some(w=>w.kind==='l2'&&w.requests));if(abort)ctrl.abort();else allowed=false;
      await denied;assert(f.b.status().invalid);
    }finally{await f.b.end(o);}assert(f.workers.every(w=>w.closed));
  }
});
test('stop while L2 blocked prevents overlapping successor and confirms closure',async()=>{
  const f=fixture({l2:'hang'}),o={};f.b.begin(o);
  await observe(f,o);const denied=assert.rejects(f.b.bindTarget(o,runtimeId,opts));
  await waitFor(()=>f.workers.some(w=>w.kind==='l2'&&w.requests));
  const ending=f.b.end(o);assert.throws(()=>f.b.begin({}));await denied;await ending;
  assert(f.workers.every(w=>w.closed));assert(!f.b.status().active);
});
test('default backend rejects L2 before starting any helper',async()=>{
  const f=fixture({enabled:false}),o={};f.b.begin(o);
  try{await assert.rejects(f.b.bindTarget(o,runtimeId,opts));assert.equal(f.workers.length,0);}
  finally{await f.b.end(o);}
});

test('denied or aborted L3 attempt by current owner destroys previous L2 binding',async()=>{
  for(const abort of [false,true]){
    const f=fixture(),o={},controller=new AbortController();f.b.begin(o);
    try{
      await observe(f,o);const bound=await f.b.bindTarget(o,runtimeId,opts);
      if(abort)controller.abort();
      await assert.rejects(f.b.read(o,{signal:controller.signal,stillAllowed:()=>abort,observation:{token:{},phase:'first'}}),
        {code:'OBSERVATION_CANCELLED'});
      assert(f.b.status().invalid);
      await assert.rejects(f.b.readTarget(o,bound.token,opts));
    }finally{await f.b.end(o);}
    assert(f.workers.every(w=>w.closed));
  }
});
test('unconfirmed L2 closure quarantines backend and closes other lanes independently',async()=>{
  const f=fixture({unconfirmed:true}),o={};f.b.begin(o);
  await observe(f,o);
  await assert.rejects(f.b.bindTarget(o,runtimeId,opts),{code:'OBSERVATION_CLOSE_UNCONFIRMED'});
  assert(f.b.status().quarantined);assert(f.workers.filter(w=>w.kind!=='l2').every(w=>w.closed));
  await assert.rejects(f.b.end(o),{code:'OBSERVATION_CLOSE_UNCONFIRMED'});
  assert.throws(()=>f.b.begin({}));
});
test('default full observe uses original L3 launch, no L2 evidence or dispatch',async()=>{
  const {l2Evidence,...stock}=native;
  const f=fixture({enabled:false,l3:stock}),o={};f.b.begin(o);
  try{
    await observe(f,o);
    await assert.rejects(f.b.bindTarget(o,runtimeId,opts));
    assert.deepEqual(f.workers.map(w=>[w.kind,w.requests]),[['metadata',5],['l3',2]]);
  }finally{await f.b.end(o);}
  assert(f.workers.every(w=>w.closed));
});

const editNative={...native,untrustedControls:[{...control,type:'ControlType.Edit',editable:true}]};
const editResult={...result,kind:'l2-edit',valueIsReadOnly:false};
const editNegative=status=>({...result,kind:'l2-edit',status});
test('Edit evidence derives type from selected L3, not caller selector',()=>{
  const parsed=takeL2Evidence(editNative);
  assert.equal(parsed.types.get(runtimeId),'edit');
  assert.equal(parsed.evidence.get(runtimeId),digest);
  assert(!Object.hasOwn(parsed.publicValue,'l2Evidence'));
  assert.throws(()=>takeL2Evidence({...editNative,untrustedControls:[{...editNative.untrustedControls[0],editable:'yes'}]}));
  assert.equal(takeL2Evidence(native).types.get(runtimeId),'button');
});
test('Edit result schema permits only boolean state on matched and no contents',()=>{
  for(const flag of [false,true])
    assert.deepEqual(parseL2Result({...editResult,valueIsReadOnly:flag},identity,'edit'),{status:'matched',valueIsReadOnly:flag});
  for(const raw of [{...editResult,valueIsReadOnly:'false'},{...editResult,valueIsReadOnly:null},
    {...editResult,value:'private'},{...editResult,kind:'l2-button'},result,
    {...editResult,status:'missing'},editNegative('matched')])
    assert.throws(()=>parseL2Result(raw,identity,'edit'));
  assert.throws(()=>parseL2Result(editResult,identity,'button'));
  assert.throws(()=>parseL2Result({...result,status:'state-changed'},identity,'button'));
  assert.deepEqual(parseL2Result(editNegative('state-changed'),identity,'edit'),{status:'state-changed'});
});
test('Edit binding survives writable to readonly to writable, returns no text or action authority',async()=>{
  const f=fixture({edit:true,l3:editNative,l2Replies:[editResult,{...editResult,valueIsReadOnly:true},editResult]}),o={};f.b.begin(o);
  try{
    await observe(f,o);
    const bound=await f.b.bindTarget(o,runtimeId,opts);
    assert.deepEqual(Object.keys(bound).sort(),['kind','readOnly','status','token','valueIsReadOnly']);
    assert.equal(bound.kind,'edit-state');assert.equal(bound.valueIsReadOnly,false);assert.equal(bound.readOnly,true);
    assert.deepEqual(await f.b.readTarget(o,bound.token,opts),{status:'matched',valueIsReadOnly:true,readOnly:true,kind:'edit-state'});
    assert.deepEqual(await f.b.readTarget(o,bound.token,opts),{status:'matched',valueIsReadOnly:false,readOnly:true,kind:'edit-state'});
    assert.deepEqual(f.workers.map(w=>[w.kind,w.requests]),[['metadata',14],['l3',2],['l2',1],['l2',1],['l2',1]]);
  }finally{await f.b.end(o);}assert(f.workers.every(w=>w.closed));
});
test('Edit state drift, pattern loss and identity mismatch revoke binding without boolean result',async()=>{
  for(const status of ['state-changed','unavailable','identity-mismatch']){
    const f=fixture({edit:true,l3:editNative,l2Replies:[editResult,editNegative(status)]}),o={};f.b.begin(o);
    try{
      await observe(f,o);const bound=await f.b.bindTarget(o,runtimeId,opts);
      assert.deepEqual(await f.b.readTarget(o,bound.token,opts),{status,readOnly:true,kind:'edit-state'});
      await assert.rejects(f.b.readTarget(o,bound.token,opts));await assert.rejects(f.b.bindTarget(o,runtimeId,opts));
    }finally{await f.b.end(o);}
  }
});
test('cross-type Edit worker reply and injected text fail closed and retire both lanes',async()=>{
  for(const raw of [result,{...editResult,value:'must-not-publish'}]){
    const f=fixture({edit:true,l3:editNative,l2:raw}),o={};f.b.begin(o);
    try{await observe(f,o);await assert.rejects(f.b.bindTarget(o,runtimeId,opts),{code:'OBSERVATION_L2_EVIDENCE_INVALID'});
      assert(f.b.status().invalid);assert(f.workers.every(w=>w.closed));
    }finally{await f.b.end(o);}
  }
});
test('Edit final epoch drift denies freshly sampled state',async()=>{
  const proofs=Array.from({length:8},()=>proof);proofs[7]={...proof,foregroundEpoch:'2'};
  const f=fixture({edit:true,l3:editNative,l2:editResult,proofs}),o={};f.b.begin(o);
  try{await observe(f,o);await assert.rejects(f.b.bindTarget(o,runtimeId,opts),{code:'OBSERVATION_FOREGROUND_CHANGED'});
    assert(f.b.status().invalid);assert(f.workers.every(w=>w.closed));
  }finally{await f.b.end(o);}
});

test('resident L2 reuses one target-scoped worker with fresh numeric requests and proofs',async()=>{
  const f=fixture({resident:true}),o={};f.b.begin(o);
  try{
    await observe(f,o);const v=await f.b.bindTarget(o,runtimeId,opts);
    for(let i=0;i<3;i++)assert.equal((await f.b.readTarget(o,v.token,opts)).status,'matched');
    assert.deepEqual(f.workers.map(w=>[w.kind,w.requests]),[['metadata',17],['l3',2],['l2',4]]);
    assert(!f.workers[2].closed&&f.b.status().l2Present&&f.b.status().l2Reads===4);
  }finally{await f.b.end(o);}assert(f.workers.every(w=>w.closed));
});
test('resident Edit rereads mutable state and retires on semantic nonmatch',async()=>{
  const f=fixture({resident:true,edit:true,l3:editNative,l2Replies:[editResult,{...editResult,valueIsReadOnly:true},editResult,editNegative('ambiguous')]}),o={};f.b.begin(o);
  try{
    await observe(f,o);const v=await f.b.bindTarget(o,runtimeId,opts);
    assert.equal(v.valueIsReadOnly,false);
    assert.equal((await f.b.readTarget(o,v.token,opts)).valueIsReadOnly,true);
    assert.equal((await f.b.readTarget(o,v.token,opts)).valueIsReadOnly,false);
    assert.equal((await f.b.readTarget(o,v.token,opts)).status,'ambiguous');
    assert(f.workers[2].closed&&!f.b.status().l2Present);await assert.rejects(f.b.readTarget(o,v.token,opts));
  }finally{await f.b.end(o);}
});
test('resident L2 closes on new L3 and rebind before successor worker',async()=>{
  const f=fixture({resident:true}),o={};f.b.begin(o);
  try{
    await observe(f,o);const a=await f.b.bindTarget(o,runtimeId,opts);
    const b=await f.b.bindTarget(o,runtimeId,opts);assert(f.workers[2].closed&&!f.workers[3].closed);
    await assert.rejects(f.b.readTarget(o,a.token,opts));await observe(f,o);
    assert(f.workers[3].closed&&!f.b.status().l2Present);await assert.rejects(f.b.readTarget(o,b.token,opts));
  }finally{await f.b.end(o);}
});
test('resident L2 idle process death invalidates owner and closes other lanes',async()=>{
  const f=fixture({resident:true}),o={};f.b.begin(o);
  try{
    await observe(f,o);const v=await f.b.bindTarget(o,runtimeId,opts);f.workers[2].child.kill();
    await waitFor(()=>f.b.status().invalid&&f.workers.every(w=>w.closed));
    await assert.rejects(f.b.readTarget(o,v.token,opts));
  }finally{await f.b.end(o);}
});
test('resident L2 absolute idle lifetime retires all lanes',async()=>{
  const f=fixture({resident:true,targetedPolicy:{maxAgeMs:1000}}),o={};f.b.begin(o);
  try{
    await observe(f,o);const v=await f.b.bindTarget(o,runtimeId,opts);
    await waitFor(()=>f.b.status().invalid&&f.workers.every(w=>w.closed));
    await assert.rejects(f.b.readTarget(o,v.token,opts));
  }finally{await f.b.end(o);}
});
test('resident L2 bounded reads reject rather than silently respawn',async()=>{
  const f=fixture({resident:true,targetedPolicy:{maxReads:2}}),o={};f.b.begin(o);
  try{
    await observe(f,o);const v=await f.b.bindTarget(o,runtimeId,opts);await f.b.readTarget(o,v.token,opts);
    await assert.rejects(f.b.readTarget(o,v.token,opts),{code:'OBSERVATION_L2_UNAVAILABLE'});
    assert(f.b.status().invalid&&f.workers.every(w=>w.closed));assert.equal(f.workers.length,3);
  }finally{await f.b.end(o);}
});
test('resident L2 epoch drift or stop while blocked never publishes or respawns',async()=>{
  for(const stop of [false,true]){
    const f=fixture({resident:true,l2Replies:[result,'hang'],proofs:stop?[]:[proof,proof,proof,proof,proof,proof,proof,proof,{...proof,foregroundEpoch:'2'}]}),o={};f.b.begin(o);
    try{
      await observe(f,o);const v=await f.b.bindTarget(o,runtimeId,opts);
      const denied=assert.rejects(f.b.readTarget(o,v.token,opts));
      if(stop){await waitFor(()=>f.workers[2].requests===2);await f.b.end(o);}
      await denied;assert(f.workers.every(w=>w.closed));assert.equal(f.workers.length,3);
    }finally{await f.b.end(o);}
  }
});
test('resident L2 uncertain closure on rebind quarantines and independently retires other workers',async()=>{
  const f=fixture({resident:true,unconfirmed:true}),o={};f.b.begin(o);
  await observe(f,o);await f.b.bindTarget(o,runtimeId,opts);
  await assert.rejects(f.b.bindTarget(o,runtimeId,opts),{code:'OBSERVATION_CLOSE_UNCONFIRMED'});
  assert(f.b.status().quarantined&&f.workers.filter(w=>w.kind!=='l2').every(w=>w.closed));assert.equal(f.workers.length,3);
  await assert.rejects(f.b.end(o),{code:'OBSERVATION_CLOSE_UNCONFIRMED'});assert.throws(()=>f.b.begin({}));
});

test('resident blocked recheck obeys abort and permission revocation',async()=>{
  for(const abort of [true,false]){
    const f=fixture({resident:true,l2Replies:[result,'hang']}),o={},controller=new AbortController();let allowed=true;f.b.begin(o);
    try{
      await observe(f,o);const v=await f.b.bindTarget(o,runtimeId,opts);
      const denied=assert.rejects(f.b.readTarget(o,v.token,{signal:controller.signal,stillAllowed:()=>allowed}));
      await waitFor(()=>f.workers[2]?.requests===2);
      if(abort)controller.abort();else allowed=false;
      await denied;assert(f.b.status().invalid&&f.workers.every(w=>w.closed));assert.equal(f.workers.length,3);
    }finally{await f.b.end(o);}
  }
});
test('idle metadata death also closes bound resident L2 and denies reuse',async()=>{
  const f=fixture({resident:true}),o={};f.b.begin(o);
  try{
    await observe(f,o);const v=await f.b.bindTarget(o,runtimeId,opts);f.workers[0].child.kill();
    await waitFor(()=>f.b.status().invalid&&f.workers.every(w=>w.closed));
    await assert.rejects(f.b.readTarget(o,v.token,opts));assert.equal(f.workers.length,3);
  }finally{await f.b.end(o);}
});
