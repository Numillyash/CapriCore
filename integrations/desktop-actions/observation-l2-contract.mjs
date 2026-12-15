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
  const evidence=new Map(),types=new Map();
  for(const entry of l2Evidence){
    if(!exact(entry,['runtimeId','digest'])||!validL2Runtime(entry.runtimeId)||!validDigest(entry.digest)||evidence.has(entry.runtimeId))throw error();
    const matches=value.untrustedControls.filter(c=>c?.id===entry.runtimeId);
    if(matches.length!==1||!['ControlType.Button','ControlType.Edit'].includes(matches[0].type)||Object.hasOwn(matches[0],'surface')||
       matches[0].pageContent!==false||matches[0].browserAddress!==false)throw error();
    if(matches[0].type==='ControlType.Edit'&&typeof matches[0].editable!=='boolean')throw error();
    evidence.set(entry.runtimeId,entry.digest);
    types.set(entry.runtimeId,matches[0].type==='ControlType.Edit'?'edit':'button');
  }
  return {publicValue,evidence,types};
}
export function parseL2Result(value,identity,type='button'){
  if(!['button','edit'].includes(type))throw error();
  const edit=type==='edit',matched=value?.status==='matched';
  const fields=['ok','kind','windowId','processId','startedAtTicks','untrustedControls','status'];
  if(edit&&matched)fields.push('valueIsReadOnly');
  if(!exact(value,fields)||value.ok!==true||value.kind!=='l2-'+type||
    !['windowId','processId','startedAtTicks'].every(k=>value[k]===identity[k])||
    !Array.isArray(value.untrustedControls)||value.untrustedControls.length!==0||
    !['matched','unsupported','missing','ambiguous','unavailable','identity-mismatch','provider-error','budget',...(edit?['state-changed']:[])].includes(value.status)||
    (edit&&matched&&typeof value.valueIsReadOnly!=='boolean'))throw error();
  return Object.freeze({status:value.status,...(edit&&matched?{valueIsReadOnly:value.valueIsReadOnly}:{})});
}
