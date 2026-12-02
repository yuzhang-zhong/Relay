'use strict';
const {chatRequest,chatReply}=require('../server.cjs');

// Protocol references checked 2026-11-13:
// developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create
// platform.claude.com/docs/en/api/messages/create (2026-10-21)
// aistudio.google.com/api-reference/generate-content/generate-content
const API_PROVIDERS=Object.freeze(['openai','anthropic','google','api']);
const INFO=Object.freeze({
  openai:{label:'OpenAI',base:'https://api.openai.com/v1'},
  anthropic:{label:'Anthropic Claude',base:'https://api.anthropic.com/v1'},
  google:{label:'Google Gemini',base:'https://generativelanguage.googleapis.com/v1beta'},
  api:{label:'OpenAI 兼容 API',base:'https://api.openai.com/v1'}
});
const validModel=value=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,99}$/.test(value);
const fail=(code,message,status=503)=>Object.assign(new Error(message),{code,status});
function providerInfo(id){if(!API_PROVIDERS.includes(id))throw fail('INVALID_PROVIDER','不支持的模型服务',400);return {...INFO[id]};}
const responseOnlyFamilies=['gpt-5-pro','gpt-5.2-pro','gpt-5.4-pro','gpt-5.5-pro','o3-pro','gpt-5-codex','gpt-5.1-codex','gpt-5.2-codex','gpt-5.3-codex','codex-mini-latest','computer-use-preview','o3-deep-research','o4-mini-deep-research'];
function chatModelSupported(provider,base,model){if(!['openai','api'].includes(provider))return true;let url;try{url=new URL(base);}catch{return false;}return url.hostname!=='api.openai.com'||!responseOnlyFamilies.some(family=>model===family||model.startsWith(family+'-'));}

