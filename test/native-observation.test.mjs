import test from 'node:test';import assert from 'node:assert/strict';import {fileURLToPath} from 'node:url';
import {NativeClient} from '../lib/native-client.mjs';
const helper=fileURLToPath(new URL('./helpers/native-worker.mjs',import.meta.url));
const target={pid:7,window_id:8},expect=[{element:{selector:{role:'Edit',label_contains:'Input'},value_equals:'AB'}}];
function fixture(platform){const client=new NativeClient({platform});client.prepare=async()=>({command:process.execPath,args:[helper]});const calls=[],request=client.request.bind(client);client.request=async(name,args)=>{calls.push(name);return request(name,args);};return{client,calls};}

test('native verification reuses a fresh complete observation on all platforms',async()=>{
 for(const platform of ['win32','darwin','linux']){const {client,calls}=fixture(platform);try{
  const state=(await client.call('get_window_state',target)).structuredContent;
  assert.equal((await client.verifyObservation(state,expect)).structuredContent.status,'satisfied');assert.equal(calls.filter(n=>n==='get_window_state').length,1);
  assert.ok(client.catalog.some(t=>t.name==='get_control_state'));assert.ok(client.catalog.some(t=>t.name==='get_target_state'));
 }finally{await client.close();}}
});

test('stale snapshots and changed process identities cannot be verified or used as read anchors',async()=>{
 const {client}=fixture('linux');try{
  const old=(await client.call('get_window_state',target)).structuredContent;
  const fresh=(await client.call('get_window_state',target)).structuredContent;
  await assert.rejects(client.verifyObservation(old,expect),e=>e.code==='STALE_OBSERVATION');
  await assert.rejects(client.call('get_window_state',{...target,observation_anchor:old.snapshot_id}),e=>e.code==='STALE_OBSERVATION');
  const request=client.request.bind(client);client.request=async(name,args)=>{const r=await request(name,args);if(name==='describe_window')r.started='new-process';return r;};
  await assert.rejects(client.verifyObservation(fresh,expect),e=>e.code==='TARGET_CHANGED');
 }finally{await client.close();}
});

test('partial observations never prove global selector uniqueness',async()=>{
 const {client}=fixture('linux');try{const state=(await client.call('get_window_state',{...target,fixture_incomplete:true})).structuredContent;assert.equal((await client.verifyObservation(state,expect)).structuredContent.status,'unknown');}finally{await client.close();}
});

test('macOS native adapter compiles and reports permission state without requesting access',{skip:process.platform!=='darwin'},async()=>{
 const client=new NativeClient();try{const health=(await client.call('health_report')).structuredContent;assert.equal(health.platform,'darwin');assert.equal(health.engine,'stillhand-native');assert.ok(health.checks.some(c=>c.name==='ax_capability'));}finally{await client.close();}
});
