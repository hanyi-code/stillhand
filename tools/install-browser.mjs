#!/usr/bin/env node
import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {fileURLToPath} from 'node:url';import {execFile} from 'node:child_process';import {promisify} from 'node:util';
import {browserHome,extensionId} from '../lib/browser-common.mjs';import {prepareBrowserPackages} from '../lib/browser-packages.mjs';
import {ensureManagedBrowser} from '../lib/managed-browser.mjs';
const run=promisify(execFile),source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export function browserRegistrations(platform,root,home=os.homedir(),configRoot=process.env.XDG_CONFIG_HOME??path.join(home,'.config')){
 if(platform==='win32')return[['chrome','Google\\Chrome'],['edge','Microsoft\\Edge']].map(([browser,key])=>({browser,manifestPath:path.join(root,browser+'.native.json'),registry:'HKCU\\Software\\'+key+'\\NativeMessagingHosts\\org.stillhand.browser'}));
 if(platform==='darwin')return[['chrome','Google/Chrome'],['edge','Microsoft Edge']].map(([browser,name])=>({browser,manifestPath:path.join(home,'Library/Application Support',name,'NativeMessagingHosts/org.stillhand.browser.json')}));
 if(platform==='linux')return[['chrome',path.join(configRoot,'google-chrome/NativeMessagingHosts')],['edge',path.join(configRoot,'microsoft-edge/NativeMessagingHosts')]].map(([browser,directory])=>({browser,manifestPath:path.join(directory,'org.stillhand.browser.json')}));
 throw Error('Only Windows, macOS and Linux are supported.');
}
export function installOptions(args){
 const options={};
 for(let i=0;i<args.length;i++){
  const arg=args[i];if(arg==='--install')continue;
  if(arg==='--headless'||arg==='--desktop'){if(options.headless!==undefined)throw Error('Select either --headless or --desktop.');options.headless=arg==='--headless';}
  else if(arg==='--browser'){options.browser=args[++i];if(!['chrome','edge'].includes(options.browser))throw Error('--browser requires chrome or edge.');}
  else if(arg==='--executable'){options.executable=args[++i];if(!options.executable||!path.isAbsolute(options.executable))throw Error('--executable requires an absolute browser executable path.');}
  else throw Error('Unknown browser installation option: '+arg);
 }
 if(options.headless!==true&&(options.browser||options.executable))throw Error('--browser and --executable require --headless.');
 return options;
}
export async function findBrowserExecutable(browser,explicit){
 const names=browser==='edge'?['microsoft-edge','microsoft-edge-stable']:['google-chrome','google-chrome-stable'];
 const candidates=explicit?[explicit]:(process.env.PATH??'').split(path.delimiter).filter(Boolean).flatMap(directory=>names.map(name=>path.resolve(directory,name)));
 for(const candidate of candidates){try{await fs.access(candidate,fs.constants.X_OK);return await fs.realpath(candidate);}catch(error){if(!['ENOENT','EACCES','ENOTDIR'].includes(error.code))throw error;}}
 throw Error('Install '+(browser==='edge'?'Microsoft Edge':'Google Chrome')+' for this service user, or provide --executable with its absolute path.');
}
export async function installBrowser(options={}){
 if(options.headless!==undefined&&process.platform!=='linux')throw Error('--headless and --desktop configure Linux managed browsers only.');
 let executable;
 if(options.headless){
  if(process.getuid()===0)throw Error('Use an unprivileged service user; the browser sandbox remains enabled.');
  executable=await findBrowserExecutable(options.browser??'chrome',options.executable);
  await run('flock',['--version'],{timeout:5000}).catch(()=>{throw Error('Install util-linux (flock) before configuring a managed browser.');});
 }
 const root=browserHome(),id=await extensionId(),version=JSON.parse(await fs.readFile(path.join(source,'package.json'),'utf8')).version,destination=path.join(root,'app-'+version);await fs.mkdir(root,{recursive:true,mode:0o700});await fs.mkdir(path.join(root,'sessions'),{recursive:true,mode:0o700});await fs.mkdir(path.join(destination,'lib'),{recursive:true});
 await fs.cp(path.join(source,'browser'),path.join(destination,'browser'),{recursive:true,filter:p=>!['__pycache__','node_modules'].includes(path.basename(p))});
 for(const name of ['browser-common.mjs','managed-browser.mjs'])await fs.copyFile(path.join(source,'lib',name),path.join(destination,'lib',name));
 const extensionDirectories=await prepareBrowserPackages(path.join(destination,'extensions')),host=path.join(destination,'browser/native-host.mjs');let launcher;
 if(process.platform==='win32'){
  launcher=path.join(destination,'StillhandBrowserHost.exe');const temporary=path.join(destination,'launcher-'+process.pid+'.exe');
  try{await run(path.join(process.env.WINDIR??'C:\\Windows','Microsoft.NET/Framework64/v4.0.30319/csc.exe'),['/nologo','/target:exe','/out:'+temporary,'/reference:System.Web.Extensions.dll',path.join(destination,'browser/Launcher.cs')],{windowsHide:true,timeout:15000});await fs.rename(temporary,launcher);}finally{await fs.unlink(temporary).catch(e=>{if(e.code!=='ENOENT')throw e;});}
  await fs.writeFile(path.join(destination,'launcher.json'),JSON.stringify({node:process.execPath,host,browser_home:root}),{mode:0o600});
 }else{
  launcher=path.join(destination,'stillhand-browser-host');const quote=value=>"'"+value.replaceAll("'","'\\''")+"'";await fs.writeFile(launcher,'#!/bin/sh\nexport STILLHAND_BROWSER_HOME='+quote(root)+'\nexec '+quote(process.execPath)+' '+quote(host)+' "$@"\n',{mode:0o700});await fs.chmod(launcher,0o700);
 }
 const registrations=browserRegistrations(process.platform,root),backup=path.join(root,'backups',new Date().toISOString().replaceAll(':','-'));await fs.mkdir(backup,{recursive:true,mode:0o700});
 for(const entry of registrations){
  const manifest={name:'org.stillhand.browser',description:'Stillhand local browser bridge',path:launcher,type:'stdio',allowed_origins:['chrome-extension://'+id+'/']};
  await fs.mkdir(path.dirname(entry.manifestPath),{recursive:true,mode:0o700});try{await fs.copyFile(entry.manifestPath,path.join(backup,entry.browser+'.json'));}catch(e){if(e.code!=='ENOENT')throw e;}
  await fs.writeFile(entry.manifestPath,JSON.stringify(manifest,null,2)+'\n',{mode:0o600});if(entry.registry)await run('reg.exe',['add',entry.registry,'/ve','/t','REG_SZ','/d',entry.manifestPath,'/f'],{windowsHide:true});
 }
 let headless;
 if(options.headless)await fs.chmod(root,0o700);
 if(options.headless!==undefined){
  const configPath=path.join(root,'headless.json');try{await fs.copyFile(configPath,path.join(backup,'headless.json'));}catch(error){if(error.code!=='ENOENT')throw error;}
  headless=options.headless?{protocol:1,enabled:true,browser:options.browser??'chrome',executable,application:destination,profile:path.join(root,'profiles','headless-'+(options.browser??'chrome'))}:{protocol:1,enabled:false};
  if(options.headless){
   await fs.mkdir(path.join(headless.profile,'NativeMessagingHosts'),{recursive:true,mode:0o700});await fs.chmod(headless.profile,0o700);
   const registration=registrations.find(entry=>entry.browser===headless.browser);
   await fs.copyFile(registration.manifestPath,path.join(headless.profile,'NativeMessagingHosts/org.stillhand.browser.json'));
  }
  const temporary=configPath+'.'+process.pid+'.tmp';await fs.writeFile(temporary,JSON.stringify(headless,null,2)+'\n',{mode:0o600});await fs.rename(temporary,configPath);
  if(options.headless)await ensureManagedBrowser(root);
 }
 return{version,extensionIds:{chromium:id},extensionDirectories,registrations,launcher,requiresExtensionEnable:options.headless!==true,...(headless?{headless}:{} )};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const options=installOptions(process.argv.slice(2));if(!process.argv.includes('--install'))console.log(JSON.stringify({directory:browserHome(),browsers:['chrome','edge'],command:'node tools/install-browser.mjs --install',linuxHeadless:'node tools/install-browser.mjs --install --headless --browser chrome',options}));else installBrowser(options).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e.message);process.exitCode=1;});}catch(e){console.error(e.message);process.exitCode=1;}
}
