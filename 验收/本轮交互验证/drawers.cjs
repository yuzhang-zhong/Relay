'use strict';

// Look up a visible hit point so a modal backdrop or blocked board fails the check.
async function hitPoint(selector) {
  const el = document.querySelector(selector);
  if (!el) throw Error('找不到入口 ' + selector);
  el.scrollIntoView({block:'nearest', inline:'nearest'});
  let box=el.getBoundingClientRect(), stable=0;
  for(let frame=0;frame<50 && stable<3;frame++) {
    await new Promise(requestAnimationFrame);
    const next=el.getBoundingClientRect();
    stable=Math.max(Math.abs(next.left-box.left),Math.abs(next.top-box.top),
      Math.abs(next.width-box.width),Math.abs(next.height-box.height))<0.3 ? stable+1 : 0;
    box=next;
  }
  for (const rx of [.5, .75, .25, .9, .1]) {
    for (const ry of [.5, .25, .75]) {
      const x = box.left + box.width * rx, y = box.top + box.height * ry;
      if (el.contains(document.elementFromPoint(x, y))) return {x,y};
    }
  }
  throw Error('入口不可点击 ' + selector + ' ' + JSON.stringify(box));
}

function actions({run,send,wait,assert,sleep}) {
  const script = (fn, value) => '(' + fn.toString() + ')(' + JSON.stringify(value) + ')';
  async function click(selector) {
    await wait('Boolean(document.querySelector(' + JSON.stringify(selector) + '))');
    const at = await run(script(hitPoint, selector));
    await send('Input.dispatchMouseEvent', {type:'mousePressed',button:'left',clickCount:1,...at});
    await send('Input.dispatchMouseEvent', {type:'mouseReleased',button:'left',clickCount:1,...at});
  }
  async function panel(selector) {
    await wait('Boolean(document.querySelector(' + JSON.stringify(selector+'[open]') + '))');
    await sleep(320);
    const metrics = await run(script(selector => {
      const dialog = document.querySelector(selector);
      const drawer = dialog.closest('#relay-side-panel');
      if (!drawer) throw Error('内容位于侧栏外 ' + selector);
      const {top, right, left, width, bottom} = drawer.getBoundingClientRect();
      const view = dialog.getBoundingClientRect();
      return {top, right, width, bottom, viewWidth:view.width, contentLeft:view.left-left,
        contentRight:right-view.right, screen:document.documentElement.clientWidth, height:innerHeight,
        visible:[...document.querySelectorAll('dialog[open]')].filter(el=>el.getClientRects().length).length,
        modal:Boolean(document.querySelector('dialog:modal')), boardInert:document.querySelector('.shell').inert};
    }, selector+'[open]'));
    const reason = selector + ' ' + JSON.stringify(metrics);
    assert.equal(metrics.visible,1,reason);
    assert.equal(metrics.modal,false,reason);
    assert.equal(metrics.boardInert,false,reason);
    assert.ok(Math.abs(metrics.screen-metrics.right)<=2 && metrics.top<=2 && Math.abs(metrics.height-metrics.bottom)<=2,reason);
    assert.ok(metrics.viewWidth>=metrics.width*.8 && metrics.contentLeft>=-2 && metrics.contentRight>=-2,reason);
    assert.ok(metrics.width>=240 && metrics.width<metrics.screen-(metrics.screen<620?1:100),reason);
  }
  async function escape() {
    const key = {key:'Escape',code:'Escape',windowsVirtualKeyCode:27};
    await send('Input.dispatchKeyEvent',{type:'keyDown',...key});
    await send('Input.dispatchKeyEvent',{type:'keyUp',...key});
  }
  const empty = () => wait("!document.querySelector('dialog[open]')");
  return {click,panel,escape,empty};
}
exports.actions = actions;

exports.checkpoint = async function checkpoint(harness) {
  const {click,panel,escape,empty} = actions(harness);
  await click('#attention-action');
  await panel('.attention-review');
  await escape();
  await empty();
  harness.assert.equal(await harness.run('activeProject.stages[0].approved'),false);
};

