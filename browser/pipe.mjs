import {browserError} from '../lib/browser-common.mjs';

// Chrome's inherited debugging pipes use NUL-delimited JSON, not a network port.
export class BrowserPipe {
  constructor(input, output, {timeoutMs=15000, limit=16*1024*1024}={}) {
    this.input=input; this.timeoutMs=timeoutMs; this.limit=limit; this.sequence=0;
    this.pending=new Map(); this.buffer=Buffer.alloc(0);
    output.on('data', chunk=>this.receive(chunk));
    output.on('end', ()=>this.close());
    output.on('error', ()=>this.close());
    input.on('error', ()=>this.close());
  }
  call(method, params={}) {
    if(this.closed) return Promise.reject(browserError('HEADLESS_DISCONNECTED','Managed browser disconnected. No request was replayed.'));
    if(this.pending.size>=32) return Promise.reject(browserError('HEADLESS_BUSY','Managed browser setup is busy.'));
    const id=++this.sequence;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.pending.delete(id);reject(browserError('HEADLESS_TIMEOUT','Managed browser setup timed out.'));},this.timeoutMs);
      this.pending.set(id,{resolve,reject,timer});
      this.input.write(JSON.stringify({id,method,params})+'\0', error=>{if(error)this.close();});
    });
  }
  receive(chunk) {
    this.buffer=Buffer.concat([this.buffer,chunk]);
    for(let end;(end=this.buffer.indexOf(0))!==-1;) {
      if(end>this.limit){this.close();return;}
      const raw=this.buffer.subarray(0,end); this.buffer=this.buffer.subarray(end+1);
      let message; try{message=JSON.parse(raw.toString('utf8'));}catch{this.close();return;}
      const request=this.pending.get(message.id); if(!request)continue;
      clearTimeout(request.timer); this.pending.delete(message.id);
      if(message.error)request.reject(browserError('HEADLESS_PROTOCOL_ERROR','The browser rejected managed setup. Check that its version supports extension loading.'));
      else request.resolve(message.result);
    }
    if(this.buffer.length>this.limit)this.close();
  }
  close() {
    if(this.closed)return; this.closed=true;
    for(const request of this.pending.values()) {
      clearTimeout(request.timer);
      request.reject(browserError('HEADLESS_DISCONNECTED','Managed browser disconnected. No request was replayed.'));
    }
    this.pending.clear(); this.input.destroy();
  }
}
