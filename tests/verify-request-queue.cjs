'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createRequestQueue}=require('../desktop/request-queue.cjs');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function gate(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
test('Requests overlap up to the configured limit and preserve FIFO order',async()=>{
  const queue=createRequestQueue({limit:2}),started=[],gates=Array.from({length:4},gate);
  const runs=gates.map((entry,index)=>queue.run(async signal=>{assert.equal(signal.aborted,false);started.push(index);await entry.promise;return index;}));
  await tick();assert.deepEqual(started,[0,1]);assert.deepEqual(queue.stats(),{active:2,queued:2,limit:2});
  gates[1].resolve();assert.equal(await runs[1],1);await tick();assert.deepEqual(started,[0,1,2]);assert.equal(queue.stats().active,2);
  gates[0].resolve();await tick();assert.deepEqual(started,[0,1,2,3]);gates[2].resolve();gates[3].resolve();assert.deepEqual(await Promise.all(runs),[0,1,2,3]);await tick();assert.equal(queue.stats().active,0);
});
test('Queued cancellation removes the request and never invokes its function',async()=>{
  const queue=createRequestQueue({limit:1}),first=gate(),controller=new AbortController();let invoked=false;
  const running=queue.run(()=>first.promise),queued=queue.run(()=>{invoked=true;},controller.signal),rejected=assert.rejects(queued,e=>e.code==='CANCELLED');
  controller.abort();await rejected;assert.equal(queue.stats().queued,0);first.resolve();await running;await tick();assert.equal(invoked,false);
  await assert.rejects(queue.run(()=>{invoked=true;},controller.signal),e=>e.code==='CANCELLED');assert.equal(invoked,false);
});
test('Running cancellation reaches the function and retains its slot until underlying work settles',async()=>{
  const queue=createRequestQueue({limit:1}),controller=new AbortController(),first=gate();let received,nextStarted=false;
  const running=queue.run(signal=>{received=signal;return first.promise;},controller.signal),rejected=assert.rejects(running,e=>e.code==='CANCELLED');
  await tick();const next=queue.run(()=>{nextStarted=true;return 'next';});controller.abort();await rejected;assert.equal(received.aborted,true);assert.equal(nextStarted,false);assert.equal(queue.stats().active,1);
  first.resolve('late output');assert.equal(await next,'next');await tick();assert.equal(queue.stats().active,0);
});
test('Disposing aborts running and waiting requests and refuses new work',async()=>{
  const queue=createRequestQueue({limit:1});let received,queuedInvoked=false;
  const running=queue.run(signal=>{received=signal;return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('upstream aborted')),{once:true}));});
  await tick();const queued=queue.run(()=>{queuedInvoked=true;});const failures=[assert.rejects(running,e=>e.code==='CANCELLED'),assert.rejects(queued,e=>e.code==='CANCELLED')];
  queue.dispose();queue.dispose();await Promise.all(failures);await tick();assert.equal(received.aborted,true);assert.equal(queuedInvoked,false);assert.deepEqual(queue.stats(),{active:0,queued:0,limit:1});await assert.rejects(queue.run(()=>1),e=>e.code==='CANCELLED');
});
test('Resizing admits work immediately when increased and does not interrupt work when decreased',async()=>{
  const queue=createRequestQueue({limit:1}),gates=Array.from({length:4},gate),started=[],signals=[];
  const runs=gates.map((entry,index)=>queue.run(signal=>{signals.push(signal);started.push(index);return entry.promise;}));await tick();queue.setLimit(3);await tick();assert.deepEqual(started,[0,1,2]);
  queue.setLimit(1);assert.equal(signals.every(signal=>!signal.aborted),true);gates[0].resolve();gates[1].resolve();await tick();assert.deepEqual(started,[0,1,2]);gates[2].resolve();await tick();assert.deepEqual(started,[0,1,2,3]);gates[3].resolve();await Promise.all(runs);await tick();assert.deepEqual(queue.stats(),{active:0,queued:0,limit:1});
  for(const limit of [0,6,1.5,'2'])assert.throws(()=>queue.setLimit(limit));
});
test('Synchronous and asynchronous failures always release slots',async()=>{
  const queue=createRequestQueue({limit:1});const a=queue.run(()=>{throw Error('sync failure');}),b=queue.run(async()=>{throw Error('async failure');}),c=queue.run(()=>42);
  await Promise.all([assert.rejects(a,/sync failure/),assert.rejects(b,/async failure/)]);assert.equal(await c,42);await tick();assert.equal(queue.stats().active,0);await assert.rejects(queue.run(null),/请求必须是函数/);assert.throws(()=>createRequestQueue({limit:0}));
});
