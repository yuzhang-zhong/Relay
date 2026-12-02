'use strict';
// Run the source UI against an isolated workspace in headless Edge.
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {spawn} = require('node:child_process');
const {createServer} = require('../../server.cjs');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, message) {
  for (let i=0; i<100; i++) {
    const result = await check();
    if (result) return result;
    await sleep(120);
  }
  throw Error('等待超时：' + message);
}
async function verify() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(),'relay-ux-'));
  const peopleOnly = process.argv.includes('--people');
  const outDir = process.argv.slice(2).find(arg=>!arg.startsWith('--'));
  if (outDir) await fs.mkdir(outDir,{recursive:true});
  const provider = require('./personal-messages.cjs').fixtureProvider();
  const server = createServer(peopleOnly ? provider.options : {config:{}});
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const url = 'http://127.0.0.1:'+server.address().port;
  const browser = spawn(path.join(process.env['ProgramFiles(x86)'],'Microsoft/Edge/Application/msedge.exe'),['--headless=new','--no-first-run','--disable-extensions','--disable-gpu','--disable-background-networking','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'--window-size=1440,900',url],{windowsHide:true,stdio:'ignore'});
  let socket;
  try {
    const file = path.join(profile,'DevToolsActivePort');
    const port = await until(()=>fs.readFile(file,'utf8').then(v=>v.split('\n')[0].trim(),()=>false),'启动 Edge');
    const tab = await until(async()=>(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.type==='page'&&t.url.startsWith(url)),'打开本地看板');
    socket = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
    let seq=0;
    const pending=new Map(), errors=[];
    socket.onmessage=event=>{
      const m=JSON.parse(event.data);
      if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
      if(!pending.has(m.id))return;
      const {resolve,reject}=pending.get(m.id);
      pending.delete(m.id);
      m.error?reject(Error(m.error.message)):resolve(m.result);
    };
    function send(method,params={}) {
      const id=++seq;
      return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
    }
    async function run(expression) {
      const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
      return r.result.value;
    }
    const wait = js => until(()=>run(js),js);
    async function capture(name) {
      if(!outDir)return;
      const {data}=await send('Page.captureScreenshot',{format:'png'});
      await fs.writeFile(path.join(outDir,name+'.png'),Buffer.from(data,'base64'));
    }
    await send('Runtime.enable');await send('Page.enable');
    await wait('typeof DJWorkflow==="object"&&typeof activeProject!=="undefined"');
    const fixture = () => {
      const goal='分析订单数据', inputs=[{id:'csv',name:'订单.csv',type:'csv',content:'order_id,amount\nA01,15\nA02,25\nA02,25'}];
      const agents=DJPlanner.localRecommendation(goal,inputs), plan=DJPlanner.localPlan(goal,inputs,agents);
      const project=DJPlanner.makeProject({name:'订单数据复盘',goal,inputs,agents,plan,source:'local-demo'});
      workspace.projects.push(project);switchProject(project.id);document.getElementById('workflow-run').click();
    };
    await run('('+fixture.toString()+')()');
    await wait("activeProject.workflow.mode==='waiting'");await sleep(150);
    const harness = {run,send,capture,wait,sleep,assert:require('node:assert/strict')};
    const drawers = require('./drawers.cjs');
    if (peopleOnly) await require('./personal-messages.cjs').verify(harness,provider);
    else {
      await drawers.checkpoint(harness);
      await require('./scenario.cjs')(harness);
      await drawers.navigation(harness);
      await require('./profiles.cjs')(harness);
      await require('./typography.cjs')(harness);
      await drawers.legacy(harness);
    }
    if(errors.length)throw Error(errors.join('\n'));
  } finally {
    if(socket?.readyState===1){socket.send(JSON.stringify({id:99999,method:'Browser.close'}));await sleep(400);socket.close();}
    browser.kill();server.closeAllConnections();server.close();
    if (path.dirname(profile)===os.tmpdir() && path.basename(profile).startsWith('relay-ux-')) await fs.rm(profile,{recursive:true,force:true,maxRetries:3}).catch(()=>{});
  }
}
verify().catch(e=>{console.error(e);process.exitCode=1;});
