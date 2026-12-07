import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import assert from 'node:assert/strict';

export async function codeMirrorAssets(directory){
 const response=await fetch('https://registry.npmjs.org/codemirror/-/codemirror-5.65.16.tgz',{redirect:'error',signal:AbortSignal.timeout(25000)});
 assert.ok(response.ok);const archive=Buffer.from(await response.arrayBuffer());
 assert.equal(createHash('sha512').update(archive).digest('base64'),'br21LjYmSlVL0vFCPWPfhzUCT34FM/pAdK7rRIZwa0rrtrIdotvP4Oh4GUHsu2E3IrQMCfRkL/fN3ytMNxVQvg==');
 const file=path.join(directory,'codemirror.tgz');await fs.writeFile(file,archive,{mode:0o600});
 const read=async(name,hash)=>{const result=await promisify(execFile)('tar',['-xOzf',file,'package/lib/'+name],{encoding:'utf8',maxBuffer:1024*1024});assert.equal(createHash('sha256').update(result.stdout).digest('hex'),hash);return result.stdout;};
 return{js:await read('codemirror.js','0644e6418c4129c9584b9b772b8b8bdb0b4fbab1efd848a98baf1fe147381f22'),css:await read('codemirror.css','eb494ea972d2661ef86f7f6ac656dd6786d721e49c9c1b46e1eb967e4b6f9bf3')};
}
export function editorPage(readOnly=false){
 return '<!doctype html><link rel="stylesheet" href="/codemirror.css"><style>.CodeMirror{height:160px}</style><form id="editor-form"><textarea id="source" name="body">Original editor document</textarea><button aria-label="Save editor">Save</button></form><input id="sentinel" aria-label="Unrelated field"><div class="cm-editor" contenteditable="true" role="textbox" aria-label="Unsupported rich editor">Keep rich document</div><div class="CodeMirror"><textarea aria-label="Fake editor">Keep proxy</textarea></div><script src="/codemirror.js"></script><script>const editor=CodeMirror.fromTextArea(document.getElementById("source"),{readOnly:'+JSON.stringify(readOnly)+',extraKeys:{"Ctrl-A":()=>{},"Cmd-A":()=>{}}});editor.getInputField().setAttribute("aria-label","Editor body");document.getElementById("sentinel").focus();function report(kind){fetch("/editor-state",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({kind,value:editor.getValue(),focus:document.activeElement.id,rich:document.querySelector("[contenteditable]").textContent,proxy:document.querySelector("textarea[aria-label=\\\"Fake editor\\\"]").value})})}editor.on("change",()=>report("change"));document.getElementById("editor-form").addEventListener("submit",event=>{event.preventDefault();fetch("/editor-save",{method:"POST",body:new URLSearchParams(new FormData(event.target))});report("submit")});report("ready")</script>';
}
export async function verifyEditorInput({client,profileId,url,telemetry,wait}){
 const start=performance.now();
 const open=async suffix=>{
  const opened=(await client.call('browser_open',{profile_id:profileId,url:url+suffix})).structuredContent,exact={profile_id:profileId,tab_id:opened.tab_id};
  const observation=await wait(async()=>{try{const result=(await client.call('browser_observe',exact)).structuredContent;return result.elements.find(e=>e.label==='Editor body'&&e.value_source==='editor-document')?result:undefined;}catch{return undefined;}},'editor model observation');
  return{exact,observation};
 };
 let {exact,observation}=await open('/editor');
 assert.equal(observation.elements.find(e=>e.label==='Editor body').value,'Original editor document');
 for(const value of ['完整中文正文\nSecond line','长正文\n'+('不应被辅助输入框截断的正文。\n'.repeat(220))]){
  const element=observation.elements.find(e=>e.label==='Editor body'),before=telemetry.editor.length;
  const args={...exact,document_id:observation.document_id,observation_id:observation.observation_id,element_id:element.element_id,operation:'fill',value,...(value.length<2048?{expect:[{element:{selector:{role:'textbox',label_contains:'Editor body'},value_equals:value}}]}:{})};
  const result=(await client.call('browser_action',args)).structuredContent;
  assert.equal(result.status,'verified');assert.equal(result.editor.verification,'editor-document');assert.equal(result.editor.value_length,value.length);
  const independent=await wait(()=>telemetry.editor.slice(before).find(state=>state.kind==='change'&&state.value===value),'actual CodeMirror document change');assert.equal(independent.focus,'sentinel');
  observation=result.observation;
  const save=observation.elements.find(e=>e.label==='Save editor');
  const saved=(await client.call('browser_action',{...exact,document_id:observation.document_id,observation_id:observation.observation_id,element_id:save.element_id,operation:'click'})).structuredContent;
  await wait(()=>telemetry.saved.at(-1)===value,'submitted editor form body');observation=saved.observation;
  await assert.rejects(client.call('browser_action',args),error=>error.code==='STALE_OBSERVATION');
 }
 for(const [label,code]of [['Unsupported rich editor','ACTION_UNSUPPORTED'],['Fake editor','EDITOR_FILL_UNSUPPORTED']]){
  observation=(await client.call('browser_observe',exact)).structuredContent;const element=observation.elements.find(e=>e.label===label);assert.ok(element);assert.ok(!element.actions.includes('fill'));
  await assert.rejects(client.call('browser_action',{...exact,document_id:observation.document_id,observation_id:observation.observation_id,element_id:element.element_id,operation:'fill',value:'must not overwrite'}),error=>error.code===code);
 }
 observation=(await client.call('browser_observe',exact)).structuredContent;const saveAgain=observation.elements.find(e=>e.label==='Save editor'),beforeCheck=telemetry.editor.length;
 await client.call('browser_action',{...exact,document_id:observation.document_id,observation_id:observation.observation_id,element_id:saveAgain.element_id,operation:'click'});
 const preserved=await wait(()=>telemetry.editor.slice(beforeCheck).find(state=>state.kind==='submit'),'unchanged rejected editor content');assert.equal(preserved.rich,'Keep rich document');assert.equal(preserved.proxy,'Keep proxy');
 ({exact,observation}=await open('/editor?readonly=1'));const locked=observation.elements.find(e=>e.label==='Editor body');assert.equal(locked.read_only,true);assert.ok(!locked.actions.includes('fill'));
 await assert.rejects(client.call('browser_action',{...exact,document_id:observation.document_id,observation_id:observation.observation_id,element_id:locked.element_id,operation:'fill',value:'must not overwrite'}),error=>['EDITOR_READ_ONLY','ACTION_UNSUPPORTED'].includes(error.code));
 const unchanged=(await client.call('browser_observe',exact)).structuredContent.elements.find(e=>e.label==='Editor body');assert.equal(unchanged.value,'Original editor document');
 return{model:'CodeMirror 5.65.16',documentAndSubmitVerified:true,shortAndLongChinese:true,readonlyRefused:true,unsupportedRichRefused:true,proxyFalsePositiveRefused:true,focusPreserved:true,ms:Math.round(performance.now()-start)};
}
