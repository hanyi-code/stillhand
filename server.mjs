#!/usr/bin/env node
import fs from 'node:fs/promises';
import {createInterface} from 'node:readline';
import {McpClient} from './lib/mcp-client.mjs';
import {BackgroundController} from './lib/controller.mjs';
import {tools,validate} from './lib/tools.mjs';
import {NativeClient} from './lib/native-client.mjs';
import {BrowserChannel} from './lib/browser-channel.mjs';

const nativeExecutor=process.argv.includes('--native-executor');
const browser=nativeExecutor?undefined:new BrowserChannel();
const devicesFile=nativeExecutor?undefined:process.env.STILLHAND_DEVICES_FILE;
const customDevices=!!devicesFile;
const config=customDevices?JSON.parse(await fs.readFile(devicesFile,'utf8')):{devices:[{id:'local'}]};
if(!Array.isArray(config.devices)||config.devices.length>16)throw Error('Expected at most 16 explicitly configured device transports.');
let nextId=0;
const approvals=new Map();
const requests=new Map();
const send=message=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...message})+'\n');
function hostRequest(method,params,signal){
  if(signal?.aborted)return Promise.resolve({action:'cancel'});
  const id=`host-${++nextId}`;
  return new Promise((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);approvals.delete(id);};
    const accept=value=>{cleanup();resolve(value);};
    const deny=error=>{cleanup();reject(error);};
    const cancel=()=>{send({method:'notifications/cancelled',params:{requestId:id,reason:'Parent request cancelled'}});accept({action:'cancel'});};
    const timer=setTimeout(()=>deny(Error('Host approval timed out.')),120000);
    approvals.set(id,{resolve:accept,reject:deny});signal?.addEventListener('abort',cancel,{once:true});send({id,method,params});
  });
}
const devices=config.devices.map(d=>{
  if(typeof d.id!=='string'||!d.id)throw Error('A device requires an id.');
  if(customDevices&&(typeof d.command!=='string'||!d.command||!Array.isArray(d.args)||!d.args.every(a=>typeof a==='string')))throw Error('Custom device transports require a command and string args.');
  if(d.args?.some(a=>['--dangerously-bypass-approvals','--no-permissions-gate','unrestricted'].includes(a)))throw Error('Approval bypass flags are not supported.');
  const context={};
  const onRequest=(method,params)=>hostRequest(method,params,context.signal);
  const client=customDevices?new McpClient({command:d.command,args:d.args,closeTimeoutMs:1000,onRequest}):new NativeClient({onRequest,getSignal:()=>context.signal});
  return{id:d.id,context,client};
});
let nativeQueue=Promise.resolve();
const controller=nativeExecutor?{
 call(name,args,{signal}){
  const task=nativeQueue.then(async()=>{if(signal.aborted)throw Object.assign(Error('Cancelled before native input.'),{code:'REQUEST_CANCELLED'});devices[0].context.signal=signal;
   try{const result=await devices[0].client.call(name,args);if(signal.aborted)throw Object.assign(Error('Cancelled; inspect state before further input.'),{code:['close_window','click','set_value','scroll','press_key','hotkey','type_text'].includes(name)?'INPUT_RESULT_UNKNOWN':'REQUEST_CANCELLED'});return result.structuredContent;}finally{delete devices[0].context.signal;}
  });nativeQueue=task.catch(()=>{});return task;
 },
 close:()=>devices[0].client.close()
}:new BackgroundController(devices);
let closing=false;
async function close(){if(closing)return;closing=true;for(const r of requests.values())r.abort();for(const a of approvals.values())a.resolve({action:'cancel'});approvals.clear();await Promise.allSettled([controller.close(),browser?.close()]);}
async function receive(line){
  if(Buffer.byteLength(line)>4*1024*1024)throw Error('Request exceeds the 4 MiB limit.');
  let request;
  try{request=JSON.parse(line);}catch{send({id:null,error:{code:-32700,message:'Invalid JSON.'}});return;}
  if(!request.method){const p=approvals.get(request.id);if(p)request.error?p.reject(Error(request.error.message)):p.resolve(request.result);return;}
  if(request.id===undefined){if(request.method==='notifications/cancelled')requests.get(request.params?.requestId)?.abort();return;}
  try{
    let result;
    if(request.method==='initialize')result={protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:nativeExecutor?'stillhand-native-executor':'stillhand',version:'0.4.0'}};
    else if(request.method==='ping')result={};
    else if(request.method==='tools/list')result={tools:nativeExecutor?devices[0].client.catalog:tools};
    else if(request.method==='tools/call'){
      const {name,arguments:args={}}=request.params??{};
      if(requests.has(request.id))throw Error('Duplicate request ID.');
      const abort=new AbortController();requests.set(request.id,abort);
      let output;
      try{if(browser&&['browser_tabs','browser_open','browser_observe','browser_action'].includes(name)){validate(name,args);output=await browser.call(name,args,{signal:abort.signal});}else output=await controller.call(name,args,{signal:abort.signal});}finally{requests.delete(request.id);}
      const images=output?.images??output?.observation?.images??[];
      if(output?.images)delete output.images;
      if(output?.observation?.images)delete output.observation.images;
      result={content:[{type:'text',text:JSON.stringify(output)},...images],structuredContent:Array.isArray(output)?{devices:output}:output};
    }else{send({id:request.id,error:{code:-32601,message:'Unknown MCP method.'}});return;}
    send({id:request.id,result});
  }catch(error){const proof=error.result?.structuredContent;send({id:request.id,result:{isError:true,content:[{type:'text',text:error.message}],structuredContent:{code:error.code??'REQUEST_FAILED',retry_input_automatically:false,...(proof?.effect==='refused'&&proof.delivery?.delivered_count===0?{effect:'refused',delivery:{delivered_count:0}}:{})}}});}
}
const lines=createInterface({input:process.stdin});
lines.on('line',line=>{receive(line).catch(error=>{process.stderr.write(error.message+'\n');close();});});
lines.on('close',()=>close());
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{close().finally(()=>process.exit(0));});
