import test from 'node:test';
import assert from 'node:assert/strict';
import {BackgroundController} from '../lib/controller.mjs';

class Driver {
  constructor(){this.calls=[];this.value='';this.position=0;this.clicks=0;this.snapshot=0;this.verify='unknown';this.catalog=[{name:'click',inputSchema:{properties:{delivery_mode:{enum:['background','foreground']}}}},{name:'scroll',inputSchema:{properties:{delivery_mode:{enum:['background','foreground']}}}},{name:'set_value'},{name:'verify_state'}];}
  async connect(){this.connection=Promise.resolve();return this;}
  async close(){this.closed=true;}
  async call(name,args){
    this.calls.push({name,args});
    if(name==='health_report')return{structuredContent:{platform:'win32',overall:'ok',checks:['platform_supported','session_active','ax_capability'].map(name=>({name,status:'pass'}))}};
    if(name==='list_windows')return{structuredContent:{windows:[{pid:100,window_id:200}]}};
    if(name==='get_window_state'){
      this.snapshot++;
      const elements=[{element_index:0,role:'Button',label:`Counter ${this.clicks}`,actions:['invoke']},{element_index:1,role:'Edit',label:'Input',value:this.value,actions:['set_value']},{element_index:2,role:'List',label:'Rows',actions:['scroll']},{element_index:3,parent_index:2,role:'ScrollBar',label:'Vertical',value:this.position},{element_index:4,parent_index:3,role:'Button',label:'下一行',actions:['invoke']}].map(e=>({...e,enabled:true,element_token:`s${this.snapshot}:${e.element_index}`}));
      return{structuredContent:{pid:100,window_id:200,snapshot_id:`s${this.snapshot}`,elements,elements_complete:true,truncated:false}};
    }
    if(name==='click'){assert.equal(args.delivery_mode,'background');if(args.element_token.endsWith(':4'))this.position++;else this.clicks++;}
    if(name==='set_value')this.value=args.value;
    if(name==='verify_state')return{structuredContent:{status:this.verify}};
    return{structuredContent:{}};
  }
}
const observe=c=>c.call('observe',{pid:100,window_id:200});
function fixture(){const driver=new Driver();let time=0;const controller=new BackgroundController([{id:'local',client:driver}],{now:()=>time});return{driver,controller,advance:n=>time+=n};}

function controlReadback(driver){const call=driver.call.bind(driver);driver.catalog.push({name:'get_control_state'});driver.call=async(name,args)=>{if(name!=='get_control_state')return call(name,args);driver.calls.push({name,args});const r=await call('get_window_state',args);Object.assign(r.structuredContent,{scope:'control',source_element_token:args.element_token,elements_complete:false,elements:r.structuredContent.elements.filter(e=>e.element_index===Number(args.element_token.split(':').at(-1)))});return r;};}

test('automatic readback uses verified field state but keeps full views for clicks and explicit window requests',async()=>{
 const {driver,controller}=fixture();controlReadback(driver);
 try{const target={pid:100,window_id:200};let r=await controller.call('perform',{...target,operation:'fill',selector:{role:'Edit',label:'Input'},value:'自动中文'});assert.equal(r.status,'verified');assert.equal(r.observation.scope,'control');
  r=await controller.call('perform',{...target,operation:'fill',selector:{role:'Edit',label:'Input'},value:'完整',readback:'window'});assert.equal(r.observation.scope,'window');
  r=await controller.call('perform',{...target,operation:'click',selector:{role:'Button',label:'Counter 0'}});assert.equal(r.observation.scope,'window');
 }finally{await controller.close();}
});

test('automatic field mismatch triggers a full read without replaying input',async()=>{
 const {driver,controller}=fixture();controlReadback(driver);const call=driver.call.bind(driver);
 driver.call=async(name,args)=>{const r=await call(name,args);if(name==='get_control_state')r.structuredContent.elements[0].value='not yet confirmed';return r;};
 try{const r=await controller.call('perform',{pid:100,window_id:200,operation:'fill',selector:{role:'Edit',label:'Input'},value:'one input'});assert.equal(r.observation.scope,'window');assert.equal(r.status,'verified');assert.equal(driver.calls.filter(c=>c.name==='set_value').length,1);}finally{await controller.close();}
});

