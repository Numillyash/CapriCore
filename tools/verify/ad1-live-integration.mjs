// SPDX-License-Identifier: GPL-3.0-only
// Actual host observe + default bridge; disposable isolated desktop only.
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {ComputerControl} from '../../apps/desktop/computer-control.mjs';
import {DesktopCatalog} from '../../apps/desktop/desktop-catalog.mjs';
import {NativeEscapeStop} from '../../apps/desktop/native-escape-stop.mjs';
import {applicationBridgeExecutable} from '../../integrations/desktop-actions/service.mjs';
import {ensureDesktopActions} from '../../integrations/desktop-actions/provision.mjs';
import {compareNativePayload} from './ad1-payload-parity.mjs';


import {distribution} from './ad1-baseline-stats.mjs';
import {selectObservationBackend} from '../../apps/desktop/observation-backend-mode.mjs';
import {NativeObservationBackend} from '../../integrations/desktop-actions/observation-backend.mjs';
import {verifyResidentObservation} from '../../integrations/desktop-actions/observation-provision.mjs';
const root=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const input='C:\\AD1Input',output='C:\\AD1Output';
assert(process.platform==='win32'&&process.env.CAPRI_AD1_SANDBOX==='1'&&root.toLowerCase()==='c:\\ad1\\src'&&
  existsSync(path.join(input,'source.zip'))&&existsSync(output),'Use the dedicated Sandbox launcher.');
const sourceCommit=readFileSync(path.join(input,'commit.txt'),'utf8').trim();
assert(/^[a-f0-9]{40}$/.test(sourceCommit));
const report={schema:1,sourceCommit,acceptedIntegrationBase:'a37e83eb09ec87ed32af0e12079f9bc531faaab8',environment:'windows-sandbox',
  scope:'actual ComputerControl and production opt-in composition; stable owned fixture only; no Electron, model, adapter, Vision or input',
  status:'incomplete',phases:[],idle:null,pairs:[],brackets:[],ownedFixtureClosed:false,
  system:{node:process.version,release:os.release(),arch:os.arch(),logicalCpu:os.availableParallelism(),memory:os.totalmem()}};
