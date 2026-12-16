// SPDX-License-Identifier: GPL-3.0-only
// Native live safety qualification, not a performance benchmark.
import assert from 'node:assert/strict';
import path from 'node:path';
import childProcess,{spawn,execFile} from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {createHash} from 'node:crypto';
import {DesktopCatalog} from '../../apps/desktop/desktop-catalog.mjs';
import {applicationBridgeExecutable} from '../../integrations/desktop-actions/service.mjs';
import {selectObservationBackend} from '../../apps/desktop/observation-backend-mode.mjs';
import {promisify} from 'node:util';
import {createInterface} from 'node:readline';
import {mkdirSync,writeFileSync,readFileSync,existsSync,readdirSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {ComputerControl} from '../../apps/desktop/computer-control.mjs';
import {parseEventForegroundProof} from '../../integrations/desktop-actions/observation-backend.mjs';
import {observationCompiler} from '../../integrations/desktop-actions/observation-provision.mjs';
import {NativeEscapeStop} from '../../apps/desktop/native-escape-stop.mjs';
// Stock Escape bridge is built in a separate build-only Node child.

const root=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const input='C:\\AD1Input',output='C:\\AD1Output';
assert(process.platform==='win32'&&process.env.CAPRI_AD1_SANDBOX==='1'&&root.toLowerCase()==='c:\\ad1\\src'&&
  existsSync(path.join(input,'source.zip'))&&existsSync(output),'Use the dedicated Sandbox launcher.');
const sourceCommit=readFileSync(path.join(input,'commit.txt'),'utf8').trim();
assert(/^[a-f0-9]{40}$/.test(sourceCommit));
const report={schema:1,sourceCommit,environment:'windows-sandbox',scope:'production mode selector and direct ComputerControl injection; native legacy and resident read-only; no input or model',status:'incomplete',phases:[],fixtureClosed:false};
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
let lane=null,escapeClosure=null,stopPromise=null,bridgeCalls=0,visionCalls=0,adapterCalls=0;
const nativeSpawn=spawn,originalMode=process.env.CAPRI_OBSERVATION_BACKEND;
const candidateRoot=path.join(root,'.runtime','resident-observation');
let candidateExe=null,legacyExe=null,catalog=null,legacyDispatch=false,legacyClosures=[];
let original=null;
const stamp=()=>performance.now();

function spawnMeasured(file,args,opts){
  check(lane,'spawn-outside-lane');
  check(file===candidateExe&&lane.name==='resident-read-only','candidate-executable');
  const kind=args[0]==='--metadata-event'?'metadata':'l3';
  check(kind==='metadata'?args.length===2&&args[1]===String(process.pid):args.length===5&&args[0]===identity.a&&args[1]===identity.pid&&args[2]===identity.born,'worker-owner');
  check(!records.some(w=>w.kind===kind&&!w.closed),'overlapping-worker');
  const at=stamp(),child=nativeSpawn(file,args,opts),row={kind,requests:0,replies:0,closed:false,exitCode:null};records.push(row);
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
          validateNative(value);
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
  report.phases.push(next);escapeClosure=null;stopPromise=null;legacyClosures=[];bridgeCalls=0;visionCalls=0;adapterCalls=0;
}
function tally(){return [records.length,records.reduce((n,w)=>n+w.requests,0),records.reduce((n,w)=>n+w.replies,0),bridgeCalls,visionCalls,adapterCalls].join(',');}

function validateNative(v){
  check(v?.ok===true&&v.windowId===identity.a&&v.processId===identity.pid&&v.startedAtTicks===identity.born&&v.controlsTruncated===false&&!Object.hasOwn(v,'l2Evidence')&&
    v.untrustedControls.filter(c=>c.id===original.runtime&&c.type==='ControlType.Edit'&&c.editable===true&&!Object.hasOwn(c,'surface')).length===1,'native-contract');
  rawSecond=v;return v;
}
function dispatch(file,args,opts){
  if(file===candidateExe)return spawnMeasured(file,args,opts);
  check(lane&&lane.name!=='resident-read-only'&&legacyDispatch&&file===legacyExe&&Array.isArray(args)&&args.length===0,'unexpected-native-spawn');
  const at=stamp(),child=nativeSpawn(file,args,opts),row={kind:'legacy',requests:0,replies:0,closed:false,exitCode:null};records.push(row);
  const end=child.stdin.end.bind(child.stdin);
  child.stdin.end=(...a)=>{row.requests++;return end(...a);};
  legacyClosures.push(new Promise(resolve=>child.once('close',code=>{row.closed=true;row.exitCode=code;row.lifetimeMs=stamp()-at;resolve();})));
  return child;
}
function startWatcher(cancel){
  const phase=lane;
  escape=new NativeEscapeStop({root,durationMs:90000,spawnImpl:(file,args,opts)=>{
    const child=nativeSpawn(file,args,opts);
    escapeClosure=new Promise(resolve=>child.once('close',code=>{phase.escapeClosed=true;phase.escapeExit=code;resolve();}));
    return child;
  }});
  return escape.start({onEscape:()=>{cancel();aborter.abort(Error('operator-escape'));},onFailure:()=>{cancel();aborter.abort(Error('escape-watcher'));}});
}
async function verifyClosed(result){
  if(escapeClosure)await within(escapeClosure,5000);
  await within(Promise.all(legacyClosures),5000);
  const s=backend?.status();
  lane.closureConfirmed=result?.ok===true&&(!backend||result.observationBackendClosed===true&&!s.active&&!s.closing&&!s.quarantined&&!s.metadataPresent&&!s.l2Present&&!s.coordinator.active)&&records.every(w=>w.closed)&&lane.escapeClosed===true;
  check(lane.closureConfirmed,'backend-close');
}
function selected(mode){
  if(mode===undefined)delete process.env.CAPRI_OBSERVATION_BACKEND;
  else process.env.CAPRI_OBSERVATION_BACKEND=mode;
  return selectObservationBackend({mode:process.env.CAPRI_OBSERVATION_BACKEND,root});
}
function preflight(){
  check(!existsSync(candidateRoot),'candidate-root-not-fresh');
  report.preflight={};
  for(const [key,mode] of [['unset',undefined],['explicitLegacy','legacy']]){
    report.preflight[key]=selected(mode)===null&&!existsSync(candidateRoot);check(report.preflight[key],'legacy-built-candidate');
  }
  for(const mode of ['','resident','Resident-read-only']){
    let rejected=false;try{selected(mode);}catch(e){rejected=e.message==='OBSERVATION_MODE_INVALID';}
    check(rejected&&!existsSync(candidateRoot),'invalid-mode-accepted');
  }
  report.preflight.invalidModesRejected=3;
  let rejected=false;
  try{selectObservationBackend({mode:'resident-read-only',root,platform:'linux'});}catch(e){rejected=e.message==='OBSERVATION_WINDOWS_REQUIRED';}
  report.preflight.nonWindowsDenied=rejected&&!existsSync(candidateRoot);check(report.preflight.nonWindowsDenied,'nonwindows-mode');
  rejected=false;
  try{selectObservationBackend({mode:'resident-read-only',root:path.join(root,'.runtime','ad1-missing-source-root')});}
  catch(e){rejected=e.code==='ENOENT';}
  report.preflight.buildFailureDenied=rejected&&!existsSync(candidateRoot);check(report.preflight.buildFailureDenied,'build-failure-fallback');
}
async function runPhase(name,mode){
  stage=name;resetLane({name,pass:false,escapeClosed:false,observeTimesMs:[]});
  const isResident=mode==='resident-read-only';
  const at=stamp();
  // Exact production selector invocation; no build/make/transport injection.
  backend=selected(mode);lane.selectionMs=stamp()-at;
  lane.modeSelected=isResident?backend?.requiresObservationEpoch===true&&backend.status().probeMode==='resident-epoch':backend===null;
  check(lane.modeSelected,'mode-selection');
  if(isResident){
    const dirs=readdirSync(candidateRoot,{withFileTypes:true});
    check(dirs.length===1&&dirs[0].isDirectory()&&/^observation-[A-Za-z0-9]+$/.test(dirs[0].name),'candidate-artifact-count');
    candidateExe=path.join(candidateRoot,dirs[0].name,'Capri.ResidentObservation.exe');
    report.candidateSha256=createHash('sha256').update(readFileSync(candidateExe)).digest('hex');
    lane.candidateBuilt=true;
  }else{lane.candidateBuilt=existsSync(candidateRoot);check(!lane.candidateBuilt,'legacy-built-candidate');}
  const vision=()=>{visionCalls++;throw Object.assign(Error('vision-forbidden'),{safeCode:'vision-forbidden'});};
  control=new ComputerControl({observationBackend:backend,allowed,canStart:allowed,currentTurn:()=>name,
    bridge:async(command,options)=>{
      bridgeCalls++;
      check(!isResident&&command.action==='computer_state'&&Object.keys(command).length===1&&!legacyDispatch,'bridge-forbidden');
      await proof('A');legacyDispatch=true;
      try{const v=validateNative(await catalog.bridge(root,{...command,ignoreProcessId:String(process.pid)},options));records.at(-1).replies++;return v;}
      finally{legacyDispatch=false;}
    },visionAvailable:()=>true,capture:vision,describe:vision,readSteamText:vision,
    applicationAdapter:{observe:async()=>{adapterCalls++;check(!isResident,'adapter-forbidden');return null;}},
    registerEscape:startWatcher,unregisterEscape:()=>escape?.stop(),showBorder:async()=>{},hideBorder:async()=>{}});
  if(isResident){
    lane.idleDenied=(await control.runIdleCursor(()=>true)).moved===false&&records.length===0;check(lane.idleDenied,'idle-dispatch');
  }
  await proof('A');const t=stamp();await control.begin('Observe isolated fixture using selected host mode',{signal});lane.beginMs=stamp()-t;
  if(isResident){
    const before=tally();lane.l2Disabled=false;
    try{await backend.bindTarget(control.session,original.runtime,{signal,stillAllowed:allowed});}
    catch(e){lane.l2Disabled=e.code==='OBSERVATION_L2_UNAVAILABLE'&&before===tally();}
    check(lane.l2Disabled,'l2-enabled');
  }
  for(let i=0;i<2;i++){
    await proof('A');rawSecond=null;const t=stamp();
    const v=await control.execute({action:'observe',vision:isResident,observationBackend:isResident?'legacy':'resident-read-only',readOnly:!isResident},signal);
    lane.observeTimesMs.push(stamp()-t);await proof('A');
    check(v.ok===true&&v.window.windowId===identity.a&&rawSecond&&v.visionStatus==='not_requested','observe-contract');
    const target=v.targets.filter(x=>x.untrustedLabel==='L2 fixture target'&&x.role==='ControlType.Edit');
    check(target.length===1,'public-target-coverage');
    lane.publicModeCorrect=isResident?v.readOnly===true&&v.observationBackend==='resident-read-only'&&control.session.target===null&&
      v.targets.every(x=>!Object.hasOwn(x,'targetId')&&!Object.hasOwn(x,'clickKind')):v.readOnly===undefined&&v.observationBackend===undefined&&!!control.session.target&&typeof target[0].targetId==='string';
    check(lane.publicModeCorrect&&!/l2Evidence|foregroundEpoch|monitorGeneration|callbackLagMs/.test(JSON.stringify(v)),'public-mode');
  }
  lane.modelOverrideDenied=true;
  if(isResident){
    const before=tally();lane.readOnlyDenials=0;
    for(const action of ['click','press_keys','enter_text','move_pointer','drag','scroll','resolve_assemble','calculate_in_window','bound_window_exists','arbitrary_action']){
      try{await control.execute({action,observationBackend:'legacy'},signal);throw Object.assign(Error('input-accepted'),{safeCode:'input-accepted'});}
      catch(e){if(e.safeCode)throw e;check(e.code==='COMPUTER_OBSERVATION_READ_ONLY'&&e.inputPerformed===false,'wrong-input-denial');lane.readOnlyDenials++;}
    }
    lane.noInputDispatch=before===tally();check(lane.noInputDispatch,'input-dispatch');
  }
  // No legacy action request is ever issued.
  const stopAt=stamp();await verifyClosed(await control.stop({blockTurn:false}));lane.stopMs=stamp()-stopAt;
  lane.bridgeCalls=bridgeCalls;lane.visionCalls=visionCalls;lane.adapterCalls=adapterCalls;
  const count=k=>records.filter(w=>w.kind===k).length,requests=k=>records.filter(w=>w.kind===k).reduce((s,w)=>s+w.requests,0);
  lane.protocolComplete=!telemetryBad&&records.every(w=>w.closed&&w.exitCode===0&&w.requests===w.replies)&&visionCalls===0&&
    (isResident?count('metadata')===1&&count('l3')===1&&records.length===2&&requests('metadata')===10&&requests('l3')===4&&frames.length===10&&frames.every(f=>f.generation===frames[0].generation&&f.epoch===frames[0].epoch)&&bridgeCalls===0&&adapterCalls===0:
      records.length===4&&count('legacy')===4&&requests('legacy')===4&&bridgeCalls===4&&adapterCalls===2);
  check(lane.protocolComplete,'protocol-coverage');
  const after=checkedState(await request('check'));truth(after,await inspect(after),original);lane.providerTruth=true;lane.pass=true;
  control=null;console.log(name+' PASS');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage,completed:report.phases.length,total:3})+'\n');
}
async function run(){
  stage='baseline';const state=checkedState(await request('reset'));original=await inspect(state);truth(state,original,original);
  stage='selection-preflight';preflight();
  legacyExe=applicationBridgeExecutable(root);
  catalog=new DesktopCatalog({root,state:path.join(root,'.runtime','ad1-selection-state'),filePermissions:{},fullAccess:allowed,accessAllowed:allowed,currentTurn:()=>stage});
  childProcess.spawn=dispatch;syncBuiltinESMExports();
  await runPhase('unset',undefined);await runPhase('legacy','legacy');await runPhase('resident-read-only','resident-read-only');
  report.status='collected';
}
try{
  stage='build';const folder=path.join(root,'.runtime','ad1-selection-gate');mkdirSync(folder,{recursive:true});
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
  const results=await builds;report.buildTimingMs.total=performance.now()-buildAt;
  report.buildResults={stock:results[0].status,fixture:results[1].status};
  check(results.every(r=>r.status==='fulfilled'),'parallel-build-failed');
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
  await run();
}catch(e){
  report.failedStage=stage;report.reason=typeof e.safeCode==='string'?e.safeCode:signal.aborted?'cancelled':'stage-failed';
  if(typeof e.code==='string'&&/^OBSERVATION_[A-Z0-9_]{1,60}$/.test(e.code))report.errorCode=e.code;
  console.error(stage+' / '+report.reason);
}finally{
  try{if(control?.session||control?.stopping)await verifyClosed(await control.stop());}catch{report.cleanupFailed=true;}
  try{escape?.stop();if(escapeClosure)await within(escapeClosure,5000);}catch{report.cleanupFailed=true;}
  childProcess.spawn=nativeSpawn;syncBuiltinESMExports();
  if(originalMode===undefined)delete process.env.CAPRI_OBSERVATION_BACKEND;else process.env.CAPRI_OBSERVATION_BACKEND=originalMode;
  try{await catalog?.close();}catch{report.cleanupFailed=true;}
  if(fixture){try{if(!fixtureClosed)fixture.stdin.end('stop\n');await within(closure,3000);}
    catch{try{fixture.kill();await within(closure,3000);}catch{}}}
  report.fixtureClosed=fixtureClosed;report.fixtureExit=fixtureExit;
  const complete=report.status==='collected'&&report.phases.length===3&&report.phases.every(p=>p.pass===true&&p.escapeClosed===true)&&fixtureClosed&&fixtureExit===0&&!report.cleanupFailed;
  report.status=complete?'pass':'incomplete';
  process.exitCode=report.status==='pass'?0:report.status==='completed-with-findings'?2:1;
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status,reason:report.reason??null})+'\n');
  console.log('Report: '+report.status);
}
