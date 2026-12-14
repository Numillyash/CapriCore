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
import {distribution,summarizePhase} from './ad1-baseline-stats.mjs';
import {residentPilotSource} from './ad1-resident-source.mjs';
import {optimizedPilotSource} from './ad1-optimized-source.mjs';
import {PilotTransport} from './ad1-resident-transport.mjs';
import {compareNativePayload,summarizeParity} from './ad1-payload-parity.mjs';

const root=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const input='C:\\AD1Input',output='C:\\AD1Output';
assert(process.platform==='win32'&&process.env.CAPRI_AD1_SANDBOX==='1'&&root.toLowerCase()==='c:\\ad1\\src'&&
  existsSync(path.join(input,'source.zip'))&&existsSync(output),'Use the dedicated Sandbox launcher.');
const mode=readFileSync(path.join(input,'mode.txt'),'utf8').trim();
assert(['legacy','resident','parity','optimized-parity'].includes(mode));
const optimizedMode=mode==='optimized-parity',parityMode=mode==='parity'||optimizedMode,residentMode=mode!=='legacy',measured=parityMode?2:8;
const sourceCommit=readFileSync(path.join(input,'commit.txt'),'utf8').trim();
assert(/^[a-f0-9]{40}$/.test(sourceCommit));
const report={schema:1,sourceCommit,base:'a31d266f716d5cd1eab1d3f07ab8224b70f2618e',environment:'windows-sandbox',
  scope:optimizedMode?'same-guest stock-resident versus optimized-resident payload pairs; optimized returned to actual ComputerControl; no raw payload persisted':parityMode?'same-guest ordered native payload pairs, resident returned to actual ComputerControl; no raw payload persisted':mode==='legacy'?'actual ComputerControl and DesktopCatalog default one-shot bridge; no Electron, model, Vision or real adapter':'actual ComputerControl and isolated resident stock UIA; fixed foreground, no Electron/model/Vision/real adapter',
  mode,status:'incomplete',phases:[],idle:null,ownedFixtureClosed:false,
  ...(parityMode?{parityPairs:[],paritySummary:null}:{}),
  system:{node:process.version,release:os.release(),arch:os.arch(),logicalCpu:os.availableParallelism(),memory:os.totalmem()}};
