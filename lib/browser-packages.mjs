import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';
const source=fileURLToPath(new URL('../browser/extension/',import.meta.url));
export async function prepareBrowserPackages(directory){
 const chromium=path.join(directory,'chromium');await fs.mkdir(chromium,{recursive:true});
 for(const file of ['manifest.json','worker.js','editor-models.js','content.js','popup.html','popup.js'])await fs.copyFile(path.join(source,file),path.join(chromium,file));
 await fs.copyFile(fileURLToPath(new URL('../LICENSE',import.meta.url)),path.join(chromium,'LICENSE'));
 return{chromium};
}
