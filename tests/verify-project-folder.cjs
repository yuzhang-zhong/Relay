const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {createFolders}=require('../desktop/project-folder.cjs');
test('folder snapshots refresh inputs, exclude generated files and preserve every output',async()=>{
 const base=await fs.mkdtemp(path.join(os.tmpdir(),'relay-folder-')),dir=path.join(base,'project');await fs.mkdir(dir);await fs.writeFile(path.join(dir,'orders.csv'),'amount\n12');await fs.writeFile(path.join(dir,'photo.png'),'not text');
 const service=createFolders(path.join(base,'grants.json')),selected=await service.select(dir);
 assert.equal(selected.inputs.length,1);assert.equal(selected.skipped.length,1);
 await fs.writeFile(path.join(dir,'orders.csv'),'amount\n24');assert.match((await service.snapshot(selected.folder.id)).inputs[0].content,/24/);
 const result={format:'markdown',content:'已知金额 24'};const outputs=await Promise.all([service.save(selected.folder.id,{title:'../销售'},result),service.save(selected.folder.id,{title:'../销售'},result)]);
 assert.notEqual(outputs[0].path,outputs[1].path);assert.equal(await fs.readFile(outputs[0].path,'utf8'),result.content);assert.equal((await service.snapshot(selected.folder.id)).inputs.length,1);
 assert.equal((await createFolders(path.join(base,'grants.json')).snapshot(selected.folder.id)).inputs.length,1);
 await assert.rejects(service.snapshot('../outside'));
 assert.equal(await fs.readFile(path.join(dir,'orders.csv'),'utf8'),'amount\n24');
});
