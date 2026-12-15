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
const scope='sustained resident L3 resource comparison; default rotation versus extended diagnostic lifetime; no input or model';
const strings=new Set('sourceCommit environment scope status stage errorType candidateSha256 mode kind reason failedStage errorCode stock fixture candidate osRelease node'.split(' '));
const numbers=new Set('schema archiveMs archiveBytes nodeCopyMs publicationProtocol elapsedMs exitCode archiveCopy extract completed total stopMs requests replies lifetimeMs fixtureExit escapeExit samplerExit logicalCpus memoryBytes observes generation privateBytes workingSetBytes peakPrivateBytes firstPrivateBytes lastPrivateBytes cpuMs started accepted planned faults cancelled closed unconfirmed registered complete'.split(' '));
const bools=new Set('fixtureClosed escapeClosed samplerClosed cleanupFailed closed protocolComplete providerTruth memoryStop resourceComplete'.split(' '));
const objects=new Set('timingsMs buildTimingMs buildResults system samplerBuild lifecycle resourceCoverage'.split(' '));
const arrays=new Set('phases workers processes checkpoints rows observeTimesMs rotations'.split(' '));
function validate(v,k='',depth=0){
  assert(depth<=12,'depth');
  if(v===null){assert(['exitCode','fixtureExit','escapeExit','samplerExit','privateBytes','workingSetBytes','firstPrivateBytes','lastPrivateBytes','cpuMs','reason'].includes(k),'null');return;}
  if(Array.isArray(v)){assert(arrays.has(k)&&v.length<=512,'array');for(const x of v){if(k==='observeTimesMs')assert(Number.isFinite(x)&&x>=0,'time');else{assert(x&&typeof x==='object'&&!Array.isArray(x),'row');validate(x,'',depth+1);}}return;}
  if(typeof v==='object'){assert(k===''||objects.has(k),'object');for(const [key,x] of Object.entries(v))validate(x,key,depth+1);return;}
  if(typeof v==='boolean'){assert(bools.has(k),'boolean');return;}
  if(typeof v==='number'){assert((numbers.has(k)||['stock','fixture','candidate'].includes(k))&&Number.isFinite(v)&&Math.abs(v)<=1e13,'number');return;}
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

function phasePass(p,i){
  const n=p.observeTimesMs?.length??0,w=p.workers??[],l=p.lifecycle;
  const count=k=>w.filter(x=>x.kind===k).length,requests=k=>w.filter(x=>x.kind===k).reduce((s,x)=>s+x.requests,0);
  return p.mode===['default','extended'][i]&&p.closed===true&&p.protocolComplete===true&&p.providerTruth===true&&p.memoryStop===false&&p.elapsedMs>=120000&&n>=100&&p.checkpoints?.length>=10&&
    p.resourceCoverage?.total>0&&p.resourceCoverage.complete===p.resourceCoverage.total&&count('metadata')===1&&count('l3')===l.started&&w.length===1+l.started&&
    w.every(x=>x.closed===true&&x.exitCode===0&&x.requests===x.replies)&&requests('metadata')===5*n&&requests('l3')===2*n&&l.accepted===2*n&&l.faults===0&&l.unconfirmed===0&&l.planned===l.started-1&&
    (i===0?l.planned>=3:l.planned===0);
}
function collect(dir,expected){
  const data={};for(const name of files)if(existsSync(path.join(dir,name)))data[name]=readSafe(dir,name);
  const h=data['host-setup.json']?.value,b=data['bootstrap.json']?.value,r=data['report.json']?.value,p=data['progress.json']?.value;
  assert(h?.sourceCommit===expected&&h.publicationProtocol===2,'host provenance');
  assert(b&&['finished','failed'].includes(b.status)&&[0,1,2].includes(b.exitCode),'terminal bootstrap');
  if(b.status==='finished'){
    assert(r?.sourceCommit===expected&&r.schema===1&&r.scope===scope&&r.environment==='windows-sandbox'&&Array.isArray(r.phases)&&r.phases.length<=2&&r.phases.every((x,i)=>x.mode===['default','extended'][i]),'report provenance');
    if(r.status==='pass')assert(r.phases.length===2&&r.phases.every(phasePass)&&r.fixtureClosed===true&&r.fixtureExit===0&&r.escapeClosed===true&&r.samplerClosed===true&&r.samplerExit===0&&!r.cleanupFailed,'pass coverage');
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
  assert(path.basename(dir)==='output'&&/^l3-sustain-[0-9a-f]{32}$/u.test(run),'provider run path');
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
  const folder='ad1/sustain/'+run;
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
    git(tmp,['-c','user.name=CapriCore AD1 Reports','-c','user.email=capricore-ad1-reports@users.noreply.github.com','-c','commit.gpgsign=false','commit','-q','-m','AD1 sustain report '+run]);
    git(tmp,['push','origin','HEAD:'+ref]);
    console.log('Published: '+remote.replace(/\.git$/u,'')+'/tree/'+branch+'/'+folder);
  }finally{rmSync(tmp,{recursive:true,force:true});}
}
if(process.argv[2]==='--self-test'){
  validate({schema:1,scope,status:'incomplete',phases:[{mode:'default',memoryStop:false,lifecycle:{started:1,closed:0,planned:0},checkpoints:[{elapsedMs:1000,observes:1,rows:[{kind:'l3',generation:1,privateBytes:100,workingSetBytes:200,peakPrivateBytes:100,cpuMs:3}]}]}]});
  for(const v of [{rawPayload:'secret'},{reason:'C:\\Users\\someone'},{sourceCommit:'wrong'}])assert.throws(()=>validate(v));
  const sample={mode:'extended',closed:true,protocolComplete:true,providerTruth:true,memoryStop:false,elapsedMs:120100,observeTimesMs:Array(100).fill(400),checkpoints:Array(10).fill({}),resourceCoverage:{complete:5,total:5},lifecycle:{started:1,accepted:200,planned:0,faults:0,unconfirmed:0},workers:[{kind:'metadata',requests:500,replies:500,closed:true,exitCode:0},{kind:'l3',requests:200,replies:200,closed:true,exitCode:0}]};
  assert(phasePass(sample,1));assert(!phasePass({...sample,memoryStop:true},1));assert(!phasePass({...sample,elapsedMs:1000},1));assert(!phasePass({...sample,workers:sample.workers.slice(1)},1));
  console.log('Sustain publisher self-test PASS');
}else main().catch(e=>{console.error('AD1 publish failed: '+e.message);process.exitCode=1;});
