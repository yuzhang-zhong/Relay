const {test}=require('node:test'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {createCodexProvider}=require('../desktop/codex-provider.cjs');
test('Codex isolates task directories, caps parallel runs and cancels queued requests',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'dj-codex-test-')),calls=[];
 const provider=createCodexProvider({dataDir:dir,executable:process.execPath,limit:2,spawnImpl:(bin,args,options)=>{
  const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();child.exitCode=null;
  calls.push({bin,args,options,child});return child;
 }});
 const input={task:{id:'one'},agent:{id:'probe'}};
 const a=provider.run('execute',input),b=provider.run('execute',{...input,agent:{id:'scale'}});
 while(calls.length<2)await new Promise(r=>setTimeout(r,5));
 const controller=new AbortController();const queued=provider.run('execute',input,controller.signal);controller.abort();await assert.rejects(queued,/取消/);
 assert.equal(calls.length,2);assert.notEqual(calls[0].options.cwd,calls[1].options.cwd);
 for(const call of calls){assert.equal(call.options.windowsHide,true);assert.equal(call.args[call.args.indexOf('--sandbox')+1],'read-only');assert(call.args.includes('--ephemeral'));const output=call.args[call.args.indexOf('-o')+1];await fs.writeFile(output,JSON.stringify({title:'结果',summary:'计算完成',content:'5',format:'text',checks:[],artifacts:[]}));call.child.stdout.write(JSON.stringify({type:'thread.started',thread_id:path.basename(call.options.cwd)})+'\n');call.child.exitCode=0;call.child.emit('close',0);}
 const results=await Promise.all([a,b]);assert(results.every(r=>r.executor==='codex'));assert.notEqual(results[0].execution.threadId,results[1].execution.threadId);provider.dispose();
});
test('Malformed Codex output fails instead of becoming a deliverable',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'dj-codex-invalid-'));
 const provider=createCodexProvider({dataDir:dir,executable:process.execPath,spawnImpl:()=>{
  const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();child.stdin.on('finish',()=>{child.exitCode=0;child.emit('close',0);});return child;
 }});
 await assert.rejects(provider.run('execute',{}),e=>e.code==='CODEX_INVALID_OUTPUT');provider.dispose();
});

async function processHarness(t,options={}){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'relay-codex-stop-')),calls=[],stops=[];
 const provider=createCodexProvider({dataDir:dir,executable:process.execPath,limit:1,stopTimeoutMs:500,...options,stopImpl:(child,force)=>stops.push({child,force}),spawnImpl:(_binary,args)=>{
  const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();child.pid=100000+calls.length;child.exitCode=null;calls.push({child,args});return child;
 }});
 t.after(()=>provider.dispose());
 async function until(predicate){const end=Date.now()+1000;while(!predicate()){assert(Date.now()<end,'mock process did not reach expected state');await new Promise(resolve=>setTimeout(resolve,2));}}
 function close(index,code=1){calls[index].child.exitCode=code;calls[index].child.emit('close',code);}
 async function complete(index){const {args}=calls[index];await fs.writeFile(args[args.indexOf('-o')+1],JSON.stringify({title:'结果',summary:'完成',content:'1',format:'text'}));close(index,0);}
 return {provider,calls,stops,until,close,complete};
}

test('Private Codex chat sends just the conversation, gets plain text from stdout, and leaves no run files',async t=>{
 const h=await processHarness(t),agent={id:'ink',name:'墨墨',modelProvider:'codex',model:'chosen-model'};
 const running=h.provider.run('chat',{agent,messages:[{role:'user',content:'还记得吗？'}],task:{title:'私密任务'}});
 await h.until(()=>h.calls.length===1);
 const {args,child}=h.calls[0],dir=args[args.indexOf('-C')+1],request=child.stdin.read().toString();
 assert.equal(args[args.indexOf('-m')+1],'chosen-model');assert(!args.includes('-o'));assert(args.includes('--ignore-user-config'));assert(args.includes('shell_tool'));assert(args.includes('mcp_servers={}'));
 assert.deepEqual(await fs.readdir(dir),[]);assert(request.includes('还记得吗？'));assert(!request.includes('私密任务'));
 child.stdout.write(JSON.stringify({type:'item.completed',item:{type:'error',message:'test warning'}})+'\n');
 child.stdout.write(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'记得。'}})+'\n');
 h.close(0,0);assert.deepEqual(await running,{content:'记得。'});await assert.rejects(fs.stat(dir),{code:'ENOENT'});
});

