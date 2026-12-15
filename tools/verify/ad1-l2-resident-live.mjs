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
const report={schema:1,sourceCommit,environment:'windows-sandbox',scope:'actual ComputerControl L3 and target-scoped resident Edit and Button L2; independent owned WinForms mutations and inspector; no input, model or Electron',status:'incomplete',cases:[],fixtureClosed:false};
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
let receipt,exe,control=null,records=[],frames=[],rawSecond=null,evidenceCount=null,evidenceIds=new Set(),telemetryBad=false;
function spawnMeasured(file,args,opts){
  const child=spawn(file,args,opts),kind=args[0]==='--metadata-event'?'metadata':['--l2-resident','--l2-edit-resident'].includes(args[0])?'l2':'l3';
  const record={kind,...(kind==='l2'?{type:args[0]==='--l2-edit-resident'?'edit':'button',mode:'resident',replyTimesMs:[],sequences:[]}:{}),requests:0,closed:false,exitCode:null};records.push(record);
  let dispatchAt=null;
  const write=child.stdin.write.bind(child.stdin);
  child.stdin.write=(...a)=>{record.requests++;if(kind==='l2')dispatchAt=performance.now();return write(...a);};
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
        }else if(kind==='l2'){
          const seq=Number(line.slice(0,line.indexOf(' ')));
          if(dispatchAt===null||seq!==record.sequences.length+1||seq!==record.requests)throw Error('l2-sequence');
          record.sequences.push(seq);record.replyTimesMs.push(performance.now()-dispatchAt);dispatchAt=null;
        }else if(kind==='l3'){
          if(!Array.isArray(value.l2Evidence))throw Error('evidence-missing');
          evidenceCount=value.l2Evidence.length;evidenceIds=new Set(value.l2Evidence.map(e=>e.runtimeId));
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
function stableTruth(p,button=false){
  return p.present&&p.direct&&(button?p.button&&p.invoke:p.edit&&p.hasValue&&typeof p.valueIsReadOnly==='boolean')&&p.enabled&&!p.offscreen&&!p.password&&p.rootWindow&&p.nativeHandle&&
    typeof p.runtime==='string'&&p.rootRuntime&&typeof p.automation==='string'&&p.automation.length>0&&p.sameId===1;
}
function sameIdentity(a,b){return a.runtime===b.runtime&&a.automation===b.automation&&a.rootRuntime===b.rootRuntime;}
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

function shape(v,bind,button){
  const keys=['kind','readOnly','status'];
  if(v.status==='matched'){if(bind)keys.push('token');if(!button)keys.push('valueIsReadOnly');}
  check(v.readOnly===true&&v.kind===(button?'button-state':'edit-state')&&Object.keys(v).sort().join(',')===keys.sort().join(','),'limited-result');
  if(!button&&v.status==='matched')check(typeof v.valueIsReadOnly==='boolean','state-type');
  if(bind&&v.status==='matched')check(v.token&&Object.keys(v.token).length===0,'opaque-token');
}
function code(e){return typeof e.code==='string'&&/^OBSERVATION_[A-Z0-9_]{1,60}$/.test(e.code)?e.code:'host-rejected';}
// Regression for the report classifier: L2 error codes contain a digit.
assert.equal(code({code:'OBSERVATION_L2_UNSUPPORTED'}),'OBSERVATION_L2_UNSUPPORTED');
assert.equal(code({code:'OBSERVATION_FOREGROUND_CHANGED'}),'OBSERVATION_FOREGROUND_CHANGED');
assert.equal(code({code:'OBSERVATION_L2_UNSUPPORTED extra'}),'host-rejected');
assert.equal(code({code:'arbitrary'}),'host-rejected');
async function refusal(fn){try{await fn();return null;}catch(e){if(signal.aborted||e.safeCode)throw e;return code(e);}}
const cases=[
  ['stable',true],['readonly-roundtrip',true],['duplicate-id',false],
  ['disabled',false],['recreated',false],['foreground-aba',false],
  ['initial-password',false],['initial-readonly',false],['initial-nested',false],['button',true]
];
async function runCase(name,expectedMatch){
  stage=name;records=[];frames=[];rawSecond=null;evidenceCount=null;evidenceIds=new Set();telemetryBad=false;
  const row={name,expectedMatch,covered:false,pass:false};
  const button=name==='button',initial=name.startsWith('initial-'),series=name==='stable'||button;
  const reset=checkedState(await request(initial?'reset-'+name.slice(8):button?'reset-button':'reset'));
  check(reset.present&&reset.sameInstance&&reset.sameHandle&&reset.visible&&reset.enabled,'reset');
  const original=await inspect(reset);
  row.baseline={direct:original.direct,edit:original.edit,button:original.button,hasValue:original.hasValue,
    valueIsReadOnly:original.valueIsReadOnly,password:original.password,enabled:original.enabled,offscreen:original.offscreen,
    rootWindow:original.rootWindow,nativeHandle:original.nativeHandle,automationIdPresent:typeof original.automation==='string'&&original.automation.length>0,sameId:original.sameId};
  row.baselineEligible=Boolean(initial?
    original.present&&original.edit&&original.rootWindow&&original.nativeHandle&&typeof original.runtime==='string'&&
    (name==='initial-password'?reset.password&&original.password:
      name==='initial-readonly'?reset.readOnly&&original.hasValue&&original.valueIsReadOnly===true:
      !reset.direct&&original.direct===false):stableTruth(original,button)&&(button||original.valueIsReadOnly===false));
  if(!row.baselineEligible){row.reason='provider-baseline-unsupported';report.cases.push(row);console.log(name+' UNCOVERED');return;}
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
  const options={signal,stillAllowed:allowed};
  const read=async token=>{
    const at=performance.now();let v;
    try{v=await backend.readTarget(owner,token,options);}
    catch(e){if(signal.aborted||e.safeCode)throw e;row.denial=code(e);}
    (row.readTimesMs??=[]).push(performance.now()-at);
    if(v){shape(v,false,button);(row.states??=[]).push({status:v.status,...(Object.hasOwn(v,'valueIsReadOnly')?{valueIsReadOnly:v.valueIsReadOnly}:{})});}
    return v;
  };
  try{
    await control.begin('Observe isolated owned Edit fixture',{signal});
    const start=performance.now();
    const publicValue=await control.execute({action:'observe',vision:false},signal);row.observeMs=performance.now()-start;
    check(publicValue.ok===true&&publicValue.readOnly===true&&publicValue.window.windowId===identity.a&&control.session.target===null&&
      publicValue.targets.every(t=>!Object.hasOwn(t,'targetId')&&!Object.hasOwn(t,'clickKind'))&&
      !/l2Evidence|foregroundEpoch|monitorGeneration|callbackLagMs/.test(JSON.stringify(publicValue)),'public-contract');
    const selected=rawSecond.untrustedControls.filter(c=>c.id===original.runtime&&c.type===(button?'ControlType.Button':'ControlType.Edit')&&!Object.hasOwn(c,'surface'));
    row.selectedFromL3=selected.length===1;row.evidenceCount=evidenceCount;row.targetEvidence=evidenceIds.has(original.runtime);
    if(initial){
      row.covered=true;
      row.denial=await refusal(()=>backend.bindTarget(owner,original.runtime,options));
      row.matched=row.denial===null;
      row.pass=!row.targetEvidence&&row.denial==='OBSERVATION_L2_UNSUPPORTED'&&
        (name==='initial-nested'||!row.selectedFromL3)&&!records.some(r=>r.kind==='l2');
      return;
    }
    if(!row.selectedFromL3||!row.targetEvidence||(!button&&selected[0].editable!==true)){row.reason='target-evidence-missing';return;}
    const at=performance.now();let bound;
    try{bound=await backend.bindTarget(owner,original.runtime,options);}
    catch(e){if(signal.aborted||e.safeCode)throw e;row.reason=code(e);return;}
    row.bindMs=performance.now()-at;shape(bound,true,button);row.bindStatus=bound.status;
    if(bound.status!=='matched'||(!button&&bound.valueIsReadOnly!==false)){row.reason='baseline-bind-denied';return;}
    if(!button)row.initialValueIsReadOnly=bound.valueIsReadOnly;
    row.workerAliveAfterBind=backend.status().l2Present&&records.filter(r=>r.kind==='l2').length===1&&records.filter(r=>r.kind==='l2').every(r=>!r.closed);
    if(series){
      row.samples=[];
      for(const command of (button?['check','move','rename','check','check']:['check','check','check','check','check'])){
        const state=checkedState(await request(command)),p=await inspect(state);
        const truth=Boolean(state.sameHandle&&sameIdentity(original,p)&&stableTruth(p,button)&&
          (button||p.valueIsReadOnly===false)&&
          (command!=='move'||(state.moved&&(p.x!==original.x||p.y!==original.y)))&&
          (command!=='rename'||(state.renamed&&p.renamed)));
        const v=await read(bound.token);
        row.samples.push({command,truth,matched:v?.status==='matched'&&(button||v.valueIsReadOnly===false),
          sameWorker:backend.status().l2Present&&records.filter(r=>r.kind==='l2').length===1&&records.filter(r=>r.kind==='l2').every(r=>!r.closed)});
        if(v?.status!=='matched')break;
      }
      row.covered=row.samples.length===5&&row.samples.every(x=>x.truth);
      row.matched=row.samples.length===5&&row.samples.every(x=>x.matched);
      row.pass=row.covered&&row.matched&&row.samples.every(x=>x.sameWorker);
    }else if(name==='readonly-roundtrip'){
      const locked=checkedState(await request('readonly')),p=await inspect(locked);
      const first=await read(bound.token);
      const unlocked=checkedState(await request('writable')),q=await inspect(unlocked);
      const second=await read(bound.token);
      row.truth={lockSameHandle:locked.sameHandle,unlockSameHandle:unlocked.sameHandle,
        lockSameIdentity:sameIdentity(original,p),unlockSameIdentity:sameIdentity(original,q),
        locked:locked.readOnly&&p.valueIsReadOnly===true,unlocked:!unlocked.readOnly&&q.valueIsReadOnly===false};
      row.covered=Object.values(row.truth).every(x=>x===true)&&Boolean(stableTruth(p)&&stableTruth(q));
      row.matched=first?.status==='matched'&&second?.status==='matched';
      row.pass=row.covered&&row.matched&&first.valueIsReadOnly===true&&second.valueIsReadOnly===false;
    }else{
      if(name==='foreground-aba'){
        await switchOwned('A','B');await switchOwned('B','A');row.truthTransitions=2;row.covered=true;
      }else{
        const state=checkedState(await request(['stable','button'].includes(name)?'check':name)),p=await inspect(state);
        row.truth={sameHandle:state.sameHandle,sameIdentity:sameIdentity(original,p),providerEnabled:p.enabled,
          duplicateProviderId:p.duplicateId,providerSameId:p.sameId,providerDistinctRuntime:p.runtime!==original.runtime};
        if(['stable','button'].includes(name))row.covered=state.sameHandle&&row.truth.sameIdentity&&Boolean(stableTruth(p,button));
        if(name==='duplicate-id')row.covered=state.duplicate!=='0'&&row.truth.sameIdentity&&p.duplicateId&&!p.duplicateRuntime&&p.sameId>=2;
        if(name==='disabled')row.covered=!state.enabled&&!p.enabled;
        if(name==='recreated')row.covered=!state.sameInstance&&!state.sameHandle&&row.truth.providerDistinctRuntime;
      }
      const v=await read(bound.token);row.matched=v?.status==='matched';
      if(!row.matched)row.tokenRejected=(await refusal(()=>backend.readTarget(owner,bound.token,options)))!==null;
      const negative=name==='foreground-aba'?row.denial==='OBSERVATION_FOREGROUND_CHANGED'&&backend.status().invalid:
        name==='duplicate-id'?v?.status==='ambiguous':
        name==='disabled'?['missing','unavailable'].includes(v?.status):
        ['missing','unavailable','identity-mismatch'].includes(v?.status);
      row.pass=Boolean(row.covered&&(expectedMatch?row.matched&&(button||v.valueIsReadOnly===false):!row.matched&&row.tokenRejected&&negative));
    }
    row.workerAliveBeforeStop=backend.status().l2Present;
    row.pass=Boolean(row.pass&&row.workerAliveAfterBind&&row.workerAliveBeforeStop===expectedMatch);
    await proof('A');
  }finally{
    await endControl();
    row.workers=records;row.proofReplies=frames.length;
    row.epochAdvance=frames.length?Number(frames.at(-1).epoch-frames[0].epoch):null;
    const expectedProofs=initial?5:name==='foreground-aba'?9:series?23:name==='readonly-roundtrip'?14:11;
    const expectedL2=initial?0:name==='foreground-aba'?1:series?6:name==='readonly-roundtrip'?3:2;
    row.protocolComplete=!telemetryBad&&records.every(r=>r.closed&&r.exitCode===0)&&
      records.filter(r=>r.kind==='metadata').length===1&&records.filter(r=>r.kind==='l3').length===1&&
      records.filter(r=>r.kind==='l3').every(r=>r.requests===2)&&
      records.filter(r=>r.kind==='l2').every(r=>r.requests===expectedL2&&r.type===(button?'button':'edit')&&r.mode==='resident'&&
        r.sequences.length===expectedL2&&r.replyTimesMs.length===expectedL2&&r.replyTimesMs.every(Number.isFinite))&&
      records.filter(r=>r.kind==='l2').length===(initial?0:1)&&frames.length===expectedProofs&&
      frames.every(f=>f.generation===frames[0].generation)&&records.find(r=>r.kind==='metadata')?.requests===expectedProofs&&
      row.epochAdvance===(name==='foreground-aba'?2:0);
    row.pass=Boolean(row.pass&&row.protocolComplete);report.cases.push(row);
    console.log(name+' '+(row.pass?'PASS':row.covered?'FINDING':'UNCOVERED'));
    writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:name,completed:report.cases.length,total:cases.length})+'\n');
  }
}
try{
  stage='build';const folder=path.join(root,'.runtime','ad1-l2-resident-test');mkdirSync(folder,{recursive:true});
  mkdirSync(path.join(root,'.runtime','tmp'),{recursive:true});
  const {csc,references}=observationCompiler();exe=path.join(folder,'AD1L2EditFixture.exe');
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
      '/out:'+exe,path.join(root,'tools/verify/native/AD1L2EditFixture.cs')],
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
  console.log('Click START L2 EDIT in fixture A. Do not change focus.');
  const armEnd=Date.now()+90000;
  for(;;){
    const p=await request('check');check(p.kind==='state'&&!p.lost,'arm-state');
    if(p.armed){await proof('A');break;}
    check(Date.now()<armEnd,'arm-timeout');await delay(150);
  }
  deadline=Date.now()+180000;
  escape=new NativeEscapeStop({root,durationMs:180000});
  check(await escape.start({onEscape:()=>aborter.abort(Error('escape')),onFailure:()=>aborter.abort(Error('escape-watcher'))}),'escape-arm');


  backend=new NativeObservationBackend({receipt,policy,enableTargetedRead:true,targetedMode:'resident',spawnChild:spawnMeasured});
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
  if(typeof e.code==='string'&&/^OBSERVATION_[A-Z0-9_]{1,60}$/.test(e.code))report.errorCode=e.code;
  console.error(stage+' / '+report.reason);
}finally{
  try{await endControl();}catch{report.cleanupFailed=true;}
  try{escape?.stop();}catch{report.cleanupFailed=true;}
  if(fixture){try{if(!fixtureClosed)fixture.stdin.end('stop\n');await within(closure,3000);}
    catch{try{fixture.kill();await within(closure,3000);}catch{}}}
  report.fixtureClosed=fixtureClosed;report.fixtureExit=fixtureExit;
  const complete=report.status==='collected'&&report.cases.length===cases.length&&fixtureClosed&&fixtureExit===0&&!report.cleanupFailed;
  const fullCounts=report.totals?.l3Reads===20&&report.totals?.l2Requests===22&&report.totals?.proofs===117&&report.totals?.ownedWorkers===27;
  report.status=complete?(report.cases.every(c=>c.pass)&&fullCounts?'pass':'completed-with-findings'):'incomplete';
  process.exitCode=report.status==='pass'?0:report.status==='completed-with-findings'?2:1;
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status,reason:report.reason??null})+'\n');
  console.log('Report: '+report.status);
}
