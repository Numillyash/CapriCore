// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { ComputerControl } from '../apps/desktop/computer-control.mjs';
import { selectObservationBackend } from '../apps/desktop/observation-backend-mode.mjs';

const root=path.resolve('.');
const geometry={x:100,y:100,width:400,height:300};
const state={ok:true,windowId:'123',processId:'456',startedAtTicks:'789',
  untrustedTitle:'Fixture',executable:'C:/Fixture.exe',...geometry,
  displayBounds:{x:0,y:0,width:1920,height:1080},desktopSurfaces:[],
  untrustedControls:[{id:'one',untrustedName:'Draft',type:'ControlType.Edit',
    clickKind:'control',editable:true,x:120,y:120}]};
const defer=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
const never=()=>{throw Error('Unexpected call');};

function fixture({legacy=false,read,end,bridge}={}){
  let owner=null,allowed=true,turn='owner-1';
  const calls={begin:0,read:0,end:0,bridge:0,vision:0,adapter:0};
  const backend={
    begin(o){assert.equal(owner,null);owner=o;calls.begin++;},
    async read(o,options){
      assert.equal(o,owner);assert(options.stillAllowed());
      calls.read++;return read?read(o,options,calls):structuredClone(state);
    },
    async end(o){assert.equal(o,owner);calls.end++;await end?.();owner=null;},
  };
  const control=new ComputerControl({
    observationBackend:legacy?null:backend,
    allowed:()=>allowed,canStart:()=>true,currentTurn:()=>turn,
    bridge:async(command,options)=>{
      calls.bridge++;return bridge?bridge(command,options):structuredClone(state);
    },
    visionAvailable:()=>true,
    capture:async()=>{calls.vision++;throw Error('Unexpected capture');},
    applicationAdapter:{async observe(){calls.adapter++;return null;}},
    registerEscape:()=>true,unregisterEscape:()=>{},showBorder:async()=>{},hideBorder:async()=>{},
  });
  return {control,calls,deny:()=>{allowed=false;},nextTurn:()=>{turn='owner-2';}};
}
test('legacy is default, and opt-in mode is exact and Windows-only',()=>{
  const opts={root,platform:'win32',build:never,make:never};
  assert.equal(selectObservationBackend(opts),null);
  assert.equal(selectObservationBackend({...opts,mode:'legacy'}),null);
  for(const mode of ['','resident','Resident-read-only',true])
    assert.throws(()=>selectObservationBackend({...opts,mode}),/OBSERVATION_MODE_INVALID/);
  assert.throws(()=>selectObservationBackend({...opts,mode:'resident-read-only',platform:'linux'}),/OBSERVATION_WINDOWS_REQUIRED/);
});
test('explicit opt-in composes once and build failure does not fall back',()=>{
  const receipt={},backend={begin(){},read(){},end(){}};
  let builds=0;
  const opts={root,platform:'win32',mode:'resident-read-only',
    build:(a,b)=>{assert.equal(a,root);assert.equal(b,path.join(root,'.runtime','resident-observation'));builds++;return receipt;},
    make:o=>{assert.equal(o.receipt,receipt);assert.equal(o.policy.maxReads,250);return backend;}};
  assert.equal(selectObservationBackend(opts),backend);assert.equal(builds,1);
  assert.throws(()=>selectObservationBackend({...opts,build:()=>{throw Error('build failed');}}),/build failed/);
  assert.throws(()=>selectObservationBackend({...opts,make:()=>null}),/OBSERVATION_BACKEND_INVALID/);
});
test('resident mode returns native evidence without any action capability, adapter, Vision or legacy dispatch',async()=>{
  const {control:c,calls}=fixture();
  try{
    await c.begin('Observe fixture');
    const result=await c.execute({action:'observe',vision:true,observationBackend:'legacy'});
    assert.equal(result.readOnly,true);
    assert.equal(result.observationBackend,'resident-read-only');
    assert.equal(result.visionStatus,'not_requested');
    assert.equal(result.targets[0].untrustedLabel,'Draft');
    assert(!Object.hasOwn(result.targets[0],'targetId'));
    assert(!Object.hasOwn(result.targets[0],'clickKind'));
    assert.equal(c.session.target,null);
    for(const action of ['click','press_keys','enter_text','move_pointer','drag','scroll','resolve_assemble','calculate_in_window','bound_window_exists','arbitrary_action'])
      await assert.rejects(c.execute({action,observationId:result.observationId,targetId:'one'}),{
        code:'COMPUTER_OBSERVATION_READ_ONLY',inputPerformed:false});
    assert.equal(calls.read,2);assert.equal(calls.bridge,0);assert.equal(calls.adapter,0);assert.equal(calls.vision,0);
  }finally{await c.stop();}
  assert.equal(calls.begin,1);assert.equal(calls.end,1);
});
test('resident mode cannot run idle cursor even before a session',async()=>{
  const {control:c,calls}=fixture();
  assert.equal((await c.runIdleCursor(()=>true)).moved,false);
  assert.equal(calls.bridge,0);assert.equal(calls.begin,0);
});
test('model arguments cannot change legacy selection',async()=>{
  const {control:c,calls}=fixture({legacy:true});
  try{
    await c.begin('Observe fixture');
    const r=await c.execute({action:'observe',vision:false,observationBackend:'resident-read-only',readOnly:true});
    assert.equal(r.readOnly,undefined);assert(r.targets[0].targetId);assert(c.session.target);
    assert.equal(calls.bridge,2);assert.equal(calls.begin,0);assert.equal(calls.adapter,1);
  }finally{await c.stop();}
});
test('concurrent observe is excluded in both modes, without clearing the accepted result',async()=>{
  for(const legacy of [false,true]){
    const gate=defer(),entered=defer();
    const read=async()=>{entered.resolve();await gate.promise;return structuredClone(state);};
    const {control:c,calls}=fixture({legacy,read,bridge:read});
    try{
      await c.begin('Observe fixture');
      const p=c.execute({action:'observe',vision:false});await entered.promise;
      await assert.rejects(c.execute({action:'observe',vision:false}),/Wait for the current/);
      gate.resolve();const result=await p;
      assert.equal(legacy?calls.bridge:calls.read,2);
      assert.equal(legacy?c.session.target.observationId:result.readOnly,legacy?result.observationId:true);
    }finally{gate.resolve();await c.stop();}
  }
});
test('candidate failure and changed identity deny observation without fallback',async()=>{
  for(const fail of [true,false]){
    const {control:c,calls}=fixture({read:async(_o,_opts,n)=>{
      if(fail)throw Error('candidate failed');
      return {...structuredClone(state),processId:n.read===2?'457':'456'};
    }});
    try{
      await c.begin('Observe fixture');
      await assert.rejects(c.execute({action:'observe',vision:false}),fail?/candidate failed/:{code:'COMPUTER_OBSERVATION_CHANGED'});
      assert.equal(c.session.target,null);assert.equal(calls.bridge,0);
    }finally{await c.stop();}
  }
});
test('stop revokes in-flight candidate, awaits backend end, and prevents successor overlap',async()=>{
  const entered=defer(),gate=defer(),closing=defer();
  const {control:c,calls,nextTurn}=fixture({
    read:async(_o,options)=>{
      entered.resolve();await gate.promise;
      assert(!options.stillAllowed());return structuredClone(state);
    },end:()=>closing.promise,
  });
  await c.begin('Observe fixture');
  const p=c.execute({action:'observe',vision:false});await entered.promise;
  const stop=c.stop({blockTurn:false});nextTurn();
  const next=c.begin('Observe successor');
  gate.resolve();await assert.rejects(p);
  assert.equal(calls.begin,1);closing.resolve();
  const ended=await stop;assert.equal(ended.observationBackendClosed,true);
  await next;assert.equal(calls.begin,2);await c.stop();
});
test('unconfirmed backend end is reported and blocks any further begin',async()=>{
  const {control:c,calls,nextTurn}=fixture({end:async()=>{throw Error('unconfirmed');}});
  await c.begin('Observe fixture');
  const stopped=await c.stop({blockTurn:false});
  assert.equal(stopped.ok,false);assert.equal(stopped.observationBackendClosed,false);
  assert.equal(stopped.observationBackendBlocked,true);
  nextTurn();await assert.rejects(c.begin('Observe again'),/cleanup is unconfirmed/);
  assert.equal(calls.begin,1);
});
