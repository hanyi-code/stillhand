const string={type:'string'};
const integer={type:'integer',minimum:0};
const device={device_id:{type:'string',description:'A device ID from devices; default local.'}};
const readback={enum:['auto','window','target'],description:'auto (default) checks filled controls directly and keeps full-window feedback for other actions or explicit postconditions; window always returns full state; target requests scoped feedback where supported. Uncertain field results trigger a full read without replay.'};
const action={...device,readback,observation_id:{type:'string',description:'Fresh observation_id from observe or the previous action result.'},element_index:integer,expect:{type:'array',minItems:1,maxItems:8,items:{type:'object'},description:'Optional explicit native verify_state predicates. Unknown results do not imply success.'}};
const target={...device,pid:{type:'integer',minimum:1},window_id:{type:'integer',minimum:1}};
const value={type:'string',maxLength:65536};
const scrolling={direction:{enum:['up','down','left','right']},by:{enum:['line','page']},amount:{type:'integer',minimum:1,maximum:10}};
const selector={type:'object',properties:{role:{type:'string',minLength:1,maxLength:128},label:{type:'string',maxLength:4096}},required:['role','label'],additionalProperties:false};
function tool(name,description,properties,required=[],readOnly=false){return{name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},annotations:{readOnlyHint:readOnly,destructiveHint:!readOnly,idempotentHint:readOnly,openWorldHint:!readOnly}};}
export const tools=[
  tool('browser_tabs','Discover connected Stillhand Companion profiles and page tabs. Use this browser channel for silent page actions, including inactive tabs and minimized browser windows.',{},[],true),
  tool('browser_open','Open an HTTP or HTTPS page in an exact connected profile. Desktop tabs open inactive; a managed headless browser selects its own tab for rendering. Select window_id from discovery when multiple windows exist. Never creates or activates a desktop window. Opening is unverified; observe the returned tab before further input.',{profile_id:string,window_id:{type:'integer',minimum:1},url:{type:'string',maxLength:8192}},['profile_id','url']),
  tool('browser_observe','Read a fresh frame-scoped DOM observation. target_text admits exact visible-text click targets; max_value_length requests bounded full DOM field values. Desktop windows and tabs stay unchanged. Managed headless targets are selected for rendering.',{profile_id:string,tab_id:{type:'integer',minimum:1},frame_id:integer,max_value_length:{type:'integer',minimum:1,maximum:65536},target_text:{type:'string',minLength:1,maxLength:512}},['profile_id','tab_id'],true),
  tool('browser_action','Act once on a fresh browser element: click, replace text, or scroll. No desktop pointer or focus APIs are used. Desktop tabs remain inactive; managed headless browsers select their own target tab for rendering. Click delivery alone is unverified; inspect the result or supply element postconditions. Navigation may invalidate the reply; never replay uncertain actions.',{profile_id:string,tab_id:{type:'integer',minimum:1},frame_id:integer,document_id:string,observation_id:string,element_id:integer,operation:{enum:['click','fill','scroll']},value,...scrolling,expect:action.expect},['profile_id','tab_id','document_id','observation_id','element_id','operation']),
  tool('devices','Inspect preconfigured desktop devices and actual driver/session/accessibility readiness.',{},[],true),
  tool('windows','Discover exact native windows on one configured device.',device,[],true),
  tool('close_window','Request normal native window closure once, including minimized windows, without activation or keyboard injection. Use a fresh window_token from windows. Verifies disappearance; pending prompts or unsaved work are never accepted or discarded automatically.',{...device,window_token:{type:'string',maxLength:128},wait_ms:{type:'integer',minimum:100,maximum:10000}},['window_token']),
  tool('observe','Capture structured, snapshot-scoped elements from one exact window. Old observations for this window become stale.',{...device,pid:{type:'integer',minimum:1},window_id:{type:'integer',minimum:1},include_screenshot:{type:'boolean'}},['pid','window_id'],true),
  tool('click','Semantic background click only. Returns fresh state and distinguishes observed effects from unverified execution. Never retries or activates the window.',action,['observation_id','element_index']),
  tool('fill','Replace an explicitly selected settable value without key or clipboard injection, then verify its observed value.',{...action,value:{type:'string',maxLength:65536}},['observation_id','element_index','value']),
  tool('scroll','Scroll the selected surface in background and check actual position. Units depend on the native control; Explorer only accepts line and uses wheel notches. Unsupported or unchanged state is never declared verified.',{...action,direction:{enum:['up','down','left','right']},by:{enum:['line','page']},amount:{type:'integer',minimum:1,maximum:10}},['observation_id','element_index','direction']),
  tool('perform','One queued background step: observe the exact window, resolve one exact role/label selector, act once, and return fresh state. Use concurrent requests for independent tasks; one desktop serializes complete steps and distinct devices run concurrently.',{...target,selector:{type:'object',properties:{role:{type:'string',minLength:1,maxLength:128},label:{type:'string',maxLength:4096}},required:['role','label'],additionalProperties:false},operation:{enum:['click','fill','scroll']},value,...scrolling,readback,expect:action.expect},['pid','window_id','selector','operation']),
  tool('keyboard','Window-directed key, shortcut or text input. Default auto and background_only never activate or restore a window on any OS. Explicit foreground must be permitted by the task; default task authorization adds no per-action prompts. Never retry a refused background action as foreground automatically. Text replace/append uses semantic values without focus; insert uses the window current input field.',{...target,selector,operation:{enum:['key','shortcut','text']},key:{type:'string',maxLength:32},keys:{type:'array',minItems:1,maxItems:5,items:{type:'string'}},text:{type:'string',maxLength:65536},text_mode:{enum:['replace','append','insert']},focus_policy:{enum:['auto','background_only','foreground']},readback,expect:action.expect},['pid','window_id','operation']),
];

