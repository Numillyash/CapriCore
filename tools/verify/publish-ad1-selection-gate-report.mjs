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
const scope='production mode selector and direct ComputerControl injection; native legacy and resident read-only; no input or model';
const strings=new Set('sourceCommit environment scope status stage errorType candidateSha256 name kind denial reason failedStage errorCode stock fixture candidate'.split(' '));
const numbers=new Set('schema archiveMs archiveBytes nodeCopyMs publicationProtocol elapsedMs exitCode archiveCopy extract completed total observeMs bindMs stopMs requests replies lifetimeMs closedSinceAcceptedMs waitMs invalidAtMs retiredAtMs beforeCapAgeMs denialMs recoveryMs fixtureExit escapeExit bridgeCalls visionCalls adapterCalls operatorWaitMs readOnlyDenials observeAttemptMs rejectAfterEscapeMs closeAfterEscapeMs epochAdvance switchMs rejectAfterBoundaryMs closeAfterBoundaryMs selectionMs beginMs invalidModesRejected'.split(' '));
const bools=new Set('fixtureClosed escapeClosed cleanupFailed pass closed protocolComplete closureConfirmed timerRetired capRetired noDispatch overlapDenied oldOwnerDenied noEvidenceDenied oldTokenDenied foreignOwnerDenied newGeneration firstReadComplete escapeDetected observeRejected noPublication sameTurnDenied noRearmDispatch noInputDispatch newOwner publicReadOnly providerTruth secondReadComplete switchConfirmed supervisorDenied modeSelected candidateBuilt idleDenied l2Disabled publicModeCorrect modelOverrideDenied unset explicitLegacy nonWindowsDenied buildFailureDenied'.split(' '));
const objects=new Set('timingsMs buildTimingMs buildResults initial recovery preflight'.split(' '));
const arrays=new Set('phases workers readTimesMs observeTimesMs'.split(' '));
function validate(v,k='',depth=0){
  assert(depth<=10,'depth');
  if(v===null){assert(['exitCode','fixtureExit','escapeExit','invalidAtMs','reason'].includes(k),'null');return;}
  if(Array.isArray(v)){assert(arrays.has(k)&&v.length<=128,'array');for(const x of v){if(k==='readTimesMs'||k==='observeTimesMs')assert(Number.isFinite(x)&&x>=0,'read time');else{assert(x&&typeof x==='object'&&!Array.isArray(x),'row');validate(x,'',depth+1);}}return;}
  if(typeof v==='object'){assert(k===''||objects.has(k),'object');for(const [key,x] of Object.entries(v))validate(x,key,depth+1);return;}
  if(typeof v==='boolean'){assert(bools.has(k),'boolean');return;}
  if(typeof v==='number'){assert((numbers.has(k)||['stock','fixture','candidate'].includes(k))&&Number.isFinite(v)&&Math.abs(v)<=1e12,'number');return;}
  assert(typeof v==='string'&&strings.has(k),'string');
  if(k==='scope')assert(v===scope,'scope');
  else if(k==='sourceCommit')assert(hash40.test(v),'hash');
  else if(k==='candidateSha256')assert(hash64.test(v),'hash');
  else if(k==='errorType'&&v==='')return;
  else assert(token.test(v),'redaction');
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

const plan=['unset','legacy','resident-read-only'];
function phasePass(x,i){
  const resident=i===2,w=x.workers??[];
  const count=k=>w.filter(a=>a.kind===k).length,requests=k=>w.filter(a=>a.kind===k).reduce((s,a)=>s+a.requests,0);
  return x.name===plan[i]&&x.pass===true&&x.closureConfirmed===true&&x.escapeClosed===true&&x.protocolComplete===true&&x.modeSelected===true&&x.candidateBuilt===resident&&
    x.publicModeCorrect===true&&x.modelOverrideDenied===true&&x.providerTruth===true&&x.observeTimesMs?.length===2&&x.visionCalls===0&&w.every(a=>a.closed===true&&a.exitCode===0&&a.requests===a.replies)&&
    (resident?w.length===2&&count('metadata')===1&&count('l3')===1&&requests('metadata')===10&&requests('l3')===4&&x.bridgeCalls===0&&x.adapterCalls===0&&x.idleDenied===true&&x.l2Disabled===true&&x.readOnlyDenials===10&&x.noInputDispatch===true:
      w.length===4&&count('legacy')===4&&w.every(a=>a.requests===1)&&x.bridgeCalls===4&&x.adapterCalls===2);
}
function preflightPass(p){return p?.unset===true&&p.explicitLegacy===true&&p.invalidModesRejected===3&&p.nonWindowsDenied===true&&p.buildFailureDenied===true;}
function collect(dir,expected){
  const data={};for(const name of files)if(existsSync(path.join(dir,name)))data[name]=readSafe(dir,name);
  const h=data['host-setup.json']?.value,b=data['bootstrap.json']?.value,r=data['report.json']?.value,p=data['progress.json']?.value;
  assert(h?.sourceCommit===expected&&h.publicationProtocol===2,'host provenance');
  assert(b&&['finished','failed'].includes(b.status)&&[0,1,2].includes(b.exitCode),'terminal bootstrap');
  if(b.status==='finished'){
    assert(r?.sourceCommit===expected&&r.schema===1&&r.scope===scope&&r.environment==='windows-sandbox'&&Array.isArray(r.phases)&&r.phases.length<=3&&r.phases.every((x,i)=>x.name===plan[i]),'report provenance');
    if(r.status==='pass')assert(r.phases.length===3&&r.phases.every(phasePass)&&preflightPass(r.preflight)&&r.fixtureClosed===true&&r.fixtureExit===0&&!r.cleanupFailed,'pass coverage');
    assert(p?.stage==='finished'&&p.status===r.status&&({pass:0,incomplete:1,'completed-with-findings':2})[r.status]===b.exitCode,'terminal agreement');
  }else{assert(b.exitCode===1,'bootstrap failure');if(r)assert(r.sourceCommit===expected&&r.scope===scope,'partial provenance');}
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
  assert(path.basename(dir)==='output'&&/^selection-gate-[0-9a-f]{32}$/u.test(run),'provider run path');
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
  const folder='ad1/selection/'+run;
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
    git(tmp,['-c','user.name=CapriCore AD1 Reports','-c','user.email=capricore-ad1-reports@users.noreply.github.com','-c','commit.gpgsign=false','commit','-q','-m','AD1 selection report '+run]);
    git(tmp,['push','origin','HEAD:'+ref]);
    console.log('Published: '+remote.replace(/\.git$/u,'')+'/tree/'+branch+'/'+folder);
  }finally{rmSync(tmp,{recursive:true,force:true});}
}
if(process.argv[2]==='--self-test'){
  const x={name:'resident-read-only',pass:true,closureConfirmed:true,escapeClosed:true,protocolComplete:true,modeSelected:true,candidateBuilt:true,
    publicModeCorrect:true,modelOverrideDenied:true,providerTruth:true,observeTimesMs:[100,200],visionCalls:0,adapterCalls:0,bridgeCalls:0,idleDenied:true,l2Disabled:true,readOnlyDenials:10,noInputDispatch:true,
    workers:[{kind:'metadata',requests:10,replies:10,closed:true,exitCode:0},{kind:'l3',requests:4,replies:4,closed:true,exitCode:0}]};
  const preflight={unset:true,explicitLegacy:true,invalidModesRejected:3,nonWindowsDenied:true,buildFailureDenied:true};
  validate({schema:1,scope,status:'incomplete',phases:[x],preflight});
  assert(phasePass(x,2));assert(!phasePass({...x,l2Disabled:false},2));assert(!phasePass({...x,bridgeCalls:1},2));assert(preflightPass(preflight));assert(!preflightPass({...preflight,buildFailureDenied:false}));
  for(const v of [{rawPayload:'secret'},{reason:'C:\\Users\\someone'},{sourceCommit:'wrong'}])assert.throws(()=>validate(v));
  console.log('Selection gate publisher self-test PASS');
}else main().catch(e=>{console.error('AD1 publish failed: '+e.message);process.exitCode=1;});
