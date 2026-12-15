// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {identitySnapshot,baselineStatus,makeBaseline,classifyVirtual,evaluateMutation,MAX_BASELINE_MS} from '../tools/verify/ad1-virtual-identity.mjs';
const target={runtime:'2',chain:'/1/3/2',type:'ControlType.Button',samePid:true,nativeHandle:false,automationId:'button',supported:true,password:false,enabled:true,offscreen:false,name:'button',left:10,top:20,width:100,height:30,geometryValid:true,fixture:'target'};
const snap=(items=[target],runtimes=['1','3','2'],extra={})=>({kind:'inspect',traversalComplete:true,rootRuntime:'1',items,runtimes,...extra});
const initial=identitySnapshot(snap(),0,1);
const base=makeBaseline(initial,'2');
const next=(items=[target],ids=['1','3','2'],extra={})=>identitySnapshot(snap(items,ids,extra),2,3);
const decide=(items,ids,extra)=>classifyVirtual(base,next(items,ids,extra));
test('baseline is unique and strips fixture markers',()=>{assert.ok(base);assert.equal(Object.hasOwn(base.target,'fixture'),false);assert.equal(makeBaseline(identitySnapshot(snap([target],['1','3','2','2']),0,1),'2'),null);});
test('stable sample is a match but not an instance proof',()=>assert.equal(decide().classification,'match'));
test('move and rename use generic observed properties',()=>{const moved=decide([{...target,left:110}]);assert.equal(moved.classification,'match');assert.equal(evaluateMutation('move',moved,true).expected,true);const renamed=decide([{...target,name:'other',fixture:'renamed'}]);assert.equal(renamed.classification,'match');assert.equal(evaluateMutation('rename',renamed,true).expected,true);});
test('duplicate name with distinct RuntimeIds is ambiguous',()=>assert.equal(decide([target,{...target,runtime:'4',chain:'/1/3/4',automationId:''}],['1','3','2','4']).classification,'ambiguous'));
test('duplicate RuntimeId anywhere in tree is ambiguous',()=>assert.equal(decide([target],['1','3','2','2']).classification,'ambiguous'));
test('reparent same RuntimeId changes observable ancestry',()=>assert.equal(decide([{...target,chain:'/1/5/2'}],['1','5','2']).classification,'mismatch'));
test('audit replace counterexample: current parent baseline exposes indistinguishable replacement',()=>{const old=makeBaseline(identitySnapshot(snap([{...target,chain:'/1/5/2'}],['1','5','2']),0,1),'2');assert.equal(classifyVirtual(old,next()).classification,'mismatch');const replacement=decide([{...target}]);assert.equal(replacement.classification,'match');assert.deepEqual(evaluateMutation('replace',replacement,true),{expected:false,finding:'false-match'});});
test('replace with new RuntimeId is observable absence of old ID',()=>{const x=decide([{...target,runtime:'4',chain:'/1/3/4'}],['1','3','4']);assert.equal(x.classification,'absent');assert.equal(evaluateMutation('replace',x,true).expected,true);});
test('audit remove counterexample: marker lost but ID remains under another name',()=>{const x=decide([{...target,name:'different',fixture:null}]);assert.equal(x.originalCount,1);assert.equal(x.classification,'match');assert.equal(evaluateMutation('remove',x,true).expected,false);});
test('remove original RuntimeId remains on non-sampled element',()=>{const x=decide([],['1','3','2']);assert.equal(x.classification,'mismatch');assert.deepEqual(evaluateMutation('remove',x,true),{expected:false,finding:'retained-runtime'});});
test('complete remove is absent; incomplete scan is not absence',()=>{assert.equal(evaluateMutation('remove',decide([],['1','3']),true).expected,true);assert.equal(decide([],['1','3'],{traversalComplete:false}).classification,'incomplete');});
test('unknown generic peer name makes coverage uncertain',()=>assert.equal(decide([target,{...target,runtime:'4',chain:'/1/3/4',name:null}],['1','3','2','4']).classification,'incomplete'));
test('AutomationId and enabled state changes are mismatches',()=>{assert.equal(decide([{...target,automationId:'new'}]).classification,'mismatch');assert.equal(decide([{...target,enabled:false}]).classification,'mismatch');});
test('old, reversed and changed-root observations are stale',()=>{assert.equal(classifyVirtual(base,identitySnapshot(snap(),MAX_BASELINE_MS,MAX_BASELINE_MS+1)).classification,'stale');assert.equal(classifyVirtual(base,identitySnapshot(snap(),0,1)).classification,'stale');assert.equal(decide([target],['1','3','2'],{rootRuntime:'9'}).classification,'stale');});
test('provider error is distinct from absence',()=>assert.equal(classifyVirtual(base,identitySnapshot({kind:'inspect-error'},2,3)).classification,'provider-error'));
test('fixture truth cannot turn a false match into PASS',()=>{assert.equal(evaluateMutation('replace',decide(),false).expected,false);assert.equal(evaluateMutation('replace',decide(),true).expected,false);});

test('invalid baseline distinguishes ambiguity, absence and incomplete coverage',()=>{
  assert.equal(baselineStatus(identitySnapshot(snap([target],['1','3','2','2']),0,1),'2'),'ambiguous');
  assert.equal(baselineStatus(identitySnapshot(snap([],['1','3']),0,1),'2'),'absent');
  assert.equal(baselineStatus(identitySnapshot(snap([],['1','3'],{traversalComplete:false}),0,1),'2'),'incomplete');
});
test('retained RuntimeId is a finding even when marker coverage fails',()=>{
  const x=decide([],['1','3','2']);
  assert.deepEqual(evaluateMutation('remove',x,false),{expected:false,finding:'retained-runtime'});
});
test('incomplete scan with missing marker does not report confirmed absence',()=>{
  const x=decide([],['1','3'],{traversalComplete:false});
  assert.deepEqual(evaluateMutation('remove',x,false),{expected:false,finding:'incomplete'});
});
