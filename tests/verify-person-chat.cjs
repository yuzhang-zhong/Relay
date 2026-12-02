const assert = require('node:assert/strict');
const {test} = require('node:test');
const {createStore} = require('../src/workflow-people.js');
const {chatRequest} = require('../server.cjs');
const {taskRequest, resolveTarget, chatHistory, reply, submitRework} = require('../src/workflow-person-chat.js');
require('../src/workflow-runtime.js');
require('../src/workflow-execution.js');

function project(id) {
  const task = (id,title,lane,needs=[]) => ({id,title,lane,needs,state:'todo',stage:'one'});
  return {id,name:id,roles:{probe:'阿岚',sieve:'小舟'},placements:{},stages:[{id:'one',name:'整理'}],
    tasks:[task('a','检查订单','probe'),task('b','写简报','sieve',['a']),task('c','核对库存','sieve')],
    workflow:{source:'local-demo',goal:'复盘',inputs:[],agents:[],results:{},mode:'ready'}};
}
function deferred() {
  let resolve;
  return {promise:new Promise(ok=>{resolve=ok;}),resolve};
}
const ok = content => ({ok:true,json:async()=>({source:'api',output:{content}})});

test('only direct edit imperatives enter the confirmation flow', () => {
  const titles=['检查数据质量','整理订单复盘简报'];
  for(const text of ['请把简报改成表格','帮我重跑这个任务','修改检查数据质量任务，补上规则',
    '请在金额统计末尾新增渠道表','给金额报告补充明细','现在直接重跑一次','把报告按类别改为三组',
    '请重新整理订单复盘简报','检查数据质量改一下','返工','把该报告中的任务标题修改一下',
    '麻烦把订单简报缩短到一页','能帮我把这份报告改成表格吗？','可不可以帮我重新跑一次检查数据质量？',
    '请修改简报，写明哪些订单有重复']) {
    assert.equal(taskRequest(text,titles),true,text);
  }
  for(const text of ['解释昨天重跑任务的原因','帮我分析这次修改任务的影响','报告中为什么提到重跑',
    '如果重跑简报，会动哪些任务','把这句话改成英文','我们讨论一下修改检查数据质量',
    '整理订单复盘简报昨天重跑过','请不要重跑这项任务','先别重跑简报','修改检查数据质量是什么意思？',
    '我上次重写任务时花了两天','帮我想想如何修改报告','请解释上次重跑任务的原因','请给我讲讲昨天重跑任务的经过',
    '重跑任务是什么意思','修改报告需要多久','修改报告时要注意什么','能帮我解释修改报告会动哪些任务吗？']) {
    assert.equal(taskRequest(text,titles),false,text);
  }
});

test('the selected target follows named projects and unique tasks and leaves ambiguity for the user',()=>{
  const a={id:'a',name:'订单复盘'},b={id:'b',name:'售后跟进'};
  const tasksFor=p=>p===a?[{id:'1',title:'金额拆分'},{id:'2',title:'订单简报'}]:
    [{id:'1',title:'分析投诉'},{id:'2',title:'订单简报'}];
  const choose=(text,origin,task,manualProject,manualTask)=>resolveTarget([a,b],tasksFor,text,origin,task,manualProject,manualTask);
  assert.deepEqual(choose('重跑任务'),{});
  assert.deepEqual(choose('重跑订单简报'),{});
  assert.deepEqual(choose('请重跑售后跟进的订单简报','a','1'),{project:b,task:tasksFor(b)[1]});
  assert.deepEqual(choose('重跑分析投诉','a','2'),{project:b,task:tasksFor(b)[0]});
  assert.deepEqual(choose('重跑这项任务','a','2'),{project:a,task:tasksFor(a)[1]});
  assert.deepEqual(choose('重跑订单复盘和售后跟进的订单简报','a'),{});
  assert.deepEqual(choose('重跑订单复盘的简报',null,null,'b','1'),{project:b,task:tasksFor(b)[0]});
  assert.deepEqual(choose('重跑任务',null,null,'b'),{project:b,task:undefined});
});

test('request history contains only the person’s recent chat through the original user turn',()=>{
  const messages=Array.from({length:43},(_,i)=>({id:String(i),kind:'chat',role:'user',content:'消息'+i}));
  messages.push({kind:'rework',role:'user',content:'按订单号去重',projectName:'订单复盘',taskTitle:'清洗',impact:{lines:[['将重跑','清洗、简报']]}},
    {kind:'rework',role:'user',content:'未提交的修改',status:'error'},
    {kind:'chat',role:'assistant',status:'error',content:'旧错误'},
    {id:'target',kind:'chat',role:'user',content:'a'.repeat(12001)},
    {id:'later',kind:'chat',role:'user',content:'之后的话'});
  const result=chatHistory(messages,'target');
  assert.equal(result.length,40);
  assert.equal(result[0].content,'消息5');
  assert.equal(result.at(-1).content.length,12000);
  assert.match(result.at(-2).content,/此前提交的任务修改 · 订单复盘 · 清洗.*按订单号去重.*将重跑 清洗、简报/s);
  assert.ok(!JSON.stringify(result).includes('未提交的修改'));
  assert.deepEqual(chatRequest({agent:{id:'1',name:'阿岚'},messages:result}).turns,result);
});

