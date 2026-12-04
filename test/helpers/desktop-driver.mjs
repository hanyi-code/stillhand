import {createInterface} from 'node:readline';
const send=value=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...value})+'\n');
const counts=new Map(),approvals=new Map();let next=0,token;
const delay=()=>new Promise(r=>setTimeout(r,10));
async function receive(m){
 if(!m.method){const pending=approvals.get(m.id);if(pending){approvals.delete(m.id);pending(m.result);}return;}
 if(m.id===undefined)return;
 if(m.method==='initialize'){send({id:m.id,result:{protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'isolated-desktop-fixture',version:'1'}}});return;}
 if(m.method==='tools/list'){send({id:m.id,result:{tools:[{name:'click',inputSchema:{properties:{delivery_mode:{enum:['background']}}}}]}});return;}
 const {name,arguments:a={}}=m.params;let data={};
 if(name==='health_report')data={platform:'win32',overall:'ok',checks:['platform_supported','session_active','ax_capability'].map(name=>({name,status:'pass'}))};
 else if(name==='list_windows')data={windows:[{pid:100,window_id:200},{pid:100,window_id:300}]};
 else if(name==='get_window_state'){
  if(process.argv.includes('--approval')){
   const id=`permission-${++next}`;const decision=await new Promise(resolve=>{approvals.set(id,resolve);send({id,method:'elicitation/create',params:{message:'Test fixture app permission',requestedSchema:{type:'object',properties:{}}}});});
   if(decision?.action!=='accept'){send({id:m.id,result:{isError:true,content:[{type:'text',text:'App access was cancelled.'}],structuredContent:{code:'APP_ACCESS_CANCELLED'}}});return;}
  }
  await delay();token=`${++next}:${a.window_id}`;
  data={pid:a.pid,window_id:a.window_id,snapshot_id:token,elements:[{element_index:0,element_token:token,role:'Button',label:'Counter',enabled:true,actions:['invoke'],value:String(counts.get(a.window_id)??0)}]};
 }else if(name==='click'){
  if(a.element_token!==token){send({id:m.id,result:{isError:true,content:[{type:'text',text:'Snapshot token is stale.'}],structuredContent:{code:'STALE_TOKEN'}}});return;}
  await delay();counts.set(a.window_id,(counts.get(a.window_id)??0)+1);
 }
 send({id:m.id,result:{structuredContent:data,content:[{type:'text',text:JSON.stringify(data)}]}});
}
createInterface({input:process.stdin}).on('line',line=>receive(JSON.parse(line)).catch(error=>{process.stderr.write(error.stack+'\n');process.exitCode=1;}));
