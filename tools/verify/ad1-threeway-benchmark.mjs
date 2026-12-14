// SPDX-License-Identifier: GPL-3.0-only
// AD-1.2k: three-way comparison on actual host paths; isolated stable fixture only.
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import childProcess,{spawn,execFileSync,spawnSync} from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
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
import {buildResidentObservation,verifyResidentObservation} from '../../integrations/desktop-actions/observation-provision.mjs';
const root=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const input='C:\\AD1Input',output='C:\\AD1Output';
assert(process.platform==='win32'&&process.env.CAPRI_AD1_SANDBOX==='1'&&root.toLowerCase()==='c:\\ad1\\src'&&
  existsSync(path.join(input,'source.zip'))&&existsSync(output),'Use the dedicated Sandbox launcher.');
const sourceCommit=readFileSync(path.join(input,'commit.txt'),'utf8').trim();
assert(/^[a-f0-9]{40}$/.test(sourceCommit));
const report={schema:1,sourceCommit,acceptedIntegrationBase:'5fdf53ffb58e0aec16d2de51563e2fb3c89128b6',environment:'windows-sandbox',
  scope:'actual ComputerControl; same verified candidate binary, one-shot vs resident metadata; actual Legacy bridge; stable owned fixture only; no Electron, model, adapter, Vision or input',
  status:'incomplete',phases:[],idle:null,pairs:[],aggregates:[],ownedFixtureClosed:false,
  protocol:{rounds:2,warmPerPhase:6,order:'reverse within each size; size order reversed in round 2',resourceSampleIntervalMs:50,quantile:'nearest-rank p50/p95/p99; ordinary median separately'},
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

const nativeSpawn=spawn;
const modes=['legacy','one-shot','resident'];
const warmCount=6;
let activePhase=null,readTelemetry=null,legacyDispatch=false,legacyExe=null;
let sampler,samplerLines,samplerClosure,samplerClosed=false,samplerExit=null,samplerBroken=false;
let phaseClosures=[],nextSampleId=0;
const backends=new Map();
const stamp=()=>performance.now();
const stats=values=>{
  const sorted=[...values].sort((a,b)=>a-b);
  const mid=Math.floor(sorted.length/2);
  return {...distribution(sorted),median:sorted.length?(sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2):null};
};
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
function trackedSpawn(kind,exe,args,options){
  check(activePhase,'spawn-outside-phase');
  const at=stamp(),proc=nativeSpawn(exe,args,options);
  const record=registerProcess(kind,proc.pid);
  Object.assign(record,{dispatchMs:stamp()-at,firstReplyMs:null,requests:0,closed:false,exitCode:null,lifetimeMs:null,shutdownMs:null});
  const candidate=['uia','probe','metadata'].includes(kind);
  if(candidate){
    check(readTelemetry,'candidate-spawn-outside-read');
    readTelemetry.starts.push(kind);
  }
  let pending=null,stopAt=null;
  const write=proc.stdin.write.bind(proc.stdin),end=proc.stdin.end.bind(proc.stdin),kill=proc.kill.bind(proc);
  if(candidate){
    proc.stdin.write=(...a)=>{
      check(readTelemetry&&!pending,'telemetry-overlap');
      const request={kind,workerId:record.id,requestMs:null,closeLifetimeMs:null};
      readTelemetry.requests.push(request);
      record.requests++;
      pending={request,at:stamp()};
      return write(...a);
    };
  }
  proc.stdin.end=(...a)=>{
    if(candidate&&stopAt===null)stopAt=stamp();
    if(kind==='legacy'||kind==='escape')record.requests++;
    return end(...a);
  };
  proc.kill=(...a)=>{if(stopAt===null)stopAt=stamp();return kill(...a);};
  let lastRequest=null;
  // Transparent data listener, no buffering of payload or rewriting of frames.
  proc.stdout.on('data',chunk=>{
    if(!candidate)return;
    const data=typeof chunk==='string'?chunk:chunk.toString('utf8');
    const end=data.indexOf('\n');
    if(end<0||!pending)return;
    const now=stamp();
    pending.request.requestMs=now-pending.at;
    if(record.firstReplyMs===null)record.firstReplyMs=now-at;
    lastRequest=pending.request;pending=null;
  });
  const closure=new Promise(resolve=>proc.once('close',(code,signal)=>{
    const now=stamp();
    record.closed=true;record.exitCode=code;record.signalled=signal!==null;
    record.lifetimeMs=now-at;record.shutdownMs=stopAt===null?null:now-stopAt;
    if(kind==='probe'&&lastRequest)lastRequest.closeLifetimeMs=record.lifetimeMs;
    resolve();
  }));
  phaseClosures.push(closure);
  return proc;
}
function timedSpawn(exe,args,options){
  return trackedSpawn(args[0]==='--probe'?'probe':args[0]==='--metadata'?'metadata':'uia',exe,args,options);
}
function timedVerify(receipt){
  check(readTelemetry,'verify-outside-read');
  const t=stamp();
  try{return verifyResidentObservation(receipt);}
  finally{readTelemetry.verifyMs.push(stamp()-t);}
}
async function timedCandidate(owner,options,mode){
  check(activeRow&&!readTelemetry,'candidate-telemetry-overlap');
  const t={requests:[],starts:[],verifyMs:[],totalMs:null};
  (activeRow.candidateTiming??=[]).push(t);readTelemetry=t;
  const start=stamp();
  try{
    const value=await backend.read(owner,options);
    const kind=mode==='one-shot'?'probe':'metadata';
    check(t.requests.map(r=>r.kind).join(',')===kind+',uia,'+kind&&
      t.requests.every(r=>Number.isFinite(r.requestMs)&&r.requestMs>=0)&&
      t.verifyMs.length===t.starts.length,'candidate-telemetry-coverage');
    if(mode==='one-shot')check(t.requests.filter(r=>r.kind==='probe').every(r=>Number.isFinite(r.closeLifetimeMs)),'probe-close-timing');
    return value;
  }finally{t.totalMs=stamp()-start;readTelemetry=null;}
}
function candidateSummary(rows){
  const reads=rows.flatMap(r=>r.candidateTiming??[]),requests=reads.flatMap(r=>r.requests);
  const metadata=requests.filter(r=>r.kind!=='uia'),uia=requests.filter(r=>r.kind==='uia');
  return {reads:reads.length,foregroundRequests:metadata.length,foregroundRequestMs:stats(metadata.map(r=>r.requestMs)),
    oneShotLifetimeMs:stats(metadata.filter(r=>r.kind==='probe').map(r=>r.closeLifetimeMs)),
    uiaRequestMs:stats(uia.map(r=>r.requestMs)),
    fullCandidateReadMs:stats(reads.map(r=>r.totalMs)),
    verifySumMs:stats(reads.map(r=>r.verifyMs.reduce((a,b)=>a+b,0))),
    starts:reads.flatMap(r=>r.starts).reduce((a,k)=>(a[k]=(a[k]??0)+1,a),{})};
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
    if(mode!=='legacy'){
      check(result.readOnly===true&&result.observationBackend==='resident-read-only'&&control.session?.target===null&&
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
  const folder=path.join(root,'.runtime/ad1-threeway');mkdirSync(folder,{recursive:true});
  const exe=path.join(folder,'AD1ObservationFixture.exe');
  execFileSync(path.join(framework,'csc.exe'),['/nologo','/target:exe','/platform:x64','/optimize+',
    '/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.Web.Extensions.dll',
    '/out:'+exe,path.join(root,'tools/verify/native/AD1ObservationFixture.cs')],{windowsHide:true,stdio:'inherit',timeout:20000});
  stage='sampler-build';
  const samplerExe=path.join(folder,'AD1ProcessSampler.exe');
  // Build diagnostics are from our fixed test source and disposable guest paths,
  // never from foreground/UI payloads. Keep compiler output bounded and separate.
  const build=spawnSync(path.join(framework,'csc.exe'),['/nologo','/target:exe','/platform:x64','/optimize+',
    '/r:System.Web.Extensions.dll','/out:'+samplerExe,path.join(root,'tools/verify/native/AD1ProcessSampler.cs')],{windowsHide:true,encoding:'utf8',timeout:20000,maxBuffer:65536});
  const compilerText=((build.stdout??'')+'\n'+(build.stderr??'')).slice(0,8192);
  report.samplerBuild={exitCode:build.status,signal:build.signal??null,
    errorCode:typeof build.error?.code==='string'?build.error.code:null,
    diagnostics:[...new Set(compilerText.match(/\bCS\d{4}\b/g)??[])]};
  writeFileSync(path.join(output,'sampler-build.txt'),compilerText);
  check(!build.error&&build.status===0&&existsSync(samplerExe),'sampler-compile-failed');
  stage='sampler-start';
  sampler=nativeSpawn(samplerExe,[],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  sampler.on('error',()=>{samplerBroken=true;aborter.abort(Error('sampler-spawn'));});
  sampler.stdin.on('error',()=>{samplerBroken=true;aborter.abort(Error('sampler-stdin'));});
  sampler.stderr.on('data',()=>{samplerBroken=true;aborter.abort(Error('sampler-stderr'));});
  samplerClosure=new Promise(resolve=>sampler.once('close',code=>{samplerClosed=true;samplerExit=code;resolve();}));
  samplerLines=createInterface({input:sampler.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  stage='sampler-ready';
  const ready=await samplerLine();check(ready.kind==='ready'&&ready.intervalMs===50,'sampler-ready');
  stage='fixture';
  const diagnostics=report.fixtureTransport={spawned:false,exitCode:null,signal:null,stdoutBytes:0,stderrBytes:0,spawnError:false,stdinError:false};
  child=nativeSpawn(exe,[],{windowsHide:false,stdio:['pipe','pipe','pipe']});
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
  deadline=Date.now()+300000;
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'measurement',armed:true})+'\n');
  stage='host';
  catalog=new DesktopCatalog({root,state:path.join(folder,'state'),filePermissions:{},fullAccess:alive,accessAllowed:alive,currentTurn:()=> 'ad1-owner'});
  stage='candidate-build';
  legacyExe=applicationBridgeExecutable(root);
  const buildAt=stamp();
  const receipt=buildResidentObservation(root,path.join(root,'.runtime','resident-observation'));
  report.candidateBuildMs=stamp()-buildAt;
  report.candidateExecutableSha256=receipt.executableSha256;
  // Both opt-in compositions use the same freshly built verified receipt.
  for(const mode of modes.slice(1)){
    backends.set(mode,selectObservationBackend({mode:'resident-read-only',root,
      build:()=>receipt,make:options=>new NativeObservationBackend({...options,
        probeMode:mode==='one-shot'?'one-shot':'resident',spawnChild:timedSpawn,verifyArtifact:timedVerify})}));
  }
  // Instrument actual stock service spawn, not a copy of the Legacy bridge.
  // This patch exists only in this isolated test Node process.
  childProcess.spawn=(exe,args,options)=>{
    check(activePhase&&legacyDispatch&&exe===legacyExe&&Array.isArray(args)&&args.length===0,'unexpected-stock-spawn');
    return trackedSpawn('legacy',exe,args,options);
  };
  syncBuiltinESMExports();
  stage='idle';await ack('reset');const idleStart=await resources();await delay(5000,undefined,{signal});await proof();
  report.idle={durationTargetMs:5000,start:idleStart,end:await resources()};
  const blocks=[
    {round:1,size:'small',order:['legacy','one-shot','resident']},
    {round:1,size:'medium',order:['one-shot','resident','legacy']},
    {round:2,size:'medium',order:['legacy','resident','one-shot']},
    {round:2,size:'small',order:['resident','one-shot','legacy']}
  ];
  for(const {round,size,order} of blocks){
    await ack(size);await delay(150,undefined,{signal});await proof();
    const snapshots=new Map();
    for(const mode of order){
      stage='r'+round+'-'+size+'-'+mode;ownerTurn+='-next';
      writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage,completedPhases:report.phases.filter(p=>p.closed).length,totalPhases:12})+'\n');
      const phase={round,size,mode,warmup:row(),rows:[],summary:null,closed:false,processes:[]};report.phases.push(phase);
      activePhase=phase;phaseClosures=[];nextSampleId=0;
      registerProcess('host',process.pid);registerProcess('fixture',child.pid);registerProcess('sampler',sampler.pid);
      backend=backends.get(mode)??null;
      const candidate=mode!=='legacy';
      const measuredBackend=candidate?{
        begin:o=>backend.begin(o),
        read:(o,opts)=>checkedRead(()=>timedCandidate(o,opts,mode)),
        end:o=>backend.end(o)
      }:null;
      escape=new NativeEscapeStop({root,durationMs:300000,spawnImpl:(exe,args,options)=>trackedSpawn('escape',exe,args,options)});
      control=new ComputerControl({
        observationBackend:measuredBackend,
        allowed:alive,canStart:alive,currentTurn:()=>ownerTurn,visionAvailable:()=>false,
        bridge:async(command,options)=>{
          check(!candidate&&command.action==='computer_state'&&Object.keys(command).length===1&&!legacyDispatch,'unexpected-native-command');
          return checkedRead(async()=>{
            legacyDispatch=true;
            try{return await catalog.bridge(root,{action:'computer_state',ignoreProcessId:String(process.pid)},{...options,stillAllowed:alive});}
            finally{legacyDispatch=false;}
          });
        },
        registerEscape:stop=>escape.start({onEscape:()=>{aborter.abort(Error('escape'));return stop();},onFailure:()=>{aborter.abort(Error('escape-watcher'));return stop();}}),
        unregisterEscape:()=>escape.stop(),showBorder:async()=>{},hideBorder:async()=>{},
      });
      const samples=[];
      try{
        const beginAt=stamp();await control.begin('Observe the isolated synthetic fixture',{signal});
        phase.beginMs=stamp()-beginAt;
        await observe(size,mode,phase.warmup);
        phase.coldBeginPlusObserveMs=phase.beginMs+phase.warmup.observeMs;
        await ack('reset');phase.fixtureStart=await resources();
        const cpu=process.cpuUsage(),wall=stamp();
        for(let i=0;i<warmCount;i++){const r=row();phase.rows.push(r);samples.push(await observe(size,mode,r));}
        phase.wallMs=stamp()-wall;
        phase.nodeCpuMs=Object.values(process.cpuUsage(cpu)).reduce((a,b)=>a+b,0)/1000;
        phase.fixtureEnd=await resources();
        phase.summary={observes:phase.rows.length,reads:phase.rows.flatMap(r=>r.readMs).length,
          observeMs:stats(phase.rows.map(r=>r.observeMs)),readMs:stats(phase.rows.flatMap(r=>r.readMs))};
        if(candidate){
          const status=backend.status(),life=status.coordinator.lifecycle;
          check(status.active&&!status.invalid&&!status.quarantined&&!status.inFlight&&!status.probePresent&&
            status.metadataPresent===(mode==='resident')&&life?.counts.accepted===2*(warmCount+1)&&
            life.counts.faults===0&&life.counts.cancelled===0&&life.counts.unconfirmed===0,'backend-lifecycle');
          phase.lifecycle={counts:life.counts,generation:life.generation,workerPresent:life.workerPresent};
          phase.candidateTiming=candidateSummary(phase.rows);
          phase.coldCandidateTiming=candidateSummary([phase.warmup]);
          check(phase.candidateTiming.reads===2*warmCount&&phase.candidateTiming.foregroundRequests===4*warmCount,'timing-coverage');
        }
        snapshots.set(mode,samples);
      }finally{
        const endAt=stamp();
        const result=await control.stop({blockTurn:false});
        phase.endMs=stamp()-endAt;
        if(candidate){
          const status=backend.status();
          check(result?.observationBackendClosed===true&&!status.active&&!status.closing&&!status.quarantined&&!status.coordinator.active&&!status.metadataPresent&&!status.probePresent,'backend-close');
        }
        control=null;escape.stop();
        const drainAt=stamp();await within(Promise.all(phaseClosures),5000);phase.drainMs=stamp()-drainAt;
        check(phase.processes.filter(p=>!['host','fixture','sampler'].includes(p.kind)).every(p=>p.closed),'owned-process-close');
        await flushResources(phase);
        const count=kind=>phase.processes.filter(p=>p.kind===kind).length;
        const requests=kind=>phase.processes.filter(p=>p.kind===kind).reduce((n,p)=>n+p.requests,0);
        const reads=2*(warmCount+1);
        check(count('escape')===1&&(candidate?
          count('legacy')===0&&count('uia')===phase.lifecycle?.counts.started&&requests('uia')===reads&&
          (mode==='resident'?count('metadata')===1&&requests('metadata')===2*reads&&count('probe')===0:
            count('metadata')===0&&count('probe')===2*reads&&requests('probe')===2*reads):
          count('legacy')===reads&&requests('legacy')===reads&&count('uia')===0&&count('probe')===0&&count('metadata')===0),'spawn-coverage');
        check(phase.processes.filter(p=>['legacy','uia','probe','metadata'].includes(p.kind)).every(p=>p.exitCode===0),'worker-exit');
        phase.closed=true;activePhase=null;
      }
      console.log(stage+' complete');
    }
    for(const [left,right] of [['legacy','one-shot'],['legacy','resident'],['one-shot','resident']]){
      for(let index=0;index<warmCount;index++){
        report.pairs.push({round,size,index,left,right,comparison:compareNativePayload(snapshots.get(left)[index],snapshots.get(right)[index])});
      }
    }
    snapshots.clear();
  }
  for(const size of ['small','medium'])for(const mode of modes){
    const phases=report.phases.filter(p=>p.size===size&&p.mode===mode),rows=phases.flatMap(p=>p.rows);
    report.aggregates.push({size,mode,phases:phases.length,observeMs:stats(rows.map(r=>r.observeMs)),
      readMs:stats(rows.flatMap(r=>r.readMs)),coldObserveMs:stats(phases.map(p=>p.warmup.observeMs)),
      coldBeginPlusObserveMs:stats(phases.map(p=>p.coldBeginPlusObserveMs)),endMs:stats(phases.map(p=>p.endMs)),
      ...(mode==='legacy'?{}:{candidateTiming:candidateSummary(rows)})});
  }
  await proof();report.status='collected';
}catch(e){
  report.reason=typeof e.safeCode==='string'?e.safeCode:signal.aborted?'cancelled':'stage-failed';
  if(typeof e.code==='string'&&/^(OBSERVATION|COMPUTER)_[A-Z_]{1,60}$/.test(e.code))report.errorCode=e.code;
  report.failedStage=stage;console.error('Three-way benchmark stopped: '+stage+' / '+report.reason);
}finally{
  try{await control?.stop();}catch{report.cleanupFailed=true;}
  try{escape?.stop();await within(Promise.all(phaseClosures),5000);await catalog?.close();}catch{report.cleanupFailed=true;}
  childProcess.spawn=nativeSpawn;syncBuiltinESMExports();
  report.backendsClosed=[...backends.values()].every(b=>{const s=b.status();return !s.active&&!s.closing&&!s.quarantined&&!s.coordinator.active&&!s.metadataPresent&&!s.probePresent;});
  if(child){try{if(!childClosed)child.stdin.end('stop\n');await within(closed,3000);}
    catch{try{child.kill();await within(closed,3000);}catch{}}}
  if(sampler){try{if(!samplerClosed)sampler.stdin.end('stop\n');await within(samplerClosure,3000);}
    catch{try{sampler.kill();await within(samplerClosure,3000);}catch{}}}
  report.ownedFixtureClosed=childClosed;report.samplerClosed=samplerClosed;report.samplerExit=samplerExit;
  const covered=report.status==='collected'&&childClosed&&report.fixtureTransport?.exitCode===0&&samplerClosed&&samplerExit===0&&!samplerBroken&&report.backendsClosed&&!report.cleanupFailed&&
    report.phases.length===12&&report.phases.every(p=>p.closed&&p.warmup.ok&&p.rows.length===warmCount&&p.rows.every(r=>r.ok)&&p.summary?.reads===2*warmCount)&&
    report.pairs.length===72&&report.aggregates.length===6;
  if(covered){
    report.findings={strictParityDifferences:report.pairs.filter(p=>!p.comparison.exact).length,
      incompleteResourceSamples:report.phases.reduce((n,p)=>n+p.resourceCoverage.total-p.resourceCoverage.complete,0)};
    report.status=Object.values(report.findings).every(n=>n===0)?'pass':'completed-with-findings';
    process.exitCode=report.status==='pass'?0:2;
  }else{report.status='incomplete';process.exitCode=1;}
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status,reason:report.reason??null})+'\n');
  console.log('Report: '+report.status);
}
