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
const report={schema:1,sourceCommit,environment:'windows-sandbox',scope:'ComputerControl owned foreground handoff and permission revocation; explicit fresh turn recovery; no input or model',status:'incomplete',phases:[],fixtureClosed:false};
const aborter=new AbortController(),signal=aborter.signal;
let fixture,fixtureClosed=false,fixtureExit=null,closure,lines,escape,backend,owner,identity,stage='setup',deadline=Date.now()+280000;
const check=(condition,code)=>{if(!condition)throw Object.assign(Error(code),{safeCode:code});};
let permission=true;
const fixtureAllowed=()=>!signal.aborted&&!fixtureClosed&&Date.now()<deadline;
const allowed=()=>permission&&fixtureAllowed();
async function within(p,ms=5000){let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(Error('fixture-timeout'),{safeCode:'fixture-timeout'})),ms);})]);}finally{clearTimeout(timer);}}
async function line(){const next=await within(lines.next());check(!next.done&&next.value.length<=4096,'fixture-frame');try{return JSON.parse(next.value);}catch{throw Object.assign(Error('fixture-json'),{safeCode:'fixture-json'});}}
async function request(command){check(fixtureAllowed(),'not-authorized');fixture.stdin.write(command+'\n');return line();}
async function proof(which){
  const p=await request('check');
  check(p.kind==='state'&&p.armed===true&&!p.lost&&p.which===which&&p.hwnd===identity[which.toLowerCase()]&&p.pid===identity.pid&&p.born===identity.born,'fixture-foreground');
}


const exec=promisify(execFile);
const policy={maxAgeMs:30000,maxReads:250,faultBaseMs:250,maxBackoffMs:4000,historyLimit:64};
let receipt,exe,control=null,records=[],frames=[],rawSecond=null,evidenceIds=new Set(),telemetryBad=false,acceptedAt=null,turn=0;
let lane=null,escapeClosure=null,stopPromise=null,bridgeCalls=0,visionCalls=0,adapterCalls=0;
let gateAt=null;
const stamp=()=>performance.now();

