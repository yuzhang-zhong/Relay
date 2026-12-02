'use strict';
// Run with Node and an output directory. Only synthetic messages are sent to the
// signed-in local Codex. Everything belonging to Relay lives in a fresh profile.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const sleep = ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function launch() {
  const base=path.resolve(__dirname,'../../桌面版/DJ Board');
  if(!process.argv[2]) throw Error('请指定截图输出目录');
  const out=path.resolve(process.argv[2]);
  const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'relay-live-person-'));
  const appRoot=path.join(temporary,'resources','app');
  const profile=path.join(temporary,'profile');
  fs.mkdirSync(profile);fs.mkdirSync(appRoot,{recursive:true});fs.mkdirSync(out,{recursive:true});
  try {
    for(const item of fs.readdirSync(base,{withFileTypes:true})){
      if(item.isFile() && /\.(?:exe|dll|pak|dat|bin|json)$/i.test(item.name))
        fs.copyFileSync(path.join(base,item.name),path.join(temporary,item.name));
    }
    fs.cpSync(path.join(base,'locales'),path.join(temporary,'locales'),{recursive:true});
    fs.writeFileSync(path.join(appRoot,'package.json'),JSON.stringify({name:'relay-isolated-chat',main:'main.cjs',version:'1.0.0'}));
    fs.copyFileSync(__filename,path.join(appRoot,'main.cjs'));
    const env={...process.env,RELAY_DM_PACKAGE:base,RELAY_DM_PROFILE:profile,RELAY_DM_OUTPUT:out};
    const child=require('node:child_process').spawn(path.join(temporary,'DJ Board.exe'),['--headless-verify'],{env,cwd:temporary,windowsHide:true,stdio:'ignore'});
    const exit=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});
    const result=JSON.parse(fs.readFileSync(path.join(profile,'evidence.json'),'utf8'));
    if(exit!==0 || result.error) throw Error(result.error||'Electron exited '+exit);
    fs.writeFileSync(path.join(out,'05-真实Codex私聊.json'),JSON.stringify(result,null,2));
    console.log(JSON.stringify(result,null,2));
  } finally {
    if(path.dirname(temporary)===os.tmpdir() && path.basename(temporary).startsWith('relay-live-person-'))
      fs.rmSync(temporary,{recursive:true,force:true,maxRetries:5,retryDelay:300});
  }
}
function electronBootstrap(){
  const {app}=require('electron');
  const profile=process.env.RELAY_DM_PROFILE, base=process.env.RELAY_DM_PACKAGE, out=process.env.RELAY_DM_OUTPUT;
  assert.equal(path.dirname(path.dirname(profile)),os.tmpdir());
  assert.ok(path.basename(path.dirname(profile)).startsWith('relay-live-person-'));
  app.setPath('appData',profile);
  app.setPath('userData',path.join(profile,'DJ Board'));
  const write=result=>fs.writeFileSync(path.join(profile,'evidence.json'),JSON.stringify(result));
  let timedOut=setTimeout(()=>{write({error:'隐藏窗口启动或真实模型未在时限内完成'});app.exit(1);},520000);
  app.once('browser-window-created',(_,win)=>{
    win.webContents.once('did-finish-load',async()=>{
      try{
        const wc=win.webContents;
        assert.equal(path.normalize(app.getPath('userData')),path.join(profile,'DJ Board'));
        assert.equal(win.isVisible(),false);assert.equal(wc.getURL(),'djboard://app/');
        const run=async script=>{
          const result=await wc.executeJavaScript('(async()=>{try{return {value:await ('+script+')}}catch(error){return {failure:error.stack}}})()');
          if(result.failure)throw Error(result.failure);
          return result.value;
        };
        const wait=async(script,timeout=20000)=>{
          const until=Date.now()+timeout;
          while(Date.now()<until){const value=await run(script);if(value)return value;await sleep(180);}
          throw Error('等待超时 '+script);
        };
        const status=await run('(async()=>await (await fetch("/api/status")).json())()');
        assert.equal(status.provider,'codex');assert.equal(status.configured,true);
        const operations=[];
        wc.debugger.attach('1.3');await wc.debugger.sendCommand('Network.enable');
        wc.debugger.on('message',(_,name,{request})=>{
          if(name==='Network.requestWillBeSent' && request.url==='djboard://app/api/agent'){
            const post=JSON.parse(request.postData);
            operations.push({operation:post.operation,personId:post.input.agent.id,provider:post.input.agent.modelProvider,turns:post.input.messages?.length});
          }
        });
        const ids=await run('('+function(){
          const inputs=[{id:'orders',name:'订单.csv',type:'csv',content:'order_id,amount\nA01,15\nA02,25\nA02,25'}];
          const goal='分析订单数据';
          const make=name=>{
            const agents=DJPlanner.localRecommendation(goal,inputs);
            const names=name==='订单复盘'?{probe:'探针',sieve:'寻迹',scale:'砚青'}:{probe:'听澜',sieve:'闻溪',scale:'青衡'};
            for(const agent of agents){agent.name=names[agent.id]||agent.name;agent.modelProvider='codex';}
            return DJPlanner.makeProject({name,goal,inputs,agents,plan:DJPlanner.localPlan(goal,inputs,agents),source:'local-demo'});
          };
          const first=make('订单复盘'),other=make('售后跟进');
          // Seed an already completed synthetic board so any chat-triggered update
          // will be visible both as a changed version and as an extra dispatch.
          first.workflow.versions={};
          for(const task of first.tasks){
            const dependencies=Object.fromEntries(task.needs.map(id=>[id,first.workflow.results[id]]));
            const result={...DJRuntime.localExecute({goal,task,inputs,dependencies}),taskId:task.id,version:1,
              inputVersions:Object.fromEntries(task.needs.map(id=>[id,1])),createdAt:new Date().toISOString()};
            task.state='done';first.workflow.results[task.id]=result;first.workflow.versions[task.id]=[result];
          }
          first.workflow.mode='done';for(const stage of first.stages)stage.approved=true;
          workspace.projects.push(first,other);switchProject(other.id);switchProject(first.id);persistWorkspace();
          return {first:first.id,other:other.id,person:DJPeople.forMember(first,'sieve').id};
        }.toString()+')()');
        await wait('activeProject.workflow.mode==="done"');
        const snapshot=()=>run('('+function(){
          return workspace.projects.filter(p=>p.workflow).map(p=>({
            id:p.id,tasks:p.tasks.map(t=>[t.id,t.state]),
            versions:Object.fromEntries(Object.entries(p.workflow.results).map(([id,result])=>[id,result.version])),
            reworks:p.workflow.events.filter(e=>e.type==='task-rework').length,
            dispatches:p.workflow.events.filter(e=>e.type==='task-started').length,
            checkpoints:p.stages.map(stage=>stage.approved)
          }));
        }.toString()+')()');
        const before=await snapshot();
        const p=JSON.stringify(ids.person), transcript=()=>run('DJPeople.messages('+p+').map(({role,content,status})=>({role,content,status}))');
        const sendMessage=async(message,count)=>{
          await run('('+function(value){
            const dlg=document.querySelector('.wf-person-chat[open]'),field=dlg.querySelector('.person-chat-input');
            field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));
            if(!dlg.querySelector('.person-targets').hidden)throw Error('日常交流误触返工');
            dlg.querySelector('.person-chat-send').click();
          }.toString()+')('+JSON.stringify(message)+')');
          const answer=await wait('(()=>{const list=DJPeople.messages('+p+'),last=list.at(-1);return list.length==='+count+'&&last.role==="assistant"&&["error","sent"].includes(last.status)&&last;})()',250000);
          if(answer.status==='error')throw Error('Codex 回复失败：'+answer.error);
          return answer.content;
        };
        await run('document.querySelector(\'.pet-token[data-pet="sieve"]\').click()');
        const word='青桔三号';
        await sendMessage('我们把“已支付且未退款”的订单口径叫作「'+word+'」。记住这个代号，回复一句话就好。',2);
        await run('document.querySelector(\'.project-link[title="售后跟进"]\').click()');
        assert.equal(await run('activeProject.id'),ids.other);
        await run('(()=>{document.querySelector("#relay-panel-close").click();document.querySelector(".contacts-all").click()})()');
        await run('document.querySelector(\'.people-directory [data-person-id="'+ids.person+'"]\').click()');
        const last=await sendMessage('刚才约定的订单口径代号是什么？只回复代号。',4);
        assert.match(last,/青桔三号/);
        const after=await snapshot();assert.deepEqual(after,before);
        assert.deepEqual(operations, [1,3].map(turns=>({operation:'chat',personId:ids.person,provider:'codex',turns})));
        assert.equal(win.isVisible(),false);
        await sleep(500);
        const image=await wc.capturePage(undefined,{stayHidden:true,stayAwake:true});
        const bytes=image.resize({width:1440}).toPNG();assert.ok(bytes.length>20000);
        fs.writeFileSync(path.join(out,'05-真实Codex跨项目私聊.png'),bytes);
        write({provider:status.provider,packagedOrigin:wc.getURL(),isolatedProfile:true,visible:win.isVisible(),operations,transcript:await transcript(),before,after});
        clearTimeout(timedOut);app.quit();
      }catch(e){write({error:e.stack});clearTimeout(timedOut);app.exit(1);}
    });
  });
  require(path.join(base,'resources','app','desktop','main.cjs'));
}
if(process.versions.electron)electronBootstrap();
else launch().catch(error=>{console.error(error);process.exitCode=1;});
