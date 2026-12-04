import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {McpClient} from '../lib/mcp-client.mjs';

const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const marketName='stillhand-local',pluginId=`stillhand@${marketName}`;
export const sections=text=>new Map([...text.matchAll(/^\[[^\r\n]+\].*$/gm)].map((m,i,all)=>[m[0],text.slice(m.index,all[i+1]?.index??text.length).trim()]));
export function assertPreserved(original,current){
  if(original.split(/^\[/m)[0].trim()!==current.split(/^\[/m)[0].trim())throw Error('The top-level configuration changed.');
  const after=sections(current),before=sections(original);
  const changed=[...before].filter(([key,value])=>after.get(key)!==value).map(([key])=>key);
  if(changed.length)throw Error('Existing configuration tables changed: '+changed.join(', '));
  return before.size;
}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
async function main(){
  const home=process.env.CODEX_HOME??path.join(os.homedir(),'.codex');
  const version=JSON.parse(await fs.readFile(path.join(source,'package.json'),'utf8')).version;
  const upgrade=process.argv.includes('--upgrade');
  const config=path.join(home,'config.toml'),market=path.join(home,'local-marketplaces',marketName),destination=path.join(market,'plugins',upgrade?`stillhand-${version}`:'stillhand');
  const marketFile=path.join(market,'.agents','plugins','marketplace.json');
  const original=await fs.readFile(config,'utf8').catch(error=>{if(error.code==='ENOENT')return '';throw error;});
  const before=sections(original);
  if(!process.argv.includes('--install')){console.log(JSON.stringify({config,market,destination,version,upgrade,changes:['install Stillhand plugin and skill','preserve browser services and approval settings']},null,2));return;}
  const registeredBefore=before.has(`[marketplaces.${marketName}]`)&&before.has(`[plugins."${pluginId}"]`);
  if(upgrade&&!registeredBefore)throw Error('Upgrade requires an existing Stillhand local plugin registration.');
  if(!upgrade&&(before.has(`[marketplaces.${marketName}]`)||before.has(`[plugins."${pluginId}"]`)))throw Error('Stillhand is already registered; use --install --upgrade for a versioned upgrade.');
  let previousMarket;
  if(upgrade){
    previousMarket=await fs.readFile(marketFile,'utf8');const parsed=JSON.parse(previousMarket);
    if(parsed.name!==marketName||parsed.plugins?.length!==1||parsed.plugins[0].name!=='stillhand')throw Error('The marketplace is not the expected single-plugin Stillhand installation.');
  }
  try{await fs.access(upgrade?destination:market);throw Error('Install destination already exists; it was not overwritten.');}catch(error){if(error.code!=='ENOENT')throw error;}
  const backup=path.join(home,'stillhand','backups',new Date().toISOString().replaceAll(':','-'));
  await fs.mkdir(backup,{recursive:true});const configBackup=path.join(backup,'config.toml');
  await fs.writeFile(configBackup,original,{flag:'wx'});
  if(previousMarket)await fs.writeFile(path.join(backup,'marketplace.json'),previousMarket,{flag:'wx'});
  try{await fs.copyFile(path.join(home,'stillhand','installed.json'),path.join(backup,'installed.json'));}catch(error){if(error.code!=='ENOENT')throw error;}
  await fs.mkdir(path.join(market,'.agents','plugins'),{recursive:true});
  await fs.cp(source,destination,{recursive:true,errorOnExist:true,force:false,filter:p=>!['node_modules','.artifacts','__pycache__','.git','.idea'].includes(path.basename(p))});
  await fs.writeFile(marketFile,JSON.stringify({name:marketName,interface:{displayName:'Stillhand Local'},plugins:[{name:'stillhand',source:{source:'local',path:'./'+path.relative(market,destination).split(path.sep).join('/')},policy:{installation:'AVAILABLE',authentication:'ON_INSTALL'},category:'Developer Tools'}]},null,2));
  const run=args=>JSON.parse(execFileSync('codex',args,{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}));
  const marketplace=run(['plugin','marketplace','add',market,'--json']);
  const plugin=run(['plugin','add',pluginId,'--json']);
  const registered=run(['mcp','get','stillhand','--json']),transport=registered.transport;
  if(!registered.enabled||transport?.type!=='stdio'||!transport.cwd||JSON.stringify(transport).includes('${'))throw Error('Registered MCP transport is disabled or unresolved. Inspect backup: '+configBackup);
  const entry=path.resolve(transport.cwd,transport.args[0]),relative=path.relative(plugin.installedPath,entry);
  if(relative.startsWith('..')||path.isAbsolute(relative))throw Error('MCP entry is outside the installed plugin.');
  await fs.access(entry);
  const smoke=new McpClient({command:transport.command,args:transport.args,cwd:transport.cwd});
  try{await smoke.connect();if(smoke.serverInfo.name!=='stillhand'||smoke.serverInfo.version!==version||!smoke.catalog.some(t=>t.name==='perform')||!smoke.catalog.some(t=>t.name==='keyboard'))throw Error('Installed MCP did not advertise the expected Stillhand version and tools.');await smoke.request('ping',{});}finally{await smoke.close();}
  const current=await fs.readFile(config,'utf8');
  const preservedTableCount=assertPreserved(original,current);
  const after=sections(current);
  if(!after.has(`[marketplaces.${marketName}]`)||!after.has(`[plugins."${pluginId}"]`))throw Error('CLI did not register the plugin and marketplace.');
  const report={installedAt:new Date().toISOString(),version,upgrade,config,configBackup,market,destination,marketplace,plugin,registered,preservedTableCount,browserServicePreserved:true,approvalSettingsPreserved:true,originalConfigSha256:digest(original),installedConfigSha256:digest(current),stdioStartupVerified:true,reloadRequired:true};
  await fs.writeFile(path.join(home,'stillhand','installed.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(error.message);process.exitCode=1;});
