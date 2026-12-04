import test from 'node:test';
import assert from 'node:assert/strict';
import {BackgroundController} from '../lib/controller.mjs';
import {NativeClient} from '../lib/native-client.mjs';

function fixture(){
 const client={generation:1,calls:[],exists:true,pending:false,title:'Disposable',started:'original',catalog:[],async connect(){},async close(){},async call(name,args){
  this.calls.push({name,args});
  if(name==='health_report')return{structuredContent:{platform:'win32',overall:'ok',checks:['platform_supported','session_active','ax_capability'].map(name=>({name,status:'pass'}))}};
  if(name==='list_windows')return{structuredContent:{windows:[{pid:1,window_id:2,title:'Disposable',started:'original',minimized:true}]}};
  if(name==='get_window_status')return{structuredContent:{pid:1,window_id:2,exists:this.exists,title:this.title,started:this.started,minimized:true}};
  if(name==='close_window'){if(!this.pending)this.exists=false;return{structuredContent:{close_requested:true,route:'native_close'}};}
  throw Error('Unexpected method '+name);
 }};
 const controller=new BackgroundController([{id:'local',client}]);
 return{client,controller,token:async()=>(await controller.call('windows')).windows[0].window_token};
}
test('close minimized window once without keyboard, observation or restoration',async()=>{
 const f=fixture();try{const token=await f.token(),r=await f.controller.call('close_window',{window_token:token});assert.equal(r.status,'verified');assert.equal(r.closed,true);assert.equal(r.outcome,'closed');assert.equal(f.client.calls.filter(c=>c.name==='close_window').length,1);await assert.rejects(f.controller.call('close_window',{window_token:token}),/STALE_WINDOW/);}finally{await f.controller.close();}
});
test('a refused application close remains pending, never retries or reports success',async()=>{
 const f=fixture();f.client.pending=true;try{const r=await f.controller.call('close_window',{window_token:await f.token(),wait_ms:100});assert.equal(r.closed,false);assert.equal(r.status,'close_pending');assert.equal(f.client.calls.filter(c=>c.name==='close_window').length,1);}finally{await f.controller.close();}
});
test('already closed windows require no mutation',async()=>{
 const f=fixture();try{const token=await f.token();f.client.exists=false;const r=await f.controller.call('close_window',{window_token:token});assert.equal(r.outcome,'already_closed');assert.equal(r.close_requested,false);assert.equal(f.client.calls.filter(c=>c.name==='close_window').length,0);}finally{await f.controller.close();}
});
test('changed title, process identity, connection and discovery invalidate close targets',async()=>{
 for(const change of ['title','started','generation','discovery']){
  const f=fixture();try{const token=await f.token();if(change==='generation')f.client.generation++;else if(change==='discovery')await f.token();else f.client[change]='changed';await assert.rejects(f.controller.call('close_window',{window_token:token}),/STALE_WINDOW|TARGET_CHANGED/);assert.equal(f.client.calls.filter(c=>c.name==='close_window').length,0);}finally{await f.controller.close();}
 }
});
test('unknown presence never establishes closure',async()=>{
 const f=fixture();try{f.client.exists=null;const r=await f.controller.call('close_window',{window_token:await f.token(),wait_ms:100});assert.equal(r.closed,false);assert.equal(r.status,'postcondition_unknown');assert.equal(f.client.calls.filter(c=>c.name==='close_window').length,0);}finally{await f.controller.close();}
});
test('cancellation after close dispatch reports uncertainty without replay',async()=>{
 const f=fixture(),abort=new AbortController(),call=f.client.call.bind(f.client);
 f.client.call=async(name,args)=>{const r=await call(name,args);if(name==='close_window')abort.abort();return r;};
 try{await assert.rejects(f.controller.call('close_window',{window_token:await f.token()},{signal:abort.signal}),e=>e.code==='INPUT_RESULT_UNKNOWN');assert.equal(f.client.calls.filter(c=>c.name==='close_window').length,1);}finally{await f.controller.close();}
});
test('native absent-window status does not require a live describe call',async()=>{
 const client=new NativeClient();client.connect=async()=>{};client.request=async(name)=>{assert.equal(name,'get_window_status');return{exists:false};};
 assert.equal((await client.call('get_window_status',{pid:1,window_id:2})).structuredContent.exists,false);
});
