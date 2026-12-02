(function(root){
  'use strict';
  const copy=value=>JSON.parse(JSON.stringify(value));
  const now=()=>new Date().toISOString();
  const number=text=>/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(String(text).trim())&&Number.isFinite(Number(text))?Number(text):null;
  const displayNumber=value=>Number.isFinite(value)?String(Number(value.toFixed(4))):'不可计算';
  function parseCSV(text){
    const rows=[];let row=[],cell='',quoted=false,closed=false;
    text=String(text).replace(/^\uFEFF/,'');
    for(let i=0;i<=text.length;i++){
      const ch=text[i];
      if(quoted){if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else if(ch===undefined)throw new Error('CSV 引号未闭合');else cell+=ch;continue;}
      if(ch==='"'){if(cell||closed)throw new Error('CSV 引号位置不正确');quoted=true;continue;}
      if(ch===','||ch==='\n'||ch==='\r'||ch===undefined){row.push(cell);cell='';closed=false;if(ch!==','){if(row.some(value=>value!==''))rows.push(row);row=[];if(ch==='\r'&&text[i+1]==='\n')i++;}continue;}
      if(closed&&ch.trim())throw new Error('CSV 引号后有多余字符');if(!closed)cell+=ch;
    }
    const headers=(rows.shift()??[]).map(name=>name.trim());
    if(!headers.length||headers.some(name=>!name))throw new Error('CSV 缺少有效表头');
    if(new Set(headers.map(name=>name.toLowerCase())).size!==headers.length)throw new Error('CSV 存在重复列名');
    rows.forEach((row,i)=>{if(row.length!==headers.length)throw new Error('CSV 第 '+(i+2)+' 行列数不一致');});
    if(!rows.length)throw new Error('CSV 没有数据行');
    return {headers,rows};
  }
  const csvCell=value=>/[",\r\n]/.test(String(value))?'"'+String(value).replaceAll('"','""')+'"':String(value);
  const toCSV=data=>[data.headers,...data.rows].map(row=>row.map(csvCell).join(',')).join('\r\n');
  function quality(data){
    const signatures=new Set(),missing=data.headers.map(()=>0);let duplicates=0;
    for(const row of data.rows){const key=JSON.stringify(row);if(signatures.has(key))duplicates++;signatures.add(key);row.forEach((value,i)=>{if(!value.trim())missing[i]++;});}
    return {duplicates,missing,missingTotal:missing.reduce((a,b)=>a+b,0)};
  }
  function localExecute(input){
    const {task,inputs=[],dependencies={}}=input;
    const file=inputs.find(item=>item.type==='csv'||/\.csv$/i.test(item.name));
    const cleaned=Object.values(dependencies).find(result=>result.data?.dataset)?.data.dataset;
    const kind=task.kind??task.id;
    if(file&&['profile','quality','clean','distribution','findings'].includes(kind)){
      const dataset=cleaned??parseCSV(file.content),{headers,rows}=dataset,info=quality(dataset);
      const base={title:task.title,source:'local-demo',status:'complete',format:'text',checks:[{label:'CSV 结构有效',passed:true,detail:rows.length+' 行、'+headers.length+' 列'}],artifacts:[]};
      if(kind==='profile')return {...base,summary:rows.length+' 行 · '+headers.length+' 列',content:headers.map((name,i)=>{const values=rows.map(row=>row[i]).filter(value=>value.trim());const numeric=values.length&&values.every(value=>number(value)!==null);return name+' · '+(numeric?'数值':'文本')+' · '+new Set(values).size+' 个非空唯一值';}).join('\n'),data:{rowCount:rows.length,columnCount:headers.length,headers}};
      if(kind==='quality')return {...base,summary:info.duplicates+' 行完全重复 · '+info.missingTotal+' 个空值',content:['完全重复记录：'+info.duplicates+' 行。',...headers.map((name,i)=>name+'：'+info.missing[i]+' 个空值。'),'同编号不同内容不会被自动删除；没有填补缺失值。'].join('\n'),data:{...info,rowCount:rows.length},checks:[...base.checks,{label:'质量问题已列出',passed:true,detail:'质量报告记录问题，不代表原始数据无异常'}]};
      if(kind==='clean'){
        const keep=input.settings?.duplicates==='keep',seen=new Set();
        const cleanRows=keep?rows:rows.filter(row=>{const key=JSON.stringify(row);if(seen.has(key))return false;seen.add(key);return true;});
        const out={headers,rows:cleanRows},content=toCSV(out);
        return {...base,format:'csv',summary:'保留 '+cleanRows.length+' 行',content,data:{dataset:out,rowCount:cleanRows.length,removed:rows.length-cleanRows.length},artifacts:[{name:'cleaned.csv',format:'csv',content}],checks:[...base.checks,{label:'清洗策略',passed:true,detail:keep?'保留完全重复记录':'完全相同的行保留首条；缺失值和同编号冲突原样保留'}]};
      }
      if(kind==='distribution'){
        const stats=[];
        headers.forEach((name,i)=>{if(/(^id$|_id$|编号|编码)/i.test(name))return;const raw=rows.map(row=>row[i]).filter(value=>value.trim());if(!raw.length||!raw.every(value=>number(value)!==null))return;const values=raw.map(Number).sort((a,b)=>a-b),n=values.length;const middle=(n-1)/2,median=(values[Math.floor(middle)]+values[Math.ceil(middle)])/2;stats.push({name,count:n,min:values[0],max:values[n-1],median,mean:values.reduce((a,b)=>a+b,0)/n});});
        return {...base,summary:stats.length+' 个数值字段 · '+rows.length+' 行',content:stats.length?stats.map(s=>s.name+'：n='+s.count+'，中位数 '+displayNumber(s.median)+'，均值 '+displayNumber(s.mean)+'，范围 '+displayNumber(s.min)+'–'+displayNumber(s.max)).join('\n'):'未找到可统计的数值字段；文本字段没有被强制转为数字。',data:{stats,rowCount:rows.length}};
      }
      const summaries=Object.values(dependencies).map(result=>'• '+result.title+'：'+result.summary);
      return {...base,summary:'整理 '+summaries.length+' 份上游结果',content:['本地统计摘要',...summaries,'结论范围：以上是给定 CSV 的描述统计，不构成因果推断。','未接入模型，业务解释和后续行动仍需人工核对。'].join('\n'),data:{evidence:Object.keys(dependencies)}};
    }
    return {title:task.title+' · 工作草稿',summary:'已整理输入，等待人工或模型完成',format:'text',source:'local-demo',status:'draft',content:['目标：'+input.goal,'任务：'+task.title,task.instruction??'', '输入：'+(inputs.map(item=>item.name).join('、')||'项目目标'),...Object.values(dependencies).map(result=>'上游 '+result.title+'：'+result.summary),'尚未进行模型推理。请补充内容或连接模型后返工。'].filter(Boolean).join('\n'),checks:[{label:'内容已完成',passed:false,detail:'当前为离线工作草稿，不能视为已完成的模型任务'}],artifacts:[]};
  }
  async function defaultExecute(input,signal){
    if(input.source!=='api'){const result=localExecute(input);if(input.folder?.id){try{const response=await root.fetch('/api/project-folder',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'save',id:input.folder.id,task:input.task,result}),signal});const saved=await response.json();if(!response.ok)throw Error(saved.error?.message||'保存失败');result.savedFile=saved.savedFile;}catch(e){result.saveError='产物已生成，但保存失败：'+e.message;}}return result;}
    const response=await root.fetch('/api/agent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operation:'execute',input}),signal});
    let body;try{body=await response.json();}catch{throw new Error('执行接口未返回有效 JSON');}
    if(!response.ok)throw new Error(body.error?.message??body.message??'执行接口失败 ('+response.status+')');
    return {...(body.output??body.result??body),source:body.source??'api'};
  }
  function validateProject(project){
    const tasks=project.tasks??[],ids=new Set(tasks.map(task=>task.id));
    if(!tasks.length)throw new Error('没有可执行的任务');
    if(ids.size!==tasks.length)throw new Error('任务 ID 重复');
    const visiting=new Set(),visited=new Set(),map=new Map(tasks.map(task=>[task.id,task]));
    function visit(id){if(visiting.has(id))throw new Error('执行计划存在循环依赖');if(visited.has(id))return;visiting.add(id);const task=map.get(id);if(!task.lane||!Object.hasOwn(project.roles??{},task.lane))throw new Error('任务未分配有效 Agent');for(const need of task.needs??[]){if(!ids.has(need))throw new Error('缺少前序任务：'+need);visit(need);}visiting.delete(id);visited.add(id);}
    tasks.forEach(task=>visit(task.id));return true;
  }
  // Both the composer and retry use the same dependency walk, including indirect consumers.
  function affectedTaskIds(project, id){
    const affected = new Set([id]);
    for (const upstream of affected) {
      for (const task of project.tasks) {
        if (task.needs?.includes(upstream)) affected.add(task.id);
      }
    }
    return affected;
  }
  function create(options){
    const project=options.project;validateProject(project);
    const run=project.workflow??=( {} );run.results??={};run.versions??={};run.events??=[];run.mode??='ready';run.priority??=[];run.goal??=project.name;
    const listeners=new Set(),inflight=new Map();let destroyed=false,pumping=false,sequence=0;
    const execute=options.execute??defaultExecute;
    const minVisibleMs=Number.isFinite(options.minVisibleMs)?Math.max(0,Math.min(3000,options.minVisibleMs)):0;
    const clock=()=>root.performance?.now?.()??Date.now();
    function presentFor(milliseconds,signal){return new Promise(resolve=>{let timer;const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);resolve();};timer=setTimeout(finish,milliseconds);signal.addEventListener('abort',finish,{once:true});if(signal.aborted)finish();});}
    for(const task of project.tasks){task.needs??=[];if(task.state==='doing')task.state='todo';if(task.state==='done'&&!run.results[task.id])task.state='todo';}
    if(run.mode==='running')run.mode='paused';
    function snapshot(){return copy({projectId:project.id,mode:run.mode,tasks:project.tasks,results:run.results,versions:run.versions,events:run.events,active:[...inflight.keys()]});}
    function emit(type,details={}){if(destroyed)return;const event={id:'ev-'+Date.now().toString(36)+'-'+(++sequence),at:now(),type,...details};run.events.push(event);if(run.events.length>240)run.events.splice(0,run.events.length-240);const state=snapshot();for(const notify of [()=>options.onEvent?.(event),()=>options.onChange?.(state,event),...[...listeners].map(listener=>()=>listener(state,event))])try{notify();}catch(error){options.onListenerError?.(error);}}
    function taskFor(id){const task=project.tasks.find(task=>task.id===id);if(!task)throw new Error('任务不存在');return task;}
    function abortTask(id){const ticket=inflight.get(id);if(ticket){inflight.delete(id);ticket.controller.abort();delete taskFor(id).activity;}}
    function missing(task){return task.needs.filter(id=>taskFor(id).state!=='done'||!run.results[id]);}
    function gate(task){const index=project.stages.findIndex(stage=>stage.id===task.stage);return project.stages.slice(0,index).find(stage=>stage.requiresApproval&&!stage.approved);}
    function approvalFor(stage) {
      if (stage.approval) return stage.approval;
      // Older projects recorded the approval event but did not pin its versions.
      const index = run.events.findLastIndex(event => event.type === 'stage-approved' && event.stageId === stage.id);
      if (index < 0) return null;
      const approved = run.events[index];
      const approvedTime = Date.parse(approved.at);
      if (!Number.isFinite(approvedTime)) return null;
      if (approved.versions) return { at: approved.at, versions: approved.versions };
      const versions = {};
      for (const item of project.tasks.filter(item => item.stage === stage.id)) {
        const output = run.results[item.id];
        if (!Number.isInteger(output?.version)) continue;
        const completed = run.events.slice(0, index).findLast(event => event.taskId === item.id &&
          ['task-completed', 'task-draft'].includes(event.type));
        if (completed ? completed.version === output.version : Date.parse(output.createdAt) < approvedTime) {
          versions[item.id] = output.version;
        }
      }
      return { at: approved.at, versions };
    }
    function approvalsFor(task) {
      const prior = project.stages.slice(0, project.stages.findIndex(stage => stage.id === task.stage));
      const relevant = new Map();
      // Follow provenance that matches this run's inputs, including indirect inputs of summaries.
      function visit(id, version) {
        const output = run.results[id];
        if (!Number.isInteger(version) || output?.version !== version || relevant.has(id)) return;
        relevant.set(id, version);
        for (const [upstream, pinned] of Object.entries(output.inputVersions ?? {})) visit(upstream, pinned);
      }
      for (const id of task.needs) visit(id, run.results[id]?.version);
      const approvals = [];
      for (const stage of prior) {
        if (!stage.approved || !stage.requiresApproval) continue;
        const approval = approvalFor(stage);
        if (!approval) continue;
        const versions = Object.fromEntries(Object.entries(approval.versions)
          .filter(([id, version]) => relevant.get(id) === version));
        if (Object.keys(versions).length) approvals.push({stageId:stage.id, stageName:stage.name, approvedAt:approval.at, versions});
      }
      return approvals;
    }
    function refresh(){
      for(const task of project.tasks){if(!['todo','blocked'].includes(task.state))continue;const needs=missing(task),stage=gate(task);task.state=needs.length||stage?'blocked':'todo';task.blockedBy=needs;task.blockedStage=stage?.id??null;}
    }
    function normalize(raw,task,input){
      if(!raw||typeof raw.content!=='string'||!raw.content.trim())throw new Error('任务没有生成可查看的产物');
      if(typeof raw.summary!=='string'||!raw.summary.trim())throw new Error('任务结果缺少摘要');
      const versions=run.versions[task.id] ?? [],version=Math.max(0,...versions.map(item=>Number(item.version)||0))+1;
      if(input.folder?.id){run.inputSnapshots??={};run.inputSnapshots[task.id]??={};run.inputSnapshots[task.id][version]=copy(input.inputs);}
      return {...copy(raw),title:raw.title||task.title,format:['text','markdown','csv','json'].includes(raw.format)?raw.format:'text',source:raw.source??input.source,status:raw.status==='draft'?'draft':'complete',checks:Array.isArray(raw.checks)?copy(raw.checks):[],artifacts:Array.isArray(raw.artifacts)?copy(raw.artifacts):[],id:task.id+'-v'+version,taskId:task.id,version,createdAt:now(),inputVersions:Object.fromEntries(Object.entries(input.dependencies).map(([id,result])=>[id,result.version])),inputs:input.inputs.map(item=>({id:item.id,name:item.name,type:item.type}))};
    }
    async function launch(task){
      const controller=new AbortController(),ticket={controller,started:clock()};inflight.set(task.id,ticket);task.state='doing';task.startedAt=now();delete task.error;delete task.activity;project.placements??={};project.placements[task.lane]=task.id;
      if(run.folder?.id){try{const response=await fetch('/api/project-folder',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'read',id:run.folder.id}),signal:controller.signal});const data=await response.json();if(!response.ok)throw Error(data.error?.message||'无法读取项目文件夹');if(inflight.get(task.id)!==ticket)return;run.inputs=data.inputs;}catch(error){if(inflight.get(task.id)!==ticket)return;inflight.delete(task.id);task.state='error';task.error=error.message;emit('task-error',{taskId:task.id,error:error.message});pump();return;}}
      const input={folder:run.folder??null,goal:run.goal,executionProvider:run.executionProvider??undefined,task:copy(task),agent:copy((run.agents??[]).find(agent=>agent.id===task.lane)??{id:task.lane,name:project.roles[task.lane]}),inputs:copy(run.inputs??[]),dependencies:Object.fromEntries(task.needs.map(id=>[id,copy(run.results[id])])),settings:copy(run.settings??{}),source:run.source??'local-demo'};
      input.checkpointApprovals = approvalsFor(task);
      emit('task-started',{
        taskId:task.id,lane:task.lane,startedAt:task.startedAt,
        inputVersions:Object.fromEntries(Object.entries(input.dependencies).map(([id,result])=>[id,result.version]))
      });
      if(destroyed||inflight.get(task.id)!==ticket||controller.signal.aborted)return;
      try{
        const raw=await execute(input,controller.signal);
        if(destroyed||inflight.get(task.id)!==ticket||controller.signal.aborted)return;
        const result=normalize(raw,task,input);
        if (input.checkpointApprovals.length) result.checkpointApprovals = copy(input.checkpointApprovals);
        const remaining=input.source!=='api'?minVisibleMs-(clock()-ticket.started):0;
        if(remaining>0){task.activity='result-ready';emit('task-organizing',{taskId:task.id,lane:task.lane});await presentFor(remaining,controller.signal);}
        if(destroyed||inflight.get(task.id)!==ticket||controller.signal.aborted)return;
        delete task.activity;inflight.delete(task.id);run.results[task.id]=result;(run.versions[task.id]??=[]).push(copy(result));task.finishedAt=now();task.state=result.status==='draft'?'held':'done';task.holdReason=result.status==='draft'?'工作草稿待确认':null;
        emit(result.status==='draft'?'task-draft':'task-completed',{taskId:task.id,lane:task.lane,version:result.version});
      }catch(error){if(destroyed||inflight.get(task.id)!==ticket||controller.signal.aborted)return;inflight.delete(task.id);task.state='error';task.error=error.message||String(error);emit('task-error',{taskId:task.id,lane:task.lane,message:task.error});}
      pump();
    }
    function pump(){
      if(destroyed||run.mode!=='running'||pumping)return;pumping=true;refresh();
      const busy=new Set([...inflight.keys()].map(id=>taskFor(id).lane));
      const ordered=[...project.tasks].sort((a,b)=>{const ai=run.priority.indexOf(a.id),bi=run.priority.indexOf(b.id);return(ai<0?1e6:ai)-(bi<0?1e6:bi);});
      for(const task of ordered){if(task.state==='todo'&&!busy.has(task.lane)&&!missing(task).length&&!gate(task)){busy.add(task.lane);void launch(task);}}
      pumping=false;
      if(!inflight.size){refresh();const mode=project.tasks.every(task=>task.state==='done')?'done':project.tasks.some(task=>task.state==='error')?'error':'waiting';if(run.mode!==mode){run.mode=mode;emit(mode==='done'?'run-completed':'run-waiting',{reason:mode});}}
    }
    function start(){if(destroyed)return false;if(run.mode==='running')return true;run.mode='running';emit('run-started');pump();return true;}
    function pause(reason='用户暂停'){if(destroyed)return false;for(const id of [...inflight.keys()]){abortTask(id);taskFor(id).state='todo';}run.mode='paused';emit('run-paused',{reason});return true;}
    function retry(id,reason){
      if(destroyed)return false;if(!String(reason??'').trim())throw new Error('请写明返工原因');taskFor(id);const affected=affectedTaskIds(project,id);
      for(const key of affected){abortTask(key);const task=taskFor(key);if(run.results[key]){(run.invalidated??={})[key]={version:run.results[key].version,reason,at:now()};delete run.results[key];}task.state='todo';delete task.error;delete task.holdReason;delete task.startedAt;delete task.finishedAt;}
      for(const stage of project.stages)if(project.tasks.some(task=>affected.has(task.id)&&task.stage===stage.id)){stage.approved=false;delete stage.approval;}
      taskFor(id).reworkReason=String(reason).trim();run.priority=[id,...run.priority.filter(key=>key!==id)];refresh();if(run.mode==='done'||run.mode==='error'||run.mode==='waiting')run.mode='paused';emit('task-rework',{taskId:id,reason:String(reason).trim(),affected:[...affected]});pump();return true;
    }
    function prioritize(id){const task=taskFor(id);if(destroyed||['done','doing','held','error'].includes(task.state))return false;run.priority=[id,...run.priority.filter(key=>key!==id)];emit('task-prioritized',{taskId:id,blockedBy:missing(task)});pump();return true;}
    function hold(id,reason='用户挂起'){const task=taskFor(id);if(destroyed||task.state==='done')return false;abortTask(id);task.state='held';task.holdReason=reason;emit('task-held',{taskId:id,reason});pump();return true;}
    function release(id){const task=taskFor(id);if(destroyed||task.state!=='held'||run.results[id]?.status==='draft')return false;task.state='todo';delete task.holdReason;emit('task-released',{taskId:id});if(run.mode==='waiting')run.mode='running';pump();return true;}
    function approveTask(id){const task=taskFor(id),result=run.results[id];if(destroyed||task.state!=='held'||result?.status!=='draft')return false;result.acceptedByUserAt=now();task.state='done';task.holdReason=null;emit('task-accepted',{taskId:id,version:result.version});if(run.mode==='waiting')run.mode='running';pump();return true;}
    function approveStage(id) {
      const stage = project.stages.find(stage => stage.id === id);
      const tasks = project.tasks.filter(task => task.stage === id);
      if (destroyed || !stage || !tasks.length || !tasks.every(task =>
        task.state === 'done' && Number.isInteger(run.results[task.id]?.version))) return false;
      if (stage.approved) return true;
      const approval = { at: now(), versions: Object.fromEntries(tasks.map(task => [task.id, run.results[task.id].version])) };
      stage.approved = true;
      stage.approval = approval;
      emit('stage-approved', {stageId:id, ...copy(approval)});
      if(run.mode==='waiting')run.mode='running';
      pump();
      return true;
    }
    function setCleaningRule(duplicates,options={}){
      if(destroyed)return false;if(!['remove','keep'].includes(duplicates))throw new Error('请选择有效的重复行处理规则');
      const previous=run.settings?.duplicates??'remove';if(previous===duplicates)return false;
      const cleanTask=project.tasks.find(task=>task.kind==='clean'||task.id==='clean');
      const needsRework=cleanTask&&(cleanTask.state==='doing'||Boolean(run.results[cleanTask.id]));
      if(needsRework&&!options.rework)throw new Error('已有清洗工作，修改规则需要返工');
      run.settings??={};run.settings.duplicates=duplicates;
      emit('cleaning-rule-changed',{taskId:cleanTask?.id,duplicates,previous});
      if(needsRework)retry(cleanTask.id,'清洗规则改为：'+(duplicates==='keep'?'保留完全重复行':'完全重复行保留首条'));
      return true;
    }
    function destroy(){for(const id of [...inflight.keys()]){abortTask(id);taskFor(id).state='todo';}if(run.mode==='running')run.mode='paused';destroyed=true;listeners.clear();}
    refresh();
    return {start,pause,resume:start,retry,prioritize,hold,release,approveTask,approveStage,setCleaningRule,cancel:pause,destroy,getSnapshot:snapshot,subscribe(listener){listeners.add(listener);return()=>listeners.delete(listener)},project};
  }
  root.DJRuntime={create,validateProject,localExecute,parseCSV,toCSV,affectedTaskIds};
})(globalThis);
