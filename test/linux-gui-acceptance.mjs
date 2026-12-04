import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';import {spawn,execFile} from 'node:child_process';import {promisify} from 'node:util';import {fileURLToPath} from 'node:url';
import {McpClient} from '../lib/mcp-client.mjs';
if(process.platform!=='linux')throw Error('This acceptance requires Linux and an isolated test desktop.');
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'stillhand-gtk-')),title='Stillhand acceptance '+path.basename(dir),start=Date.now();
const child=spawn(process.env.STILLHAND_PYTHON??'/usr/bin/python3',[fileURLToPath(new URL('./helpers/gtk-fixture.py',import.meta.url)),dir,title],{stdio:['ignore','ignore','inherit']});
const client=new McpClient({command:process.execPath,args:[fileURLToPath(new URL('../server.mjs',import.meta.url))],timeoutMs:30000}),rows=[];
async function telemetry(){try{return JSON.parse(await fs.readFile(path.join(dir,'state.json'),'utf8'));}catch{return null;}}
async function wait(check){for(let n=0;n<200;n++){const state=await telemetry();if(state&&check(state))return state;await new Promise(r=>setTimeout(r,50));}throw Error('GTK fixture state did not satisfy acceptance.');}
const run=promisify(execFile);
async function focus(){const active=(await run('xdotool',['getactivewindow'])).stdout.trim(),keyboard=(await run('xdotool',['getwindowfocus'])).stdout.trim();return{active,keyboard};}
let foreground;
async function checkFocus(operation){assert.deepEqual(await focus(),foreground,operation+' must preserve the operating-system foreground and keyboard focus');assert.equal((await telemetry()).front_focus_preserved,true,operation+' must preserve the foreground input field');}
try{
 await wait(s=>s.front_active&&!s.back_active);await client.connect();await client.call('devices');let selected;
 for(let n=0;n<100&&!selected;n++){const list=(await client.call('windows')).structuredContent.windows;selected=list.find(w=>w.pid===child.pid&&w.title===title);if(!selected)await new Promise(r=>setTimeout(r,50));}assert.ok(selected);
 const target={pid:selected.pid,window_id:selected.window_id};let ready;
 for(let n=0;n<100;n++){ready=(await client.call('observe',target)).structuredContent;if(ready.elements_complete)break;await new Promise(r=>setTimeout(r,50));}
 if(!ready.elements_complete){
  const probe=await promisify(execFile)(process.env.STILLHAND_PYTHON??'/usr/bin/python3',['-c',`import importlib.util,json,sys
spec=importlib.util.spec_from_file_location('adapter',sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);e=m.Desktop();errors=[];capture=e.snapshot_row
def row(*args,**kwargs):
 try:return capture(*args,**kwargs)
 except Exception as error:errors.append(type(error).__name__+': '+str(error));raise
e.snapshot_row=row
w=next(w for w in e.list_windows()['windows'] if w['pid']==int(sys.argv[2]) and w['title']==sys.argv[3]);r=e.observe(w);print(json.dumps(dict(complete=r['elements_complete'],elements=len(r['elements']),errors=errors)))`,fileURLToPath(new URL('../native/linux/desktop.py',import.meta.url)),String(child.pid),title],{timeout:20000});
  throw Error('Fixture accessibility readiness failed: '+probe.stdout.trim());
 }
 foreground=await focus();
 for(const spec of [
  {operation:'fill',selector:{role:'Edit',label:'Input'},value:'后台中文',check:s=>s.value==='后台中文',scope:'control'},
  {operation:'click',selector:{role:'Button',label:'Counter'},check:s=>s.clicks===1,scope:'window'},
  {operation:'scroll',selector:{role:'ScrollBar',label:'Scroll meter'},direction:'down',amount:1,check:s=>s.scroll>0,scope:'window'},
  {operation:'fill',selector:{role:'Edit',label:'Input'},value:'验收完成',expect:[{element:{selector:{role:'Edit',label_contains:'Input'},value_equals:'验收完成'}}],check:s=>s.value==='验收完成',scope:'window'}
 ]){const {check,scope,...args}=spec,t=Date.now();
  const before=await telemetry();if(args.operation==='scroll'&&!before.scroll_editable){await assert.rejects(client.call('perform',{...target,...args}),e=>e.code==='SCROLL_UNSUPPORTED');const after=await telemetry();assert.equal(after.scroll,before.scroll);assert.equal(after.back_active,false);await checkFocus('read-only scroll');rows.push({operation:'scroll',status:'read_only_refused',ms:Date.now()-t});continue;}
  const r=(await client.call('perform',{...target,...args})).structuredContent;assert.equal(r.observation.scope,scope);const state=await wait(check);assert.equal(state.back_active,false);await checkFocus(args.operation);if(args.operation==='fill')assert.equal(r.status,'verified');rows.push({operation:args.operation,scope,status:r.status,ms:Date.now()-t});}
 const text=(await client.call('keyboard',{...target,operation:'text',text_mode:'append',text:'追加中文',selector:{role:'Edit',label:'Input'}})).structuredContent;
 assert.equal(text.status,'verified');assert.equal(text.keyboard.focus_used,false);await wait(s=>s.value==='验收完成追加中文');
 const r=(await client.call('keyboard',{...target,operation:'key',key:'F7'})).structuredContent;assert.equal(r.observation.scope,'window');await new Promise(resolve=>setTimeout(resolve,250));const state=await telemetry();assert.ok(state.keys===0||state.keys===1);assert.equal(state.back_active,false);await checkFocus('keyboard');
 // Application acceptance of synthetic X11 events is separate from delivery.
 if(state.keys===0)assert.ok(['executed_unverified','effect_observed'].includes(r.status));
 await fs.writeFile(path.join(dir,'minimize'),'minimize');await fs.writeFile(path.join(dir,'block-close'),'block');let minimized;
 for(let n=0;n<100;n++){minimized=(await client.call('windows')).structuredContent.windows.find(w=>w.pid===child.pid&&w.title===title);if(minimized?.minimized)break;await new Promise(r=>setTimeout(r,50));}assert.equal(minimized?.minimized,true);await checkFocus('minimize');
 const blocked=(await client.call('close_window',{window_token:minimized.window_token,wait_ms:300})).structuredContent;assert.equal(blocked.status,'close_pending');assert.equal(blocked.closed,false);await wait(s=>s.close_requests===1&&!s.destroyed);await checkFocus('blocked close');
 await fs.unlink(path.join(dir,'block-close'));const fresh=(await client.call('windows')).structuredContent.windows.find(w=>w.pid===child.pid&&w.title===title);const closed=(await client.call('close_window',{window_token:fresh.window_token})).structuredContent;assert.equal(closed.status,'verified');assert.equal(closed.closed,true);await wait(s=>s.destroyed&&s.close_requests===2);await checkFocus('close');assert.equal(child.exitCode,null,'Closing the background window must preserve the other window in the process');
 console.log(JSON.stringify({status:'passed',actions:rows,semanticKeyboard:'verified',rawKeyboard:{actualEvents:state.keys,status:r.status},elapsedMs:Date.now()-start}));
}finally{await client.close();await fs.writeFile(path.join(dir,'exit'),'exit');for(let n=0;n<100&&child.exitCode===null;n++)await new Promise(r=>setTimeout(r,50));if(child.exitCode===null)child.kill();assert.equal(path.dirname(dir),path.resolve(os.tmpdir()));assert.ok(path.basename(dir).startsWith('stillhand-gtk-'));await fs.rm(dir,{recursive:true,force:true});}
