import {randomUUID, createHash} from 'node:crypto';
import {validate} from './tools.mjs';
import {sendKeyboard} from './keyboard.mjs';
import {setTimeout as delay} from 'node:timers/promises';

const data = result => result.structuredContent ?? {};
function fail(code, message) { const error = Error(`${code}: ${message}`); error.code = code; throw error; }
function checkCancelled(signal, inputStarted=false) {
  if(signal?.aborted)fail(inputStarted?'INPUT_RESULT_UNKNOWN':'REQUEST_CANCELLED',inputStarted?'Cancellation arrived after input started; reobserve and do not retry automatically.':'Cancelled before input.');
}
const WINDOW = ['pid', 'window_id'];
const signature = elements => createHash('sha256').update(JSON.stringify(elements.map(e => ({role:e.role,label:e.label,value:e.value,selected:e.selected,enabled:e.enabled,frame:e.frame})))).digest('hex');
const identity = e => JSON.stringify([e.role, e.label]);

export class BackgroundController {
  constructor(devices, {now = Date.now} = {}) {
    this.devices = new Map(devices.map(device => [device.id, {...device, queue: Promise.resolve()}]));
    if (!devices.length || this.devices.size !== devices.length) throw Error('Device IDs must be present and unique.');
    this.observations = new Map();
    this.windowTargets = new Map();
    this.now = now;
    this.session = `stillhand-${randomUUID()}`;
    this.abort=new AbortController();
  }
  device(id) {
    const device = this.devices.get(id ?? 'local');
    if (!device) fail('DEVICE_UNKNOWN', 'Choose a preconfigured device; tools cannot register or change device transports.');
    return device;
  }
  async ready(device,{requireAccessibility=true}={}) {
    if(this.closed)fail('SESSION_ENDED','This control session has ended.');
    await device.client.connect();
    if(device.generation!==device.client.generation){
      for(const [key,cached]of this.observations)if(cached.deviceId===device.id)this.observations.delete(key);
      for(const [key,cached]of this.windowTargets)if(cached.deviceId===device.id)this.windowTargets.delete(key);
      device.generation=device.client.generation;
    }
    const required=['platform_supported','session_active',...(requireAccessibility?['ax_capability']:[])];
    const health = data(await device.client.call('health_report', {include:['binary_version',...required]}));
    if (!['win32','darwin','linux'].includes(health.platform)) fail('PLATFORM_UNSUPPORTED', 'This desktop adapter requires Windows, macOS, or Linux.');
    if (health.overall === 'failed'||!required.every(name=>health.checks?.some(c=>c.name===name&&c.status==='pass'))) fail('DEVICE_NOT_READY', 'Driver checks failed or are unknown: '+required.map(name=>name+'='+(health.checks?.find(c=>c.name===name)?.status??'unknown')).join(', '));
    device.platform = health.platform;
    return health;
  }
  catalog(device, method) {
    const tool = device.client.catalog.find(t => t.name === method);
    if (!tool) fail('CAPABILITY_UNAVAILABLE', `Driver does not advertise ${method}.`);
    return tool;
  }
  assertBackground(device, method) {
    const tool = this.catalog(device, method);
    if (!tool.inputSchema?.properties?.delivery_mode?.enum?.includes('background')) {
      fail('BACKGROUND_NOT_ADVERTISED', `Driver schema does not declare background delivery for ${method}; no foreground fallback was used.`);
    }
  }
  async observe(device, input, signal, selector, elementToken) {
    if(this.closed)fail('SESSION_ENDED','This control session has ended.');
    checkCancelled(signal);
    for (const field of WINDOW) if (!Number.isSafeInteger(input[field]) || input[field] <= 0) fail('TARGET_REQUIRED', 'Use an exact pid and window_id returned by windows.');
    // A driver may share snapshot handles across windows. Keep only its latest observation.
    for (const [key,cached] of this.observations) if(cached.deviceId===device.id)this.observations.delete(key);
    const control=elementToken&&device.client.catalog.some(t=>t.name==='get_control_state');
    const scoped=!control&&selector&&device.client.catalog.some(t=>t.name==='get_target_state');
    const method=control?'get_control_state':scoped?'get_target_state':'get_window_state';
    const args={pid:input.pid,window_id:input.window_id,include_screenshot:input.include_screenshot??false,include_accessibility_tree:true,max_elements:500,session:this.session,...(device.client.supportsObservationAnchor&&input.state?.snapshot_id?{observation_anchor:input.state.snapshot_id}:{}),...(control?{element_token:elementToken}:scoped?{selector_scope:selector}:{})};
    let raw,screenshot;
    try{raw=await device.client.call(method,args);}
    catch(error){
      if(!input.include_screenshot||error.code!=='SCREENSHOT_UNAVAILABLE')throw error;
      checkCancelled(signal);
      raw=await device.client.call(method,{...args,include_screenshot:false});
      screenshot={status:'unavailable',code:'SCREENSHOT_UNAVAILABLE'};
    }
    checkCancelled(signal);
    const state = data(raw);
    if (!Array.isArray(state.elements) || typeof state.snapshot_id !== 'string') fail('STRUCTURED_STATE_REQUIRED', `Driver did not provide structured elements and a snapshot ID (elements=${Array.isArray(state.elements)?'array':typeof state.elements}, snapshot_id=${typeof state.snapshot_id}, structured_content=${typeof raw.structuredContent}). Inspect fresh state; do not replay any earlier action.`);
    if (state.pid !== input.pid || state.window_id !== input.window_id) fail('TARGET_MISMATCH', 'Observed driver target differs from the requested window.');
    if(control&&state.scope==='control'&&(state.source_element_token!==elementToken||state.elements.length!==1||state.elements_complete!==false||state.truncated===true))fail('CONTROL_SCOPE_INVALID','A control readback must identify the requested token, contain one control and cannot claim window completeness.');
    if(control&&!['control','window'].includes(state.scope))fail('CONTROL_SCOPE_INVALID','The driver did not identify the readback scope.');
    if(scoped&&(identity(state.selector_scope??{})!==identity(selector)||state.elements_complete!==true||state.truncated===true||state.elements.some(e=>identity(e)!==identity(selector))))fail('TARGET_SCOPE_INVALID','The driver did not provide a complete exact selector scope; no input was sent.');
    const id = randomUUID();
    const record = {deviceId:device.id,pid:input.pid,window_id:input.window_id,state,time:this.now()};
    this.observations.set(id, record);
    if (this.observations.size > 64) this.observations.delete(this.observations.keys().next().value);
    return {observation_id:id,device_id:device.id,pid:input.pid,window_id:input.window_id,scope:state.scope??(scoped?'selector':'window'),elements:state.elements,elements_complete:state.elements_complete===true,truncated:state.truncated===true,
      ...(Object.hasOwn(state,'minimized')?{minimized:state.minimized}:{}),
      ...(input.include_screenshot ? {images:raw.content?.filter(c=>c.type==='image')??[],screenshot:screenshot??{status:raw.content?.some(c=>c.type==='image')?'available':'unavailable',...(raw.content?.some(c=>c.type==='image')?{}:{code:'SCREENSHOT_NOT_PROVIDED'})}} : {})};
  }
  take(device, input) {
    const cached = this.observations.get(input.observation_id);
    if (!cached || cached.deviceId !== device.id || this.now()-cached.time > 60_000) fail('STALE_OBSERVATION', 'Observe this device/window again before input.');
    this.observations.delete(input.observation_id);
    const element = cached.state.elements.find(e=>e.element_index===input.element_index);
    if (!element || element.enabled===false) fail('ELEMENT_UNAVAILABLE', 'Choose an enabled element from this observation.');
    return {...cached, element};
  }
  target(cached, element=cached.element) {
    if (typeof element.element_token !== 'string') fail('ELEMENT_TOKEN_REQUIRED', 'The driver must provide opaque per-snapshot element tokens.');
    return {pid:cached.pid,window_id:cached.window_id,element_token:element.element_token,session:this.session};
  }
  scrollButton(cached, direction, by) {
    const labels = {down:by==='page'?['向下翻页','Page down']:['下一行','Next line'],up:by==='page'?['向上翻页','Page up']:['上一行','Previous line']};
    if (!labels[direction]) return null;
    const all = cached.state.elements;
    const descendants = all.filter(candidate => {
      const visited = new Set();
      let parent = candidate.parent_index;
      while (parent !== undefined && !visited.has(parent)) {
        if (parent===cached.element.element_index) return true;
        visited.add(parent); parent=all.find(e=>e.element_index===parent)?.parent_index;
      }
      return false;
    });
    const buttons = descendants.filter(e=>e.role==='Button'&&e.actions?.includes('invoke')&&labels[direction].includes(e.label));
    return buttons.length===1?buttons[0]:null;
  }
  async verifyAfter(device,target,expect,after,signal){
    let verification;
    if(typeof device.client.verifyObservation==='function'&&after.scope==='window'){
      const cached=this.observations.get(after.observation_id);
      if(!cached)fail('STALE_OBSERVATION','The verification observation is no longer current.');
      verification=data(await device.client.verifyObservation(cached.state,expect));
    }else{
      this.catalog(device,'verify_state');
      verification=data(await device.client.call('verify_state',{pid:target.pid,window_id:target.window_id,expect,include_screenshot:false,timeout_ms:0,stable_samples:1,session:this.session}));
      after=await this.observe(device,target,signal);
    }
    checkCancelled(signal,true);return{verification,after};
  }
  async action(device, method, input, signal) {
    checkCancelled(signal);
    let inputStarted=false;
    try {
    if ('delivery_mode' in input || 'x' in input || 'y' in input) fail('BACKGROUND_ONLY', 'This interface accepts semantic background actions only.');
    const cached = this.take(device,input);
    let route,nativeProof;
    if (method==='click') {
      this.assertBackground(device,'click');
      if (!cached.element.actions?.includes('invoke')&&!cached.element.actions?.includes('press')) fail('CLICK_UNSUPPORTED', 'The observed element has no semantic click action.');
      inputStarted=true;
      const clicked=data(await device.client.call('click',{...this.target(cached),delivery_mode:'background'}));
      route=clicked.route??'semantic-click';
    } else if (method==='fill') {
      this.catalog(device,'set_value');
      if (typeof input.value!=='string'||!cached.element.actions?.includes('set_value')) fail('FILL_UNSUPPORTED', 'Provide a value and a control that advertises set_value.');
      inputStarted=true;
      const filled=data(await device.client.call('set_value',{...this.target(cached),value:input.value})); route=filled.route??'value-pattern';
    } else if (method==='scroll') {
      if (!['up','down','left','right'].includes(input.direction)||!['line','page'].includes(input.by??'line')) fail('SCROLL_ARGUMENTS','Choose direction and line/page.');
      const count=input.amount??1;
      if (!Number.isInteger(count)||count<1||count>10) fail('SCROLL_ARGUMENTS','amount must be 1..10.');
      const button = device.platform==='win32'?this.scrollButton(cached,input.direction,input.by??'line'):null;
      if (device.nativeScroll&&cached.element.actions?.includes('scroll')) {
        inputStarted=true;
        nativeProof=await device.nativeScroll({pid:cached.pid,window_id:cached.window_id,role:cached.element.role,label:cached.element.label,direction:input.direction,by:input.by??'line',amount:count},{signal});
        route=nativeProof.route;
      } else if (button && count===1) {
        this.assertBackground(device,'click');
        inputStarted=true;
        await device.client.call('click',{...this.target(cached,button),delivery_mode:'background'});route='observed-scrollbar-button';
      } else {
        this.assertBackground(device,'scroll');
        if (!cached.element.actions?.includes('scroll')) fail('SCROLL_UNSUPPORTED','This observed control does not advertise scrolling.');
        inputStarted=true;
        const scrolled=data(await device.client.call('scroll',{...this.target(cached),direction:input.direction,amount:count,by:input.by??'line',delivery_mode:'background'}));route=scrolled.route??'native-background-scroll';nativeProof=scrolled.nativeProof;
      }
    } else fail('ACTION_UNSUPPORTED','Unknown action.');
    checkCancelled(signal,true);
    const mode=input.readback??'auto',targetReadback=!input.expect&&(mode==='target'||(mode==='auto'&&method==='fill'));
    let after = await this.observe(device,cached,signal,undefined,targetReadback?cached.element.element_token:undefined);
    if(after.scope==='control'&&method==='fill'){
      const field=after.elements[0],stable=identity(field)===identity(cached.element)&&field.enabled!==false&&field.offscreen!==true&&JSON.stringify(field.frame)===JSON.stringify(cached.element.frame);
      if(!stable||!Object.hasOwn(field,'value')||String(field.value)!==input.value)after=await this.observe(device,this.observations.get(after.observation_id),signal);
    }
    const comparable=cached.state.selector_scope?after.elements.filter(e=>identity(e)===identity(cached.state.selector_scope)):after.elements;
    let status=(after.scope==='control'?signature([cached.element])!==signature(after.elements):signature(cached.state.elements)!==signature(comparable))?'effect_observed':'executed_unverified';
    if(nativeProof)status=nativeProof.moved&&nativeProof.targetRemainedBackground===true?'verified':'executed_unverified';
    if (method==='fill') {
      const candidates=after.scope==='control'?after.elements:after.elements.filter(e=>identity(e)===identity(cached.element));
      status=candidates.length===1&&Object.hasOwn(candidates[0],'value')&&String(candidates[0].value)===input.value?'verified':'executed_unverified';
    }
    let verification;
    if (input.expect) {
      ({verification,after}=await this.verifyAfter(device,cached,input.expect,after,signal));
      status=verification.status==='satisfied'?'verified':verification.status==='unsatisfied'?'postcondition_unsatisfied':'postcondition_unknown';
    }
    return {status,delivery_mode:'background',route,nativeProof,verification,observation:after};
    } catch(error) {checkCancelled(signal,inputStarted);throw error;}
  }
  async perform(device,input,signal) {
    const observed=await this.observe(device,input,signal,input.selector);
    const matches=observed.elements.filter(e=>e.role===input.selector.role&&e.label===input.selector.label);
    if(matches.length!==1)fail('SELECTOR_NOT_UNIQUE',`Expected exactly one control; found ${matches.length}. No input was sent.`);
    const {device_id,pid,window_id,selector,operation,...args}=input;
    return this.action(device,operation,{...args,observation_id:observed.observation_id,element_index:matches[0].element_index},signal);
  }
  async keyboard(device,input,signal){
    let inputStarted=false;
    try{
      const before=!input.selector&&device.client.keyboardChecksWindowIdentity===true?null:await this.observe(device,input,signal);
      if(!before)for(const [key,cached]of this.observations)if(cached.deviceId===device.id)this.observations.delete(key);
      const matches=input.selector?before.elements.filter(e=>e.role===input.selector.role&&e.label===input.selector.label):[];
      if(input.selector&&matches.length!==1)fail('SELECTOR_NOT_UNIQUE',`Expected one keyboard control; found ${matches.length}. Inspect fresh state; do not replay any earlier action.`);
      if(input.operation==='text'&&input.text_mode!=='insert'){
        const element=matches[0];
        if(input.text_mode==='append'&&typeof element.value!=='string')fail('VALUE_UNKNOWN','Append requires the current field value.');
        const value=input.text_mode==='append'?element.value+input.text:input.text;
        if(value.length>65536)fail('VALUE_TOO_LONG','Combined field value exceeds the limit.');
        const result=await this.action(device,'fill',{observation_id:before.observation_id,element_index:element.element_index,value,expect:input.expect,readback:input.readback},signal);
        return {...result,keyboard:{operation:'text',text_mode:input.text_mode,requested_mode:'not_applicable',actual_mode:'not_applicable',focus_used:false}};
      }
      this.observations.delete(before?.observation_id);
      const method={key:'press_key',shortcut:'hotkey',text:'type_text'}[input.operation];
      const args={pid:input.pid,window_id:input.window_id,scope:'window',session:this.session};
      if(input.selector)args.element_token=matches[0].element_token;
      if(input.operation==='key')args.key=input.key;
      else if(input.operation==='shortcut')args.keys=input.keys;
      else args.text=input.text;
      const delivery=await sendKeyboard(device,method,args,{focusPolicy:input.focus_policy??'auto',signal,onDispatch:()=>{inputStarted=true;}});
      checkCancelled(signal,true);
      let observation=await this.observe(device,input,signal),verification;
      let status=before&&signature(before.elements)!==signature(observation.elements)?'effect_observed':'executed_unverified';
      if(input.expect){
        const result=await this.verifyAfter(device,input,input.expect,observation,signal);verification=result.verification;observation=result.after;
        status=verification.status==='satisfied'?'verified':verification.status==='unsatisfied'?'postcondition_unsatisfied':'postcondition_unknown';
      }
      return {status,delivery_mode:delivery.requested_mode,route:delivery.result.structuredContent?.route??'keyboard',keyboard:{operation:input.operation,text_mode:input.text_mode,focus_policy:delivery.focus_policy,requested_mode:delivery.requested_mode,actual_mode:delivery.actual_mode,fallback_reason:delivery.fallback_reason},verification,observation};
    }catch(error){const proof=error.result?.structuredContent;if(proof?.effect==='refused'&&proof.delivery?.delivered_count===0)inputStarted=false;if(error.code!=='INPUT_RESULT_UNKNOWN')checkCancelled(signal,inputStarted);throw error;}
  }
  async discover(device){
    const result=data(await device.client.call('list_windows',{}));
    for(const [key,cached]of this.windowTargets)if(cached.deviceId===device.id)this.windowTargets.delete(key);
    const windows=(result.windows??[]).map(window=>{
      if(typeof window.started!=='string'||!window.started)return window;
      const token=randomUUID();this.windowTargets.set(token,{...window,deviceId:device.id,time:this.now(),generation:device.generation});
      return {...window,window_token:token};
    });
    return {...result,device_id:device.id,windows};
  }
  async closeWindow(device,input,signal){
    const target=this.windowTargets.get(input.window_token);
    if(!target||target.deviceId!==device.id||target.generation!==device.generation||this.now()-target.time>60000)fail('STALE_WINDOW','Discover windows again before closing.');
    this.windowTargets.delete(input.window_token);
    for(const [key,cached]of this.observations)if(cached.deviceId===device.id)this.observations.delete(key);
    const args={pid:target.pid,window_id:target.window_id,expected_started:target.started,expected_title:target.title};
    let dispatched=false;
    const result=(status,outcome,state)=>({status,outcome,closed:state.exists===false,close_requested:dispatched,device_id:device.id,pid:target.pid,window_id:target.window_id,window:state});
    const inspect=async()=>{
      checkCancelled(signal,dispatched);
      const state=data(await device.client.call('get_window_status',args));
      checkCancelled(signal,dispatched);
      if(state.pid!==target.pid||state.window_id!==target.window_id)fail('TARGET_CHANGED','Window status returned a different target.');
      if(state.exists===true&&state.started!==target.started)fail('TARGET_CHANGED','Window process identity changed.');
      return state;
    };
    try{
      let state=await inspect();
      if(state.exists===false)return result('verified','already_closed',state);
      if(state.exists!==true)return result('postcondition_unknown','presence_unknown',state);
      if(state.title!==target.title)fail('TARGET_CHANGED','Window title changed; discover the intended target again.');
      checkCancelled(signal);
      dispatched=true;
      await device.client.call('close_window',args);
      const deadline=performance.now()+(input.wait_ms??2000);
      do{
        state=await inspect();
        if(state.exists===false)return result('verified','closed',state);
        if(performance.now()>=deadline)break;
        await delay(Math.min(50,Math.max(1,deadline-performance.now())),undefined,{signal});
      }while(true);
      return result(state.exists===true?'close_pending':'postcondition_unknown',state.exists===true?'window_remains':'presence_unknown',state);
    }catch(error){
      if(error.result?.structuredContent?.effect==='refused')dispatched=false;
      checkCancelled(signal,dispatched);
      if(dispatched){error.code='INPUT_RESULT_UNKNOWN';error.message='Close outcome is unknown; inspect fresh windows and do not replay automatically. '+error.message;}
      throw error;
    }
  }
  async call(name,input={}, {signal}={}) {
    validate(name,input);
    if(this.closed)fail('SESSION_ENDED','This control session has ended.');
    signal=signal?AbortSignal.any([this.abort.signal,signal]):this.abort.signal;
    checkCancelled(signal);
    if(name==='devices'){
      const result=await Promise.all([...this.devices.values()].map(async device=>{try{return {device_id:device.id,...await this.ready(device)};}catch(error){return {device_id:device.id,status:'unavailable',error:error.message};}}));
      checkCancelled(signal);return result;
    }
    const device=this.device(input.device_id);
    const queuedAt=this.now();
    const task=device.queue.then(async()=>{
      const startedAt=this.now();
      checkCancelled(signal);
      if(device.context)device.context.signal=signal;
      try{
        await this.ready(device,{requireAccessibility:name!=='windows'});checkCancelled(signal);
        if(name==='windows')return await this.discover(device);
        if(name==='close_window')return {...await this.closeWindow(device,input,signal),timing:{queue_wait_ms:Math.max(0,startedAt-queuedAt),execution_ms:Math.max(0,this.now()-startedAt)}};
        if(name==='observe')return await this.observe(device,input,signal);
        if(name==='keyboard')return await this.keyboard(device,input,signal);
        if(name==='perform')return {...await this.perform(device,input,signal),timing:{queue_wait_ms:Math.max(0,startedAt-queuedAt),execution_ms:Math.max(0,this.now()-startedAt)}};
        return await this.action(device,name,input,signal);
      }catch(error){if(error.code!=='INPUT_RESULT_UNKNOWN')checkCancelled(signal);throw error;}
      finally{if(device.context)delete device.context.signal;}
    });
    device.queue=task.catch(()=>{});
    return task;
  }
  async close() {
    this.closed=true;this.abort.abort();
    this.observations.clear();
    this.windowTargets.clear();
    await Promise.allSettled([...this.devices.values()].map(async d=>{
      if(d.client.connection)await d.client.call('end_session',{session:this.session},{timeoutMs:1000}).catch(()=>{});
      await d.client.close();
      await d.nativeScroll?.close?.();
    }));
  }
}
