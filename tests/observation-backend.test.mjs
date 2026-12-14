// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {NativeObservationBackend,parseForegroundProof} from '../integrations/desktop-actions/observation-backend.mjs';

const identity={windowId:'123',processId:String(process.pid)==='456'?'457':'456',startedAtTicks:'789'};
const value={ok:true,...identity,untrustedControls:[]};
const proof={...value,kind:'foreground-proof',hostStartedAtTicks:'123456789'};
const policy={maxAgeMs:30000,maxReads:10,faultBaseMs:10,maxBackoffMs:40,historyLimit:8};
const opts={stillAllowed:()=>true};
const script='const rl=require("node:readline").createInterface({input:process.stdin});'+
  'const v=JSON.parse(process.argv[1]),mode=process.argv[2];'+
  'rl.on("line",id=>{if(mode==="hang")return;'+
  'process.stdout.write(id+" "+JSON.stringify(v)+"\\n");'+
  'if(mode==="exit")process.exitCode=3;});';
function fixture({proofs=[],modes=[],tamperAt=-1}={}){
  const launches=[],children=[];
  let i=0,checks=0;
  const receipt={directory:path.resolve('.'),executable:'trusted-test-exe'};
  const backend=new NativeObservationBackend({receipt,policy,probeMode:'one-shot',
    verifyArtifact:r=>{
      assert.equal(r.executable,receipt.executable);
      if(checks++===tamperAt)throw Error('artifact rejected');
      return r.executable;
    },
    spawnChild:(exe,args,options)=>{
      assert.equal(exe,receipt.executable);assert.equal(options.shell,false);
      assert.equal(options.windowsHide,true);assert.equal(options.env.TEMP,receipt.directory);
      const isProbe=args[0]==='--probe';
      const response=isProbe?(proofs[i]??proof):value;
      const mode=isProbe?(modes[i++]??'ok'):'ok';
      if(isProbe)assert.deepEqual(args,['--probe',String(process.pid)]);
      else assert.deepEqual(args,[identity.windowId,identity.processId,identity.startedAtTicks,String(process.pid),proof.hostStartedAtTicks]);
      const row={isProbe,closed:false};
      const child=spawn(process.execPath,['-e',script,JSON.stringify(response),mode],
        {windowsHide:true,stdio:['pipe','pipe','pipe']});
      child.once('close',()=>{row.closed=true;});
      launches.push(row);children.push(child);return child;
    }});
  return {backend,launches,children,checks:()=>checks};
}
test('foreground proof admits exact metadata only and rejects host identity drift',()=>{
  assert.deepEqual(parseForegroundProof(proof,String(process.pid)).identity,identity);
  for(const v of [{...proof,untrustedTitle:'private'},{...proof,untrustedControls:[{}]},
    {...proof,processId:String(process.pid)},{...proof,windowId:123}])
    assert.throws(()=>parseForegroundProof(v,String(process.pid)));
  assert.throws(()=>parseForegroundProof(proof,String(process.pid),'999'));
});
test('native composition uses two closed probes per read, reuses only the resident worker',async()=>{
  const f=fixture(),a={},b=f.backend;b.begin(a);
  try{
    assert.deepEqual(await b.read(a,opts),value);
    assert.deepEqual(await b.read(a,opts),value);
    assert.deepEqual(f.launches.map(x=>x.isProbe),[true,false,true,true,true]);
    assert(f.launches.filter(x=>x.isProbe).every(x=>x.closed));
    assert.equal(f.checks(),5);
  }finally{await b.end(a);}
  assert(f.launches.every(x=>x.closed));
  assert.equal(b.status().active,false);
});
test('post-read foreground mismatch discards result, retires worker and invalidates owner',async()=>{
  const f=fixture({proofs:[proof,{...proof,windowId:'124'}]}),a={},b=f.backend;b.begin(a);
  try{
    await assert.rejects(b.read(a,opts),{code:'OBSERVATION_FOREGROUND_CHANGED'});
    assert(b.status().invalid);assert(f.launches.every(x=>x.closed));
    await assert.rejects(b.read(a,opts),{code:'OBSERVATION_SESSION_UNAVAILABLE'});
    assert.throws(()=>b.begin({}));
  }finally{await b.end(a);}
});
test('host creation time drift and nonzero probe exit prevent publication',async()=>{
  for(const spec of [{proofs:[proof,{...proof,hostStartedAtTicks:'999'}]},{modes:['ok','exit']}]){
    const f=fixture(spec),a={},b=f.backend;b.begin(a);
    try{
      await assert.rejects(b.read(a,opts),{code:'OBSERVATION_FOREGROUND_PROOF_INVALID'});
      assert(b.status().invalid);assert(f.launches.every(x=>x.closed));
    }finally{await b.end(a);}
  }
});
test('integrity failure before worker spawn never returns a candidate or falls back',async()=>{
  const f=fixture({tamperAt:1}),a={},b=f.backend;b.begin(a);
  try{
    await assert.rejects(b.read(a,opts),{code:'OBSERVATION_READ_FAILED'});
    assert.equal(f.launches.length,1);assert(f.launches[0].closed);
  }finally{await b.end(a);}
});
test('stop during actual probe closes it and prevents overlap with successor owner',async()=>{
  const f=fixture({modes:['hang']}),a={},next={},b=f.backend;b.begin(a);
  const p=b.read(a,opts);
  const stop=b.end(a);
  assert.throws(()=>b.begin(next),{code:'OBSERVATION_SESSION_UNAVAILABLE'});
  await assert.rejects(p);await stop;
  assert.equal(f.launches.length,1);assert(f.launches[0].closed);
  b.begin(next);await b.end(next);
});
test('wrong owner, denied permission and concurrent probe do not start extra processes',async()=>{
  const f=fixture({modes:['hang']}),a={},b=f.backend;b.begin(a);
  try{
    await assert.rejects(b.read({},opts));
    await assert.rejects(b.read(a,{stillAllowed:()=>false}));
    assert.equal(f.launches.length,0);
    const ctrl=new AbortController(),p=b.read(a,{...opts,signal:ctrl.signal});
    await assert.rejects(b.read(a,opts),{code:'OBSERVATION_BUSY'});
    ctrl.abort();await assert.rejects(p);
    assert.equal(f.launches.length,1);assert(f.launches[0].closed);
  }finally{await b.end(a);}
});
