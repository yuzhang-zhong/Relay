(function(root){
  'use strict';
  const slots=['probe','sieve','scale','ink','lens'];
  const colors=['#6983EC','#F49A56','#50B797','#D880A4','#EABD4D'];
  const personalities={curious:'好奇',steady:'沉稳',brisk:'利落',careful:'细致'};
  const providerIds=['codex','api','openai','anthropic','google'];
  const copy=value=>JSON.parse(JSON.stringify(value));
  const text=(value,max=300)=>typeof value==='string'&&value.trim()&&value.length<=max;
  function identity(){return root.DotAgentIdentity;}
  function validateAgents(output){
    if(!Array.isArray(output?.agents)||output.agents.length<1||output.agents.length>5)throw new Error('Agent 数量应为 1–5 个');
    const seen=new Set(),names=new Set();
    return output.agents.map((agent,index)=>{
      if(!slots.includes(agent.id)||seen.has(agent.id))throw new Error('Agent 标识重复或不可用');seen.add(agent.id);
      if(!text(agent.name,16)||names.has(agent.name.trim().toLowerCase()))throw new Error('Agent 名字不能为空或重复');names.add(agent.name.trim().toLowerCase());
      if(!text(agent.role,80)||!/^\p{Script=Han}{3,5}$/u.test(agent.functionLabel??''))throw new Error('Agent 职责说明应为 3–5 个汉字');
      if(agent.model!=null&&(typeof agent.model!=='string'||agent.model&&!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,99}$/.test(agent.model)))throw new Error('模型标识无效');
      if(agent.modelProvider!=null&&agent.modelProvider!==''&&!providerIds.includes(agent.modelProvider))throw new Error('模型服务无效');
      return {id:agent.id,name:agent.name.trim(),role:agent.role,functionLabel:agent.functionLabel,model:agent.model||'',modelProvider:providerIds.includes(agent.modelProvider)?agent.modelProvider:null,personality:Object.hasOwn(personalities,agent.personality)?agent.personality:'steady',appearance:{shape:'original',color:colors[slots.indexOf(agent.id)],eyeGap:12,eyeHeight:4.6},selected:true};
    });
  }
  function normalizeCatalog(catalog={},fallback={}){
    const provider=catalog.provider??fallback.provider??'api',defaultModel=catalog.defaultModel??fallback.model??'';
    const source=Array.isArray(catalog.providers)?catalog.providers:[{provider,label:fallback.label??provider,configured:true,defaultModel,models:catalog.models??[]}];
    const providers=source.filter(item=>providerIds.includes(item.provider)&&item.configured!==false).map(item=>{
      const models=(item.models??[]).filter(model=>typeof model?.id==='string'&&model.id).map(model=>({...model,provider:item.provider}));
      if(item.defaultModel&&!models.some(model=>model.id===item.defaultModel))models.push({provider:item.provider,id:item.defaultModel,label:item.defaultModel+' · 默认'});
      return {...item,models,defaultModel:item.defaultModel??''};
    });
    return {provider,defaultModel,models:providers.flatMap(item=>item.models),providers};
  }
  function validateAgentModels(agents,catalog){
    for(const agent of agents){const service=catalog.providers.find(item=>item.provider===agent.modelProvider);if(!service)throw new Error(agent.name+' 的模型服务不可用，请重新选择');
      if(!agent.model&&!service.defaultModel&&service.provider!=='codex')throw new Error('请为 '+agent.name+' 选择 '+(service.label??service.provider)+' 的模型');
      if(agent.model&&!service.models.some(model=>model.id===agent.model))throw new Error(agent.name+' 的模型不属于所选服务，请重新选择');
    }return agents;
  }
  function validatePlan(output,agents){
    if(!Array.isArray(output?.stages)||output.stages.length<1||output.stages.length>6||!Array.isArray(output.tasks)||output.tasks.length<1||output.tasks.length>20)throw new Error('计划需要 1–6 个阶段、1–20 个步骤');
    const stageIds=new Set(),ids=new Set(),lanes=new Set(agents.map(agent=>agent.id));
    const key=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,60}$/.test(value);
    const stages=output.stages.map(stage=>{if(!key(stage.id)||stageIds.has(stage.id)||!text(stage.name,40))throw new Error('阶段信息无效');if(stage.requiresApproval!==undefined&&typeof stage.requiresApproval!=='boolean')throw new Error('检查点确认设置无效');stageIds.add(stage.id);return{id:stage.id,name:stage.name,requiresApproval:stage.requiresApproval===true,approved:false};});
    const tasks=output.tasks.map(task=>{
      if(!key(task.id)||ids.has(task.id)||!lanes.has(task.lane)||!stageIds.has(task.stage)||!text(task.title,80)||!text(task.instruction,1600)||!Array.isArray(task.needs))throw new Error('任务编排包含无效字段');
      ids.add(task.id);
      return {id:task.id,kind:['profile','quality','clean','distribution','findings','draft','review'].includes(task.kind)?task.kind:'draft',title:task.title,lane:task.lane,stage:task.stage,needs:[...new Set(task.needs)],state:'todo',instruction:task.instruction,help:task.instruction,deliverableType:['markdown','text','csv','json'].includes(task.deliverableType)?task.deliverableType:'markdown'};
    });
    const visiting=new Set(),visited=new Set(),byId=new Map(tasks.map(task=>[task.id,task]));
    function visit(task){if(visiting.has(task.id))throw new Error('步骤之间存在循环依赖');if(visited.has(task.id))return;visiting.add(task.id);for(const dependency of task.needs){if(typeof dependency!=='string'||!byId.has(dependency))throw new Error('前序任务不存在');const prior=byId.get(dependency);if(stages.findIndex(stage=>stage.id===prior.stage)>stages.findIndex(stage=>stage.id===task.stage))throw new Error('前序任务不能位于后面的阶段');visit(prior);}visiting.delete(task.id);visited.add(task.id);}
    tasks.forEach(visit);
    return{stages,tasks};
  }
  function isDataGoal(goal,inputs=[]){return /数据|分析|csv|eda|订单|统计|清洗/i.test(goal)||inputs.some(file=>/csv/i.test(file.type+' '+file.name));}
  function localRecommendation(goal,inputs){
    let roles;
    if(isDataGoal(goal,inputs))roles=['数据画像','数据清洗','统计分析'];
    else if(/调研|研究|竞品|资料|research/i.test(goal))roles=['调研','复核','交付'];
    else if(/计划|规划|方案|设计|plan/i.test(goal))roles=['规划','执行','复核'];
    else roles=['执行','复核'];
    const existing=[];
    return validateAgents({agents:roles.map((role,index)=>{const plan=identity()?.createNamingPlan({role,tasks:[goal],existingNames:existing})??{codename:['前哨','先锋','哨兵'][index],functionLabel:['资料调研','任务执行','结果复核'][index]};existing.push(plan.codename);return{id:slots[index],name:plan.codename,role,functionLabel:plan.functionLabel,personality:['curious','careful','steady'][index]};})});
  }
  function localPlan(goal,inputs,agents){
    const find=(role,fallback=0)=>agents.find(agent=>agent.role===role)?.id??agents[fallback%agents.length].id;
    if(isDataGoal(goal,inputs)){
      const stages=[{id:'inspect',name:'认识数据',requiresApproval:true},{id:'prepare',name:'整理数据'},{id:'explore',name:'探索与结论'}];
      const tasks=[
        {id:'profile',kind:'profile',title:'识别字段与类型',lane:find('数据画像'),stage:'inspect',needs:[],instruction:'读取输入数据，识别字段、类型、行数。说明样本和缺失情况。',deliverableType:'markdown'},
        {id:'quality',kind:'quality',title:'检查数据质量',lane:find('数据清洗',1),stage:'inspect',needs:[],instruction:'检查重复行、空值和格式问题，列出需要确认的处理建议。',deliverableType:'markdown'},
        {id:'clean',kind:'clean',title:'整理分析数据',lane:find('数据清洗',1),stage:'prepare',needs:['profile','quality'],instruction:'根据质量检查结果整理数据。默认仅移除完全重复行，保留缺失值并说明；不得猜测补值。',deliverableType:'csv'},
        {id:'distribution',kind:'distribution',title:'分析字段分布',lane:find('统计分析',2),stage:'explore',needs:['clean'],instruction:'根据整理后的数据计算数值分布与统计量，保留计算依据。',deliverableType:'markdown'},
        {id:'findings',kind:'findings',title:'整理发现与限制',lane:find('统计分析',2),stage:'explore',needs:['profile','quality','clean','distribution'],instruction:'基于上游产物总结可验证的发现，明确范围、局限和待确认项。',deliverableType:'markdown'}
      ];
      return validatePlan({stages,tasks},agents);
    }
    const stages=[{id:'prepare',name:'准备'},{id:'work',name:'推进'},{id:'review',name:'验收'}];
    const tasks=[{id:'scope',kind:'draft',title:'整理目标与输入',lane:agents[0].id,stage:'prepare',needs:[],instruction:'根据用户目标和输入文件列出工作范围、证据与交付标准：'+goal,deliverableType:'markdown'},
      {id:'produce',kind:'draft',title:'形成工作产物',lane:agents[Math.min(1,agents.length-1)].id,stage:'work',needs:['scope'],instruction:'依据已明确的范围和输入执行任务，产出可查看的工作成果：'+goal,deliverableType:'markdown'},
      {id:'review',kind:'review',title:'复核与交付',lane:agents[agents.length-1].id,stage:'review',needs:['produce'],instruction:'复核产物是否满足目标，指出有依据的问题，汇总交付内容与待确认项。',deliverableType:'markdown'}];
    return validatePlan({stages,tasks},agents);
  }
  function makeProject({name,goal,inputs,agents,plan,source,folder=null,executionProvider=null}){
    const chosen=agents.filter(agent=>agent.selected!==false).map(agent=>copy(agent));
    const validated=validatePlan(plan,chosen),now=new Date().toISOString();
    return{id:'project-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,6),name:name.trim()||goal.slice(0,24),archived:false,
      roles:Object.fromEntries(chosen.map(agent=>[agent.id,agent.name])),agentFunctions:Object.fromEntries(chosen.map(agent=>[agent.id,agent.functionLabel])),
      tasks:validated.tasks,stages:validated.stages,placements:{},workflow:{version:1,mode:'ready',source,goal,folder,executionProvider:providerIds.includes(executionProvider)?executionProvider:null,inputs:copy(inputs),agents:chosen,results:{},events:[{id:'created',at:now,type:'created',label:'已确认团队与执行计划'}],createdAt:now}};
  }
  async function request(operation,input,signal){
    const response=await fetch('/api/agent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operation,input}),signal});
    const result=await response.json();if(!response.ok){const error=new Error(result.error?.message||'模型请求未完成');error.code=result.error?.code;throw error;}return result.output;
  }
  function open(options={}){
    if(!root.document)throw new Error('Planner UI requires a document');
    const existing=document.querySelector('.workflow-planner');if(existing?.open)return;
    const dialog=document.createElement('dialog');dialog.className='workflow-planner';dialog.setAttribute('aria-labelledby','workflow-planner-title');
    const state={catalog:{models:[],defaultModel:'',provider:null},folder:options.project?.workflow?.folder??null,step:0,name:options.project?.name??'',goal:options.project?.workflow?.goal??'',inputs:copy(options.project?.workflow?.inputs??[]),agents:[],plan:null,source:'local-demo',sourceChosen:false,busy:false,reading:false,controller:null,closed:false};
    dialog.innerHTML='<header><h2 id="workflow-planner-title">创建项目</h2><button type="button" class="wp-close" aria-label="关闭项目配置">×</button></header><nav aria-label="创建进度"></nav><div class="wp-body"></div><p class="wp-error" role="alert" hidden></p><footer><button type="button" class="wp-back">上一步</button><span class="wp-source"></span><button type="button" class="wp-next">分析需求</button></footer>';
    document.body.append(dialog);
    const body=dialog.querySelector('.wp-body'),error=dialog.querySelector('.wp-error'),next=dialog.querySelector('.wp-next'),back=dialog.querySelector('.wp-back');
    const newMemberSettings=new WeakMap();
    function el(tag,cls,content){const node=document.createElement(tag);if(cls)node.className=cls;if(content!==undefined)node.textContent=content;return node;}
    function field(label,node){const wrapper=el('label','wp-field');wrapper.append(el('span','',label),node);return wrapper;}
    function setError(message){error.hidden=!message;error.textContent=message||'';}
    function memberPicker(agent, people) {
      const wrapper=el('label','wp-existing-person'),select=el('select');
      select.setAttribute('aria-label',agent.functionLabel+'的成员');
      const fresh=el('option','','新成员');fresh.value='';select.append(fresh);
      for(const person of people) {
        const projects=root.DJPeople.memberships(person.id).map(item=>item.project.name).join('、');
        const option=el('option','',[person.name,projects || person.functionLabel].filter(Boolean).join(' · '));
        option.value=person.id;
        option.disabled=state.agents.some(other=>other!==agent && other.personId===person.id && other.selected);
        select.append(option);
      }
      select.value=agent.personId || '';
      select.onchange=()=>{
        if(!agent.personId) newMemberSettings.set(agent,{name:agent.name,appearance:copy(agent.appearance),model:agent.model,modelProvider:agent.modelProvider});
        const defaults=newMemberSettings.get(agent);
        if(defaults) Object.assign(agent,copy(defaults));
        const person=people.find(item=>item.id===select.value);
        if(person) {
          agent.personId=person.id;agent.name=person.name;
          if(person.appearance) agent.appearance={...agent.appearance,...person.appearance};
          const service=state.catalog.providers?.find(item=>item.provider===person.modelProvider);
          if(service) {agent.modelProvider=service.provider;agent.model=service.models.some(item=>item.id===person.model)?person.model:'';}
        } else delete agent.personId;
        render();
        body.querySelector(`[data-member-slot="${agent.id}"] select`)?.focus();
      };
      wrapper.dataset.memberSlot=agent.id;
      wrapper.append(el('span','','成员'),select);
      return wrapper;
    }
    function render(){
      body.replaceChildren();setError('');
      body.inert=state.busy;dialog.setAttribute('aria-busy',String(state.busy));
      dialog.querySelector('nav').replaceChildren(...['目标与输入','配置团队','执行步骤'].map((title,index)=>{const item=el('span',index===state.step?'current':'',title);if(index===state.step)item.setAttribute('aria-current','step');return item;}));
      back.hidden=state.step===0;back.disabled=state.busy;next.disabled=state.busy;next.textContent=state.busy?'正在分析…':['分析需求','编排步骤','确认并开工'][state.step];
      dialog.querySelector('.wp-source').textContent=state.source==='api'?(root.DJExecutionConfig?.label||'模型 API'):'本地演示';
      if(state.step===0){
        const name=el('input');name.value=state.name;name.maxLength=60;name.placeholder='项目名称';name.addEventListener('input',()=>state.name=name.value);
        const goal=el('textarea');goal.rows=4;goal.maxLength=6000;goal.value=state.goal;goal.placeholder='你希望完成什么？有什么输入、限制和交付要求？';goal.addEventListener('input',()=>state.goal=goal.value);
        const files=el('button','wp-folder');files.type='button';const folderLabel=el('span','wp-folder-label',state.folder?.name||'选择文件夹');const folderIcon=document.createElementNS('http://www.w3.org/2000/svg','svg');folderIcon.setAttribute('viewBox','0 0 20 20');folderIcon.setAttribute('class','icon');folderIcon.setAttribute('aria-hidden','true');const folderPath=document.createElementNS('http://www.w3.org/2000/svg','path');folderPath.setAttribute('d','M2.5 5.5h5l2 2h8v9h-15z M2.5 5.5v-2h5l2 2h8v2');folderIcon.append(folderPath);files.append(folderIcon,folderLabel);files.title=state.folder?.path||'选择项目工作文件夹';
        const fileList=el('div','wp-files');
        function listFiles(){fileList.textContent=state.folder?state.inputs.length+' 个可读取文件 · 产物保存在此文件夹':'读取 CSV、TXT、Markdown、JSON，生成内容保存到产物子文件夹。';}
        files.onclick=async()=>{state.reading=true;next.disabled=true;files.disabled=true;try{const response=await fetch('/api/project-folder',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'choose'})});if(!response.ok)throw Error('请选择桌面版中的项目文件夹');const result=await response.json();if(result.canceled||state.closed)return;state.folder=result.folder;state.inputs=result.inputs;folderLabel.textContent=result.folder.name;files.title=result.folder.path;listFiles();if(result.skipped.length)fileList.textContent+=' · '+result.skipped.length+' 项未读取（格式、大小或目录限制）';setError('');}catch(err){setError(err.message);}finally{state.reading=false;next.disabled=state.busy;files.disabled=false;}};
        const mode=el('select','wp-mode');for(const [value,label]of[['api',root.DJExecutionConfig?.label||'模型 API'],['local-demo','本地演示']]){const option=el('option','',label);option.value=value;mode.append(option);}mode.value=state.source;mode.onchange=()=>{state.sourceChosen=true;state.source=mode.value;dialog.querySelector('.wp-source').textContent=mode.selectedOptions[0].textContent;};
        body.append(field('项目名称',name),field('目标',goal),field('工作文件夹',files),fileList,field('编排方式',mode));listFiles();
        if(state.source==='local-demo')body.append(el('p','wp-note','本地规则演示；模型 API 需通过本地服务配置。'));
      }else if(state.step===1){
        const people=root.DJPeople?.list() || [];
        for(const agent of state.agents){
          const row=el('section','wp-agent'),check=el('input');check.type='checkbox';check.checked=agent.selected;check.setAttribute('aria-label','启用 '+agent.name);check.onchange=()=>agent.selected=check.checked;
          const portrait=el('div','wp-portrait');portrait.dataset.pet=agent.id;portrait.dataset.mood='idle';if(root.DotAgents)portrait.append(root.DotAgents.create(agent.id,agent.appearance));
          const name=el('input');name.value=agent.name;name.maxLength=16;name.setAttribute('aria-label',agent.functionLabel+'代号');name.oninput=()=>agent.name=name.value;
          const summary=el('div','wp-identity');summary.append(name,el('span','wp-note',agent.functionLabel));
          const personality=el('select');personality.setAttribute('aria-label',agent.name+'个性');for(const[key,label]of Object.entries(personalities)){const option=el('option','',label);option.value=key;personality.append(option);}personality.value=agent.personality;personality.onchange=()=>agent.personality=personality.value;
          if(state.source==='api'){
            const modelRow=el('div','wp-model-row'),provider=el('select','wp-agent-provider'),model=el('select','wp-agent-model'),catalogStatus=el('span','wp-model-status');
            provider.setAttribute('aria-label',agent.name+' 模型服务');model.setAttribute('aria-label',agent.name+' 模型');
            for(const service of state.catalog.providers){const option=el('option','',service.label??service.provider);option.value=service.provider;provider.append(option);}
            provider.value=agent.modelProvider??state.catalog.provider;agent.modelProvider=provider.value||agent.modelProvider;
            function models(){const service=state.catalog.providers.find(item=>item.provider===agent.modelProvider);model.replaceChildren();const follow=el('option','',service?.defaultModel?'默认 · '+service.defaultModel:service?.provider==='codex'?'沿用 Codex 默认':'选择模型');follow.value='';model.append(follow);
              for(const candidate of service?.models??[]){const option=el('option','',candidate.label||candidate.id);option.value=candidate.id;model.append(option);}
              if(agent.model&&!(service?.models??[]).some(candidate=>candidate.id===agent.model))agent.model='';model.value=agent.model;model.disabled=!service;
              catalogStatus.textContent=service?.error?(service.defaultModel?'目录暂不可用 · 可用已保存默认':'目录暂不可用'):' ';catalogStatus.hidden=!service?.error;catalogStatus.title=service?.error??'';
            }
            provider.onchange=()=>{agent.modelProvider=provider.value;agent.model='';models();};model.onchange=()=>agent.model=model.value;models();
            modelRow.append(provider,model);summary.append(modelRow,catalogStatus);
          }
          const details=el('details','wp-appearance');details.append(el('summary','','外观'));
          const shape=el('select');shape.setAttribute('aria-label',agent.name+'形状');for(const[key,value]of Object.entries(root.DotAgents?.shapes??{original:{name:'原形'}})){const option=el('option','',value.name);option.value=key;shape.append(option);}shape.value=agent.appearance.shape;
          const color=el('input');color.type='color';color.value=agent.appearance.color;color.setAttribute('aria-label',agent.name+'颜色');
          const gap=el('input');gap.type='range';gap.min=9;gap.max=18;gap.step=1;gap.value=agent.appearance.eyeGap;gap.setAttribute('aria-label',agent.name+'眼距');
          const height=el('input');height.type='range';height.min=2.5;height.max=6;height.step=.5;height.value=agent.appearance.eyeHeight;height.setAttribute('aria-label',agent.name+'眼睛高度');
          function paint(){if(root.DotAgents)portrait.replaceChildren(root.DotAgents.create(agent.id,agent.appearance));}
          shape.onchange=()=>{agent.appearance.shape=shape.value;paint()};color.oninput=()=>{agent.appearance.color=color.value;paint()};gap.oninput=()=>{agent.appearance.eyeGap=Number(gap.value);paint()};height.oninput=()=>{agent.appearance.eyeHeight=Number(height.value);paint()};
          details.append(field('形状',shape),field('颜色',color),field('眼距',gap),field('眼睛',height));row.append(check,portrait,summary,personality);
          if(people.length)row.append(memberPicker(agent,people));
          row.append(details);body.append(row);
        }
      }else{
        for(const stage of state.plan.stages){const group=el('section','wp-stage');const title=el('h3','',stage.name);if(stage.requiresApproval)title.append(el('span','wp-checkpoint','完成后确认'));group.append(title);const list=el('ol');for(const task of state.plan.tasks.filter(task=>task.stage===stage.id)){const row=el('li');row.append(el('span','',task.title),el('span','wp-note',state.agents.find(agent=>agent.id===task.lane)?.name));if(task.needs.length)row.title='等待：'+task.needs.map(id=>state.plan.tasks.find(item=>item.id===id)?.title??id).join('、');list.append(row);}group.append(list);body.append(group);}
      }
    }
    async function advance(){
      if(state.busy||state.reading)return;setError('');
      try{
        if(state.step===0){
          if(!state.goal.trim())throw new Error('先写下项目目标');
          state.goal=state.goal.trim();state.busy=true;state.controller=new AbortController();render();
          if(state.source==='api'){let response=await fetch('/api/models?scope=all',{signal:state.controller.signal});if(!response.ok)response=await fetch('/api/models',{signal:state.controller.signal});const config=root.DJExecutionConfig??{};state.catalog=normalizeCatalog(response.ok?await response.json():{provider:config.provider,defaultModel:config.model||'',models:config.model?[{id:config.model,label:config.model}]:[]},config);}
          state.agents=state.source==='api'?validateAgents(await request('recommend',{goal:state.goal,inputs:state.inputs,availableModels:state.catalog.models,availableProviders:state.catalog.providers.map(({provider,label,defaultModel})=>({provider,label,defaultModel})),modelProvider:state.catalog.provider,executionProvider:state.catalog.provider,defaultModel:state.catalog.defaultModel},state.controller.signal)):localRecommendation(state.goal,state.inputs);
          if(state.closed)return;if(state.source==='api')for(const agent of state.agents)agent.modelProvider??=state.catalog.provider;state.step=1;
        }else if(state.step===1){
          const agents=state.agents.filter(agent=>agent.selected);if(!agents.length)throw new Error('至少选择一名 Agent');
          const reused=agents.map(agent=>agent.personId).filter(Boolean);
          if(new Set(reused).size!==reused.length)throw new Error('同一位成员只能加入项目一次');
          if(agents.some(agent=>!agent.name.trim()))throw new Error('每名 Agent 都需要代号');
          if(new Set(agents.map(agent=>agent.name.trim().toLowerCase())).size!==agents.length)throw new Error('请使用不同的代号');
          if(state.source==='api')validateAgentModels(agents,state.catalog);
          state.busy=true;state.controller=new AbortController();render();
          const output=state.source==='api'?await request('plan',{goal:state.goal,inputs:state.inputs,agents,executionProvider:state.catalog.provider},state.controller.signal):localPlan(state.goal,state.inputs,agents);
          if(state.closed)return;state.plan=validatePlan(output,agents);state.step=2;
        }else{
          state.busy=true;render();
          const project=makeProject({name:state.name,goal:state.goal,inputs:state.inputs,agents:state.agents,plan:state.plan,source:state.source,folder:state.folder,executionProvider:state.source==='api'?state.catalog.provider:null});
          dialog.returnValue='created';
          try{
            const result=options.onCreate?.(project);if(result&&typeof result.then==='function')await result;
          }catch(error){dialog.returnValue='';throw error;}
          if(dialog.open)root.RelayPanels.close(dialog);return;
        }
      }catch(err){if(err.name!=='AbortError'){state.busy=false;render();setError(err.code==='MODEL_NOT_CONFIGURED'?'模型未配置，可返回选择本地演示。':err.message);return;}}
      finally{state.busy=false;state.controller=null;}
      if(!state.closed)render();
    }
    next.onclick=advance;back.onclick=()=>{if(!state.busy&&state.step>0){state.step--;render();}};
    const dismiss=dialog.querySelector('.wp-close');
    dismiss.dataset.panelDismiss='';dismiss.onclick=()=>root.RelayPanels.close(dialog);
    dialog.addEventListener('relay-panel-dismiss',()=>{state.closed=true;state.controller?.abort();dialog.remove();options.onClose?.(dialog.returnValue);});
    render();root.RelayPanels.open(dialog,{parent:options.parent});body.querySelector('input')?.focus();
    if(root.location?.protocol!=='file:')fetch('/api/config').then(response=>response.ok?response.json():null).then(config=>{root.DJExecutionConfig=config;if(config?.configured&&!state.closed&&!state.sourceChosen&&state.step===0&&!state.busy&&!state.reading){state.source='api';const mode=body.querySelector('.wp-mode');if(mode){mode.querySelector('[value=api]').textContent=config.label||'模型 API';mode.value='api';dialog.querySelector('.wp-source').textContent=config.label||'模型 API';body.querySelector(':scope>.wp-note')?.remove();}}}).catch(()=>{});
    return{close:()=>root.RelayPanels.close(dialog),dialog};
  }
  const api={slots,personalities,normalizeCatalog,validateAgentModels,validateAgents,validatePlan,localRecommendation,localPlan,makeProject,open};
  root.DJPlanner=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(globalThis);
