// SPDX-License-Identifier: GPL-3.0-only
// AD-1.3d0. Audit only: all application, skill, planner and native ports are inert.
import assert from 'node:assert/strict';
import path from 'node:path';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const input='C:\\AD1Input',output='C:\\AD1Output';
assert(process.platform==='win32'&&process.env.CAPRI_AD1_SANDBOX==='1'&&root.toLowerCase()==='c:\\ad1\\src'&&existsSync(output)&&existsSync(path.join(input,'source.zip')),'Use isolated launcher');
const sourceCommit=readFileSync(path.join(input,'commit.txt'),'utf8').trim();
assert(/^[a-f0-9]{40}$/.test(sourceCommit));
const report={schema:1,sourceCommit,environment:'windows-sandbox',scope:'read-only route audit; actual ComputerControl and ComputerAgent; extracted CompanionActions method; inert ports only',status:'incomplete',cases:[]};
let stage='imports';
const fail=()=>{throw Error('forbidden-port');};
const state={ok:true,windowId:'123',processId:'456',startedAtTicks:'789',
  untrustedTitle:'AD1 synthetic window',executable:'C:/AD1/fixture.exe',x:100,y:100,width:400,height:300,
  displayBounds:{x:0,y:0,width:1920,height:1080},desktopSurfaces:[],
  untrustedControls:[{id:'one',untrustedName:'AD1 Draft',type:'ControlType.Edit',clickKind:'control',editable:true,x:120,y:120}]};
