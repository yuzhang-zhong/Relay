'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {validateOutput,prompt}=require('../server.cjs');
const member=(id,name,modelProvider,model='')=>({id,name,functionLabel:'资料整理',role:'整理资料并给出证据',personality:'steady',modelProvider,model});
const directory={modelProvider:'codex',availableProviders:[{provider:'codex',defaultModel:''},{provider:'anthropic',defaultModel:'claude-default'},{provider:'google',defaultModel:'gemini-default'},{provider:'openai',defaultModel:''}],availableModels:[{provider:'codex',id:'shared-model',description:'本地执行'},{provider:'anthropic',id:'shared-model',description:'审查推理'},{provider:'google',id:'gemini-selected',description:'文本整理'},{provider:'openai',id:'openai-selected'}]};
const recommend=(agents,input=directory)=>validateOutput('recommend',{agents},input).agents;
test('Mixed recommendations preserve distinct provider-model pairs, including identical IDs',()=>{
  const agents=recommend([member('probe','Scout','codex','shared-model'),member('sieve','Audit','anthropic','shared-model'),member('ink','Brief','google','gemini-selected')]);
  assert.deepEqual(agents.map(agent=>[agent.modelProvider,agent.model]),[['codex','shared-model'],['anthropic','shared-model'],['google','gemini-selected']]);
  assert.equal(agents.every(agent=>!Object.hasOwn(agent,'appearance')&&!Object.hasOwn(agent,'selected')),true);
});
test('A valid model ID cannot be borrowed from another provider, and unavailable services are rejected',()=>{
  for(const [provider,model] of [['google','shared-model'],['anthropic','gemini-selected'],['openai','shared-model'],['api','shared-model'],['unknown','shared-model']])assert.throws(()=>recommend([member('probe','Scout',provider,model)]),error=>error.code==='INVALID_MODEL_OUTPUT');
  const noConnection={...directory,availableProviders:directory.availableProviders.filter(item=>item.provider!=='google')};
  assert.throws(()=>recommend([member('probe','Scout','google','gemini-selected')],noConnection),/服务/);
  const disconnected={...directory,availableProviders:[{provider:'google',defaultModel:'gemini-selected',configured:false}]};
  assert.throws(()=>recommend([member('probe','Scout','google','gemini-selected')],disconnected),/服务/);
});
test('Following a default requires an available provider and a nonempty default except for Codex',()=>{
  const agents=recommend([member('probe','Scout','codex'),member('sieve','Audit','anthropic'),member('ink','Brief','google')]);assert.equal(agents.every(agent=>agent.model===''),true);
  assert.throws(()=>recommend([member('probe','Scout','openai')]),/默认模型/);
  assert.throws(()=>recommend([member('probe','Scout','codex')],{...directory,availableProviders:[]}),/服务/);
  assert.throws(()=>recommend([member('probe','Scout','anthropic')],{...directory,availableProviders:[{provider:'anthropic',defaultModel:'invalid model'}]}),/服务/);
});
test('Missing modelProvider inherits the input provider in mixed mode without weakening pair validation',()=>{
  const [agent]=recommend([member('probe','Scout',undefined,'shared-model')]);assert.equal(agent.modelProvider,'codex');
  assert.throws(()=>recommend([member('probe','Scout',undefined,'gemini-selected')]),/名单/);
  assert.throws(()=>recommend([member('probe','Scout',undefined,'shared-model')],{...directory,modelProvider:undefined}),/服务/);
});
test('Legacy single-provider recommendations keep the existing model and provider semantics',()=>{
  for(const provider of ['codex','openai','anthropic','google','api']){
    const [agent]=recommend([member('probe','Scout',undefined,'selected')],{modelProvider:provider,availableModels:[{id:'selected'}]});assert.equal(agent.modelProvider,provider);assert.equal(agent.model,'selected');
    assert.equal(recommend([member('probe','Scout',undefined,'')],{modelProvider:provider,availableModels:[]})[0].modelProvider,provider);
  }
  assert.equal(recommend([member('probe','Scout',undefined,'legacy')],{availableModels:['legacy']})[0].modelProvider,'');
  assert.equal(recommend([member('probe','Scout',undefined,'')],{})[0].model,'');
  assert.throws(()=>recommend([member('probe','Scout',undefined,'invented')],{availableModels:[]}),/名单/);
  assert.throws(()=>recommend([member('probe','Scout','google','selected')],{modelProvider:'codex',availableModels:['selected']}),/服务/);
});
test('Recommendation prompt describes provider pairs and preserves the single-provider fallback',()=>{
  const text=prompt('recommend');for(const expected of ['"modelProvider"','availableProviders','{provider,id,description}','同名模型','没有 availableProviders'])assert.ok(text.includes(expected));
});
