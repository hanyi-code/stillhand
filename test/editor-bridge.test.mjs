import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {editorKitFixture} from './helpers/editorkit-fixture.mjs';

async function bridge(f,{unknown=false}={}){
 const sent=[],listeners=[],listener={addListener(){}},probes=[];let cleared=0;
 const observation=()=>({document_id:'document',observation_id:'fresh',elements:[{element_id:0,editor_type:'editorkit-table',editor_proof:f.nonce,actions:[]}],editor_value_limit:65536});
 const companion={dispatch:async(method,args)=>({result:method==='observe'?observation():{deferred_editor:{nonce:f.nonce,kind:'editorkit-table'}}}),finishEditor:()=>({observation:observation(),target_editor_ref:f.nonce}),clearEditorProofs:()=>{cleared++;}};
 const context=vm.createContext({globalThis:{__stillhandCompanion:companion}});
 const chrome={storage:{local:{get:async()=>({profileId:'fixture'})}},runtime:{connectNative:()=>({onDisconnect:listener,onMessage:{addListener:fn=>listeners.push(fn)},postMessage:message=>sent.push(message)}),onInstalled:listener,onStartup:listener,onMessage:listener},alarms:{onAlarm:listener},tabs:{get:async()=>({url:'https://example.invalid/document'})},scripting:{executeScript:async options=>{
  if(options.world==='MAIN')assert.deepEqual(JSON.parse(JSON.stringify(options.target)),{tabId:1,documentIds:['pinned-document']});
  if(options.files)return[];
  let result;
  if(options.world==='MAIN'){probes.push(options.args);result=await Promise.all(options.args[0].map(request=>f.probe(request)));if(unknown&&options.args[0][0].operation==='edit')result=[{nonce:f.nonce,error:'EDITOR_INPUT_UNKNOWN'}];}
  else{const fn=vm.runInContext('('+options.func.toString()+')',context);result=await fn(...(options.args??[]));}
  return[{result,frameId:0,documentId:'pinned-document'}];
 }}};
 vm.runInNewContext((await fs.readFile(new URL('../browser/extension/worker.js',import.meta.url),'utf8')).replace(/^import .*;\n/,''),{chrome,URL,editorModels:function editorModels(){},navigator:{userAgent:'fixture'}});
 await new Promise(resolve=>setImmediate(resolve));
 return{probes,cleared:()=>cleared,request:async(method,args)=>{const id='request-'+sent.length;listeners[0]({id,method,args});for(let i=0;i<20;i++){await new Promise(resolve=>setImmediate(resolve));const response=sent.find(message=>message.id===id);if(response)return response;}throw Error('No bridge response');}};
}
test('worker sends an explicit edit to the pinned model, reads fresh state and clears proofs',async()=>{
 const f=editorKitFixture({table:[['Item','Count'],['Notebook','12']]}),b=await bridge(f),edit={operation:'update_table',expected:f.expected(),cells:[['Item','Count'],['Notebook','13']]};
 const result=await b.request('action',{tab_id:1,document_id:'document',observation_id:'observed',element_id:0,operation:'edit',edit});assert.equal(result.result.status,'verified');assert.equal(result.result.editor.verified,true);assert.deepEqual(result.result.observation.elements[0].editor.table.cells,edit.cells);assert.equal(b.probes[0][0][0].operation,'edit');assert.deepEqual(b.probes[0][0][0].edit,edit);assert.equal(f.writes(),1);assert.equal(b.cleared(),1);
});
test('unknown editor mutation is observed but never retried or reported as verified',async()=>{
 const f=editorKitFixture({table:[['Item']]}),b=await bridge(f,{unknown:true}),result=await b.request('action',{tab_id:1,document_id:'document',observation_id:'observed',element_id:0,operation:'edit',edit:{operation:'update_table',expected:f.expected(),cells:[['Changed']]}});
 assert.equal(result.result.status,'postcondition_unknown');assert.equal(result.result.editor.verified,false);assert.equal(f.writes(),1);assert.equal(b.probes.filter(call=>call[0][0].operation==='edit').length,1);assert.equal(b.cleared(),1);
});
