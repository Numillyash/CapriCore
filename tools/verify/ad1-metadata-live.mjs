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
import {NativeObservationBackend} from '../../integrations/desktop-actions/observation-backend.mjs';
import {buildResidentObservation,verifyResidentObservation,observationCompiler} from '../../integrations/desktop-actions/observation-provision.mjs';
import {NativeEscapeStop} from '../../apps/desktop/native-escape-stop.mjs';
import {ensureDesktopActions} from '../../integrations/desktop-actions/provision.mjs';

const root=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const input='C:\\AD1Input',output='C:\\AD1Output';
assert(process.platform==='win32'&&process.env.CAPRI_AD1_SANDBOX==='1'&&root.toLowerCase()==='c:\\ad1\\src'&&
  existsSync(path.join(input,'source.zip'))&&existsSync(output),'Use the dedicated Sandbox launcher.');
const sourceCommit=readFileSync(path.join(input,'commit.txt'),'utf8').trim();
assert(/^[a-f0-9]{40}$/.test(sourceCommit));
const report={schema:1,sourceCommit,environment:'windows-sandbox',scope:'owned A/B foreground switch and actual metadata parent death; no injected input, model or Electron',status:'incomplete',cases:[],fixtureClosed:false};
const aborter=new AbortController(),signal=aborter.signal;
let fixture,fixtureClosed=false,fixtureExit=null,closure,lines,escape,backend,owner,identity,stage='setup',deadline=Date.now()+150000;
const check=(condition,code)=>{if(!condition)throw Object.assign(Error(code),{safeCode:code});};
const allowed=()=>!signal.aborted&&!fixtureClosed&&Date.now()<deadline;
async function within(p,ms=5000){let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(Error('fixture-timeout'),{safeCode:'fixture-timeout'})),ms);})]);}finally{clearTimeout(timer);}}
async function line(){const next=await within(lines.next());check(!next.done&&next.value.length<=4096,'fixture-frame');try{return JSON.parse(next.value);}catch{throw Object.assign(Error('fixture-json'),{safeCode:'fixture-json'});}}
async function request(command){check(allowed(),'not-authorized');fixture.stdin.write(command+'\n');return line();}
async function proof(which){
  const p=await request('check');
  check(p.kind==='state'&&p.armed===true&&!p.lost&&p.which===which&&p.hwnd===identity[which.toLowerCase()]&&p.pid===identity.pid&&p.born===identity.born,'fixture-foreground');
}
async function switchOwned(){
  await proof('A');
  check((await request('switch')).kind==='switch-ack','switch-ack');
  const end=Date.now()+2000;
  for(;;){
    const p=await request('check');
    check(p.kind==='state'&&p.armed&&!p.lost&&p.pid===identity.pid&&p.born===identity.born,'switch-identity');
    if(p.which==='B'&&p.hwnd===identity.b)return;
    check(p.which==='A'&&p.hwnd===identity.a&&Date.now()<end,'switch-foreground');
    await delay(20);
  }
}
function exact(v,which){return v?.ok===true&&v.windowId===identity[which.toLowerCase()]&&v.processId===identity.pid&&v.startedAtTicks===identity.born&&
  v.untrustedControls?.some(c=>c.untrustedName==='Fixture metadata '+which);}
