'use strict';
const {actions} = require('./drawers.cjs');

// Inject only the upstream model response. Browser requests still use Relay's
// production HTTP handler, validation, prompt builder and message store.
function fixtureProvider() {
  const calls = [];
  const replies = [
    '先看订单号能否唯一标识一条记录，再区分重复行和合法拆单。',
    '我们刚才说的是订单号。需要保留原始记录，才能追溯合并依据。'
  ];
  const options = {
    config:{key:'isolated-test-key',base:'http://127.0.0.1/v1/',model:'relay-fixture'},
    async fetch(url,request) {
      const payload = JSON.parse(request.body);
      calls.push(payload);
      if (payload.messages.at(-1).content==='再说一次' && calls.filter(c=>c.messages.at(-1).content==='再说一次').length===1)
        return new Response('',{status:503});
      const answer = replies[calls.length-1] || '可以沿用前面约定的订单口径。';
      return Response.json({choices:[{message:{content:answer}}]});
    }
  };
  return {options,calls,replies};
}

async function verify(harness,provider) {
  const {run,send,wait,capture,assert} = harness;
  const {click,panel} = actions(harness);
  const chat='.wf-person-chat', openChat=chat+'[open]', field=openChat+' .person-chat-input';
  const sendButton=openChat+' .person-chat-send', profile='.wf-agent-profile';
  const element=selector=>'document.querySelector('+JSON.stringify(selector)+')';
  const read=(selector,property)=>run(element(selector)+'.'+property);
  const type=async(selector,text)=>{
    await click(selector);
    await run(element(selector)+'.select()');
    await send('Input.insertText',{text});
  };
  const setChoice=async(selector,value)=>{
    await run('(()=>{const s='+element(selector)+';s.value='+JSON.stringify(value)+';s.dispatchEvent(new Event("change",{bubbles:true}));})()');
    assert.equal(await read(selector,'value'),value);
  };

  await click('#attention-action');
  await panel('.attention-review');
  await click('.attention-review .primary');
  await wait("activeProject.workflow.mode==='done'");
  const ids = await run('('+function(){
    const first=activeProject, {goal,inputs,agents}=first.workflow;
    const peer=DJPlanner.makeProject({name:'售后问题跟进',goal,inputs,agents:structuredClone(agents),
      plan:DJPlanner.localPlan(goal,inputs,agents),source:'local-demo'});
    workspace.projects.push(peer);persistWorkspace();renderProjects();DJPeopleUI.paint();
    return {first:first.id,peer:peer.id,person:DJPeople.forMember(first,'sieve').id,peerPerson:DJPeople.forMember(peer,'sieve').id};
  }.toString()+')()');
  assert.notEqual(ids.person,ids.peerPerson);
  const first='workspace.projects.find(p=>p.id==='+JSON.stringify(ids.first)+')';
  const versions=()=>run('Object.fromEntries(Object.entries('+first+'.workflow.results).map(([id,r])=>[id,r.version]))');
  const events=()=>run(first+'.workflow.events.filter(e=>e.type==="task-rework").length');
  const bubbles=()=>run('Array.from('+element(openChat)+'.querySelectorAll(".person-bubble"),el=>el.textContent)');
  const rawHistory=()=>run('DJPeople.messages('+JSON.stringify(ids.person)+')');
  const openDirectoryPerson=async id=>{
    await click('.contacts-all[data-people-directory]');await panel('.people-directory');
    await click('.people-directory[open] [data-person-id="'+id+'"]');await panel(chat);
  };
  const original=await versions(), initialEvents=await events();
  assert.deepEqual(original,{profile:1,quality:1,clean:1,distribution:1,findings:1});
  await click('.pet-token[data-pet="sieve"]');await panel(chat);
  assert.equal(await read(openChat,'dataset.personId'),ids.person);
  const questions=['判断重复订单，先看什么？','刚才提到的是哪个字段？'];
  await type(field,questions[0]);
  assert.equal(await read(openChat+' .person-targets','hidden'),true);
  await click(sendButton);
  await wait(element(openChat)+'.innerText.includes('+JSON.stringify(provider.replies[0])+')');
  assert.deepEqual(await bubbles(),[questions[0],provider.replies[0]]);
  const draft=questions[1];
  await type(field,draft);
  await click('.project-link[title="售后问题跟进"]');await panel(chat);
  assert.equal(await read(openChat,'dataset.personId'),ids.person);
  assert.equal(await read(field,'value'),draft);
  await click('#relay-panel-close');
  await click('.pet-token[data-pet="sieve"]');await panel(chat);
  assert.equal(await read(openChat,'dataset.personId'),ids.peerPerson);
  assert.deepEqual(await bubbles(),[]);assert.equal(await read(field,'value'),'');
  await click('#relay-panel-close');
  await openDirectoryPerson(ids.person);
  assert.equal(await read(field,'value'),draft);
  await send('Page.reload');
  await wait('typeof DJPeopleUI==="object" && document.querySelector("#recent-contacts [data-person-id]")');
  await openDirectoryPerson(ids.person);
  assert.equal(await read(field,'value'),draft);
  await click(sendButton);
  await wait(element(openChat)+'.innerText.includes('+JSON.stringify(provider.replies[1])+')');
  assert.deepEqual(await bubbles(),[questions[0],provider.replies[0],questions[1],provider.replies[1]]);
  assert.deepEqual(provider.calls.map(call=>call.messages.slice(1).map(m=>[m.role,m.content])),[
    [['user',questions[0]]],
    [['user',questions[0]],['assistant',provider.replies[0]],['user',questions[1]]]
  ]);
  assert.equal(await events(),initialEvents);assert.deepEqual(await versions(),original);
  await capture('01-换项目接着聊');

  // Edit this person's permanent profile while a different project's homonym owns the active lane.
  await click(openChat+' .wf-profile-link');await panel(profile);
  await click(profile+'[open] [data-profile-edit]');await panel('.wf-profile-editor');
  await type('.wf-profile-editor[open] [name="role"]','核查订单口径并说明依据');
  await click('.wf-profile-editor[open] [type="submit"]');await panel(profile);
  assert.equal(await read(profile+'[open] .wf-profile-role','textContent'),'核查订单口径并说明依据');
  await click('#relay-panel-back');await panel(chat);
  await type(field,'再说一次');await click(sendButton);
  await wait(element(openChat+' .person-retry'));
  await click(openChat+' .person-retry');
  await wait(element(openChat)+'.innerText.includes("可以沿用前面约定的订单口径。")');
  const history=await rawHistory();assert.equal(history.length,6);
  assert.equal(history.filter(m=>m.content==='再说一次').length,1);
  assert.match(provider.calls.at(-1).messages[0].content,/核查订单口径并说明依据/);
  assert.deepEqual(provider.calls[2],provider.calls[3]);
  assert.deepEqual(await versions(),original);
  const reason='请修改检查数据质量任务，列出重复订单的判断依据。';
  await type(field,reason);
  assert.equal(await read(openChat+' .person-targets','hidden'),false);
  await setChoice(openChat+' [data-target-project]',ids.first);
  await setChoice(openChat+' [data-target-task]','quality');
  const impact=await read(openChat+' .person-impact','innerText');
  for(const title of ['检查数据质量','整理分析数据','分析字段分布','整理发现与限制']) assert.ok(impact.includes(title),title);
  await click(openChat+' [data-switch-target-project]');await panel(chat);
  await wait(element(openChat+' [data-rework-confirm]')+'.hidden === false');
  const confirm=openChat+' [data-rework-confirm]';
  assert.match(await read(confirm,'textContent'),/4 项/);
  assert.equal(await read(field,'value'),reason);
  await click(field);
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  assert.equal(await events(),initialEvents);assert.deepEqual(await versions(),original);
  assert.equal((await rawHistory()).length,6);
  await capture('02-确认前的返工范围');
  await click(confirm);
  await wait(first+'.workflow.results.quality?.version===2 && '+first+'.workflow.mode==="waiting"');
  assert.equal(await events(),initialEvents+1);
  assert.deepEqual(await run(first+'.workflow.events.findLast(e=>e.type==="task-rework").affected.sort()'),['clean','distribution','findings','quality']);
  await click('#relay-panel-close');await click('#attention-action');
  await panel('.attention-review');await click('.attention-review .primary');
  await wait(first+'.workflow.mode==="done"');
  const finalVersions=await versions();
  assert.deepEqual(finalVersions,{profile:1,quality:2,clean:2,distribution:2,findings:2});
  await click('.task[data-task="findings"] .workflow-handoff-link');
  await panel('.workflow-handoff-dialog');await capture('03-返工后的交接版本');
  await send('Page.reload');
  await wait('typeof DJPeopleUI==="object" && document.querySelector("#recent-contacts [data-person-id]")');
  await openDirectoryPerson(ids.person);
  const saved=await rawHistory();
  assert.equal(saved.length,7);assert.equal(saved.at(-1).kind,'rework');
  assert.equal(saved.at(-1).taskId,'quality');assert.equal(saved.at(-1).projectId,ids.first);
  assert.equal(await read(field,'value'),'');
  assert.ok((await read(openChat+' .person-message-context','textContent')).includes('检查数据质量'));
  assert.equal(provider.calls.length,4);
  assert.deepEqual(await versions(),finalVersions);
  await click('#relay-panel-close');await click('#new-project');await panel('.workflow-planner');
  const wizard='.workflow-planner[open] ';
  await type(wizard+'input[placeholder="项目名称"]','月度订单回访');
  await type(wizard+'.wp-body textarea','分析上月订单');
  await setChoice(wizard+'.wp-mode','local-demo');
  await click(wizard+'.wp-next');
  const picker=wizard+'[data-member-slot="sieve"] select';
  await wait(element(picker));
  await setChoice(picker,ids.person);
  await capture('04-新项目复用已有成员');
  await click(wizard+'.wp-next');await wait(element(wizard+'.wp-next')+'.textContent==="确认并开工"');
  await click(wizard+'.wp-next');await wait('activeProject.name==="月度订单回访"');
  assert.equal(await run('DJPeople.forMember(activeProject,"sieve").id'),ids.person);
  await click('.pet-token[data-pet="sieve"]');await panel(chat);
  assert.deepEqual((await rawHistory()).map(m=>m.id),saved.map(m=>m.id));
  assert.equal(await read(openChat,'dataset.personId'),ids.person);
  assert.deepEqual((await run('DJPeople.memberships('+JSON.stringify(ids.person)+').map(e=>e.project.name)')).sort(),
    ['订单数据复盘','月度订单回访'].sort());
  await click('#relay-panel-close');
  await run('(()=>{const free=blankProject(idFor("free"),"自由工作台");workspace.projects.push(free);persistWorkspace();renderProjects();})()');
  await click('.project-link[title="自由工作台"]');
  const freePerson=await run('DJPeople.forMember(activeProject,"probe").id');
  const laneLabel=await run('lanes.get("probe").label.getAttribute("aria-label")');
  await click('.agent-name[aria-label='+JSON.stringify(laneLabel)+']');await panel(chat);
  assert.equal(await read(openChat,'dataset.personId'),freePerson);
  await click(openChat+' .wf-profile-link');await panel(profile);
  await click(profile+'[open] [data-profile-edit]');await panel('.wf-profile-editor');
  await type('.wf-profile-editor[open] [name="name"]','松月');
  await click('.wf-profile-editor[open] [type="submit"]');await panel(profile);
  await click('#relay-panel-back');await panel(chat);
  assert.equal(await read(openChat+' .wf-profile-name','textContent'),'松月');
  assert.equal(await run('activeProject.roles.probe'),'松月');
  assert.ok((await run('lanes.get("probe").label.textContent')).includes('松月'));
  await click('#relay-panel-close');
  await click('.contacts-all[data-people-directory]');await panel('.people-directory');
  assert.equal(await read('.people-directory[open] [data-person-id="'+freePerson+'"] .people-name','textContent'),'松月');
  console.log('通过自由项目验收：点列名打开本成员私聊，修改资料返回后，列名、项目角色及全部成员目录同步更新。');
  console.log('通过长期私聊验收：两轮真实 HTTP 往返（模型回包为测试桩）、跨项目续聊、同槽成员隔离、草稿重载、资料编辑、失败重试、返工范围预览、单次确认、检查点、实际版本和新建项目时复用成员。',JSON.stringify(finalVersions));
}
module.exports={fixtureProvider,verify};
