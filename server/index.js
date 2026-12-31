// BREACHPOINT server: static files + WebSocket matchmaking + authoritative rooms.
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Sim } from '../shared/sim.js';
import { MAPS, MAP_LIST } from '../shared/maps.js';
import { prepare } from '../shared/tactics.js';
import { DT, PHASE, TIMING } from '../shared/constants.js';
import { SnapWriter } from '../shared/protocol.js';
import { Files } from './files.js';
import { Parties } from './party.js';
import { Tunnel } from './tunnel.js';
import { Ranks, rankKey } from './ranks.js';
import { arenaOf } from '../shared/ranks.js';
import { cleanSkins } from '../shared/skins.js';

// Snapshot rate: every simulation tick (60Hz) by default. Lower (e.g. SNAP_HZ=30) to save bandwidth.
const SNAP_EVERY = 1 / Math.max(10, Math.min(60, +process.env.SNAP_HZ || 60)) - 1e-4;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.PORT || 3000;
// What one server takes on. More players would only make it slow for everybody.
const MAX_MATCHES = +process.env.MAX_MATCHES || 24, MAX_SOCKETS = +process.env.MAX_SOCKETS || 300, MAX_PER_ADDRESS = 16;

// ───────────────────────────── http
const files = new Files(ROOT, { clarity: (process.env.CLARITY_ID || '').trim(), google: (process.env.GOOGLE_VERIFY || '').trim(), bing: (process.env.BING_VERIFY || '').trim() }), loopback = (req) => /^(::1$|127\.|::ffff:127\.)/.test(req.socket.remoteAddress || ''),
  isLocal = (req) => loopback(req) && /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(req.headers.host || '');      // somebody at this computer: the name alone can be made up, and what comes through the tunnel has the name of the tunnel
const server = http.createServer((req, res) => {
  const path = (req.url || '/').split('?')[0];
  if (req.method !== 'GET' && req.method !== 'HEAD') return files.end(req, res, 405, 'method not allowed');
  if (path === '/health') return files.end(req, res, 200, 'ok');
  if (path === '/stats') return files.end(req, res, 200, JSON.stringify({ online: wss.clients.size, rooms: rooms.size }), 'application/json');
  files.serve(req, res, isLocal(req) && !process.env.RENDER).catch((err) => { console.error('[http]', err.message); if (!res.headersSent) files.end(req, res, 500, 'server error'); else res.destroy(); });
});
server.maxHeadersCount = 64; server.keepAliveTimeout = 120000;      // longer than the proxy in front of a hosted server keeps a connection

const ranks = new Ranks(rankKey(ROOT));
const arenaIndex = (client) => arenaOf(client.rank.pts), skinsOf = (client) => cleanSkins(client.skins, arenaIndex(client));      // only the finishes this arena includes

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
  if (ws.readyState === 1) ws.send(typeof msg === 'string' || msg instanceof Uint8Array ? msg : JSON.stringify(msg));
}

