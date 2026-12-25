import vm from 'node:vm';
import {editorModels} from '../../browser/extension/editor-models.js';

// A local contract fixture: no application account, network or user document.
export function editorKitFixture({text='Original paragraph',sentinel=true,readonly=false,table}={}){
 const nonce='12345678-1234-1234-1234-123456789abc',records=new Map();let sequence=0,writes=0,failAfterWrite=false;
 const textData=value=>({apool:{nextNum:0,numToAttrib:{}},initialAttributedTexts:{text:{0:value},attribs:{0:'+'+value.length.toString(36)}}});
 const add=snapshot=>{const id='record-'+(++sequence);records.set(id,{id,snapshot});return id;};
 const page=add({type:'page',children:[]}),before=add({type:'text',parent_id:page,text:textData('Keep before')}),paragraph=add({type:'text',parent_id:page,text:textData(text)}),after=add({type:'text',parent_id:page,text:textData('Keep after')});
 records.get(page).snapshot.children=[before,paragraph,after];
 function createSnapshot(type,options={}){if(type==='table'){const columns_id=Array.from({length:options.column},()=> 'column-'+(++sequence)),rows_id=Array.from({length:options.row},()=> 'row-'+(++sequence));return{type,children:[],rows_id,columns_id,column_set:Object.fromEntries(columns_id.map(id=>[id,{column_width:180}])),cell_set:{},header_row:false,header_column:false,...Object.fromEntries(Object.entries(options).filter(([key])=>!['row','column'].includes(key)))};}return{type,children:[],...options};}
 let tableId;
 if(table){const snapshot=createSnapshot('table',{row:table.length,column:table[0].length});tableId=add({...snapshot,parent_id:page});for(let r=0;r<table.length;r++)for(let c=0;c<table[0].length;c++){const cell=add({type:'table_cell',parent_id:tableId,children:[]}),child=add({type:'text',parent_id:cell,text:textData(table[r][c])});records.get(cell).snapshot.children=[child];snapshot.cell_set[snapshot.rows_id[r]+snapshot.columns_id[c]]={block_id:cell,merge_info:{row_span:1,col_span:1}};}records.get(page).snapshot.children.splice(2,0,tableId);}
 let selected=tableId??paragraph;
 const host={isContentEditable:true,parentElement:null,getAttribute:key=>key==='aria-readonly'?'false':null,closest:selector=>selector==='[data-block-id][data-record-id]'?block:undefined};
 const block={getAttribute:key=>key==='data-block-id'?'7':key==='data-record-id'?selected:null};
 const zone={getContainer:()=>host,getZoneId:()=>7,getModelText:()=>records.get(paragraph).snapshot.text.initialAttributedTexts.text[0]+(sentinel?'\n':''),offsetToPoint:offset=>({line:0,offset})};
 const state={getZoneState:()=>zone,replaceText:async(range,value)=>{writes++;const current=records.get(paragraph).snapshot.text.initialAttributedTexts.text[0];if(range.start.offset!==0||range.end.offset!==current.length)throw Error('Wrong replacement range');records.get(paragraph).snapshot.text=textData(value);if(failAfterWrite)throw Error('Simulated application failure');}};
 const manager={editable:!readonly,getRecord:id=>records.get(id),getRecordByBlockId:id=>id===7?records.get(selected):undefined,getBlockViewByBlockId:()=>({hostElement:block}),createSnapshot,applyTransaction:async(label,callback)=>{writes++;callback({create:add,replace(id,path,value){let target=records.get(id).snapshot;for(const key of path.slice(0,-1))target=target[key];target[path.at(-1)]=value;},removeChildren(id,removed){const parent=records.get(id).snapshot;parent.children=parent.children.filter(child=>!removed.includes(child));},insertChildren(id,index,children){records.get(id).snapshot.children.splice(index,0,...children);}});if(failAfterWrite)throw Error('Simulated application failure');}};
 host.__reactFiber$fixture={memoizedProps:{editor:{getContentState:()=>state,isEditable:()=>!readonly},blockManager:manager}};
 // A table target is its own block host, as in the rendered model view.
 if(tableId){Object.assign(block,{isContentEditable:false,parentElement:host,getAttribute:block.getAttribute,closest:selector=>selector==='[data-block-id][data-record-id]'?block:undefined,__reactFiber$fixture:host.__reactFiber$fixture});}
 const document={querySelectorAll:()=>[tableId?block:host]};
 const context=vm.createContext({document,HTMLTextAreaElement:class{}});
 vm.runInContext('var probe = '+editorModels.toString(),context);
 return{nonce,records,manager,host,block,page,paragraph,tableId,before,after,select:id=>{selected=id;},failAfterWrite:()=>{failAfterWrite=true;},writes:()=>writes,probe:async request=>JSON.parse(JSON.stringify(await context.probe([{nonce,kind:tableId?'editorkit-table':'editorkit',...request}])))[0],expected:()=>({block_id:selected,...(tableId?{cells:table}:{text:records.get(paragraph).snapshot.text.initialAttributedTexts.text[0]})})};
}
