import test from 'node:test';
import assert from 'node:assert/strict';
import {editorKitFixture} from './helpers/editorkit-fixture.mjs';
import {validate,tools} from '../lib/tools.mjs';

const action=edit=>({profile_id:'fixture',tab_id:1,document_id:'document',observation_id:'snapshot',element_id:0,operation:'edit',edit});
const edit=(f,operation,extra={})=>({operation,expected:f.expected(),...extra});
test('model text fill treats command-looking JSON literally and preserves terminal newlines',async()=>{
 for(const sentinel of [true,false])for(const value of ['','First\nSecond\n','🧪 中文','{"operation":"remove_block"}']){
  const f=editorKitFixture({sentinel}),result=await f.probe({operation:'replace',value});assert.equal(result.matches,true);assert.equal(result.value,value);assert.equal(f.records.get(f.before).snapshot.text.initialAttributedTexts.text[0],'Keep before');
 }
});
test('model binding, writable state, stale expectations and failures after input are explicit',async()=>{
 const readonly=editorKitFixture({readonly:true});assert.equal((await readonly.probe({operation:'replace',value:'x'})).error,'EDITOR_READ_ONLY');assert.equal(readonly.writes(),0);
 const f=editorKitFixture();assert.equal((await f.probe({operation:'edit',edit:{operation:'remove_block',expected:{block_id:f.paragraph,text:'stale'}}})).error,'EDITOR_PRECONDITION_FAILED');assert.equal(f.writes(),0);
 f.block.getAttribute=()=> 'mismatch';assert.equal((await f.probe({operation:'replace',value:'x'})).error,'EDITOR_FILL_UNSUPPORTED');assert.equal(f.writes(),0);
 const partial=editorKitFixture();partial.failAfterWrite();assert.equal((await partial.probe({operation:'replace',value:'changed'})).error,'EDITOR_INPUT_UNKNOWN');assert.equal(partial.writes(),1);
});
test('bounded model reads never report a truncated value as complete',async()=>{
 const f=editorKitFixture({text:'x'.repeat(3000)}),result=await f.probe({operation:'read',limit:20});assert.equal(result.value.length,20);assert.equal(result.value_truncated,true);assert.equal(result.length,3000);
 const table=editorKitFixture({table:[['Long content','More text']]}),read=await table.probe({operation:'read',limit:4});assert.equal(read.info.table.cells_truncated,true);assert.equal(read.info.table.cells,undefined);
});
test('structural edits create ordinary headings, code and variable-width tables in place',async()=>{
 for(const columns of [1,2,3,7]){
  const f=editorKitFixture(),cells=[Array.from({length:columns},(_,i)=>'Field '+i),Array.from({length:columns},(_,i)=>'Value '+i)];
  const request=edit(f,'replace_blocks',{blocks:[{type:'heading2',text:'Inventory'},{type:'code',text:'console.log("ready");',language:'javascript'},{type:'table',cells}]});validate('browser_action',action(request));
  const result=await f.probe({operation:'edit',edit:request});assert.equal(result.verified,true);assert.equal(result.blocks[2].columns,columns);
  const children=f.records.get(f.page).snapshot.children;assert.deepEqual([children[0],children.at(-1)],[f.before,f.after]);assert.equal(children.length,5);assert.equal(f.writes(),1);
 }
});
test('direct table edits preserve row identity and untouched formatted cells without a preceding paragraph target',async()=>{
 for(const columns of [1,3,7]){
  const cells=Array.from({length:2},(_,row)=>Array.from({length:columns},(_,col)=>row+':'+col)),f=editorKitFixture({table:cells}),record=f.records.get(f.tableId),rows=[...record.snapshot.rows_id],first=f.records.get(record.snapshot.cell_set[rows[0]+record.snapshot.columns_id[0]].block_id).snapshot.children[0];
  f.records.get(first).snapshot.text.apool={nextNum:1,numToAttrib:{0:['bold','true']}};
  const before=JSON.stringify(f.records.get(first).snapshot),next=cells.map(row=>[...row]);next[1][columns-1]='Updated';
  const request=edit(f,'update_table',{cells:next});validate('browser_action',action(request));const result=await f.probe({operation:'edit',edit:request});assert.equal(result.verified,true);assert.deepEqual(record.snapshot.rows_id,rows);assert.equal(JSON.stringify(f.records.get(first).snapshot),before);
 }
});
test('an explicit ordered column subset is generic; malformed or stale requests are refused',async()=>{
 const f=editorKitFixture({table:[['A','B','C'],['1','2','3']]}),request=edit(f,'update_table',{columns:[0,2],cells:[['A','C'],['1','updated']]});validate('browser_action',action(request));assert.equal((await f.probe({operation:'edit',edit:request})).verified,true);assert.equal(f.records.get(f.tableId).snapshot.columns_id.length,2);
 const stale=editorKitFixture({table:[['A','B']]}),bad=edit(stale,'update_table',{cells:[['x','y']]});bad.expected.cells=[['wrong','B']];assert.equal((await stale.probe({operation:'edit',edit:bad})).error,'EDITOR_PRECONDITION_FAILED');assert.equal(stale.writes(),0);
 for(const extra of [{columns:[1,0],cells:[['a','b']]},{cells:[['a'],['b']]},{cells:[['a','b','c']]}])assert.throws(()=>validate('browser_action',action(edit(stale,'update_table',extra))));
});
test('merged, compound and annotated table cells are refused before mutation',async()=>{
 for(const mode of ['merged','compound','annotated','locked']){
  const f=editorKitFixture({table:[['A','B']]}),snapshot=f.records.get(f.tableId).snapshot,ref=snapshot.cell_set[snapshot.rows_id[0]+snapshot.columns_id[0]],cell=f.records.get(ref.block_id).snapshot,text=f.records.get(cell.children[0]).snapshot;
  if(mode==='merged')ref.merge_info.col_span=2;if(mode==='compound')cell.children.push('other');if(mode==='annotated')text.comments=['comment'];if(mode==='locked')cell.locked=true;
  assert.ok((await f.probe({operation:'edit',edit:edit(f,'update_table',{cells:[['x','y']]})})).error);assert.equal(f.writes(),0);
 }
});
test('remove requires exact source identity, preserves siblings and reports unknown after a transaction failure',async()=>{
 const f=editorKitFixture(),request=edit(f,'remove_block');validate('browser_action',action(request));assert.equal((await f.probe({operation:'edit',edit:request})).verified,true);assert.deepEqual(f.records.get(f.page).snapshot.children,[f.before,f.after]);
 const partial=editorKitFixture();partial.failAfterWrite();assert.equal((await partial.probe({operation:'edit',edit:edit(partial,'remove_block')})).error,'EDITOR_INPUT_UNKNOWN');assert.equal(partial.writes(),1);
});
test('public edit schema rejects unknown fields, command overloading and oversized operations',()=>{
 const f=editorKitFixture();assert.throws(()=>validate('browser_action',action(undefined)));
 const schema=tools.find(tool=>tool.name==='browser_action').inputSchema;assert.ok(schema.properties.operation.enum.includes('edit'));assert.equal(schema.properties.edit.type,'object');
 for(const request of [edit(f,'replace_blocks',{blocks:[{type:'table',cells:[['a'],['b','c']]}]}),edit(f,'replace_blocks',{blocks:[{type:'text',text:'x',query:'hidden'}]}),edit(f,'replace_blocks',{blocks:Array.from({length:33},()=>({type:'text',text:'x'}))}),edit(f,'replace_blocks',{blocks:[{type:'table',cells:[Array(1025).fill('x')]}]}),edit(f,'remove_block',{notes:'case-specific'})])assert.throws(()=>validate('browser_action',action(request)));
 assert.throws(()=>validate('browser_action',{...action(edit(f,'remove_block')),value:'hidden command'}));
 validate('browser_action',{...action(undefined),operation:'fill',value:'{"operation":"remove_block"}',edit:undefined});
});
