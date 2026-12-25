import test from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {BrowserPipe} from '../browser/pipe.mjs';
import {installOptions} from '../tools/install-browser.mjs';
import {managedConfig,ensureManagedBrowser,processIdentity} from '../lib/managed-browser.mjs';
import {validate} from '../lib/tools.mjs';
import vm from 'node:vm';

test('browser setup pipe matches split responses and never repeats a timed-out request',async()=>{
  const input=new PassThrough(),output=new PassThrough(),pipe=new BrowserPipe(input,output,{timeoutMs:40});
  let sent='';input.on('data',chunk=>{sent+=chunk;});
  const a=pipe.call('Browser.getVersion'),b=pipe.call('Extensions.loadUnpacked',{path:'/fixture'});
  output.write('{"id":2,"result":{"id":"extension"}}\0{"id":1,');output.write('"result":{"product":"fixture"}}\0');
  assert.deepEqual(await a,{product:'fixture'});assert.deepEqual(await b,{id:'extension'});
  await assert.rejects(pipe.call('Target.createTarget'),error=>error.code==='HEADLESS_TIMEOUT');
  assert.equal(sent.split('\0').filter(Boolean).length,3);
  pipe.close();
});
test('pipe closure rejects pending setup and bounds invalid or oversized frames',async()=>{
  for(const malformed of [Buffer.from('bad\0'),Buffer.alloc(33,1)]) {
    const input=new PassThrough(),output=new PassThrough(),pipe=new BrowserPipe(input,output,{limit:32});
    const request=pipe.call('Browser.getVersion');output.write(malformed);
    await assert.rejects(request,error=>error.code==='HEADLESS_DISCONNECTED');assert.equal(pipe.pending.size,0);
  }
});
test('headless installer options are explicit and cannot alter desktop mode accidentally',()=>{
  assert.deepEqual(installOptions(['--install','--headless','--browser','edge']),{headless:true,browser:'edge'});
  assert.deepEqual(installOptions(['--install']),{});
  for(const args of [['--headless','--desktop'],['--browser','chrome'],['--headless','--browser','firefox'],['--headless','--executable','relative'],['--no-sandbox']])assert.throws(()=>installOptions(args));
});
test('an unconfigured installation does not launch a browser',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'stillhand-headless-test-'));
  try{assert.equal(await managedConfig(root),undefined);assert.equal(await ensureManagedBrowser(root),false);}finally{await fs.rm(root,{recursive:true,force:true});}
});
test('Linux managed configuration rejects shared permissions and foreign profile paths',{skip:process.platform!=='linux'},async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'stillhand-headless-test-')),file=path.join(root,'headless.json');
  try {
    const config={protocol:1,enabled:true,browser:'chrome',executable:'/usr/bin/google-chrome',application:path.join(root,'app-0.4.0'),profile:path.join(root,'profiles/headless-chrome')};
    await fs.writeFile(file,JSON.stringify(config),{mode:0o600});assert.deepEqual(await managedConfig(root),config);
    await fs.chmod(file,0o644);await assert.rejects(managedConfig(root),error=>error.code==='HEADLESS_CONFIG_INVALID');await fs.chmod(file,0o600);
    await fs.writeFile(file,JSON.stringify({...config,profile:'/foreign-profile'}));await assert.rejects(managedConfig(root),error=>error.code==='HEADLESS_CONFIG_INVALID');
    assert.equal(typeof await processIdentity(process.pid),'string');assert.equal(await processIdentity(-1),undefined);
  }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('browser_open only admits an exact profile and plain HTTP or HTTPS navigation',()=>{
  validate('browser_open',{profile_id:'fixture',url:'https://example.com/'});
  for(const url of ['javascript:alert(1)','file:///fixture','https://user:secret@example.com','not a url'])assert.throws(()=>validate('browser_open',{profile_id:'fixture',url}));
  assert.throws(()=>validate('browser_open',{url:'https://example.com/'}));
});
test('the companion opens a new inactive tab and rejects executable URLs before creating a tab',async()=>{
  const created=[],sent=[],nativeListeners=[],listener={addListener(){}};
  const port={onDisconnect:listener,onMessage:{addListener(fn){nativeListeners.push(fn);}},postMessage(message){sent.push(message);}};
  let windows=[{id:4}];
  const chrome={storage:{local:{get:async()=>({profileId:'fixture'}),set:async()=>{}}},runtime:{connectNative:()=>port,onInstalled:listener,onStartup:listener,onMessage:listener},alarms:{onAlarm:listener,create(){}},windows:{getAll:async()=>windows},tabs:{create:async args=>{created.push(args);return{id:17,windowId:4};}}};
  vm.runInNewContext((await fs.readFile(new URL('../browser/extension/worker.js',import.meta.url),'utf8')).replace(/^import .*;\n/, ''),{chrome,URL,crypto:{randomUUID:()=> 'fixture'}});
  await new Promise(resolve=>setImmediate(resolve));
  nativeListeners[0]({id:'first',method:'open',args:{url:'https://example.com/'}});await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(JSON.parse(JSON.stringify(created)),[{url:'https://example.com/',active:false,windowId:4}]);assert.equal(sent.find(message=>message.id==='first').result.tab_id,17);
  nativeListeners[0]({id:'bad',method:'open',args:{url:'javascript:alert(1)'}});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sent.find(message=>message.id==='bad').error.code,'BROWSER_URL_UNSUPPORTED');assert.equal(created.length,1);
  windows=[];nativeListeners[0]({id:'closed',method:'open',args:{url:'https://example.com/'}});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sent.find(message=>message.id==='closed').error.code,'BROWSER_WINDOW_REQUIRED');assert.equal(created.length,1);
  windows=[{id:4}];nativeListeners[0]({welcome:true,managed_headless:true});
  nativeListeners[0]({id:'headless',method:'open',args:{url:'https://example.com/'}});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(created[1].active,true,'Only a trusted native-host headless greeting enables internal tab selection');
});
