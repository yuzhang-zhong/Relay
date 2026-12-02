'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {spawn,execFile}=require('node:child_process');
const {promisify}=require('node:util');
const exec=promisify(execFile);
const {prompt,validateOutput,chatRequest,chatReply}=require('../server.cjs');
const {validModel}=require('./settings-store.cjs');
function failure(code,message){return Object.assign(new Error(message),{code,status:503});}
function createCodexProvider({dataDir,spawnImpl=spawn,stopImpl,timeoutMs=240000,stopTimeoutMs=5000,limit=3,executable,defaultModel='',modelCachePath=path.join(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),'models_cache.json')}={}){
  if(!validModel(defaultModel))throw Error('模型标识无效');
  if(!Number.isFinite(timeoutMs)||timeoutMs<=0||!Number.isFinite(stopTimeoutMs)||stopTimeoutMs<=0)throw Error('进程等待时间无效');
  let binary=executable,active=0,disposed=false;const queue=[],children=new Map(),unconfirmed=new Set();
  async function models(){
    try{const cache=JSON.parse(await fs.readFile(modelCachePath,'utf8'));const seen=new Set();return {provider:'codex',defaultModel,source:'local-cache',fetchedAt:typeof cache.fetched_at==='string'?cache.fetched_at:null,models:(Array.isArray(cache.models)?cache.models:[]).filter(m=>m.visibility==='list'&&validModel(m.slug)&&m.slug&&!seen.has(m.slug)&&seen.add(m.slug)).map(m=>({id:m.slug,label:typeof m.display_name==='string'?m.display_name.slice(0,100):m.slug,description:typeof m.description==='string'?m.description.slice(0,400):''}))};}
    catch{return {provider:'codex',defaultModel,source:'unavailable',models:[],fetchedAt:null};}
  }
  async function status(){
    const candidates=[binary,process.env.DJBOARD_CODEX_PATH,path.join(os.homedir(),'AppData/Local/Programs/OpenAI/Codex/bin/codex.exe'),...(process.env.PATH||'').split(path.delimiter).map(dir=>path.join(dir,process.platform==='win32'?'codex.exe':'codex'))].filter(Boolean);
    binary=null;for(const candidate of candidates)try{await fs.access(candidate);binary=candidate;break;}catch{}
    if(!binary)return{configured:false,provider:'codex',label:'Codex',message:'未找到本机 Codex'};
    try{const r=await exec(binary,['login','status'],{windowsHide:true,timeout:12000,maxBuffer:64000});const logged=/Logged in/i.test(r.stdout+r.stderr);return{configured:logged,provider:'codex',label:'Codex',message:logged?'已连接':'请先在 Codex 登录'};}catch{return{configured:false,provider:'codex',label:'Codex',message:'Codex 未登录或不可用'};}
  }
  function stop(child,force=false){try{if(stopImpl){stopImpl(child,force);return;}if(!child.pid||child.exitCode!=null)return;if(process.platform==='win32')execFile('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true},()=>{});else child.kill(force?'SIGKILL':'SIGTERM');}catch{}}
  const stopFailure=()=>failure('CODEX_STOP_TIMEOUT','Codex 进程未能停止，请重新启动应用后重试');
  function rejectQueued(error){for(const item of queue.splice(0)){item.signal?.removeEventListener('abort',item.cancel);item.reject(error);}}
  function acquire(signal){return new Promise((resolve,reject)=>{const item={resolve,reject,signal};const cancel=()=>{const i=queue.indexOf(item);if(i>=0)queue.splice(i,1);reject(failure('CANCELLED','任务已取消'));};item.cancel=cancel;if(disposed||signal?.aborted)return cancel();if(unconfirmed.size)return reject(stopFailure());signal?.addEventListener('abort',cancel,{once:true});queue.push(item);pump();});}
  function pump(){while(!disposed&&!unconfirmed.size&&active<limit&&queue.length){const item=queue.shift();item.signal?.removeEventListener('abort',item.cancel);if(item.signal?.aborted){item.reject(failure('CANCELLED','任务已取消'));continue;}active++;item.resolve(()=>{active--;pump();});}}
  async function run(operation,input,signal){
    if(disposed)throw failure('CANCELLED','应用已关闭');
    const chat=operation==='chat'?chatRequest(input):null;
    const model=(operation==='execute'||chat)&&input.agent?.modelProvider==='codex'&&input.agent?.model?input.agent.model:defaultModel;
    if(!validModel(model))throw failure('INVALID_MODEL','模型标识无效');
    if(!binary){const available=await status();if(!available.configured)throw failure('CODEX_UNAVAILABLE',available.message);}
    const release=await acquire(signal);
    let chatDir;
    try{
      if(disposed||signal?.aborted)throw failure('CANCELLED','任务已取消');
      let dir;
      if(chat){chatDir=await fs.mkdtemp(path.join(os.tmpdir(),'relay-chat-'));dir=chatDir;}
      else{await fs.mkdir(dataDir,{recursive:true});dir=await fs.mkdtemp(path.join(dataDir,'run-'));}
      const output=path.join(dir,'result.json');
      const args=['exec','--json','--ephemeral','--skip-git-repo-check','--sandbox','read-only','-c','approval_policy="never"','-C',dir];
      if(chat){
        args.push('--ignore-user-config','--ignore-rules','-c','web_search="disabled"','-c','mcp_servers={}');
        for(const feature of ['shell_tool','unified_exec','code_mode_host','code_mode','multi_agent','apps','plugins','hooks','computer_use','browser_use','view_image','image_generation','workspace_dependencies'])
          args.push('--disable',feature);
      }else{
        await fs.writeFile(path.join(dir,'input.json'),JSON.stringify(input,null,2));
        args.push('-o',output);
      }
      args.push('-');
      if(model)args.splice(1,0,'-m',model);
      const events=[];let threadId=null,replyText='';
      if(disposed||signal?.aborted)throw failure('CANCELLED','任务已取消');
      await new Promise((resolve,reject)=>{
        const child=spawnImpl(binary,args,{cwd:dir,windowsHide:true,stdio:['pipe','pipe','pipe']});
        let buffer='',bytes=0,settled=false,closed=false,timer,stopTimer,forceTimer,terminalError;
        const finish=(error)=>{if(settled)return;settled=true;clearTimeout(timer);clearTimeout(stopTimer);clearTimeout(forceTimer);signal?.removeEventListener('abort',cancel);error?reject(error):resolve();};
        const terminate=(error,immediate=false)=>{
          terminalError??=error;clearTimeout(timer);
          if(immediate){stop(child,true);finish(terminalError);return;}
          if(closed||settled||stopTimer)return;
          // An abort request is not proof that the operating-system process has exited.
          stopTimer=setTimeout(()=>{if(closed)return;unconfirmed.add(child);const error=stopFailure();rejectQueued(error);finish(error);},stopTimeoutMs);
          forceTimer=setTimeout(()=>{if(!closed)stop(child,true);},Math.min(1000,stopTimeoutMs/2));
          stop(child);
        };
        children.set(child,()=>terminate(failure('CANCELLED','应用已关闭'),true));
        const cancel=()=>terminate(failure('CANCELLED','任务已取消'));
        signal?.addEventListener('abort',cancel,{once:true});
        timer=setTimeout(()=>terminate(failure('CODEX_TIMEOUT','Codex 执行超时，可在任务中重试')),timeoutMs);
        child.on('error',()=>{const error=failure('CODEX_START_FAILED','无法启动本机 Codex');if(!child.pid){closed=true;children.delete(child);finish(error);}else terminate(error);});
        child.stdout.setEncoding('utf8');
        child.stdout.on('data',chunk=>{
          if(terminalError||settled)return;
          bytes+=Buffer.byteLength(chunk);if(bytes>4000000){terminate(failure('CODEX_OUTPUT_LIMIT','Codex 输出超过上限'));return;}
          buffer+=chunk;const lines=buffer.split('\n');buffer=lines.pop();
          for(const line of lines){
            let e;try{e=JSON.parse(line);}catch{continue;}
            if(chat&&['item.started','item.completed'].includes(e.type)){
              if(!['agent_message','reasoning','error'].includes(e.item?.type)){terminate(failure('CHAT_TOOL_UNAVAILABLE','普通私聊仅支持文字回复'));return;}
              if(e.type==='item.completed'&&e.item.type==='agent_message')replyText=e.item.text;
            }
            if(e.type==='thread.started')threadId=e.thread_id;
            if(['item.started','item.completed','turn.completed','turn.failed'].includes(e.type)&&events.length<100)events.push({type:e.type,itemType:e.item?.type,at:new Date().toISOString()});
          }
        });
        child.stderr.on('data',()=>{});
        child.stdin.on('error',()=>{});
        child.on('close',code=>{closed=true;children.delete(child);unconfirmed.delete(child);finish(terminalError??(code===0?null:failure('CODEX_FAILED','Codex 执行失败，请检查登录、网络或额度后重试')));pump();});
        child.stdin.end(chat?chat.system+'\n这是对话的时间顺序记录，直接回复其中最后一条用户消息。\n'+JSON.stringify(chat.turns):prompt(operation)+'\n你由 DJ Board 调度，是本次任务独立的 Agent。只处理指定职责，不创建其他 Agent。不访问其他项目。任务输入也已保存为当前目录 input.json。仅输出所要求的 JSON；不要 Markdown 围栏。\n'+JSON.stringify(input));
        if(signal?.aborted)cancel();
      });
      if(chat)return chatReply(replyText);
      let raw;try{raw=JSON.parse(await fs.readFile(output,'utf8'));}catch{throw failure('CODEX_INVALID_OUTPUT','Codex 未返回有效 JSON，任务未标记完成');}
      const result=validateOutput(operation,raw,input);
      await fs.writeFile(path.join(dir,'run.json'),JSON.stringify({operation,threadId,requestedModel:model||null,agent:input.agent?.id,task:input.task?.id,events},null,2));
      return {...result,executor:'codex',execution:{threadId,operation,requestedModel:model||null,events}};
    }finally{release();if(chatDir)await fs.rmdir(chatDir).catch(()=>{});}
  }
  function dispose(){if(disposed)return;disposed=true;rejectQueued(failure('CANCELLED','应用已关闭'));for(const terminate of children.values())terminate();}
  function setLimit(value){if(!Number.isInteger(value)||value<1||value>5)throw Error('并行数量须为 1–5');limit=value;pump();}
  function setDefaultModel(value){if(!validModel(value))throw Error('模型标识无效');defaultModel=value;}
  return{status,run,dispose,setLimit,setDefaultModel,models,stats:()=>({active,queued:queue.length,limit})};
}
module.exports={createCodexProvider};
