// SPDX-License-Identifier: GPL-3.0-only
// Paired same-fixture one-shot/resident L2 benchmark. No input or model.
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
const report={schema:1,sourceCommit,environment:'windows-sandbox',scope:'paired one-shot versus resident Button/Edit L2, same physical owned target within block; actual ComputerControl L3; no input, model or Electron',status:'incomplete',phases:[],pairs:[],aggregates:[],system:{osRelease:release(),logicalCpus:cpus().length,memoryBytes:totalmem(),node:process.version},fixtureClosed:false};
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
let activePhase=null,nextSampleId=0,sampler,samplerLines,samplerClosure,samplerClosed=false,samplerExit=null,samplerBroken=false;
const stamp=()=>performance.now();
const warmCount=8;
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
  const at=stamp(),child=spawn(file,args,opts),kind=args[0]==='--metadata-event'?'metadata':['--l2','--l2-edit','--l2-resident','--l2-edit-resident'].includes(args[0])?'l2':'l3';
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
          if(frames.length>=40)throw Error('proof-limit');
          frames.push({generation:p.monitorGeneration,epoch:BigInt(p.foregroundEpoch)});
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

function stats(values){
  check(values.length>0&&values.every(v=>Number.isFinite(v)&&v>=0),'timing-values');
  const a=[...values].sort((x,y)=>x-y),n=a.length,m=Math.floor(n/2);
  return {n,min:a[0],median:n%2?a[m]:(a[m-1]+a[m])/2,p95:a[Math.ceil(.95*n)-1],max:a[n-1]};
}
const blocks=[
  {id:1,type:'edit',order:['one-shot','resident']},
  {id:2,type:'button',order:['resident','one-shot']},
  {id:3,type:'button',order:['one-shot','resident']},
  {id:4,type:'edit',order:['resident','one-shot']}
];
function assertTruth(state,provider,original,button){
  check(state.sameHandle&&state.sameInstance&&state.direct&&state.visible&&state.enabled&&
    sameIdentity(original,provider)&&stableTruth(provider,button)&&(button||provider.valueIsReadOnly===false),'provider-truth');
}
async function runPhase(block,mode,original,reset){
  const button=block.type==='button';
  stage='block-'+block.id+'-'+block.type+'-'+mode;
  records=[];frames=[];rawSecond=null;evidenceCount=null;evidenceIds=new Set();telemetryBad=false;
  const phase={block:block.id,type:block.type,mode,rows:[],processes:[],closed:false};
  report.phases.push(phase);
  // Inspector outside measured region; same physical target retained across modes.
  const before=checkedState(await request('check'));
  check(before.target===reset.target,'target-handle-changed');
  assertTruth(before,await inspect(before),original,button);
  activePhase=phase;
  registerProcess('host',process.pid);registerProcess('fixture',fixture.pid);registerProcess('sampler',sampler.pid);
  backend=new NativeObservationBackend({receipt,policy,enableTargetedRead:true,targetedMode:mode,spawnChild:spawnMeasured});
  const facade={requiresObservationEpoch:true,begin:o=>{owner=o;backend.begin(o);},end:o=>backend.end(o),
    abandonObservation:o=>backend.abandonObservation(o),
    read:async(o,opts)=>{
      const v=await backend.read(o,opts);
      if(opts.observation.phase!=='publish')check(!Object.hasOwn(v,'l2Evidence'),'private-evidence-leak');
      if(opts.observation.phase==='second')rawSecond=v;
      return v;
    }};
  control=new ComputerControl({observationBackend:facade,allowed,canStart:allowed,currentTurn:()=>stage,
    bridge:async()=>{throw Object.assign(Error('legacy-forbidden'),{safeCode:'legacy-forbidden'});},visionAvailable:()=>false,
    registerEscape:()=>true,unregisterEscape:()=>{},showBorder:async()=>{},hideBorder:async()=>{}});
  const options={signal,stillAllowed:allowed};
  const started=stamp(),cpu=process.cpuUsage();
  let bound;
  try{
    await control.begin('Observe isolated owned L2 benchmark fixture',{signal});
    const at=stamp(),publicValue=await control.execute({action:'observe',vision:false},signal);phase.observeMs=stamp()-at;
    check(publicValue.ok===true&&publicValue.readOnly===true&&publicValue.window.windowId===identity.a&&control.session.target===null&&
      publicValue.targets.every(t=>!Object.hasOwn(t,'targetId')&&!Object.hasOwn(t,'clickKind'))&&
      !/l2Evidence|foregroundEpoch|monitorGeneration|callbackLagMs/.test(JSON.stringify(publicValue)),'public-contract');
    const selected=rawSecond.untrustedControls.filter(c=>c.id===original.runtime&&c.type===(button?'ControlType.Button':'ControlType.Edit')&&!Object.hasOwn(c,'surface'));
    phase.targetEvidence=evidenceIds.has(original.runtime);
    check(selected.length===1&&phase.targetEvidence&&(button||selected[0].editable===true),'target-evidence');
    // Keep the entire sequence within the existing 30s evidence lifetime.
    const doRead=async(index)=>{
      await proof('A');
      const counts=records.filter(r=>r.kind==='l2').reduce((n,r)=>n+r.requests,0);
      const proofCount=frames.length;
      const at=stamp();
      const v=index===0?await backend.bindTarget(owner,original.runtime,options):await backend.readTarget(owner,bound.token,options);
      const elapsedMs=stamp()-at;shape(v,index===0,button);
      check(v.status==='matched'&&(button||v.valueIsReadOnly===false),'target-mismatch');
      if(index===0)bound=v;
      const l2=records.filter(r=>r.kind==='l2'),worker=l2.at(-1);
      const requestIndex=worker.requests-1;
      check(l2.reduce((n,r)=>n+r.requests,0)===counts+1&&frames.length===proofCount+3&&
        worker.replyTimesMs.length===worker.requests&&worker.mode===mode&&worker.type===block.type,'request-coverage');
      check(mode==='resident'?l2.length===1&&!worker.closed&&backend.status().l2Present:
        l2.length===index+1&&worker.closed&&worker.exitCode===0&&!backend.status().l2Present,'worker-reuse');
      const proofWorker=records.find(r=>r.kind==='metadata');
      const proofMs=proofWorker.replyTimesMs.slice(-3);
      check(proofMs.length===3&&proofMs.every(Number.isFinite),'proof-timing');
      phase.rows.push({index,cold:index===0,elapsedMs,l2IpcMs:worker.replyTimesMs[requestIndex],metadataIpcMs:proofMs,
        l2WorkerOrdinal:l2.length,l2Sequence:worker.sequences[requestIndex],status:v.status,kind:v.kind,readOnly:v.readOnly,
        ...(!button?{valueIsReadOnly:v.valueIsReadOnly}:{})});
      await proof('A');
    };
    for(let i=0;i<=warmCount;i++)await doRead(i);
    phase.operationWallMs=stamp()-started;
  }finally{
    const stopAt=stamp();await endControl();phase.stopMs=stamp()-stopAt;
    phase.sessionWallMs=stamp()-started;phase.nodeCpuMs=Object.values(process.cpuUsage(cpu)).reduce((n,v)=>n+v,0)/1000;
    phase.workers=records;
    await flushResources(phase);activePhase=null;
    const count=k=>records.filter(r=>r.kind===k).length,requests=k=>records.filter(r=>r.kind===k).reduce((n,r)=>n+r.requests,0);
    phase.protocolComplete=!telemetryBad&&records.every(r=>r.closed&&r.exitCode===0&&r.replyTimesMs.length===r.requests)&&
      count('l3')===1&&requests('l3')===2&&count('metadata')===1&&requests('metadata')===32&&frames.length===32&&
      frames.every(f=>f.generation===frames[0].generation&&f.epoch===frames[0].epoch)&&
      count('l2')===(mode==='resident'?1:9)&&requests('l2')===9&&phase.rows.length===9;
    phase.closed=records.every(r=>r.closed);
    phase.resourceComplete=phase.resourceCoverage.complete===phase.resourceCoverage.total;
    if(phase.rows.length===9){
      phase.summary={bindMs:phase.rows[0].elapsedMs,rechecks:stats(phase.rows.slice(1).map(r=>r.elapsedMs)),
        ipc:stats(phase.rows.slice(1).map(r=>r.l2IpcMs)),l2Starts:count('l2')};
      const l2resources=phase.processes.filter(p=>p.kind==='l2');
      phase.l2Resources={complete:l2resources.every(p=>p.resourceComplete),
        cpuMs:l2resources.every(p=>p.resourceComplete)?l2resources.reduce((n,p)=>n+p.cpuMs,0):null,
        maxIndividualPrivateBytes:l2resources.every(p=>p.resourceComplete)?Math.max(...l2resources.map(p=>p.resources.sampledPeakPrivateBytes)):null,
        maxIndividualWorkingSetBytes:l2resources.every(p=>p.resourceComplete)?Math.max(...l2resources.map(p=>p.resources.sampledPeakWorkingSetBytes)):null};
    }
  }
  const after=checkedState(await request('check'));check(after.target===reset.target,'target-handle-changed');
  assertTruth(after,await inspect(after),original,button);
  phase.providerTruth=true;
  check(phase.protocolComplete,'protocol-coverage');
  console.log(stage+' complete; median '+phase.summary.rechecks.median.toFixed(1)+' ms');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage,completed:report.phases.length,total:8})+'\n');
  return phase;
}
try{
  stage='build';const folder=path.join(root,'.runtime','ad1-l2-benchmark');mkdirSync(folder,{recursive:true});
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
  stage='sampler-build';
  const samplerExe=path.join(folder,'AD1ProcessSampler.exe');
  // Build diagnostics are from our fixed test source and disposable guest paths,
  // never from foreground/UI payloads. Keep compiler output bounded and separate.
  const build=spawnSync(csc,['/nologo','/target:exe','/platform:x64','/optimize+',
    '/r:System.Web.Extensions.dll','/out:'+samplerExe,path.join(root,'tools/verify/native/AD1ProcessSampler.cs')],{windowsHide:true,encoding:'utf8',timeout:20000,maxBuffer:65536});
  const compilerText=((build.stdout??'')+'\n'+(build.stderr??'')).slice(0,8192);
  report.samplerBuild={exitCode:build.status,signal:build.signal??null,
    errorCode:typeof build.error?.code==='string'?build.error.code:null,
    diagnostics:[...new Set(compilerText.match(/\bCS\d{4}\b/g)??[])]};
  writeFileSync(path.join(output,'sampler-build.txt'),compilerText);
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
  deadline=Date.now()+180000;
  escape=new NativeEscapeStop({root,durationMs:180000});
  check(await escape.start({onEscape:()=>aborter.abort(Error('escape')),onFailure:()=>aborter.abort(Error('escape-watcher'))}),'escape-arm');



  report.candidateSha256=receipt.executableSha256;
  report.protocol={blocks,warmCount,coldBindPerPhase:1,inspector:'before/after each phase; fixture foreground check before/after each request',samplerIntervalMs:50};
  for(const block of blocks){
    stage='reset-block-'+block.id;
    const reset=checkedState(await request(block.type==='button'?'reset-button':'reset')),original=await inspect(reset);
    assertTruth(reset,original,original,block.type==='button');
    const results={};
    for(const mode of block.order)results[mode]=await runPhase(block,mode,original,reset);
    for(let i=0;i<=warmCount;i++){
      const left=results['one-shot'].rows[i],right=results.resident.rows[i];
      report.pairs.push({block:block.id,type:block.type,index:i,cold:i===0,
        exact:['status','kind','readOnly','valueIsReadOnly'].every(k=>left[k]===right[k]),
        oneShotMs:left.elapsedMs,residentMs:right.elapsedMs});
    }
  }
  for(const type of ['edit','button'])for(const mode of ['one-shot','resident']){
    const phases=report.phases.filter(p=>p.type===type&&p.mode===mode),rows=phases.flatMap(p=>p.rows);
    report.aggregates.push({type,mode,bind:stats(rows.filter(r=>r.cold).map(r=>r.elapsedMs)),
      recheck:stats(rows.filter(r=>!r.cold).map(r=>r.elapsedMs)),warmL2Ipc:stats(rows.filter(r=>!r.cold).map(r=>r.l2IpcMs)),
      metadataSum:stats(rows.filter(r=>!r.cold).map(r=>r.metadataIpcMs.reduce((n,v)=>n+v,0))),
      observe:stats(phases.map(p=>p.observeMs)),stop:stats(phases.map(p=>p.stopMs)),
      sessionWall:stats(phases.map(p=>p.sessionWallMs)),l2Starts:phases.reduce((n,p)=>n+p.summary.l2Starts,0),
      l2CpuMs:phases.every(p=>p.l2Resources.complete)?phases.reduce((n,p)=>n+p.l2Resources.cpuMs,0):null,
      maxIndividualL2PrivateBytes:phases.every(p=>p.l2Resources.complete)?Math.max(...phases.map(p=>p.l2Resources.maxIndividualPrivateBytes)):null});
  }
  const all=report.phases.flatMap(p=>p.workers);
  report.totals={l3Reads:all.filter(w=>w.kind==='l3').reduce((n,w)=>n+w.requests,0),
    l2Requests:all.filter(w=>w.kind==='l2').reduce((n,w)=>n+w.requests,0),
    proofs:all.filter(w=>w.kind==='metadata').reduce((n,w)=>n+w.requests,0),
    l2Starts:all.filter(w=>w.kind==='l2').length,ownedWorkers:all.length};
  report.findings={parityDifferences:report.pairs.filter(p=>!p.exact).length,
    incompleteResourceSamples:report.phases.reduce((n,p)=>n+p.resourceCoverage.total-p.resourceCoverage.complete,0)};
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
  if(sampler){try{if(!samplerClosed)sampler.stdin.end('stop\n');await within(samplerClosure,3000);}
    catch{try{sampler.kill();await within(samplerClosure,3000);}catch{}}}
  report.samplerClosed=samplerClosed;report.samplerExit=samplerExit;
  report.fixtureClosed=fixtureClosed;report.fixtureExit=fixtureExit;
  const complete=report.status==='collected'&&report.phases.length===8&&report.pairs.length===36&&report.aggregates.length===4&&
    report.phases.every(p=>p.closed&&p.protocolComplete&&p.providerTruth)&&fixtureClosed&&fixtureExit===0&&samplerClosed&&samplerExit===0&&!samplerBroken&&!report.cleanupFailed;
  const fullCounts=report.totals?.l3Reads===16&&report.totals?.l2Requests===72&&report.totals?.proofs===256&&report.totals?.l2Starts===40&&report.totals?.ownedWorkers===56;
  report.status=complete&&fullCounts?(Object.values(report.findings).every(n=>n===0)?'pass':'completed-with-findings'):'incomplete';
  process.exitCode=report.status==='pass'?0:report.status==='completed-with-findings'?2:1;
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status,reason:report.reason??null})+'\n');
  console.log('Report: '+report.status);
}
