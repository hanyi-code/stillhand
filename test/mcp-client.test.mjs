import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {McpClient} from '../lib/mcp-client.mjs';
const backend=fileURLToPath(new URL('./fake-backend.mjs',import.meta.url));
function client(options={}){return new McpClient({command:process.execPath,args:[backend],...options});}

test('stdio MCP initialization and tool round-trip preserve arguments',async()=>{
  const c=client();try{await c.connect();assert.equal(c.serverInfo.name,'test-backend');assert.deepEqual((await c.call('echo',{text:'中文'})).structuredContent,{text:'中文'});}finally{await c.close();}
});
test('approvals are forwarded to the host; missing host approval cancels',async()=>{
  let seen=false;const c=client({onRequest:async(method)=>{seen=method==='elicitation/create';return{action:'cancel'};}});
  try{assert.equal((await c.call('approval')).structuredContent.action,'cancel');assert.equal(seen,true);}finally{await c.close();}
  const without=client();try{assert.equal((await without.call('approval')).structuredContent.action,'cancel');}finally{await without.close();}
});
test('driver refusal is propagated and timeout is an unknown result, never a retry',async()=>{
  const c=client();try{await c.connect();await assert.rejects(c.call('refuse'),e=>e.code==='background_unavailable');c.timeoutMs=30;await assert.rejects(c.call('hang'),/RESULT_UNKNOWN_AFTER_TIMEOUT/);}finally{await c.close();}
});
