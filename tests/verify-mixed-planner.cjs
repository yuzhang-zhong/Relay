'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const planner=require('../src/workflow-planner.js');
const fixture={provider:'codex',defaultModel:'',models:[{id:'codex-fixture'}],providers:[
 {provider:'codex',label:'Codex',configured:true,defaultModel:'',models:[{id:'codex-fixture'}]},
 {provider:'anthropic',label:'Claude',configured:true,defaultModel:'claude-fixture',models:[{id:'claude-fixture'}]},
 {provider:'google',label:'Gemini',configured:true,defaultModel:'',models:[{id:'gemini-fixture'}]},
 {provider:'openai',label:'OpenAI',configured:false,defaultModel:'',models:[]}
]};
function team(){return planner.validateAgents({agents:[
 {id:'probe',name:'Radar',role:'识别输入',functionLabel:'资料整理',modelProvider:'codex',model:'',personality:'curious'},
 {id:'sieve',name:'Filter',role:'复核输入',functionLabel:'质量检查',modelProvider:'anthropic',model:'claude-fixture',personality:'careful'},
 {id:'scale',name:'Metric',role:'统计输入',functionLabel:'统计分析',modelProvider:'google',model:'gemini-fixture',personality:'steady'}
]});}
test('catalog keeps provider identity, excludes unconfigured services, supports legacy catalog',()=>{
 const catalog=planner.normalizeCatalog(fixture);assert.deepEqual(catalog.providers.map(p=>p.provider),['codex','anthropic','google']);
 assert.deepEqual(catalog.models.map(m=>m.provider),['codex','anthropic','google']);
 const old=planner.normalizeCatalog({provider:'openai',models:[{id:'gpt-fixture'}],defaultModel:'gpt-fixture'});assert.equal(old.providers[0].provider,'openai');assert.equal(old.models[0].provider,'openai');
 const legacy=planner.normalizeCatalog({}, {configured:true,model:'legacy-fixture'});assert.equal(legacy.provider,'api');assert.equal(legacy.models[0].id,'legacy-fixture');assert.equal(legacy.models[0].provider,'api');
});
test('mixed team retains assignments and planning provider through project creation',()=>{
 const agents=team(),catalog=planner.normalizeCatalog(fixture);planner.validateAgentModels(agents,catalog);
 const plan=planner.validatePlan({stages:[{id:'work',name:'执行'}],tasks:agents.map((a,i)=>({id:'t'+i,title:'处理输入',lane:a.id,stage:'work',needs:[],instruction:'整理输入内容',deliverableType:'markdown'}))},agents);
 const project=planner.makeProject({name:'混合团队',goal:'整理输入',inputs:[],agents,plan,source:'api',executionProvider:'codex'});
 assert.equal(project.workflow.executionProvider,'codex');assert.deepEqual(project.workflow.agents.map(a=>a.modelProvider),['codex','anthropic','google']);assert.equal(project.tasks.filter(t=>!t.needs.length).length,3);
});
test('foreign model and missing API default are rejected; Codex can use CLI default',()=>{
 const agents=team(),catalog=planner.normalizeCatalog(fixture);agents[2].model='';assert.throws(()=>planner.validateAgentModels(agents,catalog),/请选择|选择/);
 agents[2].model='claude-fixture';assert.throws(()=>planner.validateAgentModels(agents,catalog),/不属于/);
 agents[2].model='gemini-fixture';assert.doesNotThrow(()=>planner.validateAgentModels(agents,catalog));
 assert.throws(()=>planner.validateAgents({agents:[{...agents[0],modelProvider:'unknown'}]}),/服务/);
 assert.doesNotThrow(()=>planner.validateAgents({agents:[{...agents[0],model:'a'.repeat(100)}]}));assert.throws(()=>planner.validateAgents({agents:[{...agents[0],model:'a'.repeat(101)}]}),/模型标识/);
});
test('catalog failure retains only the saved default as selectable fallback',()=>{
 const catalog=planner.normalizeCatalog({provider:'anthropic',providers:[{provider:'anthropic',label:'Claude',configured:true,defaultModel:'saved-fixture',models:[],error:'目录不可用'}]});
 assert.equal(catalog.models[0].id,'saved-fixture');assert.equal(catalog.models[0].provider,'anthropic');assert.equal(catalog.providers[0].error,'目录不可用');
});
