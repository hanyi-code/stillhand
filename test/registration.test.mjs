import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

test('Codex resolves the packaged MCP entry from the plugin working directory without unexpanded macros',async()=>{
  const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
  const manifest=JSON.parse(await fs.readFile(path.join(root,'.mcp.json'),'utf8'));
  const transport=manifest.mcpServers.stillhand;
  const cwd=path.resolve(root,transport.cwd);
  assert.equal(transport.command,'node');
  assert.equal(transport.args.length,1);
  assert.ok(!JSON.stringify(transport).includes('${'));
  await fs.access(path.resolve(cwd,transport.args[0]));
});
