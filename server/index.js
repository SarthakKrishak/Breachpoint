// BREACHPOINT server: static files + WebSocket matchmaking + authoritative rooms.
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Sim } from '../shared/sim.js';
import { MAP_LIST } from '../shared/maps.js';
import { DT, PHASE, TIMING } from '../shared/constants.js';
import { encodeSnap } from '../shared/protocol.js';
import { Parties } from './party.js';
import { Tunnel } from './tunnel.js';
import { Ranks, rankKey } from './ranks.js';
import { arenaOf } from '../shared/ranks.js';

// Snapshot rate: every simulation tick (60Hz) by default. Lower (e.g. SNAP_HZ=30) to save bandwidth.
const SNAP_EVERY = 1 / Math.max(10, Math.min(60, +process.env.SNAP_HZ || 60)) - 1e-4;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.PORT || 3000;

// ───────────────────────────── static
const ROUTES = [
  ['/vendor/three/', path.join(ROOT, 'node_modules/three/build/')],
  ['/vendor/three-addons/', path.join(ROOT, 'node_modules/three/examples/jsm/')],
  ['/shared/', path.join(ROOT, 'shared/')],
  ['/', path.join(ROOT, 'client/')],
];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.md': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.rgbe': 'application/octet-stream',
};
const PACK = new Set(['.html', '.js', '.css', '.json', '.svg', '.bin', '.glb', '.rgbe', '.md']);     // worth compressing
const packed = new Map();                                        // file → { tag, br, gzip }: each variant is compressed once
const brotli = promisify(zlib.brotliCompress), gzip = promisify(zlib.gzip);

async function serve(req, res) {
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch { return end(res, 400, 'bad request'); }
  if (url.includes('\0')) return end(res, 400, 'bad request');
  if (req.method !== 'GET' && req.method !== 'HEAD') return end(res, 405, 'method not allowed');
  if (url === '/health') return end(res, 200, 'ok');
  if (url === '/stats') return end(res, 200, JSON.stringify({ online: wss.clients.size, rooms: rooms.size }), 'application/json');
  if (url === '/') url = '/index.html';
  if (url === '/favicon.ico') url = '/favicon.svg';
  const route = ROUTES.find(([prefix]) => url.startsWith(prefix));
  const file = path.normalize(path.join(route[1], url.slice(route[0].length)));
  if (!file.startsWith(route[1])) return end(res, 404, 'not found');
  let st;
  try { st = await fs.promises.stat(file); } catch { /* missing */ }
  if (!st || !st.isFile()) return end(res, 404, 'not found');
  const ext = path.extname(file).toLowerCase(), tag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
  const head = { 'Content-Type': MIME[ext] || 'application/octet-stream', ETag: tag, 'X-Content-Type-Options': 'nosniff', Vary: 'Accept-Encoding', 'Cache-Control': url.startsWith('/assets/') ? 'public, max-age=600, stale-while-revalidate=86400' : 'no-cache' };
  if (req.headers['if-none-match'] === tag) { res.writeHead(304, head); return res.end(); }
  let data = await fs.promises.readFile(file);
  const enc = PACK.has(ext) && data.length > 900 ? /\bbr\b/.test(req.headers['accept-encoding'] || '') ? 'br' : /\bgzip\b/.test(req.headers['accept-encoding'] || '') ? 'gzip' : null : null;
  if (enc) {
    let p = packed.get(file);
    if (!p || p.tag !== tag) packed.set(file, p = { tag });
    data = await (p[enc] ||= enc === 'br' ? brotli(data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : gzip(data));
    head['Content-Encoding'] = enc;
  }
  head['Content-Length'] = data.length;
  res.writeHead(200, head);
  res.end(req.method === 'HEAD' ? undefined : data);
}
const end = (res, code, text, type = 'text/plain') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(text); };
const server = http.createServer((req, res) => { serve(req, res).catch((err) => { console.error('[http]', err.message); if (!res.headersSent) end(res, 500, 'server error'); else res.destroy(); }); });

const ranks = new Ranks(rankKey(ROOT));
const arenaIndex = (client) => arenaOf(client.rank.pts);

// ───────────────────────────── matchmaking
const MODES = { '1v1': 1, '2v2': 2, '3v3': 3, '5v5': 5 };
const FILL_AFTER = 15;          // seconds before empty seats are filled with bots
const GAME_MODES = ['normal', 'arena'];
const queues = {};
for (const gm of GAME_MODES) for (const m of Object.keys(MODES)) queues[`${gm}:${m}`] = [];
const rooms = new Set();
let nextId = 1;

function send(ws, msg) {
  if (ws.bufferedAmount > 1 << 20) { ws.terminate(); return; }        // hopelessly behind
  if (ws.readyState === 1) ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
}

