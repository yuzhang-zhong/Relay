(function(root){
  'use strict';
  let runtime=null,patrol=null,projectRef=null,frame=null;
  const pending=[],reactionTimers=new Map();
  function reactToJudge(event){
    if(event.type!=='judge-encounter'||projectRef!==activeProject)return;
    const lane=event.lane??projectRef.tasks.find(task=>task.id===event.taskId)?.lane;
    const token=tokens.get(lane);if(!token||token.classList.contains('drag-avatar'))return;
    const previous=reactionTimers.get(token);if(previous)clearTimeout(previous);
    token.dataset.judgeReaction='startled';
    token.dataset.judgeReduced=String(reduced.matches||agentMotionPaused||document.hidden);
    token.style.setProperty('--judge-look',event.side===-1?'-2.5px':'2.5px');
    reactionTimers.set(token,setTimeout(()=>{delete token.dataset.judgeReaction;delete token.dataset.judgeReduced;reactionTimers.delete(token);},1350));
  }
  function clearReactions(){for(const [token,timer] of reactionTimers){clearTimeout(timer);delete token.dataset.judgeReaction;delete token.dataset.judgeReduced;}reactionTimers.clear();}
  function schedule(project,event){
    if(project!==activeProject)return;
    if(event)pending.push(event);
    if(frame!==null)return;
    frame=requestAnimationFrame(()=>{
      frame=null;
      if(project!==activeProject)return;
      for(const task of project.tasks)if(task.state==='doing')project.placements[task.lane]=task.id;
      render();persistWorkspace();
      for(const item of pending.splice(0))animate(item);
    });
  }
  function animate(event){
    const task=projectRef?.tasks.find(item=>item.id===event.taskId);
    if(!task)return;
    if(event.type==='task-completed')dotMotion.play(task.lane,'proud',2);
    if(event.type==='task-error')dotMotion.play(task.lane,'oops',2);
    if(event.type==='task-started'){
      const source=directDependencies(projectRef,task).find(item=>item.lane!==task.lane&&item.state==='done');
      if(source){const ids=Object.keys(projectRef.roles);cooperation.handoff({from:source.lane,to:task.lane,direction:Math.sign(ids.indexOf(task.lane)-ids.indexOf(source.lane)),key:'wf-'+(event.id??event.at??Date.now())+'-'+task.id});}
    }
  }
  function attach(project){
    if(!project.workflow)return;
    projectRef=project;project.placements??={};
    runtime=DJRuntime.create({project,minVisibleMs:650,onChange:(_snapshot,event)=>schedule(project,event)});
    if(root.DJPatrol){
      patrol=DJPatrol.create({board,project,runtime,controls:get('workflow-patrol-controls'),getTaskElement:id=>cards.get(id)?.node,getAgentElement:id=>tokens.get(id),onEvent:event=>{if(project!==activeProject||projectRef!==project)return;reactToJudge(event);root.DJExecution?.refresh?.();schedule(project);},onRework:(id,reason)=>{if(project!==activeProject||projectRef!==project)return false;const wasPaused=project.workflow.mode==='paused';const accepted=runtime?.retry(id,reason);if(accepted&&!wasPaused)runtime.start();return accepted;}});
    }
    syncMotion();
  }
  function detach(){
    clearReactions();
    for(const card of cards.values()){card.handoff?.remove();card.handoff=null;}
    if(frame!==null)cancelAnimationFrame(frame);frame=null;pending.length=0;
    if(runtime&&projectRef?.workflow.mode==='running')runtime.pause();
    if(frame!==null)cancelAnimationFrame(frame);frame=null;pending.length=0;
    runtime?.destroy();patrol?.destroy();runtime=null;patrol=null;projectRef=null;
    root.DJExecution?.close?.();
    get('workflow-patrol-controls')?.replaceChildren();
  }
  function create(existing,parent){
    let seed=existing;
    if(existing?.eda)seed={name:existing.name,workflow:{goal:existing.name+'：认识数据、检查质量、分析分布并整理结论。',inputs:[{id:'orders-csv',name:'orders.csv',type:'text/csv',content:edaEngine.sampleCsv}]}};
    DJPlanner.open({project:seed,parent,onCreate(project){
      if(workspace.projects.some(item=>item.id===project.id))project.id=idFor('workflow');
      workspace.projects.push(project);switchProject(project.id);persistWorkspace();
      runtime?.start();patrol?.start();
    }});
  }
  function requestReview(id){const accepted=patrol?.requestReview(id)??false;if(accepted)report('哨兵正在复核此节点');return accepted;}
  function openTask(id,parent){return DJExecution.open({project:activeProject,taskId:id,runtime,onReview:requestReview,parent});}
  // A finished result owns its input versions. For a running task only the
  // dispatch event proves receipt; a ready upstream result is just available.
  function handoffRecord(project,task){
    const workflow=project.workflow;
    const output=workflow.results[task.id];
    const dispatch=!output&&['doing','error'].includes(task.state)&&task.startedAt
      ?workflow.events.findLast(event=>event.type==='task-started'&&event.taskId===task.id&&event.startedAt===task.startedAt)
      :null;
    const consumed=Boolean(output||dispatch);
    const pinned=output?.inputVersions??dispatch?.inputVersions;
    const ids=consumed&&pinned?Object.keys(pinned):(task.needs??[]);
    const entries=ids.map(id=>{
      const source=project.tasks.find(item=>item.id===id);
      const current=workflow.results[id];
      const version=consumed?pinned?.[id]:(source?.state==='done'?current?.version:null);
      const result=version==null?null:current?.version===version?current:
        workflow.versions[id]?.find(item=>item.version===version);
      const member=workflow.resultAuthors?.[id+'-v'+version]??project.roles[source?.lane]??'未知成员';
      return {id,taskTitle:source?.title??id,member,
        version,result,available:Boolean(source&&result)};
    });
    return {entries,consumed,status:output?'已引用':dispatch?'已收到':'待接收',outputVersion:output?.version};
  }
  let handoffDialog=null;
  function openHandoff(project,task){
    if(project!==activeProject)return;
    const record=handoffRecord(project,task);
    if(!handoffDialog){
      handoffDialog=element('dialog','dialog workflow-handoff-dialog');
      handoffDialog.setAttribute('aria-labelledby','workflow-handoff-title');
      document.body.append(handoffDialog);
    }
    const title=element('h2','','交接记录');
    title.id='workflow-handoff-title';
    const context=task.title+(record.outputVersion?' v'+record.outputVersion:'');
    const list=element('ul','workflow-handoff-list');
    for(const entry of record.entries){
      const row=element('li','');
      const status=entry.version==null?(record.consumed?'版本未记录':'等待上游交付'):
        record.status+' · v'+entry.version+(entry.available?'':' · 已不可用');
      row.append(element('span','workflow-handoff-state',status),
        element('strong','',entry.member+' · '+entry.taskTitle));
      if(entry.result?.summary)row.append(element('p','',entry.result.summary));
      if(entry.available){
        const link=button('workflow-handoff-source','查看产物 v'+entry.version);
        link.setAttribute('aria-label','查看'+entry.member+'的'+entry.taskTitle+' v'+entry.version);
        link.addEventListener('click',()=>{
          DJExecution.open({project,taskId:entry.id,runtime,onReview:requestReview,version:entry.version,revealArtifact:true,parent:handoffDialog});
        });
        row.append(link);
      }
      list.append(row);
    }
    const dismiss=button('secondary','关闭');
    dismiss.dataset.panelDismiss='';
    dismiss.addEventListener('click',()=>root.RelayPanels.close(handoffDialog));
    handoffDialog.replaceChildren(title,element('p','workflow-handoff-context',context),list,dismiss);
    root.RelayPanels.open(handoffDialog);
  }
  function paintHandoffs(project){
    for(const task of project.tasks){
      const card=cards.get(task.id);
      if(!card)continue;
      const {entries,status,consumed}=handoffRecord(project,task);
      const versioned=entries.filter(entry=>entry.version!=null);
      if(!entries.length||(!consumed&&!versioned.length)){
        card.handoff?.remove();
        card.handoff=null;
        continue;
      }
      const label=task.title+'的交接记录：'+entries.map(entry=>
        entry.member+' · '+entry.taskTitle+' · '+(entry.version!=null?status+' v'+entry.version:consumed?'版本未记录':'待交付')
      ).join('；');
      if(!card.handoff){
        card.handoff=button('workflow-handoff-link');
        card.handoffCount=element('span','handoff-count');
        card.handoff.append(icon('handoff'),card.handoffCount);
        card.handoff.addEventListener('click',()=>openHandoff(project,task));
        card.node.append(card.handoff);
      }
      card.handoffCount.textContent=String(entries.length);
      card.handoff.dataset.hint='交接 · '+entries.length+' 项来源';
      card.handoff.setAttribute('aria-label',label);
      card.handoff.title=label;
    }
  }
  function openAgent(lane){
    updateSelection(null);
    const person=root.DJPeople.forMember(activeProject,lane);
    if(person)return root.DJPersonChat.open({personId:person.id,project:activeProject,lane});
  }
  function editableLane(project,lane){
    if(project!==activeProject)throw Error('请在当前项目修改成员');
    if(!project.workflow||!Object.hasOwn(project.roles,lane))throw Error('成员不存在');
    if(project.tasks.some(task=>task.lane===lane&&task.state==='doing'))throw Error('请等待这名成员完成当前任务');
  }
  function agentProfile(project,lane){
    if(!project?.workflow||!Object.hasOwn(project.roles,lane))return null;
    const agent=project.workflow.agents?.find(item=>item.id===lane);
    const role=agent?.role||project.agentFunctions?.[lane]||DotAgentIdentity.genericRoles[lane]||'专项处理';
    return {...agent,id:lane,name:agent?.name||project.roles[lane],role,
      functionLabel:agent?.functionLabel||project.agentFunctions?.[lane]||DotAgentIdentity.functionLabel(role)};
  }
  function updateAgentProfile(project,lane,changes={}){
    editableLane(project,lane);
    const run=project.workflow,agent=run.agents?.find(item=>item.id===lane);
    const previous=agentProfile(project,lane);
    const profile={};
    for(const key of ['name','role','functionLabel']){
      const value=Object.hasOwn(changes,key)?changes[key]:previous[key];
      profile[key]=typeof value==='string'?value.trim():'';
    }
    if(!profile.name||profile.name.length>16)throw Error('成员名字须为 1–16 个字符');
    if(Object.entries(project.roles).some(([id,name])=>id!==lane&&name.trim().toLowerCase()===profile.name.toLowerCase()))throw Error('成员名字不能重复');
    if(!profile.role||profile.role.length>80)throw Error('职责须为 1–80 个字符');
    if(!/^\p{Script=Han}{3,5}$/u.test(profile.functionLabel))throw Error('功能说明须为 3–5 个汉字');
    if(profile.name!==previous.name){
      for(const task of project.tasks.filter(item=>item.lane===lane)){
        const outputs=[...(run.versions?.[task.id]??[]),run.results?.[task.id]];
        for(const output of outputs){
          if(!Number.isInteger(output?.version)||output.version<1)continue;
          (run.resultAuthors??={})[task.id+'-v'+output.version]??=previous.name;
        }
      }
    }
    const member=agent??{id:lane};
    if(!agent)(run.agents??=[]).push(member);
    Object.assign(member,profile);
    project.roles[lane]=profile.name;
    (project.agentFunctions??={})[lane]=profile.functionLabel;
    if(Object.keys(profile).some(key=>profile[key]!==previous[key])){
      (run.events??=[]).push({id:idFor('agent-profile'),at:new Date().toISOString(),type:'agent-profile-changed',lane,label:profile.name+' 更新了成员资料'});
    }
    root.DJPeople?.syncMember?.(project,lane,Object.keys(changes).filter(key=>Object.hasOwn(profile,key)));
    persistWorkspace();render();DJExecution.refresh();
    return member;
  }
  function configureAgent(project,lane,{provider,model}){
    editableLane(project,lane);
    if(!['codex','openai','anthropic','google','api'].includes(provider)||typeof model!=='string'||model&&!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,99}$/.test(model))throw Error('模型配置无效');
    const run=project.workflow;
    let member=run.agents?.find(item=>item.id===lane);
    if(!member){
      member=agentProfile(project,lane);
      (run.agents??=[]).push(member);
    }
    member.modelProvider=provider;member.model=model;
    root.DJPeople?.syncMember?.(project,lane,['model','modelProvider']);
    (run.events??=[]).push({id:idFor('model'),at:new Date().toISOString(),type:'agent-model-changed',lane,label:member.name+' 更新模型'});
    persistWorkspace();DJExecution.refresh();
  }
  function drop(id){
    updateSelection(null);
    Promise.resolve(DJExecution.drop({project:activeProject,taskId:id,runtime,onReview:requestReview})).catch(error=>report(error.message));
    requestAnimationFrame(layoutPets);
    return true;
  }
  function run(){
    const mode=projectRef?.workflow.mode;
    if(mode==='running')runtime.pause();
    else if(mode==='paused')runtime.resume();
    else if(mode==='done')openOverview();
    else if(mode==='waiting'||mode==='error'){
      const task=projectRef.tasks.find(item=>['held','error'].includes(item.state));
      if(task)openTask(task.id);else {
        const gate=projectRef.stages.find(stage=>stage.requiresApproval&&!stage.approved&&projectRef.tasks.filter(task=>task.stage===stage.id).every(task=>task.state==='done'));
        if(gate){const row=[...get('milestones').children].find(item=>item.dataset.stage===gate.id);row?.scrollIntoView({block:'nearest',behavior:reduced.matches?'auto':'smooth'});row?.querySelector('button')?.focus();report('请确认「'+gate.name+'」检查点后继续');}
        else runtime.start();
      }
    }else runtime.start();
  }
  function paint(){
    const provider=get('execution-provider');
    if(provider){
      const workflow=activeProject?.workflow,config=root.DJExecutionConfig??{},labels={codex:'Codex',openai:'OpenAI',anthropic:'Claude',google:'Gemini',api:'兼容 API'};
      const assigned=[...new Set([workflow?.executionProvider,...(workflow?.agents??[]).map(agent=>agent.modelProvider)].filter(id=>Object.hasOwn(labels,id)))];
      const option=[...(provider.options??[])].find(item=>item.value==='api');
      if(option){
        option.textContent=assigned.length?'模型团队':config.label||'模型 API';
        option.disabled=!assigned.length&&!config.configured;
        const details=[];
        if(Object.hasOwn(labels,workflow?.executionProvider))details.push('编排与复核：'+labels[workflow.executionProvider]);
        if(assigned.length)details.push('团队服务：'+assigned.map(id=>labels[id]).join('、'));
        option.title=details.join('\n')||config.message||config.label||'模型 API';
        provider.title='只影响后续执行；已有产物保留'+(details.length?'\n'+details.join('\n'):'');
      }
      provider.hidden=!workflow;provider.value=workflow?.source??'local-demo';provider.disabled=workflow?.mode==='running';
    }
    const project=activeProject,isWorkflow=Boolean(project.workflow);
    get('workflow-run').hidden=!isWorkflow||project.workflow?.mode==='done';
    get('workflow-records').hidden=!isWorkflow;
    get('workflow-patrol-controls').hidden=!isWorkflow;
    get('workflow-notice').hidden=true;
    get('workflow-replan').hidden=false;
    get('workflow-replan').textContent=isWorkflow?'另起计划':'重新编排';
    if(!isWorkflow)return;
    const mode=project.workflow.mode;
    get('new-task').hidden=true;
    get('workflow-run').textContent=({ready:'开始执行',running:'暂停',paused:'继续执行',waiting:'查看待办',error:'处理问题',done:'查看产物'})[mode]??'开始执行';
    const broadcast=(project.workflow.judgeMessages??[]).filter(item=>item.target==='broadcast'&&project.workflow.results?.[item.taskId]?.version===item.version).at(-1);
    if(broadcast&&broadcast.verdict!=='pass'){get('workflow-notice').textContent='巡场广播 · '+broadcast.summary;get('workflow-notice').hidden=false;}
    for(const agent of project.workflow.agents??[]){
      const token=tokens.get(agent.id);if(!token)continue;
      const signature=JSON.stringify(agent.appearance??{});
      if(token.dataset.appearance!==signature){token.replaceChildren(DotAgents.create(agent.id,agent.appearance));token.dataset.appearance=signature;}
      token.dataset.personality=agent.personality??'steady';
      token.title=roleCaption(agent.id)+' · 沿轨道拖动安排任务；双击查看当前任务';
    }
    paintHandoffs(project);
    patrol?.sync();syncMotion();
  }
  function mood(id,task){
    const mode=activeProject.workflow.mode;
    if(task?.state==='error')return 'error';
    if(task?.state==='held')return 'review';
    if(mode==='paused')return 'paused';
    if(task?.state==='blocked')return 'review';
    return task?.state==='doing'?'working':task?.state==='done'?'done':'idle';
  }
  function taskLabel(task){
    const result=activeProject.workflow.results?.[task.id];
    if(task.state==='done')return '已完成';
    if(task.state==='doing')return activeProject.workflow.mode==='paused'?'已暂停':task.activity==='result-ready'?'正在整理产物':'执行中';
    if(task.state==='held')return result?.status==='draft'?'草稿待确认':'已挂起';
    if(task.state==='blocked')return task.blockedStage?'等待检查点':'等待前序';
    if(task.state==='error')return '执行遇到问题';
    return task.priority?'已优先安排':'待执行';
  }
  function taskGlyph(task){
    if(task.state==='doing'){
      if(activeProject.workflow.mode==='paused')return 'taskPause';
      return task.activity==='result-ready'?'taskSave':'taskDoing';
    }
    if(task.state==='held')return activeProject.workflow.results?.[task.id]?.status==='draft'?'taskReview':'taskPause';
    if(task.state==='blocked')return task.blockedStage?'taskReview':'taskWait';
    if(task.state==='done')return 'taskDone';
    if(task.state==='error')return 'taskError';
    return task.priority?'taskPriority':'taskTodo';
  }
  function approve(stageId){runtime?.approveStage(stageId);}
  function syncMotion(){const quiet=reduced.matches||agentMotionPaused||document.hidden;patrol?.setReducedMotion(quiet);if(quiet)for(const [token] of reactionTimers)token.dataset.judgeReduced='true';}
  let overview=null;
  function eventDescription(event){
    const task=activeProject.tasks.find(item=>item.id===event.taskId),title=task?.title??'';
    const stage=activeProject.stages.find(item=>item.id===event.stageId);
    const label=({
      'run-started':'开始执行','run-paused':'已暂停','run-completed':'本轮任务已完成','run-waiting':'等待处理或确认',
      'task-started':'开始处理','task-organizing':'产物已生成，正在整理','task-completed':'完成交付','task-draft':'草稿待确认',
      'task-error':'执行遇到问题','task-rework':'返工','task-prioritized':'已优先安排','task-held':'已挂起','task-released':'继续处理',
      'task-accepted':'已接受草稿','stage-approved':'已确认检查点','cleaning-rule-changed':'已更新清洗规则'
    })[event.type]??event.label??'状态更新';
    const subject=title||stage?.name||'';
    const note=event.type==='task-rework'?event.reason:event.type==='task-error'?event.message:null;
    const time=event.at?new Date(event.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):'';
    return [time,label+(subject?' · '+subject:'')+(note?'：'+note:'')].filter(Boolean).join('  ');
  }
  function openOverview(parent){
    if(!overview){overview=document.createElement('dialog');overview.className='dialog workflow-overview';document.body.append(overview);}
    overview.replaceChildren();
    const title=element('h2','','产物与过程');title.id='workflow-overview-title';overview.setAttribute('aria-labelledby',title.id);overview.append(title);
    for(const task of activeProject.tasks){
      const result=activeProject.workflow.results?.[task.id];
      const link=button('workflow-result-row',task.title+' · '+(result?.summary??taskLabel(task)));link.addEventListener('click',()=>openTask(task.id,overview));overview.append(link);
    }
    const details=element('details',''),summary=element('summary','','执行过程');details.append(summary);
    const events=element('ol','workflow-events');
    for(const event of (activeProject.workflow.events??[]).slice(-50))events.append(element('li','',eventDescription(event)));
    details.append(events);overview.append(details);
    const close=button('secondary','关闭');close.dataset.panelDismiss='';close.addEventListener('click',()=>root.RelayPanels.close(overview));overview.append(close);
    root.RelayPanels.open(overview,{parent});
  }
  function close(){root.RelayPanels.clear();}
  root.DJWorkflow={attach,detach,create,openTask,openAgent,agentProfile,updateAgentProfile,configureAgent,drop,requestReview,run,paint,mood,taskLabel,taskGlyph,approve,syncMotion,openOverview,close,getRuntime:()=>runtime,getPatrol:()=>patrol};
})(globalThis);