export function validate(name,args){
  const schema=tools.find(t=>t.name===name)?.inputSchema;
  if(!schema)throw Error('UNKNOWN_TOOL');
  if(!args||typeof args!=='object'||Array.isArray(args))throw Error('Expected an arguments object.');
  for(const key of Object.keys(args))if(!Object.hasOwn(schema.properties,key))throw Error(`Unsupported argument ${key}. Foreground/coordinate overrides are not admitted.`);
  for(const key of schema.required)if(args[key]===undefined)throw Error(`Missing ${key}.`);
  for(const [key,value]of Object.entries(args)){
    const field=schema.properties[key];
    if(field.enum&&!field.enum.includes(value))throw Error(`Invalid ${key}.`);
    if(field.type==='string'&&typeof value!=='string')throw Error(`Invalid ${key}.`);
    if(field.type==='string'&&field.maxLength&&value.length>field.maxLength)throw Error(`Value too long for ${key}.`);
    if(field.type==='boolean'&&typeof value!=='boolean')throw Error(`Invalid ${key}.`);
    if(field.type==='integer'&&(!Number.isSafeInteger(value)||value<(field.minimum??0)||value>(field.maximum??Number.MAX_SAFE_INTEGER)))throw Error(`Invalid ${key}.`);
    if(field.type==='array'&&(!Array.isArray(value)||value.length<field.minItems||value.length>field.maxItems))throw Error(`Invalid ${key}.`);
  }
  if(name==='browser_observe'&&args.target_text!==undefined&&!args.target_text.trim())throw Error('target_text must contain visible text.');
  if(name==='browser_open'){
    let url;try{url=new URL(args.url);}catch{throw Error('Expected an absolute HTTP or HTTPS URL.');}
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('Expected an HTTP or HTTPS URL without embedded credentials.');
  }
  if(name==='perform'||args.selector!==undefined){
    const s=args.selector;
    if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).some(k=>!['role','label'].includes(k))||typeof s.role!=='string'||!s.role||s.role.length>128||typeof s.label!=='string'||s.label.length>4096)throw Error('Expected an exact role and label selector.');
  }
  if(name==='perform'||name==='browser_action'){
    if(args.operation==='fill'&&args.value===undefined)throw Error('fill requires value.');
    if(args.operation==='scroll'&&args.direction===undefined)throw Error('scroll requires direction.');
    if(args.operation!=='fill'&&args.value!==undefined)throw Error('value is only valid for fill.');
    if(args.operation!=='scroll'&&['direction','by','amount'].some(k=>args[k]!==undefined))throw Error('Scroll arguments are only valid for scroll.');
  }
  if(name==='browser_action'&&args.expect?.some(p=>!p?.element))throw Error('Browser postconditions must select elements within the observed frame.');
  if(name==='keyboard'){
    if(args.operation==='key'&&(typeof args.key!=='string'||!args.key))throw Error('key requires a key name.');
    if(args.operation==='shortcut'&&!args.keys)throw Error('shortcut requires keys.');
    if(args.keys&&!args.keys.every(k=>typeof k==='string'&&/^[a-zA-Z0-9_-]{1,32}$/.test(k)))throw Error('Invalid shortcut key.');
    if(args.key&&!/^[a-zA-Z0-9_-]{1,32}$/.test(args.key))throw Error('Invalid key name.');
    if(args.operation!=='key'&&args.key!==undefined)throw Error('key is only valid for key operations.');
    if(args.operation!=='shortcut'&&args.keys!==undefined)throw Error('keys is only valid for shortcuts.');
    if(args.operation==='text'){
      if(args.text===undefined||args.text_mode===undefined)throw Error('Text requires text and an explicit text_mode.');
      if(args.text_mode==='insert'&&args.selector!==undefined)throw Error('Insert targets the window current input field; use a key/shortcut to select a field first.');
      if(args.text_mode==='insert'&&args.text.length>4096)throw Error('Insert is limited to 4096 characters; use semantic replace/append for larger values.');
      if(args.text_mode!=='insert'&&!args.selector)throw Error('Replace/append requires an exact field selector.');
    }else if(args.text!==undefined||args.text_mode!==undefined)throw Error('Text arguments are only valid for text operations.');
  }
  if(args.expect)for(const predicate of args.expect){
    if(!predicate||typeof predicate!=='object'||Array.isArray(predicate)||Object.keys(predicate).length!==1)throw Error('Expected exactly one element/window predicate.');
    if(predicate.element){
      const e=predicate.element,s=e.selector;
      if(Object.keys(e).some(k=>!['selector','exists','enabled','selected','value_equals'].includes(k))||!s||typeof s!=='object'||Array.isArray(s)||!Object.keys(s).length||Object.keys(s).some(k=>!['role','label_contains'].includes(k)||typeof s[k]!=='string'))throw Error('Invalid element selector.');
      if(e.exists!==undefined&&e.exists!==true)throw Error('Element absence cannot be verified by this adapter.');
      for(const flag of ['enabled','selected'])if(e[flag]!==undefined&&e[flag]!==null&&typeof e[flag]!=='boolean')throw Error('Invalid element predicate.');
      if(e.value_equals!==undefined&&e.value_equals!==null&&typeof e.value_equals!=='string')throw Error('Invalid value predicate.');
    }else if(predicate.window){
      const w=predicate.window;
      if(!Object.keys(w).length||Object.keys(w).some(k=>!['exists','bounds'].includes(k))||(w.exists!==undefined&&typeof w.exists!=='boolean'))throw Error('Invalid window predicate.');
      if(w.bounds){for(const key of Object.keys(w.bounds))if(!['x','y','width','height','tolerance_px'].includes(key)||!Number.isFinite(w.bounds[key]))throw Error('Invalid bounds predicate.');for(const key of ['x','y','width','height'])if(!Number.isFinite(w.bounds[key]))throw Error('Incomplete bounds predicate.');if(w.bounds.width<=0||w.bounds.height<=0||(w.bounds.tolerance_px??0)<0)throw Error('Invalid bounds dimensions.');}
    }else throw Error('Unknown verification predicate.');
  }
}
