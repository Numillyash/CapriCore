// SPDX-License-Identifier: GPL-3.0-only
// Native live safety qualification, not a performance benchmark.
import assert from 'node:assert/strict';
import path from 'node:path';
import childProcess,{spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {createInterface as createPrompt} from 'node:readline/promises';
import {mkdirSync,writeFileSync,readFileSync,existsSync,readdirSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {ComputerControl} from '../../apps/desktop/computer-control.mjs';
import {parseEventForegroundProof} from '../../integrations/desktop-actions/observation-backend.mjs';
import {observationCompiler} from '../../integrations/desktop-actions/observation-provision.mjs';
import {NativeEscapeStop} from '../../apps/desktop/native-escape-stop.mjs';
// Stock Escape bridge is built in a separate build-only Node child.

import {syncBuiltinESMExports} from 'node:module';
import {selectObservationBackend} from '../../apps/desktop/observation-backend-mode.mjs';
import {DesktopCatalog} from '../../apps/desktop/desktop-catalog.mjs';
import {applicationBridgeExecutable} from '../../integrations/desktop-actions/service.mjs';
const root=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const input='C:\\AD1Input',output='C:\\AD1Output';
assert(process.platform==='win32'&&process.env.CAPRI_AD1_SANDBOX==='1'&&root.toLowerCase()==='c:\\ad1\\src'&&
  existsSync(path.join(input,'source.zip'))&&existsSync(output),'Use the dedicated Sandbox launcher.');
const sourceCommit=readFileSync(path.join(input,'commit.txt'),'utf8').trim();
const requestedProvider=readFileSync(path.join(input,'provider.txt'),'utf8').trim();
assert(['all','code','edge'].includes(requestedProvider),'Invalid provider scope');
assert(/^[a-f0-9]{40}$/.test(sourceCommit));
const report={schema:1,sourceCommit,environment:'windows-sandbox',scope:'paired application observation replay; actual production selector; synthetic Edge and Code; no input or model',status:'incomplete',requestedProvider,cases:[]};
const exec=promisify(execFile),aborter=new AbortController(),signal=aborter.signal;
const nativeSpawn=spawn,candidateRoot=path.join(root,'.runtime','resident-observation');
let lane=null,candidateExe=null,legacyExe=null,catalog=null,legacyDispatch=false,legacyClosures=[],escapeClosure=null,bridgeCalls=0,adapterCalls=0,visionCalls=0,telemetryBad=false;
const stamp=()=>performance.now();
let stage='build',exe,escape,guard,guardClosed,guardExit,guardClosure,pending,identity,records,frames,rawSecond,backend,control,armed=false,forbiddenDispatches=0;
const check=(condition,code)=>{if(!condition)throw Object.assign(Error(code),{safeCode:code});};
const allowed=()=>armed&&!guardClosed&&!signal.aborted;
function fail(code){if(!signal.aborted){report.firstAbort={stage,reason:code};aborter.abort(Error(code));}if(pending){pending.reject(Error(code));pending=null;}}
async function within(p,ms=5000){let t;try{return await Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Object.assign(Error('timeout'),{safeCode:'timeout'})),ms);})]);}finally{clearTimeout(t);}}
function command(cmd,ms=5000){
  check(!guardClosed&&!pending,'guard-command');
  const p=new Promise((resolve,reject)=>{pending={resolve,reject};guard.stdin.write(cmd+'\n');});
  return within(p,ms).finally(()=>{pending=null;});
}
function startGuard(app,trial){
  guardClosed=false;guardExit=null;identity=null;armed=false;
  guard=nativeSpawn(exe,[app,String(process.pid)],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  guardClosure=new Promise(resolve=>guard.once('close',code=>{guardClosed=true;guardExit=code;if(pending){pending.reject(Error('guard-closed'));pending=null;}if(armed)fail('guard-closed');resolve();}));
  guard.on('error',()=>fail('guard-spawn'));guard.stdin.on('error',()=>fail('guard-stdin'));guard.stderr.on('data',()=>fail('guard-stderr'));
  const ready=new Promise((resolve,reject)=>{pending={resolve,reject};});
  const reader=createInterface({input:guard.stdout,crlfDelay:Infinity});
  reader.on('line',line=>{
    try{
      check(line.length<=524288,'guard-frame');const v=JSON.parse(line);
      if(v.kind==='lost'){armed=false;fail('foreground-lost');return;}
      if(!pending){fail('unsolicited-guard-frame');return;}
      const p=pending;pending=null;p.resolve(v);
    }catch{fail('guard-json');}
  });
  return within(ready,10000).finally(()=>{pending=null;});
}
async function proof(){check(allowed(),'not-armed');const p=await command('check');check(p.kind==='check'&&p.ok===true&&allowed(),'foreground-identity');}
function checkedMetadata(value,hostPid,expected){
  const p=parseEventForegroundProof(value,hostPid);
  check(['windowId','processId','startedAtTicks'].every(k=>p.identity[k]===expected[k]),'metadata-owner');
  return p;
}
// Exercise the actual parser's nested identity contract before any app launch.
{
  const expected={windowId:'123',processId:'456',startedAtTicks:'789'};
  const proof={ok:true,kind:'foreground-proof',...expected,hostStartedAtTicks:'987',untrustedControls:[],
    monitorReady:true,monitorGeneration:'a'.repeat(32),foregroundEpoch:'0',callbackLagMs:0};
  assert.deepEqual(checkedMetadata(proof,'111',expected).identity,expected);
  for(const key of Object.keys(expected))
    assert.throws(()=>checkedMetadata(proof,'111',{...expected,[key]:'999'}),{safeCode:'metadata-owner'});
  assert.throws(()=>checkedMetadata({...proof,monitorReady:false},'111',expected),{code:'OBSERVATION_EVENT_PROOF_INVALID'});
}

function spawnMeasured(file,args,opts){
  const kind=args[0]==='--metadata-event'?'metadata':'l3';
  dispatchGate(lane&&allowed()&&file===candidateExe&&lane.mode==='resident-read-only','candidate-executable');
  dispatchGate(kind==='metadata'?args.length===2&&args[1]===String(process.pid):args.length===5&&args[0]===identity.windowId&&args[1]===identity.processId&&args[2]===identity.startedAtTicks,'worker-owner');
  dispatchGate(!records.some(w=>w.kind===kind&&!w.closed),'overlapping-worker');
  const at=stamp(),child=nativeSpawn(file,args,opts),row={kind,requests:0,replies:0,closed:false,exitCode:null};records.push(row);
  const write=child.stdin.write.bind(child.stdin);
  child.stdin.write=(...a)=>{row.requests++;return write(...a);};
  child.once('close',code=>{row.closed=true;row.exitCode=code;row.lifetimeMs=stamp()-at;
});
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
          if(frames.length>=128||p.identity.windowId!==identity.windowId||p.identity.processId!==identity.processId||p.identity.startedAtTicks!==identity.startedAtTicks)throw Error('proof-owner');
          frames.push({generation:p.monitorGeneration,epoch:p.foregroundEpoch});
        }else if(kind==='l3'){
          validateNative(value);
        }
      }catch{telemetryBad=true;}
    }
  });
  return child;
}

