'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createExecutionRouter}=require('../desktop/execution-router.cjs');
const {createRequestQueue}=require('../desktop/request-queue.cjs');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function gate(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}
const connection=provider=>({configured:true,keyConfigured:provider!=='codex',model:provider==='codex'?'':provider+'-default',label:provider});
function setup({limit=3,execute=async()=>({content:'done'}),getDefaultProvider=()=> 'codex',getConnection=connection}={}){
  const calls=[],queue=createRequestQueue({limit});
  function invoke(provider,operation,input,signal){calls.push({provider,operation,input,signal});return execute(provider,operation,input,signal);}
  const router=createExecutionRouter({codex:{run:(...args)=>invoke('codex',...args)},apiProvider:{run:(op,input,signal,provider)=>invoke(provider,op,input,signal)},queue,getDefaultProvider,getConnection});
  return {router,calls,queue};
}

test('Codex, Claude and Gemini overlap under one limit and Judge shares the same queue',async()=>{
  const gates=Array.from({length:4},gate),started=[];let active=0,peak=0;
  const {router,calls}=setup({limit:3,execute:async(provider,operation)=>{const index=started.length;started.push(provider+':'+operation);active++;peak=Math.max(peak,active);await gates[index].promise;active--;return {content:provider};}});
  const runs=['codex','anthropic','google'].map(provider=>router.run('execute',{agent:{modelProvider:provider}}));
  runs.push(router.run('judge',{executionProvider:'openai'}));
  await tick();assert.deepEqual(started,['codex:execute','anthropic:execute','google:execute']);assert.deepEqual(router.stats(),{active:3,queued:1,limit:3});
  gates[1].resolve();await tick();assert.deepEqual(started,['codex:execute','anthropic:execute','google:execute','openai:judge']);assert.equal(peak,3);
  gates[0].resolve();gates[2].resolve();gates[3].resolve();const outputs=await Promise.all(runs);await tick();
  assert.deepEqual(outputs.slice(0,3).map(output=>output.execution.provider),['codex','anthropic','google']);assert.equal(outputs[3].execution,undefined);assert.equal(calls.length,4);assert.equal(router.stats().active,0);
});

test('Provider precedence, explicit model injection and default models preserve the original input',async()=>{
  let defaults=0;const {router,calls}=setup({getDefaultProvider:()=>{defaults++;return 'codex';},execute:async()=>({content:'ok',execution:{threadId:'thread-1',events:[{type:'done'}]}})});
  const explicit={agent:{modelProvider:'google',model:'gemini-selected'},executionProvider:'anthropic'};
  const inherited=Object.freeze({agent:Object.freeze({id:'analyst',model:'claude-selected'}),executionProvider:'anthropic'});
  const a=await router.run('execute',explicit),b=await router.run('execute',inherited),c=await router.run('execute',{agent:{id:'fallback'}});
  assert.deepEqual(calls.map(call=>call.provider),['google','anthropic','codex']);assert.equal(defaults,1);
  assert.equal(calls[0].input,explicit);assert.equal(inherited.agent.modelProvider,undefined);assert.notEqual(calls[1].input,inherited);assert.equal(calls[1].input.agent.modelProvider,'anthropic');assert.equal(calls[1].input.agent.model,'claude-selected');
  assert.equal(a.execution.requestedModel,'gemini-selected');assert.equal(b.execution.requestedModel,'claude-selected');assert.equal(c.execution.requestedModel,null);assert.equal(c.execution.threadId,'thread-1');assert.deepEqual(c.execution.events,[{type:'done'}]);
  const byDefault=await router.run('execute',{executionProvider:'openai',agent:{model:''}});assert.equal(byDefault.execution.requestedModel,'openai-default');
});

test('Recommend, plan and judge use the orchestration provider and keep their result schema',async()=>{
  const result={tasks:[{id:'next'}]},stages=[];
  const {router,calls}=setup({limit:1,execute:async(provider,operation)=>{stages.push(operation);return result;}});
  for(const operation of ['recommend','plan','judge'])assert.equal(await router.run(operation,{executionProvider:'anthropic',modelProvider:'google',agent:{modelProvider:'openai',model:'ignored-agent-model'}}),result);
  assert.deepEqual(calls.map(call=>call.provider),['anthropic','anthropic','anthropic']);assert.deepEqual(stages,['recommend','plan','judge']);
  await router.run('recommend',{modelProvider:'google'});assert.equal(calls.at(-1).provider,'codex');
});

test('Private chat uses the member connection and never routes a conversation to task execution',async()=>{
  const {router,calls}=setup({getConnection:provider=>provider==='anthropic'?{configured:false}:connection(provider)});
  const messages=[{role:'user',content:'你好'}];
  assert.deepEqual(await router.run('chat',{executionProvider:'openai',agent:{id:'probe',name:'青禾',modelProvider:'google',model:'gemini-selected'},messages}),{content:'done'});
  await assert.rejects(router.run('chat',{agent:{id:'probe',name:'青禾',modelProvider:'anthropic'},messages}),{code:'MODEL_NOT_CONFIGURED'});
  assert.deepEqual(calls.map(call=>[call.provider,call.operation,call.input.agent.model]),[['google','chat','gemini-selected']]);
});

