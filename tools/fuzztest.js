// Starts its own server and sends it malformed traffic, in the lobby and in a running match.
// The server has to stay up, keep private files private and keep the other player's match running.
//   node tools/fuzztest.js [port]
import http from 'node:http'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import WebSocket from 'ws';
const P = +process.argv[2] || 3177, root = fileURLToPath(new URL('..', import.meta.url)), W = (ms) => new Promise((r) => setTimeout(r, ms)); let err = '', failed = 0;
const srv = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: P } }); srv.stderr.on('data', (d) => err += d); srv.stdout.on('data', () => {});
const check = (name, ok, more = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, more); if (!ok) failed++; };
const get = (path) => new Promise((r) => http.get({ port: P, path }, (x) => { x.resume(); x.on('end', () => r(x.statusCode)); }).on('error', () => r(0)));
const open = () => new Promise((res, rej) => { const w = new WebSocket(`ws://localhost:${P}`); w.on('open', () => res(w)); w.on('error', rej); w.n = 0; w.on('message', (m) => { const o = JSON.parse(m); if (o.t === 'match') w.match = o; else if (o.t === 'S') w.n++; }); });
const JUNK = [null, undefined, 0, -1, 1e308, -1e308, NaN, '', 'x', '__proto__', 'constructor', [], {}, [null], [[]], [{}], [1e308, 1e308, 1e308], [0, 0, 0], ['a', 'b', 'c'], { length: 3 }, true, 'a'.repeat(500)], pick = (a) => a[Math.random() * a.length | 0];
const stuck = setTimeout(() => { console.log('FAIL server stopped answering'); srv.kill('SIGKILL'); process.exit(1); }, 25000);
try {
  for (let i = 0; i < 50 && await get('/health') !== 200; i++) await W(100);
  for (const p of ['/../package.json', '/..%2fserver/index.js', '/%2e%2e/%2e%2e/package.json', '/shared/../server/index.js', '/..%5cpackage.json', '/assets/../../.git/config', '/package.json', '/%', '/js/%00']) check(p, [400, 403, 404].includes(await get(p)));
  for (const m of ['', '{', 'null', '[]', '1', '"x"', '{"t":null}', '{"t":"nope"}', '{"t":"queue","mode":"__proto__"}', '{"t":"queue","mode":{"a":1},"gameMode":9,"name":{},"map":[]}', '{"t":"in"}', '{"t":"rank","token":{}}', '{"t":"rank","token":"0123456789abcdef.1900.9.9.aaaaaaaaaaaaaaaaaaaaaaaaaaa"}', '{"t":"party","a":"cpu","team":{}}', '{"t":"ping","c":{}}', '{"t":"leave"}', Buffer.from([1, 2, 3])]) { const w = await open(); w.send(m); await W(20); w.close(); }
  check('lobby messages', await get('/health') === 200);
  const a = await open(), b = await open(); for (const w of [a, b]) w.send(JSON.stringify({ t: 'queue', mode: '1v1', gameMode: 'normal', name: 'T' })); await W(500); check('match starts', a.match && b.match);
  const keys = ['mx', 'mz', 'yaw', 'pitch', 'pos', 'h', 'shots', 'slot', 'lean', 'viewTick', 'loadout', 'fire', 'fireSeq', 'gadgetSeq', 'meleeSeq', 'cookSeq', 'throwSeq', 'sidearm', 'interact', 'pick', 'optic', 'tp', 'reload', 'jump'];
  for (let i = 0; i < 1500 && a.readyState === 1; i++) { const m = { t: 'in' }; for (const k of keys) if (Math.random() < 0.35) m[k] = pick(JUNK); a.send(JSON.stringify(m)); if (i % 4 === 0) await W(5); }
  const n = b.n; await W(500); check('match goes on for the other player', b.readyState === 1 && b.n - n > 20, `${b.n - n} snapshots in 0.5 s`); check('player who sent junk stayed connected', a.readyState === 1, err.trim().split('\n').slice(0, 3).join(' | '));
  const f = await open(); for (let i = 0; i < 6000; i++) f.send('{"t":"ping","c":1}'); await W(600); check('flooding client is dropped', f.readyState >= 2); check('server is up', await get('/health') === 200 && srv.exitCode === null);
} catch (e) { check('run', false, e.message); }
clearTimeout(stuck); srv.kill(); if (/crashed|TypeError/.test(err)) check('no errors on the server', false, err.slice(0, 600)); console.log(failed ? `${failed} FAILED` : 'OK'); process.exit(failed ? 1 : 0);