function cleanName(n) {
  return String(n || 'Player').replace(/[^\w\- .]/g, '').slice(0, 16) || 'Player';
}

function leaveQueue(client) {
  for (const q of Object.values(queues)) {
    const i = q.indexOf(client);
    if (i >= 0) q.splice(i, 1);
  }
  client.queued = null;
}

function pumpQueues() {
  const now = Date.now() / 1000;
  for (const [key, q] of Object.entries(queues)) {
    const [gameMode, mode] = key.split(':');
    const size = MODES[mode];
    const need = size * 2;
    while (q.length >= need) createRoom(gameMode, mode, q.splice(0, need));
    if (q.length > 0) {
      const oldest = q[0].queuedAt;
      if (now - oldest >= FILL_AFTER) { createRoom(gameMode, mode, q.splice(0, need)); continue; }
      for (const c of q) {
        send(c.ws, { t: 'queued', mode, inQueue: q.length, need, wait: Math.floor(now - c.queuedAt), fillIn: Math.max(0, Math.ceil(FILL_AFTER - (now - oldest))) });
      }
    }
  }
}

function createRoom(gameMode, mode, clients) {
  const size = MODES[mode];
  // map preference: majority vote among specific choices, otherwise random
  const prefs = clients.map((c) => c.queued.map).filter((m) => MAP_LIST.includes(m));
  const mapId = prefs.length ? prefs[Math.floor(Math.random() * prefs.length)] : anyMap();
  clients.forEach((c) => { c.queued = null; });
  openMatch({ mapId, mode: gameMode, teamSize: size, botLevel: 'normal', roundTime: gameMode === 'arena' ? 90 : 120, roundsToWin: 4 },
    clients.map((c, i) => ({ client: c, name: c.name, team: i % 2 })), true, null);
}

// ───────────────────────────── matches
const LOAD_WAIT = 25000;        // the first round waits this long for players who are still loading
const anyMap = () => MAP_LIST[Math.floor(Math.random() * MAP_LIST.length)];

// cpus: true fills every empty place with bots, a list adds exactly those ({ team, name })
function openMatch(opts, people, cpus, party) {
  const sim = new Sim(opts), mode = `${opts.teamSize}v${opts.teamSize}`;
  const room = { id: 'r' + nextId++, sim, clients: new Set(), waiting: new Set(), waitTold: 0, holdUntil: performance.now() + LOAD_WAIT, mode, party, lastSnap: 0, pingAt: 0, emptyAt: 0 };
  const seats = people.map((q) => [q.client, sim.addPlayer({ id: q.client.id, name: q.name, team: q.team, arena: arenaIndex(q.client) }).id]);
  if (Array.isArray(cpus)) for (const c of cpus) sim.addBot(c.team, opts.botLevel, c.name);
  else if (cpus) for (let t = 0; t < 2; t++) for (let n = [...sim.players.values()].filter((p) => p.team === t).length; n < opts.teamSize; n++) sim.addBot(t, opts.botLevel);
  rooms.add(room);
  for (const [c, pid] of seats) enter(room, c, pid);
  console.log(`[room ${room.id}] ${opts.mode} ${mode} on ${opts.mapId} — ${people.length} human(s)${party ? `, party ${party.code}` : ''}`);
  return room;
}

function enter(room, client, pid) {
  client.room = room; client.pid = pid; client.late = null;
  room.clients.add(client);
  if (room.sim.phase === PHASE.WARMUP) room.waiting.add(client);
  send(client.ws, { t: 'match', id: room.id, you: pid, mode: room.mode, party: room.party?.code || null, full: room.sim.fullState() });
}

function leaveMatch(client, dropped = false) {
  const room = client.room;
  if (!room) return;
  client.room = null;
  // walking out of a ranked match that has begun costs points
  if (!room.party && !room.settled && room.sim.round > 0) { const foes = [...room.clients].some((c) => c !== client && teamOf(room, c) !== teamOf(room, client)); send(client.ws, ranks.message(client.rank, { change: ranks.quit(client.rank, !foes), left: true })); }
  room.sim.replaceWithBot(client.pid);
  room.clients.delete(client); room.waiting.delete(client);
  if (room.clients.size) return;
  if (dropped && room.party) room.emptyAt = performance.now();      // give a refresh the chance to come back
  else closeRoom(room);
}

const teamOf = (room, c) => room.sim.players.get(c.pid)?.team;
// The match is over: arena points for everybody who played it to the end.
function settle(room) {
  if (room.settled) return; room.settled = true;
  const people = [...room.clients].map((client) => { const p = room.sim.players.get(client.pid); return p && { client, rank: client.rank, team: p.team, k: p.kills, d: p.deaths }; }).filter(Boolean);
  const done = ranks.settle(people, room.sim.winner, !room.party);
  for (const { who, change } of done) send(who.client.ws, ranks.message(who.rank, { change }));
}