const aborter=new AbortController(),signal=aborter.signal;
let child,closed,childClosed=false,lines,catalog,control,escape,identity,activeRow=null,adapterMode=false,stage='setup';
const check=(x,code)=>{if(!x)throw Object.assign(Error(code),{safeCode:code});};
let deadline=Date.now()+360000;
let resident=null,residentExe=null,reference=null,referenceExe=null;
const generations=report.residentGenerations=[],referenceGenerations=[];
if(optimizedMode){report.referenceGenerations=referenceGenerations;report.pairRoles={legacy:'resident-stock',resident:'resident-optimized'};}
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
async function observe(count,row){
  activeRow=row;const started=performance.now();
  try{
    await proof();const result=await control.execute({action:'observe',vision:false},signal);await proof();
    check(result.ok===true&&row.bridgeMs.length===count&&result.visionStatus==='not_requested','observe-contract');
    check(control.session?.target?.windowId===identity.hwnd,'target-identity');
    row.controls=result.targets.length;row.taskbars=result.desktop.taskbarAvailable;
    row.truncated=control.session.target.controlsTruncated===true;row.ok=true;
  }finally{row.observeMs=performance.now()-started;activeRow=null;}
}
const row=()=>({ok:false,bridgeMs:[],observeMs:null,controls:null,taskbars:null,truncated:null});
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
  if(residentMode){
    const source=residentPilotSource(readFileSync(path.join(root,'integrations/desktop-actions/native/DesktopActions.cs'),'utf8'));
    check(report.nativeSourceSha256==='01d95ec8e29e64aa0f398fbe1927a1ac32f52310388c92dcba07efadc5aa0993','stock-source-hash');
    const build=(name,body)=>{
      const file=path.join(folder,name+'.cs'),exe=path.join(folder,name+'.exe');
      writeFileSync(file,body);
      execFileSync(path.join(framework,'csc.exe'),['/nologo','/target:exe','/platform:x64','/optimize+',
        '/out:'+exe,'/r:System.Web.Extensions.dll','/r:Microsoft.CSharp.dll',
        ...['UIAutomationClient','UIAutomationTypes','WindowsBase'].map(n=>'/r:'+path.join(framework,'WPF',n+'.dll')),file],
        {windowsHide:true,stdio:'inherit',timeout:20000});
      return {exe,sourceSha256:createHash('sha256').update(body).digest('hex'),exeSha256:createHash('sha256').update(readFileSync(exe)).digest('hex')};
    };
    if(optimizedMode){
      const stock=build('StockResidentPilot',source);referenceExe=stock.exe;
      report.referenceSourceSha256=stock.sourceSha256;report.referenceExeSha256=stock.exeSha256;
      check(report.referenceSourceSha256==='a69fb3d8eea7683f788b32d3ab4aec1b28121876899a8c97bdfedf22b3f7c72e','stock-resident-source-hash');
    }
    const candidate=build('ResidentPilot',optimizedMode?optimizedPilotSource(source):source);
    residentExe=candidate.exe;report.residentSourceSha256=candidate.sourceSha256;report.residentExeSha256=candidate.exeSha256;
  }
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
  async function retireWorker(t,rows){
    const row=rows.at(-1),start=performance.now();
    await t.close();row.closeMs=performance.now()-start;row.closed=t.closed;row.exitCode=t.exitCode;
    row.clean=!t.killed&&!t.unexpectedOutput;
    check(row.closed&&row.exitCode===0&&row.clean,'resident-closure');
  }
  async function retireResident(){
    if(resident){await retireWorker(resident,generations);resident=null;}
    if(reference){await retireWorker(reference,referenceGenerations);reference=null;}
  }
  async function openWorker(exe,hash,rows){
    await proof();
    const start=performance.now();
    check(createHash('sha256').update(readFileSync(exe)).digest('hex')===hash,'resident-integrity');
    const windows=process.env.SystemRoot??'C:\\Windows';
    const p=spawn(exe,[identity.hwnd,identity.pid,identity.born,String(process.pid)],{
      windowsHide:true,stdio:['pipe','pipe','pipe'],env:{SystemRoot:windows,WINDIR:windows,PATH:path.join(windows,'System32'),
        TEMP:path.join(root,'.runtime/tmp'),TMP:path.join(root,'.runtime/tmp')}});
    const transport=new PilotTransport(p,{stillAllowed:alive});
    rows.push({generation:rows.length+1,reads:0,openDispatchMs:performance.now()-start,closed:false,exitCode:null});
    return transport;
  }
  async function openResident(){
    check(!resident&&!reference,'resident-overlap');
    if(optimizedMode)reference=await openWorker(referenceExe,report.referenceExeSha256,referenceGenerations);
    resident=await openWorker(residentExe,report.residentExeSha256,generations);
  }
  escape=new NativeEscapeStop({root,durationMs:240000});
  control=new ComputerControl({
    allowed:alive,canStart:alive,currentTurn:()=> 'ad1-owner',visionAvailable:()=>false,
    bridge:async(command,options)=>{
      check(activeRow&&command.action==='computer_state'&&Object.keys(command).length===1,'unexpected-native-command');
      await proof();const t=performance.now();let value;
      try{
        const legacy=async()=>{
          if(optimizedMode){
            check(reference,'reference-not-open');const v=await reference.read(options);referenceGenerations.at(-1).reads++;return v;
          }
          return catalog.bridge(root,{action:'computer_state',ignoreProcessId:String(process.pid)},{...options,stillAllowed:alive});
        };
        const readResident=async()=>{check(resident,'resident-not-open');const v=await resident.read(options);generations.at(-1).reads++;return v;};
        const exactIdentity=v=>check(v?.ok===true&&v.windowId===identity.hwnd&&v.processId===identity.pid&&v.startedAtTicks===identity.born,'native-identity');
        if(parityMode){
          const order=report.parityPairs.length%2===0?'legacy-first':'resident-first';
          let a,b,legacyMs,residentMs;
          const pairRead=async(fn)=>{await proof();const start=performance.now(),v=await fn(),ms=performance.now()-start;await proof();exactIdentity(v);return [v,ms];};
          if(order==='legacy-first'){[a,legacyMs]=await pairRead(legacy);[b,residentMs]=await pairRead(readResident);}
          else{[b,residentMs]=await pairRead(readResident);[a,legacyMs]=await pairRead(legacy);}
          report.parityPairs.push({phase:stage,order,legacyMs,residentMs,comparison:compareNativePayload(a,b)});
          value=b;
        }else value=residentMode?await readResident():await legacy();
      }
      finally{activeRow.bridgeMs.push(performance.now()-t);}
      await proof();
      check(value?.ok===true&&value.windowId===identity.hwnd&&value.processId===identity.pid&&value.startedAtTicks===identity.born,'native-identity');
      check(value.untrustedControls?.some(x=>typeof x.untrustedName==='string'&&x.untrustedName.startsWith('Fixture ')),'native-fixture-controls');
      return value;
    },
    applicationAdapter:{observe:async()=>adapterMode?{kind:'synthetic-adapter'}:null},
    registerEscape:stop=>escape.start({onEscape:()=>{aborter.abort(Error('escape'));return stop();},onFailure:()=>{aborter.abort(Error('escape-watcher'));return stop();}}),
    unregisterEscape:()=>escape.stop(),showBorder:async()=>{},hideBorder:()=>{},
  });
  await control.begin('Observe the isolated synthetic fixture',{signal});
  stage='idle';await ack('reset');const idleStart=await resources();await delay(5000,undefined,{signal});await proof();
  report.idle={durationTargetMs:5000,start:idleStart,end:await resources()};
  for(const size of ['small','medium']){
    await ack(size);await delay(150,undefined,{signal});await proof();
    for(const count of size==='small'?[2,3]:[3,2]){
      stage=size+'-'+count;adapterMode=count===3;
      const phase={size,readsPerObserve:count,warmup:row(),rows:[],summary:null};report.phases.push(phase);
      if(residentMode){
        const cold=performance.now();await openResident();await observe(count,phase.warmup);
        phase.coldObserveWithOpenMs=performance.now()-cold;
      }else await observe(count,phase.warmup);
      await ack('reset');
      const start=await resources(),cpu=process.cpuUsage(),wall=performance.now();
      try{for(let i=0;i<measured;i++){const r=row();phase.rows.push(r);await observe(count,r);}}
      finally{
        phase.summary=summarizePhase(phase.rows,count,measured);
        phase.nodeCpuMs=Object.values(process.cpuUsage(cpu)).reduce((a,b)=>a+b,0)/1000;
        phase.wallMs=performance.now()-wall;phase.fixtureStart=start;
        if(alive())phase.fixtureEnd=await resources();
      }
      check(phase.summary.qualified,'phase-coverage');
      if(residentMode)await retireResident();
      console.log(stage+' complete');
    }
  }
  await proof();report.status='collected';
}catch(e){
  report.reason=typeof e.safeCode==='string'?e.safeCode:signal.aborted?'cancelled':'stage-failed';
  report.failedStage=stage;process.exitCode=1;console.error('Baseline stopped: '+stage+' / '+report.reason);
}finally{
  if(resident){try{await resident.close();const row=generations.at(-1);row.closed=resident.closed;row.exitCode=resident.exitCode;row.clean=!resident.killed&&!resident.unexpectedOutput;}catch{report.residentCleanupFailed=true;}}
  if(reference){try{await reference.close();const row=referenceGenerations.at(-1);row.closed=reference.closed;row.exitCode=reference.exitCode;row.clean=!reference.killed&&!reference.unexpectedOutput;}catch{report.referenceCleanupFailed=true;}}
  try{await control?.stop();}catch{report.status='cleanup-failed';process.exitCode=1;}
  try{escape?.stop();await catalog?.close();}catch{report.status='cleanup-failed';process.exitCode=1;}
  if(child){try{if(!childClosed)child.stdin.end('stop\n');await within(closed,3000);}
    catch{try{child.kill();await within(closed,3000);}catch{}}}
  report.ownedFixtureClosed=childClosed;
  if(child&&existsSync(path.join(output,'fixture-startup.json'))){
    try{const p=JSON.parse(readFileSync(path.join(output,'fixture-startup.json'),'utf8'));
      if(typeof p.stage==='string'&&/^[a-z-]{1,40}$/.test(p.stage)&&typeof p.failed==='boolean'&&
        (p.errorType===null||typeof p.errorType==='string'&&/^[A-Za-z0-9_.+]{1,160}$/.test(p.errorType))&&
        (p.hresult===null||Number.isSafeInteger(p.hresult)))report.fixtureStartup={stage:p.stage,failed:p.failed,errorType:p.errorType,hresult:p.hresult};
    }catch{report.fixtureStartupInvalid=true;}
  }
  if(parityMode)report.paritySummary=summarizeParity(report.parityPairs);
  if(optimizedMode){
    const phases=['small-2','small-3','medium-3','medium-2'];
    report.optimizationTiming=Object.fromEntries(phases.map(phase=>{
      const pairs=report.parityPairs.filter(p=>p.phase===phase);
      const warm=pairs.slice(1);
      return [phase,{cold:pairs.length?{stockMs:pairs[0].legacyMs,optimizedMs:pairs[0].residentMs}:null,
        stockMs:distribution(warm.map(p=>p.legacyMs)),optimizedMs:distribution(warm.map(p=>p.residentMs)),
        speedup:distribution(warm.map(p=>p.legacyMs/p.residentMs)),optimizedFaster:warm.filter(p=>p.residentMs<p.legacyMs).length}];
    }));
  }
  if(report.status==='collected'&&childClosed&&report.phases.length===4&&report.phases.every(p=>p.summary?.qualified)&&
    (!residentMode||generations.length===4&&generations.every((g,i)=>g.closed&&g.exitCode===0&&g.clean&&g.reads===(measured+1)*report.phases[i].readsPerObserve))&&
    (!optimizedMode||referenceGenerations.length===4&&referenceGenerations.every((g,i)=>g.closed&&g.exitCode===0&&g.clean&&g.reads===(measured+1)*report.phases[i].readsPerObserve))&&
    (!parityMode||report.paritySummary.pairs===30)){
    if(parityMode&&report.paritySummary.exact!==30){report.status='completed-with-findings';process.exitCode=2;}
    else report.status='pass';
  }else process.exitCode=1;
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status,reason:report.reason??null})+'\n');console.log('Report: '+report.status);
}
