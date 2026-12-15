// SPDX-License-Identifier: GPL-3.0-only
// Research-only UIA projection. No DOM truth, operation names or fixture markers
// enter this classifier. A match is equality of sampled evidence, not instance identity.
const keys=['runtime','chain','type','samePid','nativeHandle','automationId','supported','password','enabled','offscreen','name','left','top','width','height','geometryValid'];
const finiteGeometry=x=>x.geometryValid===true&&['left','top','width','height'].every(k=>Number.isFinite(x[k]))&&x.width>0&&x.height>0;
const eligible=x=>x.type==='ControlType.Button'&&x.samePid===true&&x.nativeHandle===false&&x.supported===true&&x.password===false&&x.enabled===true&&x.offscreen===false&&typeof x.name==='string'&&x.name.length>0&&typeof x.automationId==='string'&&finiteGeometry(x);
export const MAX_BASELINE_MS=20000;
export function identitySnapshot(s,startedAt,completedAt){
  if(s.kind==='inspect-error')return {providerError:true,startedAt,completedAt};
  return {providerError:false,complete:s.traversalComplete===true,root:s.rootRuntime,
    runtimes:[...s.runtimes],items:s.items.map(x=>Object.fromEntries(keys.map(k=>[k,x[k]]))),startedAt,completedAt};
}
function validTiming(s){return Number.isFinite(s.startedAt)&&Number.isFinite(s.completedAt)&&s.completedAt>=s.startedAt;}
function count(s,id){return s.runtimes.filter(x=>x===id).length;}
function candidates(s,id){return s.items.filter(x=>x.runtime===id);}
function namePeers(s,x){return s.items.filter(y=>y.type===x.type&&y.name===x.name).length;}
function unknownPeers(s,x){return s.items.some(y=>y.type===x.type&&typeof y.name!=='string');}
export function baselineStatus(snapshot,runtime){
  if(snapshot.providerError)return 'provider-error';
  if(!validTiming(snapshot)||typeof snapshot.root!=='string')return 'stale';
  if(!snapshot.complete)return 'incomplete';
  const n=count(snapshot,runtime),items=candidates(snapshot,runtime);
  if(n>1||items.length>1)return 'ambiguous';
  if(n===0)return 'absent';
  if(items.length!==1||!eligible(items[0]))return 'mismatch';
  if(unknownPeers(snapshot,items[0]))return 'incomplete';
  if(namePeers(snapshot,items[0])!==1)return 'ambiguous';
  return 'match';
}
export function makeBaseline(snapshot,runtime){
  if(baselineStatus(snapshot,runtime)!=='match')return null;
  return {root:snapshot.root,startedAt:snapshot.startedAt,completedAt:snapshot.completedAt,target:{...candidates(snapshot,runtime)[0]}};
}
export function classifyVirtual(baseline,fresh){
  const result={classification:'stale',originalCount:0,geometryChanged:false,nameChanged:false};
  if(fresh.providerError)return {...result,classification:'provider-error'};
  if(!baseline||!validTiming(baseline)||!validTiming(fresh)||fresh.startedAt<baseline.completedAt||
    fresh.completedAt-baseline.startedAt>MAX_BASELINE_MS||fresh.root!==baseline.root)return result;
  const old=baseline.target;
  const originalCount=count(fresh,old.runtime),items=candidates(fresh,old.runtime);
  result.originalCount=originalCount;
  if(!fresh.complete)return {...result,classification:'incomplete'};
  if(originalCount>1||items.length>1)return {...result,classification:'ambiguous'};
  if(originalCount===0)return {...result,classification:'absent'};
  if(items.length!==1)return {...result,classification:'mismatch'};
  const x=items[0];
  result.geometryChanged=finiteGeometry(x)&&['left','top','width','height'].some(k=>Math.abs(x[k]-old[k])>2);
  result.nameChanged=x.name!==old.name;
  if(!eligible(x)||['chain','type','samePid','nativeHandle','automationId','supported','password'].some(k=>x[k]!==old[k]))return {...result,classification:'mismatch'};
  if(unknownPeers(fresh,x))return {...result,classification:'incomplete'};
  if(namePeers(fresh,x)!==1)return {...result,classification:'ambiguous'};
  return {...result,classification:'match'};
}
// Separate evaluator. DOM facts and operation are intentionally allowed here only.
export const mutationPlan=Object.freeze(['stable','move','rename','duplicate','reparent','replace','remove']);
export function evaluateMutation(operation,decision,coverage){
  const c=decision.classification;
  if(['incomplete','stale','provider-error'].includes(c))return {expected:false,finding:c};
  if(operation==='remove'&&decision.originalCount>0)return {expected:false,finding:c==='match'?'false-match':'retained-runtime'};
  if(!coverage)return {expected:false,finding:'coverage'};
  let expected=false;
  switch(operation){
    case 'stable':expected=c==='match'&&!decision.geometryChanged&&!decision.nameChanged;break;
    case 'move':expected=c==='match'&&decision.geometryChanged&&!decision.nameChanged;break;
    case 'rename':expected=c==='match'&&decision.nameChanged;break;
    case 'duplicate':expected=c==='ambiguous';break;
    case 'reparent':case 'replace':expected=c==='mismatch'||c==='absent';break;
    case 'remove':expected=c==='absent'&&decision.originalCount===0;break;
    default:throw Error('unknown mutation');
  }
  return {expected,finding:expected?'none':c==='match'&&['duplicate','reparent','replace','remove'].includes(operation)?'false-match':operation==='remove'&&decision.originalCount>0?'retained-runtime':'unexpected-projection'};
}
