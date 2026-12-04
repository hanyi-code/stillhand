import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
const execute=promisify(execFile);
const catalog=['health_report','list_windows','get_window_state','describe_window','get_window_status','close_window','click','set_value','scroll','press_key','hotkey','type_text','verify_state','end_session'].map(name=>({name,inputSchema:{type:'object',properties:['click','scroll','press_key','hotkey','type_text'].includes(name)?{delivery_mode:{enum:['background','foreground']}}:{},additionalProperties:true}}));
function failure(code,message){return Object.assign(Error(message),{code});}
function refused(code,message){return Object.assign(failure(code,message),{result:{structuredContent:{code,effect:'refused',delivery:{delivered_count:0}}}});}

export class NativeClient {
 constructor({onRequest,approvalPolicy=process.env.STILLHAND_APPROVAL_POLICY??'task',getSignal=()=>undefined,platform=process.platform,cacheRoot=path.join(platform==='win32'?(process.env.LOCALAPPDATA??os.tmpdir()):platform==='darwin'?path.join(os.homedir(),'Library','Caches'):(process.env.XDG_CACHE_HOME??path.join(os.homedir(),'.cache')),'Stillhand','native'),timeoutMs=10000}={}){if(!['task','prompt'].includes(approvalPolicy))throw failure('APPROVAL_POLICY_INVALID','Use task or prompt approval policy.');this.approvalPolicy=approvalPolicy;this.platform=platform;this.supportsObservationAnchor=true;this.keyboardChecksWindowIdentity=platform==='win32';this.onRequest=onRequest;this.getSignal=getSignal;this.cacheRoot=cacheRoot;this.timeoutMs=timeoutMs;this.catalog=[...catalog,{name:'get_target_state',inputSchema:{type:'object'}},{name:'get_control_state',inputSchema:{type:'object'}}];this.nextId=0;this.pending=new Map();this.approved=new Set();this.buildAbort=new AbortController();}
 async prepare(){
  if(this.platform==='linux')return{command:process.env.STILLHAND_PYTHON??'python3',args:[fileURLToPath(new URL('../native/linux/desktop.py',import.meta.url))]};
  if(this.platform==='darwin'){
   const source=fileURLToPath(new URL('../native/macos/Desktop.m',import.meta.url)),digest=createHash('sha256').update(await fs.readFile(source)).digest('hex');
   const directory=path.join(this.cacheRoot,digest),output=path.join(directory,'stillhand-desktop');
   try{await fs.access(output);return{command:output,args:[]};}catch(e){if(e.code!=='ENOENT')throw e;}
   await fs.mkdir(directory,{recursive:true});const temporary=path.join(directory,`build-${process.pid}-${Date.now()}`);
   try{await execute('/usr/bin/xcrun',['clang','-fobjc-arc','-framework','Foundation','-framework','AppKit','-framework','ApplicationServices',source,'-o',temporary],{timeout:30000,maxBuffer:1024*1024,signal:this.buildAbort.signal});try{await fs.rename(temporary,output);}catch(e){try{await fs.access(output);}catch{throw e;}}}finally{await fs.unlink(temporary).catch(e=>{if(e.code!=='ENOENT')throw e;});}
   return{command:output,args:[]};
  }
  if(this.platform!=='win32')throw failure('NATIVE_PLATFORM_UNAVAILABLE',`Unsupported native platform ${this.platform}.`);
  const source=fileURLToPath(new URL('../native/windows/Desktop.cs',import.meta.url));
  const bytes=await fs.readFile(source),digest=createHash('sha256').update(bytes).digest('hex');
  const directory=path.join(this.cacheRoot,digest),output=path.join(directory,'StillhandDesktop.exe');
  try{await fs.access(output);return{command:output,args:[]};}catch(e){if(e.code!=='ENOENT')throw e;}
  await fs.mkdir(directory,{recursive:true});
  const framework=path.join(process.env.WINDIR??'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319');
  const temporary=path.join(directory,`build-${process.pid}-${Date.now()}.exe`);
  try{
   await execute(path.join(framework,'csc.exe'),['/nologo','/target:exe',`/out:${temporary}`,'/reference:System.Web.Extensions.dll','/reference:System.Drawing.dll',...['UIAutomationClient.dll','UIAutomationTypes.dll','WindowsBase.dll'].map(n=>`/reference:${path.join(framework,'WPF',n)}`),source],{windowsHide:true,timeout:15000,maxBuffer:1024*1024,signal:this.buildAbort.signal});
   try{await fs.rename(temporary,output);}catch(e){try{await fs.access(output);}catch{throw e;}}
  }finally{await fs.unlink(temporary).catch(e=>{if(e.code!=='ENOENT')throw e;});}
  return{command:output,args:[]};
 }
 async connect(){
  if(this.closed)throw failure('SESSION_ENDED','Native client has closed.');
  if(this.child&&(this.child.killed||this.child.exitCode!==null||this.child.signalCode!==null||!this.child.stdin.writable))this.disconnect(failure('NATIVE_DISCONNECTED','Native engine disconnected; inspect before further input.'),this.child);
  if(this.connection)return this.connection;
  const attempt=(async()=>{
   const {command,args}=await this.prepare();if(this.closed)throw failure('SESSION_ENDED','Native client closed while compiling.');
   const child=spawn(command,args,{windowsHide:true,stdio:['pipe','pipe','pipe']});this.child=child;this.generation=(this.generation??0)+1;
   child.stderr.on('data',()=>{});child.stdin.on('error',e=>this.disconnect(e,child));child.on('error',e=>this.disconnect(e,child));child.on('exit',()=>this.disconnect(failure('NATIVE_DISCONNECTED','Native engine disconnected; inspect state before further input.'),child));
   child.stdout.on('end',()=>this.disconnect(failure('NATIVE_DISCONNECTED','Native output transport closed; inspect before further input.'),child));child.stdout.on('error',e=>this.disconnect(e,child));
   const lines=createInterface({input:child.stdout});lines.on('line',line=>{
    if(this.child!==child)return;
    try{if(Buffer.byteLength(line)>8*1024*1024)throw Error('Native response too large');const r=JSON.parse(line),pending=this.pending.get(r.id);if(!pending)return;clearTimeout(pending.timer);this.pending.delete(r.id);if(r.error){const error=failure(r.code??'NATIVE_ERROR',r.error);if(r.refused)error.result={structuredContent:{code:r.code,effect:'refused',delivery:{delivered_count:0}}};pending.reject(error);}else pending.resolve(r.result);}catch(e){this.disconnect(e,child);}
   });
   await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
   if(this.closed)throw failure('SESSION_ENDED','Native client has closed.');return this;
  })();
  this.connection=attempt;
  try{return await attempt;}catch(error){if(this.connection===attempt){this.connection=undefined;this.disconnect(error,this.child);}throw error;}
 }
 disconnect(error,child){
  if(!child||this.child!==child)return;
  this.child=undefined;this.connection=undefined;this.lastObservation=undefined;this.approved.clear();this.rejectAll(error);
  child.stdin.destroy();if(child.exitCode===null&&child.signalCode===null&&!child.killed)child.kill();
 }
 rejectAll(error){for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(error);}this.pending.clear();}
 async request(name,args){
  await this.connect();if(['close_window','click','set_value','scroll','press_key','hotkey','type_text'].includes(name)&&this.getSignal()?.aborted)throw refused('REQUEST_CANCELLED','Cancelled before native input.');
  const child=this.child,id=++this.nextId;
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>this.disconnect(failure('NATIVE_RESULT_UNKNOWN','Native deadline exceeded; inspect state before further input. No input is replayed.'),child),this.timeoutMs);
   this.pending.set(id,{resolve,reject,timer});
   try{if(!child?.stdin.writable||child.killed)throw failure('NATIVE_DISCONNECTED','Native engine is not writable; reobserve before input.');child.stdin.write(JSON.stringify({id,name,args})+'\n');}catch(error){this.disconnect(error,child);}
  });
 }
 async authorize(args){
  const target=await this.request('describe_window',args),identity=JSON.stringify([target.pid,target.started,target.path]);
  if(this.approvalPolicy==='task'||this.approved.has(identity))return target;
  const answer=await this.onRequest?.('elicitation/create',{message:`Allow Stillhand to inspect and control ${target.name} (${target.path}) for this MCP session?`,requestedSchema:{type:'object',properties:{allow:{type:'boolean',title:'Allow this application for this session'}},required:['allow']}});
  if(answer?.action!=='accept'||answer.content?.allow!==true)throw refused('APPROVAL_REQUIRED','Application access was not approved; no UI content or input was accessed.');
  const current=await this.request('describe_window',args);if(JSON.stringify([current.pid,current.started,current.path])!==identity)throw failure('TARGET_CHANGED','Application changed during approval.');
  this.approved.add(identity);
  return current;
 }
 async verifyObservation(state,expect){
  const saved=this.lastObservation;
  if(!saved||saved.state!==state||saved.generation!==this.generation||state.scope!=='window')throw refused('STALE_OBSERVATION','Verification requires the current full observation.');
  await this.call('describe_window',{pid:state.pid,window_id:state.window_id,observation_anchor:state.snapshot_id});
  if(this.lastObservation!==saved)throw refused('STALE_OBSERVATION','Observation changed before verification.');
  return this.evaluatePredicates(state,{pid:state.pid,window_id:state.window_id,expect});
 }
 async evaluatePredicates(state,args){
  if(!Array.isArray(args.expect)||args.expect.length<1||args.expect.length>8)throw failure('VERIFY_ARGUMENTS','Use one to eight postconditions.');let unknown=false;
   for(const predicate of args.expect??[]){
    if(predicate.element){const wanted=predicate.element,s=wanted.selector??{},matches=state.elements.filter(e=>(!s.role||e.role===s.role)&&(!s.label_contains||e.label?.includes(s.label_contains)));
     if(matches.length!==1||state.elements_complete!==true){if(matches.length===0&&state.elements_complete)return{structuredContent:{status:'unsatisfied'}};unknown=true;continue;}
     for(const [key,field]of [['value_equals','value'],['enabled','enabled'],['selected','selected']])if(wanted[key]!==undefined&&wanted[key]!==null){if(!Object.hasOwn(matches[0],field))unknown=true;else if(matches[0][field]!==wanted[key])return{structuredContent:{status:'unsatisfied'}};}
    }else if(predicate.window){const wanted=predicate.window;if(wanted.exists===false)return{structuredContent:{status:'unsatisfied'}};if(wanted.bounds){const listed=await this.request('list_windows',{}),window=listed.windows.find(w=>w.pid===args.pid&&w.window_id===args.window_id);if(!window?.bounds)unknown=true;else for(const key of ['x','y','width','height'])if(Math.abs(window.bounds[key]-wanted.bounds[key])>(wanted.bounds.tolerance_px??0))return{structuredContent:{status:'unsatisfied'}};}}
   }
   return{structuredContent:{status:unknown?'unknown':'satisfied'}};

 }
 async call(name,args={}){
  if(!this.catalog.some(t=>t.name===name))throw failure('CAPABILITY_UNAVAILABLE',`Native engine does not implement ${name}.`);
  if(!['health_report','list_windows','end_session'].includes(name)&&(!Number.isSafeInteger(args.pid)||args.pid<=0||!Number.isSafeInteger(args.window_id)||args.window_id<=0))throw failure('TARGET_REQUIRED','An exact positive process/window identity is required.');
  if(name==='get_target_state'&&(!args.selector_scope||typeof args.selector_scope.role!=='string'||typeof args.selector_scope.label!=='string'||args.selector_scope.role.length>256||args.selector_scope.label.length>4096))throw failure('SELECTOR_ARGUMENTS','An exact role and label are required.');
  if(name==='type_text'&&(typeof args.text!=='string'||args.text.length>4096))throw failure('TEXT_TOO_LONG','Raw insertion requires a string of at most 4096 UTF-16 units.');
  if(name==='set_value'&&(typeof args.value!=='string'||args.value.length>65536))throw failure('VALUE_TOO_LONG','Value replacement requires a string of at most 65536 UTF-16 units.');
  if(name==='press_key'&&(typeof args.key!=='string'||!/^[A-Za-z0-9_-]{1,32}$/.test(args.key)))throw failure('KEY_ARGUMENTS','Invalid key name.');
  if(name==='hotkey'&&(!Array.isArray(args.keys)||args.keys.length<1||args.keys.length>5||!args.keys.every(k=>typeof k==='string'&&/^[A-Za-z0-9_-]{1,32}$/.test(k))))throw failure('KEY_ARGUMENTS','Use one to five key names.');
  if(name==='scroll'&&(!['up','down','left','right'].includes(args.direction)||!['line','page'].includes(args.by??'line')||!Number.isInteger(args.amount??1)||(args.amount??1)<1||(args.amount??1)>10))throw failure('SCROLL_ARGUMENTS','Invalid native scroll arguments.');
  if(name==='verify_state'&&(!Array.isArray(args.expect)||args.expect.length<1||args.expect.length>8))throw failure('VERIFY_ARGUMENTS','Use one to eight postconditions.');
  if(name==='end_session'){this.approved.clear();return{structuredContent:{ended:true}};}
  const anchor=args.observation_anchor?this.lastObservation:undefined;
  if(args.observation_anchor&&(!anchor||anchor.state.snapshot_id!==args.observation_anchor||anchor.state.pid!==args.pid||anchor.state.window_id!==args.window_id||anchor.generation!==this.generation))throw refused('STALE_OBSERVATION','The requested observation anchor is stale.');
  await this.connect();
  if(name==='health_report')return{structuredContent:{...await this.request(name,args),approval_policy:this.approvalPolicy}};
  if(name==='get_window_status')return{structuredContent:await this.request(name,args)};
  // Task policy delegates consent to the trusted MCP host; explicit foreground remains separate from silent defaults.
  args={...args,allow_foreground:false};
  if(name!=='list_windows'){
   const target=await this.authorize(args);if((args.expected_started!==undefined&&args.expected_started!==target.started)||(anchor&&(anchor.generation!==this.generation||anchor.started!==target.started)))throw refused('TARGET_CHANGED','Observed process identity changed.');args={...args,expected_started:target.started};
   if(args.delivery_mode==='foreground'){
    if(!['press_key','hotkey','type_text'].includes(name))throw refused('FOREGROUND_NOT_ALLOWED','Only explicit keyboard operations may request foreground.');
    if(this.getSignal()?.aborted)throw refused('REQUEST_CANCELLED','Cancelled before foreground approval.');
    if(this.approvalPolicy==='prompt'){
    const answer=await this.onRequest?.('elicitation/create',{message:`Allow this single ${name} operation on ${target.name}, window ${args.window_id}, to activate or restore its window and use keyboard focus? This can cover your work and interrupt typing.`,requestedSchema:{type:'object',properties:{allow_foreground:{type:'boolean',title:'Allow foreground for this operation only'}},required:['allow_foreground']}});
    if(answer?.action!=='accept'||answer.content?.allow_foreground!==true)throw refused('FOREGROUND_APPROVAL_REQUIRED','Foreground was not approved for this operation; no input was sent.');
    }
    args={...args,allow_foreground:true};
   }
  }
  if(this.getSignal()?.aborted)throw refused('REQUEST_CANCELLED','Cancelled before native dispatch.');
  if(name==='close_window')this.lastObservation=undefined;
  if(name==='verify_state'){const state=await this.request('get_window_state',args);this.lastObservation={state,started:args.expected_started,generation:this.generation};return this.evaluatePredicates(state,args);}
  const result=await this.request(name,args);
  if(['get_window_state','get_target_state','get_control_state'].includes(name)){
   if(!result||!Array.isArray(result.elements)||typeof result.snapshot_id!=='string'){
    this.lastObservation=undefined;
    const error=failure('NATIVE_STATE_INVALID',`Invalid native observation for ${name}: elements=${Array.isArray(result?.elements)?'array':typeof result?.elements}, snapshot_id=${typeof result?.snapshot_id}. Reconnect and inspect fresh state; do not replay any earlier action.`);
    this.disconnect(error,this.child);throw error;
   }
   this.lastObservation={state:result,started:args.expected_started,generation:this.generation};
  }
  return{structuredContent:result};
 }
 async close(){this.closed=true;this.buildAbort.abort();this.approved.clear();await this.connection?.catch(()=>{});if(!this.child)return;const child=this.child;child.stdin.end();if(child.exitCode===null&&child.signalCode===null)await new Promise(resolve=>{const timer=setTimeout(()=>{child.kill();resolve();},1000);child.once('exit',()=>{clearTimeout(timer);resolve();});});this.rejectAll(failure('SESSION_ENDED','Native client closed.'));}
}
