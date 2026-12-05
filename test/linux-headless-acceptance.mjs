import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {McpClient} from '../lib/mcp-client.mjs';
import {codeMirrorAssets,editorPage,verifyEditorInput} from './helpers/codemirror-fixture.mjs';
import {managedState,processIdentity} from '../lib/managed-browser.mjs';

if(process.platform!=='linux'||process.env.CI!=='true'||process.env.DISPLAY||process.env.WAYLAND_DISPLAY)throw Error('This acceptance requires an isolated, display-free Linux CI account.');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'stillhand-headless-'));
const bridge=path.join(dir,'bridge'),brand=process.env.STILLHAND_TEST_BRAND??'chrome',start=performance.now();
const env={...process.env,STILLHAND_BROWSER_HOME:bridge,XDG_CONFIG_HOME:path.join(dir,'config')};delete env.DISPLAY;delete env.WAYLAND_DISPLAY;
const createClient=()=>new McpClient({command:process.execPath,args:[path.join(root,'server.mjs')],cwd:root,env,timeoutMs:60000});
const clients=[createClient(),createClient()],actions=[],recovery=[],telemetry={clickEvents:0,pages:[],pageCookies:[],editor:[],saved:[]};
let server,preparationMs,executionMs,failure,marker,editorInput;
const cookie=randomUUID();
async function wait(check,label,timeoutMs=40000){const deadline=performance.now()+timeoutMs;while(performance.now()<deadline){const result=await check();if(result)return result;await new Promise(r=>setTimeout(r,40));}throw Error('Timed out: '+label);}
async function ownedSignal(state,kind,signal) {
  const pid=kind==='browser'?state.browser_pid:state.pid,identity=kind==='browser'?state.browser_identity:state.identity;
  assert.equal(await processIdentity(pid),identity);
  const args=(await fs.readFile('/proc/'+pid+'/cmdline','utf8')).split('\0');
  if(kind==='browser')assert.ok(args.includes('--user-data-dir='+state.profile));
  else{assert.ok(args.includes(bridge));assert.ok(args.some(arg=>arg.endsWith('/browser/headless-host.mjs')));}
  process.kill(pid,signal);
}
async function profiles(client=clients[0]){return(await client.call('browser_tabs')).structuredContent.profiles;}
async function openFixture(client,url,profileId) {
  const opened=(await client.call('browser_open',{profile_id:profileId,url})).structuredContent;
  assert.equal(opened.status,'executed_unverified');
  const exact={profile_id:profileId,tab_id:opened.tab_id};
  const observation=await wait(async()=>{try{const result=(await client.call('browser_observe',exact)).structuredContent;return result.elements.some(e=>e.label==='Input')?result:undefined;}catch{return undefined;}},'new page observation');
  return{exact,observation};
}
try {
  const assets=await codeMirrorAssets(dir);
  server=http.createServer((request,response)=>{
    if(request.url==='/codemirror.js'||request.url==='/codemirror.css'){response.setHeader('content-type',request.url.endsWith('.js')?'application/javascript':'text/css');response.end(request.url.endsWith('.js')?assets.js:assets.css);return;}
    if(request.url==='/editor-state'||request.url==='/editor-save'){let body='';request.on('data',chunk=>body+=chunk);request.on('end',()=>{if(request.url==='/editor-state')telemetry.editor.push(JSON.parse(body));else telemetry.saved.push(new URLSearchParams(body).get('body'));response.end('ok');});return;}
    if(request.url.startsWith('/editor')){response.setHeader('content-type','text/html; charset=utf-8');response.end(editorPage(request.url.includes('readonly=1')));return;}
    if(request.url.startsWith('/state?')){const info=JSON.parse(decodeURIComponent(request.url.slice(7)));if(info.kind==='click')telemetry.clickEvents++;telemetry.pages.push({...info,cookie:request.headers.cookie??''});response.end('ok');return;}
    telemetry.pageCookies.push(request.headers.cookie??'');response.setHeader('content-type','text/html; charset=utf-8');response.setHeader('Set-Cookie','stillhand_fixture='+cookie+'; Max-Age=3600; HttpOnly; SameSite=Lax');
    response.end('<!doctype html><title>Stillhand headless fixture</title><button aria-label="Open settings" onclick="clicks++;document.getElementById(\'status\').textContent=\'Opened \'+clicks;report(\'click\')">Open</button><p role="status" id="status">Ready</p><input aria-label="Input" oninput="window.valueEntered=this.value;report(\'fill\')"><div role="region" aria-label="Rows" style="height:240px;width:400px;overflow:auto" onscroll="y=this.scrollTop;report(\'scroll\')">'+Array.from({length:80},(_,i)=>'<p>Row '+i+'</p>').join('')+'</div><script>let clicks=0,y=0;const saved=localStorage.getItem("fixture")||crypto.randomUUID();localStorage.setItem("fixture",saved);function report(kind){fetch("/state?"+encodeURIComponent(JSON.stringify({kind,clicks,value:window.valueEntered||"",y,marker:saved}))) }report("ready")</script>');
  });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/';
  const result=await promisify(execFile)(process.execPath,[path.join(root,'tools/install-browser.mjs'),'--install','--headless','--browser',brand],{cwd:root,env,timeout:45000});
  const installed=JSON.parse(result.stdout);assert.equal(installed.requiresExtensionEnable,false);assert.equal(installed.headless.enabled,true);
  for(const client of clients)await client.connect();
  const simultaneous=await Promise.all(clients.map(client=>profiles(client)));
  assert.equal(simultaneous[0].length,1);assert.equal(simultaneous[0][0].profile_id,simultaneous[1][0].profile_id);
  const profileId=simultaneous[0][0].profile_id,initial=await managedState(bridge);
  assert.equal(initial.phase,'ready');assert.equal(initial.browser,brand);
  const browserArgs=(await fs.readFile('/proc/'+initial.browser_pid+'/cmdline','utf8')).split('\0');
  assert.ok(browserArgs.includes('--remote-debugging-pipe'));assert.ok(!browserArgs.some(arg=>arg.startsWith('--remote-debugging-port')));assert.ok(!browserArgs.includes('--no-sandbox'));
  let {exact,observation}=await openFixture(clients[0],url,profileId);marker=(await wait(()=>telemetry.pages.find(p=>p.kind==='ready'),'initial local storage')).marker;preparationMs=Math.round(performance.now()-start);const executeStart=performance.now();
  for(const operation of ['click','fill','scroll']) {
    const label={click:'Open settings',fill:'Input',scroll:'Rows'}[operation],element=observation.elements.find(e=>e.label===label&&e.actions.includes(operation));assert.ok(element);
    const args={...exact,document_id:observation.document_id,observation_id:observation.observation_id,element_id:element.element_id,operation,...(operation==='click'?{expect:[{element:{selector:{role:'status',label_contains:'Opened 1'},exists:true}}]}:{}),...(operation==='fill'?{value:'后台中文'}:{}),...(operation==='scroll'?{direction:'down',amount:3}:{})},t=performance.now();
    const result=(await clients[0].call('browser_action',args)).structuredContent;assert.equal(result.status,'verified');
    await wait(()=>telemetry.pages.find(p=>operation==='click'?p.kind==='click':operation==='fill'?p.value==='后台中文':p.y>0),'independent '+operation+' effect');
    await assert.rejects(clients[0].call('browser_action',args),error=>error.code==='STALE_OBSERVATION');
    actions.push({operation,status:result.status,ms:Math.round(performance.now()-t),scanned:result.observation.scanned});observation=result.observation;
  }
  executionMs=Math.round(performance.now()-executeStart);
  const button=observation.elements.find(e=>e.label==='Open settings'),oldAction={...exact,document_id:observation.document_id,observation_id:observation.observation_id,element_id:button.element_id,operation:'click'};
  for(const scenario of ['manager_restart','browser_crash','manager_crash']) {
    const prior=await managedState(bridge),before=telemetry.clickEvents,t=performance.now();
    await ownedSignal(prior,scenario==='browser_crash'?'browser':'manager',scenario==='manager_restart'?'SIGTERM':'SIGKILL');
    if(scenario==='browser_crash')await wait(async()=>{const state=await managedState(bridge);return state?.phase==='ready'&&state.browser_pid!==prior.browser_pid;},'autonomous browser crash recovery');
    else await wait(async()=>await processIdentity(prior.pid)!==prior.identity,'manager exit');
    const afterProfiles=await Promise.all(clients.map(client=>profiles(client)));assert.equal(afterProfiles[0][0].profile_id,profileId);assert.equal(afterProfiles[1][0].profile_id,profileId);
    const after=await managedState(bridge);assert.notEqual(after.browser_pid,prior.browser_pid);
    const pageStart=telemetry.pages.length;({exact,observation}=await openFixture(clients[1],url,profileId));
    const ready=await wait(()=>telemetry.pages.slice(pageStart).find(p=>p.kind==='ready'),'persistent page state');
    assert.equal(ready.marker,marker);assert.ok(ready.cookie.includes('stillhand_fixture='+cookie));assert.ok(telemetry.pageCookies.at(-1).includes('stillhand_fixture='+cookie),'Cookie must exist before the restarted page sets a cookie');
    await assert.rejects(clients[0].call('browser_action',oldAction));assert.equal(telemetry.clickEvents,before,'Restart must never replay prior input');
    recovery.push({scenario,ms:Math.round(performance.now()-t),profilePreserved:true,cookiePreserved:true,localStoragePreserved:true,noInputReplay:true});
  }
  editorInput=await verifyEditorInput({client:clients[0],profileId,url:url.slice(0,-1),telemetry,wait});
  const idleBefore=await managedState(bridge),idleStart=performance.now();
  for(const client of clients)await client.close();
  await wait(async()=>await processIdentity(idleBefore.pid)!==idleBefore.identity,'idle manager shutdown',75000);
  assert.equal(await processIdentity(idleBefore.browser_pid),undefined,'Idle cleanup must close the owned browser');
  const resumed=createClient();clients.push(resumed);await resumed.connect();
  const available=await profiles(resumed);assert.equal(available[0].profile_id,profileId);
  const pageStart=telemetry.pages.length;await openFixture(resumed,url,profileId);
  const restored=await wait(()=>telemetry.pages.slice(pageStart).find(p=>p.kind==='ready'),'idle recovery page');
  assert.equal(restored.marker,marker);assert.ok(telemetry.pageCookies.at(-1).includes('stillhand_fixture='+cookie));
  recovery.push({scenario:'idle_shutdown_and_restart',ms:Math.round(performance.now()-idleStart),profilePreserved:true,cookiePreserved:true,localStoragePreserved:true});
}catch(error){failure=error;}
const cleanupStart=performance.now();
try {
  for(const client of clients)await client.close();
  const state=await managedState(bridge);
  if(state){await ownedSignal(state,'manager','SIGTERM');await wait(async()=>await processIdentity(state.pid)!==state.identity,'manager cleanup');if(state.browser_pid)await wait(async()=>await processIdentity(state.browser_pid)!==state.browser_identity,'browser cleanup');}
  if(server)await new Promise(resolve=>server.close(resolve));
  assert.equal(path.dirname(dir),path.resolve(os.tmpdir()));assert.ok(path.basename(dir).startsWith('stillhand-headless-'));await fs.rm(dir,{recursive:true,force:true});
}catch(error){failure??=error;}
if(failure)throw failure;
console.log(JSON.stringify({status:'passed',browser:brand,displayRequired:false,manualExtensionLoad:false,sharedManager:true,preparationMs,actions,executionMs,recovery,editorInput,cleanupMs:Math.round(performance.now()-cleanupStart),totalMs:Math.round(performance.now()-start)}));
