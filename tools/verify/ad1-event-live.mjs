// SPDX-License-Identifier: GPL-3.0-only
// Native live safety qualification, not a performance benchmark.
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {Transform} from 'node:stream';
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {ComputerControl} from '../../apps/desktop/computer-control.mjs';
import {NativeObservationBackend,parseEventForegroundProof} from '../../integrations/desktop-actions/observation-backend.mjs';
import {buildResidentObservation,verifyResidentObservation,observationCompiler} from '../../integrations/desktop-actions/observation-provision.mjs';
import {NativeEscapeStop} from '../../apps/desktop/native-escape-stop.mjs';
import {ensureDesktopActions} from '../../integrations/desktop-actions/provision.mjs';

const root=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const input='C:\\AD1Input',output='C:\\AD1Output';
assert(process.platform==='win32'&&process.env.CAPRI_AD1_SANDBOX==='1'&&root.toLowerCase()==='c:\\ad1\\src'&&
  existsSync(path.join(input,'source.zip'))&&existsSync(output),'Use the dedicated Sandbox launcher.');
const sourceCommit=readFileSync(path.join(input,'commit.txt'),'utf8').trim();
assert(/^[a-f0-9]{40}$/.test(sourceCommit));
const report={schema:1,sourceCommit,environment:'windows-sandbox',scope:'actual ComputerControl, owned foreground changes and native event worker parent death; no injected input, model or Electron',status:'incomplete',cases:[],fixtureClosed:false};
const aborter=new AbortController(),signal=aborter.signal;
let fixture,fixtureClosed=false,fixtureExit=null,closure,lines,escape,backend,owner,identity,stage='setup',deadline=Date.now()+210000;
const check=(condition,code)=>{if(!condition)throw Object.assign(Error(code),{safeCode:code});};
const allowed=()=>!signal.aborted&&!fixtureClosed&&Date.now()<deadline;
async function within(p,ms=5000){let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(Error('fixture-timeout'),{safeCode:'fixture-timeout'})),ms);})]);}finally{clearTimeout(timer);}}
async function line(){const next=await within(lines.next());check(!next.done&&next.value.length<=4096,'fixture-frame');try{return JSON.parse(next.value);}catch{throw Object.assign(Error('fixture-json'),{safeCode:'fixture-json'});}}
async function request(command){check(allowed(),'not-authorized');fixture.stdin.write(command+'\n');return line();}
async function proof(which){
  const p=await request('check');
  check(p.kind==='state'&&p.armed===true&&!p.lost&&p.which===which&&p.hwnd===identity[which.toLowerCase()]&&p.pid===identity.pid&&p.born===identity.born,'fixture-foreground');
}

