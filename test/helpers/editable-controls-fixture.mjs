import assert from 'node:assert/strict';

export function editableControlsPage(){
 return `<!doctype html><meta charset="utf-8"><title>Editable controls fixture</title>
 <form id="form"><div contenteditable="true" aria-label="Document body" style="white-space:pre-wrap;height:100px;overflow:auto">${'<span>Original line\n</span>'.repeat(400)}</div><button aria-label="Save document">Save</button></form>
 <div contenteditable="true" tabindex="0">Unlabelled original</div><label style="cursor:pointer"><input id="toggle" type="checkbox" checked style="display:none">Optional toggle</label>
 <input aria-label="Unrelated field" id="sentinel"><div role="status" id="status">Ready</div>
 <span aria-label="Custom action" onclick="document.getElementById('status').textContent='Custom clicked'">Custom</span>
 <span aria-label="Pointer action" style="cursor:pointer" id="pointer-action">Pointer</span><span id="text-action">Text action</span>
 <select aria-label="Choice"><option value="a">Alpha</option><option value="b">Beta</option><option value="disabled" disabled>Unavailable</option></select>
 <div contenteditable="true" aria-readonly="true" aria-label="Read-only body">Keep this</div>
 <div contenteditable="true" aria-label="Cancelled body" onbeforeinput="event.preventDefault()">Keep cancelled</div>
 <button aria-label="Duplicate action" onclick="document.getElementById('status').textContent='Wrong outside target'">Outside</button><section role="dialog" aria-label="Action dialog"><button aria-label="Duplicate action" onclick="document.getElementById('status').textContent='Dialog target clicked'">Inside</button></section>
 <div class="cm-editor"><div contenteditable="true" aria-label="Model-owned editor">Keep model</div></div>
 <script>const host=document.querySelector('[aria-label="Document body"]');let model=host.textContent;document.getElementById('sentinel').focus();
 new MutationObserver(()=>{model=host.textContent;fetch('/editable-state',{method:'POST',body:JSON.stringify({model,focus:document.activeElement.id})})}).observe(host,{subtree:true,characterData:true,childList:true});
 for(const [id,label]of [['pointer-action','Pointer clicked'],['text-action','Text clicked']])document.getElementById(id).addEventListener('click',()=>document.getElementById('status').textContent=label);
 document.getElementById('form').addEventListener('submit',async event=>{event.preventDefault();await fetch('/editable-save',{method:'POST',body:model});document.getElementById('status').textContent='Document saved';});</script>`;
}

export async function verifyEditableControls({client,profileId,url,telemetry,wait,windowId}){
 const opened=(await client.call('browser_open',{profile_id:profileId,url:url+'/editable',...(windowId?{window_id:windowId}:{})})).structuredContent;
 const exact={profile_id:profileId,tab_id:opened.tab_id};let state=await wait(async()=>{try{const r=(await client.call('browser_observe',exact)).structuredContent;return r.elements.some(e=>e.label==='Document body')?r:undefined;}catch{}},'editable controls');
 assert.equal(state.elements_complete,true,'Inherited editable descendants must not exhaust the element budget');
 assert.equal(state.elements.filter(e=>e.label==='Document body').length,1);assert.ok(state.elements.length<30);
 const values=['中文正文\n第二段：emoji 🧪 与多行内容。\n',('长篇正文必须完整保存。\n'.repeat(260))],cases=[];
 async function act(label,operation,extra={}){const target=state.elements.find(e=>e.label===label);assert.ok(target,label);const r=(await client.call('browser_action',{...exact,document_id:state.document_id,observation_id:state.observation_id,element_id:target.element_id,operation,...extra})).structuredContent;state=r.observation;return r;}
 for(const value of values){
  const begin=performance.now(),filled=await act('Document body','fill',{value});assert.equal(filled.status,'effect_observed');assert.equal(filled.editor.verification,'editable-dom');assert.equal(filled.editor.document_verified,false);assert.equal(filled.editor.dom_matches,true);
  await wait(()=>telemetry.editable.some(e=>e.model===value&&e.focus==='sentinel'),'independent application model');
  state=(await client.call('browser_observe',{...exact,max_value_length:65536})).structuredContent;const body=state.elements.find(e=>e.label==='Document body');assert.equal(body.value,value);assert.equal(body.value_truncated,false);
  await act('Save document','click');await wait(()=>telemetry.editableSaved.includes(value),'application save');cases.push({characters:value.length,saved:true,ms:Math.round(performance.now()-begin)});
 }
 for(const value of ['Anonymous body','x'.repeat(3000),'Restored short body']){const host=state.elements.find(e=>e.editor_type==='contenteditable'&&!e.label);assert.ok(host);const result=(await client.call('browser_action',{...exact,document_id:state.document_id,observation_id:state.observation_id,element_id:host.element_id,operation:'fill',value})).structuredContent;assert.equal(result.status,'effect_observed');state=result.observation;const freshHost=state.elements.find(e=>e.editor_type==='contenteditable'&&!e.label);assert.ok(freshHost);assert.equal(freshHost.value_length,value.length);}
 assert.equal(state.elements.find(e=>e.label==='Optional toggle').checked,true);await act('Optional toggle','click',{expect:[{element:{selector:{role:'checkbox',label_contains:'Optional toggle'},selected:false}}]});assert.equal(state.elements.find(e=>e.label==='Optional toggle').checked,false);
 await act('Choice','fill',{value:'Beta'});assert.equal(state.elements.find(e=>e.label==='Choice').value,'b');
 await act('Custom action','click',{expect:[{element:{selector:{role:'status',label_contains:'Custom clicked'},exists:true}}]});
 await act('Pointer action','click',{expect:[{element:{selector:{role:'status',label_contains:'Pointer clicked'},exists:true}}]});
 state=(await client.call('browser_observe',{...exact,target_text:'Text action'})).structuredContent;await act('Text action','click',{expect:[{element:{selector:{role:'status',label_contains:'Text clicked'},exists:true}}]});
 const dialog=state.elements.find(e=>e.role==='dialog'&&e.label==='Action dialog');assert.ok(dialog);const scoped=state.elements.filter(e=>e.label==='Duplicate action'&&e.ancestor_element_ids?.includes(dialog.element_id));assert.equal(scoped.length,1);const scopedClick=(await client.call('browser_action',{...exact,document_id:state.document_id,observation_id:state.observation_id,element_id:scoped[0].element_id,operation:'click',expect:[{element:{selector:{role:'status',label_contains:'Dialog target clicked'},exists:true}}]})).structuredContent;assert.equal(scopedClick.status,'verified');state=scopedClick.observation;
 for(const label of ['Read-only body','Model-owned editor']){const e=state.elements.find(e=>e.label===label);assert.ok(!e.actions.includes('fill'));}
 const cancelled=state.elements.find(e=>e.label==='Cancelled body');await assert.rejects(client.call('browser_action',{...exact,document_id:state.document_id,observation_id:state.observation_id,element_id:cancelled.element_id,operation:'fill',value:'Must not replace'}),e=>e.code==='EDITOR_INPUT_UNKNOWN');
 state=(await client.call('browser_observe',exact)).structuredContent;assert.equal(state.elements.find(e=>e.label==='Cancelled body').value,'Keep cancelled');
 return{cases,nestedEditorsDeduplicated:true,selectByLabel:true,customClick:true,pointerTarget:true,visibleTextTarget:true,readonlyRefused:true,modelProxyRefused:true,cancellationPreserved:true,unlabelledRepeatedFill:true,hiddenInputLabelToggle:true,dialogScopedDuplicateTargets:true};
}