function validateNative(v){
  check(v?.ok===true&&v.windowId===identity.windowId&&v.processId===identity.processId&&v.startedAtTicks===identity.startedAtTicks&&Array.isArray(v.untrustedControls)&&!Object.hasOwn(v,'l2Evidence'),'native-contract');
  rawSecond=v;return v;
}
function dispatchGate(ok,reason){
  if(!ok){forbiddenDispatches++;fail(reason);check(false,reason);}
}
function dispatch(file,args,opts){
  if(file===candidateExe)return spawnMeasured(file,args,opts);
  dispatchGate(allowed()&&lane&&lane.mode!=='resident-read-only'&&legacyDispatch&&file===legacyExe&&Array.isArray(args)&&args.length===0,'unexpected-native-spawn');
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
  return escape.start({onEscape:()=>{cancel();fail('escape');},onFailure:()=>{cancel();fail('escape-watcher');}});
}
async function verifyClosed(result){
  if(escapeClosure)await within(escapeClosure,5000);
  await within(Promise.all(legacyClosures),5000);
  const s=backend?.status();
  lane.closureConfirmed=result?.ok===true&&(!backend||result.observationBackendClosed===true&&!s.active&&!s.closing&&!s.quarantined&&!s.metadataPresent&&!s.l2Present&&!s.coordinator.active)&&records.every(w=>w.closed)&&lane.escapeClosed===true;
  check(lane.closureConfirmed,'backend-close');
}
async function stopGuard(row){
  armed=false;
  if(!guard)return;
  try{
    if(!guardClosed&&!pending){const v=await command('stop',7000);row.jobEmpty=v.kind==='stopped'&&v.jobEmpty===true;}
    await within(guardClosure,3000);
  }catch{try{guard.kill();await within(guardClosure,3000);}catch{}}
  row.guardClosed=guardClosed;row.guardExit=guardExit;guard=null;
}
const code=e=>typeof e.code==='string'&&/^OBSERVATION_[A-Z0-9_]{1,60}$/.test(e.code)?e.code:'host-rejected';


