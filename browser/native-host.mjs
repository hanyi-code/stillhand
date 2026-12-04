#!/usr/bin/env node
import fs from 'node:fs/promises';import {watch} from 'node:fs';import path from 'node:path';import net from 'node:net';import {randomUUID} from 'node:crypto';
import {extensionId,firefoxExtensionId,sessionDirectory,endpointFor,jsonLines} from '../lib/browser-common.mjs';
const chromium=await extensionId(),argv=process.argv.slice(2),expected=argv.includes('chrome-extension://'+chromium+'/')?chromium:argv.includes(firefoxExtensionId)?firefoxExtensionId:undefined;if(!expected)process.exit(1);
const peers=new Map(),pending=new Map();let buffer=Buffer.alloc(0),profile,scanning=false,ending=false;
function send(message){const data=Buffer.from(JSON.stringify(message));if(data.length>1024*1024)throw Error('Native message too large');const header=Buffer.alloc(4);header.writeUInt32LE(data.length);process.stdout.write(Buffer.concat([header,data]));}
async function scan(){if(scanning||!profile||ending)return;scanning=true;try{
 const directory=sessionDirectory();const files=await fs.readdir(directory).catch(e=>{if(e.code==='ENOENT')return[];throw e;});
 for(const name of files.filter(n=>/^[a-f0-9-]{36}\.json$/.test(n)).slice(0,16)){
  if(peers.has(name))continue;let data;try{const file=path.join(directory,name),stat=await fs.lstat(file);if(!stat.isFile()||stat.size>8192)continue;data=JSON.parse(await fs.readFile(file,'utf8'));if(data.id!==name.slice(0,-5)||data.protocol!==1||data.endpoint!==endpointFor(directory,data.id)||!/^[a-f0-9]{64}$/.test(data.token))continue;}catch{continue;}
  const socket=net.createConnection(data.endpoint);peers.set(name,socket);socket.on('error',()=>socket.destroy());socket.on('close',()=>{if(peers.get(name)===socket)peers.delete(name);for(const [id,p]of pending)if(p.socket===socket)pending.delete(id);});socket.on('connect',()=>socket.write(JSON.stringify({token:data.token,extension_id:expected,profile_id:profile})+'\n'));
  jsonLines(socket,message=>{if(message.hello)return;if(!['tabs','observe','action'].includes(message.method)||typeof message.id!=='string'||message.session_id!==data.id){socket.destroy();return;}if(pending.size>=128){socket.write(JSON.stringify({id:message.id,error:{code:'BROWSER_BUSY',message:'Too many browser requests.'}})+'\n');return;}const id=randomUUID();pending.set(id,{socket,requestId:message.id,created:Date.now()});send({id,method:message.method,args:message.args,session_id:data.id});},()=>socket.destroy());
 }
 for(const [id,p]of pending)if(Date.now()-p.created>30000){pending.delete(id);p.socket.write(JSON.stringify({id:p.requestId,error:{code:'BROWSER_RESULT_UNKNOWN',message:'Browser response timed out; inspect without replay.'}})+'\n');}
}finally{scanning=false;}}
function receive(message){if(message.hello){if(profile||!/^[a-f0-9-]{36}$/.test(message.profile_id??''))throw Error('Invalid browser profile');profile=message.profile_id;scan().catch(()=>{});return;}const p=pending.get(message.id);if(!p)return;pending.delete(message.id);p.socket.write(JSON.stringify({id:p.requestId,...(message.error?{error:message.error}:{result:message.result})})+'\n');}
await fs.mkdir(sessionDirectory(),{recursive:true,mode:0o700});const watcher=watch(sessionDirectory(),()=>scan().catch(()=>{}));watcher.on('error',()=>{});const timer=setInterval(()=>scan().catch(()=>{}),30000);
process.stdin.on('data',chunk=>{try{buffer=Buffer.concat([buffer,chunk]);while(buffer.length>=4){const size=buffer.readUInt32LE(0);if(size>1024*1024)throw Error('Native message too large');if(buffer.length<size+4)break;const raw=buffer.subarray(4,size+4);buffer=buffer.subarray(size+4);receive(JSON.parse(raw.toString('utf8')));}if(buffer.length>1024*1024+4)throw Error('Native frame too large');}catch{stop();}});
function stop(){if(ending)return;ending=true;clearInterval(timer);watcher.close();for(const socket of peers.values())socket.destroy();process.stdin.destroy();process.exitCode=0;}
process.stdin.on('end',stop);process.stdin.on('error',stop);process.stdout.on('error',stop);
