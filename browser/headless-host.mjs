import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {BrowserPipe} from './pipe.mjs';
import {managedConfig,configDigest,processIdentity,writeManagedState,privateJson} from '../lib/managed-browser.mjs';
import {extensionId} from '../lib/browser-common.mjs';

if(process.platform!=='linux'||process.getuid()===0)process.exit(1);
const root=path.resolve(process.argv[2]),config=await managedConfig(root);
if(!config)process.exit(0);
const digest=configDigest(config),identity=await processIdentity(process.pid),base={pid:process.pid,identity,digest};
let ending=false,child,pipe,lastSession=Date.now(),failures=0;
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{ending=true;});
async function state(phase,extra={}){await writeManagedState(root,{...base,phase,...extra});}
async function activeSessions() {
  const names=await fs.readdir(path.join(root,'sessions')).catch(error=>{if(error.code==='ENOENT')return[];throw error;});
  for(const name of names.filter(n=>/^[a-f0-9-]{36}\.json$/.test(n)).slice(0,128)) {
    try{const info=JSON.parse(await fs.readFile(path.join(root,'sessions',name),'utf8'));if(await processIdentity(info.pid))return true;}catch{}
  }
  return false;
}
async function stopBrowser() {
  if(!child)return;
  const owned=child; const exited=()=>owned.exitCode!==null||owned.signalCode!==null;
  if(!owned.pid){pipe?.close();child=undefined;pipe=undefined;return;}
  if(!exited())await pipe?.call('Browser.close').catch(()=>{});
  pipe?.close();
  for(let n=0;n<50&&!exited();n++)await delay(40);
  if(!exited()){owned.kill('SIGTERM');for(let n=0;n<50&&!exited();n++)await delay(40);}
  if(!exited())owned.kill('SIGKILL');
  child=undefined;pipe=undefined;
}
async function closeOrphan() {
  const prior=await privateJson(path.join(root,'headless-status.json'));
  if(!prior||prior.profile!==config.profile||typeof prior.browser_identity!=='string'||await processIdentity(prior.browser_pid)!==prior.browser_identity||await processIdentity(prior.pid)===prior.identity)return;
  const args=(await fs.readFile('/proc/'+prior.browser_pid+'/cmdline','utf8')).split('\0');
  if(!['--user-data-dir='+config.profile,'--remote-debugging-pipe','--headless=new'].every(arg=>args.includes(arg)))throw Error('An unrelated process owns the managed browser profile.');
  // Only the recorded, same-user process with this dedicated profile may be reclaimed after its manager dies.
  process.kill(prior.browser_pid,'SIGTERM');
  for(let n=0;n<75&&await processIdentity(prior.browser_pid)===prior.browser_identity;n++)await delay(40);
  if(await processIdentity(prior.browser_pid)===prior.browser_identity)process.kill(prior.browser_pid,'SIGKILL');
}
try {
  await closeOrphan();
  await fs.mkdir(config.profile,{recursive:true,mode:0o700}); await fs.chmod(config.profile,0o700);
  while(!ending) {
    const current=await managedConfig(root);if(!current||configDigest(current)!==digest)break;
    await state('starting');
    let startupError,stderr='';
    try {
      child=spawn(config.executable,['--headless=new','--remote-debugging-pipe','--enable-unsafe-extension-debugging','--no-first-run','--no-default-browser-check','--window-size=1920,1080','--user-data-dir='+config.profile,'--restore-last-session','--disable-background-timer-throttling','--disable-renderer-backgrounding','about:blank'],{stdio:['ignore','ignore','pipe','pipe','pipe'],env:{...process.env,STILLHAND_BROWSER_HOME:root,STILLHAND_MANAGED_HEADLESS:'1'}});
      child.on('error',error=>{startupError=error;pipe?.close();});
      child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-4096);});
      pipe=new BrowserPipe(child.stdio[3],child.stdio[4]);
      await state('starting',{browser_pid:child.pid,browser_identity:await processIdentity(child.pid),profile:config.profile});
      await pipe.call('Browser.getVersion');
      const installed=await pipe.call('Extensions.loadUnpacked',{path:path.join(config.application,'extensions/chromium')});
      if(installed.id!==await extensionId())throw Error('Extension identity mismatch');
      const browserIdentity=await processIdentity(child.pid);
      if(typeof browserIdentity!=='string')throw Error('Browser exited during setup');
      await state('ready',{browser_pid:child.pid,browser_identity:browserIdentity,profile:config.profile,browser:config.browser});
      const readyAt=Date.now();
      while(!ending&&!pipe.closed&&child.exitCode===null&&child.signalCode===null) {
        if(Date.now()-readyAt>30000)failures=0;
        if(await activeSessions())lastSession=Date.now();
        else if(Date.now()-lastSession>60000){ending=true;break;}
        const latest=await managedConfig(root);if(!latest||configDigest(latest)!==digest){ending=true;break;}
        await delay(500);
      }
    }catch(error) {
      const code=startupError?.code==='ENOENT'?'HEADLESS_EXECUTABLE_MISSING':/sandbox/i.test(stderr)?'HEADLESS_SANDBOX_UNAVAILABLE':'HEADLESS_START_FAILED';
      await state('failed',{code,message:code==='HEADLESS_SANDBOX_UNAVAILABLE'?'The browser sandbox is unavailable. Use an unprivileged user and repair the browser sandbox installation.':'Managed browser setup failed. Check the installed browser version, executable and shared libraries.'});
    }finally{await stopBrowser();}
    if(await activeSessions())lastSession=Date.now();
    else if(Date.now()-lastSession>60000)ending=true;
    if(ending)break;
    failures++;await delay(Math.min(10000,500*2**Math.min(failures-1,5)));
  }
}finally {
  ending=true;await stopBrowser();
  // flock releases ownership on exit, including SIGKILL; stale status is identified by /proc start time.
  await state('stopped');
}
