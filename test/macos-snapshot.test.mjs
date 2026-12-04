import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {fileURLToPath} from 'node:url';
const run=promisify(execFile);
test('macOS batched AX snapshots preserve fallback fields, protect secure values and track incomplete reads',{skip:process.platform!=='darwin'},async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'stillhand-ax-test-'));
 try{const file=path.join(dir,'snapshot-test');await run('/usr/bin/xcrun',['clang','-fobjc-arc','-framework','Foundation','-framework','AppKit','-framework','ApplicationServices',fileURLToPath(new URL('./macos-snapshot.test.m',import.meta.url)),'-o',file]);const result=await run(file);assert.match(result.stdout,/snapshot checks passed/);}finally{assert.equal(path.dirname(dir),path.resolve(os.tmpdir()));assert.ok(path.basename(dir).startsWith('stillhand-ax-test-'));await fs.rm(dir,{recursive:true,force:true});}
});
