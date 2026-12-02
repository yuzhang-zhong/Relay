'use strict';

const {actions} = require('./drawers.cjs');

module.exports = async function profiles(harness) {
  const {click,panel} = actions(harness);
  const {run,send,wait,sleep,capture,assert} = harness;
  const chat = '.wf-person-chat', taskPanel = '.wf-task-panel', profile = '.wf-agent-profile';
  const name = '南舟', label = '订单稽核', role = '核查重复订单与缺失金额，保留处理依据。';
  const draft = '请修改检查数据质量任务，把缺失金额单独列出来。';
  const close = '#relay-panel-close';
  const back = '#relay-panel-back';
  const field = key => profile+'[open] [name="' + key + '"]';
  const edit = profile+'[open] [data-profile-edit]';
  const read = (selector,prop) => run('document.querySelector('+JSON.stringify(selector)+').' + prop);
  async function fill(selector,value) {
    await click(selector);
    await run('document.querySelector('+JSON.stringify(selector)+').select()');
    await send('Input.insertText',{text:value});
    assert.equal(await read(selector,'value'),value);
  }
  // Use the same slot IDs in another isolated workflow to catch cross-project mutations.
  await run('('+function(){
    const project=activeProject,{goal,inputs,agents}=project.workflow;
    const unassigned={...agents[0],id:'ink',name:'知行',role:'整理交付文件',functionLabel:'资料整理'};
    const peer=DJPlanner.makeProject({name:'交接对照项目',goal,inputs,agents:[...agents,unassigned],plan:DJPlanner.localPlan(goal,inputs,agents),source:'local-demo'});
    workspace.projects.push(peer);
    persistWorkspace();
    renderProjects();
  }.toString()+')()');
  const snapshots = () => run('('+function() {
    const identity = agent => [agent.id,agent.name,agent.functionLabel,agent.role];
    const peer = workspace.projects.find(project=>project.name==='交接对照项目');
    return {
      others:activeProject.workflow.agents.filter(agent=>agent.id!=='sieve').map(identity),
      peer:peer.workflow.agents.map(identity),
      versions:Object.fromEntries(Object.entries(activeProject.workflow.results).map(([key,item])=>[key,item.version]))
    };
  }.toString()+')()');
  const before = await snapshots();
  const original = await run("activeProject.workflow.agents.find(agent=>agent.id==='sieve').name");
  const memberButton = '.pet-token[data-pet="sieve"]';
  await click(memberButton);
  await panel(chat);
  const composer = chat+'[open] .person-chat-input';
  await fill(composer,draft);
  await click(chat+'[open] .wf-profile-link');
  await panel(profile);
  await click(profile+'[open] [data-profile-task="clean"]');
  await panel(taskPanel);
  assert.ok((await read(taskPanel+'[open]','dataset.task')).endsWith('/clean'));
  await click(back);
  await panel(profile);
  await click(edit);
  assert.equal(await read(field('name'),'value'),original);
  await fill(field('name'),'临时改名');
  await click(profile+'[open] [data-profile-cancel]');
  await click(edit);
  assert.equal(await read(field('name'),'value'),original);
  await fill(field('name'),before.others[0][1]);
  await click(profile+'[open] [type="submit"]');
  assert.match(await read(profile+'[open] [role="alert"]','innerText'),/重复/);
  await fill(field('name'),name);
  await fill(field('functionLabel'),label);
  await fill(field('role'),role);
  await capture('成员资料-编辑');
  await click(profile+'[open] [type="submit"]');
  await panel(profile);
  assert.equal(await read(profile+'[open] .wf-profile-name','textContent'),name);
  assert.equal(await read(profile+'[open] .wf-profile-function','textContent'),label);
  assert.equal(await read(profile+'[open] .wf-profile-role','textContent'),role);
  await capture('成员资料-管理');
  await click(back);
  await panel(chat);
  assert.equal(await read(composer,'value'),draft);
  assert.ok((await read(chat+'[open] .wf-profile-link','innerText')).includes(name));
  assert.equal(await run("lanes.get('sieve').label.querySelector('.agent-codename').textContent"),name);
  assert.equal(await run("lanes.get('sieve').label.querySelector('.agent-function').textContent"),label);
  assert.match(await read(chat+'[open] .person-impact','innerText'),/检查数据质量/);
  await capture('成员私信-已改名');
  assert.equal(await read(chat+'[open] .person-bubble','textContent'),'请复核重复记录');
  assert.deepEqual(await snapshots(),before);
  await click(close);
  await click('.task[data-task="findings"] .workflow-handoff-link');
  await panel('.workflow-handoff-dialog');
  const originalAuthors = await read('.workflow-handoff-dialog[open] .workflow-handoff-list','innerText');
  assert.ok(originalAuthors.includes(original) && !originalAuthors.includes(name),'已有交接保留当时署名');
  await click(close);
  await send('Page.reload');
  await sleep(400);
  await wait("typeof activeProject!=='undefined'&&activeProject?.name==='订单数据复盘'&&typeof lanes!=='undefined'&&lanes.has('sieve')");
  await click(memberButton);
  await panel(chat);
  await click(chat+'[open] .wf-profile-link');
  await panel(profile);
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
  await panel(profile);
  const fits = await run("(()=>{const pane=document.querySelector('.wf-agent-profile[open]'); return pane.scrollWidth<=pane.clientWidth+1})()");
  assert.ok(fits,'窄屏资料页不应横向溢出');
  await capture('成员资料-窄窗口');
  await send('Emulation.clearDeviceMetricsOverride');
  await sleep(350);
  await click(edit);
  assert.deepEqual(await Promise.all(['name','functionLabel','role'].map(key=>read(field(key),'value'))),[name,label,role]);
  await click(close);
  await click('.project-link[title="交接对照项目"]');
  await click('.pet-token[data-pet="ink"]');
  await panel(chat);
  await click(chat+'[open] .wf-profile-link');
  await panel(profile);
  assert.equal(await read(profile+'[open] .wf-profile-name','textContent'),'知行');
  assert.equal(await read(profile+'[open] .wf-profile-empty','hidden'),false);
  await click(close);
  await click(memberButton);
  await panel(chat);
  await click(chat+'[open] .wf-profile-link');
  await panel(profile);
  await click(edit);
  assert.equal(await read(field('name'),'value'),original);
  await click(close);
  await click('.project-link[title="订单数据复盘"]');
  assert.deepEqual(await snapshots(),before);
  console.log('通过：成员私信→资料编辑→原草稿和返工提示，看板同步，重载保留，隔离同项目成员与另一项目。');
};
