'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {validModel}=require('./settings-store.cjs');
const PROVIDERS=Object.freeze({
  openai:{label:'OpenAI',base:'https://api.openai.com/v1'},
  anthropic:{label:'Claude',base:'https://api.anthropic.com/v1'},
  google:{label:'Google Gemini',base:'https://generativelanguage.googleapis.com/v1beta'},
  api:{label:'兼容 API',base:'https://api.openai.com/v1'}
});
function invalid(message='连接设置无效'){return Object.assign(Error(message),{status:400,code:'INVALID_PROVIDER_SETTINGS'});}
function providerId(value){if(typeof value!=='string'||!Object.hasOwn(PROVIDERS,value))throw invalid('不支持的模型服务');return value;}
function normalizeBase(value){
  if(typeof value!=='string'||!value.trim()||value.length>2048)throw invalid('API 地址无效');
  let url;try{url=new URL(value.trim());}catch{throw invalid('API 地址无效');}
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw invalid('API 地址不能包含账号、密钥或查询参数');
  if(url.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw invalid('远程 API 地址须使用 HTTPS');
  return url.href.replace(/\/+$/,'');
}
function validKey(value){return typeof value==='string'&&value.length<=4096&&(!value||/^[\x21-\x7e]+$/.test(value));}
function createProviderStore({file,safeStorage,env=process.env,legacyModel=()=>''}){
  let current={},pending=Promise.resolve();
  function fromEnv(provider){
    if(provider==='openai')return {key:env.OPENAI_API_KEY||'',model:env.OPENAI_MODEL||'',base:PROVIDERS.openai.base};
    if(provider==='anthropic')return {key:env.ANTHROPIC_API_KEY||'',model:env.ANTHROPIC_MODEL||env.CLAUDE_MODEL||'',base:PROVIDERS.anthropic.base};
    if(provider==='google')return {key:env.GEMINI_API_KEY||env.GOOGLE_API_KEY||'',model:env.GEMINI_MODEL||env.GOOGLE_MODEL||'',base:PROVIDERS.google.base};
    return {key:env.DJBOARD_API_KEY||env.OPENAI_API_KEY||'',model:legacyModel()||env.DJBOARD_MODEL||env.OPENAI_MODEL||'gpt-4.1-mini',base:env.DJBOARD_API_BASE_URL||env.OPENAI_BASE_URL||PROVIDERS.api.base};
  }
  function decrypt(record){
    if(!record.encryptedKey)return '';
    try{if(!safeStorage?.isEncryptionAvailable())return '';const key=safeStorage.decryptString(Buffer.from(record.encryptedKey,'base64'));return validKey(key)?key:'';}catch{return '';}
  }
  function read(provider){
    providerId(provider);const record=current[provider]||{},fallback=fromEnv(provider);
    // A saved, unreadable credential must not silently switch to a different environment credential.
    let key=record.disabled?'':record.encryptedKey?decrypt(record):validKey(fallback.key)?fallback.key:'';
    const model=Object.hasOwn(record,'model')?record.model:validModel(fallback.model)?fallback.model:'';
    let base=record.base||fallback.base,configError=null;try{base=normalizeBase(base);}catch{base=PROVIDERS[provider].base;key='';configError='API 地址无效，请重新保存连接';}
    return {key,base,model,configError,keySource:key?(record.encryptedKey?'saved':'environment'):null};
  }
  function view(){return Object.fromEntries(Object.entries(PROVIDERS).map(([provider,info])=>{const config=read(provider);return [provider,{label:info.label,base:config.base,model:config.model,configured:!!config.key,keySource:config.keySource}];}));}
  function parseFile(data){
    if(!data||data.version!==1||!data.providers||typeof data.providers!=='object'||Array.isArray(data.providers))throw invalid();
    const next={};for(const [provider,record] of Object.entries(data.providers)){
      providerId(provider);if(!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).some(k=>!['model','base','encryptedKey','disabled'].includes(k)))throw invalid();
      const value={};if(Object.hasOwn(record,'model')){if(!validModel(record.model))throw invalid();value.model=record.model;}
      if(Object.hasOwn(record,'base'))value.base=normalizeBase(record.base);
      if(Object.hasOwn(record,'encryptedKey')){if(typeof record.encryptedKey!=='string'||record.encryptedKey.length>20000||!/^[A-Za-z0-9+/]+={0,2}$/.test(record.encryptedKey))throw invalid();value.encryptedKey=record.encryptedKey;}
      if(Object.hasOwn(record,'disabled')){if(typeof record.disabled!=='boolean')throw invalid();value.disabled=record.disabled;}
      next[provider]=value;
    }return next;
  }
  return {
    async load(){try{current=parseFile(JSON.parse(await fs.readFile(file,'utf8')));}catch(error){current=error.code==='ENOENT'?{}:Object.fromEntries(Object.keys(PROVIDERS).map(id=>[id,{disabled:true}]));}return view();},
    getConfig(provider){const {key,base,model,configError}=read(provider);if(configError)throw invalid(configError);return {key,base,model};},
    view,
    update(patch){const operation=pending.then(async()=>{
      if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(k=>!['provider','key','clearKey','model','base'].includes(k)))throw invalid();
      const provider=providerId(patch.provider),next={...current},record={...(current[provider]||{})};
      if(Object.hasOwn(patch,'clearKey')&&typeof patch.clearKey!=='boolean')throw invalid();
      if(Object.hasOwn(patch,'model')){if(!validModel(patch.model))throw invalid('模型标识无效');record.model=patch.model;}
      if(Object.hasOwn(patch,'base'))record.base=normalizeBase(patch.base);
      let key='';if(Object.hasOwn(patch,'key')){if(typeof patch.key!=='string')throw invalid('API Key 无效');key=patch.key.trim();if(!validKey(key))throw invalid('API Key 无效');}
      if(key&&patch.clearKey)throw invalid('不能同时保存和移除密钥');
      const existingKey=read(provider).key,base=record.base||fromEnv(provider).base;
      if([key,existingKey].some(secret=>secret.length>=8&&base.includes(secret)))throw invalid('API 地址不能包含密钥');
      if(patch.clearKey){delete record.encryptedKey;record.disabled=true;}
      if(key){
        if(!safeStorage?.isEncryptionAvailable())throw Object.assign(Error('系统密钥保护不可用，无法保存 API Key'),{status:503,code:'KEY_STORAGE_UNAVAILABLE'});
        try{record.encryptedKey=safeStorage.encryptString(key).toString('base64');}catch{throw Object.assign(Error('API Key 加密失败，未保存'),{status:503,code:'KEY_STORAGE_UNAVAILABLE'});}
        record.disabled=false;
      }
      next[provider]=record;
      try{await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file+'.tmp',JSON.stringify({version:1,providers:next},null,2),{mode:0o600});await fs.rename(file+'.tmp',file);}catch{throw Object.assign(Error('连接设置保存失败，请重试'),{status:500,code:'PROVIDER_SAVE_FAILED'});}
      current=next;return view();
    });pending=operation.catch(()=>{});return operation;}
  };
}
module.exports={createProviderStore,PROVIDERS,normalizeBase};