test('Running cancellation keeps its slot until child close before launching the next task',{timeout:3000},async t=>{
 const h=await processHarness(t),controller=new AbortController();let settled=false;
 const running=h.provider.run('execute',{},controller.signal);running.then(()=>{settled=true;},()=>{settled=true;});const cancelled=assert.rejects(running,e=>e.code==='CANCELLED');
 await h.until(()=>h.calls.length===1);const next=h.provider.run('execute',{});await h.until(()=>h.provider.stats().queued===1);controller.abort();
 await new Promise(resolve=>setTimeout(resolve,20));assert.equal(settled,false);assert.equal(h.stops[0].child,h.calls[0].child);assert.equal(h.calls.length,1);assert.deepEqual(h.provider.stats(),{active:1,queued:1,limit:1});
 h.close(0);await cancelled;await h.until(()=>h.calls.length===2);await h.complete(1);await next;assert.deepEqual(h.provider.stats(),{active:0,queued:0,limit:1});
});

test('Timeout also waits for process close and retains the original timeout failure',{timeout:3000},async t=>{
 const h=await processHarness(t,{timeoutMs:40});let settled=false;
 const running=h.provider.run('execute',{});running.then(()=>{settled=true;},()=>{settled=true;});const rejected=assert.rejects(running,e=>e.code==='CODEX_TIMEOUT');await h.until(()=>h.calls.length===1);
 const next=h.provider.run('execute',{});await h.until(()=>h.stops.length>0);assert.equal(settled,false);assert.equal(h.calls.length,1);assert.equal(h.provider.stats().active,1);
 h.close(0);await rejected;await h.until(()=>h.calls.length===2);await h.complete(1);await next;
});

test('An unconfirmed stop is bounded, blocks replacement processes and remains tracked for disposal',{timeout:3000},async t=>{
 const h=await processHarness(t,{stopTimeoutMs:40}),controller=new AbortController();
 const running=h.provider.run('execute',{},controller.signal),rejected=assert.rejects(running,e=>e.code==='CODEX_STOP_TIMEOUT');await h.until(()=>h.calls.length===1);
 const waiting=h.provider.run('execute',{}),waitingRejected=assert.rejects(waiting,e=>e.code==='CODEX_STOP_TIMEOUT');await h.until(()=>h.provider.stats().queued===1);controller.abort();
 await Promise.all([rejected,waitingRejected]);assert.equal(h.calls.length,1);assert(h.stops.some(stop=>stop.force));assert.deepEqual(h.provider.stats(),{active:0,queued:0,limit:1});
 await assert.rejects(h.provider.run('execute',{}),e=>e.code==='CODEX_STOP_TIMEOUT');assert.equal(h.calls.length,1);
 const stops=h.stops.length;h.provider.dispose();assert.equal(h.stops.length,stops+1);assert.equal(h.stops.at(-1).child,h.calls[0].child);h.close(0);
});

