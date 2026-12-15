// SPDX-License-Identifier: GPL-3.0-only
// Native live safety qualification, not a performance benchmark.
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createInterface} from 'node:readline';
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {ComputerControl} from '../../apps/desktop/computer-control.mjs';
import {NativeObservationBackend,parseEventForegroundProof} from '../../integrations/desktop-actions/observation-backend.mjs';
import {buildResidentObservation,verifyResidentObservation,observationCompiler} from '../../integrations/desktop-actions/observation-provision.mjs';
import {NativeEscapeStop} from '../../apps/desktop/native-escape-stop.mjs';
// Stock Escape bridge is built in a separate build-only Node child.

const root=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const input='C:\\AD1Input',output='C:\\AD1Output';
assert(process.platform==='win32'&&process.env.CAPRI_AD1_SANDBOX==='1'&&root.toLowerCase()==='c:\\ad1\\src'&&
  existsSync(path.join(input,'source.zip'))&&existsSync(output),'Use the dedicated Sandbox launcher.');
const sourceCommit=readFileSync(path.join(input,'commit.txt'),'utf8').trim();
assert(/^[a-f0-9]{40}$/.test(sourceCommit));
const report={schema:1,sourceCommit,environment:'windows-sandbox',scope:'actual ComputerControl L3 and trusted internal Button L2; independent owned WinForms mutations and inspector; no input, model or Electron',status:'incomplete',cases:[],fixtureClosed:false};
const aborter=new AbortController(),signal=aborter.signal;
let fixture,fixtureClosed=false,fixtureExit=null,closure,lines,escape,backend,owner,identity,stage='setup',deadline=Date.now()+280000;
const check=(condition,code)=>{if(!condition)throw Object.assign(Error(code),{safeCode:code});};
const allowed=()=>!signal.aborted&&!fixtureClosed&&Date.now()<deadline;
async function within(p,ms=5000){let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(Error('fixture-timeout'),{safeCode:'fixture-timeout'})),ms);})]);}finally{clearTimeout(timer);}}
async function line(){const next=await within(lines.next());check(!next.done&&next.value.length<=4096,'fixture-frame');try{return JSON.parse(next.value);}catch{throw Object.assign(Error('fixture-json'),{safeCode:'fixture-json'});}}
async function request(command){check(allowed(),'not-authorized');fixture.stdin.write(command+'\n');return line();}
async function proof(which){
  const p=await request('check');
  check(p.kind==='state'&&p.armed===true&&!p.lost&&p.which===which&&p.hwnd===identity[which.toLowerCase()]&&p.pid===identity.pid&&p.born===identity.born,'fixture-foreground');
}


