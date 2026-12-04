import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {NativeClient} from '../lib/native-client.mjs';
import {McpClient} from '../lib/mcp-client.mjs';
import {BackgroundController} from '../lib/controller.mjs';

const backend=fileURLToPath(new URL('./fake-backend.mjs',import.meta.url));
const once=(child,event)=>new Promise(resolve=>child.once(event,resolve));

test('an explicit new MCP call reconnects after the previous transport exits',async()=>{
 const c=new McpClient({command:process.execPath,args:[backend],timeoutMs:500});
 try{
  await c.connect();const first=c.child;const exited=once(first,'exit');first.kill();await exited;
  assert.deepEqual((await c.call('echo',{value:'reconnected'})).structuredContent,{value:'reconnected'});
  assert.notEqual(c.child.pid,first.pid);
 }finally{await c.close();}
});

test('failed startup is not permanently cached and a closed client never reconnects',async()=>{
 const c=new McpClient({command:process.execPath+'-missing',timeoutMs:300});
 try{
  await assert.rejects(c.connect());c.options={command:process.execPath,args:[backend],env:{}};
  await c.connect();assert.equal(c.serverInfo.name,'test-backend');
 }finally{await c.close();}
 await assert.rejects(c.call('echo',{}),e=>e.code==='SESSION_ENDED');
});

test('an in-flight failed mutation is rejected once, never replayed on a new transport',async()=>{
 const c=new McpClient({command:process.execPath,args:[backend],timeoutMs:500});
 try{
  await c.connect();const first=c.child;
  const failure=assert.rejects(c.call('hang'),/disconnect|closed|unknown/i);
  await new Promise(resolve=>setImmediate(resolve));first.kill();await failure;
  assert.deepEqual((await c.call('echo',{fresh:true})).structuredContent,{fresh:true});
  assert.notEqual(c.child.pid,first.pid);
 }finally{await c.close();}
});

test('late approval responses from a dead transport cannot reach its replacement',async()=>{
 let asked,answer;const waiting=new Promise(r=>asked=r),decision=new Promise(r=>answer=r);
 const c=new McpClient({command:process.execPath,args:[backend],onRequest:async()=>{asked();return decision;},timeoutMs:1000});
 try{
  const failed=assert.rejects(c.call('approval'),/disconnect|closed/i);
  await waiting;c.child.kill();await failed;
  await c.call('echo',{first:true});const replacement=c.child.pid;
  answer({action:'accept'});await new Promise(r=>setImmediate(r));
  assert.deepEqual((await c.call('echo',{second:true})).structuredContent,{second:true});assert.equal(c.child.pid,replacement);
 }finally{answer?.({action:'cancel'});await c.close();}
});

test('native executor recovers for a new read after exit on every platform',async()=>{
 const c=new NativeClient({timeoutMs:1000});c.prepare=async()=>({command:process.execPath,args:[fileURLToPath(new URL('./helpers/native-worker.mjs',import.meta.url))]});
 try{
  await c.call('health_report');const first=c.child,exited=once(first,'exit');first.kill();await exited;
  const result=await c.call('list_windows');assert.ok(Array.isArray(result.structuredContent.windows));assert.notEqual(c.child.pid,first.pid);
 }finally{await c.close();}
});

test('native startup failure recovers and interrupted input is never replayed',async()=>{
 const c=new NativeClient({timeoutMs:1000});let attempts=0;
 c.prepare=async()=>{if(++attempts===1)throw Error('test startup failure');return{command:process.execPath,args:[fileURLToPath(new URL('./helpers/native-worker.mjs',import.meta.url))]};};
 try{
  await assert.rejects(c.call('health_report'),/test startup failure/);
  await c.call('health_report');
  await assert.rejects(c.call('press_key',{pid:7,window_id:8,key:'F7',delivery_mode:'background'}),e=>e.code==='NATIVE_DISCONNECTED');
  assert.equal(c.generation,1);
  await c.call('list_windows');assert.equal(c.generation,2);
 }finally{await c.close();}
 await assert.rejects(c.call('health_report'),e=>e.code==='SESSION_ENDED');
});

test('reconnection invalidates old observations before input can be sent',async()=>{
 const c=new McpClient({command:process.execPath,args:[fileURLToPath(new URL('./helpers/desktop-driver.mjs',import.meta.url))],timeoutMs:1000});
 const controller=new BackgroundController([{id:'local',client:c}]);
 try{
  const observed=await controller.call('observe',{pid:100,window_id:200});
  const first=c.child,exited=once(first,'exit');first.kill();await exited;
  await assert.rejects(controller.call('click',{observation_id:observed.observation_id,element_index:0}),e=>e.code==='STALE_OBSERVATION');
  const fresh=await controller.call('observe',{pid:100,window_id:200});assert.equal(fresh.elements[0].value,'0');
 }finally{await controller.close();}
});

test('task-authorized native calls do not add application or per-action prompts',async()=>{
 let prompts=0;const calls=[];
 const c=new NativeClient({onRequest:async()=>{prompts++;throw Error('unexpected prompt');}});
 c.connect=async()=>{};
 c.request=async(name,args)=>{calls.push({name,args});return name==='describe_window'?{pid:7,started:'start',path:'/fixture/app',name:'Fixture'}:name==='get_window_state'?{pid:7,window_id:8,snapshot_id:'fixture',elements:[]}:{};};
 await c.call('get_window_state',{pid:7,window_id:8});
 await c.call('press_key',{pid:7,window_id:8,key:'F7',delivery_mode:'background',allow_foreground:true});
 await c.call('press_key',{pid:7,window_id:8,key:'F7',delivery_mode:'foreground'});
 assert.equal(prompts,0);
 assert.deepEqual(calls.filter(x=>x.name==='press_key').map(x=>x.args.allow_foreground),[false,true]);
 assert.ok(calls.filter(x=>x.name!=='describe_window').every(x=>x.args.expected_started==='start'));
});
