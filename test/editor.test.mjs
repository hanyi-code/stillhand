import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

async function editorFixture(){
 const listener={addListener(){}},port={onDisconnect:listener,onMessage:listener,postMessage(){}};
 const chrome={storage:{local:{get:async()=>({profileId:'fixture'})}},runtime:{connectNative:()=>port,onInstalled:listener,onStartup:listener,onMessage:listener},alarms:{onAlarm:listener}};
 class TextArea{}const input=new TextArea();input.value='proxy-only';const wrapper={};let documentValue='Original document',readonly=false,writes=0,saved='Original document';
 wrapper.CodeMirror={getInputField:()=>input,getWrapperElement:()=>wrapper,getOption:()=>readonly,getValue:()=>documentValue,setValue:value=>{writes++;documentValue=value;},save:()=>{saved=documentValue;}};
 input.closest=()=>wrapper;
 const context=vm.createContext({chrome,URL,HTMLTextAreaElement:TextArea,document:{querySelectorAll:()=>[input]}});
 vm.runInContext(await fs.readFile(new URL('../browser/extension/worker.js',import.meta.url),'utf8'),context);
 const nonce='12345678-1234-1234-1234-123456789abc';
 return{input,wrapper,probe:async request=>JSON.parse(JSON.stringify(await context.editorModels([{nonce,...request}])))[0],readonly:()=>{readonly=true;},state:()=>({documentValue,writes,saved})};
}
test('editor replacement verifies and saves its document rather than its helper textarea',async()=>{
 const f=await editorFixture(),result=await f.probe({operation:'replace',value:'完整正文'});
 assert.equal(result.matches,true);assert.equal(result.value,'完整正文');assert.equal(f.input.value,'proxy-only');assert.deepEqual(f.state(),{documentValue:'完整正文',writes:1,saved:'完整正文'});
});
test('readonly, ambiguous identities and unsupported editor instances refuse before a document write',async()=>{
 const f=await editorFixture();f.readonly();assert.equal((await f.probe({operation:'replace',value:'changed'})).error,'EDITOR_READ_ONLY');assert.equal(f.state().writes,0);
 f.wrapper.CodeMirror.getInputField=()=>({});assert.equal((await f.probe({operation:'replace',value:'changed'})).error,'EDITOR_FILL_UNSUPPORTED');assert.equal(f.state().writes,0);
});
test('a matching helper textarea cannot verify a rejected document or hide a partial application error',async()=>{
 const f=await editorFixture();f.input.value='desired';f.wrapper.CodeMirror.setValue=()=>{};
 assert.equal((await f.probe({operation:'replace',value:'desired'})).matches,false);
 f.wrapper.CodeMirror.save=()=>{throw Error('Application rejected save synchronization');};
 assert.equal((await f.probe({operation:'replace',value:'desired'})).error,'EDITOR_INPUT_UNKNOWN');
});
