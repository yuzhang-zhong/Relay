(function(root) {
  'use strict';
  const LABELS={inspecting:'正在复核',pass:'检查通过','needs-rework':'需要返工',blocked:'待补充'};
  const copy=value=>JSON.parse(JSON.stringify(value));
  const asText=value=>typeof value==='string'?value:value==null?'':JSON.stringify(value);
  function resultKey(result) {
    if(!result)return '';
    const text=[result.id,result.version,result.status,result.format,asText(result.content),JSON.stringify(result.inputVersions??{}),JSON.stringify(result.checks??[]),JSON.stringify(result.data??{})].join('|');
    let hash=2166136261;
    for(let index=0;index<text.length;index++){hash^=text.charCodeAt(index);hash=Math.imul(hash,16777619);}
    return String(result.version??0)+':'+(hash>>>0).toString(36);
  }
  function localReview({project,task,result}) {
    const checks=[];
    const check=(code,ok,message,evidence)=>checks.push({code,status:ok?'pass':'fail',message,evidence});
    if(!result)return {verdict:'blocked',summary:'还没有可检查的产物',evidence:['任务尚无已提交的结果版本。'],issues:['需要先完成任务。'],nextAction:'等待产物',target:'agent',source:'local-rule',checks:[]};
    const content=asText(result.content).trim();
    const artifacts=Array.isArray(result.artifacts)?result.artifacts.filter(item=>item&&typeof item==='object'&&!Array.isArray(item)):[];
    if(Array.isArray(result.artifacts)&&artifacts.length!==result.artifacts.length)check('artifact-shape',false,'附件格式无效','历史产物包含无效附件，需重新生成。');
    const artifactContent=artifacts.some(item=>asText(item.content??item.data).trim());
    const dataContent=result.data&&Object.keys(result.data).length>0;
    check('content',Boolean(content||artifactContent||dataContent),'产物内容不能为空',`版本 ${result.version??1}：正文 ${content.length} 字符，附件 ${artifacts.length} 个。`);
    for(const dependencyId of task.needs??[]) {
      const dependency=project.tasks.find(item=>item.id===dependencyId);
      const upstream=project.workflow.results?.[dependencyId];
      const ready=dependency?.state==='done'&&Boolean(upstream);
      check('dependency:'+dependencyId,ready,'前序任务尚未完成',`${dependency?.title??dependencyId}：${dependency?.state??'不存在'}。`);
      if(ready)check('version:'+dependencyId,result.inputVersions?.[dependencyId]===upstream.version,'使用了过期或未记录版本的输入',`${dependency.title}：当前 v${upstream.version}，本产物引用 v${result.inputVersions?.[dependencyId]??'未记录'}。`);
    }
    if(result.format==='json'&&content) {
      let parsed=true;try{JSON.parse(content);}catch{parsed=false;}
      check('json',parsed,'JSON 产物无法解析',parsed?'JSON 可解析。':'正文不符合 JSON 格式。');
    }
    const rows=result.data?.rows??result.data?.dataset?.rows;
    const headers=result.data?.headers??result.data?.dataset?.headers;
    if(Array.isArray(rows)&&Number.isFinite(result.data.rowCount))check('row-count',rows.length===result.data.rowCount,'数据行数与说明不一致',`实际 ${rows.length} 行，记录行数 ${result.data.rowCount}。`);
    if(Array.isArray(rows)&&Array.isArray(headers)) {
      const invalid=rows.filter(row=>Array.isArray(row)&&row.length!==headers.length).length;
      check('columns',invalid===0,'存在列数不一致的数据行',`${headers.length} 列，${invalid} 行列数不一致。`);
    }
    let unfinished=false;
    for(const item of Array.isArray(result.checks)?result.checks:[]) {
      if(typeof item==='string'&&item.trim())continue;
      if(!item||typeof item!=='object'||Array.isArray(item)){check('check-shape',false,'检查项格式无效','历史产物包含无效检查项，需重新生成。');continue;}
      if(['blocked','pending'].includes(item.status)){unfinished=true;check('execution-pending',false,'执行检查尚未完成',asText(item.evidence??item.detail??item.message??item.label??'执行器返回待完成检查。'));}
      if(item.passed===false||item.ok===false||['fail','failed','error'].includes(item.status))check('execution-check',false,asText(item.message??item.label??'执行检查未通过'),asText(item.evidence??item.detail??item.message??item.label??'执行器返回失败检查。'));
    }
    const failed=checks.filter(item=>item.status==='fail');
    const draft=result.status==='draft';
    const verdict=draft||unfinished?'blocked':failed.length?'needs-rework':'pass';
    const evidence=checks.map(item=>item.evidence);
    if(draft)evidence.push('执行器将此产物标记为草稿；本地检查不确认其业务结论。');
    return {verdict,summary:unfinished?'执行检查尚未完成':draft?'草稿已检查，内容仍需确认':failed.length?`发现 ${failed.length} 项可定位问题`:'产物结构与引用检查通过',evidence,issues:failed.map(item=>item.message),nextAction:draft||unfinished?'补充真实执行或人工确认':failed.length?'按问题修订后重新提交':'可继续后续任务',target:'agent',source:'local-rule',checks};
  }
  function validateVerdict(output) {
    if(!output||!['pass','needs-rework','blocked'].includes(output.verdict)||typeof output.summary!=='string'||!output.summary.trim())throw new Error('复核结论格式不正确');
    if(!Array.isArray(output.evidence)||!output.evidence.length||output.evidence.some(value=>typeof value!=='string'||!value.trim()))throw new Error('复核缺少依据');
    if(!Array.isArray(output.issues)||output.issues.some(value=>typeof value!=='string')||typeof output.nextAction!=='string'||!['agent','broadcast'].includes(output.target))throw new Error('复核建议格式不正确');
    if(output.verdict==='needs-rework'&&!output.issues.length)throw new Error('返工需要具体问题');
    return {verdict:output.verdict,summary:output.summary.slice(0,300),evidence:output.evidence.slice(0,12).map(value=>value.slice(0,600)),issues:output.issues.slice(0,10).map(value=>value.slice(0,300)),nextAction:output.nextAction.slice(0,400),target:output.target,source:'api'};
  }
  function ensureState(project) {
    const workflow=project.workflow;
    workflow.judge??={enabled:true,autoRework:false,records:[],reviewed:{},autoRetries:{}};
    const state=workflow.judge;
    state.records??=[];state.reviewed??={};state.autoRetries??={};
    return state;
  }
  function canAutoRetry(state,taskId,verdict) {
    return state.autoRework===true&&verdict.verdict==='needs-rework'&&verdict.issues.length>0&&(state.autoRetries[taskId]??0)<1;
  }
  function hitTestTask(point,boardRect,candidates,tolerance=26) {
    if(point.x<boardRect.left||point.x>boardRect.right||point.y<boardRect.top||point.y>boardRect.bottom)return null;
    let hit=null,best=Infinity;
    for(const candidate of candidates){
      const rect=candidate.rect;if(!rect||rect.width<=0||rect.height<=0)continue;
      const dx=Math.max(rect.left-point.x,0,point.x-rect.right),dy=Math.max(rect.top-point.y,0,point.y-rect.bottom);
      const distance=Math.hypot(dx,dy);if(distance>tolerance)continue;
      const centerDistance=Math.hypot(point.x-(rect.left+rect.right)/2,point.y-(rect.top+rect.bottom)/2);
      const score=distance*10000+centerDistance;
      if(score<best){best=score;hit=candidate.id;}
    }
    return hit;
  }
  function walkingDuration(distance){return distance<4?0:Math.max(360,Math.round(distance/68*1000));}
  function mayTeleport(conclusion,distance){return distance>=96&&conclusion?.verdict==='needs-rework'&&conclusion.issues?.length>0&&conclusion.evidence?.length>0;}
  let artworkSequence=0;
  function artwork() {
    const light='patrol-light-'+(++artworkSequence),shade='patrol-shade-'+artworkSequence;
    const shape='<rect x="10" y="11" width="44" height="43" rx="17"/>';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" shape-rendering="geometricPrecision" aria-hidden="true">'+
      '<defs><radialGradient id="'+light+'" cx="28%" cy="18%" r="78%"><stop stop-color="#fff" stop-opacity=".32"/><stop offset=".48" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient><linearGradient id="'+shade+'" x1="0" y1="0" x2=".75" y2="1"><stop offset=".38" stop-color="#162345" stop-opacity="0"/><stop offset="1" stop-color="#162345" stop-opacity=".14"/></linearGradient></defs>'+
      '<g class="patrol-feet" fill="#d95151"><ellipse class="patrol-foot-left" cx="24" cy="55" rx="3.3" ry="1.8"/><ellipse class="patrol-foot-right" cx="40" cy="55" rx="3.3" ry="1.8"/></g><g class="patrol-body"><g fill="#ec5c61">'+shape+'</g><g fill="url(#'+shade+')">'+shape+'</g><g fill="url(#'+light+')">'+shape+'</g>'+
      '<g class="patrol-face"><g class="patrol-eyes"><g class="patrol-eye-dots" fill="#202723"><ellipse cx="26" cy="33" rx="2.2" ry="3.6"/><ellipse cx="38" cy="33" rx="2.2" ry="3.6"/></g></g><g class="patrol-glasses" fill="none" stroke="#493c3c" stroke-width="1.3" stroke-linejoin="round"><rect x="21" y="28.5" width="10" height="9" rx="2.3"/><rect x="33" y="28.5" width="10" height="9" rx="2.3"/><path d="M31 32h2"/></g></g>'+
      '<g class="patrol-notebook"><rect x="41" y="37" width="15" height="19" rx="3" fill="#e0dcd3"/><rect x="40" y="35" width="15" height="19" rx="3" fill="#fffaf0"/><g class="patrol-book-page"><path d="M44 41h7m-7 4h5" fill="none" stroke="#b7b1a4" stroke-width="1.5" stroke-linecap="round"/></g><circle cx="41" cy="49" r="3" fill="#ec5c61"/></g></g></svg>';
  }
  function create(options) {
    const {board,project,runtime}=options;
    if(!board||!project?.workflow)throw new Error('巡场需要工作流看板');
    const doc=board.ownerDocument??root.document;
    const state=ensureState(project);
    const timeout=options.setTimeout??root.setTimeout.bind(root),clearTimer=options.clearTimeout??root.clearTimeout.bind(root);
    const fetcher=options.fetch??root.fetch?.bind(root);
    let enabled=state.enabled!==false,reduced=false,destroyed=false,epoch=0,busy=false,drag=null,dragMoved=false,selected=null,route=0,current={x:26,y:76},abort=null,movement=null,targetTaskId=null,hoverTarget=null,reviewSequence=state.sequence??state.records.length,encounterSide=1,targetArrival=null,targetEncountered=false,hovered=false;
    const pending=new Set(),timers=new Set();
    function schedule(fn,delay){const id=timeout(()=>{timers.delete(id);if(!destroyed)fn();},delay);timers.add(id);return id;}
    function node(tag,className,text){const item=doc.createElement(tag);item.className=className;if(text!==undefined)item.textContent=text;return item;}
    function button(text,handler){const item=node('button','',text);item.type='button';item.addEventListener('click',handler);return item;}
    function emit(type,detail={}){options.onEvent?.({type,...detail,at:new Date().toISOString()});}
    const tokenName='哨兵 · 结果复核，点击选择任务或查看记录';
    const token=node('button','patrol-judge');token.type='button';token.innerHTML=artwork();token.setAttribute('aria-label',tokenName);token.title='查看复核记录或拖到任务上检查';token.dataset.state='idle';board.append(token);
    const taskBubble=node('span','patrol-task-label','');taskBubble.hidden=true;token.append(taskBubble);
    const ownControls=!options.controls;
    const controls=options.controls??node('div','patrol-controls');if(ownControls)board.parentElement?.insertBefore(controls,board);
    const toggle=button('巡场',()=>setActive(!enabled));toggle.className='patrol-toggle';
    const recordsButton=button('复核记录',()=>openRecords(undefined,recordsButton.closest('dialog[open]')));recordsButton.className='patrol-records-button';
    const autoLabel=node('label','patrol-auto'),autoInput=node('input','');autoInput.type='checkbox';autoInput.checked=state.autoRework===true;autoLabel.append(autoInput,doc.createTextNode('自动返工'));autoLabel.title='同一任务最多自动返工一次';
    autoInput.addEventListener('change',()=>{state.autoRework=autoInput.checked;emit('judge-setting',{autoRework:state.autoRework});});
    const live=node('span','patrol-status','');live.setAttribute('role','status');
    let feedbackTimer=null;
    function clearFeedback(){
      if(feedbackTimer!==null){clearTimer(feedbackTimer);timers.delete(feedbackTimer);feedbackTimer=null;}
      taskBubble.hidden=true;taskBubble.textContent='';live.textContent='';
      token.setAttribute('aria-label',tokenName);token.title='查看复核记录或拖到任务上检查';
    }
    function showFeedback(task,status,detail='',expires=false){
      clearFeedback();
      const heading=task.title+' · '+status,message=detail?heading+'。'+detail:heading;
      taskBubble.textContent=heading+(detail?'\n'+detail.slice(0,32)+(detail.length>32?'…':''):'');taskBubble.hidden=false;
      token.title=message;token.setAttribute('aria-label',tokenName+'。'+message);live.textContent=message;
      if(expires)feedbackTimer=schedule(clearFeedback,5100);
    }
    controls.append(toggle,recordsButton,autoLabel);board.append(live);
    const dialog=node('dialog','patrol-dialog');dialog.setAttribute('aria-labelledby','patrol-record-title');
    const heading=node('h2','','哨兵 · 结果复核');heading.id='patrol-record-title';const list=node('div','patrol-record-list'),detail=node('section','patrol-record-detail'),actions=node('div','patrol-dialog-actions');
    const targetControls=node('div','patrol-target-controls'),targetLabel=node('label','','指定检查'),targetSelect=node('select','patrol-target-select');targetSelect.setAttribute('aria-label','选择要检查的任务节点');
    targetLabel.append(targetSelect);const inspectTarget=button('检查此节点',()=>{if(requestReview(targetSelect.value)){root.RelayPanels.close(dialog);}});targetControls.append(targetLabel,inspectTarget);
    const send=button('发给负责 Agent',()=>deliver('agent')),broadcast=button('广播结论',()=>deliver('broadcast')),redo=button('让它返工',()=>rework(selected,false)),close=button('关闭',()=>root.RelayPanels.close(dialog));
    close.dataset.panelDismiss='';
    actions.append(send,broadcast,redo,close);dialog.append(heading,targetControls,list,detail,actions);doc.body.append(dialog);
    const taskFor=id=>project.tasks.find(task=>task.id===id);
    function taskElement(id){return options.getTaskElement?.(id)??board.querySelector('[data-task="'+id.replace(/["\\]/g,'')+'"]');}
    function taskAt(point){return hitTestTask(point,board.getBoundingClientRect(),project.tasks.map(task=>({id:task.id,rect:taskElement(task.id)?.getBoundingClientRect()})));}
    function markTarget(id){if(hoverTarget)delete hoverTarget.dataset.patrolTarget;hoverTarget=id?taskElement(id):null;if(hoverTarget)hoverTarget.dataset.patrolTarget='true';}
    function freezeWalking(){
      if(!movement||token.dataset.travel!=='walk')return;
      const rect=token.getBoundingClientRect(),base=board.getBoundingClientRect();
      if(rect.width<=0||rect.width>120||rect.height<=0||rect.height>120)return;
      token.style.transition='none';place({x:rect.left-base.left+rect.width/2,y:rect.top-base.top+rect.height/2});
      token.getBoundingClientRect();token.style.transition='';
    }
    function interrupt(){epoch++;abort?.abort();abort=null;freezeWalking();finishMove();clearFeedback();delete token.dataset.conclusion;busy=false;targetArrival=null;}
    function requestReview(taskId){
      const task=taskFor(taskId);if(destroyed||!task)return false;
      interrupt();targetTaskId=taskId;targetEncountered=false;pending.delete(taskId);enabled=true;state.enabled=true;markTarget(taskId);paintControls();
      token.dataset.state=task.state==='done'&&project.workflow.results?.[taskId]?'inspecting':'waiting';
      if(token.dataset.state==='waiting')showFeedback(task,'等待产物');
      emit('judge-targeted',{taskId,waiting:token.dataset.state==='waiting'});
      if(token.dataset.state==='waiting')arriveWaiting(taskId);
      sync();return true;
    }
    function bounds(){return {width:Math.max(board.clientWidth??0,board.getBoundingClientRect().width),height:Math.max(board.clientHeight??0,board.getBoundingClientRect().height)};}
    function clamp(point){const size=bounds();return {x:Math.max(27,Math.min(size.width-27,point.x)),y:Math.max(28,Math.min(size.height-28,point.y))};}
    function place(point){current=clamp(point);token.style.left=current.x+'px';token.style.top=current.y+'px';token.dataset.bubbleSide=current.x>bounds().width-195?'left':'right';}
    function nearTask(taskId){const target=taskElement(taskId);if(!target)return clamp({x:30,y:80});const rect=target.getBoundingClientRect(),base=board.getBoundingClientRect(),size=bounds();return clamp({x:rect.right-base.left+29<size.width-27?rect.right-base.left+29:rect.left-base.left-29,y:rect.top-base.top+rect.height/2});}
    function behindOwner(taskId){encounterSide=1;const task=taskFor(taskId),owner=task&&options.getAgentElement?.(task.lane);if(!owner||owner.hidden)return nearTask(taskId);const rect=owner.getBoundingClientRect();if(rect.width<=0||rect.height<=0)return nearTask(taskId);const base=board.getBoundingClientRect(),center=rect.left-base.left+rect.width/2,size=bounds();const side=center+28>size.width-27?-28:28;encounterSide=side>0?1:-1;token.style.setProperty('--patrol-peek-direction',String(-encounterSide));return clamp({x:center+side,y:rect.top-base.top+rect.height/2-12});}
    function finishMove(){if(movement){const owned=movement;movement=null;for(const timer of [owned.finishTimer,owned.placeTimer])if(timer!=null){clearTimer(timer);timers.delete(timer);}owned.resolve();}token.dataset.travel='';}
    function move(point,flash=false){
      freezeWalking();finishMove();if(reduced||doc.hidden||drag){place(point);return Promise.resolve();}
      const dx=point.x-current.x,distance=Math.hypot(dx,point.y-current.y),duration=flash?380:walkingDuration(distance);
      if(!duration){place(point);return Promise.resolve();}
      token.style.setProperty('--patrol-facing',String(dx<-2?-1:1));
      token.style.setProperty('--patrol-duration',duration+'ms');token.dataset.travel=flash?'teleport':'walk';
      return new Promise(resolve=>{movement={resolve,finishTimer:null,placeTimer:null};if(flash)movement.placeTimer=schedule(()=>place(point),150);else place(point);movement.finishTimer=schedule(finishMove,duration);});
    }
    function observeArrival(){if(reduced||doc.hidden)return Promise.resolve();token.dataset.travel='peek';return new Promise(resolve=>{movement={resolve,finishTimer:null,placeTimer:null};movement.finishTimer=schedule(finishMove,520);});}
    function alertBeat(){if(reduced||doc.hidden)return Promise.resolve();token.dataset.travel='alert';return new Promise(resolve=>{movement={resolve,finishTimer:null,placeTimer:null};movement.finishTimer=schedule(finishMove,260);});}
    async function arriveWaiting(taskId){
      const stamp=epoch,ticket={taskId,epoch:stamp,completed:false,encountered:false};targetArrival=ticket;
      await move(behindOwner(taskId));
      if(destroyed||!enabled||drag||epoch!==stamp||targetTaskId!==taskId||targetArrival!==ticket)return;
      ticket.encountered=true;if(!targetEncountered){targetEncountered=true;emit('judge-encounter',{taskId,lane:taskFor(taskId)?.lane,side:encounterSide,manual:true,waiting:true,reducedMotion:reduced});}
      if(destroyed||!enabled||drag||epoch!==stamp||targetArrival!==ticket)return;
      await observeArrival();
      if(destroyed||!enabled||drag||epoch!==stamp||targetArrival!==ticket)return;
      ticket.completed=true;sync();
    }
    function holdConclusion(){if(reduced||doc.hidden)return Promise.resolve();token.dataset.travel='';return new Promise(resolve=>{movement={resolve,finishTimer:null,placeTimer:null};movement.finishTimer=schedule(finishMove,1600);});}
    function paintControls(){toggle.setAttribute('aria-pressed',String(enabled));toggle.textContent=enabled?'巡场中':'开启巡场';token.hidden=!enabled;autoInput.disabled=!enabled;recordsButton.textContent=state.records.length?'复核记录 · '+state.records.length:'复核记录';}
    function latest(taskId){return state.records.find(record=>record.taskId===taskId);}
    function isCurrent(record){return Boolean(record&&resultKey(project.workflow.results?.[record.taskId])===record.resultKey&&taskFor(record.taskId)?.state==='done');}
    function paintRecords(){
      const previousChoice=targetSelect.value;targetSelect.replaceChildren();
      for(const task of project.tasks){const option=node('option','',task.title);option.value=task.id;targetSelect.append(option);}
      targetSelect.value=targetTaskId??previousChoice??project.tasks[0]?.id??'';
      if(!taskFor(targetSelect.value))targetSelect.value=project.tasks[0]?.id??'';
      inspectTarget.disabled=!project.tasks.length;
      list.replaceChildren();
      if(!state.records.length)list.append(node('p','patrol-empty','完成任务后，哨兵会检查产物与输入版本。'));
      for(const record of state.records.slice(0,20)){
        const row=button((taskFor(record.taskId)?.title??record.taskId)+' · v'+record.version+' · '+LABELS[record.verdict],()=>{selected=record;paintRecords();});
        row.className='patrol-record-row';row.setAttribute('aria-pressed',String(selected?.id===record.id));list.append(row);
      }
      detail.replaceChildren();
      if(selected){
        detail.append(node('p','patrol-summary',selected.summary),node('p','patrol-source',selected.source==='api'?'AI 复核':'本地结构检查 · 未验证业务结论'));
        if(!isCurrent(selected))detail.append(node('p','patrol-source','旧版本记录，当前产物已变化。'));
        const evidence=node('ul','patrol-evidence');for(const item of selected.evidence)evidence.append(node('li','',item));detail.append(evidence);
        for(const issue of selected.issues)detail.append(node('p','patrol-issue',issue));
        detail.append(node('p','patrol-next',selected.nextAction));
        if(selected.delivery)detail.append(node('p','patrol-source',selected.delivery==='broadcast'?'已广播给项目':'已发给负责 Agent'));
      }
      send.disabled=broadcast.disabled=!selected||!isCurrent(selected);redo.disabled=!selected||!isCurrent(selected)||selected.verdict!=='needs-rework';
    }
    function openRecords(recordId = selected?.id,parent){
      selected = state.records.find(record => record.id === recordId) ?? state.records[0] ?? null;
      paintRecords();
      root.RelayPanels.open(dialog,{parent});
    }
    function deliver(target){if(!selected||!isCurrent(selected))return;selected.delivery=target;selected.deliveredAt=new Date().toISOString();project.workflow.judgeMessages??=[];project.workflow.judgeMessages=project.workflow.judgeMessages.filter(message=>!(message.id===selected.id&&message.target===target));project.workflow.judgeMessages.push({id:selected.id,taskId:selected.taskId,version:selected.version,source:selected.source,verdict:selected.verdict,lane:taskFor(selected.taskId)?.lane,target,summary:selected.summary,issues:[...selected.issues],nextAction:selected.nextAction,at:selected.deliveredAt});project.workflow.judgeMessages=project.workflow.judgeMessages.slice(-40);emit(target==='broadcast'?'judge-broadcast':'judge-message',{taskId:selected.taskId,version:selected.version,lane:taskFor(selected.taskId)?.lane,summary:selected.summary,recordId:selected.id});paintRecords();}
    function rework(record,automatic){
      if(!isCurrent(record)||record.verdict!=='needs-rework')return false;
      if(automatic&&!canAutoRetry(state,record.taskId,record))return false;
      const reason='巡场复核：'+record.issues.join('；')+'。'+record.nextAction;
      const action=options.onRework??((taskId,text)=>runtime?.retry?.(taskId,text));
      if(typeof action!=='function')return false;
      const prior=state.autoRetries[record.taskId]??0;
      if(automatic)state.autoRetries[record.taskId]=prior+1;
      try{
        const accepted=action(record.taskId,reason);
        if(accepted===false){if(automatic)state.autoRetries[record.taskId]=prior;return false;}
        record.reworkRequested=true;record.autoRework=automatic;emit('judge-rework',{taskId:record.taskId,reason,automatic,recordId:record.id});paintRecords();return true;
      }catch(error){if(automatic)state.autoRetries[record.taskId]=prior;live.textContent='返工未启动，请重试';return false;}
    }
    async function review(taskId,manual=false) {
      const task=taskFor(taskId),result=project.workflow.results?.[taskId];
      if(!task||task.state!=='done'||!result)return;
      const key=resultKey(result),stamp=epoch;
      if(!manual&&state.reviewed[taskId]===key)return;
      token.dataset.state='inspecting';
      if(manual)showFeedback(task,'正在复核');
      const arrived=manual&&targetArrival?.taskId===taskId&&targetArrival.epoch===stamp&&targetArrival.completed&&targetArrival.encountered;
      const precheck=localReview({project,task,result});
      if(!arrived){
        const destination=behindOwner(taskId),known=latest(taskId),problem=precheck.verdict==='needs-rework'?precheck:known?.resultKey===key&&known.verdict==='needs-rework'?known:null;
        const flash=mayTeleport(problem,Math.hypot(destination.x-current.x,destination.y-current.y));
        if(problem)showFeedback(task,'发现异常',problem.issues[0]);
        if(flash){token.dataset.state='alert';emit('judge-alert',{taskId,lane:task.lane,reason:problem.issues[0],issues:[...problem.issues],evidence:[...problem.evidence],source:problem.source,teleport:!reduced});await alertBeat();if(destroyed||!enabled||drag||epoch!==stamp)return;}
        await move(destination,flash);
        if(destroyed||!enabled||drag||epoch!==stamp)return;
        token.dataset.state='inspecting';if(!manual||!targetEncountered){if(manual)targetEncountered=true;emit('judge-encounter',{taskId,lane:task.lane,side:encounterSide,manual,reducedMotion:reduced});}
        if(destroyed||!enabled||drag||epoch!==stamp)return;
        await observeArrival();
      }
      if(arrived)targetArrival=null;
      if(destroyed||!enabled||drag||epoch!==stamp)return;
      const local=localReview({project,task,result});let conclusion=local;
      if(project.workflow.source==='api'&&fetcher&&local.verdict==='pass'){
        const controller=new AbortController();abort=controller;
        const limit=schedule(()=>controller.abort(),300000);
        try{
          const dependencies=(task.needs??[]).map(id=>({taskId:id,title:taskFor(id)?.title,result:project.workflow.results?.[id]}));
          const response=await fetcher('/api/agent',{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify({operation:'judge',input:{executionProvider:project.workflow.executionProvider??undefined,task:{id:task.id,title:task.title,instruction:task.instruction,acceptanceCriteria:task.acceptanceCriteria,deliverableType:task.deliverableType},deliverable:result,inputs:project.workflow.inputSnapshots?.[task.id]?.[result.version]??project.workflow.inputs??[],dependencies,localChecks:local.checks}})});
          const body=await response.json();if(!response.ok)throw new Error(body.error?.message??body.message??'复核接口不可用');
          conclusion={...validateVerdict(body.output),checks:local.checks};
        }catch(error){if(epoch!==stamp||destroyed||!enabled)return;conclusion={...local,verdict:'blocked',summary:'复核未完成，请重试',issues:[],nextAction:'重新发起审查',apiError:'AI 复核未完成，仅保留本地检查'};}
        finally{clearTimer(limit);timers.delete(limit);if(abort===controller)abort=null;}
      }
      if(destroyed||!enabled||drag||epoch!==stamp||taskFor(taskId)?.state!=='done'||resultKey(project.workflow.results?.[taskId])!==key)return;
      const record={...copy(conclusion),id:'judge-'+taskId+'-'+key+'-'+(++reviewSequence),taskId,resultKey:key,version:result.version??1,manual,at:new Date().toISOString()};
      state.sequence=reviewSequence;
      if(manual&&targetTaskId===taskId){targetTaskId=null;markTarget(null);}
      state.reviewed[taskId]=key;state.records.unshift(record);state.records=state.records.slice(0,60);selected=record;token.dataset.state=record.verdict;
      token.dataset.conclusion='true';
      if(manual||record.verdict!=='pass'){
        const status=record.verdict==='pass'&&record.source!=='api'?'本地检查通过':LABELS[record.verdict];
        showFeedback(task,status,record.issues[0]||record.summary,true);
      }
      paintControls();if(dialog.open)paintRecords();
      emit('judge-result',{taskId,version:record.version,verdict:record.verdict,source:record.source,summary:record.summary,recordId:record.id,manual});
      if(record.target==='broadcast')deliver('broadcast');
      else deliver('agent');
      if(canAutoRetry(state,taskId,record))rework(record,true);
      // The conclusion is already committed. Only reserve a brief visual beat for the encounter.
      if(destroyed||!enabled||drag||epoch!==stamp)return;
      await holdConclusion();
      if(destroyed||!enabled||drag||epoch!==stamp)return;
      delete token.dataset.conclusion;
    }
    async function pump(){
      if(busy||destroyed||!enabled||drag||(targetArrival&&!targetArrival.completed))return;
      const pumpEpoch=epoch;
      busy=true;
      try{
        while((pending.size||targetTaskId)&&enabled&&!destroyed&&!drag&&epoch===pumpEpoch){
          if(targetTaskId){const task=taskFor(targetTaskId);if(task?.state!=='done'||!project.workflow.results?.[targetTaskId])break;const id=targetTaskId;pending.delete(id);await review(id,true);}
          else {const id=pending.values().next().value;pending.delete(id);await review(id);}
        }
      }finally{if(epoch===pumpEpoch){busy=false;if(!targetTaskId&&pending.size&&enabled&&!destroyed&&!drag)schedule(pump,0);}}
    }
    function sync(){
      if(destroyed)return;paintControls();if(!drag)place(current);if(targetTaskId&&!drag)markTarget(targetTaskId);
      if(targetTaskId&&!targetArrival&&!drag&&enabled&&!doc.hidden&&(taskFor(targetTaskId)?.state!=='done'||!project.workflow.results?.[targetTaskId]))arriveWaiting(targetTaskId);
      for(const task of project.tasks){const result=project.workflow.results?.[task.id];if(task.state==='done'&&result&&state.reviewed[task.id]!==resultKey(result))pending.add(task.id);}
      pump();
    }
    function setActive(value){
      if(destroyed)return;const next=Boolean(value);if(enabled===next)return;
      enabled=next;state.enabled=next;interrupt();token.dataset.state='idle';if(!next)taskBubble.hidden=true;paintControls();live.textContent=next?'巡场已开启':'巡场已暂停';emit('judge-setting',{enabled});if(enabled)sync();
    }
    function setReducedMotion(value){reduced=Boolean(value);token.dataset.reduced=String(reduced);if(reduced)finishMove();}
    function onVisibility(){if(doc.hidden){freezeWalking();finishMove();if(drag){drag=null;dragMoved=true;}token.dataset.travel='';markTarget(null);}token.dataset.hidden=String(doc.hidden);sync();}
    function wander(){
      if(destroyed)return;
      if(enabled&&!busy&&!movement&&!hovered&&!drag&&!targetTaskId&&!reduced&&!doc.hidden){const tasks=project.tasks.filter(task=>task.state==='doing'||task.state==='done');if(tasks.length){const task=tasks[route++%tasks.length];move(nearTask(task.id));}}
      schedule(wander,5500);
    }
    function onDown(event){if(event.button!==0)return;event.preventDefault?.();token.focus?.({preventScroll:true});interrupt();taskBubble.hidden=true;drag={pointer:event.pointerId,x:event.clientX,y:event.clientY,start:{...current}};dragMoved=false;token.setPointerCapture?.(event.pointerId);token.dataset.travel='drag';}
    function onMove(event){if(!drag||event.pointerId!==drag.pointer)return;const dx=event.clientX-drag.x,dy=event.clientY-drag.y;if(Math.hypot(dx,dy)>4)dragMoved=true;if(dragMoved){event.preventDefault();place({x:drag.start.x+dx,y:drag.start.y+dy});const taskId=taskAt({x:event.clientX,y:event.clientY});markTarget(taskId);live.textContent=taskId?'松开，检查「'+taskFor(taskId).title+'」':'拖到任务节点，指定检查';}}
    function onUp(event){if(!drag||event.pointerId!==drag.pointer)return;if(token.hasPointerCapture?.(event.pointerId))token.releasePointerCapture(event.pointerId);drag=null;token.dataset.travel='';markTarget(null);if(event.type!=='pointercancel'&&dragMoved){const taskId=taskAt({x:event.clientX,y:event.clientY});if(taskId){requestReview(taskId);return;}targetTaskId=null;live.textContent='巡场已恢复';emit('judge-target-cleared');}sync();}
    token.addEventListener('pointerdown',onDown);token.addEventListener('pointermove',onMove);token.addEventListener('pointerup',onUp);token.addEventListener('pointercancel',onUp);
    token.addEventListener('pointerenter',()=>{hovered=true});token.addEventListener('pointerleave',()=>{hovered=false});
    token.addEventListener('click',()=>{if(dragMoved){dragMoved=false;return;}openRecords();});
    token.addEventListener('keydown',event=>{if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)){event.preventDefault();interrupt();place({x:current.x+(event.key==='ArrowLeft'?-24:event.key==='ArrowRight'?24:0),y:current.y+(event.key==='ArrowUp'?-24:event.key==='ArrowDown'?24:0)});const base=board.getBoundingClientRect();markTarget(taskAt({x:base.left+current.x,y:base.top+current.y}));}else if(event.key==='Enter'&&event.shiftKey){event.preventDefault();const base=board.getBoundingClientRect(),id=taskAt({x:base.left+current.x,y:base.top+current.y});if(id)requestReview(id);else openRecords();}});
    doc.addEventListener('visibilitychange',onVisibility);
    const unsubscribe=runtime?.subscribe?.(()=>sync());
    function destroy(){if(destroyed)return;destroyed=true;epoch++;abort?.abort();finishMove();markTarget(null);for(const timer of timers)clearTimer(timer);timers.clear();pending.clear();unsubscribe?.();doc.removeEventListener('visibilitychange',onVisibility);if(dialog.open)root.RelayPanels.close(dialog);dialog.remove();token.remove();for(const item of [toggle,recordsButton,autoLabel,live])item.remove();if(ownControls)controls.remove();}
    function start(){sync();return api;}
    const api={start,sync,setActive,setReducedMotion,destroy,openRecords,requestReview,getTarget:()=>targetTaskId,getState:()=>copy(state)};
    place(current);paintControls();schedule(wander,5500);sync();return api;
  }
  root.DJPatrol={create,localReview,resultKey,validateVerdict,ensureState,canAutoRetry,hitTestTask,walkingDuration,mayTeleport,artwork};
})(globalThis);
