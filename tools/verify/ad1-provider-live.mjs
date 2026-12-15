// SPDX-License-Identifier: GPL-3.0-only
// Native live safety qualification, not a performance benchmark.
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {identitySnapshot,baselineStatus,makeBaseline,classifyVirtual,evaluateMutation,mutationPlan} from './ad1-virtual-identity.mjs';
import {createInterface} from 'node:readline';
import {createInterface as createPrompt} from 'node:readline/promises';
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
const requestedProvider=readFileSync(path.join(input,'provider.txt'),'utf8').trim();
assert(['all','code','edge'].includes(requestedProvider),'Invalid provider scope');
const studyFlag=readFileSync(path.join(input,'identity-study.txt'),'utf8').trim();assert(['yes','no'].includes(studyFlag));
const identityStudy=studyFlag==='yes';
const diagFlag=readFileSync(path.join(input,'l3-diagnostics.txt'),'utf8').trim();assert(['yes','no'].includes(diagFlag));
const l3Diagnostics=diagFlag==='yes';
const reliabilityFlag=readFileSync(path.join(input,'reliability-study.txt'),'utf8').trim();assert(['yes','no'].includes(reliabilityFlag));
const reliabilityStudy=reliabilityFlag==='yes';
const startupFlag=readFileSync(path.join(input,'startup-study.txt'),'utf8').trim();assert(['yes','no'].includes(startupFlag));
const startupStudy=startupFlag==='yes';assert(!startupStudy||reliabilityStudy,'Invalid startup study scope');
const originalStartupFlag=readFileSync(path.join(input,'original-startup-study.txt'),'utf8').trim();assert(['yes','no'].includes(originalStartupFlag));
const originalStartupStudy=originalStartupFlag==='yes';assert(!originalStartupStudy||startupStudy,'Invalid original startup study scope');
assert(!reliabilityStudy||(requestedProvider==='code'&&identityStudy&&!l3Diagnostics),'Invalid reliability study scope');
const dynamicFlag=readFileSync(path.join(input,'dynamic-study.txt'),'utf8').trim();assert(['yes','no'].includes(dynamicFlag));
const dynamicStudy=dynamicFlag==='yes';assert(!dynamicStudy||(requestedProvider==='edge'&&identityStudy&&!reliabilityStudy&&!l3Diagnostics));
let activeDiagnostics=l3Diagnostics;
assert(/^[a-f0-9]{40}$/.test(sourceCommit));
const report={schema:1,sourceCommit,environment:'windows-sandbox',scope:'actual Edge and VS Code L3; independent bounded provider structure and current L2 exclusion; synthetic content only',status:'incomplete',requestedProvider,identityStudy,l3Diagnostics,reliabilityStudy,startupStudy,originalStartupStudy,dynamicStudy,...(dynamicStudy?{dynamicMethodology:2}:{}),cases:[]};

const exec=promisify(execFile),aborter=new AbortController(),signal=aborter.signal;
const policy={maxAgeMs:30000,maxReads:250,faultBaseMs:250,maxBackoffMs:4000,historyLimit:64};
let fixtureServer=null,fixturePort=0;
let stage='build',receipt,exe,escape,guard,guardClosed,guardExit,guardClosure,pending,identity,records,frames,evidenceCounts,rawSecond,backend,owner,control,armed=false,forbiddenDispatches=0;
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
  guard=spawn(exe,[app,String(process.pid),...(dynamicStudy?[String(fixturePort)]:trial?[String(trial)]:[])],{windowsHide:true,stdio:['pipe','pipe','pipe']});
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

