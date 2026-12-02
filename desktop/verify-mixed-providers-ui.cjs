'use strict';
const {validateOutput}=require('../server.cjs');
const records=[],ids={codex:'codex-fixture',anthropic:'claude-fixture',google:'gemini-fixture',openai:'gpt-fixture',api:'compat-fixture'};
let codexDefault='';
const team=[{id:'probe',name:'Radar',role:'整理资料',functionLabel:'资料整理',personality:'curious',modelProvider:'codex',model:ids.codex},{id:'sieve',name:'Filter',role:'复核资料',functionLabel:'质量检查',personality:'careful',modelProvider:'anthropic',model:ids.anthropic},{id:'scale',name:'Metric',role:'统计资料',functionLabel:'统计分析',personality:'steady',modelProvider:'google',model:ids.google}];
function wait(milliseconds,signal){return new Promise((resolve,reject)=>{let timer;const abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(Object.assign(Error('Fixture canceled'),{name:'AbortError',code:'CANCELLED',status:499}));};if(signal?.aborted)return abort();signal?.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},milliseconds);});}
function outputFor(operation,input,provider){
 if(operation==='recommend')return {agents:team.map(agent=>({...agent}))};
 if(operation==='plan')return {stages:[{id:'work',name:'并行准备',requiresApproval:true},{id:'finish',name:'汇总交付',requiresApproval:false}],tasks:[...input.agents.map((agent,index)=>({id:'part'+index,title:'整理资料 '+(index+1),kind:'draft',lane:agent.id,stage:'work',needs:[],instruction:'独立整理输入，供汇总使用。',deliverableType:'markdown'})),{id:'merge',title:'汇总三份产物',kind:'draft',lane:input.agents[0].id,stage:'finish',needs:input.agents.map((_,i)=>'part'+i),instruction:'引用三份上游产物，给出依据。',deliverableType:'markdown'}]};
 if(operation==='execute'){const references=Object.keys(input.dependencies??{});return {title:input.task.title,summary:provider+' 协议验收产物',content:'隔离模拟产物；服务 '+provider+'；上游 '+references.join(',')+(input.task.reworkReason?'；补充依据已完成':''),format:'markdown',checks:[],artifacts:[]};}
 if(operation==='judge'){const redo=input.task?.id==='merge'&&!input.deliverable?.content?.includes('补充依据已完成');return {verdict:redo?'needs-rework':'pass',summary:redo?'需要补充汇总依据':'隔离模拟产物通过复核',evidence:['当前产物正文：'+String(input.deliverable?.content??'').slice(0,120)],issues:redo?['汇总依据不完整']:[],nextAction:redo?'补充依据并保留三份上游引用':'保留产物',target:'agent'};}
 return 'OK';
}
const fakeCodex={
 async status(){return {configured:true,provider:'codex',label:'Codex · 隔离验收',message:'模拟已登录'};},
 async models(){return {provider:'codex',defaultModel:codexDefault,models:[{id:ids.codex,label:'Codex fixture',description:'隔离验收型号'}]};},
 async run(operation,input,signal){const model=input.agent?.modelProvider==='codex'&&input.agent.model||codexDefault||ids.codex;records.push({provider:'codex',path:'fixture-codex',model,operation});await wait(input._fixtureDelay??(operation==='execute'?180:20),signal);const output=validateOutput(operation,outputFor(operation,input,'codex'),input);return {...output,executor:'codex',execution:{provider:'codex',requestedModel:model,operation}};},
 setDefaultModel(value){codexDefault=value||'';},setLimit(){},dispose(){},stats(){return {active:0,queued:0,limit:3};}
};
async function fakeFetch(input,options={}){
 const url=new URL(input),headers=new Headers(options.headers),credential=headers.get('x-goog-api-key')||headers.get('Authorization')?.replace(/^Bearer /,'')||headers.get('x-api-key')||'';
 const provider=Object.keys(ids).find(id=>credential==='relay-fixture-key-'+id);if(!provider)return Response.json({error:'fixture auth failed'},{status:401});
 const body=options.body?JSON.parse(options.body):null;
 if(!body&&/\/models$/.test(url.pathname)){records.push({provider,path:url.pathname,model:null,operation:'models'});return Response.json(provider==='google'?{models:[{name:'models/'+ids.google,displayName:'Gemini fixture',supportedGenerationMethods:['generateContent']}]}:{data:[{id:ids[provider],display_name:ids[provider],output_modalities:['text']}],has_more:false});}
 const user=provider==='google'?body.contents[0].parts.map(part=>part.text??'').join(''):body.messages.find(item=>item.role==='user')?.content;let data;try{data=JSON.parse(user);}catch{data=null;}
 const operation=data?data.deliverable?'judge':data.task?'execute':data.agents?'plan':'recommend':'check',model=body.model??decodeURIComponent(url.pathname.match(/models\/(.+):generateContent$/)?.[1]??'');
 records.push({provider,path:url.pathname,model,operation});await wait(data?._fixtureDelay??(operation==='execute'?180:20),options.signal);
 const output=outputFor(operation,data??{},provider),text=typeof output==='string'?output:JSON.stringify(output);
 return Response.json(provider==='google'?{candidates:[{content:{parts:[{text}]},finishReason:'STOP'}]}:provider==='anthropic'?{content:[{type:'text',text}],stop_reason:'end_turn'}:{choices:[{message:{content:text},finish_reason:'stop'}]});
}
function evidence(){return records.map(record=>({...record}));}
async function browserVerification(){
 const checks={};const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 async function api(url,body,signal){const response=await fetch(url,{...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),...(signal?{signal}:{})});const data=await response.json();if(!response.ok)throw Object.assign(Error(url+': '+(data.error?.message??response.status)),{status:response.status,code:data.error?.code});return data;}
 async function until(predicate,label){for(let n=0;n<400;n++){if(await predicate())return;await delay(25);}throw Error('Timed out: '+label);}
 const by=id=>document.getElementById(id),idle=()=>until(()=>!document.querySelector('.relay-settings')?.hasAttribute('aria-busy'),'settings');
 function input(id,value){by(id).value=value;by(id).dispatchEvent(new Event('input',{bubbles:true}));}
 await api('/api/settings',{provider:'codex',concurrency:3});
 for(const provider of ['openai','api','anthropic','google'])await api('/api/providers',{provider,clearKey:true,model:''});
 await RelaySettings.open();await idle();
 for(const [provider,model]of [['anthropic','claude-fixture'],['google','gemini-fixture']]){by('settings-provider').value=provider;by('settings-provider').dispatchEvent(new Event('change',{bubbles:true}));await idle();input('settings-provider-key','relay-fixture-key-'+provider);input('settings-provider-model',model);by('settings-provider-save').click();await idle();checks[provider+'ConfiguredInUI']=(await api('/api/settings')).providers[provider].configured&&by('settings-provider-key').value==='';}
 by('settings-provider').value='codex';by('settings-provider').dispatchEvent(new Event('change',{bubbles:true}));await idle();by('settings-close').click();
 const catalog=await api('/api/models?scope=all');checks.threeConfiguredCatalogs=['codex','anthropic','google'].every(provider=>catalog.providers.find(item=>item.provider===provider)?.configured)&&!catalog.providers.find(item=>item.provider==='openai')?.configured;
 let project;const wizard=DJPlanner.open({onCreate(value){project=value;}});await until(()=>wizard.dialog.querySelector('.wp-mode')?.value==='api','planner API');
 const goal=wizard.dialog.querySelector('textarea');goal.value='并行整理三份资料，通过检查点后汇总并复核。';goal.dispatchEvent(new Event('input',{bubbles:true}));wizard.dialog.querySelector('.wp-next').click();await until(()=>wizard.dialog.querySelectorAll('.wp-agent-provider').length===3,'mixed team');
 const service=wizard.dialog.querySelector('.wp-agent-provider'),model=wizard.dialog.querySelector('.wp-agent-model');service.value='anthropic';service.dispatchEvent(new Event('change',{bubbles:true}));checks.switchClearsForeignModel=model.value===''&&![...model.options].some(option=>option.value==='codex-fixture');service.value='codex';service.dispatchEvent(new Event('change',{bubbles:true}));model.value='codex-fixture';model.dispatchEvent(new Event('change',{bubbles:true}));
 checks.threeRecommendedProviders=[...wizard.dialog.querySelectorAll('.wp-agent-provider')].map(select=>select.value).join(',')==='codex,anthropic,google';
 wizard.dialog.querySelector('.wp-next').click();await until(()=>wizard.dialog.querySelector('.wp-next').textContent==='确认并开工','plan');wizard.dialog.querySelector('.wp-next').click();await until(()=>!!project,'project');
 checks.projectProviderPinned=project.workflow.executionProvider==='codex'&&project.workflow.agents.map(agent=>agent.modelProvider).join(',')==='codex,anthropic,google';
 const runtime=DJRuntime.create({project});runtime.start();await until(()=>project.tasks.slice(0,3).every(task=>task.state==='doing'),'three tasks doing');checks.runtimeThreeParallel=true;
 await until(()=>project.tasks.slice(0,3).every(task=>task.state==='done'),'parallel results');checks.eachAgentUsesItsProvider=['codex','anthropic','google'].every((provider,index)=>project.workflow.results['part'+index].execution.provider===provider);
 checks.checkpointStopsMerge=project.tasks.find(task=>task.id==='merge').state==='blocked'&&!project.workflow.results.merge;
 runtime.approveStage('work');await until(()=>project.workflow.results.merge,'merge');checks.handoffHasThreeVersions=Object.keys(project.workflow.results.merge.inputVersions).length===3&&['part0','part1','part2'].every(id=>project.workflow.results.merge.content.includes(id));
 const reviewInput=()=>({executionProvider:project.workflow.executionProvider,task:project.tasks.find(task=>task.id==='merge'),deliverable:project.workflow.results.merge,inputs:[],dependencies:Object.fromEntries(['part0','part1','part2'].map(id=>[id,project.workflow.results[id]]))});
 const first=(await api('/api/agent',{operation:'judge',input:reviewInput()})).output;checks.judgeRequestsRework=first.verdict==='needs-rework';runtime.retry('merge',first.nextAction);runtime.start();await until(()=>project.workflow.results.merge?.version===2,'rework');const second=(await api('/api/agent',{operation:'judge',input:reviewInput()})).output;checks.judgeAcceptsRework=second.verdict==='pass'&&project.workflow.versions.merge.length===2;
 runtime.destroy();
 const taskRequest=(id,provider='codex',ms=350)=>({operation:'execute',input:{_fixtureDelay:ms,executionProvider:'codex',task:{id,title:'并发验收',instruction:'fixture'},agent:{id:'probe',modelProvider:provider,model:{codex:'codex-fixture',anthropic:'claude-fixture',google:'gemini-fixture'}[provider]},inputs:[],dependencies:{}}});
 const pending=['codex','anthropic','google'].map((provider,index)=>api('/api/agent',taskRequest('limit'+index,provider)));
 const judgePending=api('/api/agent',{operation:'judge',input:{...reviewInput(),_fixtureDelay:100}});
 await until(async()=>{const {activity}=await api('/api/settings');return activity.active===3&&activity.queued===1;},'shared execution limit');checks.judgeSharesThreeSlots=true;await Promise.all([...pending,judgePending]);
 await api('/api/settings',{concurrency:1});const active=api('/api/agent',taskRequest('cancel-active','codex',500)),controller=new AbortController();let canceled=false;const queued=api('/api/agent',taskRequest('cancel-queued','anthropic',500),controller.signal).catch(error=>{canceled=error.name==='AbortError'||error.status===499;});await until(async()=>{const{activity}=await api('/api/settings');return activity.active===1&&activity.queued===1;},'queued cancellation');controller.abort();await queued;await active;await until(async()=>{const{activity}=await api('/api/settings');return activity.active===0&&activity.queued===0;},'queue drained');checks.waitingRequestCancels=canceled;await api('/api/settings',{concurrency:3});
 const before=(await api('/api/settings')).provider;let unavailable;try{await api('/api/agent',taskRequest('unconfigured','openai'));}catch(error){unavailable=error;}checks.unconfiguredFailsWithoutSwitch=unavailable?.status===503&&(await api('/api/settings')).provider===before;
 await api('/api/settings',{provider:'google'});const pinnedRequest=taskRequest('still-codex','codex',20);pinnedRequest.input.agent={id:'probe',model:''};const pinned=(await api('/api/agent',pinnedRequest)).output;const explicit=(await api('/api/agent',taskRequest('still-claude','anthropic',20))).output;const pinnedJudge=(await api('/api/agent',{operation:'judge',input:reviewInput()})).output;checks.globalChangeDoesNotReroute=pinned.execution.provider==='codex'&&explicit.execution.provider==='anthropic'&&pinnedJudge.verdict==='pass';
 await api('/api/settings',{provider:'codex'});
 workspace.projects.push(project);switchProject(project.id);
 const memberChat=()=>document.querySelector('.wf-person-chat[open]');
 async function memberModels(){
   document.querySelector('.pet-token[data-pet="sieve"]').click();
   await until(()=>memberChat()?.dataset.personId===DJPeople.forMember(project,'sieve').id,'member private chat');
   memberChat().querySelector('.wf-profile-link').click();
   await until(()=>RelayPanels.current?.matches('.wf-agent-profile[open]'),'member profile');
   const panel=RelayPanels.current;
   panel.querySelector('.wf-profile-model .wf-model-config summary').click();
   await until(()=>panel.querySelector('.wf-agent-provider'),'member model controls');
   return panel;
 }
 async function closeMemberModels(){
   by('relay-panel-back').click();
   await until(()=>memberChat()?.dataset.personId===DJPeople.forMember(project,'sieve').id,'member profile returns to same chat');
   by('relay-panel-close').click();
   await until(()=>!RelayPanels.current,'chat closed');
 }
 let panel=await memberModels(),memberService=panel.querySelector('.wf-agent-provider'),memberModel=panel.querySelector('.wf-agent-model');
 checks.existingMemberHasClaude=memberService.value==='anthropic'&&memberModel.value==='claude-fixture';memberService.value='google';memberService.dispatchEvent(new Event('change',{bubbles:true}));checks.memberSwitchDropsForeignModel=![...memberModel.options].some(option=>option.value==='claude-fixture');memberModel.value='gemini-fixture';memberModel.dispatchEvent(new Event('change',{bubbles:true}));panel.querySelector('.wf-model-fields button').click();
 const member=project.workflow.agents.find(agent=>agent.id==='sieve'),persisted=JSON.parse(localStorage.getItem(storageKey)).projects.find(item=>item.id===project.id).workflow.agents.find(agent=>agent.id==='sieve');checks.memberModelSaved=member.modelProvider==='google'&&member.model==='gemini-fixture'&&persisted.modelProvider==='google'&&persisted.model==='gemini-fixture';checks.oldDeliverableKeepsProvider=project.workflow.results.part1.execution.provider==='anthropic';
 const memberTask=project.tasks.find(task=>task.lane==='sieve'),previousState=memberTask.state;memberTask.state='doing';let editBlocked=false;try{DJWorkflow.configureAgent(project,'sieve',{provider:'codex',model:'codex-fixture'});}catch(error){editBlocked=/当前任务/.test(error.message);}finally{memberTask.state=previousState;}checks.workingMemberCannotChangeModel=editBlocked&&member.modelProvider==='google';
 DJWorkflow.configureAgent(project,'sieve',{provider:'anthropic',model:'claude-fixture'});await closeMemberModels();await api('/api/providers',{provider:'anthropic',clearKey:true});panel=await memberModels();memberService=panel.querySelector('.wf-agent-provider');memberModel=panel.querySelector('.wf-agent-model');checks.unavailableMemberDoesNotPoisonCatalog=memberService.value==='codex'&&![...memberModel.options].some(option=>option.value==='claude-fixture')&&member.modelProvider==='anthropic';
 await closeMemberModels();await api('/api/providers',{provider:'anthropic',key:'relay-fixture-key-anthropic',model:'claude-fixture'});await delay(300);
 const preview=DJPlanner.open();await until(()=>preview.dialog.querySelector('.wp-mode')?.value==='api','preview API');const field=preview.dialog.querySelector('textarea');field.value='混合服务团队：Codex、Claude、Gemini 并行协作';field.dispatchEvent(new Event('input',{bubbles:true}));preview.dialog.querySelector('.wp-next').click();await until(()=>preview.dialog.querySelectorAll('.wp-agent-provider').length===3,'preview mixed team');
 return {checks,project};
}
async function verify(win){const result=await win.webContents.executeJavaScript('('+browserVerification.toString()+')()');result.checks.noSecretsInEvidence=!JSON.stringify(records).includes('relay-fixture-key');result.checks.judgeStayedOnProjectCodex=records.filter(record=>record.operation==='judge').every(record=>record.provider==='codex');return result;}
module.exports={fakeFetch,fakeCodex,evidence,verify};