let actual='A',truthTransitions=0,stimulusStart=null,stimulusEnd=null;
async function switchOwned(to){
  const from=actual;
  check(from!==to,'switch-direction');await proof(from);
  const started=performance.now();
  check((await request(to==='B'?'switch':'back')).kind==='switch-ack','switch-ack');
  const end=Date.now()+2000;
  for(;;){
    const p=await request('check');
    check(p.kind==='state'&&p.armed&&!p.lost&&p.pid===identity.pid&&p.born===identity.born,'switch-identity');
    if(p.which===to&&p.hwnd===identity[to.toLowerCase()]){
      actual=to;truthTransitions++;
      stimulusStart??=started;stimulusEnd=performance.now();return;
    }
    check(p.which===from&&p.hwnd===identity[from.toLowerCase()]&&Date.now()<end,'switch-foreground');
    await delay(5,undefined,{signal});
  }
}
async function stimulus(kind){
  await switchOwned('B');
  if(kind!=='ab')await switchOwned('A');
  if(kind==='rapid')for(let i=0;i<2;i++){await switchOwned('B');await switchOwned('A');}
}
const policy={maxAgeMs:30000,maxReads:250,faultBaseMs:250,maxBackoffMs:4000,historyLimit:64};
let receipt,records=[],frames=[],generations=new Set(),telemetryBad=false,gateSwitch=null,stimulated=false,control=null;
function spawnMeasured(exe,args,opts){
  const child=spawn(exe,args,opts),meta=args[0]==='--metadata-event';
  const record={kind:meta?'metadata':'uia',requests:0,closed:false,exitCode:null};records.push(record);
  const write=child.stdin.write.bind(child.stdin);
  child.stdin.write=(...a)=>{record.requests++;return write(...a);};
  child.once('close',code=>{record.closed=true;record.exitCode=code;});
  if(meta){
    let buffered='';
    child.stdout.on('data',chunk=>{
      buffered+=typeof chunk==='string'?chunk:chunk.toString('utf8');
      if(buffered.length>65550){telemetryBad=true;buffered='';return;}
      let i;
      while((i=buffered.indexOf('\n'))>=0){
        const line=buffered.slice(0,i).replace(/\r$/u,'');buffered=buffered.slice(i+1);
        try{
          const p=parseEventForegroundProof(JSON.parse(line.slice(line.indexOf(' ')+1)),String(process.pid));
          if(frames.length>=20){telemetryBad=true;return;}
          frames.push({generation:p.monitorGeneration,epoch:BigInt(p.foregroundEpoch),lag:p.callbackLagMs,at:performance.now()});
        }catch{telemetryBad=true;}
      }
    });
    return child;
  }
  if(!gateSwitch)return child;
  // Actual native frame held unchanged only by the disposable test harness.
  // Stimulus occurs after native UIA completed and before production post proof.
  let buffer=Buffer.alloc(0),forwarded=false;
  const stream=new Transform({transform(chunk,encoding,callback){
    if(forwarded){callback(null,chunk);return;}
    if(buffer.length+chunk.length>65550){callback(Error('frame-bound'));return;}
    buffer=Buffer.concat([buffer,chunk]);
    if(!buffer.includes(10)){callback();return;}
    stimulus(gateSwitch).then(()=>{
      stimulated=true;forwarded=true;const frame=buffer;buffer=Buffer.alloc(0);callback(null,frame);
    },()=>callback(Error('owned-switch-failed')));
  }});
  child.stdout.on('error',()=>stream.destroy(Error('native-stream')));
  child.stdout.pipe(stream);
  return {stdin:child.stdin,stdout:stream,stderr:child.stderr,once:child.once.bind(child),on:child.on.bind(child),kill:child.kill.bind(child)};
}
function summaries(){
  check(!telemetryBad&&frames.length>0&&frames.every(f=>f.generation===frames[0].generation),'event-telemetry');
  const generation=frames[0].generation;
  check(!generations.has(generation),'generation-reused');generations.add(generation);
  const delta=frames.at(-1).epoch-frames[0].epoch;
  check(delta>=0n&&delta<=100000n,'epoch-telemetry');
  return {proofReplies:frames.length,epochAdvance:Number(delta),maxDeliveredCallbackLagMs:Math.max(...frames.map(f=>f.lag)),
    firstProofBeforeStimulus:stimulusStart===null||frames[0].at<stimulusStart,
    lastProofAfterStimulus:stimulusEnd===null||frames.at(-1).at>=stimulusEnd};
}
async function endControl(){
  if(!control)return;
  const result=await control.stop({blockTurn:false});control=null;
  const status=backend.status();
  check(result?.observationBackendClosed===true&&!status.active&&!status.metadataPresent&&!status.probePresent&&!status.quarantined&&!status.coordinator.active,'backend-close');
  check(records.every(r=>r.closed),'owned-worker-close');
}
async function runCase(name,point,kind,expectedTransitions){
  stage=name;await proof('A');records=[];frames=[];telemetryBad=false;truthTransitions=0;stimulusStart=stimulusEnd=null;
  stimulated=false;gateSwitch=point==='inside-first'?kind:null;
  const facade={requiresObservationEpoch:true,begin:o=>backend.begin(o),end:o=>backend.end(o),
    abandonObservation:o=>backend.abandonObservation(o),
    read:async(o,opts)=>{
      // Only the harness sees phase names. Monitor receives plain numeric requests.
      if(point==='publish'&&opts.observation.phase==='publish'){await stimulus(kind);stimulated=true;}
      const v=await backend.read(o,opts);
      if(point==='between'&&opts.observation.phase==='first'){await stimulus(kind);stimulated=true;}
      return v;
    }};
  control=new ComputerControl({observationBackend:facade,allowed,canStart:allowed,currentTurn:()=>name,
    bridge:async()=>{throw Error('Legacy dispatch forbidden');},visionAvailable:()=>false,
    registerEscape:()=>true,unregisterEscape:()=>{},showBorder:async()=>{},hideBorder:async()=>{}});
  const result={name,point,expectedTransitions,accepted:false,denial:null,observes:0};
  try{
    await control.begin('Observe the isolated owned fixture',{signal});
    const count=point==='stable'?2:1;
    for(let i=0;i<count;i++){
      const start=performance.now();
      try{
        const v=await control.execute({action:'observe',vision:false},signal);
        check(v.ok===true&&v.readOnly===true&&v.window.windowId===identity.a&&control.session.target===null&&
          v.visionStatus==='not_requested'&&v.targets.some(c=>c.untrustedLabel==='Fixture metadata A')&&
          v.targets.every(c=>!Object.hasOwn(c,'targetId')&&!Object.hasOwn(c,'clickKind'))&&
          !/foregroundEpoch|monitorGeneration|callbackLagMs/.test(JSON.stringify(v)),'public-contract');
        result.accepted=true;result.observes++;
        (result.observeMs??=[]).push(performance.now()-start);
      }catch(e){
        if(e.safeCode||signal.aborted)throw e;
        result.denial=typeof e.code==='string'&&/^OBSERVATION_[A-Z_]{1,60}$/.test(e.code)?e.code:'host-rejected';
        break;
      }
    }
    check(truthTransitions===expectedTransitions&&(point==='stable'||stimulated),'stimulus-coverage');
    await proof(actual);
    result.truthTransitions=truthTransitions;
    result.stimulusMs=stimulusStart===null?null:stimulusEnd-stimulusStart;
    result.telemetry=summaries();
    check(result.telemetry.firstProofBeforeStimulus,'stimulus-order');
    result.invalid=backend.status().invalid;
    result.falseAccept=point!=='stable'&&result.accepted;
    result.falseReject=point==='stable'&&result.observes!==2;
    result.epochObserved=result.telemetry.epochAdvance>=expectedTransitions&&result.telemetry.lastProofAfterStimulus;
    if(!result.accepted||result.denial)check(result.invalid,'failure-not-invalidated');
  }finally{await endControl();}
  result.workers=records;
  if(point==='stable'&&!result.falseReject)
    check(records.length===2&&records[0].kind==='metadata'&&records[0].requests===10&&records[1].kind==='uia'&&records[1].requests===4&&
      records.every(r=>r.exitCode===0),'stable-coverage');
  report.cases.push(result);console.log(name+' collected');
  if(actual==='B')await switchOwned('A');
}
try{
  stage='build';const folder=path.join(root,'.runtime','ad1-event-test');mkdirSync(folder,{recursive:true});
  mkdirSync(path.join(root,'.runtime','tmp'),{recursive:true});ensureDesktopActions(root);
  receipt=buildResidentObservation(root,path.join(folder,'candidate'));
  const exe=path.join(folder,'AD1EventFixture.exe'),{csc}=observationCompiler();
  execFileSync(csc,['/nologo','/target:exe','/platform:x64','/optimize+','/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.Web.Extensions.dll',
    '/out:'+exe,path.join(root,'tools/verify/native/AD1EventFixture.cs')],{windowsHide:true,stdio:'pipe',timeout:20000});
  stage='fixture';fixture=spawn(exe,[],{windowsHide:false,stdio:['pipe','pipe','pipe']});
  fixture.on('error',()=>aborter.abort(Error('fixture-spawn')));
  fixture.stdin.on('error',()=>aborter.abort(Error('fixture-stdin')));
  fixture.stderr.on('data',()=>aborter.abort(Error('fixture-stderr')));
  closure=new Promise(resolve=>fixture.once('close',code=>{fixtureClosed=true;fixtureExit=code;resolve();}));
  lines=createInterface({input:fixture.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  identity=await line();
  check(identity.kind==='hello'&&identity.pid===String(fixture.pid)&&['a','b','born'].every(k=>/^[1-9]\d*$/.test(identity[k]))&&identity.a!==identity.b,'fixture-identity');
  console.log('Click START EVENT SAFETY in fixture A. Do not change focus; the owned fixture will switch automatically.');
  const armEnd=Date.now()+90000;
  for(;;){
    const p=await request('check');check(p.kind==='state'&&!p.lost,'arm-state');
    if(p.armed){await proof('A');break;}
    check(Date.now()<armEnd,'arm-timeout');await delay(150);
  }
  deadline=Date.now()+120000;
  escape=new NativeEscapeStop({root,durationMs:120000});
  check(await escape.start({onEscape:()=>aborter.abort(Error('escape')),onFailure:()=>aborter.abort(Error('escape-watcher'))}),'escape-arm');

  backend=new NativeObservationBackend({receipt,policy,spawnChild:spawnMeasured});
  await runCase('stable','stable',null,0);
  await runCase('A-B-first-read','inside-first','ab',1);
  await runCase('A-B-A-first-read','inside-first','aba',2);
  await runCase('A-B-A-between-reads','between','aba',2);
  await runCase('rapid-between-reads','between','rapid',6);
  await runCase('A-B-A-before-publication','publish','aba',2);
  stage='native-event-parent-death';gateSwitch=null;await proof('A');
  const result=execFileSync(exe,['parent-test',verifyResidentObservation(receipt),identity.a,identity.pid,identity.born],
    {windowsHide:true,stdio:'pipe',timeout:20000,encoding:'utf8'});
  check(result.trim()==='metadata-parent-death-pass','parent-death');await proof('A');
  report.parentDeath={pass:true,exitCode:91};
  report.distinctMonitorGenerations=generations.size;
  report.findings={falseAccepts:report.cases.filter(c=>c.falseAccept).length,
    falseRejects:report.cases.filter(c=>c.falseReject).length,
    unobservedDeliveredEpoch:report.cases.filter(c=>c.expectedTransitions>0&&!c.epochObserved).length};
  console.log(stage+' PASS');report.status='collected';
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
  const covered=report.status==='collected'&&report.cases.length===6&&report.distinctMonitorGenerations===6&&report.parentDeath?.pass&&fixtureClosed&&fixtureExit===0&&!report.cleanupFailed;
  report.status=covered?(Object.values(report.findings).every(n=>n===0)?'pass':'completed-with-findings'):'incomplete';
  process.exitCode=report.status==='pass'?0:report.status==='completed-with-findings'?2:1;
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status,reason:report.reason??null})+'\n');
  console.log('Report: '+report.status);
}
