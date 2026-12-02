'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
function harness(){
  let patrolOptions,sequence=0;const timers=new Map(),frames=new Map(),calls=[];
  const token={dataset:{},style:{setProperty(name,value){this[name]=value;}},classList:{contains(){return false;}}};
  const project={id:'one',roles:{probe:'Radar'},tasks:[{id:'profile',lane:'probe',state:'done'}],workflow:{mode:'done'}};
  const ctx={activeProject:project,tokens:new Map([['probe',token]]),cards:new Map(),board:{},get:()=>({replaceChildren(){}}),reduced:{matches:false},agentMotionPaused:false,document:{hidden:false},
    setTimeout(fn){timers.set(++sequence,fn);return sequence;},clearTimeout(id){timers.delete(id);},requestAnimationFrame(fn){frames.set(++sequence,fn);return sequence;},cancelAnimationFrame(id){frames.delete(id);},
    DJRuntime:{create(){return{retry(id,reason){calls.push(['retry',id,reason]);return true;},start(){calls.push(['start']);},pause(){calls.push(['pause']);},destroy(){calls.push(['destroy']);}};}},
    DJPatrol:{create(options){patrolOptions=options;return{setReducedMotion(value){calls.push(['quiet',value]);},destroy(){calls.push(['patrol-destroy']);}};}},DJExecution:{refresh(){calls.push(['refresh']);},close(){calls.push(['close']);}}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/workflow-bridge.js'),'utf8'),ctx);ctx.DJWorkflow.attach(project);
  return {ctx,project,token,timers,frames,calls,patrol:()=>patrolOptions};
}
test('judge encounter triggers a temporary paired reaction without changing the task',()=>{
  const h=harness(),before=JSON.stringify(h.project.tasks);h.patrol().onEvent({type:'judge-encounter',taskId:'profile',lane:'probe',side:-1});
  assert.equal(h.token.dataset.judgeReaction,'startled');assert.equal(h.token.style['--judge-look'],'-2.5px');assert.equal(JSON.stringify(h.project.tasks),before);
  [...h.timers.values()][0]();assert.equal(h.token.dataset.judgeReaction,undefined);
});
test('profile updates are project-scoped, feed the executor and leave historical versions intact',async()=>{
  const {ctx,project}=harness();
  Object.assign(ctx,{AbortController,render(){},persistWorkspace(){},idFor:()=> 'event-1',updateSelection(){},
    DotAgentIdentity:{genericRoles:{probe:'调研'},functionLabel:()=> '资料调研'}});
  const result={taskId:'profile',version:1,source:'api',content:'原文',inputVersions:{}};
  project.roles.sieve='Aria';
  project.stages=[{id:'s',name:'阶段',approved:false}];project.placements={};
  Object.assign(project.tasks[0],{title:'已有结果',stage:'s',needs:[]});
  Object.assign(project.workflow,{versions:{profile:[result]},results:{profile:result}});
  const baseline=JSON.stringify(result);
  const update=changes=>ctx.DJWorkflow.updateAgentProfile(project,'probe',changes);
  assert.throws(()=>ctx.DJWorkflow.updateAgentProfile({...project},'probe',{name:'A'}),/当前项目/);
  assert.throws(()=>update({name:' aRiA '}),/重复/);
  assert.throws(()=>update({role:' '}),/职责/);
  assert.throws(()=>update({functionLabel:'X'}),/汉字/);
  project.tasks[0].state='doing';
  assert.throws(()=>update({name:'A'}),/完成当前任务/);
  project.tasks[0].state='done';
  const member=update({name:' 核对员 ',role:'检查订单金额',functionLabel:'金额复核'});
  assert.equal(member.name,project.roles.probe);assert.equal(member.functionLabel,project.agentFunctions.probe);
  assert.equal(project.workflow.resultAuthors['profile-v1'],'Radar');
  update({name:'新核对员'});
  assert.equal(project.workflow.resultAuthors['profile-v1'],'Radar');assert.equal(JSON.stringify(result),baseline);
  let opened;
  ctx.DJPeople={forMember:(memberProject,lane)=>({id:memberProject.id+'-'+lane})};
  ctx.DJPersonChat={open(options){opened=options;}};
  for(const lane of ['sieve','probe']){
    ctx.DJWorkflow.openAgent(lane);
    assert.equal(opened.lane,lane);assert.equal(opened.project,project);assert.equal(opened.personId,project.id+'-'+lane);
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/workflow-runtime.js'),'utf8'),ctx);
  project.tasks.push({id:'next',title:'新任务',stage:'s',lane:'probe',needs:['profile'],state:'todo'});
  project.workflow.mode='ready';
  let input;const rt=ctx.DJRuntime.create({project,execute:async data=>{input=data;return{summary:'已核对',content:'已核对'};}});
  rt.start();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(input.agent.id,'probe');assert.equal(input.agent.role,'检查订单金额');
  assert.equal(input.agent.name,'新核对员');assert.equal(input.agent.functionLabel,'金额复核');
  assert.equal(input.dependencies.profile.version,1);assert.equal(input.dependencies.profile.content,'原文');rt.destroy();
});
test('motion pause and project teardown clean the encounter; stale judge events cannot touch another project',()=>{
  const h=harness();h.ctx.agentMotionPaused=true;h.patrol().onEvent({type:'judge-encounter',taskId:'profile',lane:'probe'});assert.equal(h.token.dataset.judgeReduced,'true');
  h.ctx.DJWorkflow.detach();assert.equal(h.token.dataset.judgeReaction,undefined);assert.equal(h.timers.size,0);assert.equal(h.frames.size,0);
  const previous=h.patrol();h.ctx.activeProject={...h.project,id:'two',workflow:{mode:'done'}};h.ctx.DJWorkflow.attach(h.ctx.activeProject);
  previous.onEvent({type:'judge-encounter',taskId:'profile',lane:'probe'});assert.equal(h.token.dataset.judgeReaction,undefined);assert.equal(previous.onRework('profile','old result'),false);
});
test('judge rework starts execution but respects a user-paused project',()=>{
  const h=harness();assert.equal(h.patrol().onRework('profile','missing field'),true);assert.ok(h.calls.some(item=>item[0]==='start'));
  h.calls.length=0;h.project.workflow.mode='paused';h.patrol().onRework('profile','retry later');assert.ok(h.calls.some(item=>item[0]==='retry'));assert.equal(h.calls.some(item=>item[0]==='start'),false);
});

test('board handoffs distinguish available inputs, dispatched inputs and pinned historical sources',()=>{
  const {ctx,project}=harness();
  function element(tag,cls,text){
    return {tag,cls,textContent:text,children:[],events:{},attributes:{},dataset:{},
      append(...children){this.children.push(...children);},
      replaceChildren(...children){this.children=children;},
      setAttribute(key,value){this.attributes[key]=value;},
      addEventListener(key,fn){this.events[key]=fn;},
      remove(){this.removed=true;}};
  }
  ctx.element=element;ctx.button=(cls,text)=>element('button',cls,text);ctx.icon=name=>element('svg',name);
  ctx.RelayPanels={open(panel){panel.open=true;},close(panel){panel.open=false;}};
  ctx.document.body=element('body');
  let opened;ctx.DJExecution.open=options=>{opened=options;};
  ctx.DJWorkflow.getPatrol().sync=()=>{};
  project.roles.ink='Brief';
  const source=project.tasks[0],consumer={id:'brief',title:'销售简报',lane:'ink',needs:['profile'],state:'blocked'};
  source.title='订单画像';project.tasks.push(consumer);
  const old={version:1,summary:'旧摘要'},latest={version:2,summary:'新摘要'};
  Object.assign(project.workflow,{results:{profile:latest},versions:{profile:[old,latest]},events:[]});
  const card={node:element('div')};ctx.cards.set('brief',card);
  const paint=()=>ctx.DJWorkflow.paint();
  paint();
  assert.equal(card.handoffCount.textContent,'1');
  assert.match(card.handoff.attributes['aria-label'],/Radar.*待接收 v2/);
  consumer.startedAt='now';consumer.state='doing';
  project.workflow.events.push({type:'task-started',taskId:'brief',startedAt:'now',inputVersions:{profile:1}});
  paint();assert.match(card.handoff.attributes['aria-label'],/已收到.*v1/);
  project.workflow.results.brief={version:1,inputVersions:{profile:1}};consumer.state='done';
  paint();assert.match(card.handoff.attributes['aria-label'],/已引用.*v1/);
  card.handoff.events.click();
  const dialog=ctx.document.body.children[0],row=dialog.children[2].children[0];
  assert.equal(row.children[2].textContent,'旧摘要');row.children[3].events.click();
  assert.equal(opened.taskId,'profile');assert.equal(opened.version,1);assert.equal(opened.revealArtifact,true);
  assert.equal(opened.parent,dialog);assert.equal(dialog.open,true);
  project.workflow.versions.profile=[latest];card.handoff.events.click();
  assert.match(dialog.children[2].children[0].children[0].textContent,/已不可用/);
  assert.equal(dialog.children[2].children[0].children.length,2);
  delete project.workflow.results.brief.inputVersions;paint();
  assert.match(card.handoff.attributes['aria-label'],/版本未记录/);
  delete project.workflow.results.brief;delete project.workflow.results.profile;consumer.state='todo';
  paint();assert.equal(card.handoff,null);
});
