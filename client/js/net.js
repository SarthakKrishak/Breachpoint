// Connections: LocalConnection runs the simulation in this page (bots), WsConnection talks to the server.
import { Sim } from '/shared/sim.js';
import { decodeSnap } from '/shared/protocol.js';

export class LocalConnection {
  constructor(opts, name, arena = null) {
    this.local = true; this.rtt = 0; this.paused = true; this.onMessage = () => {}; this.sim = new Sim(opts); const side = opts.side === 'rand' ? (Math.random() < 0.5 ? 'atk' : 'def') : opts.side || 'atk', team = side === 'atk' ? 0 : 1;
    this.sim.addPlayer({ id: 'me', name, team, arena }); if (opts.mode === 'training') { for (let i = 0; i < opts.targets; i++) this.sim.addBot(1 - team, opts.botLevel); return; } for (let t = 0; t < 2; t++) for (let i = opts.teamSize - (t === team ? 1 : 0); i > 0; i--) this.sim.addBot(t, opts.botLevel);
  }
  start() { this.paused = false; this.onMessage({ t: 'match', you: 'me', mode: 'bots', full: this.sim.fullState() }); }
  send(msg) { if (msg.t === 'in') this.sim.setInput('me', msg); }
  tick(dt) { if (!this.paused && this.sim.update(dt) > 0) this.onMessage(this.sim.snapshot()); }
  close() { this.paused = true; }
}

export class WsConnection {
  constructor() { this.local = false; this.ws = null; this.onMessage = () => {}; this.onStatus = () => {}; this.onRoom = this.onMatch = this.onDrop = this.onRank = this.onOpen = () => {}; this.matchId = null; this.rtt = 0; this.pings = []; }      // rtt: the best of the last answers, because a busy frame makes single ones look slow
  connect() {
    if (this.ws && this.ws.readyState < 2) return this.ready; const w = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`); this.ready = new Promise((res, rej) => { w.onopen = () => { this.onOpen(); res(); }; w.onerror = () => rej(new Error('connection failed')); });
    w.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m.t === 'S') return this.onMessage(decodeSnap(m)); if (m.t === 'hello') return this.onStatus({ online: m.online }); if (m.t === 'pong') { const p = this.pings; p.push(performance.now() - m.c); if (p.length > 6) p.shift(); this.rtt = Math.min(...p); return; } if (m.t === 'match') return this.onMatch(m); if (m.t === 'rank') return this.onRank(m); if (m.t.startsWith('party')) return this.onRoom(m); this.onMessage(m); };
    w.onclose = () => { this.onStatus({ closed: true }); this.matchId = null; this.onMessage({ t: 'disconnected' }); this.onDrop(); }; clearInterval(this.pinger); this.pinger = setInterval(() => this.send({ t: 'ping', c: performance.now(), r: Math.round(this.rtt) }), 1000); this.rtt = 0; this.pings = []; return this.ready;
  }
  send(msg) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg)); }
  tick() {}
  // names the match, because the server may already have put this player into the next one
  close() { if (this.matchId) this.send({ t: 'leave', m: this.matchId }); this.matchId = null; }
}