async function endControl(){
  if(!control)return;
  const result=await control.stop({blockTurn:false});control=null;
  await verifyClosed(result);
}
function evaluate(app,v,raw,inspected){
  const title=app==='edge'?'AD1 Synthetic Provider':'AD1-Synthetic-Workspace';
  check(Array.isArray(v.targets)&&v.targets.length===raw.untrustedControls.length,'projection-length');
  const complete=inspected.kind==='inspect'&&inspected.traversalComplete===true&&inspected.rootWindow===true;
  const items=complete?inspected.items:[];
  function classify(type){
    const ground=items.filter(i=>i.type===type&&i.samePid&&i.supported&&!i.password&&i.enabled&&!i.offscreen);
    const hits=v.targets.flatMap((t,index)=>{
      const c=raw.untrustedControls[index];
      if(t.role!==type||t.surface||Object.hasOwn(c,'surface')||c.type!==type||c.untrustedName!==t.untrustedLabel)return [];
      if(app==='edge'&&(t.pageContent!==true||(type==='ControlType.Button'&&t.untrustedLabel!=='Fixture button')))return [];
      if(type==='ControlType.Edit'&&t.editable!==true)return [];
      return [c];
    });
    const matched=hits.filter(c=>ground.filter(i=>i.runtime===c.id).length===1&&raw.untrustedControls.filter(x=>x.id===c.id).length===1);
    return {selected:hits.length,independentMatches:matched.length,ground:ground.length,confirmed:complete&&raw.controlsTruncated===false&&matched.length>0};
  }
  return {titleConfirmed:typeof v.window.untrustedTitle==='string'&&v.window.untrustedTitle.includes(title),
    inspectorComplete:complete,controls:raw.untrustedControls.length,truncated:raw.controlsTruncated===true,
    button:classify('ControlType.Button'),edit:classify('ControlType.Edit')};
}
async function runPhase(app,mode,row){
  stage=app+'-'+mode;
  lane={mode,status:'incomplete',pass:false,escapeClosed:false,observations:[],workers:[]};row.phases.push(lane);
  records=lane.workers;frames=[];legacyClosures=[];escapeClosure=null;rawSecond=null;bridgeCalls=0;adapterCalls=0;visionCalls=0;telemetryBad=false;forbiddenDispatches=0;backend=null;
  const resident=mode==='resident-read-only';
  try{
    await proof();
    const previous=existsSync(candidateRoot)?readdirSync(candidateRoot):[];
    const started=stamp();backend=selectObservationBackend({mode,root});lane.selectionMs=stamp()-started;
    check(resident?backend?.requiresObservationEpoch===true&&backend.status().probeMode==='resident-epoch':backend===null,'selector');
    if(resident){
      const dirs=readdirSync(candidateRoot).filter(n=>!previous.includes(n));
      check(dirs.length===1&&/^observation-[A-Za-z0-9]+$/.test(dirs[0]),'candidate-artifact-count');
      candidateExe=path.join(candidateRoot,dirs[0],'Capri.ResidentObservation.exe');
      lane.candidateSha256=createHash('sha256').update(readFileSync(candidateExe)).digest('hex');
    }
    const vision=()=>{visionCalls++;throw Error('vision-forbidden');};
    control=new ComputerControl({observationBackend:backend,allowed,canStart:allowed,currentTurn:()=>stage,
      bridge:async(command,options)=>{
        bridgeCalls++;check(!resident&&command.action==='computer_state'&&Object.keys(command).length===1&&!legacyDispatch,'bridge-forbidden');
        await proof();legacyDispatch=true;
        try{const v=validateNative(await catalog.bridge(root,{...command,ignoreProcessId:String(process.pid)},options));records.at(-1).replies++;return v;}
        finally{legacyDispatch=false;}
      },visionAvailable:()=>false,capture:vision,describe:vision,readSteamText:vision,
      applicationAdapter:{observe:async()=>{adapterCalls++;check(!resident,'adapter-forbidden');return null;}},
      registerEscape:startWatcher,unregisterEscape:()=>escape?.stop(),showBorder:async()=>{},hideBorder:async()=>{}});
    await control.begin('Observe isolated synthetic application; no input',{signal});
    for(let i=0;i<2;i++){
      await proof();rawSecond=null;const at=stamp();
      const v=await control.execute({action:'observe',vision:false},signal),observeMs=stamp()-at;
      await proof();
      check(v.ok===true&&v.window.windowId===identity.windowId&&v.visionStatus==='not_requested'&&rawSecond,'observe-contract');
      check(resident?v.readOnly===true&&control.session.target===null&&v.targets.every(t=>!Object.hasOwn(t,'targetId')&&!Object.hasOwn(t,'clickKind')):v.readOnly===undefined&&!!control.session.target,'public-mode');
      const inspectAt=stamp();const inspected=await command('inspect-identity',10000);await proof();
      lane.observations.push({observeMs,inspectMs:stamp()-inspectAt,...evaluate(app,v,rawSecond,inspected),...(inspected.kind==='inspect-error'?{inspectFailure:{stage:inspected.stage,error:inspected.error}}:{})});
    }
    lane.status='collected';
  }catch(e){lane.reason=e.safeCode??(signal.aborted?'cancelled':code(e));}
  finally{
    try{await endControl();}catch{lane.backendCleanupFailed=true;}
    lane.bridgeCalls=bridgeCalls;lane.adapterCalls=adapterCalls;lane.visionCalls=visionCalls;lane.forbiddenDispatches=forbiddenDispatches;
    const count=k=>records.filter(w=>w.kind===k).length,requests=k=>records.filter(w=>w.kind===k).reduce((s,w)=>s+w.requests,0);
    lane.protocolComplete=!telemetryBad&&lane.observations.length===2&&lane.closureConfirmed===true&&visionCalls===0&&forbiddenDispatches===0&&records.every(w=>w.closed&&w.exitCode===0&&w.requests===w.replies)&&
      (resident?records.length===2&&count('metadata')===1&&count('l3')===1&&requests('metadata')===10&&requests('l3')===4&&frames.length===10&&frames.every(f=>f.generation===frames[0].generation&&f.epoch===frames[0].epoch)&&bridgeCalls===0&&adapterCalls===0:
        records.length===4&&count('legacy')===4&&requests('legacy')===4&&bridgeCalls===4&&adapterCalls===2);
    lane.pass=lane.status==='collected'&&lane.protocolComplete&&lane.observations.every(o=>o.titleConfirmed&&o.inspectorComplete&&o.button.confirmed&&o.edit.confirmed);
    console.log(stage+' '+(lane.pass?'PASS':lane.reason??'FINDING'));
  }
  return lane.closureConfirmed===true&&!lane.backendCleanupFailed&&records.every(w=>w.closed)&&forbiddenDispatches===0&&!signal.aborted;
}
async function runApp(app){
  const row={app,pass:false,status:'incomplete',phases:[]};report.cases.push(row);
  stage=app+'-manual-arm';
  const prompt=createPrompt({input:process.stdin,output:process.stdout});
  try{await prompt.question('Press Enter to launch isolated '+app+'; then keep its window focused. Escape cancels. ',{signal});}finally{prompt.close();}
  try{
    stage=app+'-launch';const ready=await startGuard(app);check(ready.kind==='ready','provider-launch');
    const end=Date.now()+90000;row.armWait={unowned:0,ownedWithoutFixtureTitle:0};
    while(Date.now()<end&&!signal.aborted){
      const p=await command('arm');
      if(p.kind==='armed'){check(p.fixtureTitle===true&&['windowId','processId','startedAtTicks'].every(k=>/^[1-9]\d*$/.test(p[k])),'arm-identity');identity=p;armed=true;row.fixtureTitleVerified=true;break;}
      check(p.kind==='waiting'&&typeof p.owned==='boolean'&&p.fixtureTitle===false,'arm-reply');row.armWait[p.owned?'ownedWithoutFixtureTitle':'unowned']++;await delay(200,undefined,{signal});
    }
    await proof();const t=stamp();await delay(3000,undefined,{signal});await proof();row.settleElapsedMs=stamp()-t;
    const modes=app==='edge'?['legacy','resident-read-only']:['resident-read-only','legacy'];
    for(const mode of modes){if(!await runPhase(app,mode,row)){report.cleanupFailed=true;break;}}
    row.status='collected';
  }catch(e){row.reason=e.safeCode??(signal.aborted?'cancelled':'provider-stage-failed');row.failedStage=stage;}
  finally{
    try{await endControl();}catch{report.cleanupFailed=true;}
    await stopGuard(row);
    row.pass=row.status==='collected'&&row.fixtureTitleVerified===true&&row.phases.length===2&&row.phases.every(p=>p.pass)&&row.jobEmpty===true&&row.guardClosed&&row.guardExit===0&&!report.cleanupFailed;
    writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage,completed:report.cases.length,total:requestedProvider==='all'?2:1})+'\n');
  }
}
try{
  const folder=path.join(root,'.runtime','ad1-replay');mkdirSync(folder,{recursive:true});mkdirSync(path.join(root,'.runtime','tmp'),{recursive:true});
  const {csc,references}=observationCompiler();exe=path.join(folder,'AD1ProviderGuard.exe');const at=stamp();
  const results=await Promise.allSettled([
    exec(process.execPath,['--input-type=module','-e','import {ensureDesktopActions} from "./integrations/desktop-actions/provision.mjs"; ensureDesktopActions(process.argv[1]);',root],{cwd:root,windowsHide:true,timeout:30000,maxBuffer:65536}),
    exec(csc,['/nologo','/target:exe','/platform:x64','/optimize+',...references,'/out:'+exe,path.join(root,'tools/verify/native/AD1ProviderGuard.cs')],{windowsHide:true,timeout:20000,maxBuffer:65536})
  ]);
  report.buildMs=stamp()-at;report.buildResults={stock:results[0].status,guard:results[1].status};check(results.every(x=>x.status==='fulfilled'),'build-failed');
  mkdirSync('C:\\AD1\\fixture\\AD1-Synthetic-Workspace',{recursive:true});mkdirSync('C:\\AD1\\code-profile\\User',{recursive:true});
  writeFileSync('C:\\AD1\\fixture\\index.html','<!doctype html><meta charset="utf-8"><title>AD1 Synthetic Provider</title><h1>AD1 Synthetic Provider</h1><button id="sample-button">Fixture button</button><label>Fixture input <input id="sample-input" value="synthetic"></label><label>Read only <input readonly value="synthetic"></label><label>Secret fixture <input type="password" value="dummy"></label>');
  writeFileSync('C:\\AD1\\fixture\\AD1-Synthetic-Workspace\\fixture.txt','Synthetic workspace only.\n');
  writeFileSync('C:\\AD1\\code-profile\\User\\settings.json',JSON.stringify({'telemetry.telemetryLevel':'off','update.mode':'none','workbench.startupEditor':'none','editor.accessibilitySupport':'on','extensions.autoUpdate':false}));

  legacyExe=applicationBridgeExecutable(root);
  catalog=new DesktopCatalog({root,state:path.join(folder,'state'),filePermissions:{},fullAccess:allowed,accessAllowed:allowed,currentTurn:()=>stage});
  childProcess.spawn=dispatch;syncBuiltinESMExports();
  const selected=requestedProvider==='all'?['edge','code']:[requestedProvider];
  for(const app of selected){if(signal.aborted||report.cleanupFailed)break;await runApp(app);if(report.cases.at(-1).jobEmpty!==true||report.cases.at(-1).guardExit!==0){report.cleanupFailed=true;break;}}
  report.status=report.cases.length===selected.length&&report.cases.every(c=>c.pass)&&!report.cleanupFailed?'pass':signal.aborted||report.cleanupFailed?'incomplete':'completed-with-findings';
}catch(e){report.failedStage=stage;report.reason=e.safeCode??(signal.aborted?'cancelled':'stage-failed');}
finally{
  try{await endControl();}catch{report.status='incomplete';}
  if(guard){const cleanup={};await stopGuard(cleanup);report.finalCleanup=cleanup;}
  childProcess.spawn=nativeSpawn;syncBuiltinESMExports();
  try{await catalog?.close();escape?.stop();}catch{report.status='incomplete';}
  process.exitCode=report.status==='pass'?0:report.status==='completed-with-findings'?2:1;
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status})+'\n');
  console.log('Report: '+report.status);
}
