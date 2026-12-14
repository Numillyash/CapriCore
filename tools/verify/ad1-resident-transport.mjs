// SPDX-License-Identifier: GPL-3.0-only
// Owned Sandbox process only. No fallback or automatic restart.
export function decodeResidentFrame(line,id){
  if(typeof line!=='string'||!Number.isSafeInteger(id)||id<1)throw Error('resident-frame');
  const prefix=String(id)+' ';
  if(!line.startsWith(prefix)||line.length-prefix.length>65536)throw Error('resident-id-or-limit');
  const v=JSON.parse(line.slice(prefix.length));
  if(!v||v.ok!==true||typeof v.windowId!=='string'||typeof v.processId!=='string'||
    typeof v.startedAtTicks!=='string'||!Array.isArray(v.untrustedControls))throw Error('resident-payload');
  return v;
}
export class PilotTransport{
  constructor(child,{timeoutMs=12000,stillAllowed=()=>true}={}){
    Object.assign(this,{child,timeoutMs,stillAllowed,id:0,pending:null,dead:false,buffer:'',closed:false,stopping:false});
    this.closure=new Promise(resolve=>child.once('close',(code,signal)=>{
      this.closed=true;this.exitCode=code;this.exitSignal=signal;
      this.fail('resident-closed');resolve();
    }));
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',chunk=>{
      if(this.dead){if(this.stopping)this.unexpectedOutput=true;return;}
      this.buffer+=chunk;
      if(this.buffer.length>65550)return this.fail('resident-frame-limit');
      const end=this.buffer.indexOf('\n');
      if(!this.pending)return this.fail('resident-unsolicited');
      if(end<0)return;
      const p=this.pending,line=this.buffer.slice(0,end).replace(/\r$/,'');
      if(end!==this.buffer.length-1)return this.fail('resident-extra-frame');
      this.buffer='';
      try{
        p.signal?.throwIfAborted();
        if(!this.stillAllowed())throw Error('resident-revoked');
        const v=decodeResidentFrame(line,p.id);
        this.clear(p);p.resolve(v);
      }catch{this.fail('resident-invalid-or-revoked');}
    });
    child.stderr.on('data',()=>{this.unexpectedOutput=true;this.fail('resident-stderr');});
    child.on('error',()=>this.fail('resident-process-error'));
    child.stdin.on('error',()=>this.fail('resident-stdin'));
  }
  clear(p){
    clearTimeout(p.timer);clearInterval(p.poll);
    p.signal?.removeEventListener('abort',p.abort);this.pending=null;
  }
  fail(code){
    this.dead=true;
    const p=this.pending;
    if(p){this.clear(p);p.reject(Object.assign(Error(code),{safeCode:code}));}
    if(!this.closed&&!this.killed){this.killed=true;try{this.child.kill();}catch{}}
  }
  read({signal}={}){
    signal?.throwIfAborted();
    if(this.dead||this.pending||!this.stillAllowed())throw Error('resident-unavailable');
    const id=++this.id;
    return new Promise((resolve,reject)=>{
      const p={id,signal,resolve,reject,abort:()=>this.fail('resident-cancelled')};
      this.pending=p;
      p.timer=setTimeout(()=>this.fail('resident-timeout'),this.timeoutMs);
      p.poll=setInterval(()=>{
        try{if(!this.stillAllowed())this.fail('resident-revoked');}
        catch{this.fail('resident-revoked');}
      },100);
      signal?.addEventListener('abort',p.abort,{once:true});
      if(signal?.aborted)return p.abort();
      try{this.child.stdin.write(String(id)+'\n');}catch{this.fail('resident-write');}
    });
  }
  async close(){
    if(!this.dead){
      if(this.pending)this.fail('resident-stop');
      else{this.stopping=true;this.dead=true;this.child.stdin.end();}
    }
    const wait=async()=>{
      let timer;
      try{await Promise.race([this.closure,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('resident-close-timeout')),3000);})]);}
      finally{clearTimeout(timer);}
    };
    try{await wait();}catch{this.fail('resident-close-timeout');await wait();}
    if(!this.closed)throw Error('resident-unconfirmed-close');
  }
}