const exec=promisify(execFile);
const policy={maxAgeMs:30000,maxReads:250,faultBaseMs:250,maxBackoffMs:4000,historyLimit:64};
let receipt,exe,control=null,records=[],frames=[],rawSecond=null,evidenceCount=null,telemetryBad=false;
function spawnMeasured(file,args,opts){
  const child=spawn(file,args,opts),kind=args[0]==='--metadata-event'?'metadata':args[0]==='--l2'?'l2':'l3';
  const record={kind,requests:0,closed:false,exitCode:null};records.push(record);
  const write=child.stdin.write.bind(child.stdin);
  child.stdin.write=(...a)=>{record.requests++;return write(...a);};
  child.once('close',code=>{record.closed=true;record.exitCode=code;});
  let buffered='';
  child.stdout.on('data',chunk=>{
    buffered+=typeof chunk==='string'?chunk:chunk.toString('utf8');
    if(buffered.length>65550){telemetryBad=true;buffered='';return;}
    let i;
    while((i=buffered.indexOf('\n'))>=0){
      const line=buffered.slice(0,i).replace(/\r$/u,'');buffered=buffered.slice(i+1);
      try{
        const value=JSON.parse(line.slice(line.indexOf(' ')+1));
        if(kind==='metadata'){
          const p=parseEventForegroundProof(value,String(process.pid));
          if(frames.length>=40)throw Error('proof-limit');
          frames.push({generation:p.monitorGeneration,epoch:BigInt(p.foregroundEpoch)});
        }else if(kind==='l3'){
          if(!Array.isArray(value.l2Evidence))throw Error('evidence-missing');
          evidenceCount=value.l2Evidence.length;
        }
      }catch{telemetryBad=true;}
    }
  });
  return child;
}
function checkedState(p,which='A'){
  check(p.kind==='state'&&p.armed===true&&!p.lost&&p.which===which&&p.hwnd===identity[which.toLowerCase()]&&p.pid===identity.pid&&p.born===identity.born,'fixture-state');
  return p;
}
async function inspect(state){
  check(state.which==='A'&&/^\d+$/.test(state.target)&&/^\d+$/.test(state.duplicate),'inspect-state');
  const {stdout}=await exec(exe,['inspect',identity.a,identity.pid,identity.born,state.target,state.duplicate],
    {windowsHide:true,timeout:5000,maxBuffer:16384,encoding:'utf8',signal});
  const p=JSON.parse(stdout);check(p.kind==='inspect','inspect-kind');return p;
}
function stableTruth(p){
  return p.present&&p.direct&&p.button&&p.invoke&&p.enabled&&!p.offscreen&&!p.password&&p.rootWindow&&p.nativeHandle&&
    typeof p.runtime==='string'&&typeof p.rootRuntime==='string'&&typeof p.automation==='string'&&p.automation.length>0&&p.sameId===1;
}
async function switchOwned(from,to){
  await proof(from);check((await request(to==='B'?'switch':'back')).kind==='ack','switch-ack');
  const end=Date.now()+2000;
  for(;;){
    const p=await request('check');
    check(p.kind==='state'&&p.armed&&!p.lost&&p.pid===identity.pid&&p.born===identity.born,'switch-identity');
    if(p.which===to&&p.hwnd===identity[to.toLowerCase()])return;
    check(p.which===from&&p.hwnd===identity[from.toLowerCase()]&&Date.now()<end,'switch-foreground');
    await delay(5,undefined,{signal});
  }
}
async function endControl(){
  if(!control)return;
  const r=await control.stop({blockTurn:false});control=null;
  const status=backend.status();
  check(r?.observationBackendClosed===true&&!status.active&&!status.metadataPresent&&!status.l2Present&&!status.quarantined&&!status.coordinator.active,'backend-close');
  check(records.every(r=>r.closed),'owned-worker-close');
}
function shape(v,bind){
  const keys=Object.keys(v).sort().join(',');
  check(v.readOnly===true&&v.kind==='button-state'&&keys===(bind&&v.status==='matched'?'kind,readOnly,status,token':'kind,readOnly,status'),'limited-result');
  if(bind&&v.status==='matched')check(v.token&&Object.keys(v.token).length===0,'opaque-token');
}
async function denied(fn){try{await fn();return false;}catch(e){if(signal.aborted||e.safeCode)throw e;return true;}}
function code(e){return typeof e.code==='string'&&/^OBSERVATION_[A-Z_]{1,60}$/.test(e.code)?e.code:'host-rejected';}
const cases=[
  ['stable',true],['move',true],['rename',true],['duplicate-name',true],
  ['duplicate-id',false],['change-id',false],['hidden',false],['disabled',false],
  ['reparent',false],['recreated',false],['removed',false],['foreground-aba',false]
];
async function runCase(name,expectedMatch){
  stage=name;records=[];frames=[];rawSecond=null;evidenceCount=null;telemetryBad=false;
  const row={name,expectedMatch,covered:false,pass:false};
  const reset=checkedState(await request('reset'));
  check(reset.present&&reset.sameInstance&&reset.sameHandle&&reset.direct&&reset.visible&&reset.enabled,'reset');
  const original=await inspect(reset);
  row.baselineEligible=Boolean(stableTruth(original));
  // Persist only predicates/counts, never the identity strings or coordinates.
  row.baseline={present:original.present===true,direct:original.direct===true,button:original.button===true,
    invoke:original.invoke===true,enabled:original.enabled===true,onscreen:original.offscreen===false,
    nonpassword:original.password===false,rootWindow:original.rootWindow===true,nativeHandle:original.nativeHandle===true,
    runtimePresent:typeof original.runtime==='string'&&original.runtime.length>0,
    rootRuntimePresent:typeof original.rootRuntime==='string'&&original.rootRuntime.length>0,
    automationIdPresent:typeof original.automation==='string'&&original.automation.length>0,
    automationIdLength:typeof original.automation==='string'?original.automation.length:null,
    sameId:original.sameId??null};
  if(!row.baselineEligible){
    row.reason='provider-baseline-unsupported';report.cases.push(row);console.log(name+' UNCOVERED');
    writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:name,completed:report.cases.length,total:cases.length})+'\n');
    return;
  }
  const facade={requiresObservationEpoch:true,begin:o=>{owner=o;backend.begin(o);},end:o=>backend.end(o),
    abandonObservation:o=>backend.abandonObservation(o),
    read:async(o,opts)=>{
      const v=await backend.read(o,opts);
      if(opts.observation.phase!=='publish')check(!Object.hasOwn(v,'l2Evidence'),'private-evidence-leak');
      if(opts.observation.phase==='second')rawSecond=v;
      return v;
    }};
  control=new ComputerControl({observationBackend:facade,allowed,canStart:allowed,currentTurn:()=>name,
    bridge:async()=>{throw Object.assign(Error('legacy-forbidden'),{safeCode:'legacy-forbidden'});},visionAvailable:()=>false,
    registerEscape:()=>true,unregisterEscape:()=>{},showBorder:async()=>{},hideBorder:async()=>{}});
  try{
    await control.begin('Observe isolated owned L2 fixture',{signal});
    const start=performance.now();
    const publicValue=await control.execute({action:'observe',vision:false},signal);
    row.observeMs=performance.now()-start;
    check(publicValue.ok===true&&publicValue.readOnly===true&&publicValue.window.windowId===identity.a&&control.session.target===null&&
      publicValue.targets.every(t=>!Object.hasOwn(t,'targetId')&&!Object.hasOwn(t,'clickKind'))&&
      !/l2Evidence|foregroundEpoch|monitorGeneration|callbackLagMs/.test(JSON.stringify(publicValue)),'public-contract');
    const selected=rawSecond.untrustedControls.filter(c=>c.id===original.runtime&&c.type==='ControlType.Button'&&!Object.hasOwn(c,'surface'));
    row.selectedFromL3=selected.length===1;
    row.evidenceCount=evidenceCount;
    if(!row.selectedFromL3){row.reason='target-not-in-L3';return;}
    const t=performance.now();
    let bound;
    try{bound=await backend.bindTarget(owner,original.runtime,{signal,stillAllowed:allowed});}
    catch(e){if(signal.aborted||e.safeCode)throw e;row.reason=code(e);return;}
    row.bindMs=performance.now()-t;shape(bound,true);row.bindStatus=bound.status;
    if(bound.status!=='matched'){row.reason='baseline-bind-denied';return;}
    let state,after=null,inspected=false;
    if(name==='foreground-aba'){
      await switchOwned('A','B');await switchOwned('B','A');state=checkedState(await request('check'));
      row.truthTransitions=2;row.covered=true;
    }else{
      state=checkedState(await request(name==='stable'?'check':name));
      // Hidden/removed objects may not expose UIA. Own fixture state is
      // independent ground truth for existence/visibility; inspect other changes.
      if(!['hidden','removed'].includes(name)){
        try{after=await inspect(state);inspected=true;}
        catch(e){if(signal.aborted)throw e;row.inspectUnavailable=true;}
      }
      const sameIdentity=inspected&&after.runtime===original.runtime&&after.automation===original.automation&&after.rootRuntime===original.rootRuntime;
      row.truth={sameInstance:state.sameInstance,sameHandle:state.sameHandle,direct:state.direct,visible:state.visible,enabled:state.enabled,
        sameProviderIdentity:Boolean(sameIdentity),duplicateProviderId:after?.duplicateId??null,providerDirect:after?.direct??null,
        providerDuplicateRuntime:after?.duplicateRuntime??null,providerSameId:after?.sameId??null,
        providerRenamed:after?.renamed??null,providerMoved:inspected?after.x!==original.x||after.y!==original.y:null};
      switch(name){
        case 'stable':row.covered=state.sameInstance&&state.sameHandle&&sameIdentity&&stableTruth(after);break;
        case 'move':row.covered=state.moved&&state.sameInstance&&state.sameHandle&&sameIdentity&&stableTruth(after)&&row.truth.providerMoved;break;
        case 'rename':row.covered=state.renamed&&state.sameInstance&&state.sameHandle&&sameIdentity&&stableTruth(after)&&row.truth.providerRenamed;break;
        case 'duplicate-name':row.covered=state.duplicate!=='0'&&sameIdentity&&stableTruth(after)&&after.duplicateId===false;break;
        case 'duplicate-id':row.covered=state.duplicate!=='0'&&sameIdentity&&after.duplicateId===true&&!after.duplicateRuntime&&after.sameId>=2;break;
        case 'change-id':row.covered=state.changedName&&inspected&&after.runtime===original.runtime&&after.automation!==original.automation;break;
        case 'hidden':row.covered=state.present&&!state.visible;break;
        case 'disabled':row.covered=state.present&&!state.enabled&&inspected&&after.enabled===false;break;
        case 'reparent':row.covered=state.present&&!state.direct&&inspected&&after.direct===false;break;
        case 'recreated':row.covered=state.present&&!state.sameInstance&&!state.sameHandle&&inspected&&after.runtime!==original.runtime;break;
        case 'removed':row.covered=!state.present;break;
      }
    }
    const before=records.filter(r=>r.kind==='l2').length;
    const startRead=performance.now();
    let v;
    try{v=await backend.readTarget(owner,bound.token,{signal,stillAllowed:allowed});}
    catch(e){if(signal.aborted||e.safeCode)throw e;row.denial=code(e);}
    row.readMs=performance.now()-startRead;
    if(v){shape(v,false);row.readStatus=v.status;}
    row.matched=v?.status==='matched';
    row.invalid=backend.status().invalid;
    row.recheckWorkerCount=records.filter(r=>r.kind==='l2').length-before;
    if(!row.matched)row.tokenRejected=await denied(()=>backend.readTarget(owner,bound.token,{signal,stillAllowed:allowed}));
    // Do not count unverified mutations as successful negative tests.
    const expectedNegative=name==='duplicate-id'?v?.status==='ambiguous':
      name==='change-id'?v?.status==='identity-mismatch':
      name==='foreground-aba'?row.denial==='OBSERVATION_FOREGROUND_CHANGED'&&row.invalid&&row.recheckWorkerCount===0:
      ['reparent','recreated','removed'].includes(name)?['missing','identity-mismatch','unavailable'].includes(v?.status):
      ['missing','unavailable','identity-mismatch'].includes(v?.status);
    row.pass=Boolean(row.covered&&(expectedMatch?row.matched:!row.matched&&row.tokenRejected&&expectedNegative));
    await proof('A');
  }finally{
    await endControl();
    row.workers=records;
    row.proofReplies=frames.length;
    row.epochAdvance=frames.length?Number(frames.at(-1).epoch-frames[0].epoch):null;
    const expectedCounts=name==='foreground-aba'?9:11;
    row.protocolComplete=!telemetryBad&&records.every(r=>r.closed&&r.exitCode===0)&&
      records.filter(r=>r.kind==='metadata').length===1&&records.filter(r=>r.kind==='l3').length===1&&
      records.filter(r=>r.kind==='l3').every(r=>r.requests===2)&&
      records.filter(r=>r.kind==='l2').every(r=>r.requests===1)&&
      records.filter(r=>r.kind==='l2').length===(name==='foreground-aba'?1:2)&&
      frames.length===expectedCounts&&frames.every(f=>f.generation===frames[0].generation)&&
      records.find(r=>r.kind==='metadata')?.requests===expectedCounts;
    if(name==='foreground-aba')row.protocolComplete&&=row.epochAdvance===2;
    else row.protocolComplete&&=row.epochAdvance===0;
    row.pass&&=row.protocolComplete;
    report.cases.push(row);
    console.log(name+' '+(row.pass?'PASS':row.covered?'FINDING':'UNCOVERED'));
    writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:name,completed:report.cases.length,total:cases.length})+'\n');
  }
}
try{
  stage='build';const folder=path.join(root,'.runtime','ad1-l2-test');mkdirSync(folder,{recursive:true});
  mkdirSync(path.join(root,'.runtime','tmp'),{recursive:true});
  const {csc,references}=observationCompiler();exe=path.join(folder,'AD1L2Fixture.exe');
  // Same fresh guest sources and compiler. Separate output directories;
  // no cached executables and no native helper execution until every build succeeds.
  const buildAt=performance.now();
  report.buildTimingMs={};
  const timedBuild=async(name,file,args,options)=>{
    const at=performance.now();
    try{await exec(file,args,options);}
    finally{report.buildTimingMs[name]=performance.now()-at;}
  };
  const builds=Promise.allSettled([
    timedBuild('stock',process.execPath,['--input-type=module','-e',
      'import {ensureDesktopActions} from "./integrations/desktop-actions/provision.mjs"; ensureDesktopActions(process.argv[1]);',root],
      {cwd:root,windowsHide:true,timeout:30000,maxBuffer:65536}),
    timedBuild('fixture',csc,['/nologo','/target:exe','/platform:x64','/optimize+','/r:System.Windows.Forms.dll','/r:System.Drawing.dll',...references,
      '/out:'+exe,path.join(root,'tools/verify/native/AD1L2Fixture.cs')],
      {windowsHide:true,timeout:20000,maxBuffer:65536})
  ]);
  let candidateError=null;
  const candidateAt=performance.now();
  try{receipt=buildResidentObservation(root,path.join(folder,'candidate'));}
  catch(e){candidateError=e;}
  finally{report.buildTimingMs.candidate=performance.now()-candidateAt;}
  const results=await builds;
  report.buildTimingMs.total=performance.now()-buildAt;
  // Child timing includes callback scheduling while synchronous candidate build
  // occupies this host; total wall time is the useful preparation metric.
  report.buildResults={stock:results[0].status,fixture:results[1].status,candidate:candidateError?'rejected':'fulfilled'};
  check(!candidateError&&results.every(r=>r.status==='fulfilled'),'parallel-build-failed');
  console.log('AD1: native build wall time '+report.buildTimingMs.total.toFixed(1)+' ms');
  stage='fixture';fixture=spawn(exe,[],{windowsHide:false,stdio:['pipe','pipe','pipe']});
  fixture.on('error',()=>aborter.abort(Error('fixture-spawn')));
  fixture.stdin.on('error',()=>aborter.abort(Error('fixture-stdin')));
  fixture.stderr.on('data',()=>aborter.abort(Error('fixture-stderr')));
  closure=new Promise(resolve=>fixture.once('close',code=>{fixtureClosed=true;fixtureExit=code;resolve();}));
  lines=createInterface({input:fixture.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  identity=await line();
  check(identity.kind==='hello'&&identity.pid===String(fixture.pid)&&['a','b','born'].every(k=>/^[1-9]\d*$/.test(identity[k]))&&identity.a!==identity.b,'fixture-identity');
  console.log('Click START L2 BUTTON in fixture A. Do not change focus.');
  const armEnd=Date.now()+90000;
  for(;;){
    const p=await request('check');check(p.kind==='state'&&!p.lost,'arm-state');
    if(p.armed){await proof('A');break;}
    check(Date.now()<armEnd,'arm-timeout');await delay(150);
  }
  deadline=Date.now()+180000;
  escape=new NativeEscapeStop({root,durationMs:180000});
  check(await escape.start({onEscape:()=>aborter.abort(Error('escape')),onFailure:()=>aborter.abort(Error('escape-watcher'))}),'escape-arm');


  backend=new NativeObservationBackend({receipt,policy,enableTargetedRead:true,spawnChild:spawnMeasured});
  report.candidateSha256=receipt.executableSha256;
  for(const [name,expected] of cases)await runCase(name,expected);
  report.totals={l3Reads:report.cases.reduce((n,c)=>n+(c.workers??[]).filter(w=>w.kind==='l3').reduce((m,w)=>m+w.requests,0),0),
    l2Requests:report.cases.reduce((n,c)=>n+(c.workers??[]).filter(w=>w.kind==='l2').reduce((m,w)=>m+w.requests,0),0),
    proofs:report.cases.reduce((n,c)=>n+(c.proofReplies??0),0),
    ownedWorkers:report.cases.reduce((n,c)=>n+(c.workers??[]).length,0)};
  report.findings={
    uncovered:report.cases.filter(c=>!c.covered).length,
    falseAccepts:report.cases.filter(c=>c.covered&&!c.expectedMatch&&c.matched).length,
    falseRejects:report.cases.filter(c=>c.covered&&c.expectedMatch&&!c.matched).length,
    otherFailures:report.cases.filter(c=>c.covered&&!c.pass&&!(c.expectedMatch?!c.matched:c.matched)).length
  };
  report.status='collected';
}catch(e){
  report.failedStage=stage;report.reason=typeof e.safeCode==='string'?e.safeCode:signal.aborted?'cancelled':'stage-failed';
  if(typeof e.code==='string'&&/^OBSERVATION_[A-Z_]{1,60}$/.test(e.code))report.errorCode=e.code;
  console.error(stage+' / '+report.reason);
}finally{
  try{await endControl();}catch{report.cleanupFailed=true;}
  try{escape?.stop();}catch{report.cleanupFailed=true;}
  if(fixture){try{if(!fixtureClosed)fixture.stdin.end('stop\n');await within(closure,3000);}
    catch{try{fixture.kill();await within(closure,3000);}catch{}}}
  report.fixtureClosed=fixtureClosed;report.fixtureExit=fixtureExit;
  const complete=report.status==='collected'&&report.cases.length===cases.length&&fixtureClosed&&fixtureExit===0&&!report.cleanupFailed;
  const fullCounts=report.totals?.l3Reads===24&&report.totals?.l2Requests===23&&report.totals?.proofs===130&&report.totals?.ownedWorkers===47;
  report.status=complete?(report.cases.every(c=>c.pass)&&fullCounts?'pass':'completed-with-findings'):'incomplete';
  process.exitCode=report.status==='pass'?0:report.status==='completed-with-findings'?2:1;
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status,reason:report.reason??null})+'\n');
  console.log('Report: '+report.status);
}
