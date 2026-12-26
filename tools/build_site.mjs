// Writes the whole website as plain files, for a host that is always awake (Cloudflare Pages). Menu, bots and training need nothing else.
// Only online matches ask for the game server, whose address is "server" in package.json. Run it from the same commit as the server: both
// work out the same version from the code, and the server only plays with pages of its own version.
//   node tools/build_site.mjs [folder = dist]      settings as on the server: CLARITY_ID, GOOGLE_VERIFY, BING_VERIFY, and SERVER_URL to use another server
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { fileURLToPath } from 'node:url';
import { Files, THREE } from '../server/files.js';

const GZIP = new Set(['.bin', '.glb', '.rgbe']);      // Cloudflare sends these as they are, so they are compressed here and unpacked by client/js/gfx/load.js
const walk = (dir, out = []) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) walk(f, out); else out.push(f); } return out; };

export function build(root, out, { server, ...settings }) {
  if (fs.existsSync(out) && fs.readdirSync(out).length && !fs.existsSync(path.join(out, '_headers'))) throw new Error(`${out} is not empty and not an older build`);
  if (!server) throw new Error('the address of the game server is missing: "server" in package.json');
  const files = new Files(root, { ...settings, play: server }), V = `/v-${files.v}`, made = new Map();
  const put = (to, data) => { made.set(to, data); const f = path.join(out, to); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
  fs.rmSync(out, { recursive: true, force: true });

  // the pages: /play becomes play.html, which the host serves as /play
  for (const [p, doc] of files.docs) if (p !== '/') put(/\.\w+$/.test(p) ? p : p + '.html', doc.body);
  const about = files.docs.get('/about').body.toString(), css = /<link rel="stylesheet"[^>]+>/.exec(about)[0];
  put('/404.html', `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>Page not found: Breachpoint</title>\n<meta name="robots" content="noindex">\n<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n${css}\n</head>\n<body>\n${/<header>[^]*?<\/header>/.exec(about)[0].replace(' aria-current="page"', '')}\n<main>\n<h1>This page does not exist</h1>\n<p class="lead">The address may have a typing mistake in it.</p>\n<p class="end"><a class="go" href="/">To the start page</a></p>\n</main>\n</body>\n</html>\n`);

  // code under its version, everything else under its own name
  const copy = (from, to) => { let data = fs.readFileSync(from); if (GZIP.has(path.extname(from))) { if (data[0] === 0x1f && data[1] === 0x8b) throw new Error(`${from} looks compressed already`); data = zlib.gzipSync(data, { level: 9 }); } put(to, data); };
  const rel = (dir, f) => '/' + path.relative(path.join(root, dir), f).replace(/\\/g, '/');
  for (const f of walk(path.join(root, 'client'))) { const to = rel('client', f); if (!/^\/(index|dev)\.html$/.test(to)) copy(f, /^\/(js|css)\//.test(to) ? V + to : to); }
  for (const f of walk(path.join(root, 'shared'))) if (f.endsWith('.js')) copy(f, `${V}/shared${rel('shared', f)}`);
  for (const f of THREE) copy(path.join(root, 'node_modules/three', f), `${V}/vendor/${f.replace('build/', 'three/').replace('examples/jsm/', 'three-addons/')}`);
  copy(path.join(root, 'client/assets/icon-96.png'), '/favicon.ico');

  // the same protection as from the game server. The version in the address changes with the code, so browsers may keep that forever.
  const head = files.headers({ headers: { host: files.site.host, 'x-forwarded-proto': 'https' } }); delete head['Cross-Origin-Resource-Policy'];      // everything here is public
  const rule = (p, h) => `${p}\n${Object.entries(h).map(([k, v]) => `  ${k}: ${v}`).join('\n')}\n`, long = Object.values(head).find((v) => v.length > 1900); if (long) throw new Error('a header is too long for Cloudflare Pages');
  put('/_headers', [rule('/*', head), rule(V + '/*', { 'Cache-Control': 'public, max-age=31536000, immutable' }), rule('/assets/*', { 'Cache-Control': 'public, max-age=86400, stale-while-revalidate=2592000' }), rule('/assets/CREDITS.md', { 'Content-Type': 'text/plain; charset=utf-8' })].join('\n'));

  check(made, V);
  return { version: files.v, files: made.size, bytes: [...made.values()].reduce((n, d) => n + d.length, 0), made };
}

// Everything the code imports and the pages point to has to be there, because no server fills the gaps.
function check(made, V) {
  const has = (p) => made.has(p) || made.has(p + '.html') || p === '/' && made.has('/index.html'), gone = [];
  for (const [p, data] of made) {
    if (data.length > 25 * 1024 * 1024) throw new Error(`${p} is larger than Cloudflare Pages takes`);
    if (p.endsWith('.js')) for (const [, a, b] of data.toString().matchAll(/^\s*(?:import|export)\b[^'"`;]*?\bfrom\s*'([^']+)'|\bimport\('([^']+)'\)/gm)) {
      const at = a || b, to = at === 'three' ? `${V}/vendor/three/three.module.js` : at.startsWith('three/addons/') ? `${V}/vendor/three-addons/${at.slice(13)}` : at.startsWith('/shared/') ? V + at : path.posix.join(path.posix.dirname(p), at); if (!has(to)) gone.push(`${p} → ${at}`);
    }
    if (p.endsWith('.html')) for (const [, to] of data.toString().matchAll(/(?:href|src)="(\/[^"#?]*)/g)) if (!has(to)) gone.push(`${p} → ${to}`);
  }
  if (gone.length) throw new Error('missing files: ' + gone.join(', '));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, ''), env = (k) => (process.env[k] || '').trim(), out = path.resolve(process.argv[2] || path.join(root, 'dist'));
  const r = build(root, out, { server: env('SERVER_URL') || JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).server, clarity: env('CLARITY_ID'), google: env('GOOGLE_VERIFY'), bing: env('BING_VERIFY') });
  console.log(`${r.files} files, ${(r.bytes / 1e6).toFixed(1)} MB, version ${r.version} → ${out}`);
}