function createApiProvider({getConfig,fetchImpl=fetch,validateOutput,prompt}){
  if(typeof getConfig!=='function'||typeof validateOutput!=='function'||typeof prompt!=='function')throw Error('API adapter dependencies are required');
  async function configFor(provider){
    const info=providerInfo(provider),config=await getConfig(provider);
    if(!config||typeof config.key!=='string'||!config.key.trim())throw fail('MODEL_NOT_CONFIGURED',info.label+' 尚未配置 API Key');
    if(config.key.length>16384||/[\r\n]/.test(config.key))throw fail('INVALID_CONFIG','API Key 格式无效',400);
    let base;try{base=new URL(config.base||info.base);}catch{throw fail('INVALID_CONFIG','API 地址无效',400);}
    if(base.username||base.password||base.search||base.hash||!['http:','https:'].includes(base.protocol))throw fail('INVALID_CONFIG','API 地址不能包含凭据、查询参数或片段',400);
    if(base.protocol!=='https:'&&!['127.0.0.1','localhost','[::1]'].includes(base.hostname))throw fail('INVALID_CONFIG','远端 API 地址须使用 HTTPS',400);
    if(!base.pathname||base.pathname==='/')base.pathname=new URL(info.base).pathname;
    base.pathname=base.pathname.replace(/\/+$/,'')+'/';
    const model=config.model??'';if(model!==''&&!validModel(model))throw fail('INVALID_MODEL','默认模型标识无效',400);
    return {key:config.key.trim(),base,model};
  }
  function headers(provider,key){return provider==='google'?{'x-goog-api-key':key,'Content-Type':'application/json'}:provider==='anthropic'?{Authorization:'Bearer '+key,'anthropic-version':'2026-10-21','Content-Type':'application/json'}:{Authorization:'Bearer '+key,'Content-Type':'application/json'};}
  function signalFor(signal,timeout=90000){return AbortSignal.any([AbortSignal.timeout(timeout),...(signal?[signal]:[])]);}
  function cancellation(signal){return fail(signal?.reason?.name==='TimeoutError'?'MODEL_TIMEOUT':'CANCELLED',signal?.reason?.name==='TimeoutError'?'模型请求超时，可重试':'任务已取消');}
  async function request(provider,config,url,body,signal){
    if(signal.aborted)throw cancellation(signal);
    try{
      const response=await fetchImpl(url,{method:body===undefined?'GET':'POST',headers:headers(provider,config.key),...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal});
      if(signal.aborted)throw cancellation(signal);
      if(response.status>=300&&response.status<400||response.redirected)throw fail('MODEL_REDIRECT','模型服务要求重定向，请直接填写最终 API 地址');
      if(!response.ok){const hint=response.status===401||response.status===403?'鉴权失败，请检查 Key 和模型权限':response.status===429?'请求过于频繁或额度不足':response.status===404?'模型或接口不存在':'模型服务请求失败';throw fail('MODEL_HTTP_ERROR',providerInfo(provider).label+' '+hint+'（'+Number(response.status)+'）',502);}
      let raw='';
      if(response.body?.getReader){const reader=response.body.getReader(),decoder=new TextDecoder();let bytes=0;try{while(true){const {value,done}=await reader.read();if(done)break;if(signal.aborted)throw cancellation(signal);bytes+=value.byteLength;if(bytes>8000000)throw fail('MODEL_OUTPUT_LIMIT','模型服务响应过大',502);raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}}
      else if(typeof response.text==='function')raw=await response.text();
      else raw=JSON.stringify(await response.json());
      if(signal.aborted)throw cancellation(signal);
      if(Buffer.byteLength(raw)>8000000)throw fail('MODEL_OUTPUT_LIMIT','模型服务响应过大',502);
      try{return JSON.parse(raw);}catch{throw fail('INVALID_MODEL_OUTPUT','模型服务没有返回有效 JSON',502);}
    }catch(error){if(signal.aborted)throw cancellation(signal);if(error?.code&&['MODEL_REDIRECT','MODEL_HTTP_ERROR','MODEL_OUTPUT_LIMIT','INVALID_MODEL_OUTPUT','CANCELLED','MODEL_TIMEOUT'].includes(error.code))throw error;throw fail('MODEL_NETWORK_ERROR','无法连接模型服务，请检查网络和 API 地址',502);}
  }
  async function generate(provider,config,model,system,user,signal,{check=false,turns}={}){
    if(!validModel(model))throw fail('INVALID_MODEL','请先选择默认模型',400);
    if(!chatModelSupported(provider,config.base,model))throw fail('MODEL_ENDPOINT_UNSUPPORTED','该模型需要 Responses 接口，请选择支持 Chat Completions 的型号',400);
    let messages=turns??[{role:'user',content:user}];
    // A bounded history can begin mid-conversation. These protocols start with a user turn.
    if(['anthropic','google'].includes(provider)&&messages[0].role==='assistant')messages=[{role:'user',content:'继续之前的私聊。'},...messages];
    const jsonOutput=!check&&!turns;
    let url,body;
    if(provider==='anthropic'){
      url=new URL('messages',config.base);body={model,system,max_tokens:check?256:8192,messages};
    }else if(provider==='google'){
      const id=model.replace(/^models\//,'');if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(id))throw fail('INVALID_MODEL','Gemini 模型标识无效',400);
      url=new URL('models/'+encodeURIComponent(id)+':generateContent',config.base);body={systemInstruction:{parts:[{text:system}]},contents:messages.map(m=>({role:m.role==='assistant'?'model':m.role,parts:[{text:m.content}]})),generationConfig:{maxOutputTokens:check?1024:8192,...(jsonOutput?{responseMimeType:'application/json'}:{})}};
    }else{
      const official=config.base.hostname==='api.openai.com';url=new URL('chat/completions',config.base);body={model,...(official?{store:false}:{}),messages:[{role:'system',content:system},...messages],...(provider==='api'&&!official?{max_tokens:check?256:8192}:{max_completion_tokens:check?1024:8192}),...(jsonOutput?{response_format:{type:'json_object'}}:{})};
    }
    const response=await request(provider,config,url,body,signal);let text,finish;
    if(provider==='anthropic'){text=response.content?.filter(item=>item.type==='text'&&typeof item.text==='string').map(item=>item.text).join('\n');finish=response.stop_reason;}
    else if(provider==='google'){const candidate=response.candidates?.[0];text=candidate?.content?.parts?.filter(part=>part.thought!==true&&typeof part.text==='string').map(part=>part.text).join('\n');finish=candidate?.finishReason;}
    else{const choice=response.choices?.[0];text=choice?.message?.content;finish=choice?.finish_reason;if(Array.isArray(text))text=text.filter(part=>part.type==='text').map(part=>part.text).join('\n');}
    if(['max_tokens','length','MAX_TOKENS'].includes(finish))throw fail('MODEL_TRUNCATED','模型输出未完整生成，请缩小任务或更换模型',502);
    if(typeof text!=='string'||!text.trim())throw fail('MODEL_EMPTY_OUTPUT','模型没有返回文本结果，可能不支持该请求或拒绝了请求',502);
    return text.trim();
  }
  async function run(operation,input,signal,provider){
    if(!['recommend','plan','execute','judge','chat'].includes(operation))throw fail('UNKNOWN_OPERATION','不支持的操作',400);
    const config=await configFor(provider),model=['execute','chat'].includes(operation)&&input?.agent?.modelProvider===provider&&input.agent.model?input.agent.model:config.model;
    if(operation==='chat'){
      const {system,turns}=chatRequest(input);
      return chatReply(await generate(provider,config,model,system,null,signalFor(signal),{turns}));
    }
    const text=await generate(provider,config,model,prompt(operation),JSON.stringify(input),signalFor(signal));
    const cleaned=text.replace(/^\uFEFF/,'').replace(/^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```\s*$/i,'$1').trim();
    let output;try{output=JSON.parse(cleaned);}catch{throw fail('INVALID_MODEL_OUTPUT','模型没有返回有效 JSON 产物',502);}
    let result;try{result=validateOutput(operation,output,input);}catch{throw fail('INVALID_MODEL_OUTPUT','模型返回的内容不符合任务要求',502);}
    return operation==='execute'?{...result,execution:{provider,operation,requestedModel:model}}:result;
  }
  function textModel(provider,entry,defaultModel){
    const id=provider==='google'?entry.name?.replace(/^models\//,''):entry.id;
    if(!validModel(id)||entry.lifecycle==='retired')return false;
    if(/(?:embedding|embed-|whisper|tts|transcrib|moderation|dall-e|image|imagen|veo|sora|realtime|audio|live-|music|lyria)/i.test(id))return false;
    if(provider==='google')return Array.isArray(entry.supportedGenerationMethods)&&entry.supportedGenerationMethods.includes('generateContent');
    if(provider==='anthropic')return /^claude-/.test(id);
    const modalities=entry.output_modalities??entry.architecture?.output_modalities;
    if(Array.isArray(modalities))return modalities.includes('text');
    const supported=entry.supported_endpoints;if(Array.isArray(supported))return supported.some(endpoint=>/chat\/completions|messages|generateContent/.test(endpoint));
    // OpenAI's /models omits capability data; this is a conservative family filter,
    // not a successful generation probe. Compatible endpoints may expose metadata.
    return /^(?:ft:)?(?:gpt-|chatgpt-|o[1-9])/.test(id)||(provider==='api'&&(/(?:^|\/)(?:claude-|gemini-|deepseek|qwen|llama|mistral|mixtral|gemma|command-|kimi|glm|grok)/i.test(id)||id===defaultModel));
  }
  function describeModel(entry,id){
    if(typeof entry.description==='string'&&entry.description.trim())return entry.description.slice(0,500);
    // Selection hints follow model-family positioning, not measured per-ID performance.
    const hint=/haiku/i.test(id)?'模型族选型提示：优先考虑快速查询、简单编辑、格式转换和批量资料整理。':/opus/i.test(id)?'模型族选型提示：优先考虑复杂分析、困难问题复核、架构决策及跨步骤综合任务。':/sonnet/i.test(id)?'模型族选型提示：可优先尝试常规编码、测试、功能实现及中等复杂度分析。':/nano/i.test(id)?'模型族选型提示：优先尝试分类、字段提取、排序等规则明确的小任务。':/mini|flash|haiku|lite/i.test(id)?'模型族选型提示：优先尝试范围明确的摘要、提取、简单分析和日常执行任务。':/^o[1-9]|reasoner|thinking|pro(?:-|$)/i.test(id)?'模型族选型提示：可优先尝试多步推理、复杂分析和交叉复核。':'通用文本候选：可先用于资料整理、摘要与常规任务；未知复杂度时沿用项目默认模型。';
    const limits=[];for(const [label,value] of [['输入',entry.max_input_tokens??entry.inputTokenLimit],['输出',entry.max_tokens??entry.outputTokenLimit]])if(Number.isFinite(value)&&value>0)limits.push(label+'上限 '+value+' token');
    return hint+(limits.length?' '+limits.join('，')+'。':'')+' 这些是选型提示，不代表当前任务已验证。';
  }
  async function list(provider,config,signal){
    const found=new Map(),cursors=new Set();let cursor=null;
    for(let page=0;page<25;page++){
      const url=new URL('models',config.base);
      if(provider==='google'){url.searchParams.set('pageSize','1000');if(cursor)url.searchParams.set('pageToken',cursor);}
      else if(provider==='anthropic'){url.searchParams.set('limit','1000');if(cursor)url.searchParams.set('after_id',cursor);}
      else if(cursor)url.searchParams.set('after',cursor);
      const payload=await request(provider,config,url,undefined,signal),items=provider==='google'?payload.models:payload.data;
      if(!Array.isArray(items))throw fail('INVALID_MODEL_CATALOG','模型服务未返回有效模型目录',502);
      for(const item of items){if(!item||!textModel(provider,item,config.model))continue;const id=provider==='google'?item.name.replace(/^models\//,''):item.id;if(!chatModelSupported(provider,config.base,id))continue;found.set(id,{id,label:String(item.display_name??item.displayName??id).slice(0,160),description:describeModel(item,id)});}
      if(found.size>5000)throw fail('MODEL_CATALOG_LIMIT','模型目录过大，未能完整读取',502);
      const next=provider==='google'?payload.nextPageToken:payload.has_more?(payload.last_id??items.at(-1)?.id):null;
      if(provider!=='google'&&payload.has_more&&!next)throw fail('INVALID_MODEL_CATALOG','模型目录缺少下一页游标',502);
      if(!next)return {provider,defaultModel:config.model,models:[...found.values()],source:'api',capabilitiesVerified:provider==='google'||provider==='anthropic'};
      if(typeof next!=='string'||next.length>4096||cursors.has(next))throw fail('INVALID_MODEL_CATALOG','模型目录分页无效',502);cursors.add(next);cursor=next;
    }
    throw fail('MODEL_CATALOG_LIMIT','模型目录分页过多，未能完整读取',502);
  }
  async function models(provider){return list(provider,await configFor(provider),signalFor(undefined,12000));}
  async function check(provider){
    const config=await configFor(provider),signal=signalFor(undefined,30000);
    if(!config.model){await list(provider,config,signal);return {ok:true,message:'模型目录鉴权成功；尚未设置默认模型，未验证生成能力'};}
    await generate(provider,config,config.model,'This is a connection test. Reply only OK.','Reply OK.',signal,{check:true});
    return {ok:true,message:'默认模型已成功返回测试文本'};
  }
  return {run,models,check};
}
module.exports={API_PROVIDERS,providerInfo,createApiProvider,chatModelSupported};
