'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {validateOutput}=require('../server.cjs');
const context={setTimeout,clearTimeout,AbortController,console};vm.createContext(context);for(const file of ['patrol-judge.js','workflow-runtime.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',file),'utf8'),context);
const base={title:'分析产物',summary:'根据输入完成统计',content:'已知金额合计 900。',format:'text'};
const output=patch=>validateOutput('execute',{...base,...patch},{});
const project=()=>({id:'boundary',name:'输出验证',roles:{probe:'Scout'},placements:{},stages:[{id:'one',name:'分析'}],tasks:[{id:'analyze',title:'分析',lane:'probe',stage:'one',needs:[],state:'todo'}],workflow:{source:'api',goal:'验证产物',inputs:[],agents:[],results:{},mode:'ready'}});
const invalidChecks=[null,1,true,[],{},'',{label:'类型错误',passed:'false'},{message:'类型错误',ok:0},{label:'类型错误',detail:{}},{label:'类型错误',status:'definitely fine'},{label:'类型错误',evidence:[null]}];
const invalidArtifacts=[null,1,true,[],'artifact',{}, {name:'empty.csv'}, {name:'bad.csv',content:null},{name:'bad.csv',content:{}},{name:'bad.csv',content:'ok',format:'unsupported'}, {name:'bad.json',data:null},{name:'bad.json',data:[]},{name:'bad.json',data:{rows:[1]},type:{}}];
test('Incomplete execution checks cannot become a passing local review',()=>{for(const status of ['pending','blocked']){const p=project(),result={...output({checks:[{label:'尚未运行',status}]}),version:1,status:'complete'};assert.equal(context.DJPatrol.localReview({project:p,task:p.tasks[0],result}).verdict,'blocked');}});
test('Absent optional arrays and all historical check representations remain safe for the real judge',()=>{
  const empty=output({});assert.deepEqual(empty.checks,[]);assert.deepEqual(empty.artifacts,[]);
  const variants=[{checks:['金额依据输入计算。']},{checks:[{label:'列数',passed:true,detail:'共三列'}]},{checks:[{code:'columns',status:'pass',message:'列数一致',evidence:'实际三列'}]},{checks:[{name:'CSV 列数',ok:true,evidence:['三列表头','每行三列']}]},{artifacts:[{name:'clean.csv',format:'csv',content:'id,amount\nA1,900'}]},{artifacts:[{title:'统计数据',type:'application/json',data:{total:900}}]}];
  for(const variant of [{},...variants]){const p=project(),result={...output(variant),version:1,status:'complete'};assert.equal(context.DJPatrol.localReview({project:p,task:p.tasks[0],result}).verdict,'pass');}
});
test('Null entries, wrong primitives and malformed consumed fields fail at the output boundary',()=>{
  for(const item of invalidChecks)assert.throws(()=>output({checks:[item]}),error=>error.code==='INVALID_MODEL_OUTPUT');
  for(const item of invalidArtifacts)assert.throws(()=>output({artifacts:[item]}),error=>error.code==='INVALID_MODEL_OUTPUT');
  for(const patch of [{checks:null},{checks:{}},{artifacts:null},{artifacts:{}},{checks:Array(201).fill('check')},{artifacts:Array(21).fill({name:'a',content:'b'})}])assert.throws(()=>output(patch),error=>error.code==='INVALID_MODEL_OUTPUT');
});
test('Explicit failed checks stay failed after validation and trigger judge rework',()=>{
  for(const check of [{label:'数据不足',passed:false,detail:'缺少输入记录'},{message:'数据不足',ok:false,evidence:'缺少输入记录'},{code:'input',status:'fail',message:'数据不足',evidence:'缺少输入记录'}]){
    const p=project(),result={...output({checks:[check]}),version:1,status:'complete'};const review=context.DJPatrol.localReview({project:p,task:p.tasks[0],result});assert.equal(review.verdict,'needs-rework');assert.equal(review.issues[0],'数据不足');
  }
});
test('Malformed model output becomes a task error and cannot be committed as done or reviewed as an artifact',async()=>{
  for(const patch of [{checks:[null]},{artifacts:[null]},{checks:[{label:'错误类型',passed:'false'}]}]){
    const p=project(),events=[];const runtime=context.DJRuntime.create({project:p,onEvent:event=>events.push(event.type),execute:async()=>output(patch)});runtime.start();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(p.tasks[0].state,'error');assert.equal(p.workflow.results.analyze,undefined);assert.equal(events.includes('task-completed'),false);assert.equal(context.DJPatrol.localReview({project:p,task:p.tasks[0],result:p.workflow.results.analyze}).verdict,'blocked');runtime.destroy();
  }
});
