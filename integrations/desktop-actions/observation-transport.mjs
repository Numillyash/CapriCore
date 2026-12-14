// SPDX-License-Identifier: GPL-3.0-only
// Internal, read-only transport for a trusted, already spawned owned child.
// Wire protocol: decimal increasing sequence + LF; reply: sequence + space +
// stock computer_state JSON + LF (CRLF accepted). No action arguments.
const maxPayload=65536;
const maxFrame=maxPayload+12;
const error=code=>Object.assign(new Error(code),{code});
const allowed=fn=>{try{return fn()===true;}catch{return false;}};
export function decodeObservationFrame(line,id){
  if(typeof line!=='string'||!Number.isSafeInteger(id)||id<1||id>9999999999||
     line.length>maxFrame)throw error('OBSERVATION_FRAME_INVALID');
  const prefix=String(id)+' ';
  if(!line.startsWith(prefix)||line.length-prefix.length>maxPayload)
    throw error('OBSERVATION_FRAME_INVALID');
  let value;
  try{value=JSON.parse(line.slice(prefix.length));}catch{throw error('OBSERVATION_FRAME_INVALID');}
  if(!value||value.ok!==true||!Array.isArray(value.untrustedControls)||
     !['windowId','processId','startedAtTicks'].every(k=>typeof value[k]==='string'&&/^[1-9]\d{0,19}$/u.test(value[k])))
    throw error('OBSERVATION_FRAME_INVALID');
  return value;
}
export class ResidentObservationTransport{
  #child;
  #timeout;
  #poll;
  #closeTimeout;
  #id=0;
  #pending=null;
  #buffer='';
  #dead=false;
  #closed=false;
  #exitCode=null;
  #killRequested=false;
  #closure;
  #closing=null;
  #onFatal;
  constructor(child,{timeoutMs=12000,pollMs=100,closeTimeoutMs=3000,onFatal=()=>{}}={}){
    // Validate configuration before attaching; factory must validate before spawn.
    if(![timeoutMs,pollMs,closeTimeoutMs].every(n=>Number.isSafeInteger(n)&&n>0&&n<=60000))
      throw error('OBSERVATION_TRANSPORT_POLICY_INVALID');
    if(typeof onFatal!=='function')throw error('OBSERVATION_TRANSPORT_POLICY_INVALID');
    this.#onFatal=onFatal;
    this.#child=child;this.#timeout=timeoutMs;this.#poll=pollMs;this.#closeTimeout=closeTimeoutMs;
    this.#closure=new Promise(resolve=>child.once('close',(code)=>{
      this.#exitCode=code;this.#closed=true;this.#fail('OBSERVATION_WORKER_CLOSED');resolve();
    }));
    child.on('error',()=>this.#fail('OBSERVATION_WORKER_ERROR'));
    child.stdin.on('error',()=>this.#fail('OBSERVATION_STDIN_ERROR'));
    child.stdout.on('error',()=>this.#fail('OBSERVATION_STDOUT_ERROR'));
    child.stderr.on('error',()=>this.#fail('OBSERVATION_STDERR_ERROR'));
    child.stderr.on('data',()=>this.#fail('OBSERVATION_STDERR'));
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',chunk=>this.#receive(chunk));
  }
  get closed(){return this.#closed;}
  get usable(){return !this.#dead&&!this.#closed;}
  get exitCode(){return this.#exitCode;}
  #clear(p){
    clearTimeout(p.timer);clearInterval(p.poll);
    p.signal?.removeEventListener('abort',p.abort);
    this.#pending=null;
  }
  #kill(){
    if(!this.#closed&&!this.#killRequested){
      this.#killRequested=true;
      try{this.#child.kill();}catch{}
    }
  }
  #fail(code){
    const notify=!this.#dead;
    this.#dead=true;this.#buffer='';
    const p=this.#pending;
    if(p){this.#clear(p);p.reject(error(code));}
    this.#kill();
    if(notify){try{this.#onFatal(code);}catch{}}
  }
  #receive(chunk){
    if(this.#dead)return;
    const p=this.#pending;
    if(!p||this.#buffer.length+chunk.length>maxFrame+2)
      return this.#fail('OBSERVATION_FRAME_INVALID');
    this.#buffer+=chunk;
    const end=this.#buffer.indexOf('\n');
    if(end<0)return;
    if(end!==this.#buffer.length-1)return this.#fail('OBSERVATION_FRAME_INVALID');
    const line=this.#buffer.slice(0,end).replace(/\r$/u,'');
    this.#buffer='';
    if(p.signal?.aborted||!allowed(p.stillAllowed))
      return this.#fail('OBSERVATION_CANCELLED');
    let value;
    try{value=decodeObservationFrame(line,p.id);}
    catch{return this.#fail('OBSERVATION_FRAME_INVALID');}
    this.#clear(p);p.resolve(value);
  }
  async read({signal,stillAllowed}={}){
    signal?.throwIfAborted();
    if(this.#dead||this.#closed||this.#pending||!allowed(stillAllowed))
      throw error('OBSERVATION_TRANSPORT_UNAVAILABLE');
    if(this.#id>=9999999999){this.#fail('OBSERVATION_SEQUENCE_EXHAUSTED');throw error('OBSERVATION_SEQUENCE_EXHAUSTED');}
    const id=++this.#id;
    return new Promise((resolve,reject)=>{
      const p={id,signal,stillAllowed,resolve,reject,abort:()=>this.#fail('OBSERVATION_CANCELLED')};
      this.#pending=p;
      p.timer=setTimeout(()=>this.#fail('OBSERVATION_TIMEOUT'),this.#timeout);
      p.poll=setInterval(()=>{
        if(signal?.aborted||!allowed(stillAllowed))this.#fail('OBSERVATION_CANCELLED');
      },this.#poll);
      signal?.addEventListener('abort',p.abort,{once:true});
      if(signal?.aborted||!allowed(stillAllowed))return p.abort();
      try{this.#child.stdin.write(String(id)+'\n');}
      catch{this.#fail('OBSERVATION_STDIN_ERROR');}
    });
  }
  close(){
    if(!this.#closing)this.#closing=this.#close();
    return this.#closing;
  }
  async #close(){
    if(this.#closed)return;
    if(!this.#dead){
      if(this.#pending)this.#fail('OBSERVATION_CANCELLED');
      else{
        this.#dead=true;
        try{this.#child.stdin.end();}catch{this.#kill();}
      }
    }
    const wait=async()=>{
      let timer;
      try{await Promise.race([this.#closure,new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(error('OBSERVATION_CLOSE_UNCONFIRMED')),this.#closeTimeout);
      })]);}finally{clearTimeout(timer);}
    };
    try{await wait();}catch{this.#kill();await wait();}
    if(!this.#closed)throw error('OBSERVATION_CLOSE_UNCONFIRMED');
  }
}