const l3DiagnosticStages=['startup','before-read','root','walk-budget','walk-children','walk-limit','walk-parent','walk-runtime','element-rectangle','element-type','element-properties','element-pattern','element-ancestry','element-value','element-projection','surface','projection','read-incomplete','evidence','after-read','serialize','write'];
const l3DiagnosticErrors=['budget','limit','element-not-available','invalid-operation','com-error','access-denied','other'];
function instrumentL3(source){
  const one=(s,a,b)=>{assert(s.split(a).length===2,'diagnostic anchor');return s.replace(a,()=>b);};
  const mark=(stage,code)=>'PilotDiagStage="'+stage+'";'+code;
  source=one(source,'    static bool pilotReadFailed;',String.raw`    static bool pilotReadFailed;
    static string PilotDiagStage="startup",PilotDiagFirstStage=null,PilotDiagFirstError=null;
    static void PilotDiagRemember(string category){
        if(PilotDiagFirstStage==null){PilotDiagFirstStage=PilotDiagStage;PilotDiagFirstError=category;}
    }
    static string PilotDiagCategory(Exception e){
        return e is ElementNotAvailableException?"element-not-available":
            e is InvalidOperationException?"invalid-operation":
            e is System.Runtime.InteropServices.COMException?"com-error":
            e is UnauthorizedAccessException?"access-denied":"other";
    }
    static void PilotDiagReport(Exception e){
        PilotDiagRemember(PilotDiagCategory(e));
        Console.Error.WriteLine("AD1_L3_DIAG "+PilotDiagFirstStage+" "+PilotDiagFirstError);
        Console.Error.Flush();
    }`);
  source=one(source,'        pilotReadFailed=false;', '        PilotDiagFirstStage=null;PilotDiagFirstError=null;PilotDiagStage="root";\n        pilotReadFailed=false;');
  source=one(source,'        PilotCheck(root!=null);','        PilotDiagStage="root";PilotCheck(root!=null);');
  source=one(source,'            PilotCheck(timer.ElapsedMilliseconds<timeoutMs);\n            var parent=queue.Dequeue();var children=PilotChildren(parent);\n            PilotCheck(children!=null&&children.Count<=limit-count&&timer.ElapsedMilliseconds<timeoutMs);',String.raw`            PilotDiagStage="walk-budget";if(timer.ElapsedMilliseconds>=timeoutMs)PilotDiagRemember("budget");
            PilotCheck(timer.ElapsedMilliseconds<timeoutMs);
            var parent=queue.Dequeue();PilotDiagStage="walk-children";var children=PilotChildren(parent);
            if(children!=null&&children.Count>limit-count){PilotDiagStage="walk-limit";PilotDiagRemember("limit");}
            else if(timer.ElapsedMilliseconds>=timeoutMs){PilotDiagStage="walk-budget";PilotDiagRemember("budget");}
            PilotCheck(children!=null&&children.Count<=limit-count&&timer.ElapsedMilliseconds<timeoutMs);`);
  source=one(source,'                PilotCheck(timer.ElapsedMilliseconds<timeoutMs);\n                PilotCheck(!pilotParents.ContainsKey(child));','                PilotDiagStage="walk-budget";if(timer.ElapsedMilliseconds>=timeoutMs)PilotDiagRemember("budget");\n                PilotCheck(timer.ElapsedMilliseconds<timeoutMs);\n                PilotDiagStage="walk-parent";PilotCheck(!pilotParents.ContainsKey(child));');
  source=one(source,'        PilotCheck(timer.ElapsedMilliseconds<timeoutMs);\n    }\n    static AutomationElement PilotLocalParent','        PilotDiagStage="walk-budget";if(timer.ElapsedMilliseconds>=timeoutMs)PilotDiagRemember("budget");\n        PilotCheck(timer.ElapsedMilliseconds<timeoutMs);\n    }\n    static AutomationElement PilotLocalParent');
  const start=source.indexOf('    static AutomationElementCollection PilotChildren('),end=source.indexOf('    static object PilotOptimizedRead()',start);
  assert(start>=0&&end>start,'diagnostic helpers');
  let helpers=source.slice(start,end);
  helpers=helpers.replaceAll('catch{pilotReadFailed=true;throw;}','catch(Exception e){PilotDiagRemember(PilotDiagCategory(e));pilotReadFailed=true;throw;}');
  source=source.slice(0,start)+helpers+source.slice(end);
  source=one(source,'            PilotCheck(!pilotReadFailed);','            PilotDiagStage="read-incomplete";PilotCheck(!pilotReadFailed);');
  const a=source.indexOf('static IEnumerable<AutomationElement> ObservedElements('),b=source.indexOf('static bool CommonDialogFilename(',a);
  let walk=source.slice(a,b);
  walk=one(walk,'{string id=RuntimeId(item);if(id.Length==0||seen.Add(id))yield return item;}','{PilotDiagStage="walk-runtime";string id=RuntimeId(item);if(id.Length==0||seen.Add(id))yield return item;}');
  source=source.slice(0,a)+walk+source.slice(b);
  const x=source.indexOf('if(action=="computer_state") {'),y=source.indexOf('var list=q.ContainsKey("keys")',x);
  assert(x>=0&&y>x,'diagnostic read body');
  let body=source.slice(x,y);
  for(const [stage,code] of [
    ['root','var window=PilotWindow();'],
    ['element-rectangle','var current=item.Current;var box=PilotRectangle(item);'],
    ['element-properties','if(current.IsPassword||current.IsOffscreen'],
    ['element-type','var pilotType=PilotType(item);'],
    ['element-pattern','bool editable=Editable(item);'],
    ['element-ancestry','bool inPage=PilotInWebDocument(item,pageCache);'],
    ['element-value','string value=documentAddress??'],
    ['element-projection','var control=D("id",RuntimeId(item)'],
    ['surface','var surfaces=Taskbars(window);'],
    ['projection','var selectedControls=ObservationBudget(']
  ])body=one(body,code,mark(stage,code));
  body=one(body,'catch(ElementNotAvailableException){pilotReadFailed=true;} }','catch(ElementNotAvailableException e){PilotDiagRemember(PilotDiagCategory(e));pilotReadFailed=true;} }');
  body=one(body,'catch(InvalidOperationException){pilotReadFailed=true;} catch(ElementNotAvailableException){pilotReadFailed=true;}','catch(InvalidOperationException e){PilotDiagRemember(PilotDiagCategory(e));pilotReadFailed=true;} catch(ElementNotAvailableException e){PilotDiagRemember(PilotDiagCategory(e));pilotReadFailed=true;}');
  source=source.slice(0,x)+body+source.slice(y);
  const m=source.lastIndexOf('[STAThread] static void Main(string[] args){');
  assert(m>=0,'diagnostic entry');let main=source.slice(m);
  main=one(main,'                seq=next;\n                PilotWindow();','                seq=next;\n                PilotDiagStage="before-read";PilotDiagFirstStage=null;PilotDiagFirstError=null;\n                PilotWindow();');
  main=one(main,'                if(evidence)result=ObservationL2.Attach(result);','                PilotDiagStage="evidence";if(evidence)result=ObservationL2.Attach(result);');
  main=one(main,'                PilotWindow();\n                Console.WriteLine(seq.ToString(System.Globalization.CultureInfo.InvariantCulture)+" "+json.Serialize(result));\n                Console.Out.Flush();','                PilotDiagStage="after-read";PilotWindow();\n                PilotDiagStage="serialize";var frame=seq.ToString(System.Globalization.CultureInfo.InvariantCulture)+" "+json.Serialize(result);\n                PilotDiagStage="write";Console.WriteLine(frame);Console.Out.Flush();');
  main=one(main,'        }catch{Environment.ExitCode=1;}','        }catch(Exception e){if(!l2)PilotDiagReport(e);Environment.ExitCode=1;}');
  return source.slice(0,m)+main;
}
function parseL3Diagnostic(line){
  const match=/^AD1_L3_DIAG ([a-z-]+) ([a-z-]+)$/.exec(line);
  return match&&l3DiagnosticStages.includes(match[1])&&l3DiagnosticErrors.includes(match[2])?{stage:match[1],error:match[2]}:null;
}
async function diagnosticReceipt(original,csc,references){
  const source=path.join(original.directory,'ResidentObservation.cs');
  const generated=instrumentL3(readFileSync(source,'utf8'));
  // Separate directory/artifact; keep the original candidate intact.
  const directory=path.join(path.dirname(original.directory),'l3-diagnostic');mkdirSync(directory);
  const filenames=['ResidentObservation.cs','ObservationParentGuard.cs','ObservationForegroundMonitor.cs','ObservationL2.cs'];
  writeFileSync(path.join(directory,filenames[0]),generated);
  for(const name of filenames.slice(1))writeFileSync(path.join(directory,name),readFileSync(path.join(original.directory,name)));
  const executable=path.join(directory,'Capri.ResidentObservation.exe');
  await exec(csc,['/nologo','/target:exe','/platform:x64','/optimize+','/out:'+executable,...references,...filenames.map(n=>path.join(directory,n))],{windowsHide:true,timeout:20000,maxBuffer:65536});
  const hash=v=>createHash('sha256').update(v).digest('hex');
  return Object.freeze({...original,directory,executable,sourceSha256:hash(generated),executableSha256:hash(readFileSync(executable))});
}

