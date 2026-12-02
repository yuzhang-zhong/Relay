'use strict';

function measureTask(id) {
  const card=document.querySelector('.task[data-task="'+id+'"]');
  const task=activeProject.tasks.find(item=>item.id===id);
  const title=card.querySelector('.task-title');
  const style=getComputedStyle(title);
  const rect=title.getBoundingClientRect();
  const hit=card.querySelector('.task-hit');
  const handoff=card.querySelector('.workflow-handoff-link');
  const action=(handoff||card.querySelector('.task-meta')).getBoundingClientRect();
  const token=document.querySelector('.pet-token[data-pet="'+task.lane+'"]');
  const silhouette=token.querySelector('.pet-silhouette').getBoundingClientRect();
  const onTask=activeProject.placements[task.lane]===id;
  const fixed=n=>Math.round(n*10)/10;
  const over=(box,selector)=>Boolean(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest(selector));
  return {
    title:title.textContent,fullName:hit.getAttribute('aria-label'),visibility:style.visibility,
    lines:Math.round(rect.height/parseFloat(style.lineHeight)),truncated:title.scrollHeight>title.clientHeight+1 || title.scrollWidth>title.clientWidth+1,
    onTask,avatarToTitle:fixed(rect.left-silhouette.right),avatarToActions:fixed(action.left-silhouette.right),
    titleToActions:fixed(action.top-rect.bottom),topOffset:fixed(rect.top-card.getBoundingClientRect().top),
    avatarReachable:over(silhouette,'.pet-token'),handoffReachable:handoff ? over(action,'.workflow-handoff-link') : null
  };
}

module.exports=async function typography({run,send,wait,capture,assert}) {
  const longTitle='整理订单复盘简报并核对本周各支付渠道的退款订单明细与异常原因，补齐门店和线上支付金额差异对本季度销售额的影响';
  await run(`(() => {
    document.querySelector('.workflow-handoff-dialog[open]')?.close();
    activeProject.tasks.find(t=>t.id==='profile').title='订单复盘';
    activeProject.tasks.find(t=>t.id==='quality').title=${JSON.stringify(longTitle)};
    activeProject.tasks.find(t=>t.id==='findings').title=${JSON.stringify(longTitle)};
    render();
  })()`);
  await send('DOM.enable');await send('CSS.enable');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  const {root}=await send('DOM.getDocument');
  const {nodeId}=await send('DOM.querySelector',{nodeId:root.nodeId,selector:'.task[data-task="findings"] .task-title'});
  const {fonts}=await send('CSS.getPlatformFontsForNode',{nodeId});
  assert.ok(fonts.some(font=>font.glyphCount>0),'中文标题须有实际渲染字体');
  console.log('中文标题实际字体',fonts.filter(font=>font.glyphCount>0).map(font=>font.familyName+' '+font.glyphCount+' 字形').join(', '));
  for(const [width,withChat] of [[1440,false],[1024,true],[740,true]]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    if(withChat && !await run("document.body.classList.contains('agent-panel-open')")) {
      await run("document.querySelector('.task[data-task=\"findings\"] .task-hit').click()");
      await wait("document.body.classList.contains('agent-panel-open')");
    }
    if(width<=760 && withChat) {
      const headerOffset=await run("document.querySelector('.masthead').getBoundingClientRect().top-document.querySelector('.app-frame').getBoundingClientRect().top");
      assert.ok(headerOffset<2,'收起项目栏后的主标题顶部留白 '+headerOffset+'px');
    }
    const sameStageDelta=await run("Math.abs(document.querySelector('.task[data-task=\"profile\"] .task-title').getBoundingClientRect().top-document.querySelector('.task[data-task=\"quality\"] .task-title').getBoundingClientRect().top)");
    assert.ok(sameStageDelta<1,'同阶段长短标题的顶距差 '+width+'px '+sameStageDelta+'px');
    for(const id of ['profile','findings']){
      await run(`(async () => {
        document.querySelector('.task[data-task="${id}"]').scrollIntoView({block:'nearest',inline:'nearest'});
        await new Promise(requestAnimationFrame);
        layoutPets();
        await new Promise(requestAnimationFrame);
      })()`);
      const metrics=await run('('+measureTask.toString()+')('+JSON.stringify(id)+')');
      const context=width+'px '+id+' '+JSON.stringify(metrics);
      assert.equal(metrics.visibility,'visible',context);
      assert.ok(metrics.lines>=1 && metrics.lines<=2,context);
      assert.ok(metrics.fullName.includes(metrics.title),context);
      assert.equal(metrics.onTask,true,context);
      assert.ok(metrics.avatarToTitle>=0 && metrics.avatarToActions>=0 && metrics.titleToActions>=0,context);
      assert.ok(metrics.avatarReachable,context);
      if(id==='profile') assert.equal(metrics.lines,1,context);
      else {
        assert.equal(metrics.lines,2,context);
        assert.equal(metrics.truncated,true,context);
        assert.ok(metrics.handoffReachable,context);
        await capture('排版-'+width+(withChat?'-私聊':'-看板'));
        console.log('长标题',width+'px',metrics.lines+' 行，角色至标题 '+metrics.avatarToTitle+'px，标题至交接 '+metrics.titleToActions+'px，标题顶距 '+metrics.topOffset+'px');
      }
    }
  }
};