function closeRoom(room) {
  if (!rooms.delete(room)) return;
  for (const c of room.clients) c.room = null;
  room.clients.clear();
  if (room.party) parties.matchEnded(room.party, room);
  console.log(`[room ${room.id}] closed`);
}

// ───────────────────────────── private rooms
const parties = new Parties({
  send, cleanName, links: linksFor, arena: arenaIndex,
  match: {
    leave: leaveMatch, close: closeRoom,
    start(party, members) {
      const o = party.opts;
      party.room = openMatch({ mapId: o.mapId === 'any' ? anyMap() : o.mapId, mode: o.gameMode, teamSize: o.size, botLevel: o.botLevel, roundTime: o.roundTime, roundsToWin: o.roundsToWin },
        members.map((m) => { m.pid = m.client.id; return { client: m.client, name: m.name, team: m.team }; }), party.cpus, party);
    },
    // Coming back, or arriving late: your own seat first, then a bot's, then an empty one.
    join(party, m) {
      const { room } = party, { sim } = room, own = sim.players.get(m.pid), kept = new Set(party.members.map((q) => q.pid));
      if (own?.isBot) { sim.takeOver(own.id, m.name, false, arenaIndex(m.client)); enter(room, m.client, own.id); return null; }
      const all = [...sim.players.values()], teams = [m.team, 1 - m.team];
      const bot = teams.map((t) => all.find((p) => p.team === t && p.isBot && !kept.has(p.id))).find(Boolean);
      if (bot) { sim.takeOver(bot.id, m.name, true, arenaIndex(m.client)); m.pid = bot.id; m.team = bot.team; } else {
        const t = teams.find((k) => all.filter((p) => p.team === k).length < sim.opts.teamSize);
        if (t === undefined) return 'The match is full. You can join the next one.';
        sim.addPlayer({ id: m.client.id, name: m.name, team: t, arena: arenaIndex(m.client) }); m.pid = m.client.id; m.team = t;
      }
      enter(room, m.client, m.pid);
      return null;
    },
  },
});

// The address friends open. A player on this computer uses `localhost`, which nobody else can reach, so their first room opens a
// tunnel. Everybody else already came in through a public address, and their link simply uses that one.
const publicUrl = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const tunnel = new Tunnel(PORT, () => { if (tunnel.url) console.log(`Online → ${tunnel.url}`); for (const p of parties.all.values()) parties.tell(p); });
setInterval(() => tunnel.idle(parties.all.size > 0), 15000).unref();
function linksFor(client) {
  if (!client.local) return {};
  return publicUrl || tunnel.url ? { web: publicUrl || tunnel.url } : { state: tunnel.state };
}

// ───────────────────────────── sockets
const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });
wss.on('connection', (ws, req) => {
  // disable Nagle buffering so small input/snapshot packets go out immediately
  try { ws._socket.setNoDelay(true); } catch { /* ignore */ }
  const client = { id: 'p' + nextId++, rank: ranks.open(), ws, name: 'Player', room: null, pid: null, member: null, queued: null, queuedAt: 0, rtt: 0, late: null, local: /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(req.headers.host || '') };
  ws.alive = true; ws.on('pong', () => { ws.alive = true; }); ws.on('error', () => {});
  send(ws, { t: 'hello', id: client.id, online: wss.clients.size });
  let budget = 0, second = -1;
  ws.on('message', (data) => {
    const s = Math.floor(performance.now() / 1000); if (s !== second) { second = s; budget = 300; }
    if (--budget < 0) { if (budget < -2000) ws.terminate(); return; }      // a client sends about 61 messages a second
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;
    try { handle(msg); } catch (err) { console.error(`[client ${client.id}] bad ${msg.t.slice(0, 12)} message:`, err.message); ws.close(1008); }
  });
  const handle = (msg) => {
    switch (msg.t) {
      case 'queue': {
        if (client.room) return;
        if (client.member) parties.remove(client.member);
        const mode = Object.hasOwn(MODES, msg.mode) ? msg.mode : '1v1';
        leaveQueue(client);
        client.name = cleanName(msg.name);
        const gameMode = GAME_MODES.includes(msg.gameMode) ? msg.gameMode : 'normal';
        client.queued = { mode, gameMode, map: msg.map };
        client.queuedAt = Date.now() / 1000;
        queues[`${gameMode}:${mode}`].push(client);
        pumpQueues();
        break;
      }
      case 'rank': {      // the browser shows its record, once, before anything else
        if (client.room || client.ranked) return;
        client.ranked = true; client.rank = ranks.open(msg.token); send(ws, ranks.message(client.rank)); if (client.member) parties.tell(client.member.party);
        break;
      }
      case 'cancel': leaveQueue(client); send(ws, { t: 'cancelled' }); break;
      case 'in': if (client.room) client.room.sim.setInput(client.pid, msg); break;
      case 'ready': client.room?.waiting.delete(client); break;
      case 'leave': if (client.room && (!msg.m || msg.m === client.room.id)) { const p = client.member?.party; leaveMatch(client); if (p) parties.tell(p); } break;
      case 'party': if (typeof msg.a === 'string') { leaveQueue(client); parties.handle(client, msg); if (client.local && client.member && !publicUrl && (msg.a === 'create' || msg.a === 'online')) tunnel.open(); } break;
      case 'ping': client.rtt = Math.max(0, Math.min(999, +msg.r || 0)); send(ws, { t: 'pong', c: +msg.c || 0 }); break;
    }
  };
  ws.on('close', () => {
    leaveQueue(client);
    leaveMatch(client, true);
    parties.disconnected(client);
  });
});

