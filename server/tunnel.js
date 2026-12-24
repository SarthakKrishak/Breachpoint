// Gives a server on somebody's own computer a public https address, through a free Cloudflare quick tunnel.
// It is opened when the first room is made and closed when no room has existed for a while.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const IDLE = 10 * 60 * 1000, env = process.env;
// winget installs are not on the PATH of terminals that were already open, so look in its folders too
const places = () => [env.CLOUDFLARED, ...(process.platform === 'win32' ? [
  path.join(env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'cloudflared/cloudflared.exe'), path.join(env.ProgramFiles || 'C:/Program Files', 'cloudflared/cloudflared.exe'),
  path.join(env.LOCALAPPDATA || '', 'Microsoft/WinGet/Links/cloudflared.exe')] : [])].filter((p) => p && fs.existsSync(p));

export class Tunnel {
  // state: off | opening | open | missing (cloudflared is not installed) | failed
  constructor(port, onChange) { Object.assign(this, { port, onChange, url: '', state: 'off', child: null, idleAt: 0 }); process.on('exit', () => this.child?.kill()); }

  set(state, url = '') { this.state = state; this.url = url; this.onChange(); }

  open() {
    if (this.child) return;
    this.set('opening');
    let url = '', checking = false;
    const child = this.child = spawn(places()[0] || 'cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${this.port}`], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const read = (d) => {
      url ||= /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/.exec(d)?.[0] || '';
      if (url && !checking) { checking = true; this.check(child, url); }
    };
    child.stdout.setEncoding('utf8').on('data', read); child.stderr.setEncoding('utf8').on('data', read);
    child.on('error', (e) => { if (this.child !== child) return; this.child = null; this.set(e.code === 'ENOENT' ? 'missing' : 'failed'); });
    child.on('exit', () => { if (this.child !== child) return; this.child = null; this.set('failed'); });
  }

  // The address is announced a few seconds before it answers. Hand it out once it does.
  async check(child, url) {
    for (let i = 0; i < 20 && this.child === child; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      try { if ((await fetch(url + '/health', { signal: AbortSignal.timeout(4000) })).ok) break; } catch { /* not yet */ }
    }
    if (this.child === child) this.set('open', url);
  }

  close() { const c = this.child; this.child = null; c?.kill(); if (this.state !== 'off') this.set('off'); }

  // Call now and then with whether anybody needs the address.
  idle(used, now = Date.now()) { if (used || !this.child) this.idleAt = now; else if (now - this.idleAt > IDLE) this.close(); }
}
