'use strict';

// Record the real checkpoint UI and supported pointer interactions.
// Orders are synthetic. The deterministic local-demo workflow runs normally;
// no live model is contacted and no capture-only UI or styles are injected.
// FFmpeg adds English captions below the recorded interface after capture.
// Run: node docs/media/capture-checkpoint.cjs
// Requires Node.js 22+, Microsoft Edge and ffmpeg. Override executable paths
// with RELAY_EDGE_PATH and FFMPEG_PATH if needed.
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {spawn, execFileSync} = require('node:child_process');
const {createServer} = require('../../server.cjs');
const {orderReview} = require('./order-review-fixture.cjs');
const width = 1080, height = 720, captionHeight = 80, fps = 10;
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

async function waitFor(check, description) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const value = await check();
    if (value) return value;
    await pause(100);
  }
  throw Error('Timed out waiting for ' + description);
}

async function capture() {
  const output = path.resolve(__dirname, '../images');
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'relay-checkpoint-'));
  const profile = path.join(temporary, 'edge'), frames = path.join(temporary, 'frames');
  await fs.mkdir(frames);
  await fs.mkdir(output, {recursive: true});
  const server = createServer({config: {}});
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const edge = process.env.RELAY_EDGE_PATH || path.join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe');
  const browser = spawn(edge, ['--headless=new', '--no-first-run', '--disable-extensions', '--disable-gpu',
    '--disable-background-networking', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    '--user-data-dir=' + profile, '--window-size=' + width + ',' + height, origin], {windowsHide: true, stdio: 'ignore'});
  let socket, succeeded = false;
  try {
    const port = await waitFor(() => fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')
      .then(text => text.split('\n')[0].trim(), () => false), 'Edge');
    const tab = await waitFor(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json())
      .find(item => item.type === 'page' && item.url.startsWith(origin)), 'Relay tab');
    socket = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {socket.onopen = resolve; socket.onerror = reject;});
    const requests = new Map();
    let sequence = 0, frame = 0, completedFrame = null;
    socket.onmessage = event => {
      const message = JSON.parse(event.data), request = requests.get(message.id);
      if (!request) return;
      requests.delete(message.id);
      if (message.error) request.reject(Error(message.error.message));
      else request.resolve(message.result);
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence;
      requests.set(id, {resolve, reject});
      socket.send(JSON.stringify({id, method, params}));
    });
    async function run(expression) {
      const result = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    }
    async function click(selector) {
      const point = await run('(' + function targetCenter(selector) {
        const target = document.querySelector(selector);
        if (!target) throw Error('Missing click target: ' + selector);
        target.scrollIntoView({block: 'nearest', behavior: 'instant'});
        const rect = target.getBoundingClientRect();
        return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
      }.toString() + ')(' + JSON.stringify(selector) + ')');
      await send('Input.dispatchMouseEvent', {type: 'mouseMoved', ...point});
      await send('Input.dispatchMouseEvent', {type: 'mousePressed', button: 'left', clickCount: 1, ...point});
      await send('Input.dispatchMouseEvent', {type: 'mouseReleased', button: 'left', clickCount: 1, ...point});
      await send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: width - 12, y: height - 12});
    }
    async function record(seconds) {
      const start = performance.now();
      for (let sample = 0; sample < Math.round(seconds * fps); sample++) {
        const remaining = start + sample * 1000 / fps - performance.now();
        if (remaining > 0) await pause(remaining);
        if (completedFrame === null && await run('activeProject.workflow.mode === "done"')) completedFrame = frame;
        const image = await send('Page.captureScreenshot', {format: 'png', captureBeyondViewport: false});
        await fs.writeFile(path.join(frames, String(frame++).padStart(3, '0') + '.png'), Buffer.from(image.data, 'base64'));
      }
    }
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false});
    await waitFor(() => run('document.readyState === "complete" && typeof DJPlanner === "object" && typeof activeProject !== "undefined"'), 'application');
    await run('document.fonts.ready');
    await run('(' + function initializeExample(fixture) {
      const {goal, inputs} = fixture;
      const agents = DJPlanner.localRecommendation(goal, inputs);
      const project = DJPlanner.makeProject({name: fixture.name, goal, inputs, agents,
        plan: DJPlanner.localPlan(goal, inputs, agents), source: 'local-demo'});
      workspace.projects.push(project);
      switchProject(project.id);
    }.toString() + ')(' + JSON.stringify(orderReview) + ')');
    if (await run('!document.querySelector(".app-frame").classList.contains("sidebar-collapsed")')) await click('#sidebar-toggle');
    await click('#workflow-run');
    await waitFor(() => run('activeProject.workflow.mode === "waiting"'), 'approval checkpoint');
    if (await run('!document.querySelector(".app-frame").classList.contains("sidebar-collapsed")')) await click('#sidebar-toggle');
    await waitFor(() => run('document.querySelector(".app-frame").classList.contains("sidebar-collapsed")'), 'collapsed navigation');
    await pause(300);
    await record(2.5);
    await click('#attention-action');
    await waitFor(() => run('Boolean(document.querySelector(".attention-review[open] .primary"))'), 'rule confirmation');
    await record(6);
    const before = await run('({mode:activeProject.workflow.mode,results:Object.keys(activeProject.workflow.results),inputRows:activeProject.workflow.results.profile.data.rowCount,duplicates:activeProject.workflow.results.quality.data.duplicates,rule:document.querySelector(".attention-review select")?.value})');
    await click('.attention-review[open] .primary');
    await record(6.5);
    await waitFor(() => run('activeProject.workflow.mode === "done"'), 'completed workflow');
    const after = await run('({mode:activeProject.workflow.mode,versions:Object.fromEntries(Object.entries(activeProject.workflow.results).map(([id,result])=>[id,result.version])),approvals:activeProject.stages.filter(stage=>stage.requiresApproval).map(stage=>({id:stage.id,approved:stage.approved,versions:stage.approval?.versions})),rows:activeProject.workflow.results.clean.data.rowCount,removed:activeProject.workflow.results.clean.data.removed})');
    if (Object.values(after.versions).some(version => version !== 1)) throw Error('Unexpected output version');
    if (before.inputRows !== 9 || before.duplicates !== 1 || after.rows !== 8 || after.removed !== 1) throw Error('Unexpected order cleaning result');
    if (completedFrame === null) throw Error('Workflow completion was not recorded');
    const completedAt = completedFrame / fps;
    const captions = [
      {from: 0, until: 2.5, text: '2 of 5 tasks complete · 1 exact duplicate'},
      {from: 2.5, until: completedAt, text: 'Keep the first copy of each identical row'},
      {from: completedAt, until: frame / fps, text: 'Rule approved · 8 rows after cleaning'}
    ];
    // A local font filename keeps filter syntax independent of Windows paths.
    await fs.copyFile(path.join(process.env.WINDIR || 'C:/Windows', 'Fonts/segoeui.ttf'), path.join(temporary, 'caption-font.ttf'));
    const captionBase = 'pad=iw:ih+' + captionHeight + ':0:0:color=0xf8f8f6,drawbox=x=0:y=' + height + ':w=iw:h=1:color=0xe8e8e3:t=fill';
    const textFilter = text => "drawtext=fontfile=caption-font.ttf:text='" + text + "':fontcolor=0x30312e:fontsize=25:x=(w-tw)/2:y=" + height + '+(' + captionHeight + '-th)/2';
    const timedCaptions = captions.map(item => textFilter(item.text) + ":enable='gte(t," + item.from + ')*lt(t,' + item.until + ")'").join(',');
    const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', path.join(frames, '055.png'),
      '-vf', captionBase + ',' + textFilter(captions[1].text), '-frames:v', '1', path.join(output, 'relay-checkpoint.png')],
    {cwd: temporary, windowsHide: true, stdio: 'pipe'});
    const gif = path.join(output, 'relay-checkpoint.gif');
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(fps),
      '-i', path.join(frames, '%03d.png'), '-filter_complex',
      '[0:v]' + captionBase + ',' + timedCaptions + ',split[a][b];[a]palettegen=stats_mode=diff:max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle',
      '-loop', '0', gif], {cwd: temporary, windowsHide: true, stdio: 'pipe'});
    succeeded = true;
    console.log(JSON.stringify({output: gif, width, height: height + captionHeight, fps, frames: frame, seconds: frame / fps,
      bytes: (await fs.stat(gif)).size, source: 'real Relay UI and local-demo workflow with synthetic orders', before, after, captions}));
  } finally {
    if (socket?.readyState === 1) {
      socket.send(JSON.stringify({id: 999999, method: 'Browser.close'}));
      await pause(200);
      socket.close();
    }
    browser.kill();
    server.closeAllConnections();
    server.close();
    if (succeeded) {
      const resolved = path.resolve(temporary);
      if (path.dirname(resolved) !== path.resolve(os.tmpdir()) || !path.basename(resolved).startsWith('relay-checkpoint-')) throw Error('Unexpected capture temporary directory');
      await fs.rm(resolved, {recursive: true, force: true, maxRetries: 5, retryDelay: 200});
      console.log('Removed successful capture temporary directory: ' + resolved);
    }
  }
}

capture().catch(error => {console.error(error); process.exitCode = 1;});
