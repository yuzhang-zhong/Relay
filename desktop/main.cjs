'use strict';
const {app,BrowserWindow,Menu,dialog,protocol,net,shell,safeStorage}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {validateOutput,prompt}=require('../server.cjs');
const {createCodexProvider}=require('./codex-provider.cjs');
const {createApiProvider,API_PROVIDERS,chatModelSupported}=require('./api-provider.cjs');
const {createProviderStore}=require('./provider-store.cjs');
const {createRequestQueue}=require('./request-queue.cjs');
const {createExecutionRouter}=require('./execution-router.cjs');
const {createFolders}=require('./project-folder.cjs');
const {createStore,validate:validateSettings}=require('./settings-store.cjs');
const root=path.resolve(__dirname,'..'),origin='djboard://app';
app.setName('Relay');
// Keep the established storage location across the public rename.
app.setPath('userData',path.join(app.getPath('appData'),'DJ Board'));
const smoke=process.argv.includes('--smoke-test');
if(smoke)app.setPath('userData',path.join(app.getPath('temp'),'djboard-desktop-smoke'));
const providerTestIndex=process.argv.indexOf('--verify-providers');
const providerTest=providerTestIndex>=0?require('./verify-providers-ui.cjs'):null;
if(providerTest){const report=process.argv[providerTestIndex+1];if(!report||!path.isAbsolute(report))throw Error('验证路径必须为绝对路径');app.setPath('userData',path.join(path.dirname(report),'provider-ui-profile'));}
const mixedTestIndex=process.argv.indexOf('--verify-mixed-providers');
const mixedTest=mixedTestIndex>=0?require('./verify-mixed-providers-ui.cjs'):null;
if(mixedTest){const report=process.argv[mixedTestIndex+1];if(!report||!path.isAbsolute(report))throw Error('验证路径必须为绝对路径');app.setPath('userData',path.join(path.dirname(report),'mixed-provider-profile'));}
const panelIndex=process.argv.indexOf('--verify-agent-panel');
if(panelIndex>=0)app.setPath('userData',require('node:fs').mkdtempSync(path.join(app.getPath('temp'),'relay-agent-panel-')));
const folders=createFolders(path.join(app.getPath('userData'),'project-folders.json'));
protocol.registerSchemesAsPrivileged([{scheme:'djboard',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);
let win;
if(process.platform==='win32')app.setAppUserModelId('DJBoard.Desktop');
let codex,providerStatus={configured:false,provider:'codex',label:'Codex'};
let settings,providerStore,apiProvider,executionQueue,executionRouter,activeRequests=0;
const modelCatalogs=new Map();
function providerConnection(provider){if(provider==='codex')return {...providerStatus,model:settings.get().codexModel||null};const config=providerStore.view()[provider];if(!config)return {configured:false,provider,message:'不支持的模型服务'};return{configured:!!config.configured&&!!config.model,keyConfigured:!!config.configured,provider,label:config.label,model:config.model||null,message:!config.configured?'请在设置中配置 '+config.label+' API Key':!config.model?'请在设置中选择 '+config.label+' 默认模型':'已配置'};}
function connection(){const choice=settings.get().provider;if(choice==='codex'||(choice==='auto'&&providerStatus.configured))return providerConnection('codex');const providers=providerStore.view();const provider=choice==='auto'?['api','openai','anthropic','google'].find(id=>providers[id].configured&&providers[id].model)||'api':choice;return providerConnection(provider);}
function settingsView(){const providers=providerStore.view();return{...settings.get(),codex:providerStatus,api:{configured:providers.api.configured},providers,connection:connection(),activity:executionQueue.stats(),version:app.getVersion()};}
async function modelCatalog(provider){const cached=modelCatalogs.get(provider);if(cached&&Date.now()-cached.at<30000)return {...await cached.promise,defaultModel:providerConnection(provider).model||''};const promise=provider==='codex'?codex.models():apiProvider.models(provider);modelCatalogs.set(provider,{at:Date.now(),promise});try{return {...await promise,provider,defaultModel:providerConnection(provider).model||''};}catch(e){if(modelCatalogs.get(provider)?.promise===promise)modelCatalogs.delete(provider);throw e;}}
async function allModelCatalogs(){const preferred=connection(),metadata=providerStore.view(),ids=['codex',...API_PROVIDERS];const catalogs=await Promise.all(ids.map(async provider=>{const status=providerConnection(provider),configured=provider==='codex'?status.configured:metadata[provider].configured;const item={provider,label:status.label||'Codex',configured,defaultModel:status.model||'',models:[]};if(!configured)return item;if(item.defaultModel&&!chatModelSupported(provider,metadata[provider]?.base||'https://api.openai.com/v1',item.defaultModel)){item.defaultModel='';item.error='已保存型号不支持当前接口，请重新选择';}try{const catalog=await modelCatalog(provider);item.models=(catalog.models??[]).map(model=>({...model}));}catch{item.error='目录暂不可用，可使用已保存的默认模型';}if(item.defaultModel&&!item.models.some(model=>model.id===item.defaultModel))item.models.unshift({id:item.defaultModel,label:item.defaultModel,description:'已保存的默认模型'});return item;}));const chosen=catalogs.find(item=>item.provider===preferred.provider);return{provider:preferred.provider,defaultModel:chosen?.defaultModel||'',models:chosen?.models||[],providers:catalogs};}
const storageScript=`Object.fromEntries(Object.keys(localStorage).filter(k=>k.startsWith('dj-board-')||k.startsWith('dj-dot-')).map(k=>[k,localStorage.getItem(k)]))`;
function json(value,status=200){return new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});}
async function capturePreview(){let timer;try{return await Promise.race([win.webContents.capturePage(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Screenshot timed out')),5000)})]);}finally{clearTimeout(timer);}}
async function route(request){
  try{
    const url=new URL(request.url);if(url.host!=='app')return new Response('',{status:403});
    if(url.pathname==='/api/project-folder'){
      if(request.method!=='POST')return new Response('',{status:405});
      const body=await request.json();
      if(body.action==='choose'){const picked=await dialog.showOpenDialog(win,{title:'选择项目文件夹',properties:['openDirectory','createDirectory']});return json(picked.canceled?{canceled:true}:await folders.select(picked.filePaths[0]));}
      if(body.action==='read')return json(await folders.snapshot(body.id));
      if(body.action==='save'){if(typeof body.result?.content!=='string'||Buffer.byteLength(body.result.content)>2000000)return json({error:{message:'产物内容无效'}},400);return json({savedFile:await folders.save(body.id,body.task,body.result)});}
      return json({error:{message:'操作不存在'}},400);
    }
    if(['/api/status','/api/config'].includes(url.pathname))return json(connection());
    if(url.pathname==='/api/models'&&request.method==='GET'){if(url.searchParams.get('scope')==='all')return json(await allModelCatalogs());const provider=url.searchParams.get('provider')||connection().provider;if(provider!=='codex'&&!API_PROVIDERS.includes(provider))return json({error:{message:'连接方式无效'}},400);return json(await modelCatalog(provider));}
    if(['/api/providers','/api/providers/check'].includes(url.pathname)){
      if(request.method!=='POST')return new Response('',{status:405});
      const raw=await request.text();if(raw.length>6000)return json({error:{message:'配置内容过大'}},413);
      let body;try{body=JSON.parse(raw);}catch{return json({error:{message:'配置格式无效'}},400);}
      if(!API_PROVIDERS.includes(body?.provider))return json({error:{message:'连接方式无效'}},400);
      if(url.pathname.endsWith('/check'))return json(await apiProvider.check(body.provider));
      if(activeRequests)return json({error:{message:'请等待当前任务和复核结束后修改连接'}},409);
      try{await providerStore.update(body);}catch(e){return json({error:{message:e.message}},400);}
      modelCatalogs.delete(body.provider);
      return json(settingsView());
    }
    if(url.pathname==='/api/settings'){
      if(request.method==='GET')return json(settingsView());
      if(request.method!=='POST')return new Response('',{status:405});
      const text=await request.text();if(text.length>2000)return json({error:{message:'设置内容过大'}},413);
      const body=JSON.parse(text);
      if(body.provider&&body.provider!==settings.get().provider&&activeRequests)return json({error:{message:'请等待当前任务和复核结束后切换连接'}},409);
      let value;try{value=await settings.update(body);}catch(e){return json({error:{message:e.message}},400);}
      codex.setLimit(value.concurrency);executionQueue.setLimit(value.concurrency);codex.setDefaultModel(value.codexModel);win.webContents.setZoomFactor(value.zoom/100);return json(settingsView());
    }
    if(url.pathname==='/api/desktop/action'){
      if(request.method!=='POST')return new Response('',{status:405});
      const text=await request.text();if(text.length>200)return new Response('',{status:413});
      const {action}=JSON.parse(text);
      if(action==='backup')return json(await backup());
      if(action==='restore')return json({restored:!!await restore(undefined,true)});
      if(action==='open-data'){const error=await shell.openPath(app.getPath('userData'));if(error)throw Error(error);return json({ok:true});}
      if(action==='reconnect'){if(activeRequests)return json({error:{message:'请等待当前执行结束后重新检测'}},409);providerStatus=await codex.status();modelCatalogs.clear();return json(settingsView());}
      return json({error:{message:'操作不存在'}},400);
    }
    if(url.pathname==='/api/agent'){
      if(request.method!=='POST')return new Response('',{status:405});
      const raw=await request.text();if(Buffer.byteLength(raw)>2000000)return new Response('',{status:413});
      const body=JSON.parse(raw);
      if(!['recommend','plan','execute','judge','chat'].includes(body.operation)||!body.input||typeof body.input!=='object'||Array.isArray(body.input))return json({error:{message:'请求无效'}},400);
      if(applyingBackup)return json({error:{message:'正在恢复备份'}},409);
      activeRequests++;try{const output=await executionRouter.run(body.operation,body.input,request.signal);if(body.operation==='execute'&&body.input.folder?.id&&!request.signal.aborted){try{output.savedFile=await folders.save(body.input.folder.id,body.input.task,output);}catch(e){output.saveError='产物已生成，但保存失败：'+e.message;}}return json({source:'api',output});}finally{activeRequests--;}
    }
    if(request.method!=='GET')return new Response('',{status:405});
    const relative=decodeURIComponent(url.pathname==='/'?'/DJ Board - 桌宠原型.html':url.pathname);
    const target=path.resolve(root,'.'+relative);
    if(!target.startsWith(root+path.sep)||relative.split(/[\\/]/).some(p=>p.startsWith('.'))||!['.html','.js','.css','.svg','.png','.jpg','.mp4','.json','.md'].includes(path.extname(target)))return new Response('',{status:403});
    return net.fetch(pathToFileURL(target).href);
  }catch(e){return json({error:{code:e.code||'REQUEST_FAILED',message:e.status?e.message:'请求未完成'}},e.status||500);}
}
async function backup(){
  const {filePath}=await dialog.showSaveDialog(win,{title:'备份全部项目',defaultPath:'Relay 备份.json',filters:[{name:'项目备份',extensions:['json']}]});
  if(filePath)await fs.writeFile(filePath,JSON.stringify({format:'dj-board-backup',version:1,settings:settings.get(),storage:await win.webContents.executeJavaScript(storageScript)},null,2));
  return {saved:!!filePath};
}
let selectingBackup=false,applyingBackup=false;
async function restore(backupFile,fromSettings=false){
  if(selectingBackup)throw Object.assign(Error('已有待处理的备份恢复'),{status:409});
  if(activeRequests)throw Object.assign(Error('请等待任务和复核结束后恢复备份'),{status:409});
  selectingBackup=true;
  try{
    const {filePaths}=typeof backupFile==='string'?{filePaths:[backupFile]}:await dialog.showOpenDialog(win,{title:'恢复项目备份',filters:[{name:'项目备份',extensions:['json']}],properties:['openFile']});
    if(!filePaths.length)return;
    const stat=await fs.stat(filePaths[0]);if(stat.size>30000000)throw Error('备份文件过大');
    const data=JSON.parse(await fs.readFile(filePaths[0],'utf8'));
    if(data.format!=='dj-board-backup'||data.version!==1||!data.storage||typeof data.storage!=='object'||Array.isArray(data.storage)||Object.entries(data.storage).some(([k,v])=>!(k.startsWith('dj-board-')||k.startsWith('dj-dot-'))||typeof v!=='string'))throw Error('不是有效的 Relay 备份');
    const workspace=JSON.parse(data.storage['dj-board-workspace-v2']||'null');if(!Array.isArray(workspace?.projects))throw Error('备份缺少项目数据');
    if(data.settings)validateSettings(data.settings);
    if(typeof backupFile!=='string'){
      const name=JSON.stringify(path.basename(filePaths[0]));
      const approved=await win.webContents.executeJavaScript(`RelaySettings.confirmRestore(${name},${fromSettings})`);
      if(!approved)return;
    }
    if(activeRequests)throw Object.assign(Error('请等待任务和复核结束后恢复备份'),{status:409});
    applyingBackup=true;
    const previousStorage=await win.webContents.executeJavaScript(storageScript);
    await fs.writeFile(path.join(app.getPath('userData'),'before-restore-'+Date.now()+'.json'),JSON.stringify({format:'dj-board-backup',version:1,settings:settings.get(),storage:previousStorage}));
    await win.webContents.executeJavaScript(`(()=>{const data=${JSON.stringify(data.storage)};const old=${storageScript};try{Object.keys(old).forEach(k=>localStorage.removeItem(k));Object.entries(data).forEach(([k,v])=>localStorage.setItem(k,v));}catch(e){Object.keys(data).forEach(k=>localStorage.removeItem(k));Object.entries(old).forEach(([k,v])=>localStorage.setItem(k,v));throw e;}})()`);
    const restored=await win.webContents.executeJavaScript(storageScript);
    if(JSON.stringify(Object.entries(restored).sort())!==JSON.stringify(Object.entries(data.storage).sort()))throw Error('恢复后校验不一致');
    if(data.settings)try{const value=await settings.update(data.settings);codex.setLimit(value.concurrency);executionQueue.setLimit(value.concurrency);codex.setDefaultModel(value.codexModel);win.webContents.setZoomFactor(value.zoom/100);}catch(error){await win.webContents.executeJavaScript(`(()=>{const old=${JSON.stringify(previousStorage)};Object.keys(localStorage).filter(k=>k.startsWith('dj-board-')||k.startsWith('dj-dot-')).forEach(k=>localStorage.removeItem(k));Object.entries(old).forEach(([k,v])=>localStorage.setItem(k,v));})()`);throw error;}
    await win.webContents.session.flushStorageData();
    await win.loadURL(origin+'/');
    return {keys:Object.keys(data.storage),projects:workspace.projects.map(p=>({id:p.id,name:p.name})),exactStorageMatch:true};
  }finally{selectingBackup=false;applyingBackup=false;}
}
function reportMenuError(label,error){return win.webContents.executeJavaScript('RelaySettings.reportError('+JSON.stringify(label+'：'+error.message)+')');}
async function start(){
  settings=createStore(path.join(app.getPath('userData'),'settings.json'));await settings.load();
  providerStore=createProviderStore({file:path.join(app.getPath('userData'),'providers.json'),safeStorage,legacyModel:()=>settings.get().apiModel,...(providerTest||mixedTest?{env:{}}:{})});await providerStore.load();
  apiProvider=createApiProvider({getConfig:provider=>providerStore.getConfig(provider),validateOutput,prompt,...(providerTest||mixedTest?{fetchImpl:(mixedTest||providerTest).fakeFetch}:{})});
  executionQueue=createRequestQueue({limit:settings.get().concurrency});
  codex=mixedTest?mixedTest.fakeCodex:createCodexProvider({dataDir:path.join(app.getPath('userData'),'codex-runs'),limit:settings.get().concurrency,defaultModel:settings.get().codexModel});
  executionRouter=createExecutionRouter({codex,apiProvider,queue:executionQueue,getDefaultProvider:()=>connection().provider,getConnection:providerConnection});
  if(!smoke)providerStatus=await codex.status();
  protocol.handle('djboard',route);
  let bounds={width:1440,height:940};try{bounds={...bounds,...JSON.parse(await fs.readFile(path.join(app.getPath('userData'),'window.json'),'utf8'))};}catch{}
  win=new BrowserWindow({...bounds,minWidth:1024,minHeight:680,title:'Relay',icon:path.join(__dirname,'branding','relay-mark-v2.ico'),backgroundColor:'#fafaf8',autoHideMenuBar:true,show:!smoke&&!process.argv.includes('--headless-verify'),webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false}});
  win.webContents.setWindowOpenHandler(({url})=>{if(/^https?:/.test(url))shell.openExternal(url);return{action:'deny'};});
  win.webContents.on('will-navigate',(event,url)=>{const target=new URL(url);if(target.protocol!=='djboard:'||target.host!=='app')event.preventDefault();});
  win.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:'项目',submenu:[{label:'设置…',accelerator:'CmdOrCtrl+,',click:()=>win.webContents.executeJavaScript('window.RelaySettings?.open()')},{type:'separator'},{label:'备份全部项目…',click:()=>backup().catch(e=>reportMenuError('备份失败',e))},{label:'恢复项目备份…',click:()=>restore().catch(e=>reportMenuError('恢复失败',e))},{type:'separator'},{label:'打开数据文件夹',click:()=>shell.openPath(app.getPath('userData'))},{type:'separator'},{role:'quit',label:'退出'}]},
    {label:'编辑',submenu:[{role:'undo',label:'撤销'},{role:'redo',label:'重做'},{type:'separator'},{role:'cut',label:'剪切'},{role:'copy',label:'复制'},{role:'paste',label:'粘贴'},{role:'selectAll',label:'全选'}]},
    {label:'视图',submenu:[{role:'reload',label:'重新载入'},{role:'resetZoom',label:'实际大小'},{role:'zoomIn',label:'放大'},{role:'zoomOut',label:'缩小'},{role:'togglefullscreen',label:'全屏'}]}
  ]));
  win.on('close',()=>{require('node:fs').writeFileSync(path.join(app.getPath('userData'),'window.json'),JSON.stringify(win.getNormalBounds()));});
  const errors=[];win.webContents.on('console-message',(_event,level,message)=>{if(level>=3)errors.push(message);});
  await win.loadURL(origin+'/');
  win.webContents.setZoomFactor(settings.get().zoom/100);
  if(process.argv.includes('--settings'))await win.webContents.executeJavaScript('RelaySettings.open()');
  if(mixedTest){const target=process.argv[mixedTestIndex+1];try{const result=await mixedTest.verify(win);result.requests=mixedTest.evidence();result.errors=errors;await fs.writeFile(target,JSON.stringify(result,null,2));await new Promise(r=>setTimeout(r,400));await fs.writeFile(target+'.png',(await capturePreview()).resize({width:1440}).toPNG());}catch(e){await fs.writeFile(target,JSON.stringify({error:e.message,errors},null,2));}app.quit();return;}
  if(providerTest){const target=process.argv[providerTestIndex+1];try{const result=await providerTest.verify(win);const file=await fs.readFile(path.join(app.getPath('userData'),'providers.json'),'utf8');result.checks.encryptedOnDisk=!file.includes('relay-fixture-key');result.requests=providerTest.evidence();result.errors=errors;await fs.writeFile(target,JSON.stringify(result,null,2));await new Promise(r=>setTimeout(r,400));await fs.writeFile(target+'.png',(await capturePreview()).resize({width:1440}).toPNG());}catch(e){await fs.writeFile(target,JSON.stringify({error:e.message,errors},null,2));}app.quit();return;}
  const demoIndex=process.argv.indexOf('--demo-task');
  if(demoIndex>=0){
    const target=process.argv[demoIndex+1];if(!target||!path.isAbsolute(target))throw Error('演示记录路径必须为绝对路径');
    if(!connection().configured)throw Error('Codex 尚未连接');
    win.show();win.focus();
    win.webContents.executeJavaScript(await fs.readFile(path.join(__dirname,'demo-task.js'),'utf8')).catch(()=>{});
    const captured=new Set();let sampling=false;
    const timer=setInterval(async()=>{if(sampling)return;sampling=true;try{
      const state=await win.webContents.executeJavaScript(`({demo:window.__relayDemo,visible:document.visibilityState,doing:activeProject.tasks.filter(t=>t.state==='doing').map(t=>t.title),bubble:document.querySelector('.patrol-task-label:not([hidden])')?.textContent,judge:document.querySelector('.patrol-judge')?.dataset.state})`);
      await fs.writeFile(target,JSON.stringify(state,null,2));
      const frame=state.doing.length>1?'parallel':state.bubble&&state.judge==='inspecting'?'judge':state.demo?.complete?'complete':null;
      if(frame&&!captured.has(frame)){captured.add(frame);try{await fs.writeFile(target+'.'+frame+'.png',(await capturePreview()).resize({width:1440}).toPNG());}catch{}}
      if(state.demo?.finishedAt){clearInterval(timer);await win.webContents.session.flushStorageData();}
    }catch{clearInterval(timer);}finally{sampling=false;}},2000);
  }
  const liveTestIndex=process.argv.indexOf('--live-eda-test');
  if(liveTestIndex>=0){
    const target=process.argv[liveTestIndex+1];if(!target||!path.isAbsolute(target))throw Error('测试报告路径必须是绝对路径');
    if(!providerStatus.configured)throw Error('Codex 未连接，不能运行真实测试');
    await fs.writeFile(target+'.before.json',JSON.stringify({format:'dj-board-backup',version:1,storage:await win.webContents.executeJavaScript(storageScript)}));
    win.webContents.executeJavaScript(await fs.readFile(path.join(__dirname,'live-eda-test.js'),'utf8')).catch(()=>{});
    const progress=setInterval(async()=>{try{const proof=await win.webContents.executeJavaScript('window.__edaProof');await fs.writeFile(target,JSON.stringify(proof,null,2));if(proof?.finishedAt){clearInterval(progress);await win.webContents.session.flushStorageData();}}catch{clearInterval(progress);}},1500);
  }
  const modelIndex=process.argv.indexOf('--verify-models');
  if(modelIndex>=0){
    const target=process.argv[modelIndex+1];if(!target||!path.isAbsolute(target))throw Error('验证路径必须为绝对路径');
    await fs.writeFile(target,JSON.stringify({phase:'推荐团队模型'}));
    const modelProgress=setInterval(async()=>{try{const progress=await win.webContents.executeJavaScript(`({phase:document.querySelector('.workflow-planner nav .current')?.textContent,form:document.querySelector('.workflow-planner')?.innerText,selectors:document.querySelectorAll('.wp-agent-model').length})`);await fs.writeFile(target,JSON.stringify({progress,errors},null,2));}catch{}},5000);
    try{const result=await win.webContents.executeJavaScript(`(async()=>{
      const catalog=await(await fetch('/api/models')).json();const settings=await(await fetch('/api/settings')).json();
      const changed=await fetch('/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({codexModel:catalog.models[0]?.id||''})});
      const saved=await(await fetch('/api/settings')).json();await fetch('/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({codexModel:settings.codexModel})});
      DJPlanner.open();const form=document.querySelector('.workflow-planner');form.querySelector('.wp-field input').value='订单数据分析';form.querySelector('.wp-field input').dispatchEvent(new Event('input'));form.querySelector('textarea').value='分析订单 CSV：识别数据字段、检查重复和缺失、计算金额分布，整理报告。推荐3名成员并按职责选用候选模型。';form.querySelector('textarea').dispatchEvent(new Event('input'));
      await new Promise(r=>setTimeout(r,500));const mode=form.querySelector('.wp-mode');mode.value='api';mode.dispatchEvent(new Event('change'));form.querySelector('.wp-next').click();
      for(let i=0;i<120&&form.isConnected&&!form.querySelector('.wp-agent-model')&&!form.querySelector('.wp-error:not([hidden])');i++)await new Promise(r=>setTimeout(r,1000));
      const selectors=[...form.querySelectorAll('.wp-agent-model')];if(!selectors.length)throw Error(form.querySelector('.wp-error').textContent||'模型推荐超时');
      const recommended=selectors.map(s=>({agent:s.getAttribute('aria-label'),model:s.value}));const chosen=catalog.models[0].id;selectors[0].value=chosen;selectors[0].dispatchEvent(new Event('change'));
      const response=await fetch('/api/agent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operation:'execute',input:{goal:'验证所选模型实际执行',agent:{id:'probe',name:'Probe',role:'计算验证',model:chosen,modelProvider:catalog.provider},task:{id:'model-check',title:'核对加法',instruction:'计算 1+1，只返回要求的JSON，content写2，summary说明结果。',deliverableType:'text'},inputs:[],dependencies:{}}})});const execution=await response.json();
      return {catalog:catalog.models.map(m=>m.id),recommended,selected:chosen,checks:{settingsSaved:changed.ok&&saved.codexModel===chosen,dropdowns:selectors.every(s=>s.options.length===catalog.models.length+1),manualOverride:selectors[0].value===chosen,realModelExecution:response.ok&&execution.output?.execution?.requestedModel===chosen},execution:execution.output??execution};
    })()`);clearInterval(modelProgress);await fs.writeFile(target,JSON.stringify(result,null,2));await new Promise(r=>setTimeout(r,400));try{await fs.writeFile(target+'.png',(await capturePreview()).resize({width:1440}).toPNG());}catch{}}catch(e){clearInterval(modelProgress);await fs.writeFile(target,JSON.stringify({error:e.message,errors},null,2));try{await fs.writeFile(target+'.png',(await capturePreview()).resize({width:1440}).toPNG());}catch{}}
  }
  const folderIndex=process.argv.indexOf('--verify-project-folder');
  if(folderIndex>=0){
    const target=process.argv[folderIndex+1];if(!target||!path.isAbsolute(target))throw Error('验证路径必须为绝对路径');
    const fixture=path.join(path.dirname(target),'folder-ui-fixture');await fs.mkdir(fixture,{recursive:true});await fs.writeFile(path.join(fixture,'orders.csv'),'amount\n24');
    const original=dialog.showOpenDialog;dialog.showOpenDialog=async()=>({canceled:false,filePaths:[fixture]});
    try{const checks=await win.webContents.executeJavaScript(`(async()=>{DJPlanner.open();document.querySelector('.wp-folder').click();for(let i=0;i<60&&document.querySelector('.wp-folder').disabled;i++)await new Promise(r=>setTimeout(r,100));return {folderButton:document.querySelector('.wp-folder').textContent,files:document.querySelector('.wp-files').textContent,error:document.querySelector('.wp-error').textContent,noFileUpload:!document.querySelector('.workflow-planner input[type=file]')};})()`);await fs.writeFile(target,JSON.stringify(checks,null,2));try{await fs.writeFile(target+'.png',(await capturePreview()).resize({width:1440}).toPNG());}catch{}}finally{dialog.showOpenDialog=original;await win.webContents.executeJavaScript("document.querySelector('.workflow-planner')?.close();setTimeout(()=>DJPlanner.open(),50)");}
  }
  if(panelIndex>=0){
    const target=process.argv[panelIndex+1];if(!target||!path.isAbsolute(target))throw Error('验证路径必须为绝对路径');
    try{
      const verify=require('./verify-agent-panel-ui.cjs');
      const result=await win.webContents.executeJavaScript('('+verify.toString()+')()');
      await fs.writeFile(target,JSON.stringify(result,null,2));
      await fs.writeFile(target+'.png',(await win.webContents.capturePage()).resize({width:1440}).toPNG());
      if(!Object.values(result.checks).every(Boolean))process.exitCode=1;
    }catch(error){await fs.writeFile(target,JSON.stringify({error:error.message,errors},null,2));process.exitCode=1;}
    app.quit();return;
  }
  const verifyIndex=process.argv.indexOf('--verify-view');
  if(verifyIndex>=0){
    const target=process.argv[verifyIndex+1];if(!target||!path.isAbsolute(target))throw Error('验证路径必须是绝对路径');
    await new Promise(resolve=>setTimeout(resolve,1500));
    const view=await win.webContents.executeJavaScript(`({title:document.title,text:document.body.innerText.slice(0,2000),provider:document.getElementById('execution-provider')?.outerHTML,sidebar:!!document.getElementById('sidebar-toggle')})`);
    await fs.writeFile(target,JSON.stringify({providerStatus,view,errors},null,2));
    try{await fs.writeFile(target+'.png',(await capturePreview()).resize({width:1440}).toPNG());}catch{}
  }
  const importIndex=process.argv.indexOf('--restore-backup');
  if(importIndex>=0){
    const file=process.argv[importIndex+1];if(!file||!path.isAbsolute(file))throw Error('备份路径必须是绝对路径');
    const result=await restore(file);
    const reloaded=await win.webContents.executeJavaScript(storageScript);
    const source=JSON.parse(await fs.readFile(file,'utf8')).storage;
    result.afterReloadMatch=JSON.stringify(Object.entries(reloaded).sort())===JSON.stringify(Object.entries(source).sort());
    result.userData=app.getPath('userData');
    await fs.writeFile(file+'.result.json',JSON.stringify(result,null,2));
    await new Promise(resolve=>setTimeout(resolve,1000));
    try{await fs.writeFile(file+'.preview.png',(await win.webContents.capturePage()).resize({width:1440}).toPNG());}catch(error){result.previewError=error.message;await fs.writeFile(file+'.result.json',JSON.stringify(result,null,2));}
  }
  if(smoke){
    await new Promise(r=>setTimeout(r,2000));
    const result=await win.webContents.executeJavaScript(`(async()=>({title:document.title,body:document.body.innerText.slice(0,500),scripts:[...document.scripts].filter(s=>s.src).length,node:typeof require,status:await(await fetch('/api/status')).json(),api:await(await fetch('/api/agent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operation:'recommend',input:{goal:'test'}})})).json(),storage:(localStorage.setItem('dj-board-desktop-test','ok'),localStorage.getItem('dj-board-desktop-test'))}))()`);
    await win.reload();await new Promise(r=>setTimeout(r,1500));
    result.persisted=await win.webContents.executeJavaScript(`localStorage.getItem('dj-board-desktop-test')`);
    const output=process.env.DJBOARD_SMOKE_OUTPUT||app.getPath('temp');await fs.mkdir(output,{recursive:true});
    result.userData=app.getPath('userData');
    const backupPath=path.join(output,'test-backup.json');
    dialog.showSaveDialog=async()=>({filePath:backupPath});
    await backup();
    await win.webContents.executeJavaScript(`localStorage.setItem('dj-board-desktop-test','changed')`);
    dialog.showOpenDialog=async()=>({filePaths:[backupPath]});
    async function chooseRestore(action){
      const restoring=restore();
      const selector=JSON.stringify('#relay-side-panel .relay-restore-confirm[open] .'+action);
      await win.webContents.executeJavaScript(`(async()=>{for(let i=0;i<100;i++){const choice=document.querySelector(${selector});if(choice){choice.click();return;}await new Promise(r=>setTimeout(r,50));}throw Error('恢复确认侧栏未打开');})()`);
      return restoring;
    }
    await chooseRestore('secondary');
    result.restoreCanceled=await win.webContents.executeJavaScript(`localStorage.getItem('dj-board-desktop-test')==='changed'`);
    await chooseRestore('primary');await new Promise(r=>setTimeout(r,1000));
    result.restored=await win.webContents.executeJavaScript(`localStorage.getItem('dj-board-desktop-test')`);
    result.started=await win.webContents.executeJavaScript(`(()=>{const button=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='确认并运行');if(button){button.click();return true;}return false;})()`);
    await new Promise(r=>setTimeout(r,3000));
    result.board=await win.webContents.executeJavaScript(`document.body.innerText.slice(0,1200)`);
    result.sidebar=await win.webContents.executeJavaScript(`(()=>{const b=document.getElementById('sidebar-toggle');b.click();const collapsed=document.querySelector('.app-frame').classList.contains('sidebar-collapsed')&&b.getAttribute('aria-expanded')==='false';b.click();return {collapsed,expanded:b.getAttribute('aria-expanded')==='true'};})()`);
    result.menu=await win.webContents.executeJavaScript(`(()=>{const more=document.getElementById('board-more');const wasClosed=!more.open;more.querySelector('summary').click();const opened=more.open;document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));return {wasClosed,opened,closed:!more.open};})()`);
    result.settings=await win.webContents.executeJavaScript(`(async()=>{
      await RelaySettings.open();const opened=document.querySelector('.relay-settings').open;
      const before=await(await fetch('/api/settings')).json();
      const invalid=await fetch('/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({concurrency:0})});
      const select=document.getElementById('settings-concurrency');select.value='2';select.dispatchEvent(new Event('change'));
      for(let i=0;i<30&&document.querySelector('.relay-settings').hasAttribute('aria-busy');i++)await new Promise(r=>setTimeout(r,50));
      const saved=await(await fetch('/api/settings')).json();
      await fetch('/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({concurrency:before.concurrency})});
      const sidebar=document.getElementById('settings-sidebar');const sidebarEnabled=!sidebar.disabled;const initial=sidebar.checked;sidebar.click();const sidebarApplied=document.getElementById('sidebar-toggle').getAttribute('aria-expanded')===String(!initial);sidebar.click();
      document.getElementById('settings-close').click();return{opened,closed:!document.querySelector('.relay-settings').open,saved:saved.concurrency===2,queueLimit:saved.activity.limit===2,invalidRejected:invalid.status===400,sidebarEnabled,sidebarApplied};
    })()`);
    result.errors=errors;
    await fs.writeFile(path.join(output,'desktop-smoke.json'),JSON.stringify(result,null,2));
    try{await fs.writeFile(path.join(output,'desktop-preview.png'),(await capturePreview()).resize({width:1440}).toPNG());}catch(error){result.previewError=error.message;await fs.writeFile(path.join(output,'desktop-smoke.json'),JSON.stringify(result,null,2));}
    app.exit(result.persisted==='ok'&&result.restored==='ok'&&Object.values(result.settings).every(Boolean)&&result.sidebar.collapsed&&result.sidebar.expanded&&result.node==='undefined'&&!errors.length?0:1);
  }
}
if(!app.requestSingleInstanceLock())app.quit();else{
  app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.show();win.focus();}});
  app.whenReady().then(start).catch(async e=>{const flag=process.argv.findIndex(value=>value.startsWith('--verify-'));const report=flag>=0?process.argv[flag+1]:null;if(report&&path.isAbsolute(report)){try{await fs.writeFile(report,JSON.stringify({error:e.message,stack:e.stack},null,2));}catch{}app.exit(1);return;}dialog.showErrorBox('Relay 启动失败',e.message);app.exit(1);});
  app.on('window-all-closed',()=>app.quit());
  app.on('before-quit',()=>{codex?.dispose();executionQueue?.dispose();});
}
