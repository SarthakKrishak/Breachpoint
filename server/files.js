// Files for the browser. Code is served under a version in its address, so browsers keep it for a year and still get every change at once:
// index.html is the only file they have to ask for. Everything worth it is compressed, at build time if possible (tools/pack.mjs).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { Site } from './site.js';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.md': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.rgbe': 'application/octet-stream',
};
const PAGES = new Set(['/', '/index.html', '/play', '/room', '/loadout', '/arenas', '/guide', '/settings', '/controls']);      // the menu's screens, all of them the same page
const SEEN = /\.(css|webp|png|jpg|svg|woff2)$/;
const PACK = new Set(['.html', '.js', '.css', '.json', '.svg', '.bin', '.glb', '.rgbe', '.md']);     // worth compressing
export const THREE = ['build/three.module.js', 'build/three.core.js', 'examples/jsm/loaders/GLTFLoader.js', 'examples/jsm/utils/SkeletonUtils.js', 'examples/jsm/utils/BufferGeometryUtils.js', 'examples/jsm/geometries/RoundedBoxGeometry.js'];      // what the game uses of three.js
const brotli = promisify(zlib.brotliCompress), gzip = promisify(zlib.gzip), Q = zlib.constants.BROTLI_PARAM_QUALITY;
const hash = (data) => createHash('sha256').update(data).digest('base64url').slice(0, 16);
const walk = (dir, ok, out = []) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) walk(f, ok, out); else if (ok(f)) out.push(f); } return out; };

