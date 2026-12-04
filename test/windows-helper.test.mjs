import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';
import {windowsScroll} from '../lib/windows-scroll.mjs';

test('cancelled native compilation does not poison later requests and its temporary files are removed',{skip:process.platform!=='win32'},async()=>{
 const before=new Set((await fs.readdir(os.tmpdir())).filter(n=>n.startsWith('stillhand-scroll-')));
 const scroll=windowsScroll(),abort=new AbortController();abort.abort();
 const invalidTarget={pid:4294967295,window_id:1,role:'List',label:'No application',direction:'down',by:'line',amount:1};
 try{
  await assert.rejects(scroll(invalidTarget,{signal:abort.signal}),/aborted/i);
  // A fresh compile reaches the identity guard; no UI Automation or input is attempted.
  await assert.rejects(scroll(invalidTarget),/Window process mismatch/);
 }finally{await scroll.close();}
 const remaining=(await fs.readdir(os.tmpdir())).filter(n=>n.startsWith('stillhand-scroll-')&&!before.has(n));
 assert.deepEqual(remaining,[]);
});
