import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {prepareBrowserPackages} from '../lib/browser-packages.mjs';import {browserRegistrations} from '../tools/install-browser.mjs';import {endpointFor} from '../lib/browser-common.mjs';
test('Chrome and Edge share one Chromium package including its license',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'stillhand-packages-'));try{const out=await prepareBrowserPackages(root);assert.deepEqual(Object.keys(out),['chromium']);const manifest=JSON.parse(await fs.readFile(path.join(out.chromium,'manifest.json'),'utf8'));assert.equal(manifest.manifest_version,3);assert.equal(manifest.background.service_worker,'worker.js');assert.ok(manifest.key);assert.equal(manifest.browser_specific_settings,undefined);assert.equal(manifest.permissions.includes('debugger'),false);assert.match(await fs.readFile(path.join(out.chromium,'LICENSE'),'utf8'),/MIT License/);assert.deepEqual((await fs.readdir(root)),['chromium']);}finally{await fs.rm(root,{recursive:true,force:true});}
});
test('Windows, macOS and Linux register only Chrome and Edge',()=>{
 for(const platform of ['win32','darwin','linux']){const entries=browserRegistrations(platform,path.resolve('fixture-root'),path.resolve('fixture-home'));assert.deepEqual(entries.map(e=>e.browser),['chrome','edge']);assert.equal(new Set(entries.map(e=>e.registry??e.manifestPath)).size,2);if(platform==='win32')assert.match(entries[1].registry,/Microsoft\\Edge\\NativeMessagingHosts/);}assert.throws(()=>browserRegistrations('android','root'));
});
test('local endpoint identities remain distinct and bounded under long installation paths',()=>{
 const home=path.resolve('long-profile-'.repeat(20)),a=endpointFor(home,'first-session'),b=endpointFor(home,'second-session');assert.notEqual(a,b);assert.equal(endpointFor(home,'first-session'),a);assert.ok(Buffer.byteLength(a)<110);
});