export class Files {
  // site: { home, google, bing }, see site.js. play: the address of the game server, if these files are made for another host (tools/build_site.mjs). clarity: project number of Microsoft Clarity, for visitor numbers and heatmaps (client/js/usage.js). Without one nothing of it is loaded or allowed.
  constructor(root, { clarity = '', play = '', ...site } = {}) {
    this.play = play && new URL(play).origin;
    this.site = new Site({ home: JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).homepage, ...site });
    this.clarity = /^[a-z0-9]{6,20}$/i.test(clarity) ? clarity : ''; if (clarity && !this.clarity) console.error('[clarity] CLARITY_ID is not a project number, so visitors are not counted');
    this.root = root; this.known = new Map(); this.store = path.join(root, '.packed'); this.at = 0;
    this.routes = [
      ['/vendor/three/', path.join(root, 'node_modules/three/build/')], ['/vendor/three-addons/', path.join(root, 'node_modules/three/examples/jsm/')],
      ['/shared/', path.join(root, 'shared/')], ['/', path.join(root, 'client/')],
    ];
    this.refresh();
  }

  // The version is a fingerprint of all code. While developing, an edited file changes it with the next page load. Looking at every file takes
  // milliseconds in which no match goes on, and a visitor asks for more than a hundred files, so between two pages it happens once a second at most.
  refresh(visit = true) {
    const now = performance.now(); if (this.v && (process.env.RENDER || (!visit && now - this.at < 1000))) return; this.at = now;
    const code = [...walk(path.join(this.root, 'client/js'), (f) => f.endsWith('.js')), ...walk(path.join(this.root, 'client/css'), (f) => f.endsWith('.css')), ...walk(path.join(this.root, 'shared'), (f) => f.endsWith('.js'))].sort(), page = path.join(this.root, 'client/index.html'), three = path.join(this.root, 'node_modules/three/package.json');
    const stamp = [...code, page, three].map((f) => { const s = fs.statSync(f); return s.size + '.' + s.mtimeMs; }).join(); if (stamp === this.stamp) return; this.stamp = stamp;
    const h = createHash('sha256'); for (const f of [...code, three]) h.update(path.basename(f)).update(fs.readFileSync(f)); this.v = h.digest('hex').slice(0, 12);
    const V = `/v-${this.v}`, url = (f) => V + '/' + path.relative(f.startsWith(path.join(this.root, 'shared')) ? this.root : path.join(this.root, 'client'), f).replace(/\\/g, '/');
    const map = JSON.stringify({ imports: { three: `${V}/vendor/three/three.module.js`, 'three/addons/': `${V}/vendor/three-addons/`, '/shared/': `${V}/shared/` } });
    // every module is asked for at once; otherwise the browser finds them one import after the other
    const first = [`${V}/vendor/three/three.module.js`, `${V}/vendor/three/three.core.js`, ...code.filter((f) => f.endsWith('.js') && !/[\\/](usage|page)\.js$|[\\/]intel[\\/]/.test(f)).map(url)].map((u) => `<link rel="modulepreload" href="${u}">`).join('');
    const far = this.play && `<meta name="server" content="${this.play}">\n`, mark = this.clarity && `<meta name="clarity" content="${this.clarity}">\n`, index = fs.readFileSync(page, 'utf8'), own = (s) => s.replace(/(href|src)="\/(css|js)\//g, `$1="${V}/$2/`), pack = (type, s) => { const body = Buffer.from(s); return { type, body, tag: `"${hash(body)}"`, packed: {} }; };
    const html = own(this.site.start(index).replace(/<script type="importmap">[^]*?<\/script>/, () => `<meta name="version" content="${this.v}">\n${far}${mark}<script type="importmap">${map}</script>`).replace(/<link rel="modulepreload"[^\n]*/, () => first));
    // The start page shows its home screen before any script runs. On another screen's address that would only flash up.
    this.docs = new Map(this.site.files(index, this.clarity ? { head: `${mark}<script type="module" src="/js/page.js"></script>\n`, body: `${/<div id="ask"[^]*?<\/div>\n/.exec(index)[0].replace('/guide" data-go="guide', '/about#privacy')}` } : undefined).map(([p, type, s]) => [p, pack(type, own(p === '/about' && this.clarity ? s.replace('<p class="end">', () => /<div id="privacy"[^]*?<\/div>\n/.exec(index)[0].replace(' class="hidden"', '').replace(/h3>/g, 'h2>') + '<p class="end">') : s))]));
    const home = pack(MIME['.html'], html), other = pack(MIME['.html'], html.replace('class="screen active"', 'class="screen"')); for (const p of PAGES) this.docs.set(p, p === '/' || p === '/index.html' ? home : other); this.page = home.body;
    this.policy = `'sha256-${createHash('sha256').update(map).digest('base64')}'`;
  }

  // Nothing but this server's own files may run or load, and no other site may put the game in a frame.
  headers(req) {
    const host = /^[\w.\-:[\]]+$/.test(req.headers.host || '') ? req.headers.host : 'localhost', S = this.play ? `${this.play} ${this.play.replace(/^http/, 'ws')}` : `ws://${host} wss://${host}`, C = this.clarity ? ' https://*.clarity.ms' : '', B = C && C + ' https://c.bing.com';
    const h = {
      'Content-Security-Policy': `default-src 'self'; script-src 'self' ${req.bench || this.policy}${C}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:${B}; connect-src 'self' blob: ${S}${B}; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    };
    if (req.seen) { h['Cross-Origin-Resource-Policy'] = 'cross-origin'; h['Access-Control-Allow-Origin'] = '*'; }
    if (req.headers['x-forwarded-proto'] === 'https') h['Strict-Transport-Security'] = 'max-age=15552000';
    return h;
  }

  async serve(req, res, local) {
    let url; try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch { return this.end(req, res, 400, 'bad request'); }
    if (url.includes('\0') || url.includes('\\')) return this.end(req, res, 400, 'bad request');
    this.refresh(this.docs.has(url)); const doc = this.docs.get(url); if (doc) return this.send(req, res, { 'Content-Type': doc.type, 'Cache-Control': 'no-cache' }, doc.packed, doc.tag, async () => doc.body, true);
    if (url.length > 1 && url.endsWith('/') && this.docs.has(url.slice(0, -1))) { res.writeHead(301, { Location: url.slice(0, -1) }); return res.end(); }
    if (url === '/favicon.ico') url = '/assets/icon-96.png';
    if (url === '/dev.html') { if (!local) return this.end(req, res, 404, 'not found'); req.bench = [...fs.readFileSync(path.join(this.routes.find(([p]) => p === '/')[1], 'dev.html'), 'utf8').matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((s) => `'sha256-${createHash('sha256').update(s[1]).digest('base64')}'`).join(' '); }      // the renderer's test bench, only on this computer
    const m = /^\/v-([0-9a-f]{12})(\/.*)$/.exec(url); if (m) url = m[2];
    const route = this.routes.find(([p]) => url.startsWith(p)), file = path.normalize(path.join(route[1], url.slice(route[0].length))), type = MIME[path.extname(file).toLowerCase()];
    if (!type || !file.startsWith(route[1])) return this.end(req, res, 404, 'not found');
    const f = await this.info(file); if (!f) return this.end(req, res, 404, 'not found');
    // Assets keep their name when they change, so a browser looks for a newer one after a day and shows what it has meanwhile.
    const cache = m ? (m[1] === this.v ? 'public, max-age=31536000, immutable' : 'no-store') : url.startsWith('/assets/') ? 'public, max-age=86400, stale-while-revalidate=2592000' : 'no-cache';
    req.seen = this.clarity && SEEN.test(url);      // the heatmap shows the menu as it looks, so Clarity's website has to be able to load its pictures, fonts and styles
    await this.send(req, res, { 'Content-Type': type, 'Cache-Control': cache }, f, `"${f.tag}"`, async () => f.data || fs.promises.readFile(file), PACK.has(path.extname(file)) && f.size > 900);
  }

  // what is known about a file: its fingerprint, and its compressed forms once somebody has asked for them
  async info(file) {
    let st; try { st = await fs.promises.stat(file); } catch { return null; } if (!st.isFile()) return null;
    const old = this.known.get(file); if (old && old.size === st.size && old.mtime === st.mtimeMs) return old;
    const data = await fs.promises.readFile(file), f = { size: st.size, mtime: st.mtimeMs, tag: hash(data) }; this.known.set(file, f); return { ...f, data, keep: f };
  }

  // Look at everything once while nobody plays, so the first visitor does not slow down a match. busy: true while there is one
  async warm(busy) {
    for (const f of [...walk(path.join(this.root, 'client'), () => true), ...walk(path.join(this.root, 'shared'), (f) => f.endsWith('.js'))]) {
      while (busy()) await new Promise((r) => setTimeout(r, 5000)); const i = await this.info(f).catch(() => null); if (i?.keep && PACK.has(path.extname(f)) && i.size > 900) await (i.keep.br ||= this.compress('br', `"${i.tag}"`, async () => i.data)).catch(() => { delete i.keep.br; }); await new Promise((r) => setTimeout(r, 20));
    }
  }

  async send(req, res, head, f, tag, read, pack) {
    Object.assign(head, this.headers(req), { ETag: tag, Vary: 'Accept-Encoding' });
    if (req.headers['if-none-match']?.includes(tag)) { res.writeHead(304, head); return res.end(); }
    const can = req.headers['accept-encoding'] || '', enc = !pack ? null : /\bbr\b/.test(can) ? 'br' : /\bgzip\b/.test(can) ? 'gzip' : null, k = f.keep || f; let data;
    if (enc) { data = await (k[enc] ||= this.compress(enc, tag, read).catch((e) => { delete k[enc]; throw e; })); head['Content-Encoding'] = enc; } else data = await read();
    head['Content-Length'] = data.length; res.writeHead(200, head); res.end(req.method === 'HEAD' ? undefined : data);
  }

  async compress(enc, tag, read) {
    if (enc === 'br') try { return await fs.promises.readFile(path.join(this.store, tag.slice(1, -1) + '.br')); } catch { /* not prepared */ }
    const data = await read(); return enc === 'br' ? brotli(data, { params: { [Q]: 5 } }) : gzip(data);
  }

  end(req, res, code, text, type = 'text/plain') { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' }); res.end(req.method === 'HEAD' ? undefined : text); }

  // Compress everything ahead of time, as small as possible. Returns [files, bytes before, bytes after].
  async pack() {
    const list = [...walk(path.join(this.root, 'client'), (f) => PACK.has(path.extname(f))), ...walk(path.join(this.root, 'shared'), (f) => f.endsWith('.js')), ...THREE.map((f) => path.join(this.root, 'node_modules/three', f))].filter((f) => fs.existsSync(f) && fs.statSync(f).size > 900);
    fs.mkdirSync(this.store, { recursive: true }); const want = new Set(); let a = 0, b = 0;
    await Promise.all(list.map(async (f) => { const data = fs.readFileSync(f), name = hash(data) + '.br', to = path.join(this.store, name); want.add(name); a += data.length; if (fs.existsSync(to)) { b += fs.statSync(to).size; return; } const out = await brotli(data, { params: { [Q]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length } }); b += out.length; fs.writeFileSync(to, out); }));
    for (const n of fs.readdirSync(this.store)) if (n.endsWith('.br') && !want.has(n)) fs.unlinkSync(path.join(this.store, n));
    return [list.length, a, b];
  }
}
