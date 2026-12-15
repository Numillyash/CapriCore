// SPDX-License-Identifier: GPL-3.0-only
// Strict host-private L2 evidence, never a public target selector.
const error=()=>Object.assign(Error('OBSERVATION_L2_EVIDENCE_INVALID'),{code:'OBSERVATION_L2_EVIDENCE_INVALID'});
export const validL2Runtime=id=>typeof id==='string'&&id.length<=352&&/^-?(0|[1-9]\d{0,9})(\.-?(0|[1-9]\d{0,9})){0,31}$/u.test(id);
const validDigest=id=>typeof id==='string'&&/^[a-f0-9]{64}$/u.test(id);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function takeL2Evidence(value){
  const {l2Evidence,...publicValue}=value;
  if(!Array.isArray(l2Evidence)||l2Evidence.length>16||!Array.isArray(value.untrustedControls)||
    (l2Evidence.length>0&&value.controlsTruncated!==false))throw error();
  const evidence=new Map();
  for(const entry of l2Evidence){
    if(!exact(entry,['runtimeId','digest'])||!validL2Runtime(entry.runtimeId)||!validDigest(entry.digest)||evidence.has(entry.runtimeId))throw error();
    const matches=value.untrustedControls.filter(c=>c?.id===entry.runtimeId);
    if(matches.length!==1||matches[0].type!=='ControlType.Button'||Object.hasOwn(matches[0],'surface')||
       matches[0].pageContent!==false||matches[0].browserAddress!==false)throw error();
    evidence.set(entry.runtimeId,entry.digest);
  }
  return {publicValue,evidence};
}
export function parseL2Result(value,identity){
  const fields=['ok','kind','windowId','processId','startedAtTicks','untrustedControls','status'];
  if(!exact(value,fields)||value.ok!==true||value.kind!=='l2-button'||
    !['windowId','processId','startedAtTicks'].every(k=>value[k]===identity[k])||
    !Array.isArray(value.untrustedControls)||value.untrustedControls.length!==0||
    !['matched','unsupported','missing','ambiguous','unavailable','identity-mismatch','provider-error','budget'].includes(value.status))throw error();
  return Object.freeze({status:value.status});
}
