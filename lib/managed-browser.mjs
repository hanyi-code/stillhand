import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {browserError} from './browser-common.mjs';

export const configDigest=config=>createHash('sha256').update(JSON.stringify(config)).digest('hex');
export async function processIdentity(pid) {
  if(!Number.isSafeInteger(pid)||pid<1)return undefined;
  try {
    const [stat,owner]=await Promise.all([fs.readFile('/proc/'+pid+'/stat','utf8'),fs.stat('/proc/'+pid)]);
    if(owner.uid!==process.getuid())return undefined;
    const fields=stat.slice(stat.lastIndexOf(')')+2).split(' ');
    return ['Z','X'].includes(fields[0])?undefined:fields[19];
  } catch(error) {if(['ENOENT','ESRCH','EACCES'].includes(error.code))return undefined;throw error;}
}
export async function privateJson(file) {
  try {
    const stat=await fs.lstat(file);
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size>16384||stat.uid!==process.getuid()||(stat.mode&0o077))throw browserError('HEADLESS_CONFIG_INVALID','Managed browser files must be private, regular files owned by the current user.');
    return JSON.parse(await fs.readFile(file,'utf8'));
  }catch(error){if(error.code==='ENOENT')return undefined;throw error;}
}
export async function managedConfig(root) {
  const file=path.join(root,'headless.json');
  // An unconfigured desktop installation never starts a managed browser.
  try{await fs.access(file);}catch(error){if(error.code==='ENOENT')return undefined;throw error;}
  if(process.platform!=='linux')throw browserError('HEADLESS_PLATFORM_UNSUPPORTED','Managed headless browsers require Linux.');
  const config=await privateJson(file);
  if(config?.enabled===false)return undefined;
  if(config?.protocol!==1||!['chrome','edge'].includes(config.browser)||typeof config.executable!=='string'||!path.isAbsolute(config.executable)||typeof config.application!=='string'||path.dirname(config.application)!==path.resolve(root)||!/^app-\d+\.\d+\.\d+$/.test(path.basename(config.application))||config.profile!==path.join(path.resolve(root),'profiles','headless-'+config.browser))throw browserError('HEADLESS_CONFIG_INVALID','Managed browser configuration is invalid; rerun the browser installer.');
  return config;
}
export async function managedState(root) {
  const state=await privateJson(path.join(root,'headless-status.json'));
  if(state&&typeof state.identity==='string'&&await processIdentity(state.pid)===state.identity)return state;
}
export async function writeManagedState(root,value) {
  const file=path.join(root,'headless-status.json'),temporary=file+'.'+process.pid+'.tmp';
  await fs.writeFile(temporary,JSON.stringify(value),{mode:0o600}); await fs.rename(temporary,file);
}
export async function ensureManagedBrowser(root,{signal,timeoutMs=25000}={}) {
  const config=await managedConfig(root); if(!config)return false;
  if(process.getuid()===0)throw browserError('HEADLESS_ROOT_UNSUPPORTED','Run the managed browser as an unprivileged service user with its sandbox enabled.');
  const digest=configDigest(config),deadline=performance.now()+timeoutMs; let attempted=0,launchError,lastFailure;
  while(performance.now()<deadline) {
    if(signal?.aborted)throw browserError('REQUEST_CANCELLED','Cancelled before browser dispatch.');
    const state=await managedState(root);
    if(state?.digest===digest) {
      if(state.phase==='ready'&&typeof state.browser_identity==='string'&&await processIdentity(state.browser_pid)===state.browser_identity)return true;
      if(state.phase==='failed')lastFailure=browserError(state.code??'HEADLESS_START_FAILED',state.message??'Managed browser failed to start.');
    }
    if(!state&&performance.now()-attempted>500) {
      attempted=performance.now();
      const lock=path.join(root,'headless.lock');const handle=await fs.open(lock,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_NOFOLLOW,0o600);try{const info=await handle.stat();if(!info.isFile()||info.uid!==process.getuid()||(info.mode&0o077))throw browserError('HEADLESS_CONFIG_INVALID','Managed browser lock must be a private file owned by the current user.');}finally{await handle.close();}
      const child=spawn('flock',['--nonblock','--no-fork','--conflict-exit-code','73',lock,process.execPath,path.join(config.application,'browser/headless-host.mjs'),root],{detached:true,windowsHide:true,stdio:'ignore',env:{...process.env,STILLHAND_BROWSER_HOME:root}});
      child.once('error',error=>{launchError=error;});child.unref();
    }
    if(launchError)throw browserError('HEADLESS_START_FAILED','Cannot start the browser manager; install util-linux (flock) and check Node.js.');
    await delay(40);
  }
  throw lastFailure??browserError('HEADLESS_TIMEOUT','Managed browser did not become ready. Check its executable, shared libraries and sandbox setup.');
}