// ───────────────────────────── game loop
function runRoom(room, steps, now) {
  const { sim } = room;
  if (!room.clients.size && now > room.emptyAt + 20000) return closeRoom(room);
  if (sim.phase === PHASE.WARMUP && room.waiting.size) {
    if (now > room.holdUntil) room.waiting.clear(); else sim.phaseEnd = sim.time + TIMING.warmup;
  }
  if (room.waiting.size !== room.waitTold) sim.emit({ e: 'wait', n: room.waitTold = room.waiting.size });
  if (now > room.pingAt) { room.pingAt = now + 2000; sim.emit({ e: 'ping', l: Object.fromEntries([...room.clients].map((c) => [c.pid, Math.round(c.rtt)])) }); }
  for (let i = 0; i < steps; i++) sim.step();
  room.lastSnap += steps * DT;
  if (room.lastSnap < SNAP_EVERY * 0.75) return;
  room.lastSnap = 0;
  const snap = encodeSnap(sim.snapshot());
  let text = null;
  for (const c of room.clients) {
    // a slow connection skips old positions instead of queueing them, so it catches up at once; events are kept
    if (c.ws.bufferedAmount > 4096) { if (snap.ev?.length) (c.late ||= []).push(...snap.ev); if (c.ws.bufferedAmount > 1 << 20) c.ws.terminate(); continue; }
    if (c.late) { send(c.ws, { ...snap, ev: [...c.late, ...(snap.ev || [])] }); c.late = null; } else send(c.ws, text ||= JSON.stringify(snap));
  }
  if (sim.phase === PHASE.MATCH_END) {
    settle(room);
    if (room.party) parties.matchEnded(room.party, room);
    if (!room.endAt) room.endAt = now + 30000; else if (now > room.endAt) closeRoom(room);
  }
}
// Ticks leave on an even 60 Hz beat. Windows timers only fire about every 15.6 ms, which would send some updates in pairs, so
// the loop there sleeps for the first part of the wait and polls the rest. Other systems have exact timers, so it just sleeps,
// which leaves a small rented server its processor time.
const TICK = DT * 1000, WIN = process.platform === 'win32';
let next = performance.now() + TICK;
function beat() {
  const now = performance.now();
  if (!rooms.size) { next = now + TICK; setTimeout(beat, 15); return; }
  let steps = 0;
  while (now >= next && steps < 6) { next += TICK; steps++; }
  if (now > next + 100) next = now + TICK;
  if (steps) for (const room of rooms) {
    try { runRoom(room, steps, now); } catch (err) {
      console.error(`[room ${room.id}] crashed:`, err);
      for (const c of room.clients) send(c.ws, { t: 'roomError' });
      closeRoom(room);
    }
  }
  const left = next - performance.now();
  if (!WIN) setTimeout(beat, Math.max(1, Math.ceil(left))); else if (left > 15.2) setTimeout(beat, 1); else setImmediate(beat);
}
// A host usually plays on the same computer: keep the browser from delaying everybody's updates.
try { os.setPriority(os.constants.priority.PRIORITY_ABOVE_NORMAL); } catch { /* not allowed on this system */ }
beat();
setInterval(pumpQueues, 1000);
// drop connections that vanished without closing
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) ws.terminate(); else { ws.alive = false; ws.ping(); } } }, 10000);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nPort ${PORT} is already in use — BREACHPOINT (or another app) is probably already running.`);
    console.error(`  • If it's already running, just open http://localhost:${PORT}`);
    console.error(`  • Or start on another port:  PORT=3001 npm start   (PowerShell: $env:PORT=3001; npm start)\n`);
    process.exit(1);
  }
  throw err;
});
wss.on('error', () => {}); // errors are reported via the http server handler above

server.listen(PORT, () => {
  console.log(`BREACHPOINT running → http://localhost:${PORT}`);
});
