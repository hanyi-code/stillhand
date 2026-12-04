import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {prepareBrowserPackages} from '../lib/browser-packages.mjs';import {browserRegistrations} from '../tools/install-browser.mjs';
import {endpointFor} from '../lib/browser-common.mjs';
test('Chromium and Firefox packages retain a common action engine with browser-specific background manifests',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'stillhand-packages-'));try{const out=await prepareBrowserPackages(root),chrome=JSON.parse(await fs.readFile(path.join(out.chromium,'manifest.json'),'utf8')),firefox=JSON.parse(await fs.readFile(path.join(out.firefox,'manifest.json'),'utf8'));assert.equal(chrome.manifest_version,3);assert.equal(chrome.background.service_worker,'worker.js');assert.ok(chrome.key);assert.equal(firefox.key,undefined);assert.deepEqual(firefox.background,{scripts:['worker.js']});assert.equal(firefox.browser_specific_settings.gecko.id,'stillhand@stillhand.local');for(const name of ['worker.js','content.js'])assert.deepEqual(await fs.readFile(path.join(out.chromium,name)),await fs.readFile(path.join(out.firefox,name)));assert.equal(chrome.permissions.includes('debugger'),false);}finally{await fs.rm(root,{recursive:true,force:true});}
});
test('all supported operating systems register Chrome, Edge and Firefox in distinct browser locations',()=>{
 for(const os of ['win32','darwin','linux']){const entries=browserRegistrations(os,path.resolve('fixture-root'),path.resolve('fixture-home'));assert.deepEqual(entries.map(e=>e.browser),['chrome','edge','firefox']);assert.equal(new Set(entries.map(e=>e.registry??e.manifestPath)).size,3);if(os==='win32')assert.match(entries[1].registry,/Microsoft\\Edge\\NativeMessagingHosts/);if(os==='linux')assert.match(entries[2].manifestPath,/\.mozilla/);}assert.throws(()=>browserRegistrations('android','root'));
});
test('local endpoint identities remain distinct and bounded under long installation paths',()=>{
 const home=path.resolve('long-profile-'.repeat(20)),a=endpointFor(home,'first-session'),b=endpointFor(home,'second-session');assert.notEqual(a,b);assert.equal(endpointFor(home,'first-session'),a);assert.ok(Buffer.byteLength(a)<110);
});