test('async replies stay with their recipient while another person replies; retry updates the same row', async t=>{
  const a=project('订单复盘'),b=project('售后跟进');
  const workspace={projects:[a,b]},store=createStore(workspace);
  const ann=store.forMember(a,'probe'),bea=store.forMember(b,'probe');
  t.mock.method(globalThis,'fetch');
  globalThis.DJPeople=store;
  const originalTasks=JSON.stringify(workspace.projects.map(p=>p.workflow));
  const waits=[];
  globalThis.fetch.mock.mockImplementation(async (url,options)=>{
    assert.equal(url,'/api/agent');
    assert.ok(options.signal instanceof AbortSignal);
    const {operation,input}=JSON.parse(options.body);
    assert.equal(operation,'chat');
    const wait=deferred();waits.push({input:chatRequest(input),id:input.agent.id,wait});return wait.promise;
  });
  const ask=(id,content)=>store.append(id,{kind:'chat',role:'user',content}).id;
  const originalId=ask(ann.id,'接着讲上次的事'),otherId=ask(bea.id,'你好');
  const first=reply(ann.id,originalId);
  assert.equal(store.messages(ann.id).at(-1).status,'pending');
  const same=reply(ann.id,originalId),second=reply(bea.id,otherId);
  await same;assert.equal(waits.length,2);assert.deepEqual(waits.map(c=>c.id),[ann.id,bea.id]);
  waits[1].wait.resolve(ok('小舟这里'));await second;
  waits[0].wait.resolve({ok:false,json:async()=>({error:{message:'服务暂不可用'}})});await first;
  const failed=store.messages(ann.id).at(-1);
  assert.equal(failed.status,'error');assert.equal(failed.replyTo,originalId);
  const retry=reply(ann.id,originalId,failed.id);
  assert.deepEqual(waits[2].input,waits[0].input);
  waits[2].wait.resolve(ok('我们说到退款'));await retry;
  await reply(ann.id,originalId);
  assert.equal(waits.length,3);
  assert.deepEqual(store.messages(ann.id).map(m=>m.content),['接着讲上次的事','我们说到退款']);
  assert.deepEqual(store.messages(bea.id).map(m=>m.content),['你好','小舟这里']);
  assert.equal(JSON.stringify(workspace.projects.map(p=>p.workflow)),originalTasks);
});

test('a timeout and a reload allow retrying an interrupted reply without duplicating the user message', async t=>{
  const workspace={projects:[project('历史项目')]};
  let store=globalThis.DJPeople=createStore(workspace);
  const who=store.list()[0].id,user=store.append(who,{role:'user',content:'还在吗'});
  t.mock.method(globalThis,'fetch',async()=>{throw new DOMException('timeout','TimeoutError');});
  await reply(who,user.id);const response=store.messages(who)[1];
  assert.match(response.error,/超时/);
  store.updateMessage(who,response.id,{status:'pending'});
  store=globalThis.DJPeople=createStore(JSON.parse(JSON.stringify(workspace)));
  assert.equal(store.messages(who)[1].status,'error');
  globalThis.fetch.mock.mockImplementation(async()=>ok('在'));
  await reply(who,user.id,response.id);
  assert.deepEqual(store.messages(who).map(m=>m.content),['还在吗','在']);
});

test('only the confirmed active member’s real task changes versions; storage failure never starts a run',async()=>{
  const p=project('一'),foreign=project('二'),workspace={projects:[p,foreign]};
  let storageFull=false;
  const store=globalThis.DJPeople=createStore(workspace,()=>{if(storageFull)throw Error('quota');});
  const person=store.forMember(p,'probe');
  const runtime=globalThis.DJRuntime.create({project:p,execute:async ({task})=>({
    title:task.title,content:task.title,summary:task.title,format:'text',source:'local-demo'
  })});
  globalThis.DJWorkflow={getRuntime:()=>runtime};
  runtime.start();await new Promise(resolve=>setImmediate(resolve));
  const versions=()=>Object.fromEntries(Object.entries(p.workflow.results).map(([id,r])=>[id,r.version]));
  const before={a:1,b:1,c:1};assert.deepEqual(versions(),before);
  const target={project:p,task:p.tasks[0]};
  storageFull=true;
  assert.throws(()=>submitRework(person.id,target,'补充明细'),/保存/);
  assert.deepEqual(versions(),before);assert.equal(p.workflow.agentChats?.probe,undefined);
  assert.equal(store.messages(person.id).length,0);
  storageFull=false;
  assert.throws(()=>submitRework(person.id,{project:foreign,task:foreign.tasks[0]},'补充明细'),/重新选择/);
  assert.throws(()=>submitRework(person.id,{project:p,task:p.tasks[1]},'改写简报'),/重新选择/);
  assert.throws(()=>submitRework(person.id,{project:p,task:{...p.tasks[0]}},'补充明细'),/重新选择/);
  assert.deepEqual(versions(),before);
  submitRework(person.id,target,'请修改检查订单任务');
  await new Promise(resolve=>setImmediate(resolve));store.reconcile();
  assert.deepEqual(versions(),{a:2,b:2,c:1});
  assert.equal(store.messages(person.id).length,1);
  const request=store.messages(person.id)[0];
  assert.deepEqual(request.impact.lines,[['将重跑','检查订单、写简报']]);
  assert.equal(request.id,p.workflow.agentChats.probe[0].personMessageId);
  runtime.destroy();
});
