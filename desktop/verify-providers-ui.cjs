'use strict';
// Isolated protocol/UI fixture. This never contacts the services or records credentials.
const requests=[];
const ids={openai:'gpt-fixture',anthropic:'claude-fixture',google:'gemini-fixture',api:'compat-fixture'};
function evidence(){return requests.map(item=>({...item}));}
async function fakeFetch(input,options={}){
  const url=new URL(input),headers=new Headers(options.headers),credential=headers.get('x-goog-api-key')||headers.get('Authorization')?.replace(/^Bearer /,'')||headers.get('x-api-key')||'';
  const provider=Object.keys(ids).find(id=>credential==='relay-fixture-key-'+id);
  if(!provider)return new Response(JSON.stringify({error:'Fixture authorization failed'}),{status:401});
  const body=options.body?JSON.parse(options.body):null;
  if(!body&&/\/models$/.test(url.pathname)){
    requests.push({provider,path:url.pathname,model:null,operation:'models'});
    return Response.json(provider==='google'?{models:[{name:'models/'+ids.google,displayName:'Gemini fixture',supportedGenerationMethods:['generateContent']}]}:{data:[{id:ids[provider],display_name:ids[provider],output_modalities:['text']}],has_more:false});
  }
  const user=provider==='google'?body?.contents?.[0]?.parts?.map(part=>part.text??'').join(''):body?.messages?.find(item=>item.role==='user')?.content;
  let data;try{data=JSON.parse(user);}catch{data=null;}
  const operation=data?data._fixtureOperation??(data.deliverable?'judge':data.task?'execute':data.agents?'plan':'recommend'):'check';
  const model=body?.model??decodeURIComponent(url.pathname.match(/models\/(.+):generateContent$/)?.[1]??'');
  requests.push({provider,path:url.pathname,model,operation});
  if(data?._fixtureDelay){await new Promise((resolve,reject)=>{const signal=options.signal;let timer;const abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);const error=Error('Fixture request canceled');error.name='AbortError';reject(error);};if(signal?.aborted){abort();return;}signal?.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},Math.min(1000,Number(data._fixtureDelay)||0));});}
  let output='OK';
  if(operation==='recommend'){const candidate=data.availableModels?.find(model=>!model.provider||model.provider===data.modelProvider)??data.availableModels?.[0];output={agents:[{id:'probe',name:'Radar',functionLabel:'资料整理',role:'整理输入与交付',personality:'careful',model:candidate?.id??'',modelProvider:candidate?.provider??data.modelProvider}]};}
  if(operation==='plan')output={stages:[{id:'prepare',name:'整理',requiresApproval:false}],tasks:[{id:'summary',kind:'draft',title:'整理验收资料',lane:data.agents?.[0]?.id??'probe',stage:'prepare',needs:[],instruction:'整理输入形成协议验收产物',deliverableType:'markdown'}]};
  if(operation==='execute')output={title:'协议验收产物',summary:'根据验收输入完成整理',content:'此内容来自隔离的协议测试，不是外部模型生成结果。',format:'markdown',checks:[],artifacts:[]};
  if(operation==='judge')output={verdict:'pass',summary:'隔离验收产物结构完整',evidence:['产物包含明确的协议测试说明'],issues:[],nextAction:'保留测试记录',target:'agent'};
  const text=typeof output==='string'?output:JSON.stringify(output);
  return Response.json(provider==='google'?{candidates:[{content:{parts:[{text}]},finishReason:'STOP'}]}:provider==='anthropic'?{content:[{type:'text',text}],stop_reason:'end_turn'}:{choices:[{message:{content:text},finish_reason:'stop'}]});
}
async function browserVerification(){
  const checks={},ids={openai:'gpt-fixture',anthropic:'claude-fixture',google:'gemini-fixture',api:'compat-fixture'};
  const bases={openai:'https://api.openai.com/v1',anthropic:'https://api.anthropic.com/v1',google:'https://generativelanguage.googleapis.com/v1beta',api:'https://api.openai.com/v1'};
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function api(url,body){const response=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const result=await response.json();if(!response.ok)throw Error(url+': '+(result.error?.message??response.status));return result;}
  async function until(check,label){for(let count=0;count<150;count++){if(check())return;await delay(30);}throw Error('Timed out: '+label);}
  const by=id=>document.getElementById(id);
  const idle=()=>until(()=>!document.querySelector('.relay-settings')?.hasAttribute('aria-busy'),'settings idle');
  function input(id,value){by(id).value=value;by(id).dispatchEvent(new Event('input',{bubbles:true}));}
  async function choose(provider){by('settings-provider').value=provider;by('settings-provider').dispatchEvent(new Event('change',{bubbles:true}));await idle();}
  for(const provider of Object.keys(ids))await api('/api/providers',{provider,clearKey:true,model:'',base:bases[provider]});
  await api('/api/settings',{provider:'openai'});await RelaySettings.open();await idle();
  for(const provider of Object.keys(ids)){
    await choose(provider);
    checks[provider+'FieldIsolation']=by('settings-provider-form').dataset.provider===provider&&by('settings-provider-key').value===''&&by('settings-provider-model').value==='';
    input('settings-provider-key','relay-fixture-key-'+provider);input('settings-provider-model','');checks[provider+'DirtyKeyBlocksCheck']=by('settings-provider-check').disabled&&by('settings-provider-check').title==='先保存修改，再检查连接';by('settings-provider-save').click();await idle();
    let state=await api('/api/settings');
    checks[provider+'KeyOnlySaved']=state.providers[provider].keySource==='saved'&&state.providers[provider].model===''&&!state.connection.configured;
    checks[provider+'KeyNotEchoed']=by('settings-provider-key').value===''&&!JSON.stringify(state).includes('relay-fixture-key-');
    checks[provider+'ModelCatalog']=[...by('settings-provider-model-options').options].some(option=>option.value===ids[provider]);
    by('settings-provider-check').click();await idle();checks[provider+'CatalogCheck']=by('settings-status').dataset.error!=='true'&&by('settings-status').textContent.includes('目录');
    input('settings-provider-model',ids[provider]);checks[provider+'DirtyModelBlocksCheck']=by('settings-provider-check').disabled;by('settings-provider-save').click();await idle();
    state=await api('/api/settings');checks[provider+'DefaultSaved']=state.providers[provider].model===ids[provider]&&state.connection.provider===provider&&state.connection.configured;
    by('settings-provider-save').click();await idle();state=await api('/api/settings');checks[provider+'BlankKeyPreserved']=state.providers[provider].keySource==='saved'&&by('settings-provider-key').value==='';
    input('settings-provider-base','');checks[provider+'DirtyBaseBlocksCheck']=by('settings-provider-check').disabled;by('settings-provider-save').click();await idle();state=await api('/api/settings');checks[provider+'BlankBaseUsesDefault']=state.providers[provider].base===bases[provider]&&by('settings-provider-base').value===bases[provider];checks[provider+'SavedCheckEnabled']=!by('settings-provider-check').disabled;
    by('settings-provider-check').click();await idle();checks[provider+'GenerationCheck']=by('settings-status').dataset.error!=='true'&&by('settings-status').textContent.includes('测试文本');
    const rec=(await api('/api/agent',{operation:'recommend',input:{_fixtureOperation:'recommend',goal:'协议验收',availableModels:[{id:ids[provider]}],modelProvider:provider}})).output;
    checks[provider+'Recommend']=rec.agents[0].model===ids[provider]&&rec.agents[0].modelProvider===provider;
    const plan=(await api('/api/agent',{operation:'plan',input:{_fixtureOperation:'plan',goal:'协议验收',agents:rec.agents}})).output;
    checks[provider+'Plan']=plan.tasks[0].lane===rec.agents[0].id;
    const result=(await api('/api/agent',{operation:'execute',input:{_fixtureOperation:'execute',goal:'协议验收',task:plan.tasks[0],agent:rec.agents[0],inputs:[],dependencies:{}}})).output;
    checks[provider+'Execute']=result.execution.provider===provider&&result.execution.requestedModel===ids[provider]&&!!result.content;
    const judge=(await api('/api/agent',{operation:'judge',input:{_fixtureOperation:'judge',task:plan.tasks[0],deliverable:result,inputs:[],dependencies:{},localChecks:[]}})).output;
    checks[provider+'Judge']=judge.verdict==='pass'&&judge.evidence.length>0;
    // An unsubmitted password must never cross to the next provider.
    input('settings-provider-key','unsaved-fixture-value');
  }
  await choose('openai');checks.returnToProviderPreservesModel=by('settings-provider-model').value===ids.openai&&by('settings-provider-key').value==='';
  const mismatch=await fetch('/api/agent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operation:'execute',input:{task:{id:'mismatch',instruction:'fixture'},agent:{id:'probe',model:ids.anthropic,modelProvider:'anthropic'},inputs:[],dependencies:{}}})});
  const mismatchBody=await mismatch.json();checks.modelProviderRoutesIndependently=mismatch.status===200&&mismatchBody.output?.execution?.provider==='anthropic';
  await api('/api/settings',{concurrency:2});
  const executions=Array.from({length:4},(_,index)=>api('/api/agent',{operation:'execute',input:{_fixtureDelay:300,task:{id:'parallel-'+index,title:'并发验收',instruction:'fixture'},agent:{id:'probe',model:ids.openai,modelProvider:'openai'},inputs:[],dependencies:{}}}));
  const review=api('/api/agent',{operation:'judge',input:{_fixtureDelay:300,task:{id:'parallel-judge'},deliverable:{content:'fixture'},inputs:[],dependencies:{}}});
  let activity;for(let i=0;i<15;i++){activity=(await api('/api/settings')).activity;if(activity.active===2&&activity.queued===3)break;await delay(10);}
  checks.parallelQueueAndJudgeShareLimit=activity.active===2&&activity.queued===3;
  const blockedSwitch=await fetch('/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:'google'})});
  checks.providerSwitchBlockedDuringWork=blockedSwitch.status===409&&(await api('/api/settings')).provider==='openai';
  const finished=await Promise.all([...executions,review]);checks.parallelWorkCompletes=finished.slice(0,4).every(result=>result.output.execution.provider==='openai')&&finished[4].output.verdict==='pass';
  await api('/api/settings',{concurrency:3});
  by('settings-close').click();
  let created=null;const planner=DJPlanner.open({onCreate(project){created=project;}});
  await until(()=>planner.dialog.querySelector('.wp-mode')?.value==='api','planner API mode');
  const goal=planner.dialog.querySelector('textarea');goal.value='根据现有资料形成验收摘要';goal.dispatchEvent(new Event('input',{bubbles:true}));planner.dialog.querySelector('.wp-next').click();
  await until(()=>!!planner.dialog.querySelector('.wp-agent-model'),'planner recommended models');
  const model=planner.dialog.querySelector('.wp-agent-model');checks.plannerModelCatalog=[...model.options].some(option=>option.value===ids.openai);model.value=ids.openai;model.dispatchEvent(new Event('change',{bubbles:true}));
  planner.dialog.querySelector('.wp-next').click();await until(()=>planner.dialog.querySelector('.wp-next')?.textContent==='确认并开工','planner execution plan');planner.dialog.querySelector('.wp-next').click();await until(()=>created!==null,'planner create');
  checks.plannerTeamModelProvider=created.workflow.agents[0].modelProvider==='openai'&&created.workflow.agents[0].model===ids.openai;
  await RelaySettings.open();await idle();
  checks.finalKeyNotEchoed=by('settings-provider-key').value==='';
  return {checks};
}
async function verify(win){
  const result=await win.webContents.executeJavaScript('('+browserVerification.toString()+')()');
  for(const provider of Object.keys(ids))for(const operation of ['models','recommend','plan','execute','judge'])result.checks[provider+'Protocol_'+operation]=requests.some(item=>item.provider===provider&&item.operation===operation);
  result.checks.sanitizedEvidence=!JSON.stringify(requests).includes('relay-fixture-key-');
  return result;
}
module.exports={fakeFetch,evidence,verify};
