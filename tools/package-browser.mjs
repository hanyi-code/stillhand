import path from 'node:path';import {fileURLToPath} from 'node:url';import {prepareBrowserPackages} from '../lib/browser-packages.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');console.log(JSON.stringify(await prepareBrowserPackages(path.join(root,'.artifacts','browser-extensions'))));
