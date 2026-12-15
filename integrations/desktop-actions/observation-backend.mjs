// SPDX-License-Identifier: GPL-3.0-only
// Internal trusted host composition. Not a tool, no public action dispatch.
// All production callers use actual process.pid and the in-memory build receipt.
import {spawn} from 'node:child_process';
import path from 'node:path';
import {verifyResidentObservation} from './observation-provision.mjs';
import {ResidentObservationTransport} from './observation-transport.mjs';
import {ObservationSessionCoordinator} from './observation-session.mjs';
import {takeL2Evidence,parseL2Result,validL2Runtime} from './observation-l2-contract.mjs';
import {performance} from 'node:perf_hooks';

const error=code=>Object.assign(new Error(code),{code});
const allowed=fn=>{try{return fn()===true;}catch{return false;}};
const keys=['windowId','processId','startedAtTicks'];
const decimal=v=>typeof v==='string'&&/^[1-9]\d{0,19}$/u.test(v);
const same=(a,b)=>keys.every(k=>a[k]===b[k]);

export function parseForegroundProof(value,hostPid,hostBorn=null){
  const fields=['ok','kind',...keys,'hostStartedAtTicks','untrustedControls'];
  if(!value||Object.keys(value).length!==fields.length||
     !fields.every(k=>Object.hasOwn(value,k))||
     value.ok!==true||value.kind!=='foreground-proof'||
     !keys.every(k=>decimal(value[k]))||value.processId===hostPid||
     !decimal(value.hostStartedAtTicks)||
     (hostBorn!==null&&value.hostStartedAtTicks!==hostBorn)||
     !Array.isArray(value.untrustedControls)||value.untrustedControls.length!==0)
    throw error('OBSERVATION_FOREGROUND_PROOF_INVALID');
  return {identity:Object.freeze(Object.fromEntries(keys.map(k=>[k,value[k]]))),hostBorn:value.hostStartedAtTicks};
}

// Separate strict schema; never relax the historical proof parser.
export function parseEventForegroundProof(value,hostPid,hostBorn=null){
  if(!value||typeof value!=='object')throw error('OBSERVATION_EVENT_PROOF_INVALID');
  const {monitorReady,monitorGeneration,foregroundEpoch,callbackLagMs,...legacy}=value;
  if(monitorReady!==true||typeof monitorGeneration!=='string'||!/^[a-f0-9]{32}$/u.test(monitorGeneration)||
    typeof foregroundEpoch!=='string'||!/^(0|[1-9]\d{0,18})$/u.test(foregroundEpoch)||
    BigInt(foregroundEpoch)>9223372036854775807n||
    !Number.isInteger(callbackLagMs)||callbackLagMs<0||callbackLagMs>60000)
    throw error('OBSERVATION_EVENT_PROOF_INVALID');
  return {...parseForegroundProof(legacy,hostPid,hostBorn),monitorGeneration,foregroundEpoch,callbackLagMs};
}