function spawnMeasured(file,args,opts){
  check(lane,'spawn-outside-lane');
  const kind=args[0]==='--metadata-event'?'metadata':'l3';
  check(kind==='metadata'?args.length===2&&args[1]===String(process.pid):args.length===5&&args[0]===identity.a&&args[1]===identity.pid&&args[2]===identity.born,'worker-owner');
  check(!records.some(w=>w.kind===kind&&!w.closed),'overlapping-worker');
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
          if(frames.length>=128||![identity.a,identity.b].includes(p.identity.windowId)||p.identity.processId!==identity.pid||p.identity.startedAtTicks!==identity.born)throw Error('proof-owner');
          frames.push({generation:p.monitorGeneration,epoch:p.foregroundEpoch,which:p.identity.windowId===identity.a?'A':'B'});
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

function truth(state,provider,original){
  check(state.sameInstance&&state.sameHandle&&state.direct&&state.visible&&state.enabled&&!state.readOnly&&stableTruth(provider,false)&&provider.valueIsReadOnly===false&&sameIdentity(provider,original),'provider-truth');
}
function resetLane(next){
  check(!lane||records.every(w=>w.closed)&&lane.escapeClosed===true,'previous-lane-live');
  records=[];frames=[];rawSecond=null;telemetryBad=false;acceptedAt=null;next.workers=records;lane=next;
  report.phases.push(next);escapeClosure=null;stopPromise=null;
}
function tally(){return [records.length,records.reduce((n,w)=>n+w.requests,0),records.reduce((n,w)=>n+w.replies,0),bridgeCalls,visionCalls,adapterCalls].join(',');}

const plan=['handoff','handoff-recovery','aba-publish','aba-publish-recovery','revoke','revoke-recovery'];
async function switchOwned(from,to){
  await proof(from);
  check((await request(to==='B'?'switch':'back')).kind==='ack','switch-ack');
  const end=stamp()+2000;
  for(;;){
    const p=await request('check');
    check(p.kind==='state'&&p.armed===true&&!p.lost&&p.pid===identity.pid&&p.born===identity.born,'switch-identity');
    if(p.which===to&&p.hwnd===identity[to.toLowerCase()])return;
    check(p.which===from&&p.hwnd===identity[from.toLowerCase()]&&stamp()<end,'switch-foreground');
    await delay(5,undefined,{signal});
  }
}
function counts(phase,metadata,l3,advance,which){
  const n={metadata,l3},last=frames.at(-1),first=frames[0];
  phase.protocolComplete=!telemetryBad&&records.length===2&&Object.entries(n).every(([kind,requests])=>{
    const a=records.filter(w=>w.kind===kind);
    return a.length===1&&a[0].requests===requests&&a[0].replies===requests&&a[0].closed&&a[0].exitCode===0;
  })&&frames.length===metadata&&frames.every(f=>f.generation===first.generation)&&
    frames.slice(0,-1).every(f=>f.epoch===first.epoch&&f.which==='A')&&last.which===which;
  phase.epochAdvance=Number(BigInt(last.epoch)-BigInt(first.epoch));
  check(phase.protocolComplete&&phase.epochAdvance>=advance&&(advance!==0||phase.epochAdvance===0),'protocol-coverage');
}
function startWatcher(cancel){
  const phase=lane;
  escape=new NativeEscapeStop({root,durationMs:90000,spawnImpl:(file,args,opts)=>{
    const child=spawn(file,args,opts);
    escapeClosure=new Promise(resolve=>child.once('close',code=>{phase.escapeClosed=true;phase.escapeExit=code;resolve();}));
    return child;
  }});
  return escape.start({
    onEscape:()=>{cancel();aborter.abort(Error('operator-escape'));},
    onFailure:()=>{cancel();aborter.abort(Error('escape-watcher'));},
  });
}
async function verifyClosed(result){
  if(escapeClosure)await within(escapeClosure,5000);
  const s=backend.status();lane.closureConfirmed=result?.ok===true&&result.observationBackendClosed===true&&!s.active&&!s.closing&&!s.quarantined&&!s.metadataPresent&&!s.l2Present&&!s.coordinator.active&&records.every(w=>w.closed)&&lane.escapeClosed===true;
  check(lane.closureConfirmed,'backend-close');
}
async function denySameTurn(){
  const before=tally();
  try{await control.begin('Do not rearm same turn',{signal});throw Object.assign(Error('same-turn-rearmed'),{safeCode:'same-turn-rearmed'});}
  catch(e){if(e.safeCode)throw e;lane.sameTurnDenied=e.message==='Computer control was stopped for this turn. Wait for a new owner request.';}
  lane.noRearmDispatch=before===tally();check(lane.sameTurnDenied&&lane.noRearmDispatch,'same-turn-denial');
}
async function run(){
  stage='baseline';const state=checkedState(await request('reset')),original=await inspect(state);truth(state,original,original);
  const facade={requiresObservationEpoch:true,begin:o=>{owner=o;backend.begin(o);},end:o=>backend.end(o),
    abandonObservation:o=>backend.abandonObservation(o),
    read:async(o,opts)=>{
      // Only allow A or the explicitly confirmed owned B during the handoff proof.
      if(opts.observation.phase!=='publish')await proof(lane.name==='handoff'&&opts.observation.phase==='second'?'B':'A');
      const v=await backend.read(o,opts);
      if(opts.observation.phase!=='publish'){
        check(v.ok===true&&v.windowId===identity.a&&v.processId===identity.pid&&v.startedAtTicks===identity.born&&!Object.hasOwn(v,'l2Evidence')&&v.controlsTruncated===false&&
          v.untrustedControls.filter(c=>c.id===original.runtime&&c.type==='ControlType.Edit'&&c.editable===true&&!Object.hasOwn(c,'surface')).length===1,'native-contract');
      }else acceptedAt=stamp();
      if(lane.name==='handoff'&&opts.observation.phase==='first'){
        lane.firstReadComplete=true;
        const t=stamp();await switchOwned('A','B');lane.switchMs=stamp()-t;lane.switchConfirmed=true;gateAt=stamp();
      }else if(lane.name==='aba-publish'&&opts.observation.phase==='second'){
        lane.secondReadComplete=true;
        const t=stamp();await switchOwned('A','B');await switchOwned('B','A');lane.switchMs=stamp()-t;lane.switchConfirmed=true;gateAt=stamp();
      }else if(lane.name==='revoke'&&opts.observation.phase==='first'){
        lane.firstReadComplete=true;gateAt=stamp();permission=false;
        lane.supervisorDenied=control.supervise({indicatorVisible:true,escapeAvailable:escape.armed})===false;
        stopPromise=control.stop();
      }
      return v;
    }};
  const forbidden=()=>{bridgeCalls++;throw Object.assign(Error('bridge-forbidden'),{safeCode:'bridge-forbidden'});};
  const vision=()=>{visionCalls++;throw Object.assign(Error('vision-forbidden'),{safeCode:'vision-forbidden'});};
  control=new ComputerControl({observationBackend:facade,allowed,canStart:allowed,currentTurn:()=>turn,
    bridge:forbidden,visionAvailable:()=>true,capture:vision,describe:vision,readSteamText:vision,
    applicationAdapter:{observe:async()=>{adapterCalls++;throw Error('adapter-forbidden');}},
    registerEscape:startWatcher,unregisterEscape:()=>escape?.stop(),showBorder:async()=>{},hideBorder:async()=>{}});
  for(const name of ['handoff','aba-publish','revoke']){
    stage=name;resetLane({name,escapeClosed:false,pass:false});turn++;gateAt=null;
    await proof('A');await control.begin('Observe isolated fixture for owner boundary test',{signal});
    const oldOwner=owner;const at=stamp();let failure=null;
    try{await control.execute({action:'observe',vision:true},signal);}
    catch(e){if(e.safeCode)throw e;failure=e;}
    lane.observeAttemptMs=stamp()-at;
    lane.observeRejected=!!failure;lane.noPublication=!!failure&&acceptedAt===null;
    lane.denial=name==='revoke'&&failure&&lane.supervisorDenied&&stopPromise?'supervisor-revoked':failure?.code==='OBSERVATION_FOREGROUND_CHANGED'?'OBSERVATION_FOREGROUND_CHANGED':'unexpected';
    check(!signal.aborted&&gateAt!==null&&lane.noPublication&&lane.denial===(name==='revoke'?'supervisor-revoked':'OBSERVATION_FOREGROUND_CHANGED'),'boundary-not-confirmed');
    lane.rejectAfterBoundaryMs=stamp()-gateAt;
    await verifyClosed(await (stopPromise??control.stop()));
    lane.closeAfterBoundaryMs=stamp()-gateAt;
    counts(lane,name==='handoff'?3:name==='aba-publish'?5:2,name==='aba-publish'?2:1,name==='handoff'?1:name==='aba-publish'?2:0,name==='handoff'?'B':'A');
    const oldGeneration=frames[0].generation;
    if(name==='handoff')await switchOwned('B','A');
    permission=true;await denySameTurn();lane.pass=true;
    stage=name+'-recovery';resetLane({name:stage,escapeClosed:false,pass:false});turn++;
    await proof('A');await control.begin('New explicitly authorized isolated observation',{signal});
    lane.newOwner=owner!==oldOwner;check(lane.newOwner,'owner-reused');
    const t=stamp(),v=await control.execute({action:'observe',vision:true},signal);
    lane.observeMs=stamp()-t;
    lane.publicReadOnly=v.ok===true&&v.readOnly===true&&v.window.windowId===identity.a&&control.session.target===null&&
      v.targets.every(t=>!Object.hasOwn(t,'targetId')&&!Object.hasOwn(t,'clickKind'))&&
      !/l2Evidence|foregroundEpoch|monitorGeneration|callbackLagMs/.test(JSON.stringify(v));
    lane.newGeneration=frames[0]?.generation!==oldGeneration;
    check(lane.publicReadOnly&&lane.newGeneration,'fresh-observe-contract');
    await verifyClosed(await control.stop({blockTurn:false}));counts(lane,5,2,0,'A');
    const after=checkedState(await request('check'));truth(after,await inspect(after),original);lane.providerTruth=true;lane.pass=true;
    console.log(name+' and recovery PASS');
    writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage,completed:report.phases.length,total:6})+'\n');
  }
  check(bridgeCalls===0&&visionCalls===0&&adapterCalls===0,'forbidden-dispatch');
  report.status='collected';
}
try{
  stage='build';const folder=path.join(root,'.runtime','ad1-owner-gate');mkdirSync(folder,{recursive:true});
  mkdirSync(path.join(root,'.runtime','tmp'),{recursive:true});
  const {csc,references}=observationCompiler();exe=path.join(folder,'AD1EscapeFixture.exe');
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
      '/out:'+exe,path.join(root,'tools/verify/native/AD1EscapeFixture.cs')],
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
  backend=new NativeObservationBackend({receipt,policy,spawnChild:spawnMeasured});
  report.candidateSha256=receipt.executableSha256;
  await run();
}catch(e){
  report.failedStage=stage;report.reason=typeof e.safeCode==='string'?e.safeCode:signal.aborted?'cancelled':'stage-failed';
  if(typeof e.code==='string'&&/^OBSERVATION_[A-Z0-9_]{1,60}$/.test(e.code))report.errorCode=e.code;
  console.error(stage+' / '+report.reason);
}finally{
  try{if(control?.session||control?.stopping)await verifyClosed(await control.stop());}catch{report.cleanupFailed=true;}
  try{escape?.stop();if(escapeClosure)await within(escapeClosure,5000);}catch{report.cleanupFailed=true;}
  report.bridgeCalls=bridgeCalls;report.visionCalls=visionCalls;report.adapterCalls=adapterCalls;
  if(fixture){try{if(!fixtureClosed)fixture.stdin.end('stop\n');await within(closure,3000);}
    catch{try{fixture.kill();await within(closure,3000);}catch{}}}
  report.fixtureClosed=fixtureClosed;report.fixtureExit=fixtureExit;
  const complete=report.status==='collected'&&report.phases.length===6&&report.phases.every(p=>p.pass===true&&p.escapeClosed===true)&&fixtureClosed&&fixtureExit===0&&!report.cleanupFailed;
  report.status=complete?'pass':'incomplete';
  process.exitCode=report.status==='pass'?0:report.status==='completed-with-findings'?2:1;
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status,reason:report.reason??null})+'\n');
  console.log('Report: '+report.status);
}
