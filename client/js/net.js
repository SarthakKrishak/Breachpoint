// Connections: LocalConnection runs the simulation in this page (bots), WsConnection talks to the server.
import { Sim } from '/shared/sim.js';
import { MAPS } from '/shared/maps.js';
import { prepare } from '/shared/tactics.js';
import { SnapReader, InputWriter } from '/shared/protocol.js';

const meta = (n) => document.querySelector(`meta[name="${n}"]`)?.content || '';
const VERSION = meta('version'), SERVER = meta('server') || location.origin;      // the code this page was loaded with, and where matches run: the page can come from another host (tools/build_site.mjs)

export class LocalConnection {
  constructor(opts, name, arena = null, skins = null) {
    this.local = true; this.rtt = 0; this.paused = true; this.onMessage = () => {}; prepare(MAPS[opts.mapId]); this.sim = new Sim(opts); this.sim.trust = true; const side = opts.side === 'rand' ? (Math.random() < 0.5 ? 'atk' : 'def') : opts.side || 'atk', team = side === 'atk' ? 0 : 1;
    this.sim.addPlayer({ id: 'me', name, team, arena, skins }); if (opts.mode === 'training') { for (let i = 0; i < opts.targets; i++) this.sim.addBot(1 - team, opts.botLevel); return; } for (let t = 0; t < 2; t++) for (let i = opts.teamSize - (t === team ? 1 : 0); i > 0; i--) this.sim.addBot(t, opts.botLevel);
  }
  start() { this.paused = false; this.onMessage({ t: 'match', you: 'me', mode: 'bots', full: this.sim.fullState() }); }
  send(msg) { if (msg.t === 'in') this.sim.setInput('me', msg); else if (msg.t === 'buy') this.sim.buy('me', msg.i, msg.n === -1); }
  tick(dt) { if (!this.paused && this.sim.update(dt) > 0) this.onMessage(this.sim.snapshot()); }
  close() { this.paused = true; }
}

export class WsConnection {
  constructor() { this.local = false; this.ws = null; this.onMessage = () => {}; this.onStatus = () => {}; this.onRoom = this.onMatch = this.onDrop = this.onRank = this.onOpen = () => {}; this.matchId = null; this.rtt = 0; }      // rtt: measured by the server
  connect() {
    if (this.ws && this.ws.readyState < 2) return this.ready; let open = false; const w = this.ws = new WebSocket(SERVER.replace(/^http/, 'ws')), slow = setTimeout(() => w.close(), 40000); this.ready = new Promise((res, rej) => { w.binaryType = 'arraybuffer'; w.onopen = () => { open = true; clearTimeout(slow); this.onOpen(); res(); }; w.onerror = () => { clearTimeout(slow); rej(new Error('connection failed')); }; });
    w.onmessage = (e) => {
      if (typeof e.data !== 'string') { const s = this.reader?.read(e.data); if (s) this.onMessage(s); return; }
      let m; try { m = JSON.parse(e.data); } catch { return; } if (m.t === 'pg') { this.rtt = m.r; this.send({ t: 'po', n: m.n }); return; } if (m.t === 'hello' || m.t === 'online') return this.onStatus({ online: m.online }); if (m.t === 'match') { this.reader = new SnapReader(); this.writer = new InputWriter(); return this.onMatch(m); } if (m.t === 'rank') return this.onRank(m); if (m.t.startsWith('party')) return this.onRoom(m); this.onMessage(m);
    };
    w.onclose = () => { if (!open || this.ws !== w) return; this.onStatus({ closed: true }); this.matchId = null; this.onMessage({ t: 'disconnected' }); this.onDrop(); }; this.rtt = 0; return this.ready;
  }
  get live() { return this.ws?.readyState === 1; }
  // A free server sleeps while nobody plays, and the first call wakes it, which takes up to a minute. So keep calling, as long as go() says so.
  async reach(go, ms = 150000) { for (const end = performance.now() + ms; ;) { try { await this.connect(); return true; } catch { if (!go() || !navigator.onLine || performance.now() > end) return false; await new Promise((r) => setTimeout(r, 2000)); } } }
  // Every open connection keeps the server awake. This ends it without anybody taking it for a lost one.
  rest() { const w = this.ws; if (!w) return; this.ws = this.matchId = null; w.close(); this.onStatus(null); }
  send(msg) { if (this.ws?.readyState !== 1) return; if (msg.t !== 'in') return this.ws.send(JSON.stringify(msg.t === 'rank' ? { ...msg, v: VERSION } : msg)); const t = this.writer.message(msg, performance.now() / 1000); if (t) this.ws.send(t); }
  tick() {}
  // names the match, because the server may already have put this player into the next one
  close() { if (this.matchId) this.send({ t: 'leave', m: this.matchId }); this.matchId = null; }
}
