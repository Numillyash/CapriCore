// SPDX-License-Identifier: GPL-3.0-only
// Internal trusted host composition. Not a tool, no public action dispatch.
// All production callers use actual process.pid and the in-memory build receipt.
import {spawn} from 'node:child_process';
import path from 'node:path';
import {verifyResidentObservation} from './observation-provision.mjs';
import {ResidentObservationTransport} from './observation-transport.mjs';
import {ObservationSessionCoordinator} from './observation-session.mjs';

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
  constructor({receipt,policy,spawnChild=spawn,verifyArtifact=verifyResidentObservation}){
    if(!receipt||typeof receipt.directory!=='string'||!path.isAbsolute(receipt.directory)||
      typeof spawnChild!=='function'||typeof verifyArtifact!=='function')
      throw error('OBSERVATION_FACTORY_INVALID');
    this.#receipt=Object.freeze({...receipt});this.#spawn=spawnChild;this.#verify=verifyArtifact;
    this.#coordinator=new ObservationSessionCoordinator({policy,open:({identity})=>{
      const s=this.#session;
      if(!s||s.stopping||s.invalid||this.#quarantined||!this.#hostBorn)
        throw error('OBSERVATION_SESSION_UNAVAILABLE');
      return this.#launch([identity.windowId,identity.processId,identity.startedAtTicks,this.#hostPid,this.#hostBorn]);
    }});
  }
  #launch(args){
    const exe=this.#verify(this.#receipt);
    const windows=process.env.SystemRoot??'C:\\Windows';
    const child=this.#spawn(exe,args,{stdio:['pipe','pipe','pipe'],windowsHide:true,shell:false,
      env:{SystemRoot:windows,WINDIR:windows,PATH:path.join(windows,'System32'),
        TEMP:this.#receipt.directory,TMP:this.#receipt.directory}});
    // Trusted spawn factory returns a real owned child with all three streams.
    return new ResidentObservationTransport(child);
  }
  begin(owner){
    if(this.#session||this.#closing||this.#quarantined)
      throw error('OBSERVATION_SESSION_UNAVAILABLE');
    this.#coordinator.begin(owner);
    this.#session={owner,controller:new AbortController(),active:null,probe:null,stopping:false,invalid:false};
  }
  async #probe(s,options){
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
  async #invalidate(s){
    s.invalid=true;
    try{await this.#coordinator.end(s.owner);}
    catch{this.#quarantined=true;throw error('OBSERVATION_CLOSE_UNCONFIRMED');}
  }
  async #run(s,options){
    let before;
    try{before=await this.#probe(s,options);}
    catch(e){await this.#invalidate(s);throw e;}
    let value;
    try{
      value=await this.#coordinator.read(s.owner,{...options,identity:before});
    }catch(e){
      if(this.#coordinator.status().lifecycle?.quarantined)this.#quarantined=true;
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
  async read(owner,{signal,stillAllowed}={}){
    const s=this.#session;
    if(!s||s.owner!==owner||s.invalid||s.stopping||this.#quarantined||!allowed(stillAllowed))
      throw error('OBSERVATION_SESSION_UNAVAILABLE');
    if(s.active)throw error('OBSERVATION_BUSY');
    signal?.throwIfAborted();
    const combined=AbortSignal.any([s.controller.signal,...(signal?[signal]:[])]);
    const guard=()=>this.#session===s&&!s.invalid&&!s.stopping&&!this.#quarantined&&!combined.aborted&&allowed(stillAllowed);
    const p=this.#run(s,{signal:combined,stillAllowed:guard});
    s.active=p;
    try{
      const value=await p;
      combined.throwIfAborted();
      if(!guard())throw error('OBSERVATION_CANCELLED');
      return value;
    }finally{if(s.active===p)s.active=null;}
  }
  end(owner){
    const s=this.#session;
    if(!s)return Promise.resolve();
    if(s.owner!==owner)return Promise.reject(error('OBSERVATION_OWNER_INVALID'));
    if(this.#closing)return this.#closing;
    s.stopping=true;
    s.controller.abort(error('OBSERVATION_CANCELLED'));
    this.#closing=Promise.resolve().then(async()=>{
      try{
        await this.#coordinator.end(owner);
        if(s.active)await s.active.catch(()=>{});
        if(s.probe||this.#quarantined||this.#coordinator.status().active)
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
      coordinator:this.#coordinator.status()};
  }
}
