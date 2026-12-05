const api=globalThis.chrome;
// MAIN-world access is limited to marked CodeMirror inputs in the pinned Chrome document.
async function editorModels(requests){
 const results=[];
 for(const request of requests){
  let changed=false;
  try{
   if(!/^[a-f0-9-]{36}$/.test(request.nonce))throw Error('Invalid editor identity');
   const matches=document.querySelectorAll('[data-stillhand-editor-proof="'+request.nonce+'"]');
   if(matches.length!==1)throw Error('Ambiguous editor identity');
   const input=matches[0],wrapper=input.closest('.CodeMirror'),editor=wrapper?.CodeMirror;
   if(!(input instanceof HTMLTextAreaElement)||!editor||editor.getInputField?.()!==input||editor.getWrapperElement?.()!==wrapper||typeof editor.getValue!=='function'||typeof editor.getOption!=='function')throw Error('Unsupported editor');
   const readOnly=!!editor.getOption('readOnly');
   if(request.operation==='replace'){
    if(readOnly){results.push({nonce:request.nonce,error:'EDITOR_READ_ONLY'});continue;}
    if(typeof request.value!=='string'||request.value.length>65536||typeof editor.setValue!=='function')throw Error('Unsupported replacement');
    changed=true;editor.setValue(request.value);if(typeof editor.save==='function')editor.save();await Promise.resolve();
   }
   const value=editor.getValue();if(typeof value!=='string')throw Error('Unsupported document read');
   results.push({nonce:request.nonce,supported:true,read_only:readOnly,value:value.slice(0,2048),value_truncated:value.length>2048,length:value.length,...(request.value!==undefined?{matches:value===request.value}:{})});
  }catch{results.push({nonce:request.nonce,error:changed?'EDITOR_INPUT_UNKNOWN':'EDITOR_FILL_UNSUPPORTED'});}
 }
 return results;
}
async function probeEditors(target,requests){
 const results=await api.scripting.executeScript({target,world:'MAIN',func:editorModels,args:[requests]});
 if(results.length!==1||!Array.isArray(results[0].result))fail('EDITOR_INPUT_UNKNOWN','Editor document readback is unavailable; inspect without replay.');
 return results[0].result;
}
async function enrichEditors(observation,target,expected){
 const rows=observation.elements.filter(row=>row.editor_proof),requests=rows.slice(0,32).map(row=>({nonce:row.editor_proof,operation:'read',...(row.editor_proof===expected?.nonce?{value:expected.value}:{})}));
 let values=[];
 try{if(requests.length)values=await probeEditors(target,requests);}catch{}
 let selected;
 for(const row of rows){const value=values.find(item=>item.nonce===row.editor_proof);if(row.editor_proof===expected?.nonce)selected=value;
  if(value?.supported){row.value=value.value;row.value_truncated=value.value_truncated;row.value_source='editor-document';row.read_only=value.read_only;}
  if(!value?.supported||value.read_only)row.actions=row.actions.filter(action=>action!=='fill');
  delete row.editor_proof;
 }
 return{selected,hadEditors:rows.length>0};
}
let port,profileId,queue=Promise.resolve(),lastError,connecting,managedHeadless=false;
globalThis.stillhandStatus=()=>({connected:!!port,profile_id:profileId,error:lastError});
async function connect(){if(port)return;if(connecting)return connecting;connecting=connectPort();try{return await connecting;}finally{connecting=undefined;}}
async function connectPort(){const stored=await api.storage.local.get('profileId');profileId=stored.profileId??crypto.randomUUID();if(!stored.profileId)await api.storage.local.set({profileId});const current=api.runtime.connectNative('org.stillhand.browser');port=current;current.onDisconnect.addListener(()=>{if(port===current)port=undefined;lastError=api.runtime.lastError?.message??'Native connection closed';api.alarms.create('reconnect',{delayInMinutes:1});});current.onMessage.addListener(message=>{if(message?.managed_headless===true&&message?.welcome===true){managedHeadless=true;return;}const task=queue.then(()=>dispatch(message));queue=task.catch(()=>{});task.then(result=>current.postMessage({id:message.id,result}),error=>{try{current.postMessage({id:message.id,error:{code:error.code??'BROWSER_REQUEST_FAILED',message:error.code?error.message:'Browser request failed; inspect fresh state before retrying.'}});}catch{}});});current.postMessage({hello:true,profile_id:profileId});lastError=undefined;}
function fail(code,message){throw Object.assign(Error(message),{code});}
async function dispatch(message){
 if(!message||typeof message.id!=='string'||!['tabs','observe','action','open'].includes(message.method))fail('BROWSER_PROTOCOL_ERROR','Unsupported browser request.');
 if(message.method==='tabs'){const tabs=await api.tabs.query({}),windows=await api.windows.getAll({windowTypes:['normal']}),browser=navigator.userAgent.includes('Edg/')?'Microsoft Edge':'Google Chrome';return{browser,windows:windows.map(w=>({window_id:w.id,state:w.state,focused:w.focused})),tabs:tabs.filter(t=>/^https?:|^file:/.test(t.url??'')).map(t=>({tab_id:t.id,window_id:t.windowId,title:t.title,url:t.url,active:t.active})),version:api.runtime.getManifest().version};}
 const args=message.args??{};
 if(message.method==='open'){
  let url;try{url=new URL(args.url);}catch{fail('BROWSER_URL_UNSUPPORTED','An absolute HTTP or HTTPS URL is required.');}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)fail('BROWSER_URL_UNSUPPORTED','An HTTP or HTTPS URL without embedded credentials is required.');
  const windows=await api.windows.getAll({windowTypes:['normal']}),matches=windows.filter(w=>args.window_id===undefined||w.id===args.window_id);
  if(matches.length!==1)fail('BROWSER_WINDOW_REQUIRED','Select an exact existing window_id from browser_tabs. No browser window was created or activated.');
  const tab=await api.tabs.create({url:url.href,active:managedHeadless,windowId:matches[0].id});
  return{status:'executed_unverified',profile_id:profileId,tab_id:tab.id,window_id:tab.windowId,url:url.href};
 }
 if(!Number.isSafeInteger(args.tab_id)||args.tab_id<1)fail('BROWSER_TARGET_REQUIRED','An exact browser tab is required.');const tab=await api.tabs.get(args.tab_id);if(!/^https?:|^file:/.test(tab.url??''))fail('BROWSER_PAGE_UNSUPPORTED','Only permitted HTTP, HTTPS and file documents are supported.');
 if(message.method==='action'&&(typeof args.document_id!=='string'||typeof args.observation_id!=='string'))fail('STALE_OBSERVATION','A fresh document and observation identity are required.');
 if(managedHeadless)await api.tabs.update(args.tab_id,{active:true});
 const target={tabId:args.tab_id,frameIds:[args.frame_id??0]};
 await api.scripting.executeScript({target,files:['content.js']});
 const results=await api.scripting.executeScript({target,func:async(method,args)=>globalThis.__stillhandCompanion.dispatch(method,args),args:[message.method,args]});
 if(results.length!==1)fail('BROWSER_DOCUMENT_CHANGED','The selected document is no longer unique.');
 const {result,frameId,documentId}=results[0];if(result?.error)fail(result.error.code,result.error.message);if(!result?.result)fail('BROWSER_STATE_INVALID','The browser did not return structured state.');
 let data=result.result,editorTarget;
 const hasProofs=!!data.deferred_editor||(data.observation??data).elements?.some(row=>row.editor_proof);
 const pinned=documentId?{tabId:args.tab_id,documentIds:[documentId]}:target;
 try{
  if(data.deferred_editor){
   if(!documentId)fail('EDITOR_INPUT_UNKNOWN','A pinned browser document is required for editor input.');
   const nonce=data.deferred_editor.nonce,mutation=(await probeEditors(pinned,[{nonce,operation:'replace',value:args.value}]))[0];
   if(mutation?.error&&mutation.error!=='EDITOR_INPUT_UNKNOWN')fail(mutation.error,'The selected editor refused replacement. No document input was sent.');
   const refreshed=await api.scripting.executeScript({target:pinned,func:nonce=>globalThis.__stillhandCompanion.finishEditor(nonce),args:[nonce]});
   const fresh=refreshed[0]?.result;if(!fresh?.observation)fail('EDITOR_INPUT_UNKNOWN','Editor changed; inspect without replay.');
   editorTarget={nonce:fresh.target_editor_ref,value:args.value,uncertain:!mutation?.supported};
   data={status:'postcondition_unknown',route:'browser-editor',editor:{type:'codemirror5',verification:'editor-document',verified:false},observation:fresh.observation};
  }
  const observation=data.observation??data,{selected,hadEditors}=await enrichEditors(observation,pinned,editorTarget);
  if(editorTarget){data.editor.verified=!editorTarget.uncertain&&selected?.supported===true&&selected.matches===true;data.editor.value_length=selected?.length;data.status=data.editor.verified?'verified':editorTarget.uncertain?'postcondition_unknown':selected?.supported?'postcondition_unsatisfied':'postcondition_unknown';}
  if(args.expect&&hadEditors){
   const verified=await api.scripting.executeScript({target:pinned,func:(snapshot,expect)=>globalThis.__stillhandCompanion.verifySnapshot(snapshot,expect),args:[observation,args.expect]});
   data.verification=verified[0]?.result;
   const checked=data.verification?.status;
   if(!editorTarget||data.editor.verified)data.status=checked==='satisfied'?'verified':checked==='unsatisfied'?'postcondition_unsatisfied':'postcondition_unknown';
  }
 }finally{if(hasProofs)await api.scripting.executeScript({target:pinned,func:()=>globalThis.__stillhandCompanion?.clearEditorProofs()}).catch(()=>{});}
 const stamp={profile_id:profileId,tab_id:args.tab_id,document_id:data.document_id??data.observation?.document_id,frame_id:frameId};if(data.observation)data.observation={...data.observation,...stamp};return{...data,...stamp};
}
api.runtime.onInstalled.addListener(()=>connect().catch(()=>{}));api.runtime.onStartup.addListener(()=>connect().catch(()=>{}));api.alarms.onAlarm.addListener(alarm=>{if(alarm.name==='reconnect')connect().catch(()=>{});});
api.runtime.onMessage.addListener((message,sender,reply)=>{if(sender.id!==api.runtime.id)return;if(message?.method==='status'){reply({connected:!!port,profile_id:profileId,error:lastError});return;}if(message?.method==='connect'){connect().then(()=>reply({connected:!!port,error:lastError}));return true;}});
connect().catch(()=>{});
