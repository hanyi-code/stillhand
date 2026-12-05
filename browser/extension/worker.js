const api=globalThis.chrome;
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
 if(results.length!==1)fail('BROWSER_DOCUMENT_CHANGED','The selected document is no longer unique.');const {result,frameId}=results[0];if(result?.error)fail(result.error.code,result.error.message);if(!result?.result)fail('BROWSER_STATE_INVALID','The browser did not return structured state.');const data=result.result,stamp={profile_id:profileId,tab_id:args.tab_id,document_id:data.document_id??data.observation?.document_id,frame_id:frameId};if(data.observation)data.observation={...data.observation,...stamp};return{...data,...stamp};
}
api.runtime.onInstalled.addListener(()=>connect().catch(()=>{}));api.runtime.onStartup.addListener(()=>connect().catch(()=>{}));api.alarms.onAlarm.addListener(alarm=>{if(alarm.name==='reconnect')connect().catch(()=>{});});
api.runtime.onMessage.addListener((message,sender,reply)=>{if(sender.id!==api.runtime.id)return;if(message?.method==='status'){reply({connected:!!port,profile_id:profileId,error:lastError});return;}if(message?.method==='connect'){connect().then(()=>reply({connected:!!port,error:lastError}));return true;}});
connect().catch(()=>{});