async function run(){
  stage='import-control';
  const {ComputerControl,COMPUTER_ACTIONS}=await import('../../apps/desktop/computer-control.mjs');
  stage='import-agent';
  const {ComputerAgent}=await import('../../apps/desktop/computer-agent.mjs');
  stage='import-action-skills';
  const {ACTION_SKILLS,isUserToolAlias}=await import('../../packages/skills/src/action-tools.mjs');
  stage='extract-companion-method';
  // This route audit deliberately does not instantiate/import CompanionActions:
  // its unrelated TimeService dependency needs npm modules absent from the source ZIP.
  // Compile the unchanged complete method from the pinned guest source, with its
  // three actual lexical dependencies. No fake node_modules or production edits.
  const source=readFileSync(path.join(root,'apps','desktop','companion-actions.mjs'),'utf8').replace(/\r\n/g,'\n');
  const start='  async executeAction(tool, id, args, signal) {',end='\n  close() {';
  assert.equal(source.split(start).length,2);
  assert.equal(source.split(end).length,2);
  const a=source.indexOf(start),b=source.indexOf(end,a);
  assert(b>a);
  const method=source.slice(a,b);
  const executeAction=new Function('ACTION_SKILLS','isUserToolAlias','COMPUTER_ACTIONS',
    '"use strict"; return ({\n'+method+'\n}).executeAction;')(ACTION_SKILLS,isUserToolAlias,COMPUTER_ACTIONS);
  report.companionMethodSha256=createHash('sha256').update(method,'utf8').digest('hex');
  report.companionMethodExtracted=true;
  function fixture(){
    let owner=null,permission=true,turn=1;
    const calls={begin:0,read:0,end:0,bridge:0,vision:0,adapter:0,plan:0,catalog:0,skill:0,authorize:0};
    const backend={
      begin(o){assert.equal(owner,null);owner=o;calls.begin++;},
      async read(o,opts){assert.equal(o,owner);assert(opts.stillAllowed());calls.read++;return structuredClone(state);},
      async end(o){assert.equal(o,owner);owner=null;calls.end++;},
    };
    const control=new ComputerControl({observationBackend:backend,allowed:()=>permission,canStart:()=>true,currentTurn:()=>turn,
      bridge:()=>{calls.bridge++;return fail();},visionAvailable:()=>true,
      capture:()=>{calls.vision++;return fail();},describe:()=>{calls.vision++;return fail();},readSteamText:()=>{calls.vision++;return fail();},
      applicationAdapter:{observe(){calls.adapter++;return fail();}},
      registerEscape:()=>true,unregisterEscape:()=>{},showBorder:async()=>{},hideBorder:async()=>{}});
    return {control,calls,backend,deny:()=>{permission=false;},next:()=>{turn++;}};
  }
  async function test(name,category,fn){
    stage=name;const started=performance.now(),f=fixture(),row={name,category,confirmed:false};
    report.cases.push(row);
    try{await fn(f);row.confirmed=true;}
    catch(e){row.reason=e?.code==='ERR_ASSERTION'?'assertion-failed':'unexpected-error';}
    finally{
      try{if(f.control.session||f.control.stopping)await f.control.stop({blockTurn:false});}
      catch{row.confirmed=false;row.reason='cleanup-failed';}
      row.elapsedMs=performance.now()-started;row.calls={...f.calls};
      row.closed=f.control.session===null&&!f.control.stopping&&f.calls.begin===f.calls.end;
      if(!row.closed||f.calls.bridge||f.calls.vision||f.calls.adapter||f.calls.plan)row.confirmed=false;
    }
    console.log(name+' '+(row.confirmed?'CONFIRMED':'FAILED'));
  }
  function catalog(f,expected,receipt){
    return {async execute(_id,args,_approvals,signal){
      signal.throwIfAborted();f.calls.catalog++;assert.equal(args.action,expected);
      return {...receipt}; // synthetic acknowledgement, never an actual action
    }};
  }
  function agent(f,applications){
    return new ComputerAgent({control:f.control,applications,plan:()=>{f.calls.plan++;return fail();}});
  }
  const companion=(f,{running=false,deny=false}={})=>({
    computer:f.control,computerAgent:{running},fullAccess:()=>true,workflows:{},userTools:{},
    authorizeAction(){f.calls.authorize++;if(deny)throw Object.assign(Error('synthetic authorization denial'),{code:'AD1_POLICY_DENIED'});},
    desktop:{async execute(_id,args){f.calls.catalog++;assert.equal(args.action,'launch');return {ok:false,inputPerformed:false};}},
    skills:{has:()=>true,async call(req){f.calls.skill++;return {ok:false,inputPerformed:false,skillId:req.skillId,command:req.command};}},
  });
  const invoke=(f,tool,args,opts)=>executeAction.call(companion(f,opts),tool,'ad1-synthetic',args,new AbortController().signal);
  await test('control-read-only','control-gate',async f=>{
    await f.control.begin('Inspect the synthetic window');
    const v=await f.control.execute({action:'observe',vision:true,observationBackend:'legacy'});
    assert.equal(v.readOnly,true);assert.equal(v.observationBackend,'resident-read-only');assert.equal(v.visionStatus,'not_requested');
    assert.equal(f.control.session.target,null);assert(v.targets.some(t=>t.untrustedLabel==='AD1 Draft'));
    assert(v.targets.every(t=>!Object.hasOwn(t,'targetId')&&!Object.hasOwn(t,'clickKind')));
    for(const action of ['click','press_keys','enter_text','move_pointer','drag','scroll','resolve_assemble','calculate_in_window','bound_window_exists','arbitrary_action'])
      await assert.rejects(f.control.execute({action}),{code:'COMPUTER_OBSERVATION_READ_ONLY',inputPerformed:false});
    assert.equal(f.calls.read,2);
  });
  await test('agent-exact-launch-route','alternate-route',async f=>{
    const a=agent(f,catalog(f,'launch_executable',{ok:true,launched:true,windowVerified:true}));
    const result=await a.run(String.raw`Выполни запуск FSD действуя по пути: C:\AD1\fixture.exe`);
    assert.equal(result.verified,true);assert.equal(result.steps,1);
    assert.equal(f.calls.catalog,1);assert.equal(f.calls.read,0);
    assert.equal(f.control.session,null);
  });
  await test('agent-application-step-route','alternate-route',async f=>{
    const a=agent(f,catalog(f,'launch',{ok:false,inputPerformed:false}));
    await f.control.begin('Open the synthetic application');
    assert.equal(f.control.session.observationBackend,f.backend);
    await assert.rejects(f.control.execute({action:'click'}),{code:'COMPUTER_OBSERVATION_READ_ONLY',inputPerformed:false});
    const result=await a.applicationStep({action:'launch',query:'AD1 Fixture'},'Open the synthetic application',{window:{},targets:[]},new AbortController().signal);
    assert.equal(result.inputPerformed,false);assert.equal(f.calls.catalog,1);
  });
  await test('agent-revoked-owner','control-gate',async f=>{
    const a=agent(f,catalog(f,'launch',{ok:false,inputPerformed:false}));
    await f.control.begin('Inspect synthetic window');f.deny();
    await assert.rejects(a.applicationStep({action:'launch',query:'AD1 Fixture'},'Inspect synthetic window',{window:{},targets:[]},new AbortController().signal));
    assert.equal(f.calls.catalog,0);
  });
  await test('companion-desktop-route','alternate-route',async f=>{
    const v=await invoke(f,'desktop_control',{action:'launch',query:'AD1 Fixture'});
    assert.equal(v.inputPerformed,false);assert.equal(f.calls.catalog,1);assert.equal(f.calls.authorize,1);
  });
  await test('companion-application-route','alternate-route',async f=>{
    const v=await invoke(f,'application_control',{action:'inspect'});
    assert.equal(v.skillId,ACTION_SKILLS.applications);assert.equal(v.command,'execute');assert.equal(f.calls.skill,1);assert.equal(f.calls.authorize,1);
  });
  await test('companion-workflow-route','alternate-route',async f=>{
    const v=await invoke(f,'workflow_control',{action:'run',id:'ad1-fixture',variables:{}},{running:true});
    assert.equal(v.skillId,ACTION_SKILLS.workflows);assert.equal(v.command,'run');assert.equal(f.calls.skill,1);assert.equal(f.calls.authorize,1);
  });
  await test('companion-user-tool-route','alternate-route',async f=>{
    const v=await invoke(f,'capri_tool_01',{}, {running:true});
    assert.equal(v.skillId,ACTION_SKILLS.userTools);assert.equal(v.command,'run');assert.equal(f.calls.skill,1);assert.equal(f.calls.authorize,1);
  });
  await test('companion-owner-policy-denial','control-gate',async f=>{
    await assert.rejects(invoke(f,'desktop_control',{action:'launch',query:'AD1 Fixture'},{deny:true}),{code:'AD1_POLICY_DENIED'});
    assert.equal(f.calls.authorize,1);assert.equal(f.calls.catalog,0);assert.equal(f.calls.skill,0);
  });
}
try{await run();}
catch(e){
  report.failedStage=stage;report.reason='audit-runner-failed';
  report.errorCategory=e?.code==='ERR_MODULE_NOT_FOUND'?'module-not-found':e?.code==='ERR_ASSERTION'?'assertion-failed':e instanceof SyntaxError?'syntax-error':'unexpected-error';
  // Local console only: no error path, stack or raw text in the published report.
  console.error(stage+': '+report.errorCategory);
}
finally{
  report.confirmed=report.cases.filter(c=>c.confirmed).length;
  report.alternateRoutes=report.cases.filter(c=>c.confirmed&&c.category==='alternate-route').length;
  report.status=report.companionMethodExtracted===true&&report.cases.length===9&&report.confirmed===9?'completed-with-findings':'incomplete';
  // This audit intentionally never reports release PASS: confirmed routes are findings.
  process.exitCode=report.status==='completed-with-findings'?2:1;
  writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  writeFileSync(path.join(output,'progress.json'),JSON.stringify({stage:'finished',status:report.status,reason:report.reason??null})+'\n');
  console.log('Audit: '+report.status+' ('+report.confirmed+'/9 confirmed, '+report.alternateRoutes+' alternate routes)');
}
