import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {fileURLToPath} from 'node:url';
import {NativeClient} from '../lib/native-client.mjs';

test('Windows scrolling uses the persistent native transport and retains position proof',async()=>{
 const client=new NativeClient({platform:'win32',approvalPolicy:'task'});
 client.prepare=async()=>({command:process.execPath,args:[fileURLToPath(new URL('./helpers/native-worker.mjs',import.meta.url))]});
 try{
  await client.call('health_report');const pid=client.child.pid;
  for(const direction of ['down','up']){
   const result=await client.call('scroll',{pid:7,window_id:8,element_token:'fixture-token',direction,amount:1,by:'line',delivery_mode:'background'});
   assert.equal(result.structuredContent.route,'fixture-scroll');assert.equal(result.structuredContent.nativeProof.moved,true);assert.equal(result.structuredContent.nativeProof.targetRemainedBackground,true);assert.equal(client.child.pid,pid);
  }
 }finally{await client.close();}
});

test('cancelled Windows compilation leaves no partial executable and a new client can compile',{skip:process.platform!=='win32'},async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'stillhand-native-test-'));
 const first=new NativeClient({cacheRoot:directory});
 try{
  const cancelled=assert.rejects(first.connect(),e=>e.name==='AbortError'||e.code==='SESSION_ENDED');
  await first.close();await cancelled;
  const retry=new NativeClient({cacheRoot:directory});
  try{const transport=await retry.prepare();await fs.access(transport.command);}finally{await retry.close();}
  const files=await fs.readdir(directory,{recursive:true});assert.equal(files.some(n=>path.basename(n).startsWith('build-')),false);
 }finally{
  await first.close();assert.equal(path.dirname(directory),path.resolve(os.tmpdir()));assert.ok(path.basename(directory).startsWith('stillhand-native-test-'));
  await fs.rm(directory,{recursive:true,force:true});
 }
});
