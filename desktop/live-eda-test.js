// App-owned end-to-end acceptance scenario. All execution/review calls use the real provider.
(async()=>{
  const proof=window.__edaProof={startedAt:new Date().toISOString(),phase:'create',checks:[],complete:false};
  const check=(name,value)=>{proof.checks.push({name,passed:!!value,at:new Date().toISOString()});if(!value)throw Error(name);};
  const wait=async(label,predicate,timeout=360000)=>{proof.phase=label;const until=Date.now()+timeout;while(Date.now()<until){proof.visibility=document.visibilityState;proof.mode=activeProject.workflow?.mode;proof.states=activeProject.tasks.map(t=>({id:t.id,state:t.state,error:t.error}));proof.reviewCount=activeProject.workflow?.judge?.records?.length;if(predicate())return;const failed=activeProject.tasks.find(t=>t.state==='error');if(failed)throw Error(failed.title+': '+failed.error);await new Promise(r=>setTimeout(r,500));}throw Error('超时：'+label);};
  try{
    const csv='order_id,region,amount\n1,East,100\n2,West,200\n3,East,150\n4,West,50\n5,East,300\n6,West,\n7,East,80\n8,West,120\n9,East,400\n10,West,60\n11,East,90\n3,East,150';
    const agents=[['probe','Radar','数据画像'],['sieve','Filter','质量检查'],['scale','Forge','数据清洗'],['ink','Metric','统计分析'],['lens','Brief','结论整理']].map(([id,name,functionLabel])=>({id,name,functionLabel,role:functionLabel,personality:'careful',selected:true}));
    const plan={stages:[{id:'inspect',name:'认识数据',requiresApproval:true},{id:'clean',name:'整理数据',requiresApproval:true},{id:'explore',name:'探索与结论',requiresApproval:false}],tasks:[
      {id:'profile',kind:'profile',title:'识别字段',lane:'probe',stage:'inspect',needs:[],instruction:'逐行核对输入 CSV，给出行数、字段类型与范围。',deliverableType:'markdown'},
      {id:'quality',kind:'quality',title:'检查数据质量',lane:'sieve',stage:'inspect',needs:[],instruction:'找出完全重复行与缺失值，明确对应订单。请独立计算，不修改数据。',deliverableType:'markdown'},
      {id:'clean',kind:'clean',title:'整理分析数据',lane:'scale',stage:'clean',needs:['profile','quality'],instruction:'根据已确认规则：完全重复行保留首条，缺失 amount 保留空白。content 必须只包含完整 CSV，保留表头，不用 Markdown 围栏。',deliverableType:'csv'},
      {id:'distribution',kind:'distribution',title:'计算金额分布',lane:'ink',stage:'explore',needs:['clean'],instruction:'仅依据清洗 CSV，计算保留行数、非空金额数、总金额、均值、中位数及地区分组。缺失不按 0 计算。给出排序值和计算依据。',deliverableType:'markdown'},
      {id:'findings',kind:'findings',title:'整理探索结论',lane:'lens',stage:'explore',needs:['distribution','quality'],instruction:'第一版按简报范围只报告保留行数、总金额和均值，说明缺失与重复规则和推断限制。第一版不要报告中位数或地区分组。',deliverableType:'markdown'}]};
    const previous=workspace.projects.find(p=>p.id==='project-mwedenss-7qoy');if(previous)previous.archived=true;
    const project=DJPlanner.makeProject({name:'订单探索 · Codex 实跑',goal:'对订单 CSV 进行探索性分析，所有数字须有输入依据。',inputs:[{id:'orders',name:'orders-live.csv',type:'csv',content:csv}],agents,plan,source:'api'});
    workspace.projects.push(project);switchProject(project.id);persistWorkspace();proof.projectId=project.id;
    const runtime=DJWorkflow.getRuntime(),patrol=DJWorkflow.getPatrol();
    patrol.setReducedMotion(true); // Expedite review positioning in the acceptance test only.
    runtime.start();
    await wait('验证两位 Agent 并行',()=>project.tasks.filter(t=>t.state==='doing').length>=2);
    check('独立任务同时执行',project.tasks.find(t=>t.id==='profile').state==='doing'&&project.tasks.find(t=>t.id==='quality').state==='doing');
    await wait('等待认识数据检查点',()=>project.tasks.slice(0,2).every(t=>t.state==='done'));
    check('检查点拦截清洗',project.tasks.find(t=>t.id==='clean').state!=='doing'&&!project.workflow.results.clean);
    check('确认第一检查点',runtime.approveStage('inspect'));runtime.start();
    await wait('等待清洗产物',()=>!!project.workflow.results.clean);
    check('交接使用两份上游 v1',project.workflow.results.clean.inputVersions.profile===1&&project.workflow.results.clean.inputVersions.quality===1);
    const parsed=DJRuntime.parseCSV(project.workflow.results.clean.content);proof.cleaned=parsed;
    check('清洗保留 11 行',parsed.rows.length===11);
    check('第二检查点拦截统计',!project.workflow.results.distribution);
    check('确认第二检查点',runtime.approveStage('clean'));runtime.start();
    await wait('等待第一轮全部产物',()=>project.workflow.mode==='done');
    check('五个真实 Codex 产物',Object.values(project.workflow.results).every(r=>r.executor==='codex'));
    proof.firstResults=JSON.parse(JSON.stringify(project.workflow.results));
    await wait('等待 Judge 完成首轮复核',()=>project.tasks.every(t=>project.workflow.judge?.records?.some(r=>r.taskId===t.id)));
    const task=project.tasks.find(t=>t.id==='findings');
    task.instruction='修订简报：必须包含金额中位数、East/West 地区总额与缺失处理，引用统计结果，不作因果推断。';
    task.acceptanceCriteria=['必须报告金额中位数','必须提供 East 和 West 地区总金额'];
    proof.requirementChange='首轮完成后新增中位数和地区分组验收要求，用真实旧产物验证审查与返工。';
    const before=patrol.getState().records.length;
    DJWorkflow.drop('findings');
    check('拖回已完成节点触发定点审查',patrol.getTarget()==='findings');
    await wait('等待新增要求审查',()=>patrol.getState().records.length>before&&patrol.getState().records[0].taskId==='findings');
    const review=patrol.getState().records[0];proof.reworkReview=review;
    check('真实 Judge 要求返工',review.source==='api'&&review.verdict==='needs-rework'&&review.issues.length>0);
    runtime.retry('findings',review.issues.join('；')+'；'+review.nextAction);runtime.start();
    await wait('等待返工 v2',()=>project.workflow.results.findings?.version===2);
    check('旧版本保留',project.workflow.versions.findings.length===2&&project.workflow.versions.findings[0].content===proof.firstResults.findings.content);
    check('未重跑无关任务',project.tasks.filter(t=>t.id!=='findings').every(t=>project.workflow.results[t.id].version===1));
    DJWorkflow.requestReview('findings');
    await wait('等待返工复核通过',()=>patrol.getState().records.some(r=>r.taskId==='findings'&&r.version===2&&r.source==='api'&&r.verdict==='pass'));
    proof.finalResults=JSON.parse(JSON.stringify(project.workflow.results));proof.reviews=patrol.getState().records;
    proof.events=project.workflow.events;proof.complete=true;proof.phase='完成';
    patrol.setReducedMotion(reduced.matches||agentMotionPaused);persistWorkspace();render();
  }catch(error){proof.error=error.stack;proof.phase='失败';persistWorkspace();}
  proof.finishedAt=new Date().toISOString();
})();
