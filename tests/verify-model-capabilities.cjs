'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createApiProvider,chatModelSupported}=require('../desktop/api-provider.cjs');
test('Official chat catalog excludes Responses-only models including snapshots; custom endpoints keep their own capabilities',async()=>{
  for(const provider of ['openai','api']){
    const adapter=createApiProvider({getConfig:()=>({key:'fixture',base:'https://api.openai.com/v1',model:'gpt-4.1-mini'}),prompt:()=>'',validateOutput:(_,value)=>value,fetchImpl:async()=>Response.json({data:[{id:'gpt-4.1-mini'},{id:'gpt-5.5-pro-2026-04-23'},{id:'o3-pro'},{id:'gpt-5.2-codex'}]})});
    assert.deepEqual((await adapter.models(provider)).models.map(item=>item.id),['gpt-4.1-mini']);
  }
  assert.equal(chatModelSupported('codex','https://api.openai.com/v1','gpt-5.2-codex'),true);
  assert.equal(chatModelSupported('api','https://custom.example/v1','gpt-5.5-pro'),true);
});
test('A hand-entered or default Responses-only model is rejected before a request is sent',async()=>{
  let calls=0;const adapter=createApiProvider({getConfig:()=>({key:'fixture',base:'https://api.openai.com/v1',model:'gpt-5.5-pro'}),prompt:()=>'',validateOutput:(_,value)=>value,fetchImpl:async()=>{calls++;throw Error('must not send');}});
  await assert.rejects(adapter.check('openai'),e=>e.code==='MODEL_ENDPOINT_UNSUPPORTED');
  await assert.rejects(adapter.run('execute',{agent:{modelProvider:'openai',model:'gpt-5.2-codex'}},undefined,'openai'),e=>e.code==='MODEL_ENDPOINT_UNSUPPORTED');
  assert.equal(calls,0);
});
test('Official compatible requests use max_completion_tokens; third party requests retain max_tokens',async()=>{
  for(const official of [true,false]){let body;const adapter=createApiProvider({getConfig:()=>({key:'fixture',base:official?'https://api.openai.com/v1':'https://custom.example/v1',model:'o3-mini'}),prompt:()=>'',validateOutput:(_,value)=>value,fetchImpl:async(_,request)=>{body=JSON.parse(request.body);return Response.json({choices:[{message:{content:'OK'}}]});}});await adapter.check('api');assert.equal(!!body.max_completion_tokens,official);assert.equal(!!body.max_tokens,!official);assert.equal(body.store,official?false:undefined);}
});
