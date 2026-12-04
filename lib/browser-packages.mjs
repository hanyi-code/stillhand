import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';import {firefoxExtensionId} from './browser-common.mjs';
const source=fileURLToPath(new URL('../browser/extension/',import.meta.url));
export async function prepareBrowserPackages(directory){
 const chromium=path.join(directory,'chromium'),firefox=path.join(directory,'firefox');await fs.mkdir(chromium,{recursive:true});await fs.mkdir(firefox,{recursive:true});
 const files=['manifest.json','worker.js','content.js','popup.html','popup.js'];for(const file of files){await fs.copyFile(path.join(source,file),path.join(chromium,file));if(file!=='manifest.json')await fs.copyFile(path.join(source,file),path.join(firefox,file));}
 const manifest=JSON.parse(await fs.readFile(path.join(source,'manifest.json'),'utf8'));delete manifest.key;manifest.background={scripts:['worker.js']};manifest.browser_specific_settings={gecko:{id:firefoxExtensionId,strict_min_version:'128.0'}};await fs.writeFile(path.join(firefox,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');return{chromium,firefox};
}
