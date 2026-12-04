import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {McpClient} from '../lib/mcp-client.mjs';
const server=fileURLToPath(new URL('../server.mjs',import.meta.url)),backend=fileURLToPath(new URL('./helpers/desktop-driver.mjs',import.meta.url));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{resolve,promise};};
async function setup(approval=false,onRequest){
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'stillhand-mcp-test-'));
 const config=path.join(directory,'devices.json');await fs.writeFile(config,JSON.stringify({devices:[{id:'local',command:process.execPath,args:[backend,...(approval?['--approval']:[])]}]}));
 const client=new McpClient({command:process.execPath,args:[server],env:{STILLHAND_DEVICES_FILE:config},onRequest,timeoutMs:5000});
 return{client,close:async()=>{await client.close();assert.equal(path.dirname(directory),path.resolve(os.tmpdir()));assert.ok(path.basename(directory).startsWith('stillhand-mcp-test-'));await fs.rm(directory,{recursive:true,force:true});}};
}
const input=window_id=>({pid:100,window_id,operation:'click',selector:{role:'Button',label:'Counter'}});

test('parallel MCP requests keep each window observation/action/feedback together',async()=>{
 const{client,close}=await setup();try{
  await client.connect();assert.ok(client.catalog.some(t=>t.name==='perform'));
  const results=await Promise.all([client.call('perform',input(200)),client.call('perform',input(300))]);
  assert.deepEqual(results.map(r=>r.structuredContent.observation.window_id),[200,300]);
  assert.ok(results.every(r=>r.structuredContent.observation.elements[0].value==='1'));
 }finally{await close();}
});

test('MCP cancellation releases only its permission request and preserves the server',async()=>{
 const asked=deferred(),answer=deferred();
 const{client,close}=await setup(true,async()=>{asked.resolve();return answer.promise;});
 try{
  await client.connect();const job=client.call('observe',{pid:100,window_id:200});
  const refused=assert.rejects(job,error=>error.code==='REQUEST_CANCELLED');
  await asked.promise;client.notify('notifications/cancelled',{requestId:client.nextId});
  await refused;
  const windows=await client.call('windows',{});assert.equal(windows.structuredContent.windows.length,2);
  assert.equal((await client.request('ping',{})).constructor,Object);
 }finally{answer.resolve({action:'cancel'});await close();}
});
