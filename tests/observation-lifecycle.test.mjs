// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { ResidentObservationLifecycle } from '../integrations/desktop-actions/observation-lifecycle.mjs';

const identity = { windowId: '123', processId: '456', startedAtTicks: '789' };
const policy = { maxAgeMs: 100, maxReads: 2, faultBaseMs: 10, maxBackoffMs: 40, historyLimit: 8 };
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => {resolve=a;reject=b;}); return {promise,resolve,reject}; };
function fixture({ override = {}, create } = {}) {
  const workers = [];
  let time=0, allowed=true;
  const lifecycle = new ResidentObservationLifecycle({
    policy: {...policy,...override}, now: () => time,
    open: ({identity,generation}) => {
      assert(workers.every(w => w.closed));
      const worker = {closed:false,reads:0,generation,
        async read(){ this.reads++; return {ok:true,...identity,untrustedControls:[]}; },
        async close(){this.closed=true;}};
      Object.assign(worker,create?.(worker) ?? {});
      workers.push(worker);return worker;
    },
  });
  return { lifecycle,workers,advance:ms=>{time+=ms;},deny:()=>{allowed=false;},
    read:(options={})=>lifecycle.read({identity,stillAllowed:()=>allowed,...options}) };
}
test('policy is explicitly required, identity and authorization are strict', async () => {
  assert.throws(()=>new ResidentObservationLifecycle({open(){}}));
  const f=fixture();
  await assert.rejects(f.read({identity:{...identity,processId:456}}),{code:'OBSERVATION_IDENTITY_INVALID'});
  await assert.rejects(f.read({stillAllowed:()=>1}),{code:'OBSERVATION_UNAVAILABLE'});
  assert.equal(f.workers.length,0);
});
test('reuse, age and read-count rotation wait for closure', async () => {
  const f=fixture();
  await f.read();await f.read();assert.equal(f.workers.length,1);
  await f.read();assert.equal(f.workers.length,2);assert(f.workers[0].closed);
  f.advance(100);await f.read();assert.equal(f.workers.length,3);assert(f.workers[1].closed);
  assert.equal(f.lifecycle.status().counts.planned,2);await f.lifecycle.stop();
  assert(f.workers.every(w=>w.closed));
});
test('more than sixteen planned rotations remain supported, history stays bounded', async () => {
  const f=fixture({override:{maxReads:1}});
  for(let i=0;i<40;i++)await f.read();
  await f.lifecycle.stop();
  const s=f.lifecycle.status();
  assert.equal(s.counts.started,40);assert.equal(s.counts.planned,39);assert.equal(s.counts.closed,40);
  assert.equal(s.counts.faults,0);assert.equal(s.history.length,8);
  assert(!JSON.stringify(s).includes('"windowId"'));
});
test('changed identity retires before a fresh worker, including reused HWND', async () => {
  const f=fixture();await f.read();
  const target={...identity,startedAtTicks:'790'};
  assert.equal((await f.read({identity:target})).startedAtTicks,'790');
  assert(f.workers[0].closed);assert.equal(f.workers.length,2);await f.lifecycle.stop();
});
test('one in-flight read and no successor before delayed closure', async () => {
  const closing=deferred(),entered=deferred();
  const f=fixture({override:{maxReads:1},create:w=>w.generation===1?{
    async close(){entered.resolve();await closing.promise;this.closed=true;}
  }:{}});
  await f.read();
  const pending=f.read();await entered.promise;
  await assert.rejects(f.read(),{code:'OBSERVATION_BUSY'});
  assert.equal(f.workers.length,1);closing.resolve();await pending;
  assert.equal(f.workers.length,2);await f.lifecycle.stop();
});
test('fault does not retry the same read, backoff is bounded and success resets it', async () => {
  const f=fixture({create:w=>w.generation<=4?{async read(){throw Error('private data');}}:{}});
  for(const ms of [10,20,40,40]){
    await assert.rejects(f.read(),{code:'OBSERVATION_READ_FAILED'});
    assert.equal(f.lifecycle.status().retryInMs,ms);
    const n=f.workers.length;await assert.rejects(f.read(),{code:'OBSERVATION_BACKOFF'});
    assert.equal(f.workers.length,n);f.advance(ms);
  }
  await f.read();const s=f.lifecycle.status();assert.equal(s.consecutiveFaults,0);
  assert.equal(s.counts.faults,4);assert(!JSON.stringify(s).includes('private data'));
  await f.lifecycle.stop();
});
test('wrong process identity is rejected and retired', async () => {
  const f=fixture({create:()=>({async read(){return {ok:true,...identity,processId:'999',untrustedControls:[]};}})});
  await assert.rejects(f.read(),{code:'OBSERVATION_READ_FAILED'});
  assert(f.workers[0].closed);assert.equal(f.lifecycle.status().counts.accepted,0);await f.lifecycle.stop();
});
test('permission revoked during read rejects candidate and closes worker without fault backoff', async () => {
  const gate=deferred();const f=fixture({create:()=>({async read(){return gate.promise;}})});
  const pending=f.read();f.deny();gate.resolve({ok:true,...identity,untrustedControls:[]});
  await assert.rejects(pending,{code:'OBSERVATION_CANCELLED'});
  assert(f.workers[0].closed);assert.equal(f.lifecycle.status().counts.cancelled,1);
  assert.equal(f.lifecycle.status().counts.faults,0);await f.lifecycle.stop();
});
test('abort during read rejects late success', async () => {
  const gate=deferred(),owner=new AbortController();
  const f=fixture({create:()=>({async read(){return gate.promise;}})});
  const pending=f.read({signal:owner.signal});owner.abort();gate.resolve({ok:true,...identity,untrustedControls:[]});
  await assert.rejects(pending,{code:'OBSERVATION_CANCELLED'});
  assert(f.workers[0].closed);await f.lifecycle.stop();
});
test('stop during retirement forbids the next generation', async () => {
  const gate=deferred(),entered=deferred();
  const f=fixture({override:{maxReads:1},create:()=>({async close(){entered.resolve();await gate.promise;this.closed=true;}})});
  await f.read();const pending=f.read();await entered.promise;
  const stopping=f.lifecycle.stop();gate.resolve();
  await assert.rejects(pending,{code:'OBSERVATION_CANCELLED'});await stopping;
  assert.equal(f.workers.length,1);assert(f.workers[0].closed);
  await assert.rejects(f.read(),{code:'OBSERVATION_UNAVAILABLE'});
});
test('unconfirmed closure permanently quarantines the manager', async () => {
  const f=fixture({override:{maxReads:1},create:()=>({async close(){}})});
  await f.read();await assert.rejects(f.read(),{code:'OBSERVATION_CLOSE_UNCONFIRMED'});
  const s=f.lifecycle.status();assert(s.quarantined&&s.workerPresent);
  assert.equal(s.counts.unconfirmed,1);assert.equal(f.workers.length,1);
  await assert.rejects(f.read(),{code:'OBSERVATION_UNAVAILABLE'});
  await assert.rejects(f.lifecycle.stop(),{code:'OBSERVATION_CLOSE_UNCONFIRMED'});
});
test('unexpected worker exit between reads is not planned rotation', async () => {
  const f=fixture();await f.read();f.workers[0].closed=true;
  await assert.rejects(f.read(),{code:'OBSERVATION_READ_FAILED'});
  assert.equal(f.lifecycle.status().counts.faults,1);assert.equal(f.lifecycle.status().counts.planned,0);
  assert.equal(f.workers.length,1);f.advance(10);await f.read();assert.equal(f.workers.length,2);await f.lifecycle.stop();
});