test('explicit verification reuses the exact fresh full observation when the adapter supports it',async()=>{
 const {driver,controller}=fixture();let verified;
 driver.verifyObservation=async(state,expect)=>{verified={state,expect};return{structuredContent:{status:'satisfied'}};};
 try{const r=await controller.call('perform',{pid:100,window_id:200,operation:'fill',selector:{role:'Edit',label:'Input'},value:'checked',expect:[{window:{exists:true}}]});assert.equal(r.status,'verified');assert.equal(r.observation.scope,'window');assert.equal(verified.state.elements,r.observation.elements);assert.equal(driver.calls.filter(c=>c.name==='get_window_state').length,2);assert.equal(driver.calls.filter(c=>c.name==='verify_state').length,0);}finally{await controller.close();}
});

test('target readback refreshes the selected control and explicitly marks incomplete window state',async()=>{
 const {driver,controller}=fixture(),call=driver.call.bind(driver);driver.catalog.push({name:'get_control_state'});
 driver.call=async(name,args)=>{if(name!=='get_control_state')return call(name,args);driver.calls.push({name,args});const result=await call('get_window_state',args);result.structuredContent.scope='control';result.structuredContent.source_element_token=args.element_token;result.structuredContent.elements_complete=false;result.structuredContent.elements=result.structuredContent.elements.filter(e=>e.element_index===Number(args.element_token.split(':').at(-1)));return result;};
 try{const result=await controller.call('perform',{pid:100,window_id:200,operation:'fill',selector:{role:'Edit',label:'Input'},value:'中文',readback:'target'});
  assert.equal(result.status,'verified');assert.equal(result.observation.scope,'control');assert.equal(result.observation.elements_complete,false);assert.equal(result.observation.elements.length,1);assert.equal(result.observation.elements[0].value,'中文');assert.equal(driver.calls.filter(x=>x.name==='get_control_state').length,1);
 }finally{await controller.close();}
});

test('target readback uses full state on unsupported adapters and preserves explicit verification',async()=>{
 const {driver,controller}=fixture();driver.verify='satisfied';
 try{const result=await controller.call('perform',{pid:100,window_id:200,operation:'fill',selector:{role:'Edit',label:'Input'},value:'中文',readback:'target',expect:[{window:{exists:true}}]});assert.equal(result.status,'verified');assert.equal(result.observation.scope,'window');assert.equal(result.observation.elements.length,5);assert.equal(driver.calls.filter(x=>x.name==='verify_state').length,1);}finally{await controller.close();}
});

test('invalid target readback never becomes verification and input is not replayed',async()=>{
 for(const fault of ['token','complete','multiple','scope']){
  const {driver,controller}=fixture(),call=driver.call.bind(driver);driver.catalog.push({name:'get_control_state'});
  driver.call=async(name,args)=>{if(name!=='get_control_state')return call(name,args);const r=await call('get_window_state',args),s=r.structuredContent;s.scope=fault==='scope'?'unknown':'control';s.source_element_token=fault==='token'?'other':args.element_token;s.elements_complete=fault==='complete';s.elements=s.elements.filter(e=>e.role==='Edit');if(fault==='multiple')s.elements.push({...s.elements[0]});return r;};
  try{await assert.rejects(controller.call('perform',{pid:100,window_id:200,operation:'fill',selector:{role:'Edit',label:'Input'},value:'one input',readback:'target'}),/CONTROL_SCOPE_INVALID/);assert.equal(driver.calls.filter(c=>c.name==='set_value').length,1);}finally{await controller.close();}
 }
});

