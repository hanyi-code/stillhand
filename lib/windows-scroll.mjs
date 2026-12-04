import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const execute=promisify(execFile);

export function windowsScroll(){
  let build,directory;
  async function clean(){if(!directory)return;await fs.unlink(path.join(directory,'ScrollControl.exe')).catch(error=>{if(error.code!=='ENOENT')throw error;});await fs.rmdir(directory).catch(error=>{if(error.code!=='ENOENT')throw error;});directory=undefined;}
  async function prepare(signal){
    await clean();
    const framework=path.join(process.env.WINDIR??'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319');
    directory=await fs.mkdtemp(path.join(os.tmpdir(),'stillhand-scroll-'));
    const output=path.join(directory,'ScrollControl.exe');
    const source=fileURLToPath(new URL('../native/windows/ScrollControl.cs',import.meta.url));
    await execute(path.join(framework,'csc.exe'),['/nologo','/target:exe',`/out:${output}`,'/reference:System.Web.Extensions.dll',...['UIAutomationClient.dll','UIAutomationTypes.dll','WindowsBase.dll'].map(n=>`/reference:${path.join(framework,'WPF',n)}`),source],{windowsHide:true,timeout:15000,maxBuffer:1024*1024,signal});
    return output;
  }
  const scroll=async (input,{signal}={})=>{
    build??=prepare(signal).catch(async error=>{build=undefined;await clean();throw error;});const command=await build;
    try{
      const result=await execute(command,[JSON.stringify(input)],{windowsHide:true,timeout:5000,maxBuffer:1024*1024,signal});
      return JSON.parse(result.stdout.trim());
    }catch(error){
      let message;
      try{message=JSON.parse(error.stdout.trim()).error;}catch{}
      const failure=Error(message??'SCROLL_RESULT_UNKNOWN: native scroll failed/timed out; do not repeat input automatically.');
      failure.code=/^[A-Z_]+(?=:|$)/.exec(message??'')?.[0]??'SCROLL_RESULT_UNKNOWN';throw failure;
    }
  };
  scroll.close=async()=>{await build?.catch(()=>{});await clean();};
  return scroll;
}
