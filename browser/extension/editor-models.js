// This entry point is serialized into the selected Chrome document. Keep its helpers local.
export async function editorModels(requests,readBudget=65536){
 const limits={text:65536,blocks:32,cells:1024};
 let remaining=Math.max(0,Math.min(readBudget,limits.text));
 const clone=value=>JSON.parse(JSON.stringify(value));
 const headings=Array.from({length:9},(_,index)=>'heading'+(index+1));
 const blockTypes=['text',...headings,'code','table'];
 const result=[];
 function refuse(code,message){throw Object.assign(Error(message),{code});}
 function textData(text,inlineCode=false){
  const end=text.lastIndexOf('\n')+1,lines=(text.slice(0,end).match(/\n/g)||[]).length,mark=inlineCode?'*0':'';
  return{apool:{nextNum:inlineCode?1:0,numToAttrib:inlineCode?{0:['inlineCode','true']}:{}},initialAttributedTexts:{text:{0:text},attribs:{0:(end?mark+'|'+lines.toString(36)+'+'+end.toString(36):'')+(text.length>end?mark+'+'+(text.length-end).toString(36):'')}}};
 }
 function matrix(value){return Array.isArray(value)&&value.length>0&&Array.isArray(value[0])&&value[0].length>0&&value.length*value[0].length<=limits.cells&&value.every(row=>Array.isArray(row)&&row.length===value[0].length&&row.every(cell=>typeof cell==='string'&&!cell.includes('\r')))&&JSON.stringify(value).length<=limits.text;}
 function modelFor(input,kind){
  const block=input.closest('[data-block-id][data-record-id]');
  if(!block)refuse('EDITOR_UNSUPPORTED','No model-owned block.');
  const zoneId=block.getAttribute('data-block-id'),recordId=block.getAttribute('data-record-id'),managers=new Set(),editors=new Set(),seen=new Set();
  function inspect(value){
   if(!value||typeof value!=='object'||seen.has(value))return;seen.add(value);
   if(typeof value.getRecordByBlockId==='function'&&typeof value.createSnapshot==='function'&&typeof value.applyTransaction==='function')managers.add(value);
   if(typeof value.getContentState==='function'&&typeof value.isEditable==='function')editors.add(value);
  }
  for(let node=input,parents=0;node&&parents<6;node=node.parentElement,parents++)for(const key of Object.getOwnPropertyNames(node)){
   if(!/^__react(Fiber|InternalInstance|Props)\$/.test(key))continue;
   for(let fiber=node[key],depth=0;fiber&&depth<80;fiber=fiber.return,depth++){
    inspect(fiber.stateNode?.blockManager);inspect(fiber.stateNode?.model?.blockManager);
    for(const props of [fiber.memoizedProps,fiber.pendingProps,fiber.dependencies?.firstContext?.memoizedValue]){
     if(!props||typeof props!=='object')continue;
     for(const name of ['editor','blockManager','model','editorRef','context','editorContext']){const value=props[name];inspect(value);inspect(value?.current);inspect(value?.blockManager);}
    }
   }
  }
  const bound=[...managers].filter(manager=>manager.getRecordByBlockId(Number(zoneId))?.id===recordId);
  if(bound.length!==1)refuse('EDITOR_UNSUPPORTED','No unique model binding.');
  const manager=bound[0],record=manager.getRecordByBlockId(Number(zoneId));
  let editor,state,zone,sentinel=false,value;
  if(kind==='editorkit-table'){
   const view=manager.getBlockViewByBlockId?.(Number(zoneId));
   if(record.snapshot.type!=='table'||view?.hostElement!==block)refuse('EDITOR_UNSUPPORTED','Table view does not match its record.');
  }else{
   const matches=[...editors].map(editor=>({editor,state:editor.getContentState(),zone:editor.getContentState().getZoneState(zoneId)})).filter(value=>value.zone?.getContainer?.()===input&&String(value.zone.getZoneId())===zoneId);
   if(matches.length!==1)refuse('EDITOR_UNSUPPORTED','Text view does not match its model.');
   ({editor,state,zone}=matches[0]);
   value=record.snapshot.text?.initialAttributedTexts?.text?.[0];const modelText=zone.getModelText();
   if(typeof value!=='string'||modelText!==value&&modelText!==value+'\n')refuse('EDITOR_UNSUPPORTED','Unsupported text representation.');
   sentinel=modelText===value+'\n';
  }
  const writable=manager.editable===true&&record.snapshot.locked!==true&&input.getAttribute('aria-readonly')!=='true'&&!input.closest('[inert]')&&(kind==='editorkit-table'||editor.isEditable()===true&&input.isContentEditable);
  return{input,block,zoneId,manager,record,editor,state,zone,sentinel,value,writable};
 }
 function readTable(manager,record){
  const snapshot=record.snapshot;
  if(!snapshot.rows_id?.length||!snapshot.columns_id?.length||snapshot.rows_id.length*snapshot.columns_id.length>limits.cells)refuse('EDITOR_LIMIT','Table exceeds the cell budget.');
  return snapshot.rows_id.map(row=>snapshot.columns_id.map(column=>{
   const reference=snapshot.cell_set[row+column];
   if(!reference||reference.merge_info?.row_span>1||reference.merge_info?.col_span>1)refuse('EDITOR_UNSUPPORTED','Merged cells are not editable by this adapter.');
   const cell=manager.getRecord(reference.block_id).snapshot;
   if(cell.children?.length!==1)refuse('EDITOR_UNSUPPORTED','Cell contains multiple blocks.');
   const text=manager.getRecord(cell.children[0]).snapshot;
   if(text.type!=='text'||typeof text.text?.initialAttributedTexts?.text?.[0]!=='string')refuse('EDITOR_UNSUPPORTED','Cell contains non-text content.');
   return text.text.initialAttributedTexts.text[0];
  }));
 }
 function checkExpected(binding,expected){
  if(!expected||expected.block_id!==binding.record.id)refuse('EDITOR_PRECONDITION_FAILED','Block identity changed.');
  if(binding.value!==undefined&&expected.text!==binding.value)refuse('EDITOR_PRECONDITION_FAILED','Text changed.');
 }
 function description(binding){
  const parent=binding.record.snapshot.parent_id?binding.manager.getRecord(binding.record.snapshot.parent_id)?.snapshot:undefined;
  return{adapter:'editorkit',block_id:binding.record.id,block_type:binding.record.snapshot.type,operations:binding.writable?(binding.value===undefined?['update_table']:['fill',...(parent?.type==='page'&&!binding.record.snapshot.children?.length&&!binding.record.snapshot.comments?.length&&!binding.record.snapshot.revisions?.length?['replace_blocks','remove_block']:[])]):[],limits};
 }
 async function editBlocks(binding,edit,onWrite){
  checkExpected(binding,edit.expected);const {manager,record}=binding,parentId=record.snapshot.parent_id,parent=manager.getRecord(parentId).snapshot;
  if(parent.type!=='page'||record.snapshot.children?.length||record.snapshot.comments?.length||record.snapshot.revisions?.length||parent.children.filter(id=>id===record.id).length!==1)refuse('EDITOR_UNSUPPORTED','Only unannotated leaf blocks in a page are supported.');
  const removing=edit.operation==='remove_block',blocks=removing?[]:edit.blocks;
  if(!Array.isArray(blocks)||!removing&&!blocks.length||blocks.length>limits.blocks||JSON.stringify(blocks).length>limits.text)refuse('EDITOR_LIMIT','Invalid block budget.');
  for(const block of blocks){
   if(!blockTypes.includes(block.type))refuse('EDITOR_UNSUPPORTED','Unsupported block type.');
   if(block.type==='table'){if(!matrix(block.cells))refuse('EDITOR_INVALID_EDIT','Expected a rectangular text matrix.');}
   else if(typeof block.text!=='string'||block.text.includes('\r'))refuse('EDITOR_INVALID_EDIT','Expected plain text.');
   if(block.style_from!==undefined){const template=manager.getRecord(block.style_from);if(template?.snapshot.type!==block.type||template.snapshot.parent_id!==parentId)refuse('EDITOR_PRECONDITION_FAILED','Style source does not match this container.');if(block.type==='table'&&template.snapshot.columns_id.length!==block.cells[0].length)refuse('EDITOR_UNSUPPORTED','Style source has a different column count.');}
  }
  const original=[...parent.children],position=original.indexOf(record.id),created=[],proofs=[];
  function make(op,type,options,parent_id){return op.create({...manager.createSnapshot(type,options),parent_id});}
  onWrite();await manager.applyTransaction('Stillhand editor block edit',op=>{
   for(const block of blocks){
    const style=block.style_from?manager.getRecord(block.style_from).snapshot:undefined;
    if(block.type!=='table'){
     const options={text:textData(block.text,block.inline_code===true)};
     if(block.type==='code'){for(const key of ['language','wrap'])if(block[key]!==undefined)options[key]=block[key];else if(style?.[key]!==undefined)options[key]=style[key];}
     const id=make(op,block.type,options,parentId);created.push(id);proofs.push({id,type:block.type,text:block.text,language:options.language});continue;
    }
    const rows=block.cells.length,columns=block.cells[0].length,options={row:rows,column:columns};
    for(const key of ['header_row','header_column'])if(block[key]!==undefined)options[key]=block[key];else if(style?.[key]!==undefined)options[key]=style[key];
    const snapshot=manager.createSnapshot('table',options);
    if(snapshot.rows_id.length!==rows||snapshot.columns_id.length!==columns)refuse('EDITOR_UNSUPPORTED','Table factory returned a different shape.');
    if(style)snapshot.columns_id.forEach((id,index)=>{snapshot.column_set[id]=clone(style.column_set[style.columns_id[index]]);});
    const id=op.create({...snapshot,parent_id:parentId}),cellSet={};
    for(let row=0;row<rows;row++)for(let column=0;column<columns;column++){
     const cellId=make(op,'table_cell',{},id),textId=make(op,'text',{text:textData(block.cells[row][column])},cellId);
     op.replace(cellId,['children'],[textId]);cellSet[snapshot.rows_id[row]+snapshot.columns_id[column]]={block_id:cellId,merge_info:{row_span:1,col_span:1}};
    }
    op.replace(id,['cell_set'],cellSet);created.push(id);proofs.push({id,type:'table',cells:block.cells});
   }
   op.removeChildren(parentId,[record.id]);if(created.length)op.insertChildren(parentId,position,created);
  });
  const expected=[...original.slice(0,position),...created,...original.slice(position+1)];
  if(JSON.stringify(manager.getRecord(parentId).snapshot.children)!==JSON.stringify(expected))refuse('EDITOR_INPUT_UNKNOWN','Block order differs after input.');
  for(const proof of proofs){const actual=manager.getRecord(proof.id);if(actual.snapshot.type!==proof.type||proof.type==='table'&&JSON.stringify(readTable(manager,actual))!==JSON.stringify(proof.cells)||proof.type!=='table'&&actual.snapshot.text.initialAttributedTexts.text[0]!==proof.text||proof.language!==undefined&&actual.snapshot.language!==proof.language)refuse('EDITOR_INPUT_UNKNOWN','Block differs after input.');}
  return{verified:true,blocks:proofs.map(proof=>({block_id:proof.id,type:proof.type,...(proof.cells?{rows:proof.cells.length,columns:proof.cells[0].length}:{})}))};
 }
 async function editTable(binding,edit,onWrite){
  checkExpected(binding,edit.expected);const {manager,record}=binding,before=readTable(manager,record),snapshot=record.snapshot;
  if(JSON.stringify(before)!==JSON.stringify(edit.expected.cells))refuse('EDITOR_PRECONDITION_FAILED','Table changed.');
  const indices=edit.columns??snapshot.columns_id.map((_,index)=>index),cells=edit.cells;
  if(!matrix(cells)||cells.length!==before.length||!Array.isArray(indices)||!indices.length||indices.some((value,index)=>!Number.isInteger(value)||value<0||value>=snapshot.columns_id.length||index>0&&value<=indices[index-1])||cells[0].length!==indices.length)refuse('EDITOR_UNSUPPORTED','Expected the existing row count and an ordered column subset.');
  const columns=indices.map(index=>snapshot.columns_id[index]),cellSet={},columnSet={},writes=[];
  columns.forEach(column=>{columnSet[column]=snapshot.column_set[column];});
  for(let row=0;row<cells.length;row++)for(let column=0;column<columns.length;column++){
   const key=snapshot.rows_id[row]+columns[column],ref=snapshot.cell_set[key],cell=manager.getRecord(ref.block_id).snapshot,textId=cell.children[0],text=manager.getRecord(textId).snapshot;
   if(cell.locked||text.locked||cell.comments?.length||cell.revisions?.length||text.comments?.length||text.revisions?.length)refuse('EDITOR_UNSUPPORTED','Locked or annotated cells are not editable by this adapter.');
   cellSet[key]=ref;if(before[row][indices[column]]!==cells[row][column])writes.push({id:textId,text:cells[row][column]});
  }
  onWrite();await manager.applyTransaction('Stillhand editor table edit',op=>{for(const write of writes)op.replace(write.id,['text'],textData(write.text));op.replace(record.id,['columns_id'],columns);op.replace(record.id,['column_set'],columnSet);op.replace(record.id,['cell_set'],cellSet);});
  if(JSON.stringify(readTable(manager,record))!==JSON.stringify(cells))refuse('EDITOR_INPUT_UNKNOWN','Table differs after input.');
  return{verified:true,blocks:[{block_id:record.id,type:'table',rows:cells.length,columns:columns.length}]};
 }
 for(const request of requests){let changed=false;
  try{
   if(!/^[a-f0-9-]{36}$/.test(request.nonce))refuse('EDITOR_UNSUPPORTED','Invalid editor identity.');
   const marked=document.querySelectorAll('[data-stillhand-editor-proof="'+request.nonce+'"]');if(marked.length!==1)refuse('EDITOR_UNSUPPORTED','Ambiguous editor identity.');
   const input=marked[0];
   if(request.kind?.startsWith('editorkit')){
    const binding=modelFor(input,request.kind),info=description(binding),limit=Math.max(0,Math.min(request.limit??2048,remaining));
    if(request.operation==='edit'){
     if(!binding.writable)refuse('EDITOR_READ_ONLY','Editor is read-only.');
     const edit=request.edit;if(!edit||!['replace_blocks','remove_block','update_table'].includes(edit.operation)||JSON.stringify(edit).length>limits.text||!info.operations.includes(edit.operation))refuse('EDITOR_UNSUPPORTED','Edit is not advertised for this target.');
     const proof=edit.operation==='update_table'?await editTable(binding,edit,()=>{changed=true;}):await editBlocks(binding,edit,()=>{changed=true;});
     result.push({nonce:request.nonce,supported:true,type:'editorkit',structural:true,...proof});continue;
    }
    if(binding.value===undefined){const cells=readTable(binding.manager,binding.record),size=JSON.stringify(cells).length;if(size<=limit)remaining-=size;result.push({nonce:request.nonce,supported:true,read_only:!binding.writable,info:{...info,table:{rows:cells.length,columns:cells[0].length,cells_truncated:size>limit,...(size<=limit?{cells}:{})}},length:size});continue;}
    if(request.operation==='replace'){
     if(!binding.writable)refuse('EDITOR_READ_ONLY','Editor is read-only.');
     if(typeof request.value!=='string'||request.value.length>limits.text||request.value.includes('\r')||typeof binding.state.replaceText!=='function')refuse('EDITOR_UNSUPPORTED','Unsupported text replacement.');
     const end=binding.zone.getModelText().length-(binding.sentinel?1:0),point=offset=>({...binding.zone.offsetToPoint(offset),zoneId:binding.zoneId});
     changed=true;await binding.state.replaceText({start:point(0),end:point(end)},request.value,{}, {type:'replaceText'});await Promise.resolve();
     binding.value=binding.zone.getModelText();if(binding.sentinel)binding.value=binding.value.slice(0,-1);
    }
    remaining-=Math.min(binding.value.length,limit);result.push({nonce:request.nonce,supported:true,type:'editorkit',read_only:!binding.writable,info,value:binding.value.slice(0,limit),value_truncated:binding.value.length>limit,length:binding.value.length,...(request.value!==undefined?{matches:binding.value===request.value}:{})});continue;
   }
   const wrapper=input.closest('.CodeMirror'),editor=wrapper?.CodeMirror;
   if(!(input instanceof HTMLTextAreaElement)||!editor||editor.getInputField?.()!==input||editor.getWrapperElement?.()!==wrapper||typeof editor.getValue!=='function'||typeof editor.getOption!=='function')refuse('EDITOR_UNSUPPORTED','Unsupported editor.');
   const readOnly=!!editor.getOption('readOnly');
   if(request.operation==='replace'){
    if(readOnly)refuse('EDITOR_READ_ONLY','Editor is read-only.');
    if(typeof request.value!=='string'||request.value.length>limits.text||typeof editor.setValue!=='function')refuse('EDITOR_UNSUPPORTED','Unsupported text replacement.');
    changed=true;editor.setValue(request.value);if(typeof editor.save==='function')editor.save();await Promise.resolve();
   }
   const value=editor.getValue();if(typeof value!=='string')refuse('EDITOR_UNSUPPORTED','Unsupported document read.');
   const limit=Math.max(0,Math.min(request.limit??2048,remaining));remaining-=Math.min(value.length,limit);result.push({nonce:request.nonce,supported:true,type:'codemirror5',read_only:readOnly,info:{adapter:'codemirror5',operations:readOnly?[]:['fill']},value:value.slice(0,limit),value_truncated:value.length>limit,length:value.length,...(request.value!==undefined?{matches:value===request.value}:{})});
  }catch(error){result.push({nonce:request.nonce,error:changed?'EDITOR_INPUT_UNKNOWN':error.code==='EDITOR_UNSUPPORTED'?'EDITOR_FILL_UNSUPPORTED':error.code??'EDITOR_FILL_UNSUPPORTED'});}
 }
 return result;
}
