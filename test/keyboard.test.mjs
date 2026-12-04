import test from 'node:test';import assert from 'node:assert/strict';
import {sendKeyboard} from '../lib/keyboard.mjs';
import {BackgroundController} from '../lib/controller.mjs';

function refusal(count=0,effect='refused'){
  return Object.assign(Error('background_unavailable'),{code:'background_unavailable',result:{isError:true,structuredContent:{code:'background_unavailable',effect,delivery:{mode:'background',delivered_count:count}}}});
}
function fixture(platform='win32',respond=async()=>({structuredContent:{effect:'unverifiable',delivery:{mode:'background',delivered_count:1}}})){
  const calls=[];const client={catalog:[{name:'press_key',inputSchema:{properties:{delivery_mode:{enum:['background','foreground']}}}}],call:async(name,args,options)=>{calls.push({name,args,options});return respond(name,args,options);}};
  return{device:{platform,client},calls};
}
test('auto keyboard prefers background on Windows, macOS and Linux',async()=>{
  for(const platform of ['win32','darwin','linux']){
    const{device,calls}=fixture(platform);const result=await sendKeyboard(device,'press_key',{pid:11,window_id:22,key:'return'});
    assert.equal(result.requested_mode,'background');assert.equal(calls.length,1);assert.equal(calls[0].args.pid,11);assert.equal(calls[0].args.window_id,22);
  }
});
test('Windows auto stops after a zero-input refusal without activating the target',async()=>{
  const{device,calls}=fixture('win32',async()=>{throw refusal();});
  await assert.rejects(sendKeyboard(device,'press_key',{pid:11,window_id:22,key:'return'}),e=>e.code==='background_unavailable');
  assert.deepEqual(calls.map(c=>c.args.delivery_mode),['background']);
});
test('macOS/Linux auto and explicit background-only never escalate focus',async()=>{
  for(const platform of ['darwin','linux','win32']){
    const{device,calls}=fixture(platform,async()=>{throw refusal();});
    await assert.rejects(sendKeyboard(device,'press_key',{key:'return'},{focusPolicy:platform==='win32'?'background_only':'auto'}),/background_unavailable/);
    assert.equal(calls.length,1);assert.equal(calls[0].args.delivery_mode,'background');
  }
});
test('partial, unproven and timed-out keyboard attempts are never replayed',async()=>{
  for(const error of [refusal(1),refusal(0,'partial'),Object.assign(Error('uncertain'),{code:'background_unavailable'}),Error('RESULT_UNKNOWN_AFTER_TIMEOUT')]){
    const{device,calls}=fixture('win32',async()=>{throw error;});await assert.rejects(sendKeyboard(device,'press_key',{key:'return'}));assert.equal(calls.length,1);
  }
});
test('explicit authorized foreground is separate from default background preference',async()=>{
  for(const platform of ['win32','darwin','linux']){
    const{device,calls}=fixture(platform,async()=>({structuredContent:{delivery:{mode:'foreground',delivered_count:1}}}));
    const result=await sendKeyboard(device,'press_key',{key:'return'},{focusPolicy:'foreground'});assert.equal(result.actual_mode,'foreground');assert.equal(calls.length,1);
  }
});
test('cancellation between refusal and fallback sends no foreground input',async()=>{
  const abort=new AbortController();const{device,calls}=fixture('win32',async()=>{abort.abort();throw refusal();});
  await assert.rejects(sendKeyboard(device,'press_key',{key:'return'},{signal:abort.signal}));assert.equal(calls.length,1);
});
test('unadvertised background never defaults to foreground on any OS',async()=>{
  for(const platform of ['win32','darwin','linux']){const{device,calls}=fixture(platform);device.client.catalog[0].inputSchema.properties.delivery_mode.enum=['foreground'];await assert.rejects(sendKeyboard(device,'press_key',{key:'return'}),e=>e.code==='KEYBOARD_MODE_UNAVAILABLE');assert.equal(calls.length,0);}
});

class Driver {
  constructor(){this.value='';this.calls=[];this.snapshot=0;this.catalog=[{name:'set_value'},{name:'press_key',inputSchema:{properties:{delivery_mode:{enum:['background','foreground']}}}}];}
  async connect(){this.connection=Promise.resolve();}
  async close(){}
  async call(name,args){this.calls.push({name,args});
    if(name==='health_report')return{structuredContent:{platform:'darwin',overall:'ok',checks:['platform_supported','session_active','ax_capability'].map(name=>({name,status:'pass'}))}};
    if(name==='get_window_state')return{structuredContent:{pid:11,window_id:22,snapshot_id:String(++this.snapshot),elements:[{element_index:1,element_token:`s${this.snapshot}:1`,role:'Edit',label:'Input',value:this.value,actions:['set_value'],enabled:true}]}};
    if(name==='set_value')this.value=args.value;
    return{structuredContent:{delivery:{mode:'background',delivered_count:1}}};
  }
}

