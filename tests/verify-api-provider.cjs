'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {API_PROVIDERS,providerInfo,createApiProvider}=require('../desktop/api-provider.cjs');
const output={title:'结果',summary:'完成',content:'24',format:'text'};
const config={key:'test-key-never-print',model:'default-model'};
const json=value=>new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
function adapter(fetchImpl,overrides={}){return createApiProvider({getConfig:()=>config,prompt:()=> 'Only JSON.',validateOutput:(_op,result)=>{assert.equal(result.title,'结果');return result;},fetchImpl,...overrides});}
function generated(provider,content=JSON.stringify(output)){return provider==='anthropic'?{content:[{type:'thinking',thinking:'not text'},{type:'text',text:content}],stop_reason:'end_turn'}:provider==='google'?{candidates:[{finishReason:'STOP',content:{parts:[{text:'not answer',thought:true},{text:content}]}}]}:{choices:[{finish_reason:'stop',message:{content}}]};}
test('Private chat uses native multi-turn text on every service without tools or task artifacts',async()=>{
  const messages=[{role:'user',content:'第一轮'},{role:'assistant',content:'第一轮回复'},{role:'user',content:'第二轮'}];
  for(const provider of API_PROVIDERS){
    let body;const api=adapter(async(_url,request)=>{body=JSON.parse(request.body);return json(generated(provider,'我记得'));});
    const response=await api.run('chat',{agent:{id:'ink',name:'墨墨',role:'编辑',modelProvider:provider,model:'chosen-model'},messages,inputs:['SECRET PROJECT']},undefined,provider);
    assert.deepEqual(response,{content:'我记得'});assert(!JSON.stringify(body).includes('SECRET PROJECT'));assert(!('tools' in body));
    if(provider==='google'){assert.deepEqual(body.contents.map(m=>[m.role,m.parts[0].text]),[['user','第一轮'],['model','第一轮回复'],['user','第二轮']]);assert(!body.generationConfig.responseMimeType);}
    else{assert.equal(body.model,'chosen-model');assert.deepEqual(body.messages.slice(provider==='anthropic'?0:1),messages);assert(!body.response_format);}
  }
});

