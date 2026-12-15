// SPDX-License-Identifier: GPL-3.0-only
// AD-1.2n: equivalent specific writable Edit confirmation; no input/model.
import assert from 'node:assert/strict';
import path from 'node:path';
import childProcess,{spawn,execFile,spawnSync} from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {DesktopCatalog} from '../../apps/desktop/desktop-catalog.mjs';
import {applicationBridgeExecutable} from '../../integrations/desktop-actions/service.mjs';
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
const report={schema:1,sourceCommit,environment:'windows-sandbox',scope:'paired writable Edit confirmation; legacy versus resident L3 versus resident L2; no input or model',status:'incomplete',phases:[],system:{osRelease:release(),logicalCpus:cpus().length,memoryBytes:totalmem(),node:process.version},fixtureClosed:false};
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
let catalog,legacyExe,legacyDispatch=false,legacyClosures=[];
const modes=['legacy','l3','l2'];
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
  const kind=args[0]==='--metadata-event'?'metadata':['--l2','--l2-edit','--l2-resident','--l2-edit-resident'].includes(args[0])?'l2':'l3';
  const offset=args[0]==='--l3-evidence'||kind==='l2'?1:0;
  check(kind==='metadata'||(args[offset]===identity.a&&args[offset+1]===identity.pid&&args[offset+2]===identity.born),'worker-owner');
  check(kind!=='l2'||activePhase.mode==='l2'&&args[0]==='--l2-edit-resident','worker-mode');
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
          if(frames.length>=128)throw Error('proof-limit');
          frames.push({generation:p.monitorGeneration,epoch:BigInt(p.foregroundEpoch)});
        }else if(kind==='l3'){
          if(activePhase.mode==='l2'){
            if(!Array.isArray(value.l2Evidence))throw Error('evidence-missing');
            evidenceCount=value.l2Evidence.length;evidenceIds=new Set(value.l2Evidence.map(e=>e.runtimeId));
          }else if(Object.hasOwn(value,'l2Evidence'))throw Error('unexpected-evidence');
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
  if(backend){const status=backend.status();check(r?.observationBackendClosed===true&&!status.active&&!status.metadataPresent&&!status.l2Present&&!status.quarantined&&!status.coordinator.active,'backend-close');}
  else check(r?.ok===true,'legacy-close');
  await within(Promise.all(legacyClosures),5000);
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

function spawnLegacy(file,args,opts){
  check(activePhase&&legacyDispatch&&file===legacyExe&&Array.isArray(args)&&args.length===0,'unexpected-stock-spawn');
  const at=stamp(),child=nativeSpawn(file,args,opts),record={kind:'legacy',requests:0,replyTimesMs:[],sequences:[],dispatchMs:stamp()-at,closed:false,exitCode:null};
  records.push(record);record.sampleId=registerProcess('legacy',child.pid).id;
  const end=child.stdin.end.bind(child.stdin);
  child.stdin.end=(...a)=>{record.requests++;return end(...a);};
  legacyClosures.push(new Promise(resolve=>child.once('close',code=>{record.closed=true;record.exitCode=code;record.lifetimeMs=stamp()-at;resolve();})));
  return child;
}
function assertTruth(state,provider,original,writable){
  check(state.sameHandle&&state.sameInstance&&state.direct&&state.visible&&state.enabled&&state.readOnly===!writable&&
    sameIdentity(original,provider)&&stableTruth(provider,false)&&provider.valueIsReadOnly===!writable,'provider-truth');
}
function decisionFromL3(snapshot,original){
  if(!snapshot||snapshot.controlsTruncated!==false)return 'unknown';
  const items=snapshot.untrustedControls.filter(c=>c.id===original.runtime&&!Object.hasOwn(c,'surface'));
  return items.length===1&&items[0].type==='ControlType.Edit'&&items[0].automationId===original.automation&&items[0].editable===true?'writable':'unknown';
}
function verdict(decision,writable){
  return decision==='unknown'?'unknown':(decision==='writable')===writable?'correct':decision==='writable'?'false-accept':'false-reject';
}
const counts=[1,2,4,8];
const permutations=[['legacy','l3','l2'],['l3','l2','legacy'],['l2','legacy','l3'],['legacy','l2','l3']];
const blocks=counts.map((n,i)=>({id:i+1,n,order:permutations[i]})).concat([...counts].reverse().map((n,i)=>({id:i+5,n,order:[...permutations[3-i]].reverse()})));
const recoveryBlock={id:9,n:2,order:['l3','legacy','l2'],recovery:true};
function sanitizeProcesses(phase){
  phase.processes=phase.processes.map(p=>({kind:p.kind,resourceComplete:p.resourceComplete===true,cpuMs:p.cpuMs??null,
      privateBytes:p.privateBytes??p.resources?.sampledPeakPrivateBytes??null,workingSetBytes:p.workingSetBytes??p.resources?.sampledPeakWorkingSetBytes??null}));
}
async function runPhase(block,mode,original,reset){
  stage='block-'+block.id+'-'+mode;
  records=[];frames=[];rawSecond=null;evidenceCount=null;evidenceIds=new Set();telemetryBad=false;legacyClosures=[];
  const phase={block:block.id,rechecks:block.n,mode,recovery:!!block.recovery,rows:[],processes:[],closed:false};
  report.phases.push(phase);
  const before=checkedState(await request('check'));
  check(before.target===reset.target,'target-handle-changed');
  assertTruth(before,await inspect(before),original,true);
  activePhase=phase;
  registerProcess('host',process.pid);registerProcess('fixture',fixture.pid);registerProcess('sampler',sampler.pid);
  backend=mode==='legacy'?null:new NativeObservationBackend({receipt,policy,enableTargetedRead:mode==='l2',targetedMode:mode==='l2'?'resident':'one-shot',spawnChild:spawnMeasured});
  const validateRaw=v=>{
    check(v?.ok===true&&v.windowId===identity.a&&v.processId===identity.pid&&v.startedAtTicks===identity.born&&Array.isArray(v.untrustedControls),'native-identity');
    rawSecond=v;return v;
  };
  const facade=backend?{requiresObservationEpoch:true,begin:o=>{owner=o;backend.begin(o);},end:o=>backend.end(o),
    abandonObservation:o=>backend.abandonObservation(o),read:async(o,opts)=>{
      if(opts.observation.phase!=='publish')await proof('A');
      const v=await backend.read(o,opts);
      if(opts.observation.phase!=='publish'){check(!Object.hasOwn(v,'l2Evidence'),'private-evidence-leak');validateRaw(v);}
      return v;
    }}:null;
  control=new ComputerControl({observationBackend:facade,allowed,canStart:allowed,currentTurn:()=>stage,visionAvailable:()=>false,
    bridge:async(command,options)=>{
      check(mode==='legacy'&&command.action==='computer_state'&&Object.keys(command).length===1&&!legacyDispatch,'unexpected-native-command');
      await proof('A');legacyDispatch=true;
      try{return validateRaw(await catalog.bridge(root,{action:'computer_state',ignoreProcessId:String(process.pid)},{...options,stillAllowed:allowed}));}
      finally{legacyDispatch=false;}
    },registerEscape:()=>true,unregisterEscape:()=>{},showBorder:async()=>{},hideBorder:async()=>{}});
  const options={signal,stillAllowed:allowed};
  const started=stamp(),cpu=process.cpuUsage();let bound;
  async function observe(){
    rawSecond=null;const at=stamp();
    const v=await control.execute({action:'observe',vision:false},signal);
    check(v.ok===true&&v.window.windowId===identity.a,'observe-contract');
    if(backend)check(v.readOnly===true&&control.session.target===null&&v.targets.every(t=>!Object.hasOwn(t,'targetId')&&!Object.hasOwn(t,'clickKind')),'read-only-contract');
    check(rawSecond,'native-snapshot');
    return {decision:decisionFromL3(rawSecond,original),elapsedMs:stamp()-at};
  }
  async function bind(){
    const at=stamp();
    check(evidenceIds.has(original.runtime),'target-evidence');
    const v=await backend.bindTarget(owner,original.runtime,options);shape(v,true,false);
    check(v.status==='matched'&&v.valueIsReadOnly===false,'bind-state');bound=v;
    return stamp()-at;
  }
  async function recheck(index,writable,kind='recheck'){
    await proof('A');const at=stamp();
    let decision='unknown',errorCode=null;
    try{
      if(mode==='l2'&&kind!=='fresh-observe'){
        const v=await backend.readTarget(owner,bound.token,options);shape(v,false,false);
        if(v.status==='matched')decision=v.valueIsReadOnly?'readonly':'writable';
      }else decision=(await observe()).decision;
    }catch(e){if(signal.aborted||e.safeCode)throw e;errorCode=code(e);}
    const elapsedMs=stamp()-at;
    await proof('A');
    const state=checkedState(await request('check'));
    check(state.sameInstance&&state.sameHandle&&state.readOnly===!writable,'truth-state');
    phase.rows.push({index,kind,elapsedMs,decision,truth:writable?'writable':'readonly',verdict:verdict(decision,writable),...(errorCode?{errorCode}:{})});
    if(errorCode)throw Object.assign(Error('operation-failed'),{safeCode:'operation-failed'});
  }
  try{
    await control.begin('Confirm writable state of isolated synthetic Edit',{signal});phase.beginMs=stamp()-started;
    await proof('A');const first=await observe();phase.observeMs=first.elapsedMs;
    phase.initialDecision=first.decision;
    check(first.decision==='writable','initial-target-unknown');
    if(mode==='l2')phase.bindMs=await bind();
    else phase.bindMs=0;
    phase.setupMs=stamp()-started;
    if(block.recovery){
      await proof('A');const changed=checkedState(await request('readonly'));
      assertTruth(changed,await inspect(changed),original,false);
      await recheck(1,false);
      const restored=checkedState(await request('writable'));
      assertTruth(restored,await inspect(restored),original,true);
      // Explicit full observe; L2 token invalidated by new logical observation.
      const recoveryAt=stamp();
      await recheck(2,true,'fresh-observe');
      if(mode==='l2')phase.rebindMs=await bind();
      else phase.rebindMs=0;
      phase.recoveryMs=stamp()-recoveryAt;
    }else{
      for(let i=1;i<=block.n;i++)await recheck(i,true);
    }
    phase.operationWallMs=stamp()-started;
  }finally{
    const stopAt=stamp();let closeError=null;
    try{await endControl();}catch(e){closeError=e;report.cleanupFailed=true;}
    phase.stopMs=stamp()-stopAt;
    phase.sessionWallMs=stamp()-started;phase.nodeCpuMs=Object.values(process.cpuUsage(cpu)).reduce((n,v)=>n+v,0)/1000;
    phase.workers=records.map(w=>({kind:w.kind,requests:w.requests,closed:w.closed,exitCode:w.exitCode,dispatchMs:w.dispatchMs,
      lifetimeMs:w.lifetimeMs??0,shutdownMs:w.shutdownMs??0,replyTimesMs:w.replyTimesMs}));
    try{await flushResources(phase);}catch(e){closeError??=e;}
    finally{activePhase=null;sanitizeProcesses(phase);}
    const count=k=>records.filter(r=>r.kind===k).length,requests=k=>records.filter(r=>r.kind===k).reduce((n,r)=>n+r.requests,0);
    const observes=mode==='l2'?(block.recovery?2:1):block.n+1;
    const targeted=mode==='l2'?(block.recovery?3:block.n+1):0;
    phase.protocolComplete=!telemetryBad&&records.every(w=>w.closed&&w.exitCode===0&&(w.kind==='legacy'||w.replyTimesMs.length===w.requests))&&
      (mode==='legacy'?count('legacy')===observes*2&&requests('legacy')===observes*2&&records.length===observes*2:
        count('legacy')===0&&requests('l3')===observes*2&&requests('metadata')===observes*5+targeted*3&&frames.length===observes*5+targeted*3&&
        frames.every(f=>f.generation===frames[0].generation&&f.epoch===frames[0].epoch)&&requests('l2')===targeted&&count('l2')===(mode==='l2'?(block.recovery?2:1):0))&&
      phase.rows.length===block.n;
    phase.closed=records.every(w=>w.closed)&&!report.cleanupFailed;
    if(closeError)throw closeError;
  }
  const after=checkedState(await request('check'));
  check(after.target===reset.target,'target-handle-changed');assertTruth(after,await inspect(after),original,true);
  phase.providerTruth=true;
  console.log(stage+' complete; '+phase.sessionWallMs.toFixed(1)+' ms');
  check(phase.protocolComplete,'protocol-coverage');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage,completed:report.phases.length,total:27})+'\n');
}
try{
  stage='build';const folder=path.join(root,'.runtime','ad1-l2-practical');mkdirSync(folder,{recursive:true});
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
    '/r:System.Web.Extensions.dll','/out:'+samplerExe,path.join(root,'tools/verify/native/AD1ProcessSampler.cs')],{windowsHide:true,encoding:'utf8',timeout:20000,maxBuffer:65536});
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
  escape=new NativeEscapeStop({root,durationMs:480000});
  check(await escape.start({onEscape:()=>aborter.abort(Error('escape')),onFailure:()=>aborter.abort(Error('escape-watcher'))}),'escape-arm');



  report.candidateSha256=receipt.executableSha256;
  catalog=new DesktopCatalog({root,state:path.join(folder,'state'),filePermissions:{},fullAccess:allowed,accessAllowed:allowed,currentTurn:()=>stage});
  legacyExe=applicationBridgeExecutable(root);
  childProcess.spawn=spawnLegacy;syncBuiltinESMExports();
  for(const block of [...blocks,recoveryBlock]){
    stage='reset-block-'+block.id;
    const reset=checkedState(await request('reset')),original=await inspect(reset);
    assertTruth(reset,original,original,true);
    for(const mode of block.order)await runPhase(block,mode,original,reset);
  }
  report.status='collected';
}catch(e){
  report.failedStage=stage;report.reason=typeof e.safeCode==='string'?e.safeCode:signal.aborted?'cancelled':'stage-failed';
  if(typeof e.code==='string'&&/^OBSERVATION_[A-Z0-9_]{1,60}$/.test(e.code))report.errorCode=e.code;
  console.error(stage+' / '+report.reason);
}finally{
  try{await endControl();}catch{report.cleanupFailed=true;}
  childProcess.spawn=nativeSpawn;syncBuiltinESMExports();
  try{await catalog?.close();escape?.stop();}catch{report.cleanupFailed=true;}
  if(fixture){try{if(!fixtureClosed)fixture.stdin.end('stop\n');await within(closure,3000);}
    catch{try{fixture.kill();await within(closure,3000);}catch{}}}
  if(sampler){try{if(!samplerClosed)sampler.stdin.end('stop\n');await within(samplerClosure,3000);}
    catch{try{sampler.kill();await within(samplerClosure,3000);}catch{}}}
  report.samplerClosed=samplerClosed;report.samplerExit=samplerExit;
  report.fixtureClosed=fixtureClosed;report.fixtureExit=fixtureExit;
  const complete=report.status==='collected'&&report.phases.length===27&&
    report.phases.every(p=>p.closed&&p.protocolComplete&&p.providerTruth)&&fixtureClosed&&fixtureExit===0&&samplerClosed&&samplerExit===0&&!samplerBroken&&!report.cleanupFailed;
  for(const phase of report.phases)sanitizeProcesses(phase);
  const rows=report.phases.flatMap(p=>p.rows);
  report.findings={falseAccept:rows.filter(r=>r.verdict==='false-accept').length,falseReject:rows.filter(r=>r.verdict==='false-reject').length,
    unknown:rows.filter(r=>r.verdict==='unknown').length,resourceMissing:report.phases.reduce((n,p)=>n+(p.resourceCoverage?.total??p.processes.length)-(p.resourceCoverage?.complete??0),0)};
  const steady=report.phases.filter(p=>!p.recovery);
  report.status=complete?(report.findings.falseAccept===0&&report.findings.falseReject===0&&report.findings.resourceMissing===0&&steady.every(p=>p.rows.every(r=>r.verdict==='correct'))&&report.phases.filter(p=>p.recovery).every(p=>p.rows.every(r=>r.verdict==='correct'||r.truth==='readonly'&&r.verdict==='unknown'))?'pass':'completed-with-findings'):'incomplete';
  process.exitCode=report.status==='pass'?0:report.status==='completed-with-findings'?2:1;
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status,reason:report.reason??null})+'\n');
  console.log('Report: '+report.status);
}