test('Upstream deliverables cross service boundaries without losing versions or provenance',async()=>{
  const {router,calls}=setup({execute:async(provider,_op,input)=>({title:'result',content:provider==='codex'?'42':input.dependencies.metrics.content,version:2,execution:{threadId:provider==='codex'?'codex-thread':null,requestedModel:input.agent.model||null}})});
  const metrics=await router.run('execute',{agent:{modelProvider:'codex',model:'codex-selected'}});
  const input={agent:{modelProvider:'anthropic',model:'claude-selected'},dependencies:{metrics},inputs:[{name:'source.csv',content:'amount\n42'}]};
  const review=await router.run('execute',input);
  assert.equal(review.content,'42');assert.equal(calls[1].input.dependencies.metrics,metrics);assert.equal(metrics.version,2);assert.equal(metrics.execution.provider,'codex');assert.equal(metrics.execution.requestedModel,'codex-selected');assert.equal(metrics.execution.threadId,'codex-thread');assert.equal(review.execution.provider,'anthropic');assert.deepEqual(calls[1].input.inputs,input.inputs);
});

test('An API key without a default model can execute an explicit model but cannot plan or judge',async()=>{
  const {router,calls}=setup({getConnection:provider=>({configured:false,keyConfigured:provider==='google',model:'',label:provider})});
  const result=await router.run('execute',{agent:{modelProvider:'google',model:'gemini-selected'}});assert.equal(result.execution.requestedModel,'gemini-selected');
  await assert.rejects(router.run('execute',{agent:{modelProvider:'google'}}),e=>e.code==='MODEL_NOT_CONFIGURED');
  for(const operation of ['recommend','plan','judge'])await assert.rejects(router.run(operation,{executionProvider:'google',agent:{modelProvider:'google',model:'not-used'}}),e=>e.code==='MODEL_NOT_CONFIGURED');
  await assert.rejects(router.run('execute',{agent:{modelProvider:'anthropic',model:'claude-selected'}}),e=>e.code==='MODEL_NOT_CONFIGURED');assert.equal(calls.length,1);
});

test('A missing or failed service never falls back and does not prevent other agents from completing',async()=>{
  const upstreamError=Object.assign(Error('provider unavailable'),{code:'MODEL_HTTP_ERROR'});
  const {router,calls}=setup({getConnection:provider=>provider==='anthropic'?{configured:false,keyConfigured:false,message:'Claude 缺少 Key'}:connection(provider),execute:async provider=>{if(provider==='google')throw upstreamError;return {content:'done'};}});
  const outputs=await Promise.allSettled([router.run('execute',{agent:{modelProvider:'anthropic'}}),router.run('execute',{agent:{modelProvider:'google'}}),router.run('execute',{agent:{modelProvider:'codex'}})]);
  assert.equal(outputs[0].reason.code,'MODEL_NOT_CONFIGURED');assert.equal(outputs[0].reason.message,'Claude 缺少 Key');assert.equal(outputs[1].reason,upstreamError);assert.equal(outputs[2].status,'fulfilled');assert.deepEqual(calls.map(call=>call.provider),['google','codex']);
});

test('Unknown providers, invalid operations and unsafe model IDs fail before dispatch',async()=>{
  const {router,calls}=setup();
  for(const input of [{agent:{modelProvider:'unknown'}},{executionProvider:'auto'},{executionProvider:42},{agent:{modelProvider:false}}])await assert.rejects(router.run('execute',input),e=>e.code==='INVALID_PROVIDER'&&e.status===400);
  await assert.rejects(router.run('execute',{agent:{modelProvider:'openai',model:'bad model'}}),e=>e.code==='INVALID_MODEL'&&e.status===400);
  await assert.rejects(router.run('unknown',{}),e=>e.code==='UNKNOWN_OPERATION'&&e.status===400);await assert.rejects(router.run('plan',null),e=>e.code==='INVALID_INPUT'&&e.status===400);assert.equal(calls.length,0);
});

test('Queued and running cancellation propagate without leaking a slot or calling another provider',async()=>{
  const runningController=new AbortController(),waitingController=new AbortController();
  const {router,calls}=setup({limit:1,execute:(_provider,_operation,_input,signal)=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('upstream cancelled')),{once:true}))});
  const running=router.run('execute',{agent:{modelProvider:'codex'}},runningController.signal);await tick();
  const waiting=router.run('execute',{agent:{modelProvider:'google'}},waitingController.signal);const assertions=[assert.rejects(running,e=>e.code==='CANCELLED'),assert.rejects(waiting,e=>e.code==='CANCELLED')];
  waitingController.abort();runningController.abort();await Promise.all(assertions);await tick();assert.equal(calls.length,1);assert.equal(calls[0].signal.aborted,true);assert.deepEqual(router.stats(),{active:0,queued:0,limit:1});
  await assert.rejects(router.run('execute',{agent:{modelProvider:'openai'}},waitingController.signal),e=>e.code==='CANCELLED');assert.equal(calls.length,1);
});

test('Router resize and disposal use the same queue for every provider',async()=>{
  const gates=[gate(),gate()];let index=0;const {router,calls}=setup({limit:1,execute:async()=>{await gates[index++].promise;return {content:'done'};}});
  const runs=[router.run('execute',{agent:{modelProvider:'codex'}}),router.run('execute',{agent:{modelProvider:'anthropic'}})];await tick();assert.equal(calls.length,1);router.setLimit(2);await tick();assert.equal(calls.length,2);assert.equal(router.stats().limit,2);
  gates.forEach(item=>item.resolve());await Promise.all(runs);router.dispose();await assert.rejects(router.run('judge',{executionProvider:'google'}),e=>e.code==='CANCELLED');assert.equal(calls.length,2);
});
