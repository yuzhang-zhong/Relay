(function(){
 'use strict';
 const desktop=location.protocol==='djboard:';let dialog,state,busy=false,shownProvider=null;
 const catalogs=new Map(),remoteProviders=new Set(['openai','anthropic','google','api']);
 const defaultBases={openai:'https://api.openai.com/v1',anthropic:'https://api.anthropic.com/v1',google:'https://generativelanguage.googleapis.com/v1beta',api:'https://api.openai.com/v1'};
 const by=id=>dialog.querySelector('#'+id);
 async function api(url,body){const response=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});let data;try{data=await response.json();}catch{throw Error('服务未返回有效结果');}if(!response.ok)throw Error(data.error?.message||'操作未完成');return data;}
 function status(text,error=false){const el=by('settings-status');el.textContent=text;el.dataset.error=String(error);}
 function selectedProvider(){return state?.provider==='auto'?state.connection?.provider:state?.provider;}
 function providerConfig(provider){return state?.providers?.[provider]??(provider==='api'?{configured:state?.api?.configured,model:state?.apiModel??''}:{});}
 function fillCatalog(provider,id){by(id).replaceChildren(...(catalogs.get(provider)??[]).map(model=>{const option=document.createElement('option');option.value=typeof model==='string'?model:model.id;option.label=typeof model==='string'?model:model.label??model.name??model.id;return option;}));}
 async function loadCatalog(provider){if(!provider)return;try{const result=await api('/api/models?provider='+encodeURIComponent(provider));catalogs.set(provider,Array.isArray(result.models)?result.models:[]);}catch{catalogs.set(provider,[]);}}
 function clearKey(){by('settings-provider-key').value='';}
 function connectionDirty(){const provider=by('settings-provider-form').dataset.provider,config=providerConfig(provider);return !!by('settings-provider-key').value.trim()||by('settings-provider-model').value.trim()!==(config.model??'')||by('settings-provider-base').value.trim()!==(config.base??defaultBases[provider]??'');}
 function updateCheck(){const dirty=connectionDirty();by('settings-provider-check').disabled=!desktop||!state||busy||dirty;by('settings-provider-check').title=dirty?'先保存修改，再检查连接':'检查已保存的连接';}
 function paint(){
  by('settings-motion').checked=!agentMotionPaused;by('settings-motion').disabled=reduced.matches;
  by('settings-sidebar').checked=sidebarToggle.getAttribute('aria-expanded')==='true';by('settings-sidebar').disabled=false;
  for(const el of dialog.querySelectorAll('[data-desktop]'))el.disabled=!desktop||!state;
  if(!state){by('settings-connection').textContent=desktop?'读取连接…':'连接与备份请在桌面版中设置';return;}
  by('settings-provider').value=state.provider;by('settings-concurrency').value=state.concurrency;by('settings-zoom').value=state.zoom;
  by('settings-codex-model').value=state.codexModel??'';
  const provider=selectedProvider(),remote=remoteProviders.has(provider),config=providerConfig(provider);
  by('settings-codex-row').hidden=provider!=='codex';by('settings-provider-form').hidden=!remote;
  by('settings-reconnect').hidden=remote;
  if(provider!==shownProvider){clearKey();shownProvider=provider;by('settings-provider-model').value=config.model??'';by('settings-provider-base').value=config.base??'';by('settings-provider-advanced').open=provider==='api';}
  by('settings-provider-form').dataset.provider=remote?provider:'';
  by('settings-provider-key').placeholder=config.keySource==='environment'?'环境变量已配置，留空不更改':config.keySource==='saved'||config.configured?'已保存，留空不更改':'输入 API Key';
  by('settings-provider-base-row').hidden=!remote;
  by('settings-provider-advanced').querySelector('summary').textContent=provider==='api'?'服务地址':'高级';
  by('settings-provider-remove').hidden=config.keySource!=='saved';
  by('settings-provider-form').querySelector('.settings-provider-label').textContent=config.label??({openai:'OpenAI',anthropic:'Claude',google:'Google',api:'兼容 API'}[provider]??'');
  fillCatalog('codex','settings-model-options');fillCatalog(provider,'settings-provider-model-options');
  by('settings-connection').textContent=(state.connection?.label||'Codex')+' · '+(state.connection?.configured?'已配置':state.connection?.message||'未连接');
  by('settings-version').textContent='Relay '+state.version+' · Windows';
  window.DJExecutionConfig=state.connection;
  updateCheck();
  window.DJWorkflow?.paint?.();
 }
 async function action(fn){if(busy)return;busy=true;dialog.setAttribute('aria-busy','true');for(const el of dialog.querySelectorAll('input,select,button[data-action]'))el.disabled=true;try{await fn();}catch(error){status(error.message,true);}finally{busy=false;dialog.removeAttribute('aria-busy');paint();}}
 async function refreshConnection(provider){state=await api('/api/settings');shownProvider=null;clearKey();await loadCatalog(provider);}
 function ensure(){
  if(dialog)return;
  dialog=document.createElement('dialog');dialog.className='relay-settings';dialog.setAttribute('aria-labelledby','settings-title');
  dialog.innerHTML=`<header><h2 id="settings-title">设置</h2><button type="button" class="icon-button" id="settings-close" aria-label="关闭设置">×</button></header>
   <section><h3>界面</h3><label class="settings-row"><span>界面缩放</span><select id="settings-zoom" data-desktop><option value="80">80%</option><option value="90">90%</option><option value="100">100%</option><option value="110">110%</option><option value="125">125%</option></select></label>
   <label class="settings-row"><span>角色动作</span><input type="checkbox" id="settings-motion"></label><label class="settings-row"><span>显示项目栏</span><input type="checkbox" id="settings-sidebar"></label></section>
   <section><h3>执行</h3><label class="settings-row"><span>连接方式</span><select id="settings-provider" data-desktop><option value="auto">自动选择</option><option value="codex">本机 Codex</option><option value="openai">OpenAI</option><option value="anthropic">Claude</option><option value="google">Google Gemini</option><option value="api">兼容 API</option></select></label>
   <div class="settings-row settings-muted"><span id="settings-connection"></span><button type="button" data-action data-desktop id="settings-reconnect">重新检测</button></div>
   <label class="settings-row" id="settings-codex-row"><span>默认模型</span><input id="settings-codex-model" data-desktop list="settings-model-options" maxlength="100" placeholder="沿用 Codex 默认" autocomplete="off" spellcheck="false"></label><datalist id="settings-model-options"></datalist>
   <div id="settings-provider-form" class="settings-provider-form" hidden><span class="settings-provider-label" aria-hidden="true"></span>
    <label class="settings-row"><span>API Key</span><input id="settings-provider-key" data-desktop type="password" maxlength="4096" autocomplete="new-password" spellcheck="false" autocapitalize="none"></label>
    <label class="settings-row"><span>默认模型</span><input id="settings-provider-model" data-desktop list="settings-provider-model-options" maxlength="100" placeholder="选择或输入模型 ID" autocomplete="off" spellcheck="false"></label><datalist id="settings-provider-model-options"></datalist>
    <details id="settings-provider-advanced"><summary>高级</summary><label class="settings-row" id="settings-provider-base-row"><span>API 地址</span><input id="settings-provider-base" data-desktop type="url" maxlength="2000" placeholder="沿用默认地址" autocomplete="off" spellcheck="false"></label></details>
    <div class="settings-provider-actions"><button type="button" id="settings-provider-save" data-action data-desktop>保存连接</button><button type="button" id="settings-provider-check" data-action data-desktop>检查连接</button><button type="button" id="settings-provider-remove" data-action data-desktop>移除密钥</button></div>
   </div>
   <label class="settings-row"><span>最大并行数</span><select id="settings-concurrency" data-desktop><option>1</option><option>2</option><option>3</option><option>4</option><option>5</option></select></label><p class="settings-hint">包含 Judge；调整不会中断正在执行的任务。</p></section>
   <section><h3>数据</h3><div class="settings-data"><button type="button" data-action data-desktop id="settings-backup">导出备份</button><button type="button" data-action data-desktop id="settings-restore">恢复备份</button><button type="button" data-action data-desktop id="settings-data">打开数据文件夹</button></div></section>
   <footer><span id="settings-version">Relay</span><span id="settings-status" role="status" aria-live="polite"></span></footer>`;
  document.body.append(dialog);
  by('settings-close').dataset.panelDismiss='';
  by('settings-close').onclick=()=>RelayPanels.close(dialog);
  dialog.addEventListener('relay-panel-dismiss',()=>{clearKey();shownProvider=null;});
  by('settings-motion').onchange=()=>{if(by('settings-motion').checked===agentMotionPaused)get('agent-motion-toggle').click();paint();status('已保存');};
  by('settings-sidebar').onchange=()=>{setSidebarCollapsed(!by('settings-sidebar').checked);status('已保存');};
  for(const [id,key] of [['settings-zoom','zoom'],['settings-concurrency','concurrency']])by(id).onchange=()=>{const value=Number(by(id).value);action(async()=>{state=await api('/api/settings',{[key]:value});status('已保存');});};
  by('settings-provider').onchange=()=>{const provider=by('settings-provider').value;clearKey();action(async()=>{state=await api('/api/settings',{provider});shownProvider=null;await loadCatalog(selectedProvider());status('');});};
  by('settings-codex-model').onchange=()=>{const value=by('settings-codex-model').value.trim();action(async()=>{state=await api('/api/settings',{codexModel:value});status('已保存，后续任务生效');});};
  for(const id of ['settings-provider-key','settings-provider-model','settings-provider-base'])by(id).addEventListener('input',updateCheck);
  by('settings-provider-save').onclick=()=>{const provider=by('settings-provider-form').dataset.provider;if(!remoteProviders.has(provider))return;const key=by('settings-provider-key').value.trim(),model=by('settings-provider-model').value.trim(),base=by('settings-provider-base').value.trim()||defaultBases[provider];action(async()=>{await api('/api/providers',{provider,model,base,...(key?{key}:{})});await refreshConnection(provider);status('连接已保存，后续任务生效');});};
  by('settings-provider-remove').onclick=()=>{const provider=by('settings-provider-form').dataset.provider;if(!remoteProviders.has(provider))return;action(async()=>{await api('/api/providers',{provider,clearKey:true});await refreshConnection(provider);status('已移除保存的密钥');});};
  by('settings-provider-check').onclick=()=>{const provider=by('settings-provider-form').dataset.provider;if(!remoteProviders.has(provider))return;action(async()=>{status('检查已保存的连接…');const result=await api('/api/providers/check',{provider});status(result.message||(result.ok?'连接可用':'连接不可用'),!result.ok);});};
  by('settings-reconnect').onclick=()=>action(async()=>{status('检测中…');state=await api('/api/desktop/action',{action:'reconnect'});status(state.connection.configured?'连接可用':'连接尚未就绪',!state.connection.configured);});
  by('settings-backup').onclick=()=>action(async()=>{const result=await api('/api/desktop/action',{action:'backup'});status(result.saved?'备份已导出':'已取消');});
  by('settings-restore').onclick=()=>action(async()=>{status('');const result=await api('/api/desktop/action',{action:'restore'});if(!result.restored)status('已取消');});
  by('settings-data').onclick=()=>action(async()=>{await api('/api/desktop/action',{action:'open-data'});status('已打开');});
 }
 async function open(parent){
  ensure();if(dialog.open)return;status('');shownProvider=null;clearKey();paint();
  RelayPanels.open(dialog,{parent});
  if(desktop)await action(async()=>{state=await api('/api/settings');shownProvider=null;clearKey();await Promise.all([...new Set(['codex',selectedProvider()])].map(loadCatalog));status('');});
 }
 function confirmRestore(filename,fromSettings){
  if(fromSettings&&!dialog?.open)return false;
  const view=document.createElement('dialog');
  view.className='dialog relay-restore-confirm';view.setAttribute('aria-labelledby','restore-confirm-title');
  view.innerHTML='<h2 id="restore-confirm-title">恢复项目备份</h2><p></p><p>恢复前会自动保存一份当前数据到本机数据文件夹。</p><div class="dialog-actions"><button type="button" class="secondary">取消</button><button type="button" class="primary">替换并恢复</button></div>';
  view.querySelector('p').textContent='用「'+filename+'」替换当前项目？';
  document.body.append(view);
  return new Promise(resolve=>{
   let approved=false;
   view.querySelector('.secondary').onclick=()=>RelayPanels.close(view);
   view.querySelector('.primary').onclick=()=>{approved=true;RelayPanels.close(view);};
   view.addEventListener('relay-panel-dismiss',()=>{view.remove();resolve(approved);},{once:true});
   RelayPanels.open(view,{parent:dialog?.open ? dialog : null});
   view.querySelector('.secondary').focus();
  });
 }
 async function reportError(message){await open();status(message,true);}
 window.RelaySettings={open,confirmRestore,reportError};
 document.querySelectorAll('[data-open-settings]').forEach(button=>button.addEventListener('click',()=>open(button.closest('dialog[open]'))));
 document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key===','){e.preventDefault();open();}});
})();
