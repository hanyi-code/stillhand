import test from 'node:test';import assert from 'node:assert/strict';import {BackgroundController} from '../lib/controller.mjs';
import {NativeClient} from '../lib/native-client.mjs';
function fixture(){const client={calls:[],async connect(){},async close(){},async call(name,args){this.calls.push({name,args});if(name==='health_report')return{structuredContent:{platform:'win32',overall:'ok',checks:['platform_supported','session_active','ax_capability'].map(name=>({name,status:'pass'}))}};if(name==='get_window_state'){if(args.include_screenshot)throw Object.assign(Error('Screenshots are unavailable'),{code:'SCREENSHOT_UNAVAILABLE'});return{structuredContent:{pid:1,window_id:2,snapshot_id:'fresh',elements:[{element_index:0,element_token:'fresh:0',role:'Button',label:'Settings'}],elements_complete:true}};}throw Error('Unexpected mutation '+name);}};return{client,controller:new BackgroundController([{id:'local',client}])};}
test('optional unsupported screenshots retain fresh structured observation with explicit image status',async()=>{
 const {client,controller}=fixture();try{const r=await controller.call('observe',{pid:1,window_id:2,include_screenshot:true});assert.equal(typeof r.observation_id,'string');assert.equal(r.elements.length,1);assert.deepEqual(r.screenshot,{status:'unavailable',code:'SCREENSHOT_UNAVAILABLE'});assert.deepEqual(r.images,[]);assert.deepEqual(client.calls.filter(c=>c.name==='get_window_state').map(c=>c.args.include_screenshot),[true,false]);}finally{await controller.close();}
});
test('other observation errors are not swallowed or retried as screenshot failures',async()=>{
 const {client,controller}=fixture();const call=client.call.bind(client);client.call=async(name,args)=>{if(name==='get_window_state'){client.calls.push({name,args});throw Object.assign(Error('Window changed'),{code:'TARGET_CHANGED'});}return call(name,args);};try{await assert.rejects(controller.call('observe',{pid:1,window_id:2,include_screenshot:true}),e=>e.code==='TARGET_CHANGED');assert.equal(client.calls.filter(c=>c.name==='get_window_state').length,1);}finally{await controller.close();}
});
test('malformed native observations cannot be cached as usable snapshots',async()=>{
 const client=new NativeClient();client.connect=async()=>{};client.request=async name=>name==='describe_window'?{pid:1,started:'original'}:{windows:[]};
 await assert.rejects(client.call('get_window_state',{pid:1,window_id:2}),e=>e.code==='NATIVE_STATE_INVALID'&&/elements=undefined/.test(e.message));assert.equal(client.lastObservation,undefined);
});
