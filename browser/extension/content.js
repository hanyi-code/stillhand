(()=>{
 const adapterRevision='editor-document-v1';if(globalThis.__stillhandCompanion?.adapter_revision===adapterRevision)return;
 const proofs=new Map(),proofAttribute='data-stillhand-editor-proof';
 function clearProofs(){for(const [nonce,item]of proofs){if(item.element.getAttribute(proofAttribute)===nonce){if(item.previous===null)item.element.removeAttribute(proofAttribute);else item.element.setAttribute(proofAttribute,item.previous);}}proofs.clear();}
 function markEditor(element){const nonce=crypto.randomUUID();proofs.set(nonce,{element,previous:element.getAttribute(proofAttribute)});element.setAttribute(proofAttribute,nonce);return nonce;}
 function editorType(e){return e instanceof HTMLTextAreaElement&&e.closest('.CodeMirror')?'codemirror5':e.isContentEditable||e.closest('.monaco-editor,.cm-editor')?'unsupported':undefined;}
 const saved=new Map(),documentId=crypto.randomUUID();let current;addEventListener('pagehide',()=>{current=undefined;saved.clear();clearProofs();});
 function error(code,message){throw Object.assign(Error(message),{code});}
 const normalize=value=>String(value??'').replace(/\s+/g,' ').trim();
 function name(e){const ids=(e.getAttribute('aria-labelledby')??'').split(/\s+/).filter(Boolean);const labelled=ids.map(id=>e.getRootNode().getElementById?.(id)?.textContent??'').join(' ');return normalize(labelled||e.getAttribute('aria-label')||[...(e.labels??[])].map(l=>l.textContent).join(' ')||e.getAttribute('alt')||(e.matches('button,a,[role="button"],[role="tab"],[role="status"],[role="alert"],h1,h2,h3,h4,h5,h6')?e.innerText:'')||e.getAttribute('title')||e.getAttribute('placeholder'));}
 function role(e){return e.getAttribute('role')||({BUTTON:'button',A:e.hasAttribute('href')?'link':'generic',INPUT:['checkbox','radio'].includes(e.type)?e.type:['button','submit','reset'].includes(e.type)?'button':'textbox',TEXTAREA:'textbox',SELECT:'combobox',IFRAME:'iframe'}[e.tagName]??'generic');}
 function protectedValue(e){return e.matches('input[type=password],input[type=file]');}
 function scrollable(e){const style=getComputedStyle(e);return e===document.scrollingElement&&(e.scrollHeight>e.clientHeight||e.scrollWidth>e.clientWidth)||['auto','scroll'].includes(style.overflowY)&&e.scrollHeight>e.clientHeight||['auto','scroll'].includes(style.overflowX)&&e.scrollWidth>e.clientWidth;}
 function signature(e){return JSON.stringify([role(e),name(e),e.getAttribute('type')]);}
 function visible(e){const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden';}
 function observe(){
  clearProofs();saved.clear();current=crypto.randomUUID();const elements=[],queue=[document.documentElement];let scanned=0,incomplete=false;
  while(queue.length&&scanned<20000){const e=queue.pop();scanned++;if(e.shadowRoot)queue.push(...[...e.shadowRoot.children].reverse());queue.push(...[...e.children].reverse());
   if(!visible(e))continue;const r=role(e),scroll=scrollable(e),editable=!protectedValue(e)&&(e.matches('textarea,input:not([type=button]):not([type=submit]):not([type=reset]):not([type=checkbox]):not([type=radio])')||e.isContentEditable);
   const clickable=e.matches('button,a[href],input[type=checkbox],input[type=radio],input[type=button],input[type=submit],input[type=reset],[role=button],[role=tab],[role=checkbox],[role=radio],[role=menuitem],[role=option]');
   if(!clickable&&!editable&&!scroll&&!['iframe','status','alert'].includes(r))continue;if(elements.length>=300){incomplete=true;break;}
   const label=name(e),rect=e.getBoundingClientRect(),id=elements.length,actions=[];if(clickable)actions.push('click');if(editable&&!e.readOnly&&editorType(e)!=='unsupported')actions.push('fill');if(scroll)actions.push('scroll');
   const row={element_id:id,role:r,label:label.slice(0,512),label_truncated:label.length>512,enabled:!e.disabled&&e.getAttribute('aria-disabled')!=='true',offscreen:rect.bottom<=0||rect.right<=0||rect.top>=innerHeight||rect.left>=innerWidth,actions,frame:{x:rect.x,y:rect.y,width:rect.width,height:rect.height}};
   if(editable){const value=e.isContentEditable?e.textContent:e.value;row.value=String(value??'').slice(0,2048);row.value_truncated=String(value??'').length>2048;}
   const editor=editorType(e);if(editor){row.editor_type=editor;row.value_source='editor-unavailable';delete row.value;delete row.value_truncated;if(editor==='codemirror5')row.editor_proof=markEditor(e);}
   if(scroll)row.scroll={x:e.scrollLeft,y:e.scrollTop,width:e.scrollWidth,height:e.scrollHeight,viewport_width:e.clientWidth,viewport_height:e.clientHeight};
   if(e.matches('input[type=checkbox],input[type=radio]'))row.checked=e.checked;
   elements.push(row);saved.set(id,{element:e,identity:signature(e),actions,row});
  }
  return{document_id:documentId,observation_id:current,scope:'frame',elements,elements_complete:!queue.length&&!incomplete,truncated:!!queue.length||incomplete,scanned,text:(document.body?.innerText??'').slice(0,12000),text_truncated:(document.body?.innerText??'').length>12000,created_at:Date.now()};
 }
 function verify(snapshot,expect){let unknown=false;for(const p of expect??[]){if(!p.element){unknown=true;continue;}const v=p.element,s=v.selector??{},matches=snapshot.elements.filter(e=>(!s.role||e.role===s.role)&&(!s.label_contains||e.label.includes(s.label_contains)));if(!snapshot.elements_complete||matches.length!==1){if(snapshot.elements_complete&&matches.length===0)return{status:'unsatisfied'};unknown=true;continue;}const e=matches[0];for(const [key,field]of [['value_equals','value'],['enabled','enabled'],['selected','checked']])if(v[key]!==undefined&&v[key]!==null){if(!(field in e)||field==='value'&&e.value_truncated)unknown=true;else if(e[field]!==v[key])return{status:'unsatisfied'};}}return{status:unknown?'unknown':'satisfied'};}
 async function action(args){
  if(args.document_id!==documentId||args.observation_id!==current||Date.now()-globalThis.__stillhandCompanion.observedAt>60000)error('STALE_OBSERVATION','Observe this document again before input.');const item=saved.get(args.element_id);current=undefined;saved.clear();
  if(!item||!item.element.isConnected||signature(item.element)!==item.identity)error('TARGET_CHANGED','The selected page element changed.');const e=item.element;
  if(!visible(e)||e.disabled||e.getAttribute('aria-disabled')==='true')error('ELEMENT_UNAVAILABLE','The selected page element is hidden or disabled.');
  if(item.row.label_truncated)error('ELEMENT_LABEL_TRUNCATED','The element label is too long for unambiguous review.');if(!item.actions.includes(args.operation))error('ACTION_UNSUPPORTED','The selected page element does not support this action.');
  if(args.operation==='click'&&item.row.offscreen)error('ELEMENT_OFFSCREEN','Scroll the selected element into the viewport first.');
  let status='executed_unverified',proof;
  if(args.operation==='click'){e.click();}
  else if(args.operation==='fill'){
   if(typeof args.value!=='string'||args.value.length>65536||protectedValue(e)||e.readOnly)error('FILL_UNSUPPORTED','The selected field cannot receive this value.');
   if(editorType(e)==='codemirror5')return{status:'executed_unverified',deferred_editor:{nonce:markEditor(e)}};
   if(editorType(e)==='unsupported')error('EDITOR_FILL_UNSUPPORTED','This editor has no validated document adapter. No input was sent.');
   if(e.isContentEditable)e.textContent=args.value;else{const proto=e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;const setter=Object.getOwnPropertyDescriptor(proto,'value')?.set;if(!setter)error('FILL_UNSUPPORTED','A standard editable value setter is required.');setter.call(e,args.value);}
   e.dispatchEvent(new InputEvent('input',{bubbles:true,composed:true,inputType:'insertReplacementText',data:args.value}));e.dispatchEvent(new Event('change',{bubbles:true}));
  }else if(args.operation==='scroll'){
   if(!['up','down','left','right'].includes(args.direction)||!['line','page'].includes(args.by??'line')||!Number.isInteger(args.amount??1)||(args.amount??1)<1||(args.amount??1)>10)error('SCROLL_ARGUMENTS','Invalid scroll arguments.');
   const vertical=['up','down'].includes(args.direction),before=vertical?e.scrollTop:e.scrollLeft,step=args.by==='page'?(vertical?e.clientHeight:e.clientWidth):40,delta=(['up','left'].includes(args.direction)?-1:1)*step*(args.amount??1);e.scrollBy({[vertical?'top':'left']:delta,behavior:'instant'});const after=vertical?e.scrollTop:e.scrollLeft;proof={unit:'css-pixel',before,after,moved:before!==after};if(proof.moved)status='verified';
  }else error('ACTION_UNSUPPORTED','Unknown browser action.');
  await Promise.resolve();if(args.operation==='fill')status=(e.isContentEditable?e.textContent:e.value)===args.value?'verified':'postcondition_unsatisfied';
  const observation=observe();globalThis.__stillhandCompanion.observedAt=Date.now();let verification;
  if(args.expect){verification=verify(observation,args.expect);status=verification.status==='satisfied'?'verified':verification.status==='unsatisfied'?'postcondition_unsatisfied':'postcondition_unknown';}
  return{status,route:'browser-dom',...(proof?{scroll:proof}:{}),...(verification?{verification}:{}),observation};
 }
 globalThis.__stillhandCompanion={adapter_revision:adapterRevision,clearEditorProofs:clearProofs,verifySnapshot:verify,finishEditor(nonce){const element=proofs.get(nonce)?.element;if(!element)error('EDITOR_INPUT_UNKNOWN','Editor identity was lost; inspect without replay.');const observation=observe();this.observedAt=Date.now();return{observation,target_editor_ref:element.getAttribute(proofAttribute)};},observedAt:0,async dispatch(method,args){try{if(method==='observe'){const result=observe();this.observedAt=Date.now();return{result};}return{result:await action(args)};}catch(e){return{error:{code:e.code??'BROWSER_ACTION_UNKNOWN',message:e.code?e.message:'Page action result is unknown; inspect without replay.'}};}}};
})();
