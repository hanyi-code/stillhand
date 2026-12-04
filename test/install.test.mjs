import test from 'node:test';import assert from 'node:assert/strict';
import {assertPreserved} from '../tools/install-codex.mjs';
const original='model = "example"\n\n[mcp_servers.browser]\ncommand = "browser-service"\n\n[apps.example]\nconfirmation = "ask"\n';

test('plugin installation preserves browser services, application approvals and unrelated settings',()=>{
 const installed=original+'\n[plugins."stillhand@stillhand-local"]\nenabled = true\n';
 assert.equal(assertPreserved(original,installed),2);
 assert.throws(()=>assertPreserved(original,installed.replace('"browser-service"','"changed"')),/configuration tables changed/);
 assert.throws(()=>assertPreserved(original,installed.replace('"ask"','"always"')),/configuration tables changed/);
 assert.throws(()=>assertPreserved(original,installed.replace('model = "example"','model = "other"')),/top-level/);
 assert.throws(()=>assertPreserved(original,installed.replace('[apps.example]\nconfirmation = "ask"\n','')),/configuration tables changed/);
});
