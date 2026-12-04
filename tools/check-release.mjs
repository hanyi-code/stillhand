import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const pkg=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));
const plugin=JSON.parse(await fs.readFile(path.join(root,'.codex-plugin','plugin.json'),'utf8'));
const config=JSON.parse(await fs.readFile(path.join(root,'.mcp.json'),'utf8'));
assert.equal(pkg.name,'stillhand-mcp');assert.equal(pkg.license,'MIT');assert.notEqual(pkg.private,true);
assert.equal(plugin.name,'stillhand');assert.equal(plugin.version,pkg.version);
assert.ok((await fs.readFile(path.join(root,'server.mjs'),'utf8')).includes(`version:'${pkg.version}'`));
assert.equal(config.mcpServers.stillhand.cwd,'.');assert.deepEqual(config.mcpServers.stillhand.args,['./server.mjs']);
const skill=await fs.readFile(path.join(root,'skills','stillhand','SKILL.md'),'utf8');assert.match(skill,/^name: stillhand$/m);
const required=['README.md','README.zh-CN.md','LICENSE','THIRD_PARTY_NOTICES.md','SECURITY.md','CONTRIBUTING.md','CODE_OF_CONDUCT.md','docs/MAINTAINING.md','docs/COMPATIBILITY.md','docs/API.md','native/windows/Desktop.cs','native/macos/Desktop.m','native/linux/desktop.py','tools/install-codex.mjs'];
for(const file of required)await fs.access(path.join(root,file));
assert.match(await fs.readFile(path.join(root,'LICENSE'),'utf8'),/MIT License/);
const checked=[];
async function inspect(directory){for(const entry of await fs.readdir(directory,{withFileTypes:true})){
 if(['.git','.artifacts','node_modules','__pycache__','.idea'].includes(entry.name))continue;
 const full=path.join(directory,entry.name),relative=path.relative(root,full);
 if(entry.isSymbolicLink())throw Error('Release source contains a symlink: '+relative);
 if(entry.isDirectory()){await inspect(full);continue;}
 if(/\.(log|zip|tgz|pyc)$/i.test(entry.name)||/^\.env($|\.)/.test(entry.name))continue;
 if(/\.(exe|dll|png|jpg|jsonl|sqlite|db)$/i.test(entry.name))throw Error('Unexpected local/binary source file: '+relative);
 const text=await fs.readFile(full,'utf8');
 if(/(?:[A-Za-z]:[\\/]+Users[\\/]+[^<\s"'\\/\]]+|\/Users\/(?!<|you\/)[^/\s]+\/|\/home\/(?!<|you\/)[^/\s]+\/)/.test(text))throw Error('Local machine data found in '+relative);
 checked.push(relative);
}}
await inspect(root);if(!process.argv.includes('--quiet'))console.log(JSON.stringify({name:pkg.name,version:pkg.version,sourceFilesChecked:checked.length,license:'MIT',localArtifactsExcluded:true}));
