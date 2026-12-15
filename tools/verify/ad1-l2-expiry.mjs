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
const report={schema:1,sourceCommit,environment:'windows-sandbox',scope:'native resident Edit L2 default lifetime and read cap; explicit fresh owner recovery; no input or model',status:'incomplete',cases:[],fixtureClosed:false};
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
let receipt,exe,control=null,records=[],frames=[],rawSecond=null,evidenceIds=new Set(),telemetryBad=false,acceptedAt=null,turn=0;
let lane=null,escapeClosed=false,escapeExit=null,escapeClosure=null;
const stamp=()=>performance.now();

function spawnMeasured(file,args,opts){
  check(lane,'spawn-outside-lane');
  const kind=args[0]==='--metadata-event'?'metadata':args[0]==='--l2-edit-resident'?'l2':'l3';
  check(kind==='metadata'||(kind==='l2'||args[0]==='--l3-evidence')&&args[1]===identity.a&&args[2]===identity.pid&&args[3]===identity.born,'worker-owner');
  const at=stamp(),child=spawn(file,args,opts),row={kind,requests:0,replies:0,closed:false,exitCode:null};records.push(row);
  const write=child.stdin.write.bind(child.stdin);
  child.stdin.write=(...a)=>{row.requests++;return write(...a);};
  child.once('close',code=>{row.closed=true;row.exitCode=code;row.lifetimeMs=stamp()-at;
    if(acceptedAt!==null)row.closedSinceAcceptedMs=stamp()-acceptedAt;});
  let buffered='';
  child.stdout.on('data',chunk=>{
    buffered+=typeof chunk==='string'?chunk:chunk.toString('utf8');
    if(buffered.length>65550){telemetryBad=true;buffered='';return;}
    let i;
    while((i=buffered.indexOf('\n'))>=0){
      const line=buffered.slice(0,i).replace(/\r$/u,'');buffered=buffered.slice(i+1);
      try{
        const space=line.indexOf(' '),seq=Number(line.slice(0,space)),value=JSON.parse(line.slice(space+1));
        if(seq!==row.replies+1||seq!==row.requests)throw Error('sequence');
        row.replies++;
        if(kind==='metadata'){
          const p=parseEventForegroundProof(value,String(process.pid));
          if(frames.length>=128||p.identity.windowId!==identity.a||p.identity.processId!==identity.pid||p.identity.startedAtTicks!==identity.born)throw Error('proof-owner');
          frames.push({generation:p.monitorGeneration,epoch:p.foregroundEpoch});
        }else if(kind==='l3'){
          if(!Array.isArray(value.l2Evidence))throw Error('evidence-missing');
          evidenceIds=new Set(value.l2Evidence.map(e=>e.runtimeId));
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

function truth(state,provider,original){
  check(state.sameInstance&&state.sameHandle&&state.direct&&state.visible&&state.enabled&&!state.readOnly&&
    stableTruth(provider,false)&&provider.valueIsReadOnly===false&&sameIdentity(provider,original),'provider-truth');
}
function resetLane(next){
  check(!lane||records.every(w=>w.closed),'previous-lane-live');
  records=[];frames=[];rawSecond=null;evidenceIds=new Set();telemetryBad=false;acceptedAt=null;
  next.workers=records;lane=next;
}
function tally(){return [records.length,records.reduce((n,w)=>n+w.requests,0),records.reduce((n,w)=>n+w.replies,0)].join(',');}
function retired(){const s=backend.status();return s.invalid&&!s.quarantined&&!s.metadataPresent&&!s.l2Present&&!s.coordinator.active&&records.every(w=>w.closed);}
function protocol(targeted){
  const expected={metadata:5+3*targeted,l3:2,...(targeted?{l2:targeted}:{})};
  lane.protocolComplete=!telemetryBad&&records.length===Object.keys(expected).length&&Object.entries(expected).every(([kind,n])=>{
    const a=records.filter(w=>w.kind===kind);return a.length===1&&a[0].requests===n&&a[0].replies===n;
  })&&frames.length===expected.metadata&&frames.every(f=>f.generation===frames[0].generation&&f.epoch===frames[0].epoch);
  lane.closed=records.every(w=>w.closed);check(lane.protocolComplete&&lane.closed,'protocol-coverage');
}
async function stopControl(){
  if(!control?.session)return;
  const at=stamp(),v=await control.stop({blockTurn:false});lane.stopMs=stamp()-at;
  const s=backend.status();lane.closureConfirmed=v?.observationBackendClosed===true&&v.ok===true&&!s.active&&!s.closing&&!s.quarantined&&!s.metadataPresent&&!s.l2Present&&!s.coordinator.active&&records.every(w=>w.closed);
  check(lane.closureConfirmed,'backend-close');
}
async function observe(original){
  await proof('A');const at=stamp(),v=await control.execute({action:'observe',vision:false},signal);lane.observeMs=stamp()-at;
  check(v.ok===true&&v.readOnly===true&&v.window.windowId===identity.a&&control.session.target===null&&
    v.targets.every(t=>!Object.hasOwn(t,'targetId')&&!Object.hasOwn(t,'clickKind'))&&
    !/l2Evidence|foregroundEpoch|monitorGeneration|callbackLagMs/.test(JSON.stringify(v)),'public-contract');
  check(acceptedAt!==null&&rawSecond?.controlsTruncated===false&&rawSecond.untrustedControls.filter(c=>c.id===original.runtime&&c.type==='ControlType.Edit'&&c.editable===true&&!Object.hasOwn(c,'surface')).length===1&&evidenceIds.has(original.runtime),'target-evidence');
  await proof('A');
}
const options={signal,stillAllowed:allowed};
async function bind(original){
  const at=stamp(),v=await backend.bindTarget(owner,original.runtime,options);lane.bindMs=stamp()-at;
  shape(v,true,false);check(v.status==='matched'&&v.valueIsReadOnly===false,'bind-state');return v.token;
}
async function freshRead(token){
  await proof('A');const at=stamp(),v=await backend.readTarget(owner,token,options);
  const ms=stamp()-at;shape(v,false,false);check(v.status==='matched'&&v.valueIsReadOnly===false,'read-state');await proof('A');return ms;
}
async function waitAfterAccepted(ms){
  check(acceptedAt!==null,'accepted-time');const until=acceptedAt+ms;
  while(stamp()<until){await delay(Math.max(1,Math.min(250,until-stamp())),undefined,{signal});await proof('A');}
}
async function denyNoDispatch(fn){
  const before=tally(),at=stamp(),denial=await refusal(fn);
  check(denial==='OBSERVATION_L2_UNAVAILABLE'&&before===tally(),'denial-dispatch');
  return {denial,denialMs:stamp()-at,noDispatch:true};
}
const cases=['late-bind','bound-expiry','read-cap'];
async function runCase(name){
  stage=name;const row={name,pass:false,initial:{},recovery:{}};report.cases.push(row);
  const reset=checkedState(await request('reset')),original=await inspect(reset);truth(reset,original,original);
  resetLane(row.initial);
  const facade={requiresObservationEpoch:true,begin:o=>{owner=o;backend.begin(o);},end:o=>backend.end(o),
    abandonObservation:o=>backend.abandonObservation(o),read:async(o,opts)=>{
      if(opts.observation.phase!=='publish')await proof('A');
      const v=await backend.read(o,opts);
      if(opts.observation.phase!=='publish'){
        check(!Object.hasOwn(v,'l2Evidence')&&v.ok===true&&v.windowId===identity.a&&v.processId===identity.pid&&v.startedAtTicks===identity.born,'native-contract');
        if(opts.observation.phase==='second')rawSecond=v;
      }else acceptedAt=stamp();
      return v;
    }};
  control=new ComputerControl({observationBackend:facade,allowed,canStart:allowed,currentTurn:()=>turn,
    bridge:async()=>{throw Object.assign(Error('legacy-forbidden'),{safeCode:'legacy-forbidden'});},visionAvailable:()=>false,
    registerEscape:()=>escape.armed,unregisterEscape:()=>{},showBorder:async()=>{},hideBorder:async()=>{}});
  let oldToken=null;
  await control.begin('Observe isolated Edit before bounded lifetime test',{signal});
  const oldOwner=owner;await observe(original);let targeted=0;
  if(name==='late-bind'){
    stage='late-bind-wait';await waitAfterAccepted(31500);row.waitMs=stamp()-acceptedAt;
    Object.assign(row,await denyNoDispatch(()=>backend.bindTarget(oldOwner,original.runtime,options)));
  }else{
    oldToken=await bind(original);targeted=1;lane.readTimesMs=[];
    if(name==='bound-expiry'){
      lane.readTimesMs.push(await freshRead(oldToken));targeted++;
      stage='bound-expiry-wait';const until=acceptedAt+36500;let firstInvalid=null;
      // Observe autonomous timer retirement before requesting the stale token.
      while(stamp()<until){
        await proof('A');if(backend.status().invalid&&firstInvalid===null)firstInvalid=stamp()-acceptedAt;
        if(retired())break;await delay(50,undefined,{signal});
      }
      row.invalidAtMs=firstInvalid;row.retiredAtMs=stamp()-acceptedAt;row.timerRetired=retired();
      check(row.timerRetired&&firstInvalid>=29500&&row.retiredAtMs<=36500,'idle-expiry-retirement');
      await waitAfterAccepted(31500);row.waitMs=stamp()-acceptedAt;
    }else{
      for(let i=1;i<32;i++){lane.readTimesMs.push(await freshRead(oldToken));targeted++;}
      row.beforeCapAgeMs=stamp()-acceptedAt;
      check(row.beforeCapAgeMs<29000&&backend.status().l2Reads===32&&!backend.status().invalid,'read-cap-coverage');
    }
    Object.assign(row,await denyNoDispatch(()=>backend.readTarget(oldOwner,oldToken,options)));
    if(name==='read-cap'){row.capRetired=retired();check(row.capRetired,'cap-retirement');}
  }
  row.overlapDenied=await refusal(async()=>backend.begin({}))==='OBSERVATION_SESSION_UNAVAILABLE';
  check(row.overlapDenied,'overlap-allowed');
  stage=name+'-close';await stopControl();protocol(targeted);const oldGeneration=frames[0].generation;
  // No hidden retry or fallback; simulate a new explicitly authorized owner.
  stage=name+'-fresh-owner';resetLane(row.recovery);turn++;
  const state=checkedState(await request('check'));truth(state,await inspect(state),original);
  await control.begin('New authorized observation of the same isolated Edit',{signal});
  check(owner!==oldOwner,'owner-reused');
  const before=tally();
  row.oldOwnerDenied=await refusal(()=>backend.bindTarget(oldOwner,original.runtime,options))==='OBSERVATION_L2_UNAVAILABLE'&&before===tally();
  row.noEvidenceDenied=await refusal(()=>backend.bindTarget(owner,original.runtime,options))==='OBSERVATION_L2_UNAVAILABLE'&&before===tally();
  check(row.oldOwnerDenied&&row.noEvidenceDenied,'owner-evidence-denial');
  const recoveryAt=stamp();await observe(original);const token=await bind(original);const beforeStale=tally();
  row.oldTokenDenied=oldToken===null||await refusal(()=>backend.readTarget(owner,oldToken,options))==='OBSERVATION_L2_UNAVAILABLE'&&beforeStale===tally();
  row.foreignOwnerDenied=await refusal(()=>backend.readTarget(oldOwner,token,options))==='OBSERVATION_L2_UNAVAILABLE'&&beforeStale===tally();
  check(row.oldTokenDenied&&row.foreignOwnerDenied&&(oldToken===null||oldToken!==token),'token-scope');
  lane.readTimesMs=[await freshRead(token)];row.recoveryMs=stamp()-recoveryAt;
  row.newGeneration=frames[0]?.generation!==oldGeneration;check(row.newGeneration,'monitor-generation-reused');
  await stopControl();protocol(2);check(records.every(w=>w.exitCode===0),'fresh-worker-exit');
  const after=checkedState(await request('check'));truth(after,await inspect(after),original);
  row.pass=true;control=null;turn++;
  console.log(name+' PASS');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage,completed:report.cases.length,total:3})+'\n');
}
try{
  stage='build';const folder=path.join(root,'.runtime','ad1-l2-expiry-test');mkdirSync(folder,{recursive:true});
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
  escape=new NativeEscapeStop({root,durationMs:180000,spawnImpl:(file,args,opts)=>{
    const child=spawn(file,args,opts);escapeClosure=new Promise(resolve=>child.once('close',code=>{escapeClosed=true;escapeExit=code;resolve();}));return child;
  }});
  check(await escape.start({onEscape:()=>aborter.abort(Error('escape')),onFailure:()=>aborter.abort(Error('escape-watcher'))}),'escape-arm');


  backend=new NativeObservationBackend({receipt,policy,enableTargetedRead:true,targetedMode:'resident',spawnChild:spawnMeasured});
  report.candidateSha256=receipt.executableSha256;
  for(const name of cases)await runCase(name);
  report.status='collected';
}catch(e){
  report.failedStage=stage;report.reason=typeof e.safeCode==='string'?e.safeCode:signal.aborted?'cancelled':'stage-failed';
  if(typeof e.code==='string'&&/^OBSERVATION_[A-Z0-9_]{1,60}$/.test(e.code))report.errorCode=e.code;
  console.error(stage+' / '+report.reason);
}finally{
  try{await stopControl();}catch{report.cleanupFailed=true;}
  try{escape?.stop();if(escapeClosure)await within(escapeClosure,5000);}catch{report.cleanupFailed=true;}
  report.escapeClosed=escapeClosed;report.escapeExit=escapeExit;
  if(fixture){try{if(!fixtureClosed)fixture.stdin.end('stop\n');await within(closure,3000);}
    catch{try{fixture.kill();await within(closure,3000);}catch{}}}
  report.fixtureClosed=fixtureClosed;report.fixtureExit=fixtureExit;
  const complete=report.status==='collected'&&report.cases.length===3&&fixtureClosed&&fixtureExit===0&&escapeClosed&&!report.cleanupFailed;
  report.status=complete&&report.cases.every(c=>c.pass===true)?'pass':'incomplete';
  process.exitCode=report.status==='pass'?0:report.status==='completed-with-findings'?2:1;
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status,reason:report.reason??null})+'\n');
  console.log('Report: '+report.status);
}
