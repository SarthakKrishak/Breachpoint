// Tiny Chrome DevTools driver (no dependencies besides ws) used by the browser tests.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const CANDIDATES = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ width = 1920, height = 1080, vsync = false, args = [] } = {}) {
  const exe = CANDIDATES.find((p) => fs.existsSync(p));
  if (!exe) throw new Error('No Chrome/Edge found — set CHROME=<path>');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-chrome-'));
  const proc = spawn(exe, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, `--window-size=${width},${height}`,
    '--no-first-run', '--no-default-browser-check', '--use-angle=d3d11', '--ignore-gpu-blocklist',
    '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--force-device-scale-factor=1',
    ...(vsync ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit']), ...args, 'about:blank',
  ], { stdio: 'ignore' });
  const portFile = path.join(dir, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
  await sleep(100);
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0].trim();
  const list = await new Promise((res, rej) => http.get(`http://127.0.0.1:${port}/json`, (r) => { let s = ''; r.on('data', (d) => { s += d; }); r.on('end', () => res(JSON.parse(s))); }).on('error', rej));      // fetch refuses some of the ports Chrome may pick
  const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl, { maxPayload: 1 << 28 });
  await new Promise((r) => ws.on('open', r));
  let id = 0;
  const pend = new Map(), logs = [], subs = new Map();
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.id) { const p = pend.get(m.id); pend.delete(m.id); if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result); return; }
    subs.get(m.method)?.(m.params);
    if (m.method === 'Runtime.exceptionThrown') { const e = m.params.exceptionDetails; logs.push('EXC ' + (e.exception?.description || e.text)); }
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'log'].includes(m.params.type)) logs.push(m.params.type.toUpperCase() + ' ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 1500));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') logs.push('NET ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
  });
  const cmd = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  await cmd('Page.enable'); await cmd('Runtime.enable'); await cmd('Log.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const page = {
    cmd, logs, on: (method, fn) => subs.set(method, fn),
    goto: async (url) => { await cmd('Page.navigate', { url }); await sleep(500); },
    eval: async (expr) => {
      const r = await cmd('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    until: async (expr, ms = 30000) => {
      const t = Date.now();
      while (Date.now() - t < ms) { if (await page.eval(`return !!(${expr})`).catch(() => false)) return true; await sleep(100); }
      throw new Error('timeout: ' + expr);
    },
    shot: async (file, q = 85) => {
      const r = await cmd('Page.captureScreenshot', { format: file.endsWith('.png') ? 'png' : 'jpeg', ...(file.endsWith('.png') ? {} : { quality: q }) });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    },
    resize: (w, h) => cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }),
    key: (code, down = true) => cmd('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code, key: code.replace(/^Key|^Digit/, '') }),
    mouse: (type, x, y, button = 'left') => cmd('Input.dispatchMouseEvent', { type, x, y, button, clickCount: 1 }),
    close: async () => { try { await cmd('Browser.close'); } catch { /* closed */ } ws.close(); proc.kill(); await sleep(400); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* busy */ } },
  };
  return page;
}
