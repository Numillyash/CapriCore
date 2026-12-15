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
const scope='actual Edge and VS Code L3; independent bounded provider structure and current L2 exclusion; synthetic content only';
const stringKeys=new Set('sourceCommit sha256 candidateSha256 originalCandidateSha256 diagnosticCandidateSha256 artifactMode environment scope status app name executable version sub kind type stage reason error errorCode abortReason rootClass errorType failedStage requestedProvider operation classification finding sampleRole'.split(' '));
const numericKeys=new Set('schema elapsedMs exitCode archiveMs nodeCopyMs appStageMs archiveBytes applicationCopy extract archiveCopy unowned ownedWithoutFixtureTitle visited button edit nested samePid nativeHandle automationId pattern password observeMs controls independentMatches depth requests replies proofs forbiddenDispatches guardExit buildMs completed total attempt staleElements staleBranches selected stable missing ambiguous changed uncovered duplicateRuntimeIds diagnosticBuildMs trial observeAttemptMs scanUncovered baselineAbsent baselineNotSampled baselineTypeMismatch planned attempted l3Successes identityPasses strictPasses publicationProtocol settleMs settleElapsedMs fixtureCount originalCount dynamicMethodology identityRepeatCount identityRepeatPasses'.split(' '));
const boolKeys=new Set('pass fixtureTitleVerified rootWindow bounded truncated independentMatch samePid nativeHandle automationIdPresent pattern closed protocolComplete jobEmpty guardClosed candidate backendCleanupFailed cleanupFailed traversalComplete l3Observed sampleCoverage identityStudy identityStudyComplete sameRoot l3Diagnostics diagnosticRejected reliabilityStudy startupStudy originalStartupStudy dynamicStudy dynamicBaseline dynamicStudyComplete domConfirmed identitySame geometryChanged structureCorrect projectedMatch expected baselineConfirmed dynamicCoverageComplete replacementInPlace nameChanged runtimeRetained'.split(' '));
const objectKeys=new Set('timingsMs apps cases armWait provider counts l3 exclusions workers evidenceCounts buildResults firstAbort inspectFailure inspectAttempts identitySamples finalCleanup l3Failure reliabilitySummary startupSummary dynamicSamples'.split(' '));
const buildKeys=new Set(['stock','guard']);
const statuses=new Set(['running','finished','failed','incomplete','completed-with-findings','pass','collected','no-selected-target','unexpected-match']);
function validate(value,key='',depth=0){
  assert(depth<=12,'report nesting');
  if(value===null){assert(['exitCode','guardExit','depth','samePid','nativeHandle','automationIdPresent','pattern','reason'].includes(key),'unexpected null');return;}
  if(Array.isArray(value)){
    assert(['apps','cases','exclusions','workers','evidenceCounts','inspectAttempts','identitySamples','reliabilitySummary','startupSummary','dynamicSamples'].includes(key)&&value.length<=512,'array schema');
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

function casePlanMatches(r,host,selected){
  if((r.reliabilityStudy??false)!==(host.reliabilityStudy??false)||(r.startupStudy??false)!==(host.startupStudy??false)||(r.originalStartupStudy??false)!==(host.originalStartupStudy??false)||(r.dynamicStudy??false)!==(host.dynamicStudy??false)||!Array.isArray(r.cases))return false;
  if(r.startupStudy&&!r.reliabilityStudy||r.originalStartupStudy&&!r.startupStudy)return false;
  if((r.dynamicMethodology??0)!==(host.dynamicMethodology??0)||![0,2].includes(r.dynamicMethodology??0)||r.dynamicMethodology===2&&!r.dynamicStudy)return false;
  if(r.dynamicStudy&&(selected.length!==1||selected[0]!=='edge'||!r.identityStudy||r.reliabilityStudy||r.l3Diagnostics))return false;
  if(!r.reliabilityStudy)return r.cases.length<=selected.length&&r.cases.every(c=>selected.includes(c.app))&&new Set(r.cases.map(c=>c.app)).size===r.cases.length;
  if(selected.length!==1||selected[0]!=='code'||r.identityStudy!==true||r.l3Diagnostics!==false||r.cases.length>4)return false;
  const plan=r.originalStartupStudy?['original','original','original','original']:r.startupStudy?['diagnostic','diagnostic','diagnostic','diagnostic']:['original','diagnostic','diagnostic','original'];
  const waits=r.originalStartupStudy?[1000,3000,3000,1000]:[0,3000,3000,0];
  return r.cases.every((c,i)=>c.app==='code'&&c.trial===i+1&&c.artifactMode===plan[i]&&(!r.startupStudy||c.settleMs===waits[i])&&
    hash64.test(c.candidateSha256??'')&&c.candidateSha256===(c.artifactMode==='original'?r.originalCandidateSha256:r.diagnosticCandidateSha256));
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

function dynamicV2Pass(c){
  const operations=['stable','move','rename','duplicate','reparent','replace','remove'];
  if(c.dynamicCoverageComplete!==true||c.dynamicStudyComplete!==true||c.dynamicSamples?.length!==operations.length||
     c.identityRepeatCount!==2||c.identityRepeatPasses!==2||c.identitySamples?.length!==3||
     c.identitySamples[0].sampleRole!=='baseline'||!c.identitySamples.slice(1).every(s=>s.sampleRole==='repeat'))return false;
  return c.dynamicSamples.every((s,i)=>{
    if(s.operation!==operations[i]||s.expected!==true||s.domConfirmed!==true||s.baselineConfirmed!==true||
       s.structureCorrect!==true||s.traversalComplete!==true||s.finding!=='none')return false;
    switch(s.operation){
      case 'stable':return s.classification==='match'&&s.geometryChanged===false&&s.nameChanged===false;
      case 'move':return s.classification==='match'&&s.geometryChanged===true&&s.nameChanged===false;
      case 'rename':return s.classification==='match'&&s.nameChanged===true;
      case 'duplicate':return s.classification==='ambiguous';
      case 'reparent':return ['mismatch','absent'].includes(s.classification);
      case 'replace':return s.replacementInPlace===true&&['mismatch','absent'].includes(s.classification);
      case 'remove':return s.classification==='absent'&&s.originalCount===0&&s.runtimeRetained===false;
      default:return false;
    }
  });
}

function collect(dir,expected){
  const data={};
  for(const name of files)if(existsSync(path.join(dir,name)))data[name]=readSafe(dir,name);
  const host=data['host-setup.json']?.value,b=data['bootstrap.json']?.value,r=data['report.json']?.value,p=data['progress.json']?.value;
  const requested=host?.requestedProvider??'all',selected=requested==='all'?['edge','code']:[requested];
  assert(['all','edge','code'].includes(requested)&&host?.sourceCommit===expected&&Array.isArray(host.apps)&&host.apps.length===selected.length&&
    selected.every(app=>host.apps.filter(x=>x.name===app).length===1),'host provenance');
  assert(b&&['finished','failed'].includes(b.status)&&Number.isInteger(b.exitCode)&&b.exitCode>=0&&b.exitCode<=2,'terminal bootstrap');
  if(b.status==='finished'){
    assert(r?.sourceCommit===expected&&r.schema===1&&r.scope===scope&&r.environment==='windows-sandbox'&&
      (r.requestedProvider??'all')===requested&&(r.identityStudy??false)===(host.identityStudy??false)&&(r.l3Diagnostics??false)===(host.l3Diagnostics??false)&&casePlanMatches(r,host,selected),'report provenance');
    if(r.status==='pass')assert(r.cases.length===(r.reliabilityStudy?4:selected.length)&&r.cases.every(c=>c.pass===true&&(!r.identityStudy||c.identityStudyComplete===true)&&(!r.dynamicStudy||(r.dynamicMethodology===2?dynamicV2Pass(c):c.dynamicStudyComplete===true&&c.dynamicSamples?.length===7&&c.dynamicSamples.every((s,i)=>s.expected===true&&s.domConfirmed===true&&s.operation===['stable','move','rename','duplicate','reparent','replace','remove'][i])))),'pass coverage');
    assert(p?.stage==='finished'&&p.status===r.status&&({pass:0,incomplete:1,'completed-with-findings':2})[r.status]===b.exitCode,'terminal agreement');
  }else{
    assert(b.exitCode===1,'bootstrap failure');
    if(r)assert(r.sourceCommit===expected&&r.scope===scope,'partial report provenance');
  }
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
  assert(path.basename(dir)==='output'&&/^provider-[0-9a-f]{32}$/u.test(run),'provider run path');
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
  const folder='ad1/providers/'+run;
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
    git(tmp,['-c','user.name=CapriCore AD1 Reports','-c','user.email=capricore-ad1-reports@users.noreply.github.com','-c','commit.gpgsign=false','commit','-q','-m','AD1 provider report '+run]);
    git(tmp,['push','origin','HEAD:'+ref]);
    console.log('Published: '+remote.replace(/\.git$/u,'')+'/tree/'+branch+'/'+folder);
  }finally{rmSync(tmp,{recursive:true,force:true});}
}
if(process.argv[2]==='--self-test'){
  validate({schema:1,scope,status:'incomplete',cases:[{app:'edge',pass:false,workers:[{kind:'metadata',exitCode:null}],inspectFailure:{stage:'root-hwnd',error:'invalid-operation'}}]});
  for(const v of [{rawPayload:'secret'},{reason:'C:\\Users\\someone'},{sourceCommit:'wrong'},{status:'anything'}])assert.throws(()=>validate(v));
  let markerChecks=0;
  assert.equal(terminalReadable(1,()=>{throw Error('legacy marker probe');}),true);
  assert.equal(terminalReadable(2,()=>{markerChecks++;return false;}),false);
  assert.equal(terminalReadable(2,()=>{markerChecks++;return true;}),true);
  assert.equal(markerChecks,2);
  assert.throws(()=>terminalReadable(3,()=>true));
  validate({publicationProtocol:2});
  console.log('Publisher schema and publication gate self-test PASS');
}else main().catch(e=>{console.error('AD1 publish failed: '+e.message);process.exitCode=1;});
