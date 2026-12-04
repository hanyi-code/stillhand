#!/usr/bin/env node
import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {fileURLToPath} from 'node:url';import {execFile} from 'node:child_process';import {promisify} from 'node:util';
import {browserHome,extensionId,firefoxExtensionId} from '../lib/browser-common.mjs';import {prepareBrowserPackages} from '../lib/browser-packages.mjs';
const run=promisify(execFile),source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export function browserRegistrations(platform,root,home=os.homedir(),configRoot=process.env.XDG_CONFIG_HOME??path.join(home,'.config')){
 if(platform==='win32')return[['chrome','Google\\Chrome'],['edge','Microsoft\\Edge'],['firefox','Mozilla']].map(([browser,key])=>({browser,manifestPath:path.join(root,browser+'.native.json'),registry:'HKCU\\Software\\'+key+'\\NativeMessagingHosts\\org.stillhand.browser'}));
 if(platform==='darwin')return[['chrome','Google/Chrome'],['edge','Microsoft Edge'],['firefox','Mozilla']].map(([browser,name])=>({browser,manifestPath:path.join(home,'Library/Application Support',name,'NativeMessagingHosts/org.stillhand.browser.json')}));
 if(platform==='linux')return[['chrome',path.join(configRoot,'google-chrome/NativeMessagingHosts')],['edge',path.join(configRoot,'microsoft-edge/NativeMessagingHosts')],['firefox',path.join(home,'.mozilla/native-messaging-hosts')]].map(([browser,directory])=>({browser,manifestPath:path.join(directory,'org.stillhand.browser.json')}));
 throw Error('Only Windows, macOS and Linux are supported.');
}
export async function installBrowser(){
 const root=browserHome(),id=await extensionId(),version=JSON.parse(await fs.readFile(path.join(source,'package.json'),'utf8')).version,destination=path.join(root,'app-'+version);await fs.mkdir(root,{recursive:true,mode:0o700});await fs.mkdir(path.join(root,'sessions'),{recursive:true,mode:0o700});await fs.mkdir(path.join(destination,'lib'),{recursive:true});
 await fs.cp(path.join(source,'browser'),path.join(destination,'browser'),{recursive:true,filter:p=>!['__pycache__','node_modules'].includes(path.basename(p))});await fs.copyFile(path.join(source,'lib/browser-common.mjs'),path.join(destination,'lib/browser-common.mjs'));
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
  const manifest={name:'org.stillhand.browser',description:'Stillhand local browser bridge',path:launcher,type:'stdio',...(entry.browser==='firefox'?{allowed_extensions:[firefoxExtensionId]}:{allowed_origins:['chrome-extension://'+id+'/']})};
  await fs.mkdir(path.dirname(entry.manifestPath),{recursive:true,mode:0o700});try{await fs.copyFile(entry.manifestPath,path.join(backup,entry.browser+'.json'));}catch(e){if(e.code!=='ENOENT')throw e;}
  await fs.writeFile(entry.manifestPath,JSON.stringify(manifest,null,2)+'\n',{mode:0o600});if(entry.registry)await run('reg.exe',['add',entry.registry,'/ve','/t','REG_SZ','/d',entry.manifestPath,'/f'],{windowsHide:true});
 }
 return{version,extensionIds:{chromium:id,firefox:firefoxExtensionId},extensionDirectories,registrations,launcher,requiresExtensionEnable:true};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){if(!process.argv.includes('--install'))console.log(JSON.stringify({directory:browserHome(),browsers:['chrome','edge','firefox'],command:'node tools/install-browser.mjs --install'}));else installBrowser().then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e.message);process.exitCode=1;});}
