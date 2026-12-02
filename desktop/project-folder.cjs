'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
function createFolders(storePath){
  let grants;const load=async()=>{if(!grants){try{grants=JSON.parse(await fs.readFile(storePath,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;grants={};}}return grants;};
  const fail=message=>Object.assign(Error(message),{status:400});
  async function root(id){const directory=(await load())[id];if(!directory)throw fail('请重新选择项目文件夹');if(await fs.realpath(directory)!==directory)throw fail('项目文件夹位置已变化，请重新选择');return directory;}
  async function select(directory){directory=await fs.realpath(directory);if(!(await fs.stat(directory)).isDirectory())throw fail('请选择文件夹');const id=randomUUID();(await load())[id]=directory;await fs.mkdir(path.dirname(storePath),{recursive:true});await fs.writeFile(storePath,JSON.stringify(grants));return snapshot(id);}
  async function snapshot(id){const directory=await root(id),inputs=[],skipped=[];let bytes=0,count=0;
    async function walk(base,depth){for(const item of await fs.readdir(base,{withFileTypes:true})){if(++count>1000)throw fail('文件夹条目过多，请选择更具体的子文件夹');const full=path.join(base,item.name),relative=path.relative(directory,full);if(item.name.startsWith('.')||['node_modules','产物'].includes(item.name))continue;if(item.isSymbolicLink()){skipped.push(relative);continue;}if(item.isDirectory()){if(depth<4)await walk(full,depth+1);else skipped.push(relative);continue;}if(!item.isFile()||!/\.(csv|txt|md|json)$/i.test(item.name)){skipped.push(relative);continue;}const stat=await fs.stat(full);if(stat.size>256000||bytes+stat.size>1000000){skipped.push(relative);continue;}const content=await fs.readFile(full,'utf8');if(content.includes('\0')){skipped.push(relative);continue;}bytes+=stat.size;inputs.push({id:relative,name:relative,type:path.extname(full).slice(1),content});}}
    await walk(directory,0);return {folder:{id,name:path.basename(directory),path:directory},inputs,skipped};
  }
  async function save(id,task,result){const directory=await root(id),out=path.join(directory,'产物');try{await fs.mkdir(out);}catch(e){if(e.code!=='EEXIST')throw e;}const stat=await fs.lstat(out);if(stat.isSymbolicLink()||!stat.isDirectory()||await fs.realpath(out)!==out)throw fail('产物目录不是普通文件夹');const ext={markdown:'md',text:'txt',csv:'csv',json:'json'}[result.format]??'txt';const name=String(task?.title||'产物').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').slice(0,60);const target=path.join(out,name+'-'+Date.now()+'-'+randomUUID().slice(0,8)+'.'+ext);await fs.writeFile(target,result.content,{encoding:'utf8',flag:'wx'});return {name:path.basename(target),path:target};}
  return {select,snapshot,save};
}
module.exports={createFolders};
