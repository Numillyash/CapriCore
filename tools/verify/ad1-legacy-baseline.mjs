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

const root=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const input='C:\\AD1Input',output='C:\\AD1Output';
assert(process.platform==='win32'&&process.env.CAPRI_AD1_SANDBOX==='1'&&root.toLowerCase()==='c:\\ad1\\src'&&
  existsSync(path.join(input,'source.zip'))&&existsSync(output),'Use the dedicated Sandbox launcher.');
const sourceCommit=readFileSync(path.join(input,'commit.txt'),'utf8').trim();
assert(/^[a-f0-9]{40}$/.test(sourceCommit));
const report={schema:1,sourceCommit,base:'a31d266f716d5cd1eab1d3f07ab8224b70f2618e',environment:'windows-sandbox',
  scope:'actual ComputerControl and DesktopCatalog default one-shot bridge; no Electron, model, Vision or real adapter',
  status:'incomplete',phases:[],idle:null,ownedFixtureClosed:false,
  system:{node:process.version,release:os.release(),arch:os.arch(),logicalCpu:os.availableParallelism(),memory:os.totalmem()}};
const aborter=new AbortController(),signal=aborter.signal;
let child,closed,childClosed=false,lines,catalog,control,escape,identity,activeRow=null,adapterMode=false,stage='setup';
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
  escape=new NativeEscapeStop({root,durationMs:240000});
  control=new ComputerControl({
    allowed:alive,canStart:alive,currentTurn:()=> 'ad1-owner',visionAvailable:()=>false,
    bridge:async(command,options)=>{
      check(activeRow&&command.action==='computer_state'&&Object.keys(command).length===1,'unexpected-native-command');
      await proof();const t=performance.now();let value;
      try{value=await catalog.bridge(root,{action:'computer_state',ignoreProcessId:String(process.pid)},{...options,stillAllowed:alive});}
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
      await observe(count,phase.warmup);await ack('reset');
      const start=await resources(),cpu=process.cpuUsage(),wall=performance.now();
      try{for(let i=0;i<8;i++){const r=row();phase.rows.push(r);await observe(count,r);}}
      finally{
        phase.summary=summarizePhase(phase.rows,count,8);
        phase.nodeCpuMs=Object.values(process.cpuUsage(cpu)).reduce((a,b)=>a+b,0)/1000;
        phase.wallMs=performance.now()-wall;phase.fixtureStart=start;
        if(alive())phase.fixtureEnd=await resources();
      }
      check(phase.summary.qualified,'phase-coverage');console.log(stage+' complete');
    }
  }
  await proof();report.status='collected';
}catch(e){
  report.reason=typeof e.safeCode==='string'?e.safeCode:signal.aborted?'cancelled':'stage-failed';
  report.failedStage=stage;process.exitCode=1;console.error('Baseline stopped: '+stage+' / '+report.reason);
}finally{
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
  if(report.status==='collected'&&childClosed&&report.phases.length===4&&report.phases.every(p=>p.summary?.qualified))report.status='pass';
  else process.exitCode=1;
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status,reason:report.reason??null})+'\n');console.log('Report: '+report.status);
}