// busy: how much of the time the match loop spends calculating, averaged over the last seconds
let busy = 0;
const full = () => rooms.size >= MAX_MATCHES || busy > 0.7;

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
  const now = Date.now() / 1000, wait = full();
  for (const [key, q] of Object.entries(queues)) {
    const [gameMode, mode] = key.split(':');
    const size = MODES[mode];
    const need = size * 2;
    while (!wait && q.length >= need) createRoom(gameMode, mode, q.splice(0, need));
    if (q.length > 0) {
      const oldest = q[0].queuedAt;
      if (!wait && now - oldest >= FILL_AFTER) { createRoom(gameMode, mode, q.splice(0, need)); continue; }
      for (const c of q) {
        send(c.ws, { t: 'queued', mode, inQueue: q.length, need, wait: Math.floor(now - c.queuedAt), fillIn: Math.max(0, Math.ceil(FILL_AFTER - (now - oldest))), busy: wait });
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
  const room = { id: 'r' + nextId++, sim, writer: new SnapWriter(), clients: new Set(), waiting: new Set(), waitTold: 0, holdUntil: performance.now() + LOAD_WAIT, mode, party, lastSnap: 0, pingAt: 0, emptyAt: 0 };
  const seats = people.map((q) => [q.client, sim.addPlayer({ id: q.client.id, name: q.name, team: q.team, arena: arenaIndex(q.client), skins: skinsOf(q.client) }).id]);
  if (Array.isArray(cpus)) for (const c of cpus) sim.addBot(c.team, opts.botLevel, c.name);
  else if (cpus) for (let t = 0; t < 2; t++) for (let n = [...sim.players.values()].filter((p) => p.team === t).length; n < opts.teamSize; n++) sim.addBot(t, opts.botLevel);
  rooms.add(room); wake();
  for (const [c, pid] of seats) enter(room, c, pid);
  console.log(`[room ${room.id}] ${opts.mode} ${mode} on ${opts.mapId} — ${people.length} human(s)${party ? `, party ${party.code}` : ''}`);
  return room;
}

function enter(room, client, pid) {
  client.room = room; client.pid = pid; client.late = [];                 // the first update is a complete one
  room.sim.players.get(pid).lag = client.lag;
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
  const people = [...room.clients].map((client) => { const p = room.sim.players.get(client.pid); return p && { client, address: client.address, rank: client.rank, team: p.team, k: p.kills, d: p.deaths }; }).filter(Boolean);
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
  send, cleanName, full, links: linksFor, arena: arenaIndex,
  match: {
    leave: leaveMatch, close: closeRoom,
    start(party, members) {
      const o = party.opts;
      party.room = openMatch({ mapId: o.mapId === 'any' ? anyMap() : o.mapId, mode: o.gameMode, teamSize: o.size, botLevel: o.botLevel, roundTime: o.roundTime, roundsToWin: o.roundsToWin, money: o.money },
        members.map((m) => { m.pid = m.client.id; return { client: m.client, name: m.name, team: m.team }; }), party.cpus, party);
    },
    // Coming back, or arriving late: your own seat first, then a bot's, then an empty one.
    join(party, m) {
      const { room } = party, { sim } = room, own = sim.players.get(m.pid), kept = new Set(party.members.map((q) => q.pid));
      if (own?.isBot) { sim.takeOver(own.id, m.name, false, arenaIndex(m.client), skinsOf(m.client)); enter(room, m.client, own.id); return null; }
      const all = [...sim.players.values()], teams = [m.team, 1 - m.team];
      const bot = teams.map((t) => all.find((p) => p.team === t && p.isBot && !kept.has(p.id))).find(Boolean);
      if (bot) { sim.takeOver(bot.id, m.name, true, arenaIndex(m.client), skinsOf(m.client)); m.pid = bot.id; m.team = bot.team; } else {
        const t = teams.find((k) => all.filter((p) => p.team === k).length < sim.opts.teamSize);
        if (t === undefined) return 'The match is full. You can join the next one.';
        sim.addPlayer({ id: m.client.id, name: m.name, team: t, arena: arenaIndex(m.client), skins: skinsOf(m.client) }); m.pid = m.client.id; m.team = t;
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
// A browser says which site a connection comes from. Only pages of this server and of the game's own address (its files can lie on another
// host, see tools/build_site.mjs) may open one, so no other site can play in a visitor's name.
const hostOf = (u) => { try { return new URL(u).host; } catch { return ''; } };
const ownPage = (req) => { const o = req.headers.origin; if (!o) return true; const h = hostOf(o); return !!h && (h === req.headers.host || h === files.site.host || h === hostOf(publicUrl) || h === hostOf(tunnel.url)); };
// Behind Render or the tunnel every socket has the proxy's address, and Cloudflare, which is in front of both, names the real one. X-Forwarded-For
// is no good for that: whoever connects can write anything into it. Without a name there is nothing to count by.
const addressOf = (req) => (process.env.RENDER || (tunnel.url && loopback(req)) ? req.headers['cf-connecting-ip'] : req.socket.remoteAddress) || '';
const addresses = new Map();
const wss = new WebSocketServer({
  server, maxPayload: 8 * 1024,
  verifyClient: ({ req }, done) => { if (!ownPage(req)) return done(false, 403, 'Forbidden'); if (wss.clients.size >= MAX_SOCKETS || addresses.get(addressOf(req)) >= MAX_PER_ADDRESS) return done(false, 503, 'Server is full'); done(true); },
});
wss.on('connection', (ws, req) => {
  // disable Nagle buffering so small input/snapshot packets go out immediately
  try { ws._socket.setNoDelay(true); } catch { /* ignore */ }
  const id = 'p' + nextId++, address = addressOf(req) || id; addresses.set(address, (addresses.get(address) || 0) + 1);
  const client = { id, address, version: '', rank: ranks.open(), ws, name: 'Player', room: null, pid: null, member: null, queued: null, queuedAt: 0, rtt: 0, lag: 100, trips: [], late: null, skins: null, local: isLocal(req) };
  ws.alive = true; ws.client = client; ws.on('pong', () => { ws.alive = true; }); ws.on('error', () => {});
  send(ws, { t: 'hello', id: client.id, online: wss.clients.size, v: files.v }); probe(client);
  // Movement comes about 60 times a second, everything else now and then. What is more than that is ignored, and a flood ends the connection.
  let moves = 300, words = 40, at = performance.now(), over = 0;
  ws.on('message', (data) => {
    const now = performance.now(), dt = (now - at) / 1000; at = now; moves = Math.min(400, moves + dt * 150); words = Math.min(40, words + dt * 8);
    let msg = null;
    if (moves >= 1) try { msg = JSON.parse(data); } catch { /* not a message */ }
    moves--; if (msg?.t !== 'in') words--;
    if (moves < 0 || words < 0) { moves = Math.max(0, moves); words = Math.max(0, words); if (++over > 1500) ws.terminate(); return; }
    if (!msg || typeof msg.t !== 'string') return;
    try { handle(msg); } catch (err) { console.error(`[client ${client.id}] bad ${msg.t.slice(0, 12)} message:`, err.message); ws.close(1008); }
  });
  const handle = (msg) => {
    switch (msg.t) {
      case 'queue': {
        if (client.room || !current(client)) return;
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
        client.ranked = true; client.version = msg.v; client.rank = ranks.open(msg.token); send(ws, ranks.message(client.rank)); if (client.member) parties.tell(client.member.party);
        break;
      }
      case 'skins': client.skins = cleanSkins(msg.s, 99); break;      // counts from the next match on
      case 'buy': client.room?.sim.buy(client.pid, msg.i, msg.n === -1); break;
      case 'cancel': leaveQueue(client); send(ws, { t: 'cancelled' }); break;
      case 'in': if (client.room) client.room.sim.setInput(client.pid, msg); break;
      case 'ready': client.room?.waiting.delete(client); break;
      case 'leave': if (client.room && (!msg.m || msg.m === client.room.id)) { const p = client.member?.party; leaveMatch(client); if (p) parties.tell(p); } break;
      case 'party': if (typeof msg.a === 'string' && current(client)) { leaveQueue(client); parties.handle(client, msg); if (client.local && client.member && !publicUrl && (msg.a === 'create' || msg.a === 'online')) tunnel.open(); } break;
      case 'po': {      // the answer to a probe
        if (msg.n !== client.probe || !client.probeAt) return;
        const L = client.trips; L.push(performance.now() - client.probeAt); client.probeAt = 0; if (L.length > 6) L.shift();
        client.rtt = Math.min(999, Math.min(...L)); client.lag = Math.max(...L);      // the best one is the connection, the worst one what shots have to allow for
        const p = client.room?.sim.players.get(client.pid); if (p) p.lag = client.lag;
        break;
      }
    }
  };
  ws.on('close', () => {
    const n = addresses.get(address) - 1; if (n > 0) addresses.set(address, n); else addresses.delete(address);
    leaveQueue(client);
    leaveMatch(client, true);
    parties.disconnected(client);
  });
});

// The server measures the connection itself, so nobody can claim a slow one to have shots counted further back in time.
let probes = 0;
function probe(c) { if (c.probeAt) return; c.probe = ++probes; c.probeAt = performance.now(); send(c.ws, { t: 'pg', n: c.probe, r: Math.round(c.rtt) }); }
let round = 0; setInterval(() => { round++; for (const { client: c } of wss.clients) { if (!c) continue; if (c.probeAt && performance.now() - c.probeAt > 4000) { c.probeAt = 0; c.lag = c.rtt; } if (c.room || c.member || round % 4 === 0) probe(c); } }, 1000);
// A page from before an update speaks the old language. The tools have no page and read the version from the greeting.
function current(c) { if (c.version === files.v) return true; send(c.ws, { t: 'partyGone', why: 'Breachpoint was updated. Reload the page to play online.', stale: true }); return false; }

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
  const snap = sim.snapshot(); room.writer.next(snap);
  for (const c of room.clients) {
    // a slow connection skips old positions instead of queueing them, so it catches up at once; events are kept
    if (c.ws.bufferedAmount > 1500) { c.late ||= []; if (snap.ev.length) c.late.push(...snap.ev); if (c.late.length > 5000) c.ws.terminate(); continue; }
    send(c.ws, room.writer.message(teamOf(room, c), c.late)); c.late = null;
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
let next = 0, awake = false;
function wake() { if (awake) return; awake = true; next = performance.now() + TICK; setImmediate(beat); }      // without a match the loop stands still
function beat() {
  const now = performance.now();
  if (!rooms.size) { awake = false; busy = 0; return; }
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
  const end = performance.now(), left = next - end; if (steps) busy += ((end - now) / (steps * TICK) - busy) * 0.01;
  if (!WIN) setTimeout(beat, Math.max(1, Math.ceil(left))); else if (left > 15.2) setTimeout(beat, 1); else setImmediate(beat);
}
// A host usually plays on the same computer: keep the browser from delaying everybody's updates.
try { os.setPriority(os.constants.priority.PRIORITY_ABOVE_NORMAL); } catch { /* not allowed on this system */ }
setInterval(pumpQueues, 1000);
// how many people are here, for those who are in the menu
let told = 0; setInterval(() => { const n = wss.clients.size; if (n === told) return; told = n; const s = JSON.stringify({ t: 'online', online: n }); for (const ws of wss.clients) if (ws.client && !ws.client.room) send(ws, s); }, 10000);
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
// a new version is taking over: say goodbye properly, so that browsers reconnect at once
process.on('SIGTERM', () => { for (const ws of wss.clients) ws.close(1012); server.close(); setTimeout(() => process.exit(0), 400); });

// Everything slow about a map happens once, before anybody can join: what bots know about it, the grid they walk on, and a few seconds of
// play, after which the code runs at full speed. A small rented server would otherwise stand still for a moment when a match begins.
async function warmUp() {
  for (const map of Object.values(MAPS)) {
    if (!await prepare(map)) console.warn(`[maps] shared/intel/${map.id}.js does not fit the map. Run: node tools/study.mjs`);
    for (const mode of GAME_MODES) { const sim = new Sim({ mapId: map.id, mode, teamSize: 5, botLevel: 'normal' }), w = new SnapWriter(); for (let i = 0; i < 10; i++) sim.addBot(i % 2, 'normal'); for (let i = 0; i < 40; i++) { sim.step(); w.next(sim.snapshot()); w.message(0, null); w.message(1, null); } await new Promise((r) => setImmediate(r)); }
  }
}
await warmUp();
server.listen(PORT, () => {
  console.log(`BREACHPOINT running → http://localhost:${PORT}`); if (process.env.RENDER) files.warm(() => rooms.size > 0);
});