exports.navigation = async function navigation(harness) {
  const {click,panel,escape,empty} = actions(harness);
  const {wait,run,send,assert,capture} = harness;
  const dm = '.wf-task-panel', chat = '.wf-person-chat', handoff = '.workflow-handoff-dialog';
  const task = id => '.task[data-task="' + id + '"]';
  const back = '[aria-label="返回上一层"]', close = '[aria-label="关闭侧栏"]';
  const draft = '请补充退款订单处理说明';

  // The versioned handoff from the existing workflow regression remains open.
  await panel(handoff);
  await click(handoff + ' .workflow-handoff-source');
  await panel(dm);
  await wait('document.querySelector(\'.wf-chat-artifact[data-version="1"][open]\')');
  await click(back);
  await panel(handoff);
  assert.match(await run("document.querySelector('.workflow-handoff-context').textContent"),/v2/);
  await click(handoff + ' .workflow-handoff-source');
  await panel(dm);
  await escape();
  await panel(handoff);
  await click(close);
  await empty();

  await click('.pet-token[data-pet="probe"]');
  await panel(chat);
  await wait("document.querySelector('.wf-person-chat[open]').dataset.personId===DJPeople.forMember(activeProject,'probe').id");
  await run("document.querySelector('.wf-person-chat[open] .person-chat-input').focus()");
  await send('Input.insertText',{text:draft});
  const laneName = await run("lanes.get(activeProject.tasks.find(t=>t.id==='quality').lane).label.getAttribute('aria-label')");
  await click('.agent-name[aria-label=' + JSON.stringify(laneName) + ']');
  await panel(chat);
  assert.equal(await run("document.querySelector('.wf-person-chat[open] .person-chat-input').value"),'');
  await click('.pet-token[data-pet="probe"]');await panel(chat);
  assert.equal(await run("document.querySelector('.wf-person-chat[open] .person-chat-input').value"),draft);
  await capture('侧栏-成员私聊');

  await click(task('findings') + ' .task-hit');
  await panel(dm);
  await run("document.querySelector('.wf-task-panel[open]').dataset.drawerRegression='parent'");
  await click(dm+'[open] [aria-label="任务详情"]');
  await click(dm+'[open] .wf-chat-context summary');
  const upstream = dm+'[open] .wf-io dd:first-of-type .wf-link:nth-child(2)';
  assert.match(await run('document.querySelector('+JSON.stringify(upstream)+').textContent'),/v1/);
  await click(upstream);
  await panel(dm);
  await wait('Boolean(document.querySelector(\'.wf-task-panel[open] .wf-chat-artifact[data-version="1"][open]\'))');
  await click(back);
  await panel(dm);
  assert.ok(await run('Boolean(document.querySelector(\'.wf-task-panel[open] .wf-chat-context[open]\'))'));
  assert.equal(await run("document.querySelector('.wf-task-panel[open]').dataset.drawerRegression"),'parent');
  await click('#workflow-records');
  await panel('.workflow-overview');
  await click('.workflow-overview .workflow-result-row');
  await panel(dm);
  await click(back);
  await panel('.workflow-overview');
  await click('.patrol-judge');
  await panel('.patrol-dialog');
  await click('.project-row.selected .project-more');
  await panel('#project-dialog');
  await click('.sidebar-footer [data-open-settings]');
  await panel('.relay-settings');
  await click('#new-project');
  await panel('.workflow-planner');
  await escape();
  await empty();
  await click(task('findings')+' .workflow-handoff-link');
  await panel(handoff);
  await capture('侧栏-任务交接');
  await click(close);
  await empty();

  await send('Emulation.setDeviceMetricsOverride',{width:740,height:850,deviceScaleFactor:1,mobile:false});
  await click('.pet-token[data-pet="probe"]');await panel(chat);
  assert.equal(await run("document.querySelector('.wf-person-chat[open] .person-chat-input').value"),draft);
  await click('#workflow-records');
  await panel('.workflow-overview');
  await capture('侧栏-窄窗口');
  await escape();
  await empty();
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
  await click('#workflow-records');
  await panel('.workflow-overview');
  await click(close);
  await empty();
  await send('Emulation.clearDeviceMetricsOverride');
  console.log('通过：头像、列名、任务、检查点、库内交接及版本返回、看板切换、草稿、设置与新建、宽窄屏右侧栏。');
};

exports.legacy = async function legacy(harness) {
  const {click,panel,escape,empty} = actions(harness);
  const {send,sleep,wait,assert,run} = harness;
  await send('Emulation.clearDeviceMetricsOverride');
  await sleep(350);
  await click('.project-link[title="订单数据探索"]');
  await panel('#eda-setup');
  const rename = '#eda-setup-agents input[data-agent]';
  await run("(()=>{const input=document.querySelector(" + JSON.stringify(rename) + "); input.focus(); input.select()})()");
  await send('Input.insertText',{text:'探针甲'});
  await click('#eda-setup .eda-setup-avatar');
  await panel('.dot-editor');
  await escape();
  await panel('#eda-setup');
  assert.equal(await run('document.querySelector('+JSON.stringify(rename)+').value'),'探针甲');
  await click('#eda-setup-form [type="submit"]');
  await wait("activeProject.eda.mode==='waiting'");
  await click('.eda-approve');
  await panel('#eda-review-dialog');
  await click('#eda-review-submit');
  await wait("activeProject.eda.mode==='done'");
  await click('#board-more summary');
  await panel('#project-options-dialog');
  await click('#eda-history');
  await panel('#eda-history-dialog');
  await click('.eda-history-result');
  await panel('#eda-result-dialog');
  await escape();
  await panel('#eda-history-dialog');
  await escape();
  await panel('#project-options-dialog');
  await escape();
  await empty();
  console.log('通过：切换项目、旧订单 Agent 配置、外观子页与草稿、运行确认、记录→结果→逐层返回。');
};
