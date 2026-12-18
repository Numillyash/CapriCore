// SPDX-License-Identifier: GPL-3.0-only
// Host-only publisher. No guest credentials or source-worktree changes.
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import {readFileSync,writeFileSync,existsSync,mkdirSync,mkdtempSync,rmSync,lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

const branch='reports/ad1',remote='https://github.com/Numillyash/CapriCore.git';
const ref='refs/heads/'+branch;
const files=['host-setup.json','bootstrap.json','progress.json','report.json'];
const sha=b=>createHash('sha256').update(b).digest('hex');
const hash40=/^[a-f0-9]{40}$/u,hash64=/^[a-f0-9]{64}$/u;
const token=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/u;
const scope='paired application observation replay; actual production selector; synthetic Edge and Code; no input or model';
const stringKeys=new Set('sourceCommit sha256 candidateSha256 originalCandidateSha256 diagnosticCandidateSha256 artifactMode environment scope status app name executable version sub kind type stage reason error errorCode abortReason rootClass errorType failedStage requestedProvider operation classification finding sampleRole mode'.split(' '));
const numericKeys=new Set('schema elapsedMs exitCode archiveMs nodeCopyMs appStageMs archiveBytes applicationCopy extract archiveCopy unowned ownedWithoutFixtureTitle visited button edit nested samePid nativeHandle automationId pattern password observeMs controls independentMatches depth requests replies proofs forbiddenDispatches guardExit buildMs completed total attempt staleElements staleBranches selected stable missing ambiguous changed uncovered duplicateRuntimeIds diagnosticBuildMs trial observeAttemptMs scanUncovered baselineAbsent baselineNotSampled baselineTypeMismatch planned attempted l3Successes identityPasses strictPasses publicationProtocol settleMs settleElapsedMs fixtureCount originalCount dynamicMethodology identityRepeatCount identityRepeatPasses selectionMs inspectMs bridgeCalls adapterCalls visionCalls escapeExit ground lifetimeMs'.split(' '));
const boolKeys=new Set('pass fixtureTitleVerified rootWindow bounded truncated independentMatch samePid nativeHandle automationIdPresent pattern closed protocolComplete jobEmpty guardClosed candidate backendCleanupFailed cleanupFailed traversalComplete l3Observed sampleCoverage identityStudy identityStudyComplete sameRoot l3Diagnostics diagnosticRejected reliabilityStudy startupStudy originalStartupStudy dynamicStudy dynamicBaseline dynamicStudyComplete domConfirmed identitySame geometryChanged structureCorrect projectedMatch expected baselineConfirmed dynamicCoverageComplete replacementInPlace nameChanged runtimeRetained escapeClosed closureConfirmed titleConfirmed inspectorComplete confirmed'.split(' '));
const objectKeys=new Set('timingsMs apps cases armWait provider counts l3 exclusions workers evidenceCounts buildResults firstAbort inspectFailure inspectAttempts identitySamples finalCleanup l3Failure reliabilitySummary startupSummary dynamicSamples phases observations button edit'.split(' '));
const buildKeys=new Set(['stock','guard']);
const statuses=new Set(['running','finished','failed','incomplete','completed-with-findings','pass','collected','no-selected-target','unexpected-match']);
function validate(value,key='',depth=0){
  assert(depth<=12,'report nesting');
  if(value===null){assert(['exitCode','escapeExit','guardExit','depth','samePid','nativeHandle','automationIdPresent','pattern','reason'].includes(key),'unexpected null');return;}
  if(Array.isArray(value)){
    assert(['apps','cases','exclusions','workers','evidenceCounts','inspectAttempts','identitySamples','reliabilitySummary','startupSummary','dynamicSamples','phases','observations'].includes(key)&&value.length<=512,'array schema');
    for(const v of value){if(key==='evidenceCounts'){assert(Number.isSafeInteger(v)&&v>=0&&v<=16,'evidence count');}else{assert(v&&typeof v==='object'&&!Array.isArray(v),'array item');validate(v,'',depth+1);}}
    return;
  }
  if(typeof value==='object'){
    assert(key===''||objectKeys.has(key),'object schema');
    for(const [k,v] of Object.entries(value)){
      assert(stringKeys.has(k)||numericKeys.has(k)||boolKeys.has(k)||objectKeys.has(k)||buildKeys.has(k),'unexpected report field');
      validate(v,k,depth+1);
    }
    return;
  }
  if(typeof value==='boolean'){assert(boolKeys.has(key),'boolean schema');return;}
  if(typeof value==='number'){assert(numericKeys.has(key)&&Number.isFinite(value)&&Math.abs(value)<=1e12,'number schema');return;}
  assert(typeof value==='string'&&(stringKeys.has(key)||buildKeys.has(key)),'string schema');
  if(key==='scope'){assert(value===scope,'scope');return;}
  if(key==='classification'){assert(['match','mismatch','ambiguous','absent','incomplete','stale','provider-error'].includes(value),'classification');return;}
  if(key==='finding'){assert(['none','coverage','baseline-coverage','dom-ground-truth','incomplete','stale','provider-error','false-match','retained-runtime','unexpected-projection'].includes(value),'finding');return;}
  if(key==='sampleRole'){assert(['baseline','repeat'].includes(value),'sample role');return;}
  if(key==='operation'){assert(['stable','move','rename','duplicate','reparent','replace','remove'].includes(value),'fixture operation');return;}
  if(key==='artifactMode'){assert(['original','diagnostic'].includes(value),'artifact mode');return;}
  if(key==='requestedProvider'){assert(['all','edge','code'].includes(value),'provider scope');return;}
  if(key==='sourceCommit'){assert(hash40.test(value),'source hash');return;}
  if(key==='sha256'||key==='candidateSha256'||key==='originalCandidateSha256'||key==='diagnosticCandidateSha256'){assert(hash64.test(value),'file hash');return;}
  if(key==='status'){assert(statuses.has(value)||/^OBSERVATION_[A-Z0-9_]{1,60}$/u.test(value),'status');return;}
  if(key==='errorType'&&value==='')return;
  assert(token.test(value),'redacted string schema');
}
function readSafe(dir,name){
  const file=path.join(dir,name),stat=lstatSync(file);
  assert(stat.isFile()&&!stat.isSymbolicLink()&&stat.size>0&&stat.size<=1024*1024,'report file bounds');
  const bytes=readFileSync(file),value=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u,''));
  validate(value);return {bytes,value};
}

