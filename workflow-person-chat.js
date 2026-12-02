(function (root) {
  'use strict';

  const pending = new Map();
  const eligibleStates = new Set(['done', 'error', 'held']);

  function taskRequest(text, titles = []) {
    let value = text.trim();
    const polite = /^(?:你)?(?:能不能|能|可不可以|可以)(?:帮我|帮忙|替我)/;
    if (polite.test(value)) value = value.replace(polite,'').replace(/吗?[？?。！!\s]*$/,'');
    value = value.replace(/^(?:(?:请你?|麻烦你?|再?帮我|帮忙|给我|直接|现在|我要你|我希望你|我想让你)[，,\s]*)+/, '');
    if (!value || /[?？]|吗[。！!\s]*$|^(?:怎么|如何|如果|假如|是否|能否|为什[么麼]|别|不要|不用|无需|不必|暂不|先不)/.test(value)) return false;
    const firstClause=value.split(/[，,。！!；;]/,1)[0];
    if (/(?:什么|怎么|怎样|如何|多久|多少|哪些|哪几|有何|是否|会不会|要不要|意味着|的意思)/.test(firstClause)) return false;
    const edit = /重跑|返工|重做|重写|再跑|重新(?:跑|运行|执行|生成|计算|整理)|修改|改写|改成|改为|改一下|改下|补充|补上|补齐|加上|新增|更新|删掉|删除|调整|缩短|精简|压缩|扩写/;
    const position = value.search(edit);
    if (position < 0) return false;
    const before = value.slice(0,position);
    if (/(?:不要|不用|无需|不必|暂不|先不|先别|建议|讨论|为什么|能否|是否|如何|怎么)/.test(before)) return false;
    const named = titles.filter(title => title && value.includes(title));
    const subject = /任务|报告|简报|报表|产物|复盘|统计|检查结果|分析结果|清洗结果/.test(value);
    if (!named.length && !subject) return /^(?:重跑|返工|重做|再跑)(?:一次|一下|一遍)?[。！!\s]*$/.test(value);
    return !before || /^(?:把|将|给|在|为|对)/.test(before) || named.some(title => before.trim() === title);
  }

  function resolveTarget(projects, tasksFor, text, originId, originTaskId, manualProject, manualTask) {
    const named = projects.filter(p => p.name && text.includes(p.name));
    const withTitle = projects.filter(p => tasksFor(p).some(t => t.title && text.includes(t.title)));
    const id = manualProject ?? (named.length ? (named.length === 1 && named[0].id) :
      withTitle.length === 1 ? withTitle[0].id : originId || (projects.length === 1 && projects[0].id));
    const project = projects.find(p => p.id === id);
    if (!project) return {};
    const tasks = tasksFor(project);
    const matches = tasks.filter(t => t.title && text.includes(t.title));
    const taskId = manualTask ?? (matches.length ? (matches.length === 1 && matches[0].id) :
      (project.id === originId && originTaskId) || (tasks.length === 1 && tasks[0].id));
    return {project, task:tasks.find(t => t.id === taskId)};
  }

  function chatHistory(messages, userId) {
    const end = messages.findIndex(message => message.id === userId);
    if (end < 0) throw Error('找不到这条私信');
    return messages.slice(0, end + 1)
      .filter(message => (message.kind === 'chat' || (message.kind === 'rework' && message.role === 'user')) &&
        ['assistant', 'user'].includes(message.role) &&
        !['error','pending'].includes(message.status) && message.content?.trim())
      .slice(-40).map(message => {
        let content=message.content;
        if(message.kind==='rework'){
          const target=[message.projectName,message.taskTitle].filter(Boolean).join(' · ');
          const scope=(message.impact?.lines || []).map(([label,tasks])=>label+' '+tasks);
          content=['[此前提交的任务修改'+(target?' · '+target:'')+']',content,...scope].join('\n');
        }
        return {role:message.role,content:content.slice(0,12000)};
      });
  }

  async function reply(personId, userId, retryId) {
    const store = root.DJPeople;
    if (pending.has(personId)) return;
    pending.set(personId, userId);
    let responseId;
    try {
      const person = store.get(personId);
      if (!person) throw Error('成员不存在');
      const messages = chatHistory(store.messages(personId), userId);
      if (retryId) {
        const failed = store.messages(personId).find(item => item.id === retryId);
        if (failed?.status !== 'error' || failed.replyTo !== userId) return;
        responseId = retryId;
        store.updateMessage(personId, responseId, {status:'pending', error:''});
      } else {
        if (store.messages(personId).some(item => item.role === 'assistant' && item.replyTo === userId)) return;
        responseId = store.append(personId, {role:'assistant', kind:'chat', replyTo:userId, content:'', status:'pending'}).id;
      }
      const {id, name, role, functionLabel, modelProvider, model} = person;
      const response = await root.fetch('/api/agent', {
        method:'POST', headers:{'Content-Type':'application/json'}, signal:AbortSignal.timeout(300000),
        body:JSON.stringify({operation:'chat',input:{agent:{id,name,role,functionLabel,modelProvider,model},messages}})
      });
      const result = await response.json();
      if (!response.ok || result.source !== 'api' || !result.output?.content?.trim())
        throw Error(result.error?.message || '未收到模型回复，请检查模型连接后重试');
      store.updateMessage(personId, responseId, {status:'sent', content:result.output.content.trim(),error:''});
    } catch (error) {
      if (!responseId) throw error;
      const message = error.name === 'TimeoutError' ? '回复超时，可以重试。' : error.message || '连接中断';
      store.updateMessage(personId,responseId,{status:'error',error:message});
    } finally {
      pending.delete(personId);
      root.document?.dispatchEvent(new CustomEvent('relay-person-reply-finished',{detail:personId}));
    }
  }

  function submitRework(personId, target, reason) {
    const {project, task} = target;
    const runtime = root.DJWorkflow.getRuntime();
    const member = root.DJPeople.memberships(personId).some(item =>
      item.project === project && item.lane === task.lane);
    if (!member || !project.tasks.includes(task) || runtime?.project !== project || project.archived) throw Error('项目或成员已变化，请重新选择任务');
    if (!eligibleStates.has(task.state)) throw Error('请等待这项任务完成后再修改');
    if (!reason.trim() || reason.length > 800) throw Error('修改要求须为 1–800 个字符');
    const at = new Date().toISOString();
    const impact = root.DJExecution.reworkPreview(project, task.id);
    const message = root.DJPeople.append(personId, {at, role:'user',kind:'rework',content:reason,impact,
      projectId:project.id, projectName:project.name, taskId:task.id, taskTitle:task.title});
    const chats = ((project.workflow.agentChats ??= {})[task.lane] ??= []);
    chats.push({id:message.id, personMessageId:message.id, personId, taskId:task.id, content:reason, at});
    try {
      if (!runtime.retry(task.id,reason)) throw Error('任务暂时无法执行');
    } catch (error) {
      chats.pop();
      root.DJPeople.updateMessage(personId,message.id,{status:'error',error:error.message});
      throw error;
    }
    runtime.start();
  }

  function node(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function button(cls, label) {
    const el = node('button', cls, label);
    el.type = 'button';
    return el;
  }
  function portrait(person) {
    const pic = node('span','wf-dm-avatar');
    pic.setAttribute('aria-hidden','true');
    if (root.DotAgents?.characters?.[person.avatarLane]) pic.append(root.DotAgents.create(person.avatarLane, person.appearance));
    else pic.textContent = person.name.slice(0,1);
    return pic;
  }
  function choice(label, id) {
    const option = node('option','',label);
    option.value = id;
    return option;
  }

  function open({personId, project:origin, lane, taskId, parent, mode='chat', draft}) {
    const store = root.DJPeople, person = store.get(personId);
    if (!person) return;
    const panel = node('dialog','wf-person-chat wf-dm');
    panel.dataset.personId = personId;
    panel.setAttribute('aria-label','与'+person.name+'的私聊');
    const head = node('header'), heading = node('h2');
    const profile = button('wf-profile-link','');
    const title = node('span','wf-dm-identity');
    const name = node('span','wf-profile-name');
    const role = node('span','wf-dm-status');
    title.append(name,role);
    const profileArrow = node('span','person-profile-arrow','›');
    profileArrow.setAttribute('aria-hidden','true');
    profile.append(portrait(person), title, profileArrow);
    profile.onclick = () => root.DJPeopleUI.openProfile({personId,parent:panel});
    heading.append(profile);head.append(heading);
    const thread = node('div','person-thread wf-chat-thread');
    thread.setAttribute('role','log');thread.setAttribute('aria-label','长期私聊');
    const foot = node('footer','person-foot');
    const form = node('form','person-compose');
    const field = node('textarea','person-chat-input');
    field.rows=1;field.maxLength=12000;field.placeholder='发消息…';field.setAttribute('aria-label','私聊消息');
    field.value = draft ?? store.draft(personId);
    const send = button('person-chat-send','发送');send.type='submit';
    const switchMode = button('person-mode-switch','修改任务');
    switchMode.dataset.modifyTask='';
    const toolbar = node('div','person-chat-toolbar');toolbar.append(switchMode);
    const targets = node('div','person-targets');
    const projectSelect = node('select'), taskSelect = node('select');
    projectSelect.dataset.targetProject='';taskSelect.dataset.targetTask='';
    projectSelect.setAttribute('aria-label','修改的项目');taskSelect.setAttribute('aria-label','修改的任务');
    const consequence = node('div','person-impact');
    consequence.setAttribute('aria-live','polite');
    const confirm = button('person-confirm','确认修改');confirm.dataset.reworkConfirm='';
    const changeProject = button('person-switch-project','切换到该项目');changeProject.dataset.switchTargetProject='';
    const reasonNote = node('p','person-target-note');
    targets.append(projectSelect,taskSelect,consequence,reasonNote,changeProject,confirm);
    const error = node('div','person-chat-error');error.setAttribute('role','alert');
    form.append(field,send);foot.append(toolbar,targets,form,error);panel.append(head,thread,foot);

    let forced = mode === 'rework' ? 'rework' : null;
    let manualProject, manualTask, target;
    if (mode==='rework' && origin && taskId) {manualProject=origin.id; manualTask=taskId;}
    let lastPreview='', committing=false, renderedHistory='', firstPaint=true, previousPerson='';
    const assigned = () => store.memberships(personId).filter(item=>!item.project.archived && item.project.workflow);
    function candidates() {
      const work = assigned();
      const projects = [...new Set(work.map(item=>item.project))];
      const tasksFor = project => {
        const lanes = work.filter(item=>item.project===project).map(item=>item.lane);
        return project.tasks.filter(task=>lanes.includes(task.lane));
      };
      return {projects,tasksFor};
    }
    function automatic() {
      if (forced) return forced==='rework';
      const {projects,tasksFor}=candidates();
      return taskRequest(field.value,projects.flatMap(p=>tasksFor(p).map(t=>t.title)));
    }
    function preview(target) {
      const affected=root.DJRuntime.affectedTaskIds(target.project,target.task.id);
      const impact=root.DJExecution.reworkPreview(target.project,target.task.id);
      const versions=target.project.tasks.filter(t=>affected.has(t.id)).map(t=>[t.id,t.state,target.project.workflow.results[t.id]?.version]);
      return {impact,key:JSON.stringify([target.project.id,target.task.id,impact,versions])};
    }
    function updateForm() {
      const editing = automatic(), text=field.value.trim();
      const {projects,tasksFor} = candidates();
      switchMode.hidden = !editing && !projects.some(p=>tasksFor(p).length);
      switchMode.textContent = editing ? '作为普通消息' : '修改任务';
      switchMode.setAttribute('aria-pressed',String(editing));
      targets.hidden=!editing;send.hidden=editing;
      field.placeholder=editing?'写下修改要求…':'发消息…';
      send.disabled=!text || pending.has(personId);
      if (!editing) return;
      target=resolveTarget(projects,tasksFor,text,origin?.id,taskId,manualProject,manualTask);
      const {project,task}=target;
      projectSelect.replaceChildren(choice('选择项目',''),...projects.map(p=>choice(p.name,p.id)));
      projectSelect.value=project?.id || '';
      const tasks=project?tasksFor(project):[];
      taskSelect.replaceChildren(choice('选择任务',''),...tasks.map(t=>choice(t.title,t.id)));
      taskSelect.value=task?.id || '';taskSelect.disabled=!tasks.length;
      consequence.replaceChildren();lastPreview='';
      confirm.hidden=true;changeProject.hidden=true;
      let note='';
      if (!projects.length) note='该成员还没有可修改的项目任务。';
      else if (project && !tasks.length) note='该成员在这个项目中还没有任务。';
      if (task) {
        const {impact,key}=preview(target);
        lastPreview=key;
        for (const [label,value] of impact.lines) {
          const line=node('p');line.append(node('strong','',label+' '),document.createTextNode(value));consequence.append(line);
        }
        const current=root.DJWorkflow.getRuntime();
        if(current?.project!==project){
          changeProject.hidden=false;
          const active=current?.project || (typeof activeProject==='undefined'?null:activeProject);
          if(active?.workflow?.mode==='running' || active?.eda?.mode==='running')note='切换项目会暂停当前项目。';
        } else {
          confirm.hidden=false;confirm.textContent='确认'+impact.label;
          const ready=eligibleStates.has(target.task.state);
          confirm.disabled=committing||!ready||!text||text.length>800;
          if (!ready) note=target.task.state==='doing'?'任务执行中，完成后可修改。':'有任务产出后可在这里发起修改。';
          else if(text.length>800)note='修改要求最多 800 个字符。';
        }
      }
      reasonNote.textContent=note;reasonNote.hidden=!note;
    }
    function resizeField(){
      field.style.height='auto';field.style.height=Math.min(Math.max(26,field.scrollHeight),100)+'px';
    }
    function messages() {
      const history=store.messages(personId);
      const signature=JSON.stringify([history,pending.has(personId)]);
      if(signature===renderedHistory)return;
      renderedHistory=signature;
      const atEnd=firstPaint||thread.scrollHeight-thread.scrollTop-thread.clientHeight<48;
      const fragment=document.createDocumentFragment();let day='';
      const answered=new Set(history.filter(m=>m.role==='assistant').map(m=>m.replyTo));
      if(!history.length)fragment.append(node('p','person-empty','还没有消息'));
      for(const m of history){
        const stamp=new Date(m.at??NaN);
        if(Number.isFinite(stamp.getTime()) && stamp.toDateString()!==day){
          day=stamp.toDateString();const time=node('time','wf-dm-time',stamp.toLocaleDateString('zh-CN',{year:'numeric',month:'short',day:'numeric'}));
          time.dateTime=stamp.toISOString();fragment.append(time);
        }
        const article=node('article','person-message '+(m.role==='user'?'outgoing':'incoming'));
        article.dataset.messageId=m.id;
        if(m.role==='assistant')article.append(portrait(store.get(personId)));
        const body=node('div','person-message-body');
        if(m.status==='error' && m.kind==='chat' && m.role==='assistant'){
          const issue=node('span','person-chat-error',m.error||'未收到回复');
          const retry=button('person-retry','重试');retry.disabled=pending.has(personId);
          retry.onclick=()=>reply(personId,m.replyTo,m.id).catch(e=>{error.textContent=e.message;});
          body.append(issue,retry);
        } else if(m.status==='pending') body.append(node('span','person-pending','正在回复…'));
        else body.append(node('div','person-bubble',m.content));
        if(m.kind==='rework'){
          const p=store.memberships(personId).find(item=>item.project.id===m.projectId)?.project;
          const task=p?.tasks.find(t=>t.id===m.taskId);
          const context=[m.projectName||p?.name,m.taskTitle||task?.title].filter(Boolean).join(' · ');
          body.append(node('span','person-message-context','任务修改'+(context?' · '+context:'')));
          if(m.status==='error') body.append(node('span','person-chat-error',m.error||'任务修改未送达'));
        }else if(m.role==='user' && !answered.has(m.id) && !pending.has(personId)){
          const retry=button('person-retry','获取回复');
          retry.onclick=()=>reply(personId,m.id).catch(e=>{error.textContent=e.message;});
          body.append(retry);
        }
        article.append(body);fragment.append(article);
      }
      thread.replaceChildren(fragment);
      if(atEnd)thread.scrollTop=thread.scrollHeight;
      firstPaint=false;
    }
    function paint(){
      if(!panel.open)return;
      const p=store.get(personId);
      if(!p){root.RelayPanels.close(panel);return;}
      const identity=JSON.stringify([p.name,p.functionLabel,p.appearance,p.avatarLane]);
      if(identity!==previousPerson){
        previousPerson=identity;
        name.textContent=p.name;role.textContent=p.functionLabel||'';
        profile.firstElementChild.replaceWith(portrait(p));
        profile.setAttribute('aria-label','查看'+p.name+'的资料');
        panel.setAttribute('aria-label','与'+p.name+'的私聊');
        if(/^#[\da-f]{6}$/i.test(p.appearance?.color))panel.style.setProperty('--dm-member',p.appearance.color);
      }
      messages();updateForm();
    }
    switchMode.onclick=()=>{
      forced=automatic()?'chat':'rework';
      error.textContent='';updateForm();field.focus();
    };
    projectSelect.onchange=()=>{manualProject=projectSelect.value;manualTask=undefined;updateForm();};
    taskSelect.onchange=()=>{manualProject=projectSelect.value;manualTask=taskSelect.value;updateForm();};
    function saveDraft(){
      try{store.setDraft(personId,field.value);}catch(e){error.textContent=e.message;}
    }
    if(draft!==undefined)saveDraft();
    field.addEventListener('input',()=>{
      error.textContent='';saveDraft();
      if(!field.value.trim()&&forced==='chat')forced=null;
      updateForm();resizeField();
    });
    field.addEventListener('keydown',event=>{
      if(event.key!=='Enter'||event.shiftKey||event.isComposing||event.keyCode===229)return;
      event.preventDefault();
      if(automatic()){
        (confirm.hidden ? (changeProject.hidden?taskSelect:changeProject) : confirm).focus();
      }else if(!send.disabled)form.requestSubmit();
    });
    function clearDraft(){
      field.value='';forced=null;manualProject=manualTask=undefined;saveDraft();resizeField();updateForm();
    }
    form.onsubmit=event=>{
      event.preventDefault();
      if(automatic()||pending.has(personId)||!field.value.trim())return;
      try {
        const user=store.append(personId,{role:'user',kind:'chat',content:field.value.trim()});
        clearDraft();reply(personId,user.id).catch(e=>{error.textContent=e.message;});
        thread.scrollTop=thread.scrollHeight;
      }catch(e){error.textContent=e.message;}
    };
    changeProject.onclick=()=>{
      if(!target?.task)return;
      const content=field.value;
      if(switchProject(target.project.id)){
        open({personId,project:target.project,lane:target.task.lane,taskId:target.task.id,mode:'rework',draft:content});
      }
    };
    confirm.onclick=()=>{
      if(committing||confirm.disabled||!automatic())return;
      if(!target?.task)return;
      try{
        if(preview(target).key!==lastPreview){updateForm();error.textContent='任务状态已变化，请重新核对范围。';return;}
        committing=true;confirm.disabled=true;
        submitRework(personId,target,field.value.trim());
        error.textContent='';clearDraft();thread.scrollTop=thread.scrollHeight;
      }catch(e){error.textContent=e.message;}finally{committing=false;updateForm();}
    };
    const unsubscribe=store.subscribe(event=>{if(event.type==='members'||event.personId===personId)paint();});
    const runtimeOff=root.DJWorkflow.getRuntime()?.subscribe(()=>{if(panel.open && automatic())updateForm();});
    const finished=event=>{if(event.detail===personId)paint();};
    document.addEventListener('relay-person-reply-finished',finished);
    panel.addEventListener('relay-panel-resume',paint);
    panel.addEventListener('relay-panel-dismiss',()=>{
      unsubscribe();runtimeOff?.();document.removeEventListener('relay-person-reply-finished',finished);panel.remove();
    },{once:true});
    root.RelayPanels.open(panel,{parent});paint();resizeField();
    return panel;
  }

  function beginTask({project,lane,taskId,parent,draft}){
    const person=root.DJPeople.forMember(project,lane);
    if(person)return open({personId:person.id,project,lane,taskId,parent,draft,mode:'rework'});
  }
  const api={open,beginTask};
  if(typeof module==='object'&&module.exports)module.exports={taskRequest,resolveTarget,chatHistory,reply,submitRework};
  root.DJPersonChat=api;
})(globalThis);
