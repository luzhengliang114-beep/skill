import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FFMPEG = '/opt/homebrew/bin/ffmpeg';

async function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

const [, , htmlPath, outPath, widthArg, heightArg, fpsArg, durArg, portArg, dprArg, startFrameArg, endFrameArg] = process.argv;
const width = Number(widthArg || 1920);
const height = Number(heightArg || 1080);
const fps = Number(fpsArg || 30);
const durationSec = Number(durArg || 5.27);
const port = Number(portArg || 9340);
const dpr = Number(dprArg || 1);
const totalFrames = Math.round(fps * durationSec);
const startFrame = startFrameArg !== undefined ? Number(startFrameArg) : 0;
const endFrame = endFrameArg !== undefined ? Number(endFrameArg) : totalFrames;

const userDataDir = `/tmp/chrome_scene_${port}_${Date.now()}`;
fs.mkdirSync(userDataDir, { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  '--hide-scrollbars',
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${userDataDir}`,
  `--window-size=${width},${height}`,
  'about:blank'
], { stdio: 'ignore' });

try {
  let wsUrl = null;
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const pages = await res.json();
      const page = pages.find(p => p.type === 'page');
      if (page && page.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch {}
    await sleep(150);
  }
  if (!wsUrl) throw new Error('Chrome CDP did not start');

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });

  let msgId = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    }
  });

  function send(method, params = {}) {
    const id = ++msgId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: false });
  const navUrl = /^https?:\/\//.test(htmlPath) ? htmlPath : ('file://' + encodeURI(path.resolve(htmlPath)));
  await send('Page.navigate', { url: navUrl });
  await sleep(900);
  await send('Runtime.evaluate', {
    expression: 'new Promise(res => { const chk = () => (typeof window.renderFrame === "function") ? res(true) : setTimeout(chk, 50); chk(); })',
    awaitPromise: true,
  });
  await send('Runtime.evaluate', {
    expression: 'Promise.all([document.fonts ? document.fonts.ready : Promise.resolve(), ...Array.from(document.images).map(i => i.complete ? Promise.resolve() : new Promise(r => { i.onload = r; i.onerror = r; }))]).then(() => true)',
    awaitPromise: true,
  });

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const ffmpeg = spawn(FFMPEG, [
    '-y', '-v', 'error',
    '-f', 'image2pipe', '-vcodec', 'mjpeg', '-r', String(fps), '-i', '-',
    '-c:v', 'libx264', '-preset', 'fast', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    outPath,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });

  for (let f = startFrame; f < endFrame; f++) {
    await send('Runtime.evaluate', { expression: `window.renderFrame(${f}, ${totalFrames}, ${fps}); true;` });
    await send('Runtime.evaluate', { expression: 'new Promise(r => requestAnimationFrame(() => r(true)))', awaitPromise: true });
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 95 });
    const buf = Buffer.from(data, 'base64');
    if (!ffmpeg.stdin.write(buf)) await new Promise(r => ffmpeg.stdin.once('drain', r));
  }

  ffmpeg.stdin.end();
  await new Promise((resolve, reject) => {
    ffmpeg.on('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg exit ${code}`)));
  });

  ws.close();
  console.log(`Rendered: ${outPath} (${totalFrames} frames @ ${fps}fps, ${width}x${height})`);
} finally {
  chrome.kill('SIGKILL');
  fs.rmSync(userDataDir, { recursive: true, force: true });
  process.exit(0);
}
