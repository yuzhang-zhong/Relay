const test = require('node:test');
const assert = require('node:assert/strict');
const {createStore} = require('../src/workflow-people.js');

function project(id, lane='scale', name='寻迹') {
  return {id,name:id,roles:{[lane]:name},workflow:{agents:[{id:lane,name,role:'核算金额',functionLabel:'金额统计'}]}};
}

test('shared names and fixed lane slots do not join independent people or historical messages', () => {
  const a=project('订单'), b=project('报销');
  const content={taskId:'totals',content:'修改简报',at:'2026-11-16T02:00:00Z'};
  a.workflow.agentChats={scale:[content, {...content}]};
  const data={projects:[a,b]},api=createStore(data);
  const first=api.forMember(a,'scale'),second=api.forMember(b,'scale');
  assert.notEqual(first.id,second.id);
  const old=api.messages(first.id);
  assert.equal(old.length,2);
  assert.notEqual(old[0].id,old[1].id);
  assert.deepEqual(old.map(m=>[m.role,m.kind,m.projectId,m.taskId,m.content]),[
    ['user','rework','订单','totals','修改简报'],['user','rework','订单','totals','修改简报']
  ]);
  api.reconcile();
  const restored=JSON.parse(JSON.stringify(data)), next=createStore(restored);
  assert.equal(next.forMember(restored.projects[0],'scale').id,first.id);
  assert.deepEqual(next.messages(first.id),old);
  assert.deepEqual(next.messages(second.id),[]);
});

test('the directory includes EDA and manual agents and honors explicit reuse during creation or later binding', () => {
  const old={id:'sample',roles:{probe:'数据画像'},eda:{generatedNames:{probe:'探针'}}};
  const manual={id:'old-board',roles:{probe:'手工作者'}};
  const data={projects:[old,manual]},api=createStore(data);
  const person=api.forMember(old,'probe'), manualPerson=api.forMember(manual,'probe');
  assert.equal(person.name,'探针');
  assert.notEqual(manualPerson.id,person.id);
  api.append(person.id,{role:'user',content:'明天接着聊'});
  api.setDraft(person.id,'待发');
  const newProject=project('第三个','ink');
  newProject.workflow.agents[0].personId=person.id;
  data.projects.push(newProject);
  assert.equal(api.forMember(newProject,'ink').id,person.id);
  api.append(manualPerson.id,{role:'user',content:'原同事的独立聊天'});
  api.bind(manual,'probe',person.id);
  assert.deepEqual(api.memberships(person.id).map(m=>[m.project.id,m.lane]),[['sample','probe'],['old-board','probe'],['第三个','ink']]);
  assert.deepEqual(api.messages(person.id).map(m=>m.content),['明天接着聊']);
  assert.deepEqual(api.messages(manualPerson.id).map(m=>m.content),['原同事的独立聊天']);
  assert.equal(api.getDraft(api.forMember(manual,'probe').id),'待发');
  assert.equal(api.getDraft(manualPerson.id),'');
  assert.equal(newProject.roles.ink,'寻迹');
});

test('chat updates are durable without mutating tasks, and interrupted sends become retryable on restart', () => {
  const p=project('sales'),data={projects:[p]};
  let snapshot;
  const api=createStore(data,()=>{snapshot=JSON.stringify(data);});
  const person=api.forMember(p,'scale');
  const tasksBefore=JSON.stringify(p.workflow);
  const change=[];
  const stop=api.subscribe(item=>change.push(item.type));
  const user=api.append(person.id,{role:'user',content:'你好'});
  const answer=api.append(person.id,{id:'a',role:'assistant',content:'',replyTo:user.id,status:'pending'});
  api.updateMessage(person.id,answer.id,{content:'你好，要聊什么？',status:'sent'});
  api.append(person.id,{id:'b',role:'assistant',content:'',status:'pending',replyTo:user.id});
  api.setDraft(person.id,'下次想说的话');
  assert.deepEqual(change,['messages','messages','messages','messages']);
  assert.equal(JSON.stringify(p.workflow),tasksBefore);
  stop();
  const restored=JSON.parse(snapshot),next=createStore(restored);
  assert.deepEqual(next.messages(person.id).map(m=>m.status),[undefined,'sent','error']);
  next.updateMessage(person.id,'b',{status:'sent',content:'已补回'});
  assert.equal(next.messages(person.id).length,3);
  assert.equal(next.getDraft(person.id),'下次想说的话');
});

test('profile fields sync explicitly, and rework records are imported exactly once', () => {
  const a=project('一'),b=project('二');
  const data={projects:[a,b]},api=createStore(data),p=api.forMember(a,'scale');
  api.bind(b,'scale',p.id);
  api.updatePerson(p.id,{name:'个人昵称'});
  assert.equal(b.roles.scale,'寻迹');
  a.workflow.agents[0].role='新职责';
  api.syncMember(a,'scale',['role']);
  assert.equal(p.name,'个人昵称');assert.equal(p.role,'新职责');
  const msg=api.append(p.id,{id:'req1',role:'user',kind:'rework',content:'请修改',taskId:'t',projectId:a.id});
  a.workflow.agentChats={scale:[{id:'req1',personMessageId:msg.id,personId:p.id,content:'请修改',taskId:'t'}]};
  api.reconcile();api.reconcile();
  assert.equal(api.messages(p.id).length,1);
  a.workflow.agentChats.scale.push({personMessageId:'req2',personId:p.id,content:'复核口径',taskId:'t'});
  api.reconcile();
  api.append(p.id,{id:'req2',role:'user',kind:'rework',content:'复核口径',affected:['t','summary']});
  assert.equal(api.messages(p.id).length,2);
  assert.deepEqual(api.messages(p.id)[1].affected,['t','summary']);
});

test('failed writes roll back draft, message and profile updates without notifying subscribers', () => {
  const a=project('一'), data={projects:[a]};
  let blocked=false;
  const api=createStore(data,()=>{if(blocked)throw Error('quota');});
  const p=api.forMember(a,'scale'),msg=api.append(p.id,{role:'user',content:'先前消息'});
  const events=[];api.subscribe(event=>events.push(event));
  blocked=true;
  assert.throws(()=>api.setDraft(p.id,'无法保存'),/保存/);
  assert.throws(()=>api.updatePerson(p.id,{name:'修改名字'}),/保存/);
  assert.throws(()=>api.append(p.id,{role:'user',content:'新消息'}),/保存/);
  assert.throws(()=>api.updateMessage(p.id,msg.id,{content:'变化'}),/保存/);
  assert.equal(api.draft(p.id),'');
  assert.equal(p.name,'寻迹');
  assert.deepEqual(api.messages(p.id).map(m=>m.content),['先前消息']);
  assert.deepEqual(events,[]);
});