const aborter=new AbortController(),signal=aborter.signal;
let child,closed,childClosed=false,lines,catalog,control,escape,identity,activeRow=null,stage='setup',backend,ownerTurn='ad1-owner-0';
const check=(x,code)=>{if(!x)throw Object.assign(Error(code),{safeCode:code});};
let deadline=Date.now()+360000;
const alive=()=>!signal.aborted&&!childClosed&&Date.now()<deadline;
async function within(p,ms){
  let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(Error('fixture-timeout'),{safeCode:'fixture-timeout'})),ms);})]);}
  finally{clearTimeout(timer);}
}
async function line(ms=3000){
  const next=await within(lines.next(),ms);
  check(!next.done,'fixture-eof');
  check(next.value.length<=4096,'fixture-frame-limit');
  try{return JSON.parse(next.value);}catch{throw Object.assign(Error('fixture-json'),{safeCode:'fixture-json'});}
}
async function request(command){
  check(alive(),'fixture-not-live');child.stdin.write(command+'\n');return line();
}
async function proof(){
  signal.throwIfAborted();const p=await request('check');
  check(p.kind==='state'&&p.armed===true&&p.visible===true&&p.foreground===true&&p.lost===false&&
    p.hwnd===identity.hwnd&&p.pid===identity.pid&&p.born===identity.born,'foreground-lost');
}
async function ack(command){
  await proof();const p=await request(command);check(p.kind==='ack'&&p.command===command,'fixture-ack');await proof();
}
async function resources(){
  const p=await request('stats'),keys=['count','p50','p95','max','cpuMs','privateBytes','workingSet','handles','threads'];
  check(p.kind==='stats'&&p.saturated===false&&keys.every(k=>Number.isFinite(p[k])&&p[k]>=0),'fixture-stats');
  return Object.fromEntries(keys.map(k=>[k,p[k]]));
}
const snapshots=new Map();
let readTelemetry=null;
// Trusted test instrumentation; actual spawn and artifact verification are unchanged.
// No payload, process ID, command line or path enters telemetry.
function timedSpawn(exe,args,options){
  const t=readTelemetry;
  check(t,'spawn-outside-candidate-read');
  const start=performance.now();
  const child=spawn(exe,args,options);
  if(args[0]==='--probe'){
    const sample={dispatchMs:performance.now()-start,closeMs:null,exitCode:null};
    t.probes.push(sample);
    child.once('close',code=>{sample.closeMs=performance.now()-start;sample.exitCode=code;});
  }else t.workerStarts++;
  return child;
}
function timedVerify(receipt){
  const t=readTelemetry;
  check(t,'verify-outside-candidate-read');
  const start=performance.now();
  try{return verifyResidentObservation(receipt);}
  finally{t.verifyMs.push(performance.now()-start);}
}
async function timedCandidate(owner,options){
  check(activeRow&&!readTelemetry,'candidate-telemetry-overlap');
  const t={probes:[],verifyMs:[],workerStarts:0,totalMs:null,residualMs:null};
  (activeRow.candidateTiming??=[]).push(t);
  readTelemetry=t;
  const start=performance.now();
  try{
    const value=await backend.read(owner,options);
    check(t.probes.length===2&&t.probes.every(p=>Number.isFinite(p.closeMs)&&p.exitCode===0)&&
      t.verifyMs.length===2+t.workerStarts&&t.workerStarts<=1,'candidate-telemetry-coverage');
    return value;
  }finally{
    t.totalMs=performance.now()-start;
    if(t.probes.length===2&&t.probes.every(p=>Number.isFinite(p.closeMs))){
      t.residualMs=t.totalMs-t.probes.reduce((n,p)=>n+p.closeMs,0)-t.verifyMs.reduce((n,ms)=>n+ms,0);
    }
    readTelemetry=null;
  }
}
function timingSummary(rows){
  const reads=rows.flatMap(r=>r.candidateTiming??[]);
  return {reads:reads.length,probes:reads.reduce((n,r)=>n+r.probes.length,0),
    beforeProbeMs:distribution(reads.map(r=>r.probes[0].closeMs)),
    afterProbeMs:distribution(reads.map(r=>r.probes[1].closeMs)),
    probeSumMs:distribution(reads.map(r=>r.probes.reduce((n,p)=>n+p.closeMs,0))),
    verifySumMs:distribution(reads.map(r=>r.verifyMs.reduce((n,ms)=>n+ms,0))),
    residualMs:distribution(reads.map(r=>r.residualMs)),
    workerStarts:reads.reduce((n,r)=>n+r.workerStarts,0)};
}
async function referenceSnapshot(size){
  check(!activeRow&&control.session?.ready,'reference-session');
  const r=row();r.size=size;activeRow=r;
  const owner=control.session;
  try{
    return await checkedRead(()=>catalog.bridge(root,{action:'computer_state',ignoreProcessId:String(process.pid)},
      {signal,stillAllowed:()=>alive()&&control.session===owner&&owner.ready===true}));
  }finally{delete r.snapshot;activeRow=null;}
}
function bracketComparison(before,candidate,after){
  const a=compareNativePayload(before,candidate),b=compareNativePayload(after,candidate),ref=compareNativePayload(before,after);
  return {before:a,after:b,reference:ref,
    classification:a.exact&&b.exact?'both-exact':a.exact||b.exact?'one-reference-exact':
      !ref.exact?'reference-also-changed':'neither-reference-exact'};
}
const row=()=>({ok:false,readMs:[],observeMs:null,controls:null,taskbars:null,truncated:null});
async function checkedRead(fn){
  check(activeRow&&alive(),'unexpected-read');
  await proof();
  const t=performance.now();let value;
  try{value=await fn();}finally{activeRow.readMs.push(performance.now()-t);}
  await proof();
  check(value?.ok===true&&value.windowId===identity.hwnd&&value.processId===identity.pid&&value.startedAtTicks===identity.born,'native-identity');
  check(Array.isArray(value.untrustedControls)&&Array.isArray(value.desktopSurfaces),'native-envelope');
  const expected=activeRow.size==='small'?4:20;
  for(let i=0;i<expected;i++){
    const name='Fixture '+(i%3===0?'edit ':'button ')+i;
    check(value.untrustedControls.some(c=>c.untrustedName===name),'fixture-control-missing');
  }
  check(value.controlsTruncated!==true,'native-truncated');
  activeRow.snapshot=value;
  return value;
}
async function observe(size,mode,r){
  activeRow=r;r.size=size;
  const t=performance.now();
  try{
    await proof();
    const result=await control.execute({action:'observe',vision:false},signal);
    await proof();
    check(result.ok===true&&r.readMs.length===2&&result.visionStatus==='not_requested'&&result.window.windowId===identity.hwnd,'observe-contract');
    if(mode==='resident-read-only'){
      check(result.readOnly===true&&result.observationBackend===mode&&control.session?.target===null&&
        result.targets.every(c=>!Object.hasOwn(c,'targetId')&&!Object.hasOwn(c,'clickKind')),'read-only-contract');
    }else check(control.session?.target?.windowId===identity.hwnd,'legacy-target');
    r.controls=result.targets.length;r.taskbars=result.desktop.taskbarAvailable;
    r.truncated=r.snapshot.controlsTruncated===true;r.ok=true;
    return r.snapshot;
  }finally{r.observeMs=performance.now()-t;delete r.snapshot;activeRow=null;}
}
try{
  stage='provision';
  report.nativeSourceSha256=createHash('sha256').update(readFileSync(path.join(root,'integrations/desktop-actions/native/DesktopActions.cs'))).digest('hex');
  mkdirSync(path.join(root,'.runtime/tmp'),{recursive:true});
  const framework=path.join(process.env.SystemRoot??'C:\\Windows','Microsoft.NET/Framework64/v4.0.30319');
  ensureDesktopActions(root);
  const resolveTimes=[];
  for(let i=0;i<5;i++){const t=performance.now();applicationBridgeExecutable(root);resolveTimes.push(performance.now()-t);}
  report.helperResolutionMs=distribution(resolveTimes);
  const folder=path.join(root,'.runtime/ad1-baseline');mkdirSync(folder,{recursive:true});
  const exe=path.join(folder,'AD1ObservationFixture.exe');
  execFileSync(path.join(framework,'csc.exe'),['/nologo','/target:exe','/platform:x64','/optimize+',
    '/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.Web.Extensions.dll',
    '/out:'+exe,path.join(root,'tools/verify/native/AD1ObservationFixture.cs')],{windowsHide:true,stdio:'inherit',timeout:20000});
  stage='fixture';
  const diagnostics=report.fixtureTransport={spawned:false,exitCode:null,signal:null,stdoutBytes:0,stderrBytes:0,spawnError:false,stdinError:false};
  child=spawn(exe,[],{windowsHide:false,stdio:['pipe','pipe','pipe']});
  child.on('spawn',()=>{diagnostics.spawned=true;});
  child.on('error',()=>{diagnostics.spawnError=true;aborter.abort(Error('fixture-spawn'));});
  child.stdin.on('error',()=>{diagnostics.stdinError=true;aborter.abort(Error('fixture-stdin'));});
  child.stdout.on('data',chunk=>{diagnostics.stdoutBytes+=Buffer.byteLength(chunk);});
  child.stderr.on('data',chunk=>{diagnostics.stderrBytes+=Buffer.byteLength(chunk);});
  closed=new Promise(resolve=>child.once('close',(code,signal)=>{diagnostics.exitCode=code;diagnostics.signal=signal;childClosed=true;resolve();}));
  lines=createInterface({input:child.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  const hello=await line(10000);
  check(hello.kind==='hello'&&hello.pid===String(child.pid)&&/^[1-9]\d*$/.test(hello.hwnd)&&/^[1-9]\d*$/.test(hello.born),'fixture-identity');
  identity=hello;console.log('Click START READ-ONLY BASELINE in the synthetic window. Keep it focused.');
  const armEnd=Date.now()+120000;
  const arm=report.fixtureArm={polls:0,visibleSeen:false,foregroundSeen:false,armed:false};
  const progress=()=>writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'fixture-arm',...arm},null,2)+'\n');
  progress();
  for(;;){
    const p=await request('check');
    check(p.kind==='state'&&typeof p.visible==='boolean'&&typeof p.foreground==='boolean'&&
      typeof p.armed==='boolean'&&p.lost===false&&p.hwnd===identity.hwnd&&p.pid===identity.pid&&p.born===identity.born,'fixture-arm');
    const changed=(!arm.visibleSeen&&p.visible)||(!arm.foregroundSeen&&p.foreground);
    arm.polls++;arm.visibleSeen||=p.visible;arm.foregroundSeen||=p.foreground;
    if(changed)progress();
    if(p.armed){await proof();arm.armed=true;progress();break;}
    check(Date.now()<armEnd,arm.visibleSeen?'fixture-arm-timeout':'fixture-not-visible');
    await delay(150);
  }
  deadline=Date.now()+240000;
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'measurement',armed:true})+'\n');
  stage='host';
  catalog=new DesktopCatalog({root,state:path.join(folder,'state'),filePermissions:{},fullAccess:alive,accessAllowed:alive,currentTurn:()=> 'ad1-owner'});
  stage='candidate-build';
  // Actual production selection and provisioning, with transparent timing wrappers.
  const buildAt=performance.now();
  backend=selectObservationBackend({mode:'resident-read-only',root,
    make:options=>new NativeObservationBackend({...options,spawnChild:timedSpawn,verifyArtifact:timedVerify})});
  report.candidateBuildMs=performance.now()-buildAt;
  escape=new NativeEscapeStop({root,durationMs:240000});
  stage='idle';await ack('reset');const idleStart=await resources();await delay(5000,undefined,{signal});await proof();
  report.idle={durationTargetMs:5000,start:idleStart,end:await resources()};
  for(const size of ['small','medium']){
    await ack(size);await delay(150,undefined,{signal});await proof();
    const order=size==='small'?['legacy','resident-read-only']:['resident-read-only','legacy'];
    for(const mode of order){
      stage=size+'-'+mode;ownerTurn+='-next';
      const phase={size,mode,warmup:row(),rows:[],summary:null,closed:false};report.phases.push(phase);
      const candidate=mode==='resident-read-only';
      const measuredBackend=candidate?{
        begin:o=>backend.begin(o),
        read:(o,opts)=>checkedRead(()=>timedCandidate(o,opts)),
        end:o=>backend.end(o)
      }:null;
      control=new ComputerControl({
        observationBackend:measuredBackend,
        allowed:alive,canStart:alive,currentTurn:()=>ownerTurn,visionAvailable:()=>false,
        bridge:async(command,options)=>{
          check(!candidate&&command.action==='computer_state'&&Object.keys(command).length===1,'unexpected-native-command');
          return checkedRead(()=>catalog.bridge(root,{action:'computer_state',ignoreProcessId:String(process.pid)},{...options,stillAllowed:alive}));
        },
        registerEscape:stop=>escape.start({onEscape:()=>{aborter.abort(Error('escape'));return stop();},onFailure:()=>{aborter.abort(Error('escape-watcher'));return stop();}}),
        unregisterEscape:()=>escape.stop(),showBorder:async()=>{},hideBorder:()=>{},
      });
      await control.begin('Observe the isolated synthetic fixture',{signal});
      const samples=[];
      try{
        await observe(size,mode,phase.warmup);
        await ack('reset');phase.fixtureStart=await resources();
        const cpu=process.cpuUsage(),wall=performance.now();
        for(let i=0;i<4;i++){const r=row();phase.rows.push(r);samples.push(await observe(size,mode,r));}
        phase.wallMs=performance.now()-wall;
        phase.nodeCpuMs=Object.values(process.cpuUsage(cpu)).reduce((a,b)=>a+b,0)/1000;
        phase.fixtureEnd=await resources();
        phase.summary={observes:phase.rows.length,reads:phase.rows.flatMap(r=>r.readMs).length,
          observeMs:distribution(phase.rows.map(r=>r.observeMs)),readMs:distribution(phase.rows.flatMap(r=>r.readMs))};
        if(candidate){
          const status=backend.status();const lifecycle=status.coordinator.lifecycle;
          check(status.active&&!status.invalid&&!status.quarantined&&!status.inFlight&&!status.probePresent&&
            lifecycle?.counts.accepted===10&&lifecycle.counts.faults===0,'backend-lifecycle');
          phase.lifecycle={counts:lifecycle.counts,generation:lifecycle.generation,workerPresent:lifecycle.workerPresent};
          phase.candidateTiming=timingSummary(phase.rows);
          check(phase.candidateTiming.reads===8&&phase.candidateTiming.probes===16,'timing-coverage');
          // Additional sequential reference/candidate/reference samples, excluded
          // from phase performance. All reference reads are fixture-owned and
          // never delivered to ComputerControl or used as an action capability.
          for(let index=0;index<2;index++){
            const item={size,index,candidate:row(),comparison:null};report.brackets.push(item);
            const before=await referenceSnapshot(size);
            const middle=await observe(size,mode,item.candidate);
            const after=await referenceSnapshot(size);
            item.comparison=bracketComparison(before,middle,after);
          }
          const end=backend.status(),life=end.coordinator.lifecycle;
          check(end.active&&!end.invalid&&!end.quarantined&&!end.inFlight&&!end.probePresent&&
            life?.counts.accepted===14&&life.counts.faults===0,'bracket-lifecycle');
        }
        const previous=snapshots.get(size);
        if(previous){
          for(let i=0;i<samples.length;i++){
            const legacy=candidate?previous[i]:samples[i],resident=candidate?samples[i]:previous[i];
            report.pairs.push({size,index:i,order:order[0],comparison:compareNativePayload(legacy,resident)});
          }
          snapshots.delete(size);
        }else snapshots.set(size,samples);
      }finally{
        const result=await control.stop({blockTurn:false});
        if(candidate){
          const status=backend.status();
          check(result?.observationBackendClosed===true&&!status.active&&!status.closing&&!status.quarantined&&!status.coordinator.active,'backend-close');
        }
        phase.closed=true;control=null;
      }
      console.log(stage+' complete');
    }
  }
  await proof();report.status='collected';
}catch(e){
  report.reason=typeof e.safeCode==='string'?e.safeCode:signal.aborted?'cancelled':'stage-failed';
  // Only fixed-format machine codes, never UI text or exception messages.
  if(typeof e.code==='string'&&/^(OBSERVATION|COMPUTER)_[A-Z_]{1,60}$/.test(e.code))report.errorCode=e.code;
  report.failedStage=stage;process.exitCode=1;console.error('Live integration stopped: '+stage+' / '+report.reason);
}finally{
  snapshots.clear();
  try{await control?.stop();}catch{report.cleanupFailed=true;}
  try{escape?.stop();await catalog?.close();}catch{report.cleanupFailed=true;}
  if(backend){const status=backend.status();report.backendClosed=!status.active&&!status.closing&&!status.quarantined&&!status.coordinator.active;}
  if(child){try{if(!childClosed)child.stdin.end('stop\n');await within(closed,3000);}
    catch{try{child.kill();await within(closed,3000);}catch{}}}
  report.ownedFixtureClosed=childClosed;
  const covered=report.status==='collected'&&childClosed&&report.backendClosed&&!report.cleanupFailed&&
    report.phases.length===4&&report.phases.every(p=>p.closed&&p.warmup.ok&&p.rows.length===4&&p.rows.every(r=>r.ok)&&p.summary?.reads===8)&&report.pairs.length===8&&report.brackets.length===4&&report.brackets.every(b=>b.candidate.ok&&b.comparison);
  if(covered){report.status=report.pairs.every(p=>p.comparison.exact)&&report.brackets.every(b=>b.comparison.classification==='both-exact')?'pass':'completed-with-findings';process.exitCode=report.status==='pass'?0:2;}
  else{report.status='incomplete';process.exitCode=1;}
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status,reason:report.reason??null})+'\n');
  console.log('Report: '+report.status);
}
