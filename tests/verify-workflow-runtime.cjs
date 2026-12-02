const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
vm.runInThisContext(fs.readFileSync(path.join(__dirname,'../src/workflow-runtime.js'),'utf8'));
vm.runInThisContext(fs.readFileSync(path.join(__dirname,'../src/workflow-execution.js'),'utf8'));
const api=globalThis.DJRuntime;
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const output=text=>({title:'结果',summary:text,content:text,format:'text',source:'local-demo'});
function project(tasks){return {id:'p',name:'测试',roles:{probe:'探针',sieve:'清道夫',scale:'寻迹'},placements:{},stages:[{id:'one',name:'开始',approved:false},{id:'two',name:'后续',approved:false}],tasks:tasks.map(task=>({title:task.id,state:'todo',stage:'one',needs:[],...task})),workflow:{source:'local-demo',goal:'测试',inputs:[],agents:[],results:{},mode:'ready'}};}
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject};}
test('DAG starts independent tasks in parallel and serializes a lane',async()=>{
  const p=project([{id:'a',lane:'probe'},{id:'b',lane:'sieve'},{id:'c',lane:'probe',needs:['a']},{id:'d',lane:'sieve',needs:['b','c']}]),pending=new Map(),started=[];
  const runtime=api.create({project:p,execute:({task})=>{started.push(task.id);const wait=deferred();pending.set(task.id,wait);return wait.promise;}});
  runtime.start();assert.deepEqual(started,['a','b']);assert.equal(p.tasks[2].state,'blocked');
  pending.get('b').resolve(output('B'));await flush();assert.deepEqual(started,['a','b']);
  pending.get('a').resolve(output('A'));await flush();assert.deepEqual(started,['a','b','c']);
  pending.get('c').resolve(output('C'));await flush();assert.deepEqual(started,['a','b','c','d']);
  pending.get('d').resolve(output('D'));await flush();assert.equal(p.workflow.mode,'done');assert.equal(p.workflow.results.d.inputVersions.c,1);assert.equal(p.placements.probe,'c');runtime.destroy();
});
test('pause and destroy ignore abandoned async responses',async()=>{
  const p=project([{id:'a',lane:'probe'}]),pending=[];
  const runtime=api.create({project:p,execute:()=>{const wait=deferred();pending.push(wait);return wait.promise;}});
  runtime.start();runtime.pause();pending[0].resolve(output('stale'));await flush();assert.equal(p.workflow.results.a,undefined);assert.equal(p.tasks[0].state,'todo');
  runtime.resume();runtime.destroy();pending[1].resolve(output('also stale'));await flush();assert.equal(p.workflow.results.a,undefined);assert.equal(p.workflow.mode,'paused');
});
test('retry archives earlier result and invalidates descendants, preserving unrelated work',async()=>{
  const p=project([{id:'a',lane:'probe'},{id:'b',lane:'sieve',needs:['a']},{id:'c',lane:'scale'}]),pending=new Map();
  const runtime=api.create({project:p,execute:({task})=>{const wait=deferred();pending.set(task.id,wait);return wait.promise;}});
  runtime.start();pending.get('a').resolve(output('A1'));pending.get('c').resolve(output('C1'));await flush();const oldB=pending.get('b');
  runtime.retry('a','补充输入');assert.equal(p.workflow.results.a,undefined);assert.equal(p.workflow.results.c.content,'C1');oldB.resolve(output('stale B'));await flush();assert.equal(p.workflow.results.b,undefined);
  pending.get('a').resolve(output('A2'));await flush();pending.get('b').resolve(output('B2'));await flush();assert.equal(p.workflow.results.a.version,2);assert.equal(p.workflow.versions.a[0].content,'A1');assert.equal(p.workflow.results.b.inputVersions.a,2);runtime.destroy();
});
test('priority cannot bypass dependency; hold releases the lane and resumes explicitly',async()=>{
  const p=project([{id:'a',lane:'probe'},{id:'b',lane:'probe',needs:['a']}]),pending=[];
  const runtime=api.create({project:p,execute:()=>{const wait=deferred();pending.push(wait);return wait.promise;}});
  runtime.prioritize('b');runtime.start();assert.equal(p.tasks[0].state,'doing');assert.equal(p.tasks[1].state,'blocked');runtime.hold('a');assert.equal(p.tasks[0].state,'held');assert.equal(p.workflow.mode,'waiting');
  runtime.release('a');assert.equal(p.tasks[0].state,'doing');pending[0].resolve(output('stale'));await flush();assert.equal(p.workflow.results.a,undefined);pending[1].resolve(output('A'));await flush();assert.equal(p.tasks[1].state,'doing');runtime.destroy();
});
test('DM preview names the actual retry set, first runs and reopened approvals',async()=>{
  const p=project([
    {id:'inputs',lane:'probe'}, {id:'other',lane:'scale'},
    {id:'totals',lane:'probe',needs:['inputs'],stage:'two'},
    {id:'regions',lane:'sieve',needs:['inputs'],stage:'two'},
    {id:'report',lane:'probe',needs:['totals','regions'],stage:'two'}
  ]);
  p.stages[0].requiresApproval=true;
  const runtime=api.create({project:p,execute:async({task})=>output(task.title)});
  runtime.start();
  await flush();
  const preview=id=>globalThis.DJExecution.reworkPreview(p,id);
  assert.deepEqual(preview('inputs'), {
    label:'执行 4 项', lines:[['将重跑','inputs'],['待首次执行','totals、regions、report']]
  });
  runtime.approveStage('one');
  await flush();
  assert.deepEqual(preview('report'), {label:'重跑 1 项',lines:[['将重跑','report']]});
  assert.deepEqual(preview('inputs'), {
    label:'重跑 4 项',lines:[['将重跑','inputs、totals、regions、report'],['需重新确认','开始']]
  });
  runtime.retry('inputs','修正事实');
  assert.deepEqual(p.workflow.events.at(-1).affected,['inputs','totals','regions','report']);
  assert.equal(p.workflow.results.other.version,1);
  assert.equal(p.stages[0].approved,false);
  runtime.destroy();
});
test('stage checkpoint and local drafts require explicit approval',async()=>{
  const p=project([{id:'a',lane:'probe'},{id:'b',lane:'sieve',stage:'two',needs:['a']}]);p.stages[0].requiresApproval=true;
  const runtime=api.create({project:p,execute:async({task})=>({...output(task.id),status:task.id==='a'?'draft':'complete'})});runtime.start();await flush();assert.equal(p.tasks[0].state,'held');assert.equal(p.workflow.mode,'waiting');assert.equal(runtime.approveStage('one'),false);
  runtime.approveTask('a');await flush();assert.equal(p.tasks[1].state,'blocked');assert.equal(runtime.approveStage('one'),true);await flush();assert.equal(p.workflow.mode,'done');assert.equal(p.workflow.results.a.status,'draft');assert(p.workflow.results.a.acceptedByUserAt);runtime.destroy();
});
test('execution receives only approved revisions in its input chain and pins them to the result',async()=>{
  const p=project([{id:'quality',lane:'probe'},{id:'unrelated',lane:'sieve'},
    {id:'totals',stage:'two',lane:'scale',needs:['quality']},
    {id:'brief',stage:'two',lane:'probe',needs:['totals']}]);
  p.stages[0].requiresApproval=true;
  const requests=[];
  const runtime=api.create({project:p,execute:async input=>{requests.push(input);return output(input.task.id);}});
  runtime.start();await flush();runtime.approveStage('one');await flush();
  const approval=p.stages[0].approval;
  assert.deepEqual(approval.versions,{quality:1,unrelated:1});
  assert.equal(approval.at,p.workflow.events.find(e=>e.type==='stage-approved').at);
  const expected=[{stageId:'one',stageName:'开始',approvedAt:approval.at,versions:{quality:1}}];
  assert.deepEqual(requests.find(r=>r.task.id==='quality').checkpointApprovals,[]);
  assert.deepEqual(requests.find(r=>r.task.id==='totals').checkpointApprovals,expected);
  assert.deepEqual(p.workflow.results.brief.checkpointApprovals,expected);
  runtime.retry('quality','新增质量规则');runtime.start();await flush();
  assert.equal(p.stages[0].approval,undefined);
  assert.equal(requests.filter(r=>r.task.id==='totals').length,1);
  runtime.approveStage('one');await flush();
  assert.deepEqual(p.workflow.results.totals.checkpointApprovals[0].versions,{quality:2});
  assert.deepEqual(p.workflow.versions.totals[0].checkpointApprovals,expected);
  runtime.destroy();
});
test('legacy approval reconstruction requires dated evidence and never approves later revisions',async()=>{
  const approvedAt='2026-11-16T03:17:25Z';
  const p=project([{id:'quality',lane:'probe'},{id:'old',lane:'scale'},{id:'later',lane:'sieve'},
    {id:'totals',stage:'two',lane:'scale',needs:['quality','old','later']}]);
  p.stages[0].requiresApproval=true;p.stages[0].approved=true;
  p.workflow.events=[{type:'task-completed',taskId:'quality',version:1},{type:'stage-approved',stageId:'one',at:approvedAt}];
  for(const task of p.tasks.slice(0,3)){
    task.state='done';
    p.workflow.results[task.id]={...output(task.title),version:1,createdAt:task.id==='later'?'2026-11-16T03:18:00Z':'2026-11-16T03:16:00Z'};
  }
  const requests=[],runtime=api.create({project:p,execute:async input=>{requests.push(input);return output('total');}});
  runtime.start();await flush();
  assert.deepEqual(requests[0].checkpointApprovals,[{stageId:'one',stageName:'开始',approvedAt,versions:{quality:1,old:1}}]);
  p.workflow.events=[];runtime.retry('totals','复算');runtime.start();await flush();
  assert.deepEqual(requests[1].checkpointApprovals,[]);
  runtime.destroy();
});
test('CSV parser, clean output and statistics use actual input',()=>{
  const input={goal:'分析',inputs:[{id:'f',name:'orders.csv',type:'csv',content:'id,amount,note\n1,10,"a,b"\n1,10,"a,b"\n2,20,"say ""yes"""\n3,,empty'}],dependencies:{},task:{id:'clean',kind:'clean',title:'清洗'}};
  const result=api.localExecute(input);assert.equal(result.data.rowCount,3);assert.equal(result.data.removed,1);assert.equal(api.parseCSV(result.content).rows[1][2],'say "yes"');
  const distribution=api.localExecute({...input,task:{id:'d',kind:'distribution',title:'分布'},dependencies:{clean:result}});assert.equal(distribution.data.stats[0].median,15);assert.equal(distribution.data.stats[0].count,2);
  assert.throws(()=>api.parseCSV('a,b\n"broken'),/未闭合/);assert.throws(()=>api.parseCSV('a,b\n1'),/列数/);assert.throws(()=>api.parseCSV('a,a\n1,2'),/重复/);
});
test('invalid DAG rejected; unsupported offline task stays a visible draft',async()=>{
  assert.throws(()=>api.create({project:project([{id:'a',lane:'probe',needs:['b']},{id:'b',lane:'sieve',needs:['a']}])}),/循环/);
  const p=project([{id:'a',lane:'probe',kind:'draft'}]),runtime=api.create({project:p});runtime.start();await flush();assert.equal(p.tasks[0].state,'held');assert.equal(p.workflow.results.a.status,'draft');assert.match(p.workflow.results.a.content,/尚未进行模型推理/);runtime.destroy();
});
test('changing duplicate policy requires explicit rework and retains previous CSV',async()=>{
  const p=project([{id:'clean',kind:'clean',lane:'probe'},{id:'distribution',kind:'distribution',lane:'sieve',needs:['clean']}]);p.workflow.inputs=[{id:'f',name:'data.csv',type:'csv',content:'id,amount\n1,10\n1,10\n2,30'}];
  const runtime=api.create({project:p});runtime.start();await flush();assert.equal(p.workflow.results.clean.data.rowCount,2);assert.equal(p.workflow.results.distribution.data.stats[0].median,20);
  assert.throws(()=>runtime.setCleaningRule('keep'),/需要返工/);assert.equal(p.workflow.settings,undefined);assert.equal(p.workflow.results.clean.version,1);
  runtime.setCleaningRule('keep',{rework:true});assert.equal(p.workflow.mode,'paused');assert.equal(p.workflow.results.clean,undefined);assert.equal(p.workflow.results.distribution,undefined);assert.equal(p.workflow.versions.clean[0].data.rowCount,2);
  runtime.start();await flush();assert.equal(p.workflow.results.clean.version,2);assert.equal(p.workflow.results.clean.data.rowCount,3);assert.equal(p.workflow.results.distribution.data.stats[0].median,10);runtime.destroy();
});
test('display listener failures cannot turn completed output into task error',async()=>{
  const p=project([{id:'a',lane:'probe'}]),errors=[];
  const runtime=api.create({project:p,execute:async()=>output('done'),onChange(){throw new Error('view failed')},onListenerError:error=>errors.push(error)});runtime.start();await flush();assert.equal(p.tasks[0].state,'done');assert.equal(p.workflow.mode,'done');assert(errors.length);runtime.destroy();
});
test('optional presentation interval is cancellable and never commits a paused result',async()=>{
  const p=project([{id:'a',lane:'probe'}]);let calls=0;
  const runtime=api.create({project:p,minVisibleMs:60,execute:async()=>output('result '+(++calls))});runtime.start();await flush();assert.equal(p.tasks[0].state,'doing');assert.equal(p.tasks[0].activity,'result-ready');assert.equal(p.workflow.results.a,undefined);
  runtime.pause();await new Promise(resolve=>setTimeout(resolve,75));assert.equal(p.workflow.results.a,undefined);assert.equal(p.workflow.versions.a,undefined);
  runtime.resume();await new Promise(resolve=>setTimeout(resolve,80));assert.equal(p.tasks[0].state,'done');assert.equal(p.workflow.results.a.content,'result 2');assert.equal(p.workflow.versions.a.length,1);runtime.destroy();
});
test('historical inspector binds judge feedback and upstream links to the selected revision',()=>{
  const p=project([{id:'clean',lane:'probe'},{id:'distribution',lane:'sieve',needs:['clean']}]);
  const clean1={...output('clean v1'),taskId:'clean',version:1,inputVersions:{}},clean2={...output('clean v2'),taskId:'clean',version:2,inputVersions:{}};
  const first={...output('distribution v1'),taskId:'distribution',version:1,inputVersions:{clean:1}},second={...output('distribution v2'),taskId:'distribution',version:2,inputVersions:{clean:2}};
  p.workflow.results={clean:clean2,distribution:second};p.workflow.versions={clean:[clean1,clean2],distribution:[first,second]};p.workflow.judgeMessages=[{taskId:'distribution',version:1,summary:'v1 已复核'},{taskId:'distribution',summary:'未记录版本的旧消息'}];
  const inspect=globalThis.DJExecution.inspectVersion;
  const latest=inspect(p,'distribution');assert.equal(latest.messages.length,0);assert.equal(latest.dependencies[0].version,2);assert.equal(latest.dependencies[0].result.content,'clean v2');
  const historical=inspect(p,'distribution',1);assert.equal(historical.historical,true);assert.equal(historical.messages.length,1);assert.equal(historical.messages[0].summary,'v1 已复核');assert.equal(historical.dependencies[0].version,1);assert.equal(historical.dependencies[0].result.content,'clean v1');
  assert.equal(inspect(p,'clean',historical.dependencies[0].version).result.content,'clean v1');
  p.workflow.versions.clean=[clean2];const unavailable=inspect(p,'distribution',1);assert.equal(unavailable.dependencies[0].result,null);assert.equal(unavailable.dependencies[0].version,1,'Never substitute the current source revision');
  const missing=inspect(p,'distribution',99);assert.equal(missing.result,undefined);assert.equal(missing.historical,true);
  delete first.inputVersions;assert.equal(inspect(p,'distribution',1).dependencies[0].unrecorded,true);assert.equal(inspect(p,'distribution',1).dependencies[0].result,null);
});
test('statistics display strips floating-point noise without rounding stored values',()=>{
  const result=api.localExecute({goal:'统计',task:{id:'distribution',kind:'distribution',title:'分布'},inputs:[{name:'orders.csv',type:'csv',content:'amount\n166.89\n166.90'}],dependencies:{}});
  assert.match(result.content,/中位数 166\.895，均值 166\.895，范围 166\.89–166\.9/);
  assert(!result.content.includes('999999'));
  assert.equal(result.data.stats[0].median,(166.89+166.90)/2);
});