const policy={maxAgeMs:30000,maxReads:250,faultBaseMs:250,maxBackoffMs:4000,historyLimit:64};
let receipt,records=[],gateSwitch=false,switched=false;
function spawnMeasured(exe,args,opts){
  const child=spawn(exe,args,opts),meta=args[0]==='--metadata';
  const record={kind:meta?'metadata':'uia',requests:0,closed:false,exitCode:null};records.push(record);
  const write=child.stdin.write.bind(child.stdin);
  child.stdin.write=(...args)=>{record.requests++;return write(...args);};
  child.once('close',code=>{record.closed=true;record.exitCode=code;});
  if(meta||!gateSwitch)return child;
  // Hold the original complete native reply, switch the owned fixture, then
  // forward identical bytes. Thus native UIA completed on A before the real
  // post-read foreground proof observes B. No payload alteration or bypass.
  let buffer=Buffer.alloc(0),forwarded=false;
  const stream=new Transform({transform(chunk,encoding,callback){
    if(forwarded){callback(null,chunk);return;}
    if(buffer.length+chunk.length>262208){callback(Error('frame-bound'));return;}
    buffer=Buffer.concat([buffer,chunk]);
    if(!buffer.includes(10)){callback();return;}
    switchOwned().then(()=>{
      switched=true;forwarded=true;const frame=buffer;buffer=Buffer.alloc(0);callback(null,frame);
    },()=>callback(Error('owned-switch-failed')));
  }});
  child.stdout.on('error',()=>stream.destroy(Error('native-stream')));
  child.stdout.pipe(stream);
  return {stdin:child.stdin,stdout:stream,stderr:child.stderr,once:child.once.bind(child),on:child.on.bind(child),kill:child.kill.bind(child)};
}
function newBackend(){return new NativeObservationBackend({receipt,policy,spawnChild:spawnMeasured});}
async function endBackend(){
  if(!backend)return;
  await backend.end(owner);
  const status=backend.status();
  check(!status.active&&!status.metadataPresent&&!status.probePresent&&!status.quarantined&&!status.coordinator.active,'backend-close');
  check(records.every(r=>r.closed),'owned-worker-close');
  backend=null;owner=null;
}
try{
  stage='build';const folder=path.join(root,'.runtime','ad1-metadata-test');mkdirSync(folder,{recursive:true});
  mkdirSync(path.join(root,'.runtime','tmp'),{recursive:true});ensureDesktopActions(root);
  receipt=buildResidentObservation(root,path.join(folder,'candidate'));
  const exe=path.join(folder,'AD1MetadataFixture.exe'),{csc}=observationCompiler();
  execFileSync(csc,['/nologo','/target:exe','/platform:x64','/optimize+','/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.Web.Extensions.dll',
    '/out:'+exe,path.join(root,'tools/verify/native/AD1MetadataFixture.cs')],{windowsHide:true,stdio:'pipe',timeout:20000});
  stage='fixture';fixture=spawn(exe,[],{windowsHide:false,stdio:['pipe','pipe','pipe']});
  fixture.on('error',()=>aborter.abort(Error('fixture-spawn')));
  fixture.stdin.on('error',()=>aborter.abort(Error('fixture-stdin')));
  fixture.stderr.on('data',()=>aborter.abort(Error('fixture-stderr')));
  closure=new Promise(resolve=>fixture.once('close',code=>{fixtureClosed=true;fixtureExit=code;resolve();}));
  lines=createInterface({input:fixture.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  identity=await line();
  check(identity.kind==='hello'&&identity.pid===String(fixture.pid)&&['a','b','born'].every(k=>/^[1-9]\d*$/.test(identity[k]))&&identity.a!==identity.b,'fixture-identity');
  console.log('Click START METADATA SAFETY in fixture A. Do not change focus; fixture will switch to its own B window.');
  const armEnd=Date.now()+90000;
  for(;;){
    const p=await request('check');check(p.kind==='state'&&!p.lost,'arm-state');
    if(p.armed){await proof('A');break;}
    check(Date.now()<armEnd,'arm-timeout');await delay(150);
  }
  deadline=Date.now()+60000;
  escape=new NativeEscapeStop({root,durationMs:60000});
  check(await escape.start({onEscape:()=>aborter.abort(Error('escape')),onFailure:()=>aborter.abort(Error('escape-watcher'))}),'escape-arm');
  const options={signal,stillAllowed:allowed};
  stage='stable-reuse';await proof('A');
  records=[];backend=newBackend();owner={};backend.begin(owner);
  for(let i=0;i<2;i++){const value=await backend.read(owner,options);check(exact(value,'A'),'native-A');await proof('A');}
  check(backend.status().metadataPresent&&!backend.status().probePresent&&records.length===2&&
    records[0].kind==='metadata'&&records[0].requests===4&&records[1].kind==='uia'&&records[1].requests===2,'reuse-count');
  await endBackend();check(records.every(r=>r.exitCode===0),'stable-clean-exit');
  report.cases.push({name:stage,pass:true,workers:records});
  console.log(stage+' PASS');
  stage='real-foreground-change';records=[];gateSwitch=true;
  backend=newBackend();owner={};backend.begin(owner);
  await proof('A');
  let denied=null;try{await backend.read(owner,options);}catch(e){denied=e.code;}
  check(switched&&denied==='OBSERVATION_FOREGROUND_CHANGED'&&backend.status().invalid,'foreground-rejection');
  await proof('B');await endBackend();
  check(records.length===2&&records[0].requests===2&&records[1].requests===1,'switch-coverage');
  report.cases.push({name:stage,pass:true,workers:records,denial:denied});
  console.log(stage+' PASS');
  stage='native-metadata-parent-death';gateSwitch=false;
  await proof('B');
  // Real candidate process with actual guard, independently retained handle.
  const result=execFileSync(exe,['parent-test',verifyResidentObservation(receipt),identity.b,identity.pid,identity.born],
    {windowsHide:true,stdio:'pipe',timeout:20000,encoding:'utf8'});
  check(result.trim()==='metadata-parent-death-pass','parent-death');
  await proof('B');
  report.cases.push({name:stage,pass:true,exitCode:91});
  console.log(stage+' PASS');report.status='collected';
}catch(e){
  report.failedStage=stage;report.reason=typeof e.safeCode==='string'?e.safeCode:signal.aborted?'cancelled':'stage-failed';
  if(typeof e.code==='string'&&/^OBSERVATION_[A-Z_]{1,60}$/.test(e.code))report.errorCode=e.code;
  console.error(stage+' / '+report.reason);
}finally{
  try{await endBackend();}catch{report.cleanupFailed=true;}
  try{escape?.stop();}catch{report.cleanupFailed=true;}
  if(fixture){try{if(!fixtureClosed)fixture.stdin.end('stop\n');await within(closure,3000);}
    catch{try{fixture.kill();await within(closure,3000);}catch{}}}
  report.fixtureClosed=fixtureClosed;report.fixtureExit=fixtureExit;
  report.status=report.status==='collected'&&report.cases.length===3&&fixtureClosed&&fixtureExit===0&&!report.cleanupFailed?'pass':'incomplete';
  process.exitCode=report.status==='pass'?0:1;
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  console.log('Report: '+report.status);
}
