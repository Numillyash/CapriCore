// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,appendFileSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import os from 'node:os';
import path from 'node:path';
import {residentObservationSource} from '../integrations/desktop-actions/observation-source.mjs';
import {residentPilotSource} from '../tools/verify/ad1-resident-source.mjs';
import {optimizedPilotSource} from '../tools/verify/ad1-optimized-source.mjs';
import {buildResidentObservation,verifyResidentObservation,observationCompiler} from '../integrations/desktop-actions/observation-provision.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const stock=readFileSync(path.join(root,'integrations/desktop-actions/native/DesktopActions.cs'),'utf8');
test('candidate keeps qualified optimized body, changes entry to guarded bounded protocol',()=>{
  const candidate=residentObservationSource(stock),pilot=optimizedPilotSource(residentPilotSource(stock));
  const entry='    [STAThread] static void Main(string[] args){';
  const l2Hook='                                if(ObservationL2.Enabled&&!discord&&!inPage&&!address)ObservationL2.Record(item,tree,control,window,pid);\n';
  assert(candidate.includes(l2Hook));
  assert(candidate.replace(l2Hook,'').startsWith(pilot.slice(0,pilot.indexOf(entry))));
  const main=candidate.slice(candidate.indexOf(entry));
  assert(main.includes('args.Length!=5'));
  assert(main.indexOf('ObservationParentGuard.Arm')>=0);
  assert(main.indexOf('ObservationParentGuard.Arm')<main.indexOf('PilotWindow();'));
  assert(main.includes('while((line=ObservationReadSequence())!=null)'));
  assert(main.includes('var result=PilotOptimizedRead();'));
  assert(!main.includes('Execute('));
  const proof=candidate.slice(candidate.indexOf('static void ObservationProbe('),candidate.indexOf(entry));
  assert(proof.includes('GetForegroundWindow()')&&proof.includes('PilotWindow();'));
  assert(!/AutomationElement|FocusApplication|PilotOptimizedRead|Computer\(/.test(proof));
  assert(main.includes('if(args.Length==2&&args[0]=="--probe")'));
  assert(candidate.includes('line.Length>=10'));
  assert(main.includes('if(args.Length==2&&args[0]=="--metadata")'));
  assert(main.includes('if(args.Length==2&&args[0]=="--metadata-event")'));
  assert(proof.includes('while((line=ObservationReadSequence())!=null)'));
  assert(proof.includes('next!=seq+1'));
  assert(proof.indexOf('ObservationParentGuard.Arm')<proof.indexOf('while((line=ObservationReadSequence())!=null)'));
  assert(proof.indexOf('GetForegroundWindow()')>proof.indexOf('while((line=ObservationReadSequence())!=null)'));
});
test('native candidate builds, refuses malformed startup and detects altered executable',{skip:process.platform!=='win32'},()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),'capri-observation-build-'));
  try{
    const receipt=buildResidentObservation(root,dir);
    const exe=verifyResidentObservation(receipt);
    const result=spawnSync(exe,[],{windowsHide:true,timeout:5000,encoding:'utf8'});
    assert.equal(result.error,undefined);assert.equal(result.status,2);assert.equal(result.stdout,'');
    const invalid=spawnSync(exe,['--probe','0'],{windowsHide:true,timeout:5000,encoding:'utf8'});
    assert.equal(invalid.error,undefined);assert.equal(invalid.status,2);assert.equal(invalid.stdout,'');
    const metadataInvalid=spawnSync(exe,['--metadata','0'],{windowsHide:true,timeout:5000,encoding:'utf8'});
    assert.equal(metadataInvalid.error,undefined);assert.equal(metadataInvalid.status,2);assert.equal(metadataInvalid.stdout,'');
    // No real desktop read: invalid first sequence is rejected before GetForegroundWindow.
    const malformed=spawnSync(exe,['--metadata',String(process.pid)],{input:'2\n',windowsHide:true,timeout:5000,encoding:'utf8'});
    assert.equal(malformed.error,undefined);assert.equal(malformed.status,1);assert.equal(malformed.stdout,'');
    const eventInvalid=spawnSync(exe,['--metadata-event','0'],{windowsHide:true,timeout:5000,encoding:'utf8'});
    assert.equal(eventInvalid.error,undefined);assert.equal(eventInvalid.status,2);assert.equal(eventInvalid.stdout,'');
    const eventMalformed=spawnSync(exe,['--metadata-event',String(process.pid)],{input:'2\n',windowsHide:true,timeout:5000,encoding:'utf8'});
    assert.equal(eventMalformed.error,undefined);assert.equal(eventMalformed.status,1);assert.equal(eventMalformed.stdout,'');
    const l2Invalid=spawnSync(exe,['--l2','1','2','3',String(process.pid),'4','invalid','0'.repeat(64)],{windowsHide:true,timeout:5000,encoding:'utf8'});
    assert.equal(l2Invalid.error,undefined);assert.equal(l2Invalid.status,2);assert.equal(l2Invalid.stdout,'');
    const editInvalid=spawnSync(exe,['--l2-edit','1','2','3',String(process.pid),'4','invalid','0'.repeat(64)],{windowsHide:true,timeout:5000,encoding:'utf8'});
    assert.equal(editInvalid.error,undefined);assert.equal(editInvalid.status,2);assert.equal(editInvalid.stdout,'');
    for(const mode of ['--l2-resident','--l2-edit-resident']){
      const invalid=spawnSync(exe,[mode,'1','2','3',String(process.pid),'4','invalid','0'.repeat(64)],{windowsHide:true,timeout:5000,encoding:'utf8'});
      assert.equal(invalid.error,undefined);assert.equal(invalid.status,2);assert.equal(invalid.stdout,'');
    }
    appendFileSync(exe,'tampered');
    assert.throws(()=>verifyResidentObservation(receipt),/OBSERVATION_ARTIFACT_INTEGRITY/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('native guard rejects wrong creation time and kills blocked worker after real parent death',{skip:process.platform!=='win32'},()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),'capri-observation-parent-'));
  try{
    const exe=path.join(dir,'GuardTest.exe');
    const {csc}=observationCompiler();
    execFileSync(csc,['/nologo','/target:exe','/platform:x64','/out:'+exe,
      path.join(root,'integrations/desktop-actions/native/ObservationParentGuard.cs'),
      path.join(root,'tools/verify/native/ObservationGuardTest.cs')],{windowsHide:true,timeout:20000});
    const result=execFileSync(exe,['selftest'],{windowsHide:true,timeout:35000,encoding:'utf8'});
    assert.equal(result.trim(),'parent-guard-selftest-pass');
  }finally{rmSync(dir,{recursive:true,force:true});}
});
