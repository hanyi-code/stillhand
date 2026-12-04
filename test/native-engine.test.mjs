import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {NativeClient} from '../lib/native-client.mjs';
test('default local execution selects the project native adapter',async()=>{
 const source=await fs.readFile(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(source,/from [\'"]\.\/lib\/native-client\.mjs[\'"]/);
 assert.match(source,/new NativeClient/);
});
test('native argument validation happens before spawning or requesting app consent',async()=>{
 const client=new NativeClient();client.connect=()=>{throw Error('must not connect');};
 await assert.rejects(client.call('type_text',{pid:1,window_id:2,text:'x'.repeat(4097)}),e=>e.code==='TEXT_TOO_LONG');
 await assert.rejects(client.call('hotkey',{pid:1,window_id:2,keys:['CTRL','A','B','C','D','E']}),e=>e.code==='KEY_ARGUMENTS');
 await assert.rejects(client.call('click',{pid:1,window_id:-1}),e=>e.code==='TARGET_REQUIRED');
});
test('native application consent is required, refused before any UI observation, and scoped to process identity',async()=>{
 const c=new NativeClient({approvalPolicy:'prompt'}),calls=[];let started='one';
 c.connect=async()=>{};c.request=async(name,args)=>{calls.push(name);if(name==='describe_window')return{pid:7,started,path:'fixture.exe',name:'fixture'};return name==='get_window_state'?{pid:7,window_id:8,snapshot_id:'fixture',elements:[]}:{};};
 await assert.rejects(c.call('get_window_state',{pid:7,window_id:8}),e=>e.code==='APPROVAL_REQUIRED');
 assert.deepEqual(calls,['describe_window']);
 c.onRequest=async()=>({action:'accept',content:{allow:true}});
 await c.call('get_window_state',{pid:7,window_id:8});assert.equal(c.approved.size,1);
 c.onRequest=async()=>({action:'cancel'});started='two';
 await assert.rejects(c.call('click',{pid:7,window_id:8}),e=>e.code==='APPROVAL_REQUIRED');
 assert.equal(calls.filter(n=>n==='click').length,0);
});
test('unsupported platforms refuse instead of silently starting another driver',async()=>{
 const client=new NativeClient({platform:'android'});await assert.rejects(client.connect(),e=>e.code==='NATIVE_PLATFORM_UNAVAILABLE');await client.close();
});
test('Linux selects the project-owned AT-SPI worker without an automation driver',async()=>{
 const client=new NativeClient({platform:'linux'}),transport=await client.prepare();
 assert.match(transport.args[0],/native[\\/]linux[\\/]desktop\.py$/);assert.equal(transport.args.length,1);
});
test('macOS native worker builds with the system SDK',{skip:process.platform!=='darwin'},async()=>{
 const client=new NativeClient();try{const transport=await client.prepare();assert.match(transport.command,/stillhand-desktop$/);await fs.access(transport.command);}finally{await client.close();}
});
test('Windows native worker compiles and responds independently',{skip:process.platform!=='win32'},async()=>{
 const client=new NativeClient({cacheRoot:fileURLToPath(new URL('../.artifacts/native-build/',import.meta.url))});
 try{const health=(await client.call('health_report',{})).structuredContent;assert.equal(health.platform,'win32');assert.equal(health.engine,'stillhand-native');assert.ok(health.checks.some(c=>c.name==='ax_capability'));}finally{await client.close();}
});

function consentFixture(onRequest,getSignal){
 const c=new NativeClient({onRequest,getSignal,approvalPolicy:'prompt'}),calls=[];
 c.connect=async()=>{};
 c.request=async(name,args)=>{calls.push({name,args});return name==='describe_window'?{pid:7,started:'fixture-start',path:'/fixture/app',name:'Fixture'}:{delivery:{mode:args.delivery_mode,delivered_count:1}};};
 c.approved.add(JSON.stringify([7,'fixture-start','/fixture/app']));
 return {c,calls};
}

test('native foreground refuses before dispatch without operation approval, including forged flags',async()=>{
 for(const platform of ['win32','darwin','linux']){
  let prompts=0;
  const {c,calls}=consentFixture(async()=>{prompts++;return {action:'accept',content:{allow:true}};});c.platform=platform;
  await assert.rejects(c.call('press_key',{pid:7,window_id:8,key:'F7',delivery_mode:'foreground',allow_foreground:true}),e=>e.code==='FOREGROUND_APPROVAL_REQUIRED'&&e.result.structuredContent.delivery.delivered_count===0);
  assert.equal(prompts,1);assert.deepEqual(calls.map(x=>x.name),['describe_window']);
 }
});

test('native foreground consent is single-operation and background never inherits it',async()=>{
 let prompts=0;
 const {c,calls}=consentFixture(async()=>{prompts++;return prompts===1?{action:'accept',content:{allow_foreground:true}}:{action:'cancel'};});
 const args={pid:7,window_id:8,key:'F7',delivery_mode:'foreground'};
 await c.call('press_key',args);
 const sent=calls.find(x=>x.name==='press_key').args;assert.equal(sent.allow_foreground,true);assert.equal(sent.expected_started,'fixture-start');
 await assert.rejects(c.call('press_key',args),e=>e.code==='FOREGROUND_APPROVAL_REQUIRED');
 await c.call('press_key',{...args,delivery_mode:'background',allow_foreground:true});
 assert.equal(prompts,2);assert.deepEqual(calls.filter(x=>x.name==='press_key').map(x=>x.args.allow_foreground),[true,false]);
});

test('cancellation while foreground consent is pending sends no input',async()=>{
 const abort=new AbortController();
 const {c,calls}=consentFixture(async()=>{abort.abort();return {action:'accept',content:{allow_foreground:true}};},()=>abort.signal);
 await assert.rejects(c.call('press_key',{pid:7,window_id:8,key:'F7',delivery_mode:'foreground'}),e=>e.code==='REQUEST_CANCELLED'&&e.result.structuredContent.delivery.delivered_count===0);
 assert.deepEqual(calls.map(x=>x.name),['describe_window']);
});