test('identity-checked window keys keep full readback, invalidate old tokens and do not infer an effect from a missing baseline',async()=>{
 const d=new Driver(),c=new BackgroundController([{id:'local',client:d}]);d.keyboardChecksWindowIdentity=true;
 const old=await c.call('observe',{pid:11,window_id:22});d.calls=[];const call=d.call.bind(d);
 d.call=async(name,args)=>{if(name==='press_key')d.value='changed';return call(name,args);};
 try{const result=await c.call('keyboard',{pid:11,window_id:22,operation:'key',key:'F7'});
  assert.equal(d.calls.filter(x=>x.name==='get_window_state').length,1);assert.equal(result.status,'executed_unverified');assert.equal(result.observation.elements[0].value,'changed');assert.equal(d.calls.filter(x=>x.name==='press_key').length,1);
  await assert.rejects(c.call('fill',{observation_id:old.observation_id,element_index:1,value:'stale'}),/STALE_OBSERVATION/);
 }finally{await c.close();}
});

test('identity-checked window key failures leave old observations unusable and are not replayed',async()=>{
 const d=new Driver(),c=new BackgroundController([{id:'local',client:d}]);d.keyboardChecksWindowIdentity=true;const call=d.call.bind(d);let keys=0;
 d.call=async(name,args)=>{if(name==='press_key'){keys++;throw Error('INPUT_RESULT_UNKNOWN');}return call(name,args);};
 try{const old=await c.call('observe',{pid:11,window_id:22});await assert.rejects(c.call('keyboard',{pid:11,window_id:22,operation:'key',key:'F7'}),/INPUT_RESULT_UNKNOWN/);
  await assert.rejects(c.call('fill',{observation_id:old.observation_id,element_index:1,value:'stale'}),/STALE_OBSERVATION/);assert.equal(keys,1);
 }finally{await c.close();}
});

test('identity-checked window keys still use explicit postconditions and refresh returned state',async()=>{
 for(const outcome of ['satisfied','unsatisfied','unknown']){
  const d=new Driver(),c=new BackgroundController([{id:'local',client:d}]);d.keyboardChecksWindowIdentity=true;d.catalog.push({name:'verify_state'});const call=d.call.bind(d);
  d.call=async(name,args)=>name==='verify_state'?{structuredContent:{status:outcome}}:call(name,args);
  try{const result=await c.call('keyboard',{pid:11,window_id:22,operation:'key',key:'F7',expect:[{window:{exists:true}}]});
   assert.equal(result.status,outcome==='satisfied'?'verified':outcome==='unsatisfied'?'postcondition_unsatisfied':'postcondition_unknown');assert.equal(d.calls.filter(x=>x.name==='get_window_state').length,2);assert.equal(result.observation.elements.length,1);
  }finally{await c.close();}
 }
});
test('semantic keyboard text replacement/append verifies values without requesting focus',async()=>{
  const d=new Driver(),c=new BackgroundController([{id:'local',client:d}]);
  try{
    const args={pid:11,window_id:22,selector:{role:'Edit',label:'Input'},operation:'text',text_mode:'replace',text:'中文'};
    assert.equal((await c.call('keyboard',args)).status,'verified');
    const appended=await c.call('keyboard',{...args,text_mode:'append',text:'继续'});assert.equal(d.value,'中文继续');assert.equal(appended.keyboard.focus_used,false);
    assert.equal(d.calls.some(x=>x.name==='press_key'||x.name==='type_text'||x.name==='hotkey'),false);
  }finally{await c.close();}
});
test('keyboard selector resolution sends one exact target token and malformed requests send no input',async()=>{
  const d=new Driver(),c=new BackgroundController([{id:'local',client:d}]);
  try{
    await c.call('keyboard',{pid:11,window_id:22,selector:{role:'Edit',label:'Input'},operation:'key',key:'return'});
    const sent=d.calls.find(x=>x.name==='press_key').args;assert.equal(sent.pid,11);assert.equal(sent.window_id,22);assert.equal(sent.element_token,'s1:1');assert.equal(sent.delivery_mode,'background');
    await assert.rejects(c.call('keyboard',{pid:11,window_id:22,operation:'text',text:'abc'}),/explicit text_mode/);
    await assert.rejects(c.call('keyboard',{pid:11,window_id:22,operation:'text',selector:{role:'Edit',label:'Input'},text_mode:'insert',text:'abc'}),/current input field/);
    await assert.rejects(c.call('keyboard',{pid:11,window_id:22,operation:'key',key:'return',delivery_mode:'foreground'}),/Unsupported argument/);
    assert.equal(d.calls.filter(x=>x.name==='press_key').length,1);
  }finally{await c.close();}
});