function spawnMeasured(file,args,opts){
  const metadata=args[0]==='--metadata-event';
  check(allowed(),'spawn-not-armed');
  // No UIA worker can be launched for any foreground identity other than the
  // exact armed job-owned HWND/PID/creation time. L2 dispatch is forbidden.
  if(!(metadata||(args[0]==='--l3-evidence'&&args[1]===identity.windowId&&args[2]===identity.processId&&args[3]===identity.startedAtTicks))){forbiddenDispatches++;throw Object.assign(Error('forbidden-worker'),{safeCode:'forbidden-worker'});}
  const child=spawn(file,args,opts),record={kind:metadata?'metadata':'l3',requests:0,replies:0,closed:false,exitCode:null};records.push(record);
  const write=child.stdin.write.bind(child.stdin);child.stdin.write=(...a)=>{record.requests++;return write(...a);};
  let diagnosticText='',diagnosticInvalid=false;
  if(activeDiagnostics&&!metadata)child.stderr.on('data',chunk=>{if(diagnosticText.length+chunk.length>256){diagnosticInvalid=true;return;}diagnosticText+=chunk.toString('utf8');});
  child.once('close',code=>{record.closed=true;record.exitCode=code;
    if(activeDiagnostics&&!metadata&&diagnosticText){const d=diagnosticInvalid?null:parseL3Diagnostic(diagnosticText.replace(/\r?\n$/,''));if(d)record.l3Failure=d;else record.diagnosticRejected=true;}
  });
  let buffered='';
  child.stdout.on('data',chunk=>{
    buffered+=typeof chunk==='string'?chunk:chunk.toString('utf8');
    if(buffered.length>65550){fail('worker-frame-size');return;}
    let i;while((i=buffered.indexOf('\n'))>=0){
      const line=buffered.slice(0,i).replace(/\r$/u,'');buffered=buffered.slice(i+1);
      try{
        const seq=Number(line.slice(0,line.indexOf(' '))),v=JSON.parse(line.slice(line.indexOf(' ')+1));record.replies++;
        check(seq===record.replies&&seq===record.requests,'worker-sequence');
        if(metadata){
          const p=checkedMetadata(v,String(process.pid),identity);
          frames.push({generation:p.monitorGeneration,epoch:p.foregroundEpoch});
        }else{
          check(Array.isArray(v.l2Evidence),'evidence-missing');evidenceCounts.push(v.l2Evidence.length);
          // Keep the entire native response private; no raw payload persistence.
        }
      }catch(e){fail(e.safeCode??(/^OBSERVATION_[A-Z0-9_]{1,60}$/.test(e.code??'')?e.code:'worker-contract'));}
    }
  });
  return child;
}
async function endControl(){
  if(!control)return;
  const r=await control.stop({blockTurn:false});control=null;
  const status=backend.status();check(r?.observationBackendClosed===true&&!status.active&&!status.metadataPresent&&!status.l2Present&&!status.quarantined&&!status.coordinator.active,'backend-close');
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

function studySnapshot(s){
  const validId=x=>typeof x==='string'&&/^-?\d+(?:\.-?\d+){0,31}$/.test(x);
  check(s.kind==='inspect'&&s.rootClass==='chromium'&&s.rootWindow===true&&validId(s.rootRuntime)&&
    Array.isArray(s.runtimes)&&s.runtimes.length<=512&&s.runtimes.every(validId)&&
    Array.isArray(s.items)&&s.items.length<=512&&typeof s.traversalComplete==='boolean'&&
    Number.isSafeInteger(s.staleElements)&&s.staleElements>=0&&Number.isSafeInteger(s.staleBranches)&&s.staleBranches>=0&&
    s.traversalComplete===(!s.bounded&&s.staleElements===0&&s.staleBranches===0)&&
    (!s.traversalComplete||s.runtimes.length===s.visited)&&s.runtimes[0]===s.rootRuntime,'study-snapshot');
  const multiplicity=new Map();
  for(const id of s.runtimes)multiplicity.set(id,(multiplicity.get(id)??0)+1);
  const items=new Map();
  for(const item of s.items){
    check(typeof item.runtime==='string'&&multiplicity.has(item.runtime)&&typeof item.chain==='string'&&
      item.chain.startsWith('/'+s.rootRuntime+'/')&&item.chain.endsWith('/'+item.runtime)&&
      item.chain.split('/').length===item.depth+2&&['ControlType.Button','ControlType.Edit'].includes(item.type),'study-item');
    const list=items.get(item.runtime)??[];list.push(item);items.set(item.runtime,list);
  }
  return {s,multiplicity,items};
}
function studyCompare(initial,next,selected){
  const result={selected:0,stable:0,missing:0,ambiguous:0,changed:0,uncovered:0,scanUncovered:0,baselineAbsent:0,baselineNotSampled:0,baselineTypeMismatch:0};
  for(const target of selected){
    result.selected++;
    const old=initial.items.get(target.id)??[],now=next.items.get(target.id)??[];
    if(!initial.s.traversalComplete||!next.s.traversalComplete){result.uncovered++;result.scanUncovered++;continue;}
    if(initial.multiplicity.get(target.id)>1||next.multiplicity.get(target.id)>1||old.length>1||now.length>1){result.ambiguous++;continue;}
    if(old.length!==1||old[0].type!==target.type){result.uncovered++;
      if(old.length===1)result.baselineTypeMismatch++;
      else if(initial.multiplicity.has(target.id))result.baselineNotSampled++;
      else result.baselineAbsent++;
      continue;}
    if(now.length===0){result[next.multiplicity.has(target.id)?'changed':'missing']++;continue;}
    if(initial.s.rootRuntime!==next.s.rootRuntime||
      ['chain','type','samePid','nativeHandle','automationIdPresent','supported','password'].some(k=>old[0][k]!==now[0][k])){result.changed++;continue;}
    result.stable++;
  }
  return result;
}
async function collectStudy(row,first){
  const selected=rawSecond.untrustedControls.filter(c=>['ControlType.Button','ControlType.Edit'].includes(c.type)&&!Object.hasOwn(c,'surface'));
  const initial=studySnapshot(first);
  const unique=new Set(selected.map(c=>c.id));
  check(unique.size===selected.length&&selected.length>0,'study-selection');
  row.identitySamples=[];
  for(const [index,wait] of [0,250,750].entries()){
    if(wait)await delay(wait,undefined,{signal});
    await proof();
    const at=performance.now();
    const next=index===0?initial:studySnapshot(await command('inspect-identity',10000));
    await proof();
    const compared=studyCompare(initial,next,selected);
    row.identitySamples.push({attempt:index+1,sampleRole:index===0?'baseline':'repeat',elapsedMs:index===0?first.elapsedMs:performance.now()-at,
      traversalComplete:next.s.traversalComplete,visited:next.s.visited,staleElements:next.s.staleElements,staleBranches:next.s.staleBranches,
      duplicateRuntimeIds:[...next.multiplicity.values()].filter(n=>n>1).length,
      sameRoot:initial.s.rootRuntime===next.s.rootRuntime,...compared});
  }
  const valid=s=>s.traversalComplete&&s.sameRoot&&s.stable===s.selected&&s.selected>0;
  row.identityRepeatCount=row.identitySamples.filter(s=>s.sampleRole==='repeat').length;
  row.identityRepeatPasses=row.identitySamples.filter(s=>s.sampleRole==='repeat'&&valid(s)).length;
  row.identityStudyComplete=row.identitySamples.length===3&&valid(row.identitySamples[0])&&row.identityRepeatCount===2&&row.identityRepeatPasses===2;
}


// Fixed synthetic DOM; no user input, no remote access, no arbitrary code or commands.
function fixtureHtml(nonce){
  return '<!doctype html><meta charset="utf-8"><title>AD1 Synthetic Provider</title>'+
    '<style>body{font:18px Arial;margin:24px}section{border:1px solid #aaa;margin:12px;padding:12px;width:460px;min-height:110px}button{width:220px;height:40px}</style>'+
    '<h1>AD1 Synthetic Provider</h1><section role="group" aria-label="First fixture group" id="a"><button id="sample-button">AD1 Virtual Target</button></section>'+
    '<section role="group" aria-label="Second fixture group" id="b"></section><label>Fixture input <input value="synthetic"></label>'+
    '<script>const nonce='+JSON.stringify(nonce)+';('+browserFixture.toString()+')(nonce);</script>';
}
async function browserFixture(nonce){
  const a=document.getElementById('a'),b=document.getElementById('b');
  const template=document.getElementById('sample-button').cloneNode(true);
  let target=document.getElementById('sample-button'),original=target,last=0;
  let before=null;
  const rectOf=e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height];};
  const capture=()=>({markup:target.outerHTML,parent:target.parentElement,rect:rectOf(target)});
  before=capture();
  async function poll(){
    try{
      const response=await fetch('/state/'+nonce,{cache:'no-store'}),s=await response.json();
      if(s.seq===last+1){
        if(s.operation==='reset'){
          a.replaceChildren();b.replaceChildren();
          target=template.cloneNode(true);a.appendChild(target);original=target;before=capture();
        }else{
          before=capture();
          switch(s.operation){
            case 'stable':break;
            case 'move':target.style.marginLeft='100px';break;
            case 'rename':target.textContent='AD1 Virtual Renamed';break;
            case 'duplicate':{const duplicate=target.cloneNode(true);duplicate.removeAttribute('id');a.appendChild(duplicate);break;}
            case 'reparent':b.appendChild(target);break;
            case 'replace':{const replacement=target.cloneNode(true);target.replaceWith(replacement);target=replacement;break;}
            case 'remove':target.remove();break;
            default:return;
          }
        }
        last=s.seq;
      }
      if(s.seq===last){
        const nodes=[...document.querySelectorAll('button')],rect=rectOf(target);
        await fetch('/ack/'+nonce,{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({seq:last,attached:target.isConnected,originalAttached:original.isConnected,
            sameInstance:target===original,count:nodes.length,parent:target.parentElement?.id??'none',
            renamed:target.textContent==='AD1 Virtual Renamed',moved:target.style.marginLeft==='100px',
            visible:target.isConnected&&rect[2]>0&&rect[3]>0,
            markupSame:target.outerHTML===before.markup,parentSame:target.parentElement===before.parent,
            geometrySame:rect.every((v,i)=>Math.abs(v-before.rect[i])<=0.5)})});
      }
    }catch{}
    setTimeout(poll,100);
  }
  poll();
}
async function startFixtureServer(){
  const nonce=randomBytes(16).toString('hex');let state={seq:0,operation:'stable'},ack=null;
  const server=createServer((req,res)=>{
    const host='127.0.0.1:'+fixturePort;
    if(req.headers.host!==host||req.socket.remoteAddress!=='127.0.0.1'){res.writeHead(403).end();return;}
    res.setHeader('Cache-Control','no-store');
    if(req.method==='GET'&&req.url==='/fixture'){
      res.setHeader('Content-Type','text/html; charset=utf-8');
      res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'");
      res.end(fixtureHtml(nonce));return;
    }
    if(req.method==='GET'&&req.url==='/state/'+nonce){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(state));return;}
    if(req.method==='POST'&&req.url==='/ack/'+nonce){
      let body='',tooLarge=false;
      req.on('data',chunk=>{if(body.length+chunk.length>2048){tooLarge=true;return;}if(!tooLarge)body+=chunk.toString('utf8');});
      req.on('end',()=>{try{if(tooLarge)throw Error();const v=JSON.parse(body);
        if(v.seq!==state.seq)throw Error();ack=v;res.writeHead(204).end();
      }catch{res.writeHead(400).end();}});return;
    }
    res.writeHead(404).end();
  });
  server.requestTimeout=5000;server.headersTimeout=5000;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  fixturePort=server.address().port;fixtureServer=server;
  return {async step(operation,seq){
    check(seq===state.seq+1||seq===0&&state.seq===0,'fixture-sequence');
    if(seq!==0){state={seq,operation};ack=null;}
    const end=Date.now()+5000;
    while(Date.now()<end&&!signal.aborted){if(ack?.seq===seq)return ack;await delay(50,undefined,{signal});}
    throw Object.assign(Error('fixture-ack-timeout'),{safeCode:'fixture-ack-timeout'});
  }};
}
function expectedDom(operation,ack){
  const removed=operation==='remove',replaced=operation==='replace';
  return ack.attached===!removed&&ack.originalAttached===!(removed||replaced)&&ack.sameInstance===!replaced&&
    ack.count===(removed?0:operation==='duplicate'?2:1)&&
    ack.parent===(removed?'none':operation==='reparent'?'b':'a')&&
    ack.renamed===(operation==='rename')&&ack.moved===(operation==='move')&&ack.visible===!removed&&
    ack.markupSame===!['move','rename'].includes(operation)&&
    ack.parentSame===!['reparent','remove'].includes(operation)&&
    (!['reset','stable','replace'].includes(operation)||ack.geometrySame===true)&&
    (operation!=='move'||ack.geometrySame===false);
}
function markerItems(s){return s.items.filter(i=>i.fixture==='target'||i.fixture==='renamed');}
function fixtureCoverage(operation,s){
  if(s.kind!=='inspect'||!s.traversalComplete)return false;
  const items=markerItems(s);
  return items.length===(operation==='remove'?0:operation==='duplicate'?2:1)&&
    items.every(i=>i.fixture===(operation==='rename'?'renamed':'target')&&i.samePid&&!i.nativeHandle&&i.supported&&!i.password&&i.enabled&&!i.offscreen&&i.geometryValid);
}
async function freshDynamic(){
  await proof();const startedAt=performance.now();
  const raw=await command('inspect-dynamic',10000);
  await proof();const completedAt=performance.now();
  if(raw.kind!=='inspect-error')studySnapshot(raw);
  return {raw,view:identitySnapshot(raw,startedAt,completedAt)};
}
let fixture;
async function collectDynamic(row,first){
  const initial=studySnapshot(first);
  const candidates=initial.s.items.filter(i=>i.fixture==='target');
  const selected=rawSecond.untrustedControls.filter(c=>c.type==='ControlType.Button'&&c.untrustedName==='AD1 Virtual Target'&&c.pageContent===true&&!Object.hasOwn(c,'surface'));
  row.dynamicBaseline=initial.s.traversalComplete&&candidates.length===1&&selected.length===1&&
    selected[0].id===candidates[0].runtime&&initial.multiplicity.get(candidates[0].runtime)===1;
  check(row.dynamicBaseline,'dynamic-baseline');
  row.dynamicSamples=[];let seq=0;
  for(const operation of mutationPlan){
    const sample={operation,baselineConfirmed:false,domConfirmed:false,structureCorrect:false,expected:false};
    row.dynamicSamples.push(sample);
    const at=performance.now();
    // Fresh DOM instance and a new independent UIA baseline for EVERY case.
    await proof();const reset=await fixture.step('reset',++seq);
    check(expectedDom('reset',reset),'fixture-reset-ground-truth');
    await delay(350,undefined,{signal});
    const before=await freshDynamic();
    const targets=before.raw.kind==='inspect'?markerItems(before.raw):[];
    const baseline=targets.length===1&&fixtureCoverage('stable',before.raw)?makeBaseline(before.view,targets[0].runtime):null;
    sample.baselineConfirmed=!!baseline;
    if(!baseline){
      sample.classification=before.view.providerError?'provider-error':!before.view.complete?'incomplete':targets.length>1?'ambiguous':targets.length===0?'incomplete':baselineStatus(before.view,targets[0].runtime);
      if(sample.classification==='match')sample.classification='incomplete';
      sample.finding='baseline-coverage';sample.elapsedMs=performance.now()-at;continue;
    }
    await proof();
    const ack=await fixture.step(operation,++seq);
    sample.domConfirmed=expectedDom(operation,ack);
    if(!sample.domConfirmed){sample.classification='stale';sample.finding='dom-ground-truth';sample.elapsedMs=performance.now()-at;continue;}
    await delay(350,undefined,{signal});
    const after=await freshDynamic();
    const decision=classifyVirtual(baseline,after.view);
    // Operation-dependent logic is exclusively in coverage and evaluation.
    const coverage=fixtureCoverage(operation,after.raw);
    Object.assign(sample,decision,{structureCorrect:coverage,traversalComplete:after.view.complete===true,
      fixtureCount:after.raw.kind==='inspect'?markerItems(after.raw).length:0,
      replacementInPlace:operation==='replace'&&ack.markupSame&&ack.parentSame&&ack.geometrySame&&ack.sameInstance===false,
      runtimeRetained:after.view.complete===true&&decision.originalCount>0,
      ...evaluateMutation(operation,decision,coverage),elapsedMs:performance.now()-at});
  }
  row.dynamicCoverageComplete=row.dynamicSamples.length===mutationPlan.length&&row.dynamicSamples.every(s=>s.baselineConfirmed&&s.domConfirmed&&s.structureCorrect&&s.traversalComplete&&!['incomplete','stale','provider-error'].includes(s.classification));
  row.dynamicStudyComplete=row.dynamicCoverageComplete&&row.dynamicSamples.every(s=>s.expected);
}

