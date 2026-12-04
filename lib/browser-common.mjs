import os from 'node:os';import path from 'node:path';import fs from 'node:fs/promises';import {createHash} from 'node:crypto';
export const browserHome=()=>path.resolve(process.env.STILLHAND_BROWSER_HOME??path.join(os.homedir(),'.stillhand','browser'));
export const sessionDirectory=()=>path.join(browserHome(),'sessions');
export async function extensionId(){const manifest=JSON.parse(await fs.readFile(new URL('../browser/extension/manifest.json',import.meta.url),'utf8'));return createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex').slice(0,32).replace(/[0-9a-f]/g,c=>String.fromCharCode(97+parseInt(c,16)));}
export const firefoxExtensionId='stillhand@stillhand.local';
export function browserError(code,message){return Object.assign(Error(message),{code});}
export function endpointFor(directory,id){return process.platform==='win32'?'\\\\.\\pipe\\stillhand-browser-'+createHash('sha256').update(path.resolve(directory)+'/'+id).digest('hex').slice(0,40):path.join(directory,id+'.sock');}
export function jsonLines(socket,onMessage,onError){let buffer='';socket.setEncoding('utf8');socket.on('data',chunk=>{buffer+=chunk;if(Buffer.byteLength(buffer)>4*1024*1024){onError(browserError('BROWSER_PROTOCOL_ERROR','Browser message exceeded its limit.'));return;}let index;while((index=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,index);buffer=buffer.slice(index+1);try{onMessage(JSON.parse(line));}catch(e){onError(e);return;}}});}