export class NativeObservationBackend{
  #receipt;
  #spawn;
  #verify;
  #coordinator;
  #hostPid=String(process.pid);
  #hostBorn=null;
  #session=null;
  #closing=null;
  #quarantined=false;
  #probeMode;
  #transportOptions;
  #enableL2;
  #l2Mode;
  #l2LifetimeMs;
  #l2MaxReads;
  constructor({receipt,policy,probeMode='resident-epoch',spawnChild=spawn,verifyArtifact=verifyResidentObservation,transportOptions={},enableTargetedRead=false,targetedMode='one-shot',targetedPolicy={}}){
    if(!receipt||typeof receipt.directory!=='string'||!path.isAbsolute(receipt.directory)||
      typeof spawnChild!=='function'||typeof verifyArtifact!=='function')
      throw error('OBSERVATION_FACTORY_INVALID');
    if(!['resident-epoch','resident','one-shot'].includes(probeMode))throw error('OBSERVATION_PROBE_MODE_INVALID');
    const {timeoutMs=12000,pollMs=100,closeTimeoutMs=3000}=transportOptions;
    if(![timeoutMs,pollMs,closeTimeoutMs].every(n=>Number.isSafeInteger(n)&&n>0&&n<=60000))throw error('OBSERVATION_TRANSPORT_POLICY_INVALID');
    if(typeof enableTargetedRead!=='boolean'||(enableTargetedRead&&probeMode!=='resident-epoch'))throw error('OBSERVATION_L2_POLICY_INVALID');
    const {maxAgeMs=30000,maxReads=32}=targetedPolicy;
    if(!['one-shot','resident'].includes(targetedMode)||(targetedMode==='resident'&&!enableTargetedRead)||
      !Number.isSafeInteger(maxAgeMs)||maxAgeMs<1||maxAgeMs>30000||!Number.isSafeInteger(maxReads)||maxReads<1||maxReads>32)
      throw error('OBSERVATION_L2_POLICY_INVALID');
    this.#l2Mode=targetedMode;this.#l2LifetimeMs=maxAgeMs;this.#l2MaxReads=maxReads;
    this.#enableL2=enableTargetedRead;
    this.#probeMode=probeMode;this.#transportOptions={timeoutMs,pollMs,closeTimeoutMs};
    this.#receipt=Object.freeze({...receipt});this.#spawn=spawnChild;this.#verify=verifyArtifact;
    this.#coordinator=new ObservationSessionCoordinator({policy,open:({identity})=>{
      const s=this.#session;
      if(!s||s.stopping||s.invalid||this.#quarantined||!this.#hostBorn)
        throw error('OBSERVATION_SESSION_UNAVAILABLE');
      return this.#launch([...(this.#enableL2?['--l3-evidence']:[]),identity.windowId,identity.processId,identity.startedAtTicks,this.#hostPid,this.#hostBorn]);
    }});
  }
  get requiresObservationEpoch(){return this.#probeMode==='resident-epoch';}
  #launch(args,onFatal){
    const exe=this.#verify(this.#receipt);
    const windows=process.env.SystemRoot??'C:\\Windows';
    const child=this.#spawn(exe,args,{stdio:['pipe','pipe','pipe'],windowsHide:true,shell:false,
      env:{SystemRoot:windows,WINDIR:windows,PATH:path.join(windows,'System32'),
        TEMP:this.#receipt.directory,TMP:this.#receipt.directory}});
    // Trusted spawn factory returns a real owned child with all three streams.
    const transport=new ResidentObservationTransport(child,{...this.#transportOptions,...(onFatal&&{onFatal})});
    if(onFatal)child.once('exit',()=>onFatal('OBSERVATION_METADATA_EXIT'));
    return transport;
  }
  begin(owner){
    if(this.#session||this.#closing||this.#quarantined)
      throw error('OBSERVATION_SESSION_UNAVAILABLE');
    this.#coordinator.begin(owner);
    this.#session={owner,controller:new AbortController(),active:null,probe:null,metadata:null,metadataRetiring:false,retirement:null,stopping:false,invalid:false,logical:null,monitorGeneration:null,lastEpoch:null,lastCallbackLagMs:0,latest:null,binding:null,l2:null,l2Retiring:false,l2Timer:null,l2Deadline:null,l2Reads:0};
  }
  #metadataFault(s){
    if(this.#session!==s||s.stopping||s.metadataRetiring||s.invalid)return;
    // Invalidate synchronously, including while the independent UIA lane hangs.
    s.invalid=true;
    s.controller.abort(error('OBSERVATION_METADATA_LOST'));
    void this.#invalidate(s).catch(()=>{});
  }
  async #metadataProof(s,options){
    options.signal.throwIfAborted();
    if(!allowed(options.stillAllowed)||s.metadataRetiring)throw error('OBSERVATION_SESSION_UNAVAILABLE');
    if(!s.metadata)s.metadata=this.#launch([this.requiresObservationEpoch?'--metadata-event':'--metadata',this.#hostPid],()=>this.#metadataFault(s));
    if(!s.metadata.usable)throw error('OBSERVATION_METADATA_LOST');
    const value=await s.metadata.read(options);
    options.signal.throwIfAborted();
    if(!s.metadata?.usable||!allowed(options.stillAllowed))throw error('OBSERVATION_CANCELLED');
    const proof=this.requiresObservationEpoch?parseEventForegroundProof(value,this.#hostPid,this.#hostBorn):parseForegroundProof(value,this.#hostPid,this.#hostBorn);
    this.#hostBorn=proof.hostBorn;
    if(this.requiresObservationEpoch){
      const epoch=BigInt(proof.foregroundEpoch);
      if(s.monitorGeneration!==null&&(s.monitorGeneration!==proof.monitorGeneration||epoch<s.lastEpoch||proof.callbackLagMs<s.lastCallbackLagMs))
        throw error('OBSERVATION_MONITOR_GENERATION_CHANGED');
      s.monitorGeneration=proof.monitorGeneration;s.lastEpoch=epoch;s.lastCallbackLagMs=proof.callbackLagMs;
      const logical=s.logical;
      if(!logical)throw error('OBSERVATION_LOGICAL_SCOPE_INVALID');
      if(!logical.proof)logical.proof=proof;
      else if(logical.proof.monitorGeneration!==proof.monitorGeneration||
        logical.proof.foregroundEpoch!==proof.foregroundEpoch||!same(logical.proof.identity,proof.identity))
        throw error('OBSERVATION_FOREGROUND_CHANGED');
    }
    return proof.identity;
  }
  async #probe(s,options){
    if(this.#probeMode!=='one-shot')return this.#metadataProof(s,options);
    options.signal.throwIfAborted();
    if(!allowed(options.stillAllowed)||s.probe)throw error('OBSERVATION_SESSION_UNAVAILABLE');
    const transport=this.#launch(['--probe',this.#hostPid]);
    s.probe=transport;
    let value;
    try{value=await transport.read(options);}
    finally{
      try{
        await transport.close();
        if(!transport.closed)throw error('OBSERVATION_CLOSE_UNCONFIRMED');
        s.probe=null;
      }catch{
        this.#quarantined=true;
        throw error('OBSERVATION_CLOSE_UNCONFIRMED');
      }
    }
    options.signal.throwIfAborted();
    if(!allowed(options.stillAllowed))throw error('OBSERVATION_CANCELLED');
    if(transport.exitCode!==0)throw error('OBSERVATION_FOREGROUND_PROOF_INVALID');
    const proof=parseForegroundProof(value,this.#hostPid,this.#hostBorn);
    this.#hostBorn=proof.hostBorn;
    return proof.identity;
  }
  #l2Fault(s){
    if(this.#session!==s||s.stopping||s.invalid||s.l2Retiring)return;
    s.invalid=true;s.controller.abort(error('OBSERVATION_L2_WORKER_FAILED'));
    void this.#invalidate(s).catch(()=>{});
  }
  async #closeL2(s,clean=false){
    if(s.l2Timer!==null){clearTimeout(s.l2Timer);s.l2Timer=null;}
    if(!s.l2)return;
    const lane=s.l2;s.l2Retiring=true;
    try{
      await lane.close();
      if(!lane.closed||(clean&&lane.exitCode!==0))throw error('OBSERVATION_CLOSE_UNCONFIRMED');
      if(s.l2===lane){s.l2=null;s.l2Reads=0;s.l2Deadline=null;}
    }catch{this.#quarantined=true;throw error('OBSERVATION_CLOSE_UNCONFIRMED');}
  }
  #retire(s){
    if(s.retirement)return s.retirement;
    s.metadataRetiring=true;
    s.retirement=Promise.resolve().then(async()=>{
      // Both lanes are retired independently. Never leave metadata alive
      // merely because UIA cleanup failed (or vice versa).
      const closeMetadata=async()=>{
        if(!s.metadata)return;
        const clean=this.requiresObservationEpoch&&!s.invalid&&!s.active&&s.metadata.usable;
        await s.metadata.close();
        if(!s.metadata.closed||(clean&&s.metadata.exitCode!==0))throw error('OBSERVATION_CLOSE_UNCONFIRMED');
        s.metadata=null;
      };
      const closeL2=()=>this.#closeL2(s,this.#l2Mode==='resident'&&!s.invalid&&!s.active);
      const results=await Promise.allSettled([this.#coordinator.end(s.owner),closeMetadata(),closeL2()]);
      if(results.some(r=>r.status==='rejected')){
        this.#quarantined=true;
        throw error('OBSERVATION_CLOSE_UNCONFIRMED');
      }
    });
    return s.retirement;
  }
  async #invalidate(s){
    s.invalid=true;s.latest=null;s.binding=null;
    if(this.#probeMode!=='one-shot')s.controller.abort(error('OBSERVATION_SESSION_INVALID'));
    await this.#retire(s);
  }
  async #run(s,options,phase){
    if(this.requiresObservationEpoch&&phase==='publish'){
      await this.#probe(s,options);return true;
    }
    let before;
    try{
      if(phase==='first'&&s.l2)await this.#closeL2(s,true);
      before=await this.#probe(s,options);
    }
    catch(e){await this.#invalidate(s);throw e;}
    let value;
    try{
      value=await this.#coordinator.read(s.owner,{...options,identity:before});
    }catch(e){
      if(this.#coordinator.status().lifecycle?.quarantined)this.#quarantined=true;
      if(this.#probeMode!=='one-shot')await this.#invalidate(s);
      throw e;
    }
    try{
      const after=await this.#probe(s,options);
      if(!same(before,after)||!same(value,after))throw error('OBSERVATION_FOREGROUND_CHANGED');
      options.signal.throwIfAborted();
      if(!allowed(options.stillAllowed))throw error('OBSERVATION_CANCELLED');
      return value;
    }catch(e){await this.#invalidate(s);throw e;}
  }
  async read(owner,{signal,stillAllowed,observation}={}){
    const s=this.#session;
    if(!s||s.owner!==owner||s.invalid||s.stopping||this.#quarantined)
      throw error('OBSERVATION_SESSION_UNAVAILABLE');
    // A denied or aborted L3 attempt by the actual owner must not leave
    // previously accepted targeted evidence usable after a later regrant.
    if(this.#enableL2&&(!allowed(stillAllowed)||signal?.aborted)){
      await this.#invalidate(s);throw error('OBSERVATION_CANCELLED');
    }
    if(!allowed(stillAllowed))throw error('OBSERVATION_SESSION_UNAVAILABLE');
    if(s.active)throw error('OBSERVATION_BUSY');
    signal?.throwIfAborted();
    let phase;
    if(this.requiresObservationEpoch){
      const token=observation?.token;phase=observation?.phase;
      if(typeof token!=='object'||token===null||
        (s.logical?(s.logical.token!==token||s.logical.next!==phase):phase!=='first')){
        await this.#invalidate(s);throw error('OBSERVATION_LOGICAL_SCOPE_INVALID');
      }
      if(!s.logical){s.latest=null;s.binding=null;s.logical={token,next:'first',proof:null,evidence:null};}
    }
    const combined=AbortSignal.any([s.controller.signal,...(signal?[signal]:[])]);
    const guard=()=>this.#session===s&&!s.invalid&&!s.stopping&&!this.#quarantined&&!combined.aborted&&
      (!s.metadata||s.metadata.usable)&&allowed(stillAllowed);
    const p=this.#run(s,{signal:combined,stillAllowed:guard},phase);
    s.active=p;
    try{
      let value=await p;
      combined.throwIfAborted();
      if(!guard())throw error('OBSERVATION_CANCELLED');
      if(this.requiresObservationEpoch){
        if(phase==='publish'){
          if(this.#enableL2&&s.logical.evidence)
            s.latest={proof:s.logical.proof,evidence:s.logical.evidence,types:s.logical.types,at:performance.now()};
          s.logical=null;
        }else{
          if(this.#enableL2){
            const privateResult=takeL2Evidence(value);value=privateResult.publicValue;
            if(phase==='second'){s.logical.evidence=privateResult.evidence;s.logical.types=privateResult.types;}
          }else if(Object.hasOwn(value,'l2Evidence'))throw error('OBSERVATION_L2_EVIDENCE_INVALID');
          s.logical.next=phase==='first'?'second':'publish';
        }
      }
      return value;
    }catch(e){
      if(this.#probeMode!=='one-shot')await this.#invalidate(s);
      throw e;
    }finally{if(s.active===p)s.active=null;}
  }
  // Explicit trusted-host methods. Not reachable from ComputerControl.execute.
  // One binding per accepted observe, no cached COM object or reusable action lease.
  async bindTarget(owner,runtimeId,options){
    return this.#target(owner,{runtimeId},options,true);
  }
  async readTarget(owner,token,options){
    return this.#target(owner,{token},options,false);
  }
  async #target(owner,selector,{signal,stillAllowed}={},bind){
    const s=this.#session;
    if(!this.#enableL2||!s||s.owner!==owner||s.invalid||s.stopping||this.#quarantined)
      throw error('OBSERVATION_L2_UNAVAILABLE');
    if(s.active||s.logical)throw error('OBSERVATION_BUSY');
    if(signal?.aborted||!allowed(stillAllowed)){
      await this.#invalidate(s);throw error('OBSERVATION_CANCELLED');
    }
    const latest=s.latest;
    if(!latest||performance.now()-latest.at>=30000){
      s.latest=null;s.binding=null;if(s.l2)await this.#invalidate(s);throw error('OBSERVATION_L2_UNAVAILABLE');
    }
    let runtimeId,digest,type;
    if(bind){
      s.binding=null;
      runtimeId=selector.runtimeId;
      if(!validL2Runtime(runtimeId)||!latest.evidence.has(runtimeId)){
        if(s.l2)await this.#invalidate(s);throw error('OBSERVATION_L2_UNSUPPORTED');
      }
      digest=latest.evidence.get(runtimeId);type=latest.types.get(runtimeId);
    }else{
      if(!s.binding||selector.token!==s.binding.token)throw error('OBSERVATION_L2_UNAVAILABLE');
      ({runtimeId,digest,type}=s.binding);
      if(this.#l2Mode==='resident'&&(!s.l2?.usable||s.l2Reads>=this.#l2MaxReads||performance.now()>=s.l2Deadline)){
        await this.#invalidate(s);throw error('OBSERVATION_L2_UNAVAILABLE');
      }
    }
    const combined=AbortSignal.any([s.controller.signal,...(signal?[signal]:[])]);
    const guard=()=>this.#session===s&&!s.invalid&&!s.stopping&&!this.#quarantined&&!combined.aborted&&
      s.latest===latest&&performance.now()-latest.at<30000&&s.metadata?.usable===true&&
      (s.l2Deadline===null||performance.now()<s.l2Deadline)&&allowed(stillAllowed);
    s.logical={proof:latest.proof};
    const options={signal:combined,stillAllowed:guard};
    const p=(async()=>{
      const resident=this.#l2Mode==='resident';
      if(bind&&s.l2)await this.#closeL2(s,true);
      const identity=await this.#probe(s,options);
      combined.throwIfAborted();if(!guard())throw error('OBSERVATION_CANCELLED');
      if(!s.l2){
        if(resident&&!bind)throw error('OBSERVATION_L2_UNAVAILABLE');
        const mode=(type==='edit'?'--l2-edit':'--l2')+(resident?'-resident':'');
        s.l2Retiring=false;
        const startedAt=performance.now();
        s.l2=this.#launch([mode,identity.windowId,identity.processId,identity.startedAtTicks,this.#hostPid,this.#hostBorn,runtimeId,digest],resident?()=>this.#l2Fault(s):undefined);
        s.l2Reads=0;
        if(resident){
          // Absolute bound on idle lifetime, never extend the accepted L3 lease.
          s.l2Deadline=Math.min(startedAt+this.#l2LifetimeMs,latest.at+30000);
          const remaining=Math.max(1,s.l2Deadline-performance.now());
          s.l2Timer=setTimeout(()=>this.#l2Fault(s),remaining);
          s.l2Timer.unref?.();
        }
      }
      const lane=s.l2;
      let raw;
      try{raw=await lane.read(options);s.l2Reads++;}
      finally{if(!resident)await this.#closeL2(s);}
      if(!resident&&lane.exitCode!==0)throw error('OBSERVATION_L2_WORKER_FAILED');
      const result=parseL2Result(raw,identity,type);
      if(resident&&result.status!=='matched')await this.#closeL2(s,true);
      await this.#probe(s,options);
      // Construct limited projection before last independent metadata gate.
      const projection=Object.freeze({...result,readOnly:true,kind:type+'-state'});
      await this.#probe(s,options);
      if(resident&&result.status==='matched'&&!lane.usable)throw error('OBSERVATION_L2_WORKER_FAILED');
      return projection;
    })();
    s.active=p;
    try{
      const result=await p;combined.throwIfAborted();if(!guard())throw error('OBSERVATION_CANCELLED');
      if(result.status!=='matched'){s.binding=null;s.latest=null;return result;}
      if(!bind)return result;
      const token=Object.freeze({});s.binding={token,runtimeId,digest,type};
      return Object.freeze({...result,token});
    }catch(e){await this.#invalidate(s);throw e;}
    finally{if(s.active===p)s.active=null;s.logical=null;}
  }
  async abandonObservation(owner){
    const s=this.#session;
    if(this.requiresObservationEpoch&&s?.owner===owner&&s.logical&&!s.stopping)await this.#invalidate(s);
  }
  end(owner){
    const s=this.#session;
    if(!s)return Promise.resolve();
    if(s.owner!==owner)return Promise.reject(error('OBSERVATION_OWNER_INVALID'));
    if(this.#closing)return this.#closing;
    s.stopping=true;s.latest=null;s.binding=null;
    s.controller.abort(error('OBSERVATION_CANCELLED'));
    this.#closing=Promise.resolve().then(async()=>{
      try{
        await this.#retire(s);
        if(s.active)await s.active.catch(()=>{});
        if(s.probe||s.metadata||s.l2||this.#quarantined||this.#coordinator.status().active)
          throw error('OBSERVATION_CLOSE_UNCONFIRMED');
        this.#session=null;
      }catch{
        this.#quarantined=true;
        throw error('OBSERVATION_CLOSE_UNCONFIRMED');
      }finally{this.#closing=null;}
    });
    return this.#closing;
  }
  status(){
    return {active:Boolean(this.#session),invalid:Boolean(this.#session?.invalid),
      closing:Boolean(this.#closing),quarantined:this.#quarantined,
      inFlight:Boolean(this.#session?.active),probePresent:Boolean(this.#session?.probe),
      metadataPresent:Boolean(this.#session?.metadata),probeMode:this.#probeMode,
      l2Present:Boolean(this.#session?.l2),targetedMode:this.#l2Mode,l2Reads:this.#session?.l2Reads??0,
      logicalPending:Boolean(this.#session?.logical),monitorReady:Boolean(this.#session?.metadata?.usable&&this.#session?.monitorGeneration!=null&&!this.#session?.invalid),
      callbackLagMs:this.#session?.lastCallbackLagMs??null,
      coordinator:this.#coordinator.status()};
  }
}
