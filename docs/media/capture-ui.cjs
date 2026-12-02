'use strict';

// Capture the real Relay interface with synthetic order data and example chat
// text. The local workflow runs normally. No live model is contacted.
// Run from the repository root with Node.js 22+ on Windows with Edge installed.
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {createServer} = require('../../server.cjs');
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

async function waitFor(check, description) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const value = await check();
    if (value) return value;
    await pause(100);
  }
  throw Error('Timed out waiting for ' + description);
}

async function capture() {
  const output = path.resolve(__dirname, '../images');
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'relay-readme-ui-'));
  const server = createServer({config:{}});
  await fs.mkdir(output, {recursive:true});
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const edge = process.env.RELAY_EDGE_PATH || path.join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe');
  const browser = spawn(edge, ['--headless=new', '--no-first-run', '--disable-extensions', '--disable-gpu',
    '--disable-background-networking', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    '--user-data-dir=' + profile, '--window-size=1100,780', origin], {windowsHide:true, stdio:'ignore'});
  let socket;
  try {
    const port = await waitFor(() => fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')
      .then(text => text.split('\n')[0].trim(), () => false), 'Edge');
    const tab = await waitFor(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json())
      .find(item => item.type === 'page' && item.url.startsWith(origin)), 'Relay tab');
    socket = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    const requests = new Map();
    let nextId = 0;
    socket.onmessage = event => {
      const message = JSON.parse(event.data);
      const request = requests.get(message.id);
      if (!request) return;
      requests.delete(message.id);
      if (message.error) request.reject(Error(message.error.message));
      else request.resolve(message.result);
    };
    function send(method, params = {}) {
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        requests.set(id, {resolve, reject});
        socket.send(JSON.stringify({id, method, params}));
      });
    }
    async function run(expression) {
      const result = await send('Runtime.evaluate', {expression, awaitPromise:true, returnByValue:true});
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    }
    async function screenshot(name, clip) {
      const {data} = await send('Page.captureScreenshot', {format:'png', captureBeyondViewport:false, ...(clip ? {clip} : {})});
      await fs.writeFile(path.join(output, name + '.png'), Buffer.from(data, 'base64'));
    }
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', {width:1100, height:780, deviceScaleFactor:2, mobile:false});
    await send('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion', value:'reduce'}]});
    await waitFor(() => run('typeof DJPlanner === "object" && typeof activeProject !== "undefined"'), 'application');
    await run('document.fonts.ready');
    await run('(' + function initializeExample() {
      const goal = '复盘十二月订单，核对重复记录并保留统计依据';
      const inputs = [{id:'orders', name:'orders.csv', type:'text/csv', content:
        'order_id,channel,amount,status\nA001,Web,128,paid\nA002,App,246,paid\nA002,App,246,paid\nA003,Web,89,paid\nA004,App,168,paid\nA005,Store,359,paid\nA006,Web,128,paid\nA007,App,78,refunded\nA008,Store,199,paid'}];
      const agents = DJPlanner.localRecommendation(goal, inputs);
      const project = DJPlanner.makeProject({name:'十二月订单复盘', goal, inputs, agents,
        plan:DJPlanner.localPlan(goal, inputs, agents), source:'local-demo'});
      workspace.projects.push(project);
      switchProject(project.id);
      if (!document.querySelector('.app-frame').classList.contains('sidebar-collapsed')) document.getElementById('sidebar-toggle').click();
      document.getElementById('workflow-run').click();
    }.toString() + ')()');
    await waitFor(() => run('activeProject.workflow.mode === "waiting"'), 'approval checkpoint');
    await run('document.getElementById("attention-action").click()');
    await waitFor(() => run('Boolean(document.querySelector(".attention-review[open] .primary"))'), 'checkpoint confirmation');
    await run('document.querySelector(".attention-review[open] .primary").click()');
    await waitFor(() => run('activeProject.workflow.mode === "done"'), 'finished workflow');
    await run('document.activeElement?.blur()');
    await pause(1500);
    // Move the patrol reviewer through its supported keyboard controls so the
    // completed task title stays readable. This is normal app interaction; no
    // capture-only styles or element coordinates are injected.
    await run('document.querySelector(".patrol-judge").focus()');
    for (let step = 0; step < 2; step++) {
      await send('Input.dispatchKeyEvent', {type:'keyDown', key:'ArrowUp', code:'ArrowUp', windowsVirtualKeyCode:38});
      await send('Input.dispatchKeyEvent', {type:'keyUp', key:'ArrowUp', code:'ArrowUp', windowsVirtualKeyCode:38});
    }
    for (let step = 0; step < 4; step++) {
      await send('Input.dispatchKeyEvent', {type:'keyDown', key:'ArrowLeft', code:'ArrowLeft', windowsVirtualKeyCode:37});
      await send('Input.dispatchKeyEvent', {type:'keyUp', key:'ArrowLeft', code:'ArrowLeft', windowsVirtualKeyCode:37});
    }
    await run('document.activeElement?.blur()');
    await pause(200);
    await screenshot('relay-workspace');

    // A narrow source crop keeps task revision text legible at README widths.
    await send('Emulation.setDeviceMetricsOverride', {width:1500, height:640, deviceScaleFactor:2, mobile:false});
    await run('(' + function openRevisionExample() {
      const person = DJPeople.forMember(activeProject, 'sieve');
      const examples = [
        ['user', '同一个订单号出现两次，就算重复订单吗？'],
        ['assistant', '需要区分完全重复行和合法拆单。这份示例里，A002 的字段完全一致，清洗时保留第一条。'],
        ['user', '那就把判定依据放进复盘，方便之后核对。'],
        ['assistant', '可以在质量检查里列出重复记录，再让清洗结果与总结引用这一版规则。']
      ];
      let previousMessage;
      for (const [index, [role, content]] of examples.entries()) {
        previousMessage=DJPeople.append(person.id, {role, content, kind:'chat', status:'sent',
          ...(role === 'assistant' ? {replyTo:previousMessage.id} : {}),
          at:new Date(Date.UTC(2026, 11, 2, 2, 20 + index)).toISOString()});
      }
      DJPersonChat.open({personId:person.id, project:activeProject, lane:'sieve', taskId:'quality'});
      const input = document.querySelector('.wf-person-chat[open] .person-chat-input');
      input.value = '请修改检查数据质量任务，列出重复订单的判断依据。';
      input.dispatchEvent(new Event('input', {bubbles:true}));
      input.blur();
    }.toString() + ')()');
    await waitFor(() => run('document.querySelector(".wf-person-chat[open] [data-rework-confirm]")?.hidden === false'), 'revision scope');
    await pause(500);
    const panelBounds = await run('(' + function readPanel() {
      const box = document.getElementById('relay-side-panel').getBoundingClientRect();
      return {x:box.x, y:box.y, width:box.width, height:box.height, scale:1};
    }.toString() + ')()');
    await screenshot('relay-rework', panelBounds);

    await send('Emulation.setDeviceMetricsOverride', {width:1500, height:700, deviceScaleFactor:2, mobile:false});
    await run('RelayPanels.clear(); document.querySelector(".task[data-task=findings] .workflow-handoff-link").click()');
    await waitFor(() => run('Boolean(document.querySelector(".workflow-handoff-dialog[open]"))'), 'handoff record');
    await pause(400);
    const handoffBounds = await run('(' + function readHandoff() {
      const panel = document.getElementById('relay-side-panel').getBoundingClientRect();
      const last = document.querySelector('.workflow-handoff-list').lastElementChild.getBoundingClientRect();
      return {x:panel.x, y:panel.y, width:panel.width, height:Math.min(panel.height, last.bottom + 22), scale:1};
    }.toString() + ')()');
    await screenshot('relay-handoff', handoffBounds);
    const versions = await run('Object.fromEntries(Object.entries(activeProject.workflow.results).map(([id, result]) => [id, result.version]))');
    if (Object.values(versions).some(version => version !== 1)) throw Error('Preview unexpectedly changed task versions');
    console.log(JSON.stringify({output, source:'real Relay UI with synthetic local-demo data and example chat text', scale:2, versions}));
  } finally {
    if (socket?.readyState === 1) {
      socket.send(JSON.stringify({id:999999, method:'Browser.close'}));
      await pause(300);
      socket.close();
    }
    browser.kill();
    server.closeAllConnections();
    server.close();
    if (path.dirname(profile) === os.tmpdir() && path.basename(profile).startsWith('relay-readme-ui-')) {
      await fs.rm(profile, {recursive:true, force:true, maxRetries:3}).catch(() => {});
    }
  }
}

capture().catch(error => { console.error(error); process.exitCode = 1; });
