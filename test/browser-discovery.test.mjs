import test from 'node:test';import assert from 'node:assert/strict';import {BrowserChannel} from '../lib/browser-channel.mjs';
test('a disconnected browser profile does not hide another available browser',async()=>{
 const channel=new BrowserChannel();channel.connected=async()=>['available','closed'];const calls=[];
 channel.request=async(profile,method)=>{calls.push({profile,method});if(profile==='closed')throw Object.assign(Error('Transport closed'),{code:'BROWSER_RESULT_UNKNOWN'});return{browser:'Fixture',tabs:[{tab_id:1}]};};
 const result=await channel.call('browser_tabs');assert.equal(result.status,'connected');assert.equal(result.profiles.length,1);assert.equal(result.profiles[0].profile_id,'available');assert.deepEqual(result.unavailable_profiles,[{profile_id:'closed',code:'BROWSER_RESULT_UNKNOWN'}]);assert.equal(calls.length,2);
});
test('discovery cancellation still propagates when some profiles have succeeded',async()=>{
 const channel=new BrowserChannel(),abort=new AbortController();channel.connected=async()=>['available','cancelled'];channel.request=async profile=>{if(profile==='cancelled'){abort.abort();throw Object.assign(Error('Cancelled'),{code:'REQUEST_CANCELLED'});}return{tabs:[]};};await assert.rejects(channel.call('browser_tabs',{}, {signal:abort.signal}),e=>e.code==='REQUEST_CANCELLED');
});
