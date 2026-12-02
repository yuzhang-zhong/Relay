'use strict';

// Render the application's own SVG and CSS animations for the README.
// Requires Node.js 22+, Microsoft Edge and ffmpeg on PATH.
// EDGE_PATH and FFMPEG_PATH can override the executable locations.
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const {spawn, execFileSync} = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const width = 1080, height = 240, fps = 15, seconds = 8;
const output = path.join(root, 'docs/images/relay-agents.gif');
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

const html = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="/dot-agents.css">
<link rel="stylesheet" href="/dot-props.css">
<style>
* { box-sizing: border-box; }
html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; }
body { background: #fafaf8; color: #30312e; font-family: "Segoe UI", sans-serif; }
main { height: 100%; display: grid; grid-template-columns: repeat(5, 1fr); padding: 22px 24px 24px; }
figure { margin: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; }
.avatar { width: 128px; height: 128px; }
figcaption { font-size: 17px; font-weight: 500; line-height: 24px; letter-spacing: .1px; }
</style></head><body><main></main>
<script src="/dot-agents.js"></script><script>
const roles = [
  ['probe', 'Profile', [[500,'inspect'],[3200,'handoff'],[6400,'proud']]],
  ['sieve', 'Clean', [[900,'scoot'],[3400,'handoff'],[6300,'nod']]],
  ['scale', 'Analyze', [[400,'wobble'],[3100,'pop'],[5700,'inspect']]],
  ['ink', 'Review', [[700,'redo'],[3000,'inspect'],[5700,'proud']]],
  ['lens', 'Deliver', [[600,'peek'],[3100,'handoff'],[6200,'celebrate']]]
];
for (const [id, name] of roles) {
  const figure = document.createElement('figure');
  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.dataset.pet = id;
  avatar.dataset.mood = 'idle';
  avatar.dataset.finish = 'flat';
  avatar.append(DotAgents.create(id));
  const label = document.createElement('figcaption');
  label.textContent = name;
  figure.append(avatar, label);
  document.querySelector('main').append(figure);
}
window.renderFrame = async milliseconds => {
  for (const [id, , events] of roles) {
    const host = document.querySelector('[data-pet="' + id + '"]');
    const active = events.find(([start, gesture]) => milliseconds >= start && milliseconds < start + DotAgents.gestures[gesture].duration);
    if (active) host.dataset.gesture = active[1];
    else delete host.dataset.gesture;
    host.getBoundingClientRect();
    for (const animation of host.getAnimations({subtree: true})) {
      animation.pause();
      await animation.ready;
      animation.currentTime = active ? milliseconds - active[0] : 0;
    }
  }
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
};
window.ready = true;
</script></body></html>`;

async function until(check, label) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const value = await check();
    if (value) return value;
    await sleep(100);
  }
  throw Error('Timed out waiting for ' + label);
}

async function main() {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'relay-agents-'));
  const profile = path.join(temporary, 'edge');
  const frames = path.join(temporary, 'frames');
  await fs.mkdir(frames);
  const assets = new Map(['/dot-agents.js', '/dot-agents.css', '/dot-props.css'].map(name =>
    [name, path.join(root, 'assets/agents', name.slice(1))]));
  const server = http.createServer(async (request, response) => {
    if (request.url === '/') {
      response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
      response.end(html);
      return;
    }
    const file = assets.get(request.url);
    if (!file) {response.writeHead(404);response.end();return;}
    response.writeHead(200, {'Content-Type': file.endsWith('.js') ? 'text/javascript' : 'text/css'});
    response.end(await fs.readFile(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const edge = process.env.EDGE_PATH || path.join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe');
  const browser = spawn(edge, ['--headless=new', '--no-first-run', '--disable-extensions',
    '--disable-background-networking', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    '--user-data-dir=' + profile, '--window-size=' + width + ',' + height, origin],
  {windowsHide: true, stdio: 'ignore'});
  let socket;
  try {
    const port = await until(() => fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')
      .then(value => value.split('\n')[0].trim(), () => false), 'Edge');
    const tab = await until(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json())
      .find(item => item.type === 'page' && item.url.startsWith(origin)), 'render tab');
    socket = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {socket.onopen = resolve;socket.onerror = reject;});
    let sequence = 0;
    const requests = new Map();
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
    async function evaluate(expression) {
      const result = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    }
    await send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false});
    await until(() => evaluate('Boolean(window.ready)'), 'characters');
    await evaluate('document.fonts.ready.then(() => true)');
    await sleep(250);
    for (let frame = 0; frame < fps * seconds; frame++) {
      await evaluate('renderFrame(' + Math.round(frame * 1000 / fps) + ')');
      const screenshot = await send('Page.captureScreenshot', {format: 'png', captureBeyondViewport: false});
      await fs.writeFile(path.join(frames, String(frame).padStart(3, '0') + '.png'), Buffer.from(screenshot.data, 'base64'));
    }
    await fs.mkdir(path.dirname(output), {recursive: true});
    await fs.copyFile(path.join(frames, '000.png'), output.replace(/\.gif$/, '.png'));
    const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(fps),
      '-i', path.join(frames, '%03d.png'), '-filter_complex',
      '[0:v]split[a][b];[a]palettegen=stats_mode=diff:max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle',
      '-loop', '0', output], {windowsHide: true, stdio: 'pipe'});
    const bytes = (await fs.stat(output)).size;
    console.log(JSON.stringify({output, width, height, fps, seconds, bytes, frameDirectory: frames}));
    await send('Browser.close').catch(() => {});
  } finally {
    socket?.close();
    browser.kill();
    server.closeAllConnections();
    server.close();
  }
}

main().catch(error => {console.error(error.message);process.exitCode = 1;});