test('native target readback preserves explicit verification and full refreshed result',async()=>{
 const {driver,controller}=fixture(),call=driver.call.bind(driver);driver.catalog.push({name:'get_control_state'});driver.verify='satisfied';
 driver.call=async(name,args)=>{if(name!=='get_control_state')return call(name,args);const r=await call('get_window_state',args);Object.assign(r.structuredContent,{scope:'control',source_element_token:args.element_token,elements_complete:false,elements:r.structuredContent.elements.filter(e=>e.role==='Edit')});return r;};
 try{const r=await controller.call('perform',{pid:100,window_id:200,operation:'fill',selector:{role:'Edit',label:'Input'},value:'verified',readback:'target',expect:[{window:{exists:true}}]});assert.equal(r.status,'verified');assert.equal(r.observation.scope,'window');assert.equal(r.observation.elements.length,5);}finally{await controller.close();}
});

test('targeted preparation preserves unique selection and returns a full fresh readback without false effects',async()=>{
 const {driver,controller}=fixture(),call=driver.call.bind(driver),routes=[];
 driver.catalog.push({name:'get_target_state'});
 driver.call=async(name,args)=>{
  routes.push(name);
  if(name==='get_window_state'||name==='get_target_state'){
   const result=await call('get_window_state',args);result.structuredContent.elements[0].label='Stable button';
   if(name==='get_target_state'){result.structuredContent.selector_scope=args.selector_scope;result.structuredContent.elements=result.structuredContent.elements.filter(e=>e.role===args.selector_scope.role&&e.label===args.selector_scope.label);}
   return result;
  }return call(name,args);
 };
 const result=await controller.call('perform',{pid:100,window_id:200,operation:'click',selector:{role:'Button',label:'Stable button'}});
 assert.equal(result.status,'executed_unverified');assert.equal(result.observation.elements.length,5);assert.equal(result.observation.elements_complete,true);
 assert.equal(routes.filter(n=>n==='get_target_state').length,1);assert.equal(routes.filter(n=>n==='get_window_state').length,1);
 await controller.close();
});

test('targeted preparation refuses duplicates, incomplete scopes and mismatched scope echoes before input',async()=>{
 for(const fault of ['duplicate','truncated','wrong-scope']){
  const {driver,controller}=fixture(),call=driver.call.bind(driver);driver.catalog.push({name:'get_target_state'});
  driver.call=async(name,args)=>{
   if(name!=='get_target_state')return call(name,args);
   const result=await call('get_window_state',args),state=result.structuredContent;state.selector_scope=fault==='wrong-scope'?{role:'Edit',label:'Other'}:args.selector_scope;
   state.elements=state.elements.filter(e=>e.role==='Edit');if(fault==='duplicate')state.elements.push({...state.elements[0],element_index:9,element_token:'duplicate'});if(fault==='truncated'){state.truncated=true;state.elements_complete=false;}return result;
  };
  await assert.rejects(controller.call('perform',{pid:100,window_id:200,operation:'fill',selector:{role:'Edit',label:'Input'},value:'x'}),/SELECTOR_NOT_UNIQUE|TARGET_SCOPE_INVALID/);
  assert.equal(driver.calls.some(c=>c.name==='set_value'),false);await controller.close();
 }
});

