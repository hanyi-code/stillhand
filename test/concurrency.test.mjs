import test from 'node:test';
import assert from 'node:assert/strict';
import {BackgroundController} from '../lib/controller.mjs';

const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
class Desktop {
  constructor(){this.calls=[];this.counts=new Map();this.snapshot=0;this.catalog=[{name:'click',inputSchema:{properties:{delivery_mode:{enum:['background']}}}}];}
  async connect(){this.connection=Promise.resolve();}
  async close(){this.closed=true;}
  async call(name,args){
    this.calls.push({name,args});
    if(name==='health_report')return{structuredContent:{platform:'win32',overall:this.failAx?'degraded':'ok',checks:['platform_supported','session_active','ax_capability'].map(name=>({name,status:this.failAx&&name==='ax_capability'?'fail':'pass'}))}};
    if(name==='list_windows')return{structuredContent:{windows:[]}};
    if(name==='get_window_state'){
      await this.onObserve?.(args);
      const token=`${++this.snapshot}:${args.window_id}`;this.currentToken=token;
      return{structuredContent:{pid:args.pid,window_id:args.window_id,snapshot_id:token,elements:[{element_index:0,element_token:token,role:'Button',label:'Counter',enabled:true,actions:['invoke'],value:String(this.counts.get(args.window_id)??0)}]}};
    }
    if(name==='click'){
      assert.equal(args.element_token,this.currentToken,'another observation invalidated the driver token');
      await this.onInput?.(args);
      this.counts.set(args.window_id,(this.counts.get(args.window_id)??0)+1);
    }
    return{structuredContent:{}};
  }
}
const input=window_id=>({pid:100,window_id,selector:{role:'Button',label:'Counter'},operation:'click'});

test('same desktop serializes complete observe-input-feedback steps across windows',async()=>{
  const driver=new Desktop(),started=deferred(),release=deferred();
  driver.onInput=async()=>{started.resolve();await release.promise;};
  const c=new BackgroundController([{id:'local',client:driver}]);
  try{
    const first=c.call('perform',input(200));await started.promise;
    const second=c.call('perform',input(300));
    await new Promise(r=>setImmediate(r));
    assert.equal(driver.calls.filter(x=>x.name==='get_window_state').length,1);
    release.resolve();const result=await Promise.all([first,second]);
    assert.deepEqual(result.map(r=>r.observation.window_id),[200,300]);
    assert.deepEqual(driver.calls.filter(x=>x.name==='get_window_state'||x.name==='click').map(x=>[x.name,x.args.window_id]),[['get_window_state',200],['click',200],['get_window_state',200],['get_window_state',300],['click',300],['get_window_state',300]]);
    assert.equal(driver.counts.get(200),1);assert.equal(driver.counts.get(300),1);
  }finally{release.resolve();await c.close();}
});

test('window discovery remains available when an accessibility probe fails after a window closes',async()=>{
  const driver=new Desktop(),c=new BackgroundController([{id:'local',client:driver}]);driver.failAx=true;
  try{
    assert.deepEqual((await c.call('windows',{})).windows,[]);
    await assert.rejects(c.call('observe',{pid:100,window_id:200}),/ax_capability=fail/);
    assert.equal(driver.calls.some(call=>call.name==='get_window_state'||call.name==='click'),false);
  }finally{await c.close();}
});

test('independent devices enter their executors concurrently', {timeout:2000},async()=>{
  const a=new Desktop(),b=new Desktop(),both=deferred(),release=deferred();let entered=0;
  a.onInput=b.onInput=async()=>{if(++entered===2)both.resolve();await release.promise;};
  const c=new BackgroundController([{id:'a',client:a},{id:'b',client:b}]);
  try{
    const jobs=[c.call('perform',{...input(200),device_id:'a'}),c.call('perform',{...input(200),device_id:'b'})];
    await both.promise;assert.equal(entered,2);release.resolve();await Promise.all(jobs);
    assert.equal(a.counts.get(200),1);assert.equal(b.counts.get(200),1);
  }finally{release.resolve();await c.close();}
});

test('cancelling a queued request sends no input and leaves other tasks running',async()=>{
  const driver=new Desktop(),started=deferred(),release=deferred(),abort=new AbortController();let calls=0;
  driver.onInput=async()=>{if(++calls===1){started.resolve();await release.promise;}};
  const c=new BackgroundController([{id:'local',client:driver}]);
  try{
    const first=c.call('perform',input(200));await started.promise;
    const cancelled=c.call('perform',input(300),{signal:abort.signal});
    const rejected=assert.rejects(cancelled,e=>e.code==='REQUEST_CANCELLED');
    const third=c.call('perform',input(400));abort.abort();release.resolve();
    await Promise.all([first,rejected,third]);
    assert.equal(driver.counts.has(300),false);assert.equal(driver.counts.get(400),1);
    assert.equal(driver.closed,undefined);
  }finally{release.resolve();await c.close();}
});

test('cancellation after input began reports uncertainty without replaying or closing other tasks',async()=>{
  const driver=new Desktop(),started=deferred(),release=deferred(),abort=new AbortController();let calls=0;
  driver.onInput=async()=>{if(++calls===1){started.resolve();await release.promise;}};
  const c=new BackgroundController([{id:'local',client:driver}]);
  try{
    const first=c.call('perform',input(200),{signal:abort.signal});
    const rejected=assert.rejects(first,e=>e.code==='INPUT_RESULT_UNKNOWN');
    await started.promise;const second=c.call('perform',input(300));abort.abort();release.resolve();
    await Promise.all([rejected,second]);
    assert.equal(driver.counts.get(200),1);assert.equal(driver.counts.get(300),1);assert.equal(driver.closed,undefined);
  }finally{release.resolve();await c.close();}
});

test('another window observation invalidates an older device snapshot; ambiguous selectors cause no input',async()=>{
  const driver=new Desktop(),c=new BackgroundController([{id:'local',client:driver}]);
  try{
    const old=await c.call('observe',{pid:100,window_id:200});await c.call('observe',{pid:100,window_id:300});
    await assert.rejects(c.call('click',{observation_id:old.observation_id,element_index:0}),/STALE_OBSERVATION/);
    await assert.rejects(c.call('perform',{...input(200),selector:{role:'Button',label:'Missing'}}),/SELECTOR_NOT_UNIQUE/);
    await assert.rejects(c.call('perform',{...input(200),value:'unexpected'}),/only valid for fill/);
    assert.equal(driver.counts.size,0);
  }finally{await c.close();}
});
