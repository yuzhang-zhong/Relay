const fs=require('node:fs/promises'),path=require('node:path');
const defaults=Object.freeze({provider:'auto',concurrency:3,zoom:100,codexModel:'',apiModel:''});
function validModel(value){return typeof value==='string'&&(value===''||/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,99}$/.test(value));}
function validate(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!Object.hasOwn(defaults,k)))throw Error('设置字段无效');
 const result={...defaults,...value};
 if(!['auto','codex','openai','anthropic','google','api'].includes(result.provider)||!Number.isInteger(result.concurrency)||result.concurrency<1||result.concurrency>5||![80,90,100,110,125].includes(result.zoom)||!validModel(result.codexModel)||!validModel(result.apiModel))throw Error('设置值无效');
 return result;
}
function createStore(file){let current={...defaults},pending=Promise.resolve();return{
 async load(){try{current=validate(JSON.parse(await fs.readFile(file,'utf8')));}catch{}return {...current};},
 get(){return {...current};},
 update(patch){const next=pending.then(async()=>{const value=validate({...current,...patch});await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file+'.tmp',JSON.stringify(value,null,2));await fs.rename(file+'.tmp',file);current=value;return {...current};});pending=next.catch(()=>{});return next;}
};}
module.exports={createStore,validate,defaults,validModel};
