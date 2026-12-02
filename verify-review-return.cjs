const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('Dropping a completed agent requests review without starting rework or opening a modal',()=>{
 const box={};vm.createContext(box);vm.runInContext(fs.readFileSync('workflow-execution.js','utf8'),box);
 let reviewed;const project={tasks:[{id:'done',state:'done'}]};
 assert.equal(box.DJExecution.drop({project,taskId:'done',onReview:id=>reviewed=id,runtime:{retry(){throw Error('Unexpected rework')}}}),true);
 assert.equal(reviewed,'done');
});
test('Dropping a pending task preserves scheduling behavior',()=>{
 const box={};vm.createContext(box);vm.runInContext(fs.readFileSync('workflow-execution.js','utf8'),box);const calls=[];
 box.DJExecution.drop({project:{tasks:[{id:'todo',state:'todo'}]},taskId:'todo',runtime:{prioritize:id=>calls.push(id),start:()=>calls.push('start')}});
 assert.deepEqual(calls,['todo','start']);
});