async function runCase(app,trial=0,settleMs=0){
  const row={app,pass:false,status:'incomplete',...(trial?{trial,artifactMode:activeDiagnostics?'diagnostic':'original',candidateSha256:receipt.executableSha256,...(startupStudy?{settleMs}:{})}:{})};report.cases.push(row);
  records=[];frames=[];evidenceCounts=[];rawSecond=null;forbiddenDispatches=0;
  stage=app+'-manual-arm';
  const prompt=createPrompt({input:process.stdin,output:process.stdout});
  try{await prompt.question('Press Enter to launch isolated '+app+(trial?' trial '+trial+'/4 ('+row.artifactMode+')':'')+'; then keep its window focused. Escape cancels. ',{signal});}finally{prompt.close();}
  try{
    stage=app+'-launch';const ready=await startGuard(app,trial);check(ready.kind==='ready','provider-launch');
    const end=Date.now()+90000;row.armWait={unowned:0,ownedWithoutFixtureTitle:0};
    while(Date.now()<end&&!signal.aborted){
      const p=await command('arm');
      if(p.kind==='armed'){check(p.fixtureTitle===true&&['windowId','processId','startedAtTicks'].every(k=>/^[1-9]\d*$/.test(p[k])),'arm-identity');identity=p;armed=true;row.fixtureTitleVerified=true;break;}
      check(p.kind==='waiting'&&typeof p.owned==='boolean'&&p.fixtureTitle===false,'arm-reply');row.armWait[p.owned?'ownedWithoutFixtureTitle':'unowned']++;await delay(200,undefined,{signal});
    }
    check(allowed(),'provider-not-foreground');
    await proof();
    if(dynamicStudy){const ack=await fixture.step('stable',0);check(expectedDom('stable',ack),'fixture-initial-dom');await proof();}
    if(startupStudy){
      stage=app+'-startup-wait';
      const settleAt=performance.now();
      // No UIA warmup, no action and no re-arm. Keep the same owned foreground.
      if(settleMs)await delay(settleMs,undefined,{signal});
      await proof();row.settleElapsedMs=performance.now()-settleAt;
    }
    stage=app+'-observe';
    backend=new NativeObservationBackend({receipt,policy,enableTargetedRead:true,targetedMode:'resident',spawnChild:spawnMeasured});
    const facade={requiresObservationEpoch:true,begin:o=>{owner=o;backend.begin(o);},end:o=>backend.end(o),abandonObservation:o=>backend.abandonObservation(o),
      read:async(o,opts)=>{const v=await backend.read(o,opts);if(opts.observation.phase!=='publish')check(!Object.hasOwn(v,'l2Evidence'),'private-evidence-leak');if(opts.observation.phase==='second')rawSecond=v;return v;}};
    control=new ComputerControl({observationBackend:facade,allowed,canStart:allowed,currentTurn:()=>app,
      bridge:async()=>{throw Object.assign(Error('legacy-forbidden'),{safeCode:'legacy-forbidden'});},visionAvailable:()=>false,
      registerEscape:()=>true,unregisterEscape:()=>{},showBorder:async()=>{},hideBorder:async()=>{}});
    await control.begin('Observe isolated synthetic provider fixture',{signal});
    const at=performance.now();let v;
    try{v=await control.execute({action:'observe',vision:false},signal);row.observeMs=performance.now()-at;}
    finally{row.observeAttemptMs=performance.now()-at;}
    check(v.ok===true&&v.readOnly===true&&v.window.windowId===identity.windowId&&control.session.target===null&&
      v.targets.every(t=>!Object.hasOwn(t,'targetId')&&!Object.hasOwn(t,'clickKind'))&&!/l2Evidence|foregroundEpoch|monitorGeneration|callbackLagMs/.test(JSON.stringify(v)),'public-contract');
    await proof();
    check(rawSecond&&Array.isArray(rawSecond.untrustedControls)&&evidenceCounts.length===2&&evidenceCounts.every(n=>n===0),'unexpected-l2-evidence');
    row.l3={controls:rawSecond.untrustedControls.length,truncated:rawSecond.controlsTruncated,
      button:rawSecond.untrustedControls.filter(c=>c.type==='ControlType.Button'&&!Object.hasOwn(c,'surface')).length,
      edit:rawSecond.untrustedControls.filter(c=>c.type==='ControlType.Edit'&&!Object.hasOwn(c,'surface')).length,independentMatches:0,exclusions:[]};
    row.l3Observed=true;
    stage=app+'-inspect';await proof();
    row.inspectAttempts=[];
    let inspected;
    // Allow at most three entirely fresh traversals, only on stale elements.
    // Whole-call errors discard the attempt. Successful bounded structural samples
    // explicitly report lost coverage; no retry can re-arm the foreground.
    for(let attempt=1;attempt<=3;attempt++){
      await proof();
      const started=performance.now();
      inspected=await command(dynamicStudy?'inspect-dynamic':identityStudy?'inspect-identity':'inspect',10000);
      const elapsedMs=performance.now()-started;
      if(inspected.kind==='inspect-error'){
        check(['foreground-before','root-from-handle','root-runtime','root-pid','root-hwnd','root-runtime-id','element-properties','element-pattern','element-runtime','control-view-walk','foreground-after'].includes(inspected.stage)&&['element-not-available','com-error','invalid-operation','access-denied','other'].includes(inspected.error),'inspect-error-contract');
        row.inspectAttempts.push({attempt,elapsedMs,status:'failed',stage:inspected.stage,error:inspected.error});
        await proof();
        if(inspected.error==='element-not-available'&&attempt<3){
          await delay(250*attempt,undefined,{signal});
          continue;
        }
        row.inspectFailure={stage:inspected.stage,error:inspected.error};
        throw Object.assign(Error('provider-inspector-failed'),{safeCode:'provider-inspector-failed'});
      }
      check(inspected.kind==='inspect'&&inspected.rootClass!=='winforms'&&Array.isArray(inspected.items)&&inspected.items.length<=512,'inspect-contract');
      row.inspectAttempts.push({attempt,elapsedMs,status:'collected'});
      await proof();
      break;
    }
    check(Number.isSafeInteger(inspected.staleElements)&&inspected.staleElements>=0&&Number.isSafeInteger(inspected.staleBranches)&&inspected.staleBranches>=0&&
      typeof inspected.traversalComplete==='boolean'&&inspected.traversalComplete===(!inspected.bounded&&inspected.staleElements===0&&inspected.staleBranches===0),'inspect-coverage');
    row.provider={rootClass:inspected.rootClass,rootWindow:inspected.rootWindow,visited:inspected.visited,bounded:inspected.bounded,elapsedMs:inspected.elapsedMs,
      staleElements:inspected.staleElements,staleBranches:inspected.staleBranches,traversalComplete:inspected.traversalComplete,
      counts:{button:0,edit:0,nested:0,samePid:0,nativeHandle:0,automationId:0,pattern:0,password:0}};
    for(const i of inspected.items){const n=row.provider.counts;n[i.type==='ControlType.Button'?'button':'edit']++;if(i.depth>1)n.nested++;if(i.samePid)n.samePid++;if(i.nativeHandle)n.nativeHandle++;if(i.automationIdPresent)n.automationId++;if(i.supported)n.pattern++;if(i.password)n.password++;}

    for(const type of ['ControlType.Button','ControlType.Edit']){
      const selected=rawSecond.untrustedControls.filter(c=>c.type===type&&!Object.hasOwn(c,'surface'));
      row.l3[type.endsWith('Button')?'button':'edit']=selected.length;
      const matched=selected.filter(c=>inspected.items.filter(i=>i.runtime===c.id&&i.type===type).length===1);
      row.l3.independentMatches+=matched.length;
      if(!selected.length){row.l3.exclusions.push({type,status:'no-selected-target'});continue;}
      // Use independently matched element if available, otherwise selected L3
      // element solely to verify unsupported; record the missing coverage.
      const target=matched[0]??selected[0];const inspector=inspected.items.find(i=>i.runtime===target.id&&i.type===type);
      const item={type,independentMatch:matched.length>0,depth:inspector?.depth??null,samePid:inspector?.samePid??null,
        nativeHandle:inspector?.nativeHandle??null,automationIdPresent:inspector?.automationIdPresent??null,pattern:inspector?.supported??null};
      try{await backend.bindTarget(owner,target.id,{signal,stillAllowed:allowed});item.status='unexpected-match';}
      catch(e){item.status=code(e);}
      row.l3.exclusions.push(item);
      check(item.status==='OBSERVATION_L2_UNSUPPORTED','unsupported-contract');
    }
    await proof();
    if(identityStudy){stage=app+'-identity-study';await collectStudy(row,inspected);}
    if(dynamicStudy){stage=app+'-dynamic-study';await collectDynamic(row,inspected);}
    row.status='collected';
    row.sampleCoverage=row.l3.exclusions.some(x=>x.independentMatch===true)&&row.l3.exclusions.every(x=>x.status==='no-selected-target'||(x.independentMatch===true&&x.status==='OBSERVATION_L2_UNSUPPORTED'));
  }catch(e){row.failedStage=stage;row.reason=e.safeCode??(signal.aborted?'cancelled':'provider-stage-failed');row.errorCode=code(e);if(signal.aborted)row.abortReason=report.firstAbort?.reason??'unknown';}
  finally{
    try{await endControl();}catch{row.backendCleanupFailed=true;}
    row.workers=records;row.proofs=frames.length;row.evidenceCounts=evidenceCounts;row.forbiddenDispatches=forbiddenDispatches;
    row.protocolComplete=!signal.aborted&&forbiddenDispatches===0&&records.length===2&&records.every(r=>r.closed&&r.exitCode===0&&r.requests===r.replies)&&
      records.find(r=>r.kind==='metadata')?.requests===5&&records.find(r=>r.kind==='l3')?.requests===2&&frames.length===5&&
      frames.every(f=>f.generation===frames[0].generation&&f.epoch===frames[0].epoch);
    await stopGuard(row);
    row.pass=row.status==='collected'&&row.fixtureTitleVerified===true&&row.provider.rootWindow===true&&row.l3.independentMatches>0&&row.sampleCoverage===true&&
      (!identityStudy||row.identityStudyComplete===true)&&(!dynamicStudy||row.dynamicStudyComplete===true)&&row.protocolComplete&&row.jobEmpty===true&&row.guardClosed&&row.guardExit===0&&!row.backendCleanupFailed;
    console.log(app+' '+(row.pass?'PASS':row.reason??'FINDING'));
    writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage,completed:report.cases.length,total:reliabilityStudy?4:requestedProvider==='all'?2:1})+'\n');
  }
}
try{
  const folder=path.join(root,'.runtime','ad1-provider');mkdirSync(folder,{recursive:true});mkdirSync(path.join(root,'.runtime','tmp'),{recursive:true});
  const {csc,references}=observationCompiler();exe=path.join(folder,'AD1ProviderGuard.exe');
  const at=performance.now();
  const builds=Promise.allSettled([
    exec(process.execPath,['--input-type=module','-e','import {ensureDesktopActions} from "./integrations/desktop-actions/provision.mjs"; ensureDesktopActions(process.argv[1]);',root],{cwd:root,windowsHide:true,timeout:30000,maxBuffer:65536}),
    exec(csc,['/nologo','/target:exe','/platform:x64','/optimize+',...references,'/out:'+exe,path.join(root,'tools/verify/native/AD1ProviderGuard.cs')],{windowsHide:true,timeout:20000,maxBuffer:65536})
  ]);
  let candidateError=false;try{receipt=buildResidentObservation(root,path.join(folder,'candidate'));}catch{candidateError=true;}
  const results=await builds;report.buildMs=performance.now()-at;report.buildResults={candidate:!candidateError,stock:results[0].status,guard:results[1].status};
  check(!candidateError&&results.every(r=>r.status==='fulfilled'),'parallel-build-failed');
  const original=receipt;let diagnostic=null;
  if(l3Diagnostics||reliabilityStudy)report.originalCandidateSha256=original.executableSha256;
  if(l3Diagnostics||(reliabilityStudy&&!originalStartupStudy)){const diagAt=performance.now();diagnostic=await diagnosticReceipt(original,csc,references);report.diagnosticBuildMs=performance.now()-diagAt;report.diagnosticCandidateSha256=diagnostic.executableSha256;}
  if(l3Diagnostics)receipt=diagnostic;
  report.candidateSha256=receipt.executableSha256;
  mkdirSync('C:\\AD1\\fixture\\AD1-Synthetic-Workspace',{recursive:true});mkdirSync('C:\\AD1\\code-profile\\User',{recursive:true});
  writeFileSync('C:\\AD1\\fixture\\index.html','<!doctype html><meta charset="utf-8"><title>AD1 Synthetic Provider</title><h1>AD1 Synthetic Provider</h1><button id="sample-button">Fixture button</button><label>Fixture input <input id="sample-input" value="synthetic"></label><label>Read only <input readonly value="synthetic"></label><label>Secret fixture <input type="password" value="dummy"></label>');
  writeFileSync('C:\\AD1\\fixture\\AD1-Synthetic-Workspace\\fixture.txt','Synthetic workspace only.\n');
  writeFileSync('C:\\AD1\\code-profile\\User\\settings.json',JSON.stringify({'telemetry.telemetryLevel':'off','update.mode':'none','workbench.startupEditor':'none','editor.accessibilitySupport':'on','extensions.autoUpdate':false}));
  escape=new NativeEscapeStop({root,durationMs:600000});
  check(await escape.start({onEscape:()=>fail('escape'),onFailure:()=>fail('escape-watcher')}),'escape-arm');
  if(dynamicStudy){stage='fixture-loopback';fixture=await startFixtureServer();}
  const selectedProviders=requestedProvider==='all'?['edge','code']:[requestedProvider];
  if(reliabilityStudy){
    // Predeclared balanced order. Each trial has a fresh guest-local profile,
    // a separate job and backend owner. No retry within a failed observation.
    const plan=originalStartupStudy?['original','original','original','original']:startupStudy?['diagnostic','diagnostic','diagnostic','diagnostic']:['original','diagnostic','diagnostic','original'];
    const waits=originalStartupStudy?[1000,3000,3000,1000]:startupStudy?[0,3000,3000,0]:[0,0,0,0];
    for(const [index,mode] of plan.entries()){
      if(signal.aborted)break;
      const trial=index+1;
      const profile='C:\\AD1\\code-profile-'+trial;
      check(!existsSync(profile),'trial-profile-already-exists');
      mkdirSync(path.join(profile,'User'),{recursive:true});
      writeFileSync(path.join(profile,'User','settings.json'),readFileSync('C:\\AD1\\code-profile\\User\\settings.json'));
      activeDiagnostics=mode==='diagnostic';receipt=activeDiagnostics?diagnostic:original;
      await runCase('code',trial,waits[index]);
      const last=report.cases.at(-1);
      if(last.jobEmpty!==true||last.guardClosed!==true||last.guardExit!==0||last.backendCleanupFailed||last.forbiddenDispatches!==0||
        !last.workers?.every(w=>w.closed)){report.cleanupFailed=true;break;}
    }
    if(startupStudy)report.startupSummary=[originalStartupStudy?1000:0,3000].map(settleMs=>{
      const cases=report.cases.filter(c=>c.settleMs===settleMs);
      return {settleMs,planned:2,attempted:cases.length,l3Successes:cases.filter(c=>c.l3Observed===true&&c.protocolComplete===true).length,identityPasses:cases.filter(c=>c.identityStudyComplete===true).length,strictPasses:cases.filter(c=>c.pass===true).length};
    });
    else report.reliabilitySummary=['original','diagnostic'].map(artifactMode=>{
      const cases=report.cases.filter(c=>c.artifactMode===artifactMode);
      return {artifactMode,planned:2,attempted:cases.length,l3Successes:cases.filter(c=>c.l3Observed===true&&c.protocolComplete===true).length,
        identityPasses:cases.filter(c=>c.identityStudyComplete===true).length,strictPasses:cases.filter(c=>c.pass===true).length};
    });
  }else for(const app of selectedProviders){if(signal.aborted)break;await runCase(app);}
  report.status=report.cases.length===(reliabilityStudy?4:selectedProviders.length)&&report.cases.every(c=>c.pass)&&!report.cleanupFailed?'pass':signal.aborted||report.cleanupFailed?'incomplete':'completed-with-findings';
}catch(e){report.failedStage=stage;report.reason=e.safeCode??(signal.aborted?'cancelled':'stage-failed');}
finally{
  try{await endControl();}catch{report.status='incomplete';}
  if(guard){const cleanup={};await stopGuard(cleanup);report.finalCleanup=cleanup;}
  try{escape?.stop();}catch{report.status='incomplete';}
  if(fixtureServer){fixtureServer.closeAllConnections();await new Promise(resolve=>fixtureServer.close(resolve));}
  process.exitCode=report.status==='pass'?0:report.status==='completed-with-findings'?2:1;
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status})+'\n');
  console.log('Report: '+report.status);
}
