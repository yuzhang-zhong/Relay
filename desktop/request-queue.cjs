'use strict';
function cancelled(){return Object.assign(Error('任务已取消'),{code:'CANCELLED',status:499});}
function checkLimit(value){if(!Number.isInteger(value)||value<1||value>5)throw Error('并行数量须为 1–5');}
function createRequestQueue({limit=3}={}){
  checkLimit(limit);let disposed=false;const queue=[],active=new Set();
  function pump(){
    while(!disposed&&active.size<limit&&queue.length){
      const item=queue.shift();if(item.controller.signal.aborted){item.cancel();continue;}
      item.state='active';active.add(item);
      // Keep the slot until the underlying request settles, even when a caller cancels.
      Promise.resolve().then(()=>{if(item.controller.signal.aborted)throw cancelled();return item.fn(item.controller.signal);}).then(item.resolve,item.reject).finally(()=>{
        item.state='finished';active.delete(item);item.cleanup();pump();
      });
    }
  }
  function run(fn,signal){return new Promise((resolve,reject)=>{
    if(typeof fn!=='function')return reject(TypeError('请求必须是函数'));
    if(disposed||signal?.aborted)return reject(cancelled());
    const controller=new AbortController();
    const item={fn,controller,state:'queued',resolve,reject};
    const forward=()=>controller.abort(signal.reason);
    item.cleanup=()=>{signal?.removeEventListener('abort',forward);controller.signal.removeEventListener('abort',item.cancel);};
    item.cancel=()=>{
      if(item.state==='queued'){const index=queue.indexOf(item);if(index>=0)queue.splice(index,1);item.state='finished';item.cleanup();}
      reject(cancelled());pump();
    };
    controller.signal.addEventListener('abort',item.cancel,{once:true});
    signal?.addEventListener('abort',forward,{once:true});
    queue.push(item);pump();
  });}
  return {
    run,
    setLimit(value){checkLimit(value);limit=value;pump();},
    stats:()=>({active:active.size,queued:queue.length,limit}),
    dispose(){if(disposed)return;disposed=true;for(const item of [...queue,...active])item.controller.abort();}
  };
}
module.exports={createRequestQueue};
