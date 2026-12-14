// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {ResidentObservationTransport,decodeObservationFrame} from '../integrations/desktop-actions/observation-transport.mjs';
import {ObservationSessionCoordinator} from '../integrations/desktop-actions/observation-session.mjs';

const identity={windowId:'123',processId:'456',startedAtTicks:'789'};
const value={ok:true,...identity,untrustedControls:[]};
const policy={maxAgeMs:30000,maxReads:2,faultBaseMs:10,maxBackoffMs:40,historyLimit:8};
// Synthetic protocol process. No native windows, network, files or input.
const script='const rl=require("node:readline").createInterface({input:process.stdin});'+
  'const mode=process.argv[1];const payload='+JSON.stringify(value)+';'+
  'rl.on("line",id=>{if(mode==="hang")return;if(mode==="exit")process.exit(3);'+
  'if(mode==="wrong")id="999";if(mode==="bad")return process.stdout.write(id+" bad\\n");'+
  'if(mode==="extra")return process.stdout.write(id+" "+JSON.stringify(payload)+"\\nextra\\n");'+
  'if(mode==="large")return process.stdout.write(id+" "+"x".repeat(65560));'+
  'if(mode==="stderr")return process.stderr.write("synthetic\\n");'+
  'process.stdout.write(id+" "+JSON.stringify(payload)+"\\n");});';
function open(mode='ok',config={}){
  const child=spawn(process.execPath,['-e',script,mode],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  return new ResidentObservationTransport(child,{timeoutMs:3000,pollMs:10,closeTimeoutMs:2000,...config});
}
const opts={stillAllowed:()=>true};
test('real child reuses sequence and closes on EOF',async()=>{
  const t=open();
  try{assert.deepEqual(await t.read(opts),value);assert.deepEqual(await t.read(opts),value);}
  finally{await t.close();}
  assert.equal(t.closed,true);
});
test('decoder rejects incorrect id, shape and excessive payload',()=>{
  assert.deepEqual(decodeObservationFrame('1 '+JSON.stringify(value),1),value);
  for(const s of ['2 '+JSON.stringify(value),'1 null','1 bad','1 '+ 'x'.repeat(65537),
    '1 '+JSON.stringify({...value,processId:456})])
    assert.throws(()=>decodeObservationFrame(s,1),{code:'OBSERVATION_FRAME_INVALID'});
});
test('real malformed, mismatched, extra and over-limit IPC fails closed',async()=>{
  for(const mode of ['wrong','bad','extra','large']){
    const t=open(mode);
    try{await assert.rejects(t.read(opts),{code:'OBSERVATION_FRAME_INVALID'});}
    finally{await t.close();}
    assert(t.closed);
  }
});
test('real child exit and stderr reject rather than retry',async()=>{
  for(const mode of ['exit','stderr']){
    const t=open(mode);
    try{await assert.rejects(t.read(opts));await assert.rejects(t.read(opts));}
    finally{await t.close();}
    assert(t.closed);
  }
});
test('real child timeout and concurrent read reject with no second dispatch',async()=>{
  const t=open('hang',{timeoutMs:100});
  try{
    const p=t.read(opts);
    await assert.rejects(t.read(opts),{code:'OBSERVATION_TRANSPORT_UNAVAILABLE'});
    await assert.rejects(p,{code:'OBSERVATION_TIMEOUT'});
  }finally{await t.close();}
  assert(t.closed);
});
test('real child abort and live permission polling close the process',async()=>{
  for(const revoke of [false,true]){
    const t=open('hang'),a=new AbortController();let authorized=true;
    try{
      const p=t.read({signal:a.signal,stillAllowed:()=>authorized});
      if(revoke)authorized=false;else a.abort();
      await assert.rejects(p,{code:'OBSERVATION_CANCELLED'});
    }finally{await t.close();}
    assert(t.closed);
  }
});
test('real workers rotate and never overlap across owner sessions',async()=>{
  const workers=[];
  const c=new ObservationSessionCoordinator({policy,open:()=>{
    assert(workers.every(w=>w.closed));const t=open();workers.push(t);return t;
  }});
  const a={},b={};
  c.begin(a);
  try{
    await assert.rejects(c.read(b,{identity,...opts}),{code:'OBSERVATION_SESSION_UNAVAILABLE'});
    for(let i=0;i<3;i++)assert.deepEqual(await c.read(a,{identity,...opts}),value);
    assert.equal(workers.length,2);
    assert.throws(()=>c.begin(b));
    await assert.rejects(c.end(b),{code:'OBSERVATION_OWNER_INVALID'});
  }finally{await c.end(a);}
  c.begin(b);
  try{await c.read(b,{identity,...opts});}finally{await c.end(b);}
  assert.equal(workers.length,3);assert(workers.every(w=>w.closed));assert(!c.status().active);
});
test('ending owner cancels real in-flight IPC and blocks successor until closure',async()=>{
  const workers=[],a={},b={};
  const c=new ObservationSessionCoordinator({policy,open:()=>{const t=open('hang');workers.push(t);return t;}});
  c.begin(a);
  const p=c.read(a,{identity,...opts});
  const end=c.end(a);
  assert.throws(()=>c.begin(b),{code:'OBSERVATION_SESSION_UNAVAILABLE'});
  await assert.rejects(p,{code:'OBSERVATION_CANCELLED'});await end;
  assert(workers.every(w=>w.closed));
  c.begin(b);await c.end(b);
});
test('unconfirmed closure blocks all future sessions, not just the current generation',async()=>{
  const c=new ObservationSessionCoordinator({policy,open:()=>({closed:false,
    async read(){return value;},async close(){}})});
  const a={};c.begin(a);await c.read(a,{identity,...opts});
  await assert.rejects(c.end(a),{code:'OBSERVATION_CLOSE_UNCONFIRMED'});
  assert(c.status().quarantined);
  assert.throws(()=>c.begin({}),{code:'OBSERVATION_SESSION_UNAVAILABLE'});
});
