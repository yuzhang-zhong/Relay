(function(root){
  'use strict';
  let panelSequence=0;
  const conversations=new WeakMap();
  const views=new Map();
  const labels={todo:'待执行',doing:'执行中',done:'已完成',error:'执行失败',blocked:'等待前序',held:'已挂起'};
  const node=(tag,cls,text)=>{const el=document.createElement(tag);el.className=cls??'';if(text!==undefined)el.textContent=text;return el;};
  function control(text,action,cls=''){const button=node('button',cls,text);button.type='button';button.addEventListener('click',action);return button;}
  function icon(name){
    const paths={close:'M6 6l12 12M18 6 6 18',more:'M5 12h.01M12 12h.01M19 12h.01',file:'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M8 12h8M8 16h6',download:'M12 3v12M7 10l5 5 5-5M5 16v4h14v-4',send:'m5 12 7-7 7 7M12 5v14'};
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','wf-ui-icon');svg.setAttribute('aria-hidden','true');
    const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',paths[name]);svg.append(path);return svg;
  }
  function reworkPreview(project, taskId){
    const ids = root.DJRuntime.affectedTaskIds(project, taskId);
    const affected = project.tasks.filter(task => ids.has(task.id));
    const rerun = [], pending = [];
    for (const task of affected) {
      const hasRun = task.startedAt || ['doing', 'done', 'error'].includes(task.state) ||
        project.workflow.results?.[task.id] || project.workflow.versions?.[task.id]?.length;
      (hasRun ? rerun : pending).push(task.title);
    }
    const stages = new Set(affected.map(task => task.stage));
    const approvals = project.stages.filter(stage => stages.has(stage.id) && stage.requiresApproval && stage.approved);
    const lines = [];
    if (rerun.length) lines.push(['将重跑', rerun.join('、')]);
    if (pending.length) lines.push(['待首次执行', pending.join('、')]);
    if (approvals.length) lines.push(['需重新确认', approvals.map(stage => stage.name).join('、')]);
    return {lines, label: pending.length ? '执行 ' + ids.size + ' 项' : '重跑 ' + ids.size + ' 项'};
  }
  function displayContent(container,content){const pre=node('pre','wf-result-content');const text=String(content??''),lines=text.split('\n');pre.textContent=lines.slice(0,240).join('\n');container.append(pre);if(lines.length>240)container.append(node('p','wf-quiet','预览前 240 行，下载可查看完整内容。'));}
  function download(result){const format=result.format??'text',ext={text:'txt',markdown:'md',json:'json',csv:'csv'}[format]??'txt';const blob=new Blob([result.content??''],{type:{csv:'text/csv',json:'application/json',markdown:'text/markdown',text:'text/plain'}[format]+';charset=utf-8'});const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=(result.title??'产物').replace(/[<>:"/\\|?*]/g,'-')+'-v'+(result.version??1)+'.'+ext;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  function inspectVersion(project,taskId,version=null){
    const workflow=project.workflow,task=project.tasks.find(item=>item.id===taskId),current=workflow.results[taskId],versions=workflow.versions[taskId]??[];
    const requested=Number.isInteger(Number(version))&&Number(version)>0?Number(version):null;
    const result=requested===null?current:current?.version===requested?current:versions.find(item=>item.version===requested);
    const historical=Boolean(requested!==null&&(!current||current.version!==requested));
    const messages=result?(workflow.judgeMessages??[]).filter(message=>message.taskId===taskId&&Number(message.version)===result.version).slice(-3):[];
    const ids=result&&result.inputVersions?Object.keys(result.inputVersions):task?.needs??[];
    const dependencies=ids.map(id=>{
      const wanted=result?result.inputVersions?.[id]:workflow.results[id]?.version;
      const active=workflow.results[id];
      const output=wanted==null?null:active?.version===wanted?active:(workflow.versions[id]??[]).find(item=>item.version===wanted);
      return {id,title:project.tasks.find(item=>item.id===id)?.title??id,version:wanted??null,result:output??null,unrecorded:Boolean(result&&wanted==null)};
    });
    return {current,versions,result,historical,requested,messages,dependencies};
  }
  function inline(parent,text){
    for(const part of String(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/g)){
      if(part.startsWith('**')&&part.endsWith('**'))parent.append(node('strong','',part.slice(2,-2)));
      else if(part.startsWith('`')&&part.endsWith('`'))parent.append(node('code','',part.slice(1,-1)));
      else parent.append(document.createTextNode(part));
    }
  }
  function markdown(parent,text){
    const lines=String(text??'').split('\n');let list=null;
    for(let i=0;i<lines.length;i++){
      const line=lines[i].trim();if(!line){list=null;continue;}
      if(line.startsWith('```')){const code=[];while(++i<lines.length&&!lines[i].trim().startsWith('```'))code.push(lines[i]);parent.append(node('pre','wf-chat-code',code.join('\n')));continue;}
      if(line.includes('|')&&/^\s*\|?\s*:?-{3}/.test(lines[i+1]??'')){
        const cells=value=>value.trim().replace(/^\||\|$/g,'').split('|').map(c=>c.trim());
        const wrap=node('div','wf-chat-table'),table=node('table',''),head=node('tr','');for(const value of cells(line)){const cell=node('th','');inline(cell,value);head.append(cell);}table.append(head);i++;
        while(i+1<lines.length&&lines[i+1].trim().includes('|')){const row=node('tr','');for(const value of cells(lines[++i])){const cell=node('td','');inline(cell,value);row.append(cell);}table.append(row);}wrap.append(table);parent.append(wrap);continue;
      }
      if(/^[-*] |^\d+\. /.test(line)){if(!list){list=node('ul','');parent.append(list);}const item=node('li','');inline(item,line.replace(/^([-*]|\d+\.)\s+/,''));list.append(item);continue;}
      list=null;const heading=line.match(/^(#{1,6})\s+(.*)/),el=node(heading?'h3':'p','');inline(el,heading?heading[2]:line);parent.append(el);
    }
  }

  function modelControls(parent,project,agent){
    if(!agent||project.workflow.source!=='api')return;
    const section=node('details','wf-model-config'),summary=node('summary','','模型');section.append(summary);parent.prepend(section);
    const names={codex:'Codex',openai:'OpenAI',anthropic:'Claude',google:'Gemini',api:'兼容 API'};
    const updateSummary=member=>{summary.textContent='模型 · '+(names[member.modelProvider]||'默认服务')+(member.model?' / '+member.model:'');};
    updateSummary(agent);
    let loaded=false;section.addEventListener('toggle',async()=>{
      if(!section.open||loaded)return;loaded=true;agent=root.DJWorkflow.agentProfile(project,agent.id);section.replaceChildren(summary);const state=node('p','wf-quiet','读取模型…');section.append(state);
      try{const response=await fetch('/api/models?scope=all');const catalog=await response.json();if(!response.ok)throw Error(catalog.error?.message||'模型目录暂不可用');if(!section.isConnected)return;
        const providers=(catalog.providers||[]).filter(item=>item.configured);if(!providers.length)throw Error('请先在设置中连接模型服务');
        const service=node('select','wf-agent-provider'),model=node('select','wf-agent-model'),save=control('保存',()=>{}),row=node('div','wf-model-fields');service.setAttribute('aria-label','成员模型服务');model.setAttribute('aria-label','成员模型');
        for(const item of providers){const option=node('option','',item.label);option.value=item.provider;service.append(option);}service.value=agent.modelProvider||project.workflow.executionProvider||catalog.provider;
        if(!providers.some(item=>item.provider===service.value))service.selectedIndex=0;
        function fill(value=''){const item=providers.find(item=>item.provider===service.value);model.replaceChildren();if(item.provider==='codex'||item.defaultModel){const option=node('option','',item.defaultModel?'默认 · '+item.defaultModel:'Codex 默认模型');option.value='';model.append(option);}for(const candidate of item.models||[]){const option=node('option','',candidate.label||candidate.id);option.value=candidate.id;model.append(option);}if(value&&![...model.options].some(option=>option.value===value)){const option=node('option','',value);option.value=value;model.append(option);}if([...model.options].some(option=>option.value===value))model.value=value;const busy=project.tasks.some(item=>item.lane===agent.id&&item.state==='doing');service.disabled=busy;model.disabled=busy||!model.options.length;save.disabled=busy||!model.options.length;state.textContent=busy?'完成当前任务后可修改':item.error||'后续执行生效';}
        service.onchange=()=>fill();fill(!agent.modelProvider||service.value===agent.modelProvider?agent.model||'':'');
        row.append(service,model,save);section.append(row);
        save.onclick=()=>{
          try{
            const item=providers.find(item=>item.provider===service.value);
            if(!item||!model.value&&!item.defaultModel&&item.provider!=='codex')throw Error('请选择模型');
            root.DJWorkflow.configureAgent(project,agent.id,{provider:service.value,model:model.value});
            updateSummary(root.DJWorkflow.agentProfile(project,agent.id));
            state.textContent='已保存，下次执行时生效';
          }catch(e){state.textContent=e.message;}
        };
      }catch(error){state.textContent=error.message;}finally{loaded=false;}
    });
  }

  function createConversation(nested=false){
    const titleId='wf-task-title-'+(++panelSequence);
    let modal=null,context=null,unsubscribe=null,selectedVersion=null;
    let renderedSignature=null,renderedRuntime=null;
    const conversation={open,close,refresh:render};
    function ensure(){
      if(modal)return;
      modal=node('dialog','wf-task-panel');
      modal.setAttribute('aria-labelledby',titleId);
      modal.addEventListener('relay-panel-suspend',rememberView);
      modal.addEventListener('relay-panel-resume',render);
      modal.addEventListener('relay-panel-dismiss',()=>{
        rememberView();unsubscribe?.();unsubscribe=null;context=null;selectedVersion=null;
        if(nested){conversations.delete(modal);modal.remove();}
      });
      conversations.set(modal,conversation);
      document.body.append(modal);
    }
    function rememberView(){
      if(!modal?.open||!modal.dataset.task)return;
      const body=modal.querySelector('.wf-chat-thread');if(!body)return;
      views.set(modal.dataset.task,{scroll:body.scrollTop,bottom:body.scrollHeight-body.clientHeight-body.scrollTop<40,tools:!modal.querySelector('.wf-dm-tools')?.hidden,context:modal.querySelector('.wf-chat-context')?.open,artifacts:[...modal.querySelectorAll('.wf-chat-artifact[open]')].map(el=>el.dataset.version),input:modal.querySelector('.wf-input-preview:not([hidden])')?.dataset.input,model:modal.querySelector('.wf-model-config')?.open});
    }
    function runAction(action){try{action();}catch(error){const field=modal.querySelector('[role="alert"]');if(field)field.textContent=error.message;}}
    function showInput(input){
      const section=modal.querySelector('.wf-input-preview');section.replaceChildren();section.hidden=false;
      section.dataset.input=input.id;
      const top=node('div','wf-panel-row');top.append(node('strong','',input.name),control('收起',()=>{section.hidden=true;delete section.dataset.input;}));section.append(top);displayContent(section,input.content);
    }
    function renderDetails(){
      if(!context)return;const {project,taskId,runtime}=context,task=project.tasks.find(task=>task.id===taskId);if(!task)return;
      const previousScroll=modal.scrollTop;
      modal.dataset.task=project.id+'/'+taskId;
      const {current,versions,result,historical,messages,dependencies}=inspectVersion(project,taskId,selectedVersion);
      modal.replaceChildren();
      const head=node('header','wf-panel-row');head.append(node('h2',''),control('关闭',close));head.firstChild.id=titleId;modal.append(head);
      const taskPicker=node('select','wf-agent-tasks');taskPicker.setAttribute('aria-label','此 Agent 的任务');
      for(const item of project.tasks.filter(item=>item.lane===task.lane)){const option=node('option','',item.title);option.value=item.id;taskPicker.append(option);}taskPicker.value=taskId;
      taskPicker.addEventListener('change',()=>open({...context,taskId:taskPicker.value,version:null}));modal.append(taskPicker);
      modal.append(node('p','wf-quiet',historical?'历史版本 · v'+selectedVersion:labels[task.state]??task.state));
      if(!historical&&task.state==='doing')modal.append(node('p','wf-execution-status',task.activity==='result-ready'?'产物已生成，正在完成本次交付。':'正在处理输入，完成后生成可查看的产物。'));
      if(!historical&&task.error)modal.append(node('p','wf-error',task.error));
      if(!historical&&task.state==='blocked')modal.append(node('p','wf-quiet',task.blockedStage?'等待检查点确认':'等待 '+task.needs.filter(id=>project.tasks.find(t=>t.id===id)?.state!=='done').map(id=>project.tasks.find(t=>t.id===id)?.title??id).join('、')));
      if(!historical&&task.holdReason)modal.append(node('p','wf-quiet',task.holdReason));
      if(!historical&&['quality','clean'].includes(task.kind??task.id)){
        const rule=node('div','wf-cleaning-rule'),label=node('label','','重复行 '),select=node('select','');select.setAttribute('aria-label','重复行处理规则');
        for(const [value,text] of [['remove','去重，保留首条'],['keep','保留全部重复行']]){const option=node('option','',text);option.value=value;select.append(option);}
        select.value=project.workflow.settings?.duplicates??'remove';label.append(select);rule.append(label);
        const cleanTask=project.tasks.find(item=>item.kind==='clean'||item.id==='clean'),needsRework=cleanTask&&(cleanTask.state==='doing'||Boolean(project.workflow.results[cleanTask.id]));
        const apply=control(needsRework?'应用并返工':'应用规则',()=>runAction(()=>{runtime.setCleaningRule(select.value,{rework:Boolean(needsRework)});if(needsRework)runtime.start();render();}));apply.disabled=true;
        select.addEventListener('change',()=>{apply.disabled=select.value===(project.workflow.settings?.duplicates??'remove');});rule.append(apply);modal.append(rule,node('p','wf-quiet',needsRework?'修改后会重新生成清洗及后续结果，旧版本保留。':'缺失值和同编号不同内容的记录原样保留。'));
      }
      if(messages.length){const review=node('details','wf-judge-feedback');review.open=true;review.append(node('summary','','巡场结论'));for(const message of messages){review.append(node('p','',message.summary),node('p','wf-quiet',(message.version?'v'+message.version+' · ':'')+(message.target==='broadcast'?'广播':'发给负责 Agent')+(message.nextAction?' · '+message.nextAction:'')));}modal.append(review);}
      else if(result)modal.append(node('p','wf-quiet','此版本待复核'));
      const io=node('dl','wf-io'),inputs=node('dd','');io.append(node('dt','','输入'),inputs);
      for(const input of project.workflow.inputs??[])inputs.append(control(input.name,()=>showInput(input),'wf-link'));
      for(const dependency of dependencies){
        const suffix=dependency.unrecorded?' · 来源版本未记录':dependency.version!==null?' · v'+dependency.version+(dependency.result?'':' · 已不可用'):' · 待生成';
        const link=control(dependency.title+suffix,()=>createConversation(true).open({
          project,taskId:dependency.id,runtime,onReview:context?.onReview,
          version:dependency.version,revealArtifact:Boolean(dependency.result),parent:modal
        }),'wf-link');
        if(result&&!dependency.result)link.disabled=true;inputs.append(link);
      }
      if(!inputs.children.length)inputs.append(node('span','','项目目标'));
      io.append(node('dt','','产物'),node('dd','',result?result.title:'尚未生成'));modal.append(io);
      const inputPreview=node('section','wf-input-preview');inputPreview.hidden=true;modal.append(inputPreview);
      const resultSection=node('section','wf-result-section');
      if(versions.length){
        const versionRow=node('div','wf-panel-row'),label=node('label','','版本 '),select=node('select','');select.setAttribute('aria-label','选择产物版本');
        if(!result){const placeholder=node('option','','选择旧版本');placeholder.value='';placeholder.disabled=true;select.append(placeholder);}
        for(const version of [...versions].reverse()){const option=node('option','','v'+version.version+' · '+new Date(version.createdAt).toLocaleString('zh-CN'));option.value=version.version;select.append(option);}select.value=result?.version??'';
        select.addEventListener('change',()=>{selectedVersion=Number(select.value);render();});label.append(select);versionRow.append(label);
        if(result)versionRow.append(control('下载',()=>download(result)));resultSection.append(versionRow);
      }
      if(result){
        resultSection.append(node('h3','',result.summary),node('p','wf-quiet',(result.executor==='codex'?'Codex':result.source==='api'?'模型产物':result.status==='draft'?'本地草稿':'本地计算')+' · v'+result.version+(result.source==='api'&&result.status==='draft'?' · 草稿':'')+(result.acceptedByUserAt?' · 用户已接受':'')));
        displayContent(resultSection,result.content);
        const checks=Array.isArray(result.checks)?result.checks.filter(check=>typeof check==='string'||check&&typeof check==='object'):[];if(checks.length){const list=node('ul','wf-result-checks');for(const check of checks)list.append(node('li','',(check.passed?'✓ ':'· ')+(check.label??String(check))+(check.detail?'：'+check.detail:'')));resultSection.append(list);}
        const previous=versions.filter(item=>item.version<result.version).at(-1);
        if(previous){const compare=node('details','wf-version-comparison');compare.append(node('summary','','与 v'+previous.version+' 比较'));if(previous.content===result.content)compare.append(node('p','wf-quiet','内容一致'));else{const columns=node('div','wf-compare-columns');for(const item of [previous,result]){const column=node('section','');column.append(node('h4','','v'+item.version+' · '+item.summary));displayContent(column,item.content);columns.append(column);}compare.append(columns);}resultSection.append(compare);}
      }else if(historical)resultSection.append(node('p','wf-quiet','这个版本已不可用，未切换到其他结果。'));
      else if(versions.length)resultSection.append(node('p','wf-quiet','当前结果已失效，正在等待返工。上方可查看旧版本。'));
      modal.append(resultSection);
      const actions=node('div','wf-task-actions');
      if(!historical&&task.state==='done'&&context.onReview)actions.append(control('交给哨兵复核',()=>{context.onReview(taskId);close();}));
      if(historical){actions.append(control('返回当前任务',()=>{selectedVersion=null;render();}));modal.append(actions,node('p','wf-error',''));modal.lastChild.setAttribute('role','alert');modal.scrollTop=previousScroll;return;}
      if(['todo','blocked'].includes(task.state))actions.append(control('优先执行',()=>runAction(()=>{runtime.prioritize(taskId);runtime.start();}),'wf-primary'),control('挂起',()=>runAction(()=>runtime.hold(taskId))));
      if(task.state==='doing')actions.append(control('暂停此任务',()=>runAction(()=>runtime.hold(taskId))));
      if(task.state==='held'&&current?.status==='draft')actions.append(control('接受这份草稿',()=>runAction(()=>runtime.approveTask(taskId))));
      else if(task.state==='held')actions.append(control('继续此任务',()=>runAction(()=>{runtime.release(taskId);runtime.start();}),'wf-primary'));
      modal.append(actions,node('p','wf-error',''));modal.lastChild.setAttribute('role','alert');modal.scrollTop=previousScroll;
    }
    function render(){
      if(!context)return;
      const {project,taskId,runtime}=context,task=project.tasks.find(t=>t.id===taskId);if(!task)return;
      const key=project.id+'/'+taskId;
      const {result,versions,historical,messages}=inspectVersion(project,taskId,selectedVersion);
      const agent=root.DJWorkflow.agentProfile(project,task.lane);
      const name=agent?.name??project.roles[task.lane];
      const signature=JSON.stringify([key,selectedVersion,task.state,task.activity,task.error,task.blockedStage,task.blockedBy,task.holdReason,result,versions,messages,project.workflow.agentChats?.[task.lane],project.workflow.inputs,project.workflow.settings,agent,project.tasks.filter(item=>item.lane===task.lane).map(item=>[item.id,item.state])]);
      if(modal.dataset.task===key&&runtime===renderedRuntime&&signature===renderedSignature)return;
      rememberView();const view=views.get(key);
      const oldMessages=new Map([...modal.querySelectorAll('.wf-chat-message[data-message-key]')].map(el=>[el.dataset.messageKey,el]));
      const comparedVersion = modal.dataset.task === key ? modal.querySelector('.wf-version-comparison[open]')?.dataset.version : null;
      renderDetails();
      const header=modal.querySelector('header'),picker=modal.querySelector('.wf-agent-tasks'),io=modal.querySelector('.wf-io'),input=modal.querySelector('.wf-input-preview'),actions=modal.querySelector('.wf-task-actions'),version=modal.querySelector('.wf-result-section>.wf-panel-row');
      const dismiss=header.querySelector('button');
      dismiss.replaceChildren(icon('close'));dismiss.setAttribute('aria-label','关闭任务记录');dismiss.dataset.panelDismiss='';
      const body=node('div','wf-chat-thread');body.setAttribute('role','log');body.setAttribute('aria-label','任务记录');
      const history=(project.workflow.agentChats?.[task.lane]??[]).filter(m=>m.taskId===taskId);
      const outputs=historical?[result].filter(Boolean):versions.length?versions:[result].filter(Boolean);
      const entries=[...history.map(m=>({...m,who:'user'})),...outputs.map(r=>({who:'agent',at:r.createdAt,result:r}))].sort((a,b)=>String(a.at??'').localeCompare(String(b.at??'')));
      let previousDate=null;
      for(const entry of entries){
        const date=new Date(entry.at??NaN);
        if(Number.isFinite(date.getTime())){
          if(!previousDate||date.toDateString()!==previousDate.toDateString()||date-previousDate>=3600000){
            const stamp=node('time','wf-dm-time',date.toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}));
            stamp.dateTime=date.toISOString();body.append(stamp);
          }
          previousDate=date;
        }
        const message=node('article','wf-chat-message '+entry.who);
        message.dataset.messageKey=key+'/'+entry.who+'/'+(entry.result?.version??entry.at);
        message.dataset.fingerprint=JSON.stringify([entry,entry.who==='agent'?name:null]);
        message.append(node('span','wf-chat-author',entry.who==='user'?'你':name));
        const content=node('div','wf-chat-content');
        if(entry.who==='user')content.textContent=entry.content;
        else {
          const r=entry.result, bubble=node('div','wf-dm-text');
          if(r.summary){markdown(bubble,r.summary);content.append(bubble);}
          const artifact=node('details','wf-chat-artifact');
          artifact.dataset.version=String(r.version);
          const summary=node('summary','');
          summary.append(icon('file'),node('span','wf-file-title',r.title||'查看产物'),node('span','wf-file-version','v'+r.version));
          artifact.append(summary);
          const documentBody=node('div','wf-chat-document');
          if(['csv','json'].includes(r.format))documentBody.append(node('pre','wf-chat-code',r.content));
          else markdown(documentBody,r.content);
          const tools=node('div','wf-chat-message-tools'),save=control('',()=>download(r));
          save.append(icon('download'),node('span','','保存'));tools.append(save);
          if(r.execution?.provider){
            const origin=node('span','wf-chat-model',({codex:'Codex',openai:'OpenAI',anthropic:'Claude',google:'Gemini',api:'API'}[r.execution.provider]||r.execution.provider));
            origin.title=r.execution.requestedModel||'默认模型';tools.append(origin);
          }
          if(r.savedFile){const saved=node('span','','已保存到产物文件夹');saved.title=r.savedFile.path;tools.append(saved);}
          if(r.saveError)tools.append(node('span','wf-error',r.saveError));
          artifact.append(documentBody,tools);content.append(artifact);
        }
        message.append(content);body.append(message);
      }
      if(!historical&&task.state!=='done'){const waiting=task.blockedStage?'等待检查点确认':task.state==='blocked'?'等待前序产物':'尚未开始';const text=task.state==='doing'?(task.activity==='result-ready'?'产物已生成，正在保存':'正在处理 · '+task.title):task.state==='error'?'执行未完成 · '+(task.error??'请发送修改要求重试'):task.state==='held'?'任务已暂停':waiting;const progress=node('p','wf-chat-progress',text);progress.dataset.state=task.state;progress.setAttribute('role','status');body.append(progress);}
      const review=messages.at(-1);if(review){const message=node('article','wf-chat-message judge');message.dataset.messageKey=key+'/judge/'+(review.id??review.version);message.dataset.fingerprint=JSON.stringify(review);message.append(node('span','wf-chat-author','Judge'),node('p','',review.summary));body.append(message);}
      const comparison = modal.querySelector('.wf-version-comparison');
      if (comparison && result) {
        comparison.dataset.version = String(result.version);
        comparison.open = comparedVersion === comparison.dataset.version;
        const previous = versions.filter(item => item.version < result.version).at(-1);
        comparison.querySelector('summary').textContent = '比较 v' + previous.version + ' 与 v' + result.version;
        body.append(comparison);
      }
      const info=node('details','wf-chat-context');info.append(node('summary','','输入与版本'));if(io)info.append(io);if(input)info.append(input);if(version)info.append(version);body.append(info);
      if(actions){actions.classList.add('wf-chat-actions');body.append(actions);}
      const footer=node('footer','wf-task-contacts');
      const member=()=>root.DJPeople.forMember(project,task.lane);
      footer.append(control('发消息',()=>root.DJPersonChat.open({personId:member().id,project,lane:task.lane,taskId,parent:modal})));
      if(!historical)footer.append(control('修改任务',()=>root.DJPersonChat.beginTask({project,lane:task.lane,taskId,parent:modal}),'task-request-change'));
      modal.replaceChildren(header,picker,body,footer);modal.classList.add('wf-conversation');
      styleDirectMessages({header,picker,body,agent,task,name,info,actions});
      for(const message of body.querySelectorAll('.wf-chat-message[data-message-key]')){const previous=oldMessages.get(message.dataset.messageKey);if(previous?.dataset.fingerprint===message.dataset.fingerprint)message.replaceWith(previous);}
      for(const artifact of body.querySelectorAll('.wf-chat-artifact'))artifact.open=Boolean(view?.artifacts.includes(artifact.dataset.version));
      info.open=Boolean(view?.context);const details=body.querySelector('.wf-dm-tools');details.hidden=!view?.tools;if(view?.model&&details.querySelector('.wf-model-config'))details.querySelector('.wf-model-config').open=true;header.querySelector('[aria-label="任务详情"]').setAttribute('aria-expanded',String(!details.hidden));
      if(view?.input){const original=project.workflow.inputs?.find(item=>item.id===view.input);if(original)showInput(original);}
      body.scrollTop=view?.bottom?body.scrollHeight:(view?.scroll??0);renderedSignature=signature;renderedRuntime=runtime;
    }
    function styleDirectMessages({header,picker,body,agent,task,name,info,actions}){
      modal.classList.add('wf-dm');
      function avatar(judge=false){const el=node('span','wf-dm-avatar'+(judge?' judge':''));el.setAttribute('aria-hidden','true');
        try{if(judge){const existing=document.querySelector('.patrol-judge svg');if(existing)el.append(existing.cloneNode(true));else el.textContent='J';}else el.append(root.DotAgents.create(task.lane,agent?.appearance));}catch{el.textContent=name.slice(0,1);}return el;}
      const project=context.project, heading=header.querySelector('h2');
      const color=agent?.appearance?.color??root.DotAgents?.characters?.[task.lane]?.color;
      if(/^#[\da-f]{6}$/i.test(color))modal.style.setProperty('--dm-member',color);
      else modal.style.removeProperty('--dm-member');
      const profile=control('',()=>root.DJAgentProfile.open({project,lane:task.lane,parent:modal}), 'wf-profile-link');
      profile.setAttribute('aria-label','查看'+name+'的资料');
      profile.title='查看成员资料';
      const identity=node('span','wf-dm-identity');
      const nameLine=node('span','wf-profile-name',name);
      const arrow=document.createElementNS('http://www.w3.org/2000/svg','svg');
      arrow.setAttribute('viewBox','0 0 16 16');arrow.setAttribute('aria-hidden','true');
      const path=document.createElementNS(arrow.namespaceURI,'path');
      path.setAttribute('d','m6 4 4 4-4 4');arrow.append(path);nameLine.append(arrow);
      const description=[task.title,labels[task.state]].filter(Boolean).join(' · ');
      identity.append(nameLine,node('span','wf-dm-status',description));
      profile.append(avatar(),identity);heading.append(profile);
      const settings=node('div','wf-dm-tools');settings.hidden=true;settings.append(info);if(actions)settings.append(actions);modelControls(settings,context.project,agent);body.append(settings);
      const more=control('',()=>{settings.hidden=!settings.hidden;more.setAttribute('aria-expanded',String(!settings.hidden));if(!settings.hidden)settings.scrollIntoView({block:'nearest'});});more.append(icon('more'));more.setAttribute('aria-label','任务详情');more.setAttribute('aria-expanded','false');header.insertBefore(more,header.lastElementChild);
      if(picker.options.length===1)picker.hidden=true;
      for(const message of body.querySelectorAll('.wf-chat-message')){
        const author=message.querySelector('.wf-chat-author');if(author){message.setAttribute('aria-label',author.textContent);author.hidden=true;}
        if(!message.classList.contains('user'))message.prepend(avatar(message.classList.contains('judge')));
        if(message.classList.contains('judge')){const paragraph=message.querySelector('p'),bubble=node('div','wf-chat-content');bubble.append(node('span','wf-dm-judge-name','Judge'),paragraph);message.append(bubble);}
      }
    }
    function open(options){
      ensure();rememberView();
      const opening=!modal.open;
      unsubscribe?.();context=options;renderedSignature=null;
      selectedVersion=Number.isInteger(Number(options.version))&&Number(options.version)>0?Number(options.version):null;
      render();
      root.RelayPanels.open(modal,{parent:options.parent});
      unsubscribe=options.runtime.subscribe?.(()=>{if(context===options&&modal.open)render();});
      requestAnimationFrame(()=>{
        if(context!==options||!modal.open)return;
        if(opening){
          const thread=modal.querySelector('.wf-chat-thread'),view=views.get(modal.dataset.task);
          if(view)thread.scrollTop=view.bottom?thread.scrollHeight:view.scroll;
        }
        if(!options.revealArtifact||!selectedVersion)return;
        const artifact=modal.querySelector('.wf-chat-artifact[data-version="'+selectedVersion+'"]');
        if(artifact){
          artifact.open=true;
          artifact.scrollIntoView({block:'nearest'});
          artifact.querySelector('summary').focus({preventScroll:true});
        }
      });
    }
    function close(){if(modal?.open)root.RelayPanels.close(modal);}
    return conversation;
  }
  const primary=createConversation();
  function drop(options){
    const task=options.project.tasks.find(task=>task.id===options.taskId);if(!task)return false;
    if(task.state==='done'&&options.onReview){options.onReview(task.id);return true;}
    if(['done','error','held','doing'].includes(task.state)){primary.open(options);return true;}
    options.runtime.prioritize(task.id);options.runtime.start();return true;
  }
  const current=()=>conversations.get(root.RelayPanels?.current);
  function open(options){
    const view=options.parent?.classList.contains('wf-agent-profile')?createConversation(true):primary;
    return view.open(options);
  }
  root.DJExecution={open,drop,close:()=>current()?.close(),download,refresh:()=>current()?.refresh(),inspectVersion,reworkPreview,modelControls};
})(globalThis);