test('click consumes the snapshot and returns a fresh observation',async()=>{
  const{driver,controller}=fixture();const state=await observe(controller);
  const result=await controller.call('click',{observation_id:state.observation_id,element_index:0});
  assert.equal(result.status,'effect_observed');assert.notEqual(result.observation.observation_id,state.observation_id);
  await assert.rejects(controller.call('click',{observation_id:state.observation_id,element_index:0}),/STALE_OBSERVATION/);
  assert.equal(driver.clicks,1);
});
test('fill verifies structured value and scrolling selects only an observed descendant button',async()=>{
  const{driver,controller}=fixture();let state=await observe(controller);
  const filled=await controller.call('fill',{observation_id:state.observation_id,element_index:1,value:'后台中文'});
  assert.equal(filled.status,'verified');
  const scrolled=await controller.call('scroll',{observation_id:filled.observation.observation_id,element_index:2,direction:'down'});
  assert.equal(scrolled.route,'observed-scrollbar-button');assert.equal(driver.position,1);
  assert.equal(driver.calls.filter(c=>c.name==='scroll').length,0);
});
test('foreground overrides, malformed postconditions and absent background capability cause no input',async()=>{
  const{driver,controller}=fixture();let state=await observe(controller);
  await assert.rejects(controller.call('click',{observation_id:state.observation_id,element_index:0,delivery_mode:'foreground'}),/Unsupported argument/);
  await assert.rejects(controller.call('click',{observation_id:state.observation_id,element_index:0,expect:[{element:{selector:{role:'Button'},exists:false}}]}),/absence/);
  driver.catalog[0].inputSchema={};
  await assert.rejects(controller.call('click',{observation_id:state.observation_id,element_index:0}),/BACKGROUND_NOT_ADVERTISED/);
  assert.equal(driver.clicks,0);
});
test('unknown or unmet postconditions are never success',async()=>{
  const{driver,controller}=fixture();let state=await observe(controller);
  const input={observation_id:state.observation_id,element_index:0,expect:[{window:{exists:true}}]};
  assert.equal((await controller.call('click',input)).status,'postcondition_unknown');
  state=await observe(controller);driver.verify='unsatisfied';
  assert.equal((await controller.call('click',{...input,observation_id:state.observation_id})).status,'postcondition_unsatisfied');
});
test('new observations and expiry invalidate old tokens; backend errors are not retried',async()=>{
  const{driver,controller,advance}=fixture();const old=await observe(controller);let state=await observe(controller);
  await assert.rejects(controller.call('fill',{observation_id:old.observation_id,element_index:1,value:'x'}),/STALE/);
  advance(60001);await assert.rejects(controller.call('click',{observation_id:state.observation_id,element_index:0}),/STALE/);
  state=await observe(controller);const original=driver.call.bind(driver);let attempts=0;
  driver.call=async(name,args)=>{if(name==='click'){attempts++;throw Error('background_unavailable');}return original(name,args);};
  await assert.rejects(controller.call('click',{observation_id:state.observation_id,element_index:0}),/background_unavailable/);
  await assert.rejects(controller.call('click',{observation_id:state.observation_id,element_index:0}),/STALE/);
  assert.equal(attempts,1);await controller.close();assert.equal(driver.closed,true);
});

test('native scrolling permits user focus/cursor changes elsewhere while the target stays background',async()=>{
  const driver=new Driver();let received;
  const controller=new BackgroundController([{id:'local',client:driver,nativeScroll:async(input,options)=>{received={input,options};driver.position++;return{route:'uia-scroll-pattern',moved:true,targetRemainedBackground:true,foregroundUnchanged:false,focusUnchanged:false,cursorUnchanged:false};}}]);
  const state=await observe(controller);
  const result=await controller.call('scroll',{observation_id:state.observation_id,element_index:2,direction:'down'});
  assert.equal(result.status,'verified');assert.equal(received.input.window_id,200);assert.equal(received.input.label,'Rows');
  assert.equal(driver.calls.filter(c=>c.name==='scroll'||c.name==='click').length,0);
  await controller.close();assert.equal(received.options.signal.aborted,true);
  await assert.rejects(controller.call('windows',{}),/SESSION_ENDED/);
});

test('a moved scroll position without target background proof is not verified',async()=>{
  const driver=new Driver();
  const controller=new BackgroundController([{id:'local',client:driver,nativeScroll:async()=>({route:'uia-scroll-pattern',moved:true,targetRemainedBackground:false,foregroundUnchanged:true,focusUnchanged:true})}]);
  try{const state=await observe(controller);const result=await controller.call('scroll',{observation_id:state.observation_id,element_index:2,direction:'down'});assert.equal(result.status,'executed_unverified');}finally{await controller.close();}
});
