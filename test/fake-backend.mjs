import {createInterface} from 'node:readline';
const send=message=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...message})+'\n');
const approvals=new Map();
createInterface({input:process.stdin}).on('line',line=>{
  const message=JSON.parse(line);
  if(!message.method){const request=approvals.get(message.id);if(request){approvals.delete(message.id);send({id:request,result:{structuredContent:message.result}});}return;}
  if(message.id===undefined)return;
  if(message.method==='initialize')send({id:message.id,result:{protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'test-backend',version:'1'}}});
  else if(message.method==='tools/list')send({id:message.id,result:{tools:[{name:'echo'},{name:'approval'},{name:'hang'},{name:'refuse'}]}});
  else if(message.method==='tools/call'){
    if(message.params.name==='approval'){const id=`approval-${message.id}`;approvals.set(id,message.id);send({id,method:'elicitation/create',params:{message:'Test-only approval',requestedSchema:{type:'object',properties:{}}}});}
    else if(message.params.name==='refuse')send({id:message.id,result:{isError:true,content:[{type:'text',text:'background_unavailable'}],structuredContent:{code:'background_unavailable'}}});
    else if(message.params.name!=='hang')send({id:message.id,result:{structuredContent:message.params.arguments}});
  }
});
