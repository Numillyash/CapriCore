// SPDX-License-Identifier: GPL-3.0-only
// AD-1.2n: equivalent specific writable Edit confirmation; no input/model.
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawn,execFile,spawnSync} from 'node:child_process';
import {cpus,totalmem,release} from 'node:os';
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
const report={schema:1,sourceCommit,environment:'windows-sandbox',scope:'sustained resident L3 resource comparison; default rotation versus extended diagnostic lifetime; no input or model',status:'incomplete',phases:[],system:{osRelease:release(),logicalCpus:cpus().length,memoryBytes:totalmem(),node:process.version},fixtureClosed:false};
const aborter=new AbortController(),signal=aborter.signal;
let fixture,fixtureClosed=false,fixtureExit=null,closure,lines,escape,backend,owner,identity,stage='setup',deadline=Date.now()+590000;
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
let activePhase=null,nextSampleId=0,sampler,samplerLines,samplerClosure,samplerClosed=false,samplerExit=null,samplerBroken=false;
const stamp=()=>performance.now();
let escapeClosed=false,escapeExit=null,escapeClosure=null;
const modes=['default','extended'];
const nativeSpawn=spawn;
function registerProcess(kind,pid){
  const row={id:++nextSampleId,kind,registered:Number.isSafeInteger(pid)&&pid>0};
  activePhase.processes.push(row);
  if(row.registered){
    check(!samplerBroken&&!samplerClosed,'sampler-unavailable');
    sampler.stdin.write('add '+row.id+' '+pid+'\n');
  }
  return row;
}
async function samplerLine(){
  const item=await within(samplerLines.next(),5000);
  check(!item.done&&item.value.length<=262144,'sampler-frame');
  try{return JSON.parse(item.value);}catch{throw Object.assign(Error('sampler-json'),{safeCode:'sampler-json'});}
}
async function flushResources(phase){
  check(!samplerBroken&&!samplerClosed,'sampler-unavailable');
  sampler.stdin.write('flush\n');
  const response=await samplerLine();
  check(response.kind==='samples'&&Array.isArray(response.rows)&&response.rows.length===phase.processes.filter(p=>p.registered).length,'sampler-coverage');
  const map=new Map(response.rows.map(r=>[r.id,r]));
  check(map.size===response.rows.length,'sampler-duplicate');
  for(const p of phase.processes){
    const sample=map.get(p.id);
    if(p.registered)check(sample,'sampler-missing');
    p.resources=sample??null;
    const shared=['host','fixture','sampler'].includes(p.kind);
    // For new helpers use their full lifetime CPU; for persistent processes
    // use delta between first and last sample within this phase.
    p.cpuMs=sample?.lastCpuMs==null?null:shared?
      sample.lastCpuMs-sample.firstCpuMs:sample.lastCpuMs;
    p.resourceComplete=Boolean(sample?.opened&&sample.cpuSamples>0&&sample.memorySamples>0&&
      (shared||sample.exited===true)&&Number.isFinite(p.cpuMs)&&p.cpuMs>=0);
  }
  phase.resourceCoverage={registered:phase.processes.filter(p=>p.registered).length,
    complete:phase.processes.filter(p=>p.resourceComplete).length,total:phase.processes.length};
}
function spawnMeasured(file,args,opts){
  check(activePhase&&!samplerBroken&&!samplerClosed,'spawn-outside-phase');
  const kind=args[0]==='--metadata-event'?'metadata':'l3';
  check(kind==='metadata'?args.length===2&&args[1]===String(process.pid):args.length===5&&args[0]===identity.a&&args[1]===identity.pid&&args[2]===identity.born,'worker-owner');
  check(records.filter(w=>w.kind===kind&&!w.closed).length===0,'overlap-worker');
  const at=stamp(),child=nativeSpawn(file,args,opts);
  const record={kind,...(kind==='l2'?{type:args[0].includes('-edit')?'edit':'button',mode:args[0].endsWith('-resident')?'resident':'one-shot'}:{}),
    replyTimesMs:[],sequences:[],dispatchMs:stamp()-at,requests:0,closed:false,exitCode:null};records.push(record);
  let dispatchAt=null,stopAt=null;
  child.once('close',code=>{record.closed=true;record.exitCode=code;record.lifetimeMs=stamp()-at;record.shutdownMs=stopAt===null?null:stamp()-stopAt;});
  record.sampleId=registerProcess(kind,child.pid).id;
  const end=child.stdin.end.bind(child.stdin),kill=child.kill.bind(child);
  child.stdin.end=(...a)=>{if(stopAt===null)stopAt=stamp();return end(...a);};
  child.kill=(...a)=>{if(stopAt===null)stopAt=stamp();return kill(...a);};
  const write=child.stdin.write.bind(child.stdin);
  child.stdin.write=(...a)=>{record.requests++;dispatchAt=performance.now();return write(...a);};
  let buffered='';
  child.stdout.on('data',chunk=>{
    buffered+=typeof chunk==='string'?chunk:chunk.toString('utf8');
    if(buffered.length>65550){telemetryBad=true;buffered='';return;}
    let i;
    while((i=buffered.indexOf('\n'))>=0){
      const line=buffered.slice(0,i).replace(/\r$/u,'');buffered=buffered.slice(i+1);
      try{
        const value=JSON.parse(line.slice(line.indexOf(' ')+1));
        const seq=Number(line.slice(0,line.indexOf(' ')));
        if(dispatchAt===null||seq!==record.sequences.length+1||seq!==record.requests)throw Error('worker-sequence');
        record.sequences.push(seq);record.replyTimesMs.push(stamp()-dispatchAt);dispatchAt=null;
        if(kind==='metadata'){
          const p=parseEventForegroundProof(value,String(process.pid));
          if(p.identity.windowId!==identity.a||p.identity.processId!==identity.pid||p.identity.startedAtTicks!==identity.born)throw Error('proof-owner');
          if(frames.length>=4000)throw Error('proof-limit');
          frames.push({generation:p.monitorGeneration,epoch:BigInt(p.foregroundEpoch)});
        }else if(kind==='l3'){
          if(Object.hasOwn(value,'l2Evidence'))throw Error('unexpected-evidence');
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

function sanitize(phase){
  phase.processes=phase.processes.map(p=>({kind:p.kind,resourceComplete:p.resourceComplete===true,cpuMs:p.cpuMs??null,
    firstPrivateBytes:p.firstPrivateBytes??p.resources?.firstPrivateBytes??null,lastPrivateBytes:p.lastPrivateBytes??p.resources?.lastPrivateBytes??null,
    privateBytes:p.privateBytes??p.resources?.sampledPeakPrivateBytes??null,workingSetBytes:p.workingSetBytes??p.resources?.sampledPeakWorkingSetBytes??null}));
}
async function endControl(){
  if(!control)return;
  const v=await control.stop({blockTurn:false});control=null;
  const s=backend.status();check(v?.observationBackendClosed===true&&!s.active&&!s.quarantined&&!s.metadataPresent&&!s.l2Present&&!s.coordinator.active&&records.every(w=>w.closed),'backend-close');
}
async function checkpoint(phase,at){
  sampler.stdin.write('snapshot\n');const v=await samplerLine();
  check(v.kind==='samples'&&v.rows.length===phase.processes.length,'snapshot-coverage');
  const map=new Map(v.rows.map(x=>[x.id,x]));
  check(map.size===v.rows.length,'snapshot-duplicate');
  const active=phase.processes.filter(p=>!records.some(w=>w.sampleId===p.id&&w.closed));
  const rows=active.map(p=>{const s=map.get(p.id);
    check(s?.opened&&s.memorySamples>0&&Number.isFinite(s.lastPrivateBytes),'snapshot-memory');
    return {kind:p.kind,generation:p.kind==='l3'?records.filter(w=>w.kind==='l3').findIndex(w=>w.sampleId===p.id)+1:0,
      privateBytes:s.lastPrivateBytes,workingSetBytes:s.lastWorkingSetBytes,peakPrivateBytes:s.sampledPeakPrivateBytes,cpuMs:s.lastCpuMs};
  });
  phase.checkpoints.push({elapsedMs:stamp()-at,observes:phase.observeTimesMs.length,rows});
  // Diagnostic stop only, not a production memory ceiling. Polling is coarse.
  const ceiling=rows.some(x=>x.peakPrivateBytes>(x.kind==='fixture'?256:128)*1048576);
  if(ceiling){phase.memoryStop=true;return false;}
  return true;
}
function truth(state,provider,original){check(state.sameInstance&&state.sameHandle&&state.direct&&state.visible&&state.enabled&&!state.readOnly&&stableTruth(provider,false)&&provider.valueIsReadOnly===false&&sameIdentity(provider,original),'provider-truth');}
async function runPhase(mode){
  stage=mode;records=[];frames=[];rawSecond=null;telemetryBad=false;
  const phase={mode,observeTimesMs:[],checkpoints:[],processes:[],workers:[],closed:false,memoryStop:false};
  report.phases.push(phase);
  const state=checkedState(await request('reset')),original=await inspect(state);truth(state,original,original);
  activePhase=phase;
  registerProcess('host',process.pid);registerProcess('fixture',fixture.pid);registerProcess('sampler',sampler.pid);
  backend=new NativeObservationBackend({receipt,policy:mode==='default'?policy:{...policy,maxAgeMs:180000,maxReads:2000},spawnChild:spawnMeasured});
  const facade={requiresObservationEpoch:true,begin:o=>{owner=o;backend.begin(o);},end:o=>backend.end(o),abandonObservation:o=>backend.abandonObservation(o),
    read:async(o,opts)=>{
      if(opts.observation.phase!=='publish')await proof('A');
      const v=await backend.read(o,opts);
      if(opts.observation.phase!=='publish'){
        check(v.ok===true&&v.windowId===identity.a&&v.processId===identity.pid&&v.startedAtTicks===identity.born&&!Object.hasOwn(v,'l2Evidence'),'native-identity');
        check(v.controlsTruncated===false&&v.untrustedControls.filter(c=>c.id===original.runtime&&c.type==='ControlType.Edit'&&c.editable===true&&!Object.hasOwn(c,'surface')).length===1,'target-identity');
      }
      return v;
    }};
  control=new ComputerControl({observationBackend:facade,allowed,canStart:allowed,currentTurn:()=>mode,maxSteps:400,visionAvailable:()=>false,
    bridge:async()=>{throw Object.assign(Error('legacy-forbidden'),{safeCode:'legacy-forbidden'});},registerEscape:()=>escape.armed,unregisterEscape:()=>{},showBorder:async()=>{},hideBorder:async()=>{}});
  const at=stamp();let nextCheckpoint=0;
  try{
    await control.begin('Sustained read-only observation of owned Edit',{signal});
    while(stamp()-at<120000&&phase.observeTimesMs.length<400){
      await proof('A');const t=stamp(),v=await control.execute({action:'observe',vision:false},signal);
      check(v.ok===true&&v.readOnly===true&&v.window.windowId===identity.a&&control.session.target===null&&v.targets.every(t=>!Object.hasOwn(t,'targetId')&&!Object.hasOwn(t,'clickKind')),'public-contract');
      await proof('A');phase.observeTimesMs.push(stamp()-t);
      if(stamp()-at>=nextCheckpoint){if(!await checkpoint(phase,at))break;nextCheckpoint=stamp()-at+5000;}
    }
    phase.elapsedMs=stamp()-at;
    const lifecycle=backend.status().coordinator.lifecycle;
    phase.lifecycle={...lifecycle.counts};
    phase.rotations=lifecycle.history.filter(e=>e.kind==='age'||e.kind==='read-limit').map(e=>({kind:e.kind,generation:e.generation}));
    const after=checkedState(await request('check'));truth(after,await inspect(after),original);phase.providerTruth=true;
    if(!phase.memoryStop)await checkpoint(phase,at);
  }finally{
    const stopAt=stamp();let failure=null;
    try{await endControl();}catch(e){failure=e;report.cleanupFailed=true;}
    phase.stopMs=stamp()-stopAt;
    phase.workers=records.map(w=>({kind:w.kind,requests:w.requests,replies:w.replyTimesMs.length,closed:w.closed,exitCode:w.exitCode,lifetimeMs:w.lifetimeMs??0}));
    try{await flushResources(phase);}catch(e){failure??=e;}finally{sanitize(phase);activePhase=null;}
    phase.closed=records.every(w=>w.closed)&&!report.cleanupFailed;
    const count=k=>records.filter(w=>w.kind===k).length,requests=k=>records.filter(w=>w.kind===k).reduce((n,w)=>n+w.requests,0),n=phase.observeTimesMs.length;
    phase.protocolComplete=!telemetryBad&&phase.closed&&count('metadata')===1&&count('l3')===phase.lifecycle?.started&&
      records.every(w=>w.closed&&w.exitCode===0&&w.replyTimesMs.length===w.requests)&&requests('metadata')===5*n&&requests('l3')===2*n&&
      frames.length===5*n&&frames.every(f=>f.generation===frames[0].generation&&f.epoch===frames[0].epoch)&&phase.lifecycle?.accepted===2*n&&phase.lifecycle?.faults===0&&phase.lifecycle?.unconfirmed===0&&phase.lifecycle?.planned===count('l3')-1;
    if(failure)throw failure;
  }
  check(phase.protocolComplete,'protocol-coverage');
  console.log(mode+' completed: '+phase.observeTimesMs.length+' observes');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage,completed:report.phases.length,total:2})+'\n');
}
try{
  stage='build';const folder=path.join(root,'.runtime','ad1-l3-sustain');mkdirSync(folder,{recursive:true});
  mkdirSync(path.join(root,'.runtime','tmp'),{recursive:true});
  const {csc,references}=observationCompiler();exe=path.join(folder,'AD1L2PracticalFixture.exe');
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
      '/out:'+exe,path.join(root,'tools/verify/native/AD1L2PracticalFixture.cs')],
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
  stage='sampler-build';
  const samplerExe=path.join(folder,'AD1ProcessSampler.exe');
  // Build diagnostics are from our fixed test source and disposable guest paths,
  // never from foreground/UI payloads. Keep compiler output bounded and separate.
  const build=spawnSync(csc,['/nologo','/target:exe','/platform:x64','/optimize+',
    '/r:System.Web.Extensions.dll','/out:'+samplerExe,path.join(root,'tools/verify/native/AD1SustainedSampler.cs')],{windowsHide:true,encoding:'utf8',timeout:20000,maxBuffer:65536});
  const compilerText=((build.stdout??'')+'\n'+(build.stderr??'')).slice(0,8192);
  report.samplerBuild={exitCode:build.status};
  check(!build.error&&build.status===0&&existsSync(samplerExe),'sampler-compile-failed');
  stage='sampler-start';
  sampler=spawn(samplerExe,[],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  sampler.on('error',()=>{samplerBroken=true;aborter.abort(Error('sampler-spawn'));});
  sampler.stdin.on('error',()=>{samplerBroken=true;aborter.abort(Error('sampler-stdin'));});
  sampler.stderr.on('data',()=>{samplerBroken=true;aborter.abort(Error('sampler-stderr'));});
  samplerClosure=new Promise(resolve=>sampler.once('close',code=>{samplerClosed=true;samplerExit=code;resolve();}));
  samplerLines=createInterface({input:sampler.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  stage='sampler-ready';
  const ready=await samplerLine();check(ready.kind==='ready'&&ready.intervalMs===50,'sampler-ready');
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
  deadline=Date.now()+480000;
  escape=new NativeEscapeStop({root,durationMs:480000,spawnImpl:(file,args,opts)=>{const child=spawn(file,args,opts);escapeClosure=new Promise(resolve=>child.once('close',code=>{escapeClosed=true;escapeExit=code;resolve();}));return child;}});
  check(await escape.start({onEscape:()=>aborter.abort(Error('escape')),onFailure:()=>aborter.abort(Error('escape-watcher'))}),'escape-arm');



  report.candidateSha256=receipt.executableSha256;
  for(const mode of modes)await runPhase(mode);
  report.status='collected';
}catch(e){
  report.failedStage=stage;report.reason=typeof e.safeCode==='string'?e.safeCode:signal.aborted?'cancelled':'stage-failed';
  if(typeof e.code==='string'&&/^OBSERVATION_[A-Z0-9_]{1,60}$/.test(e.code))report.errorCode=e.code;
  console.error(stage+' / '+report.reason);
}finally{
  try{await endControl();}catch{report.cleanupFailed=true;}
  try{escape?.stop();if(escapeClosure)await within(escapeClosure,5000);}catch{report.cleanupFailed=true;}
  report.escapeClosed=escapeClosed;report.escapeExit=escapeExit;
  if(fixture){try{if(!fixtureClosed)fixture.stdin.end('stop\n');await within(closure,3000);}
    catch{try{fixture.kill();await within(closure,3000);}catch{}}}
  if(sampler){try{if(!samplerClosed)sampler.stdin.end('stop\n');await within(samplerClosure,3000);}
    catch{try{sampler.kill();await within(samplerClosure,3000);}catch{}}}
  report.samplerClosed=samplerClosed;report.samplerExit=samplerExit;
  report.fixtureClosed=fixtureClosed;report.fixtureExit=fixtureExit;
  for(const phase of report.phases)sanitize(phase);
  const complete=report.status==='collected'&&report.phases.length===2&&fixtureClosed&&fixtureExit===0&&samplerClosed&&samplerExit===0&&escapeClosed&&!samplerBroken&&!report.cleanupFailed&&
    report.phases.every(p=>p.closed&&p.protocolComplete&&p.providerTruth&&p.resourceCoverage?.complete===p.resourceCoverage?.total);
  const coverage=complete&&report.phases.every(p=>!p.memoryStop&&p.elapsedMs>=120000&&p.observeTimesMs.length>=100&&p.checkpoints.length>=10)&&
    report.phases[0].lifecycle.planned>=3&&report.phases[1].lifecycle.planned===0;
  report.status=complete?(coverage?'pass':'completed-with-findings'):'incomplete';
  process.exitCode=report.status==='pass'?0:report.status==='completed-with-findings'?2:1;
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status,reason:report.reason??null})+'\n');
  console.log('Report: '+report.status);
}