function terminalReadable(protocol,hasReadyDirectory){
  assert(protocol===1||protocol===2,'unsupported publication protocol');
  return protocol===1||hasReadyDirectory();
}
function readyDirectory(dir){
  const marker=path.join(dir,'publication-ready');
  if(!existsSync(marker))return false;
  const stat=lstatSync(marker);
  assert(stat.isDirectory()&&!stat.isSymbolicLink(),'invalid publication-ready marker');
  return true;
}

function phasePass(x,mode){
  const resident=mode==='resident-read-only',w=x.workers??[];
  const count=k=>w.filter(a=>a.kind===k).length,requests=k=>w.filter(a=>a.kind===k).reduce((s,a)=>s+a.requests,0);
  return x.mode===mode&&x.pass===true&&x.protocolComplete===true&&x.closureConfirmed===true&&x.escapeClosed===true&&x.visionCalls===0&&x.forbiddenDispatches===0&&
    x.observations?.length===2&&x.observations.every(o=>o.titleConfirmed===true&&o.inspectorComplete===true&&o.truncated===false&&[o.button,o.edit].every(t=>t?.confirmed===true&&t.independentMatches>0&&t.selected>=t.independentMatches&&t.ground>=t.independentMatches))&&
    w.every(a=>a.closed===true&&a.exitCode===0&&a.requests===a.replies)&&
    (resident?w.length===2&&count('metadata')===1&&count('l3')===1&&requests('metadata')===10&&requests('l3')===4&&x.bridgeCalls===0&&x.adapterCalls===0&&hash64.test(x.candidateSha256??''):
      w.length===4&&count('legacy')===4&&w.every(a=>a.requests===1)&&x.bridgeCalls===4&&x.adapterCalls===2);
}
function casePass(c){
  const modes=c.app==='edge'?['legacy','resident-read-only']:['resident-read-only','legacy'];
  return c.pass===true&&c.fixtureTitleVerified===true&&c.jobEmpty===true&&c.guardClosed===true&&c.guardExit===0&&c.settleElapsedMs>=3000&&c.phases?.length===2&&c.phases.every((x,i)=>phasePass(x,modes[i]));
}
function collect(dir,expected){
  const data={};for(const name of files)if(existsSync(path.join(dir,name)))data[name]=readSafe(dir,name);
  const h=data['host-setup.json']?.value,b=data['bootstrap.json']?.value,r=data['report.json']?.value,p=data['progress.json']?.value;
  const selected=h?.requestedProvider==='all'?['edge','code']:[h?.requestedProvider];
  assert(h?.sourceCommit===expected&&h.publicationProtocol===2&&selected.every(x=>['edge','code'].includes(x))&&h.apps?.length===selected.length&&selected.every(x=>h.apps.filter(a=>a.name===x).length===1),'host provenance');
  assert(b&&['finished','failed'].includes(b.status)&&[0,1,2].includes(b.exitCode),'terminal bootstrap');
  if(b.status==='finished'&&r){
    assert(r.sourceCommit===expected&&r.schema===1&&r.scope===scope&&r.environment==='windows-sandbox'&&r.requestedProvider===h.requestedProvider&&Array.isArray(r.cases)&&r.cases.length<=selected.length&&r.cases.every((c,i)=>c.app===selected[i]),'report provenance');
    if(r.status==='pass')assert(r.cases.length===selected.length&&r.cases.every(casePass)&&!r.cleanupFailed,'pass coverage');
    assert(p?.stage==='finished'&&p.status===r.status&&({pass:0,incomplete:1,'completed-with-findings':2})[r.status]===b.exitCode,'terminal agreement');
  }else if(b.status==='finished'){assert(b.exitCode===1&&!p,'runner failed before report');}
  else {assert(b.exitCode===1,'bootstrap failure');if(r)assert(r.sourceCommit===expected&&r.scope===scope,'partial provenance');}
  return data;
}
function git(cwd,args,{allow=[0]}={}){
  const result=spawnSync('git',['-C',cwd,...args],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:1024*1024,
    env:{...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'Never'}});
  if(result.error||!allow.includes(result.status))throw Error('git '+args[0]+' failed (exit '+String(result.status)+'); check host authentication and network');
  return result;
}
async function main(){
  assert(process.platform==='win32'&&process.env.CAPRI_AD1_SANDBOX!=='1','host only');
  const [dirArg,expected,secondsArg='900']=process.argv.slice(2);
  assert(dirArg&&hash40.test(expected??''),'usage: publisher output-directory source-commit [timeout-seconds]');
  const seconds=Number(secondsArg);assert(Number.isInteger(seconds)&&seconds>=1&&seconds<=3600,'timeout');
  const dir=path.resolve(dirArg),run=path.basename(path.dirname(dir));
  assert(path.basename(dir)==='output'&&/^replay-[0-9a-f]{32}$/u.test(run),'provider run path');
  assert(lstatSync(dir).isDirectory()&&!lstatSync(dir).isSymbolicLink(),'output directory');
  // Host setup is immutable and written before the guest starts.
  const setup=readSafe(dir,'host-setup.json').value;
  assert(setup.sourceCommit===expected,'host provenance');
  const protocol=setup.publicationProtocol??1;
  assert(protocol===1||protocol===2,'unsupported publication protocol');
  const deadline=Date.now()+seconds*1000;
  let data,terminalSeenAt=null;
  for(;;){
    try{
      if(!terminalReadable(protocol,()=>readyDirectory(dir))){
        if(Date.now()>=deadline)throw Error('publication-ready timeout');
      }else{
      if(protocol===2)terminalSeenAt??=Date.now();
      const b=readSafe(dir,'bootstrap.json').value;
      if(protocol===2)assert(['finished','failed'].includes(b.status),'nonterminal ready marker');
      if(['finished','failed'].includes(b.status)){
        terminalSeenAt??=Date.now();
        // Terminal marker is written last by the guest. Verify stable bytes.
        const first=collect(dir,expected);await delay(400);
        const second=collect(dir,expected);
        assert(Object.keys(first).join()===Object.keys(second).join()&&Object.keys(first).every(n=>sha(first[n].bytes)===sha(second[n].bytes)),'report changed after completion');
        data=second;break;
      }
      }
    }catch(e){if(Date.now()>=deadline||(terminalSeenAt!==null&&Date.now()-terminalSeenAt>=5000))throw Error('terminal report missing, inconsistent or rejected by redaction schema');}
    if(Date.now()>=deadline)throw Error('terminal report timeout; no upload');
    await delay(1000);
  }
  const folder='ad1/replay/'+run;
  const manifest={schema:1,sourceCommit:expected,run,files:Object.fromEntries(Object.entries(data).map(([name,v])=>[name,{bytes:v.bytes.length,sha256:sha(v.bytes)}]))};
  const manifestBytes=Buffer.from(JSON.stringify(manifest,null,2)+'\n');
  const tmp=mkdtempSync(path.join(os.tmpdir(),'capri-ad1-publish-'));
  try{
    git(tmp,['init','-q']);
    git(tmp,['config','--local','core.autocrlf','false']);
    git(tmp,['config','--local','core.safecrlf','false']);
    git(tmp,['remote','add','origin',remote]);
    // Never use or modify the source checkout or push its branch.
    const exists=git(tmp,['ls-remote','--exit-code','--heads','origin',ref],{allow:[0,2]}).status===0;
    if(exists){git(tmp,['fetch','--depth=1','origin',ref]);git(tmp,['checkout','-q','-B',branch,'FETCH_HEAD']);}
    else git(tmp,['symbolic-ref','HEAD',ref]);
    const dest=path.join(tmp,...folder.split('/'));
    const payload={...Object.fromEntries(Object.entries(data).map(([n,v])=>[n,v.bytes])),'manifest.json':manifestBytes};
    if(existsSync(dest)){
      assert(Object.entries(payload).every(([n,b])=>existsSync(path.join(dest,n))&&sha(readFileSync(path.join(dest,n)))===sha(b)),'run id already exists with different content');
      console.log('Already published: '+remote.replace(/\.git$/u,'')+'/tree/'+branch+'/'+folder);return;
    }
    mkdirSync(dest,{recursive:true});
    for(const [n,b] of Object.entries(payload))writeFileSync(path.join(dest,n),b,{flag:'wx'});
    // Hash the unfiltered file and compare to the staged Git blob before
    // publishing; even global attributes/filters cannot silently alter bytes.
    git(tmp,['add','--',folder]);
    for(const n of Object.keys(payload)){
      const rel=folder+'/'+n;
      const raw=git(tmp,['hash-object','--no-filters','--',rel]).stdout.trim();
      const indexed=git(tmp,['rev-parse',':'+rel]).stdout.trim();
      assert(raw===indexed,'Git filters changed report bytes');
    }
    git(tmp,['-c','user.name=CapriCore AD1 Reports','-c','user.email=capricore-ad1-reports@users.noreply.github.com','-c','commit.gpgsign=false','commit','-q','-m','AD1 replay report '+run]);
    git(tmp,['push','origin','HEAD:'+ref]);
    console.log('Published: '+remote.replace(/\.git$/u,'')+'/tree/'+branch+'/'+folder);
  }finally{rmSync(tmp,{recursive:true,force:true});}
}
if(process.argv[2]==='--self-test'){
  const t={selected:1,independentMatches:1,ground:1,confirmed:true},o={observeMs:400,inspectMs:800,titleConfirmed:true,inspectorComplete:true,truncated:false,controls:20,button:t,edit:t};
  const x={mode:'resident-read-only',pass:true,protocolComplete:true,closureConfirmed:true,escapeClosed:true,escapeExit:null,visionCalls:0,bridgeCalls:0,adapterCalls:0,forbiddenDispatches:0,candidateSha256:'a'.repeat(64),observations:[o,o],workers:[{kind:'metadata',requests:10,replies:10,closed:true,exitCode:0},{kind:'l3',requests:4,replies:4,closed:true,exitCode:0}]};
  validate({schema:1,scope,status:'incomplete',cases:[{app:'edge',phases:[x]}]});
  assert(phasePass(x,'resident-read-only'));assert(!phasePass({...x,bridgeCalls:1},'resident-read-only'));assert(!phasePass({...x,observations:[o,{...o,inspectorComplete:false}]},'resident-read-only'));
  for(const v of [{rawPayload:'secret'},{reason:'C:\\Users\\someone'},{sourceCommit:'wrong'}])assert.throws(()=>validate(v));
  console.log('Replay publisher self-test PASS');
}else main().catch(e=>{console.error('AD1 publish failed: '+e.message);process.exitCode=1;});