test('Provider defaults and protocols use their own authentication, body and endpoint',async()=>{
 assert.deepEqual(API_PROVIDERS,['openai','anthropic','google','api']);assert.throws(()=>providerInfo('codex'));
 for(const provider of API_PROVIDERS){let captured;const api=adapter(async(url,request)=>{captured={url:String(url),request,body:JSON.parse(request.body)};return json(generated(provider,'```json\n'+JSON.stringify(output)+'\n```'));});
  const result=await api.run('execute',{agent:{modelProvider:provider,model:provider==='google'?'models/gemini-test':'chosen-model'}},undefined,provider);
  assert.equal(result.content,'24');assert.equal(result.execution.provider,provider);assert.equal(captured.request.redirect,'error');assert.equal(captured.request.signal.aborted,false);assert(!captured.url.includes(config.key));
  if(provider==='anthropic'){assert.equal(captured.url,'https://api.anthropic.com/v1/messages');assert.equal(captured.request.headers.Authorization,'Bearer '+config.key);assert.equal(captured.request.headers['anthropic-version'],'2026-10-21');assert.equal(captured.body.max_tokens,8192);assert.equal(captured.body.system,'Only JSON.');}
  else if(provider==='google'){assert.equal(captured.url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent');assert.equal(captured.request.headers['x-goog-api-key'],config.key);assert.equal(captured.body.generationConfig.responseMimeType,'application/json');assert.equal(captured.body.contents[0].role,'user');}
  else{assert.equal(captured.url,'https://api.openai.com/v1/chat/completions');assert.equal(captured.request.headers.Authorization,'Bearer '+config.key);assert.deepEqual(captured.body.response_format,{type:'json_object'});}
 }
});
test('Agent model overrides are scoped to the exact service and execution only',async()=>{
 const chosen=[];const api=adapter(async(_url,request)=>{chosen.push(JSON.parse(request.body).model);return json(generated('openai'));});
 await api.run('execute',{agent:{modelProvider:'api',model:'other-provider'}},undefined,'openai');
 await api.run('execute',{agent:{modelProvider:'openai',model:'selected'}},undefined,'openai');
 await api.run('judge',{agent:{modelProvider:'openai',model:'selected'}},undefined,'openai');
 assert.deepEqual(chosen,['default-model','selected','default-model']);
 await assert.rejects(api.run('execute',{agent:{modelProvider:'openai',model:'--bad'}},undefined,'openai'),e=>e.code==='INVALID_MODEL');
});
test('Google catalog follows page tokens, normalizes IDs and excludes non-text models',async()=>{
 const urls=[];const api=adapter(async url=>{urls.push(String(url));return json(urls.length===1?{models:[{name:'models/gemini-test',displayName:'Gemini Test',supportedGenerationMethods:['generateContent']},{name:'models/embedding-1',supportedGenerationMethods:['embedContent']}],nextPageToken:'page/2'}:{models:[{name:'models/gemini-other',supportedGenerationMethods:['generateContent']},{name:'models/gemini-image',supportedGenerationMethods:['generateContent']}]});});
 const catalog=await api.models('google');assert.deepEqual(catalog.models.map(m=>m.id),['gemini-test','gemini-other']);assert.equal(new URL(urls[1]).searchParams.get('pageToken'),'page/2');assert.equal(catalog.defaultModel,'default-model');assert.equal(catalog.source,'api');
});
test('Claude catalog paginates using after_id and excludes retired models',async()=>{
 const urls=[];const api=adapter(async url=>{urls.push(String(url));return json(urls.length===1?{data:[{id:'claude-new',display_name:'Claude New'},{id:'claude-retired',lifecycle:'retired'}],has_more:true,last_id:'claude-retired'}:{data:[{id:'claude-older'}],has_more:false});});
 assert.deepEqual((await api.models('anthropic')).models.map(m=>m.id),['claude-new','claude-older']);assert.equal(new URL(urls[1]).searchParams.get('after_id'),'claude-retired');
});
test('OpenAI-compatible catalog filters media and honors declared text capability',async()=>{
 const api=adapter(async()=>json({data:[{id:'gpt-example'},{id:'text-embedding-3-small'},{id:'gpt-realtime'},{id:'vendor/custom',output_modalities:['text']},{id:'vendor/media',output_modalities:['image']},{id:'default-model'},{id:'unknown-untyped'}]}));
 assert.deepEqual((await api.models('api')).models.map(m=>m.id),['gpt-example','vendor/custom','default-model']);assert.equal((await api.models('api')).capabilitiesVerified,false);
});
test('Catalog rejects malformed payloads and repeated cursors instead of partial success',async()=>{
 const invalid=adapter(async()=>json({unexpected:[]}));await assert.rejects(invalid.models('openai'),e=>e.code==='INVALID_MODEL_CATALOG');
 let count=0;const repeated=adapter(async()=>{count++;return json({models:[],nextPageToken:'same'});});await assert.rejects(repeated.models('google'),e=>e.code==='INVALID_MODEL_CATALOG');assert.equal(count,2);
});
test('Missing credentials, unsafe origins and redirects fail without sending or leaking secrets',async()=>{
 let called=0;const fetchImpl=async()=>{called++;return new Response('',{status:302,headers:{Location:'https://bad.example'}});};
 for(const candidate of [{key:''},{...config,base:'http://remote.example/v1'},{...config,base:'https://user:pass@example.test/v1'},{...config,base:'https://example.test/v1?key=secret'}]){await assert.rejects(adapter(fetchImpl,{getConfig:()=>candidate}).models('openai'));}assert.equal(called,0);
 await assert.rejects(adapter(fetchImpl).models('openai'),e=>e.code==='MODEL_REDIRECT'&&!e.message.includes(config.key));assert.equal(called,1);
 const network=adapter(async()=>{throw Error('request failed '+config.key);});await assert.rejects(network.models('openai'),e=>e.code==='MODEL_NETWORK_ERROR'&&!e.message.includes(config.key));
 const denied=adapter(async()=>new Response(config.key,{status:401}));await assert.rejects(denied.models('openai'),e=>e.code==='MODEL_HTTP_ERROR'&&!e.message.includes(config.key));
 let url;await adapter(async value=>{url=String(value);return json({data:[]});},{getConfig:()=>({...config,base:'http://127.0.0.1:1234/v1'})}).models('api');assert.equal(url,'http://127.0.0.1:1234/v1/models');
});
test('Cancellation is propagated before dispatch and during in-flight requests',async()=>{
 let calls=0;const early=new AbortController();early.abort();const api=adapter(async()=>{calls++;return json(generated('openai'));});await assert.rejects(api.run('execute',{},early.signal,'openai'),e=>e.code==='CANCELLED');assert.equal(calls,0);
 const controller=new AbortController();const pending=adapter(async(_url,request)=>new Promise((_,reject)=>{calls++;request.signal.addEventListener('abort',()=>reject(Error(config.key)),{once:true});}));const run=pending.run('execute',{},controller.signal,'openai');await new Promise(r=>setTimeout(r,0));controller.abort();await assert.rejects(run,e=>e.code==='CANCELLED'&&!e.message.includes(config.key));
});
test('Incomplete, invalid or empty generated output never becomes a successful task',async()=>{
 const malformed=adapter(async()=>json(generated('openai','not JSON')));await assert.rejects(malformed.run('execute',{},undefined,'openai'),e=>e.code==='INVALID_MODEL_OUTPUT');
 const truncated=adapter(async()=>json({choices:[{finish_reason:'length',message:{content:JSON.stringify(output)}}]}));await assert.rejects(truncated.run('execute',{},undefined,'openai'),e=>e.code==='MODEL_TRUNCATED');
 const empty=adapter(async()=>json({candidates:[]}));await assert.rejects(empty.run('execute',{},undefined,'google'),e=>e.code==='MODEL_EMPTY_OUTPUT');
 const bad=adapter(async()=>json(generated('openai','{}')));await assert.rejects(bad.run('execute',{},undefined,'openai'),e=>e.code==='INVALID_MODEL_OUTPUT');
});
test('Connection check makes a generation request; no-default check reports authentication only',async()=>{
 for(const provider of API_PROVIDERS){let request;const api=adapter(async(_url,options)=>{request=options;return json(generated(provider,'OK'));});assert.equal((await api.check(provider)).ok,true);const body=JSON.parse(request.body);assert.equal(request.method,'POST');assert(!body.response_format);assert(!body.generationConfig?.responseMimeType);}
 let called;const only=adapter(async(_url,request)=>{called=request;return json({data:[]});},{getConfig:()=>({...config,model:''})});const result=await only.check('openai');assert.equal(called.method,'GET');assert.match(result.message,/未验证生成能力/);
});
