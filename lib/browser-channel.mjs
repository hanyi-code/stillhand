import net from 'node:net';import fs from 'node:fs/promises';import path from 'node:path';import {randomUUID,randomBytes,timingSafeEqual} from 'node:crypto';import {setTimeout as delay} from 'node:timers/promises';
import {sessionDirectory,endpointFor,extensionId,jsonLines,browserError} from './browser-common.mjs';
import {ensureManagedBrowser} from './managed-browser.mjs';

export class BrowserChannel{
 constructor({directory=sessionDirectory(),waitMs=1800,timeoutMs=15000}={}){this.directory=directory;this.waitMs=waitMs;this.timeoutMs=timeoutMs;this.connections=new Map();this.pending=new Map();this.sockets=new Set();this.id=randomUUID();this.token=randomBytes(32).toString('hex');}
 async start(){if(this.closed)throw browserError('SESSION_ENDED','Browser channel ended.');if(this.starting)return this.starting;this.starting=(async()=>{
  await fs.mkdir(this.directory,{recursive:true,mode:0o700});this.expectedExtension=await extensionId();this.endpoint=endpointFor(this.directory,this.id);this.server=net.createServer(socket=>this.accept(socket));
  await new Promise((resolve,reject)=>{this.server.once('error',reject);this.server.listen(this.endpoint,resolve);});if(process.platform!=='win32')await fs.chmod(this.endpoint,0o600);
  this.file=path.join(this.directory,this.id+'.json');const temporary=this.file+'.tmp';await fs.writeFile(temporary,JSON.stringify({protocol:1,id:this.id,pid:process.pid,endpoint:this.endpoint,token:this.token}),{mode:0o600,flag:'wx'});await fs.rename(temporary,this.file);
 })();try{await this.starting;}catch(e){this.starting=undefined;throw e;}}
 accept(socket){this.sockets.add(socket);let profile;const timer=setTimeout(()=>socket.destroy(),2000);socket.on('error',()=>{});
  socket.on('close',()=>{clearTimeout(timer);this.sockets.delete(socket);if(profile&&this.connections.get(profile)===socket)this.connections.delete(profile);for(const [id,p]of this.pending)if(p.socket===socket){clearTimeout(p.timer);this.pending.delete(id);p.reject(browserError('BROWSER_RESULT_UNKNOWN','Browser channel closed; inspect fresh state before any further input. No request was replayed.'));}});
  jsonLines(socket,message=>{
   if(!profile){const supplied=typeof message.token==='string'?Buffer.from(message.token):Buffer.alloc(0),expected=Buffer.from(this.token);if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected)||message.extension_id!==this.expectedExtension||!/^[a-f0-9-]{36}$/.test(message.profile_id??'')){socket.destroy();return;}profile=message.profile_id;clearTimeout(timer);this.connections.get(profile)?.destroy();this.connections.set(profile,socket);socket.write(JSON.stringify({hello:true,session_id:this.id})+'\n');return;}
   const p=this.pending.get(message.id);if(!p||p.socket!==socket)return;clearTimeout(p.timer);this.pending.delete(message.id);message.error?p.reject(browserError(message.error.code??'BROWSER_ERROR',message.error.message??'Browser action failed.')):p.resolve(message.result);
  },()=>socket.destroy());
 }
 async connected(signal){await this.start();const managed=await ensureManagedBrowser(path.dirname(this.directory),{signal});const deadline=performance.now()+(managed?15000:this.waitMs);while(!this.connections.size&&performance.now()<deadline&&!this.closed){if(signal?.aborted)throw browserError('REQUEST_CANCELLED','Cancelled before browser dispatch.');await delay(30);}if(managed&&!this.connections.size)throw browserError('HEADLESS_BRIDGE_UNAVAILABLE','The managed browser started but its companion did not connect. Rerun the headless installer and check native messaging registration. No input was sent.');return[...this.connections.keys()];}
 async call(name,args={}, {signal}={}){
  const profiles=await this.connected(signal);if(signal?.aborted)throw browserError('REQUEST_CANCELLED','Cancelled before browser dispatch.');
  if(name==='browser_tabs'){if(!profiles.length)return{status:'extension_unavailable',profiles:[],setup:'Install and enable Stillhand Companion and its native messaging host.'};const results=await Promise.allSettled(profiles.map(async profile_id=>({profile_id,...await this.request(profile_id,'tabs',{},signal)})));if(signal?.aborted)throw browserError('REQUEST_CANCELLED','Browser discovery was cancelled.');const available=results.flatMap(r=>r.status==='fulfilled'?[r.value]:[]),unavailable_profiles=results.flatMap((r,i)=>r.status==='rejected'?[{profile_id:profiles[i],code:r.reason?.code??'BROWSER_REQUEST_FAILED'}]:[]);return{status:available.length?'connected':'extension_unavailable',profiles:available,...(unavailable_profiles.length?{unavailable_profiles}:{})};}
  if(!profiles.includes(args.profile_id))throw browserError('BROWSER_PROFILE_UNAVAILABLE','Discover connected browser profiles with browser_tabs.');
  return this.request(args.profile_id,name==='browser_observe'?'observe':name==='browser_open'?'open':'action',args,signal);
 }
 request(profile,method,args,signal){if(signal?.aborted)throw browserError('REQUEST_CANCELLED','Cancelled before browser dispatch.');const socket=this.connections.get(profile);if(!socket)throw browserError('BROWSER_PROFILE_UNAVAILABLE','Browser profile disconnected.');const id=randomUUID();return new Promise((resolve,reject)=>{
  const finish=(fn,value)=>{signal?.removeEventListener('abort',cancel);fn(value);};
  const cancel=()=>{const p=this.pending.get(id);if(!p)return;clearTimeout(p.timer);this.pending.delete(id);finish(reject,browserError(['action','open'].includes(method)?'INPUT_RESULT_UNKNOWN':'REQUEST_CANCELLED','Request cancelled; inspect fresh browser state and do not replay automatically.'));};
  const timer=setTimeout(()=>{this.pending.delete(id);finish(reject,browserError('BROWSER_RESULT_UNKNOWN','Browser deadline exceeded; inspect fresh state. No input is replayed.'));},this.timeoutMs);
  this.pending.set(id,{socket,timer,resolve:r=>finish(resolve,r),reject:e=>finish(reject,e)});signal?.addEventListener('abort',cancel,{once:true});
  socket.write(JSON.stringify({id,method,args,session_id:this.id})+'\n',e=>{if(e)socket.destroy();});
 });}
 async close(){this.closed=true;await this.starting?.catch(()=>{});for(const socket of this.sockets)socket.destroy();if(this.server)await new Promise(resolve=>this.server.close(resolve));if(this.file)await fs.unlink(this.file).catch(e=>{if(e.code!=='ENOENT')throw e;});}
}
