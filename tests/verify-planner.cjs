'use strict';
const assert=require('node:assert/strict');
require('../assets/agents/agent-identity.js');
const planner=require('../src/workflow-planner.js');
const gateway=require('../server.cjs');
const fs=require('node:fs'),vm=require('node:vm');
new vm.Script(fs.readFileSync(__dirname+'/../src/workflow-planner.js','utf8'));
const agents=planner.localRecommendation('探索订单数据',[]);
assert.equal(agents.length,3);assert.equal(agents[0].name,'探针');assert.equal(agents[1].functionLabel,'数据清洗');
const plan=planner.localPlan('探索订单数据',[],agents);
assert.equal(plan.tasks.length,5);assert.deepEqual(plan.tasks.find(task=>task.id==='clean').needs,['profile','quality']);
assert.equal(plan.tasks.filter(task=>!task.needs.length).length,2);
assert.equal(plan.stages.find(stage=>stage.id==='inspect').requiresApproval,true);assert.equal(plan.stages.find(stage=>stage.id==='inspect').approved,false);
assert.equal(planner.validatePlan(plan,agents).stages[0].requiresApproval,true);
const invalidGate=JSON.parse(JSON.stringify(plan));invalidGate.stages[0].requiresApproval='true';assert.throws(()=>planner.validatePlan(invalidGate,agents),/检查点/);
const project=planner.makeProject({name:'订单',goal:'探索订单数据',inputs:[{id:'i',name:'data.csv',type:'csv',content:'a,b\n1,2'}],agents,plan,source:'local-demo'});
assert.equal(project.workflow.source,'local-demo');assert.equal(project.workflow.mode,'ready');assert.equal(Object.keys(project.roles).length,3);
const modeled=planner.validateAgents({agents:[{...agents[0],model:'test-codex',modelProvider:'codex'}]});assert.equal(modeled[0].model,'test-codex');assert.equal(modeled[0].modelProvider,'codex');assert.equal(planner.makeProject({name:'模型测试',goal:'总结内容',inputs:[],agents:modeled,plan:planner.localPlan('总结内容',[],modeled),source:'api'}).workflow.agents[0].model,'test-codex');
for(const provider of ['openai','anthropic','google','api']){const recommended=gateway.validateOutput('recommend',{agents:[{...agents[0],model:'selected-model'}]},{availableModels:[{id:'selected-model'}],modelProvider:provider});const team=planner.validateAgents(recommended);const saved=planner.makeProject({name:'连接测试',goal:'整理内容',inputs:[],agents:team,plan:planner.localPlan('整理内容',[],team),source:'api'});assert.equal(saved.workflow.agents[0].modelProvider,provider);assert.equal(saved.workflow.agents[0].model,'selected-model');}
assert.notStrictEqual(project.workflow.agents[0],agents[0]);assert.equal(project.agentFunctions.sieve,'数据清洗');
assert.equal(project.stages[0].requiresApproval,true);
const one=agents.slice(0,1),onePlan=planner.localPlan('探索数据',[],one);assert(onePlan.tasks.every(task=>task.lane===one[0].id));
const generic=planner.localPlan('编写功能说明',[],one);assert.equal(generic.tasks.length,3);
const cyclic=JSON.parse(JSON.stringify(plan));cyclic.tasks[0].needs=['quality'];cyclic.tasks[1].needs=['profile'];assert.throws(()=>planner.validatePlan(cyclic,agents),/循环/);
const missing=JSON.parse(JSON.stringify(plan));missing.tasks[0].needs=['absent'];assert.throws(()=>planner.validatePlan(missing,agents),/不存在/);
const wrongLane=JSON.parse(JSON.stringify(plan));wrongLane.tasks[0].lane='rogue';assert.throws(()=>planner.validatePlan(wrongLane,agents),/无效/);
const lateDependency=JSON.parse(JSON.stringify(plan));lateDependency.tasks[0].needs=['clean'];assert.throws(()=>planner.validatePlan(lateDependency,agents),/后面/);
assert.throws(()=>planner.validateAgents({agents:[agents[0],agents[0]]}),/重复/);
assert.throws(()=>planner.validateAgents({agents:[]}),/数量/);
assert.throws(()=>gateway.validateOutput('judge',{verdict:'pass',summary:'通过',evidence:[],issues:[],nextAction:'',target:'agent'},{}),/依据/);
assert.equal(gateway.validateOutput('execute',{title:'结果',summary:'统计',content:'a,b\n1,2',format:'csv'},{}).format,'csv');
console.log('PASS: planner recommendation, local DAG, deselection, project isolation, invalid graphs and output validation.');
(async()=>{
  let captured;
  const output=await gateway.modelCall('recommend',{goal:'分析'}, {key:'test-secret',base:'https://model.example/v1',model:'test-model'},async(url,request)=>{captured={url:String(url),request};return{ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({agents})}}]})}});
  assert.equal(output.agents.length,3);assert.equal(captured.url,'https://model.example/v1/chat/completions');assert.equal(JSON.parse(captured.request.body).model,'test-model');
  assert.equal(captured.request.headers.Authorization,'Bearer test-secret');
  await assert.rejects(()=>gateway.modelCall('recommend',{}, {key:'',base:'https://model.example/v1',model:'m'}),error=>error.code==='MODEL_NOT_CONFIGURED');
  await assert.rejects(()=>gateway.modelCall('recommend',{}, {key:'x',base:'https://model.example/v1',model:'m'},async()=>({ok:true,json:async()=>({choices:[{message:{content:'invalid'}}]})})),error=>error.code==='INVALID_MODEL_OUTPUT');
  const server=gateway.createServer({config:{key:'',base:'https://model.example/v1',model:'m'}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
  try{
    let response=await fetch(base+'/api/status');assert.equal(response.status,200);assert.deepEqual(await response.json(),{configured:false,model:null});
    response=await fetch(base+'/');assert.equal(response.status,200);assert((await response.text()).includes('<title>Relay</title>'));
    for(const resource of ['/index.html','/DJ%20Board%20-%20%E6%A1%8C%E5%AE%A0%E5%8E%9F%E5%9E%8B.html','/workflow-runtime.js','/desktop-transfer.html','/assets/agents/dot-agents.js','/Agent%20%E7%B4%A0%E6%9D%90/dot-agents.js','/desktop/branding/app.svg']){
      response=await fetch(base+resource);assert.equal(response.status,200,resource);assert(gateway.resolveStaticPath(resource),resource);
    }
    for(const forbidden of ['/assets/../package.json','/assets/%2e%2e/package.json','/assets/agents/..%5c..%5cpackage.json','/assets/agents/.private.json','/assets/agents/%00.png'])assert.equal(gateway.resolveStaticPath(forbidden),null,forbidden);
    for(const privateFile of ['/package.json','/tests/verify-planner.cjs','/desktop/main.cjs','/src/server.cjs']){response=await fetch(base+privateFile);assert.equal(response.status,404,privateFile);}
    response=await fetch(base+'/server.cjs');assert.equal(response.status,404);
    response=await fetch(base+'/api/agent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operation:'recommend',input:{goal:'分析'}})});assert.equal(response.status,503);assert.equal((await response.json()).error.code,'MODEL_NOT_CONFIGURED');
    response=await fetch(base+'/api/agent',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://foreign.example'},body:'{}'});assert.equal(response.status,403);
    response=await fetch(base+'/api/agent',{method:'POST',headers:{'Content-Type':'application/json'},body:'invalid'});assert.equal(response.status,400);
    response=await fetch(base+'/.env');assert.equal(response.status,403);
  }finally{await new Promise(resolve=>server.close(resolve));}
  console.log('PASS: model request adapter, configuration errors, invalid model JSON, loopback HTTP status/static/API and cross-origin rejection.');
})().catch(error=>{console.error(error);process.exitCode=1});