test('Disposal rejects running and queued work promptly without awaiting process close',{timeout:3000},async t=>{
 const h=await processHarness(t);const running=h.provider.run('execute',{}),rejected=assert.rejects(running,e=>e.code==='CANCELLED');await h.until(()=>h.calls.length===1);
 const waiting=h.provider.run('execute',{}),waitingRejected=assert.rejects(waiting,e=>e.code==='CANCELLED');await h.until(()=>h.provider.stats().queued===1);
 h.provider.dispose();await Promise.all([rejected,waitingRejected]);assert.equal(h.calls.length,1);assert.equal(h.stops.at(-1).force,true);assert.deepEqual(h.provider.stats(),{active:0,queued:0,limit:1});
 await assert.rejects(h.provider.run('execute',{}),e=>e.code==='CANCELLED');h.close(0);
});

test('Per-agent Codex models override the default only for the matching provider',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'relay-model-test-')),calls=[];
 const provider=createCodexProvider({dataDir:dir,defaultModel:'codex-default',executable:process.execPath,spawnImpl:(bin,args)=>{
  calls.push(args);const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();child.exitCode=null;
  child.stdin.on('finish',async()=>{await fs.writeFile(args[args.indexOf('-o')+1],JSON.stringify({title:'结果',summary:'完成',content:'1',format:'text'}));child.exitCode=0;child.emit('close',0);});return child;
 }});
 const chosen=await provider.run('execute',{agent:{model:'agent-model',modelProvider:'codex'}});assert.equal(calls[0][calls[0].indexOf('-m')+1],'agent-model');assert.equal(chosen.execution.requestedModel,'agent-model');
 await provider.run('execute',{agent:{model:'api-only-model',modelProvider:'api'}});assert.equal(calls[1][calls[1].indexOf('-m')+1],'codex-default');
 provider.setDefaultModel('');await provider.run('execute',{agent:{model:'',modelProvider:'codex'}});assert.equal(calls[2].includes('-m'),false);
 await assert.rejects(provider.run('execute',{agent:{model:'--unsafe',modelProvider:'codex'}}),/模型标识/);assert.equal(calls.length,3);provider.dispose();
});

test('Catalog reads only public, listed model metadata and tolerates unavailable cache',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'relay-catalog-')),file=path.join(dir,'models.json');
 await fs.writeFile(file,JSON.stringify({identity:'private metadata',fetched_at:'2026-11-13',models:[{slug:'model-a',display_name:'A',description:'Fast',visibility:'list'},{slug:'model-hidden',visibility:'hide'},{slug:'--bad',visibility:'list'}]}));
 const provider=createCodexProvider({dataDir:dir,modelCachePath:file});assert.deepEqual((await provider.models()).models,[{id:'model-a',label:'A',description:'Fast'}]);assert.equal(JSON.stringify(await provider.models()).includes('private metadata'),false);await fs.unlink(file);assert.equal((await provider.models()).source,'unavailable');
});

test('Legacy API rejects Codex selection; recommendation enforces the supplied catalog',async()=>{
 const {modelCall,validateOutput}=require('../server.cjs'),models=[];
 const fake=async(url,request)=>{models.push(JSON.parse(request.body).model);return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({title:'结果',summary:'完成',content:'1',format:'text'})}}]})};};
 const config={key:'test',base:'https://example.test/v1',model:'api-default'};
 await assert.rejects(modelCall('execute',{agent:{model:'codex-only',modelProvider:'codex'}},config,fake),error=>error.code==='DESKTOP_PROVIDER_REQUIRED'&&error.status===409);
 await modelCall('execute',{agent:{model:'vendor/model',modelProvider:'api'}},config,fake);assert.deepEqual(models,['vendor/model']);
 const agents=[{id:'probe',name:'Scout',functionLabel:'资料整理',role:'research',personality:'curious',model:'model-a'}];
 const input={availableModels:[{id:'model-a'}],modelProvider:'codex'};assert.equal(validateOutput('recommend',{agents},input).agents[0].model,'model-a');
 assert.throws(()=>validateOutput('recommend',{agents},{availableModels:[]}),/名单/);
 agents[0].model='';assert.equal(validateOutput('recommend',{agents},{availableModels:[]}).agents[0].model,'');
});
