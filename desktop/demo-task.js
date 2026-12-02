// Live walkthrough: normal runtime, real Codex calls, visible checkpoints.
(async()=>{
 const view=window.__relayDemo={phase:'准备',startedAt:new Date().toISOString()};
 let project;
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 async function until(phase,condition){view.phase=phase;const end=Date.now()+480000;while(!condition()){
   if(activeProject!==project)throw Error('你切换了项目，演示已停止推进');
   if(project.workflow.mode==='paused')throw Error('任务已暂停，保留当前进度');
   const failed=project.tasks.find(t=>t.state==='error');if(failed)throw Error(failed.error);
   if(Date.now()>end)throw Error('等待超时，当前进度已保留');await pause(600);
 }}
 try{
 const csv='order_id,channel,amount\nA01,线上,120\nA02,门店,80\nA03,线上,200\nA04,门店,150\nA05,线上,90\nA06,门店,\nA07,线上,160\nA08,门店,100\nA03,线上,200';
 const agents=DJPlanner.validateAgents({agents:[{id:'probe',name:'Radar',functionLabel:'数据画像',role:'识别字段和范围',personality:'curious'},{id:'sieve',name:'Filter',functionLabel:'质量检查',role:'检查重复与缺失',personality:'careful'},{id:'scale',name:'Metric',functionLabel:'金额统计',role:'核对金额指标',personality:'steady'},{id:'ink',name:'Scout',functionLabel:'渠道对比',role:'比较渠道表现',personality:'brisk'},{id:'lens',name:'Brief',functionLabel:'结论整理',role:'整合证据写简报',personality:'careful'}]});
 const plan={stages:[{id:'inspect',name:'看清输入',requiresApproval:true},{id:'analyze',name:'并行分析',requiresApproval:true},{id:'deliver',name:'形成简报',requiresApproval:false}],tasks:[
 {id:'profile',title:'识别订单字段',kind:'profile',lane:'probe',stage:'inspect',needs:[],instruction:'核对 CSV 的字段、数据类型、原始记录数量与订单范围。简洁列出事实。',deliverableType:'markdown'},
 {id:'quality',title:'检查重复与缺失',kind:'quality',lane:'sieve',stage:'inspect',needs:[],instruction:'定位完全重复订单和缺失金额。建议完全重复行保留首条，缺失金额不填零。给出明确的记录 ID。',deliverableType:'markdown'},
 {id:'metrics',title:'计算金额指标',kind:'distribution',lane:'scale',stage:'analyze',needs:['profile','quality'],instruction:'根据上游核对和已确认规则计算去重后行数、非空金额数、总额、均值和中位数。完全重复行保留首条；缺失金额排除，不填零。列出用于计算的金额，给出计算依据。',deliverableType:'markdown'},
 {id:'channels',title:'比较线上与门店',kind:'distribution',lane:'ink',stage:'analyze',needs:['profile','quality'],instruction:'完全重复行保留首条，缺失金额不填零。独立按渠道计算订单数、已知金额总额与均值。说明门店缺失值造成的比较局限，不作因果推断。',deliverableType:'markdown'},
 {id:'brief',title:'整理销售简报',kind:'findings',lane:'lens',stage:'deliver',needs:['metrics','channels'],instruction:'整合两位分析 Agent 的实际结果，写一份简洁销售简报，包括总额、均值、中位数、渠道对比、质量问题和限制，注明依据来自哪份上游结果。',deliverableType:'markdown'}]};
 project=DJPlanner.makeProject({name:'六月销售复盘',goal:'从演示订单 CSV 中核对金额和渠道表现，输出有证据的简报。',inputs:[{id:'orders',name:'演示订单.csv',type:'csv',content:csv}],agents,plan,source:'api'});
 workspace.projects.push(project);switchProject(project.id);persistWorkspace();view.projectId=project.id;
 const runtime=DJWorkflow.getRuntime(),judge=DJWorkflow.getPatrol();runtime.start();judge.start();
 await until('画像与质量检查并行',()=>project.tasks.slice(0,2).every(t=>t.state==='done'));
 await until('Judge 审查输入',()=>['profile','quality'].every(id=>judge.getState().records.some(r=>r.taskId===id&&r.source==='api')));
 if(judge.getState().records.some(r=>['profile','quality'].includes(r.taskId)&&r.verdict!=='pass'))throw Error('输入复核需要处理，停在检查点');
 view.phase='检查点：确认去重并保留缺失';await pause(8000);
 if(activeProject!==project||project.workflow.mode==='paused')throw Error('保留检查点，等待你继续');
 runtime.approveStage('inspect');runtime.start();
 await until('金额统计与渠道对比并行',()=>['metrics','channels'].every(id=>project.workflow.results[id]));
 await until('Judge 审查两份分析',()=>['metrics','channels'].every(id=>judge.getState().records.some(r=>r.taskId===id&&r.source==='api')));
 if(judge.getState().records.some(r=>['metrics','channels'].includes(r.taskId)&&r.verdict!=='pass'))throw Error('分析复核需要处理，停在检查点');
 view.phase='检查点：核对分析结果';await pause(8000);
 if(activeProject!==project||project.workflow.mode==='paused')throw Error('保留检查点，等待你继续');
 runtime.approveStage('analyze');runtime.start();
 await until('交接并整理简报',()=>project.workflow.mode==='done');
 await until('Judge 复核最终简报',()=>judge.getState().records.some(r=>r.taskId==='brief'&&r.source==='api'));
 const last=judge.getState().records.find(r=>r.taskId==='brief');view.phase=last.verdict==='pass'?'完成':'简报需要处理';view.complete=last.verdict==='pass';
 view.results=project.workflow.results;view.reviews=judge.getState().records;view.events=project.workflow.events;persistWorkspace();
 }catch(error){view.error=error.message;view.phase='等待处理';}
 view.finishedAt=new Date().toISOString();
})();
