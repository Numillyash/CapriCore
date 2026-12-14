// SPDX-License-Identifier: GPL-3.0-only
// Host-owned session boundary. Deliberately not connected to the public tools.
// Each host has exactly one coordinator, and supplies trusted identity proof.
import { ResidentObservationLifecycle } from './observation-lifecycle.mjs';
const error=code=>Object.assign(new Error(code),{code});
const allowed=fn=>{try{return fn()===true;}catch{return false;}};
export class ObservationSessionCoordinator{
  #factory;
  #policy;
  #now;
  #session=null;
  #closing=null;
  #quarantined=false;
  constructor({open,policy,now}){
    this.#factory=open;this.#policy=policy;this.#now=now;
  }
  begin(owner){
    if(owner===null||typeof owner!=='object')throw error('OBSERVATION_OWNER_INVALID');
    if(this.#session||this.#closing||this.#quarantined)throw error('OBSERVATION_SESSION_UNAVAILABLE');
    this.#session={owner,stopping:false,active:null,manager:new ResidentObservationLifecycle({
      open:this.#factory,policy:this.#policy,...(this.#now&&{now:this.#now})
    })};
  }
  async read(owner,{identity,signal,stillAllowed}={}){
    const s=this.#session;
    if(!s||s.owner!==owner||s.stopping||this.#quarantined||!allowed(stillAllowed))
      throw error('OBSERVATION_SESSION_UNAVAILABLE');
    if(s.active)throw error('OBSERVATION_BUSY');
    const guard=()=>this.#session===s&&!s.stopping&&!this.#quarantined&&allowed(stillAllowed);
    // Promise is stored before returning control to any other host call.
    const p=s.manager.read({identity,signal,stillAllowed:guard});
    s.active=p;
    try{
      const value=await p;
      signal?.throwIfAborted();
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
    this.#closing=Promise.resolve().then(async()=>{
      try{
        await s.manager.stop();
        // Lifecycle stop confirms child closure. Drain the old read too, so no
        // old session's continuation can be mistaken for a successor result.
        if(s.active)await s.active.catch(()=>{});
        const status=s.manager.status();
        if(status.workerPresent||status.inFlight||status.quarantined)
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
    return {active:Boolean(this.#session),closing:Boolean(this.#closing),quarantined:this.#quarantined,
      lifecycle:this.#session?.manager.status()??null};
  }
}
