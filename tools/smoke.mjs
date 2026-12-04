import path from 'node:path';import {fileURLToPath} from 'node:url';
import {McpClient} from '../lib/mcp-client.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const client=new McpClient({command:process.execPath,args:[path.join(root,'server.mjs')]});
try{
 await client.connect();const result=await client.call('devices',{});
 console.log(JSON.stringify({server:client.serverInfo,tools:client.catalog.map(t=>t.name),...result.structuredContent},null,2));
 if(!result.structuredContent?.devices?.some(d=>d.overall==='ok'))process.exitCode=1;
}finally{await client.close();}
