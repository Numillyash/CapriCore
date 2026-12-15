// SPDX-License-Identifier: GPL-3.0-only
// Build-only candidate provisioning. Does not launch a helper or alter legacy receipts.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {residentObservationSource} from './observation-source.mjs';
const hash=data=>createHash('sha256').update(data).digest('hex');
export const STOCK_OBSERVATION_SHA256='01d95ec8e29e64aa0f398fbe1927a1ac32f52310388c92dcba07efadc5aa0993';
export function observationCompiler(){
  if(process.platform!=='win32')throw Error('OBSERVATION_WINDOWS_REQUIRED');
  const framework=path.join(process.env.SystemRoot??'C:\\Windows','Microsoft.NET/Framework64/v4.0.30319');
  return {csc:path.join(framework,'csc.exe'),references:[
    '/r:System.Web.Extensions.dll','/r:Microsoft.CSharp.dll',
    ...['UIAutomationClient','UIAutomationTypes','WindowsBase'].map(n=>'/r:'+path.join(framework,'WPF',n+'.dll'))]};
}
// Trusted output root; unique build directory. Never bless an existing binary.
export function buildResidentObservation(root,outputRoot){
  const stock=readFileSync(path.join(root,'integrations/desktop-actions/native/DesktopActions.cs'));
  if(hash(stock)!==STOCK_OBSERVATION_SHA256)throw Error('OBSERVATION_STOCK_SOURCE_CHANGED');
  const guard=readFileSync(path.join(root,'integrations/desktop-actions/native/ObservationParentGuard.cs'));
  const monitor=readFileSync(path.join(root,'integrations/desktop-actions/native/ObservationForegroundMonitor.cs'));
  const l2=readFileSync(path.join(root,'integrations/desktop-actions/native/ObservationL2.cs'));
  const generated=residentObservationSource(stock.toString('utf8'));
  const {csc,references}=observationCompiler();
  mkdirSync(outputRoot,{recursive:true});
  const directory=mkdtempSync(path.join(outputRoot,'observation-'));
  try{
    const source=path.join(directory,'ResidentObservation.cs');
    const guardSource=path.join(directory,'ObservationParentGuard.cs');
    const monitorSource=path.join(directory,'ObservationForegroundMonitor.cs');
    const l2Source=path.join(directory,'ObservationL2.cs');
    const executable=path.join(directory,'Capri.ResidentObservation.exe');
    writeFileSync(source,generated);writeFileSync(guardSource,guard);writeFileSync(monitorSource,monitor);writeFileSync(l2Source,l2);
    execFileSync(csc,['/nologo','/target:exe','/platform:x64','/optimize+','/out:'+executable,
      ...references,source,guardSource,monitorSource,l2Source],{windowsHide:true,stdio:'pipe',timeout:20000});
    return Object.freeze({directory,executable,stockSha256:hash(stock),sourceSha256:hash(generated),
      guardSha256:hash(guard),monitorSha256:hash(monitor),l2Sha256:hash(l2),executableSha256:hash(readFileSync(executable))});
  }catch(e){rmSync(directory,{recursive:true,force:true});throw e;}
}
export function verifyResidentObservation(receipt){
  if(!receipt||receipt.stockSha256!==STOCK_OBSERVATION_SHA256||
     path.join(receipt.directory,'Capri.ResidentObservation.exe')!==receipt.executable||
     hash(readFileSync(receipt.executable))!==receipt.executableSha256)
    throw Error('OBSERVATION_ARTIFACT_INTEGRITY');
  return receipt.executable;
}
