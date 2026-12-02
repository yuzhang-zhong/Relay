'use strict';
const {API_PROVIDERS}=require('./api-provider.cjs');
const {validModel}=require('./settings-store.cjs');
const PROVIDERS=new Set(['codex',...API_PROVIDERS]);
const OPERATIONS=new Set(['recommend','plan','execute','judge','chat']);
const failure=(code,message,status=503)=>Object.assign(Error(message),{code,status});

function createExecutionRouter({codex,apiProvider,queue,getDefaultProvider,getConnection}){
  if(typeof codex?.run!=='function'||typeof apiProvider?.run!=='function'||typeof queue?.run!=='function'||typeof getDefaultProvider!=='function'||typeof getConnection!=='function')throw TypeError('Execution router dependencies are required');
  function optionalProvider(value){
    if(value===undefined||value===null||value==='')return null;
    if(typeof value!=='string'||!PROVIDERS.has(value))throw failure('INVALID_PROVIDER','不支持的执行服务',400);
    return value;
  }
  async function run(operation,input,signal){
    if(!OPERATIONS.has(operation))throw failure('UNKNOWN_OPERATION','不支持的操作',400);
    if(!input||typeof input!=='object'||Array.isArray(input))throw failure('INVALID_INPUT','任务输入无效',400);
    // modelProvider on a recommendation describes the catalog, not its executor.
    const memberRequest=operation==='execute'||operation==='chat';
    const explicit=memberRequest?optionalProvider(input.agent?.modelProvider):null;
    const provider=explicit||optionalProvider(input.executionProvider)||optionalProvider(await getDefaultProvider());
    if(!provider)throw failure('INVALID_PROVIDER','请选择执行服务',400);
    const suppliedModel=memberRequest?(input.agent?.model??''):'';
    if(!validModel(suppliedModel))throw failure('INVALID_MODEL','模型标识无效',400);
    const routedInput=memberRequest&&!input.agent?.modelProvider?{...input,agent:{...input.agent,modelProvider:provider}}:input;
    return queue.run(async queuedSignal=>{
      const connection=await getConnection(provider);
      const defaultModel=connection?.model??'';
      if(!validModel(defaultModel))throw failure('INVALID_MODEL','默认模型标识无效',400);
      const requestedModel=suppliedModel||defaultModel;
      if(provider==='codex'){
        if(!connection?.configured)throw failure('MODEL_NOT_CONFIGURED',connection?.message||'Codex 尚未连接');
      }else{
        // A key-only connection can execute an explicitly selected agent model.
        const hasKey=connection?.keyConfigured===true||connection?.configured===true;
        if(!hasKey)throw failure('MODEL_NOT_CONFIGURED',connection?.message||'执行服务尚未配置 API Key');
        if(!requestedModel)throw failure('MODEL_NOT_CONFIGURED','请为 '+(connection?.label||provider)+' 选择默认模型');
      }
      const output=provider==='codex'?await codex.run(operation,routedInput,queuedSignal):await apiProvider.run(operation,routedInput,queuedSignal,provider);
      if(operation!=='execute')return output;
      return {...output,execution:{requestedModel:requestedModel||null,...output.execution,provider}};
    },signal);
  }
  return {run,stats:()=>queue.stats(),setLimit:value=>queue.setLimit(value),dispose:()=>queue.dispose()};
}
module.exports={createExecutionRouter};
