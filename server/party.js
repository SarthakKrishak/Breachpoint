// Private rooms: a code to share, two teams, settings the host controls. The match itself is the one matchmaking uses.
import { randomInt } from 'node:crypto';
import { MAP_LIST } from '../shared/maps.js';
import { BOT_NAMES } from '../shared/constants.js';

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';      // nothing that can be misread
const OUT = 5 * 60000;                                  // who was removed by the host stays out this long
const GRACE = 20000;                                    // a refresh or a short drop keeps your place this long
const MAX_ROOMS = 200, MAX_MISSES = 30;                  // wrong codes one address may try in ten minutes
const ALLOWED = {
  gameMode: ['normal', 'arena'], size: [1, 2, 3, 4, 5], mapId: ['any', ...MAP_LIST], roundTime: [90, 120, 180],
  roundsToWin: [2, 3, 5, 7], botLevel: ['easy', 'normal', 'hard', 'elite'], money: [true, false],
};
const DEFAULTS = { gameMode: 'normal', size: 2, mapId: 'any', roundTime: 120, roundsToWin: 5, botLevel: 'normal', money: true };
const pick = (from, base) => {
  const o = { ...base };
  for (const k of Object.keys(ALLOWED)) if (from && ALLOWED[k].includes(from[k])) o[k] = from[k];
  return o;
};

export class Parties {
  // match = { start(party, members), join(party, member) → error text or null, close(room) }
  constructor({ send, match, links, cleanName, arena, full }) {
    Object.assign(this, { send, match, links, cleanName, arena, full });
    this.all = new Map(); this.misses = new Map(); this.missedAt = Date.now();
    this.nextMember = 1;
    setInterval(() => this.sweep(), 1000).unref();
  }

  handle(client, msg) {
    if (msg.a === 'create') return this.create(client, msg);
    if (msg.a === 'join') return this.join(client, msg);
    const m = client.member;
    if (!m) return;
    const p = m.party, host = p.host === m;
    switch (msg.a) {
      case 'leave': this.remove(m); break;
      case 'name': m.name = this.cleanName(msg.name); this.tell(p); break;
      case 'team': {
        const t = msg.team === 1 ? 1 : 0;
        if (m.team === t || p.room) break;
        if (this.count(p, t) >= p.opts.size && !this.yield(p, t)) this.note(client, 'That team is full.');
        else { m.team = t; this.tell(p); }
        break;
      }
      case 'swap': if (host && !p.room) { for (const q of [...p.members, ...p.cpus]) q.team = 1 - q.team; this.tell(p); } break;
      case 'cpu': if (host && !p.room) { const t = msg.team === 1 ? 1 : msg.team === 0 ? 0 : -1; if (t < 0) { while (this.addCpu(p, 0)); while (this.addCpu(p, 1)); } else this.addCpu(p, t); this.tell(p); } break;
      case 'nocpu': if (host && !p.room) { p.cpus = msg.id === undefined ? [] : p.cpus.filter((c) => c.id !== msg.id); this.tell(p); } break;
      case 'set': if (host && !p.room) this.configure(p, client, msg.opts); break;
      case 'kick': {
        const q = host && p.members.find((x) => x.id === msg.id && x !== m);
        if (q) { for (const k of [q.key, q.client?.rank?.id]) if (k) (p.out ||= new Map()).set(k, Date.now() + OUT); this.remove(q, 'The host removed you from the room.'); }
        break;
      }
      case 'start': if (host) this.start(p, client); break;
      case 'enter': {
        if (!p.room || client.room) break;
        const err = this.match.join(p, m);
        if (err) this.note(client, err);
        this.tell(p);
        break;
      }
    }
  }

  create(client, msg) {
    if (this.all.size >= MAX_ROOMS) return this.gone(client, 'The server is full. Try again later.');
    if (client.member) this.remove(client.member);
    let code;
    do code = Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (this.all.has(code));
    const p = { code, members: [], cpus: [], host: null, opts: pick(msg.opts, DEFAULTS), room: null, seenAt: Date.now() };
    this.all.set(code, p);
    this.add(p, client, msg);
    console.log(`[party ${code}] created`);
  }

  join(client, msg) {
    if (this.misses.get(client.address) > MAX_MISSES) return client.ws.close(1008);
    const code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8), p = this.all.get(code);
    if (!p) {
      const n = (this.misses.get(client.address) || 0) + 1; this.misses.set(client.address, n);
      if (n > MAX_MISSES) return client.ws.close(1008);          // guessing codes
      return this.gone(client, code ? `There is no room ${code}. It may have closed.` : 'Enter a room code.');
    }
    if (client.member?.party === p) return this.tell(p);
    if (client.member) this.remove(client.member);
    const old = p.members.find((m) => m.key && m.key === msg.key);
    if (old) {      // the same browser tab coming back
      const was = old.client;
      if (was) { this.drop(was, true); this.gone(was, 'This room was opened in another tab.'); }
      old.client = client; client.member = old; old.goneAt = 0;
      if (msg.name) old.name = this.cleanName(msg.name);
      return this.tell(p);
    }
    if ([msg.key, client.rank?.id].some((k) => typeof k === 'string' && p.out?.get(k.slice(0, 40)) > Date.now())) return this.gone(client, 'The host removed you from this room. You can come back in a few minutes.');
    if (p.members.length >= p.opts.size * 2) return this.gone(client, 'That room is full.');
    this.add(p, client, msg);
  }

  add(p, client, msg) {
    const people = (t) => p.members.filter((m) => m.team === t).length;
    const team = people(0) <= people(1) ? 0 : 1;
    if (this.count(p, team) >= p.opts.size) this.yield(p, team);
    const m = { id: 'm' + this.nextMember++, key: String(msg.key || '').slice(0, 40), name: this.cleanName(msg.name), team, party: p, client, pid: null, goneAt: 0 };
    client.member = m;
    p.members.push(m);
    p.host ||= m;
    this.tell(p);
  }

  // seats taken in a team, CPUs included
  count(p, team) { return p.members.filter((m) => m.team === team).length + p.cpus.filter((c) => c.team === team).length; }
  addCpu(p, team) {
    if (this.count(p, team) >= p.opts.size) return false;
    const free = BOT_NAMES.filter((n) => !p.cpus.some((c) => c.name === n));
    p.cpus.push({ id: 'c' + this.nextMember++, team, name: free[randomInt(free.length)] });
    return true;
  }
  // a CPU makes room for a person
  yield(p, team) { const i = p.cpus.findLastIndex((c) => c.team === team); if (i < 0) return false; p.cpus.splice(i, 1); return true; }

  configure(p, client, from) {
    const o = pick(from, p.opts);
    if (p.members.length > o.size * 2) return this.note(client, `${p.members.length} players do not fit in ${o.size}v${o.size}.`);
    p.opts = o;
    for (let t = 0; t < 2; t++) while (this.count(p, t) > o.size && this.yield(p, t));
    for (let t = 0; t < 2; t++) for (const m of [...p.members].reverse()) if (m.team === t && this.count(p, t) > o.size) m.team = 1 - t;
    for (let t = 0; t < 2; t++) while (this.count(p, t) > o.size && this.yield(p, t));
    this.tell(p);
  }

  start(p, client) {
    if (p.room) { if (p.room.clients.size) return; this.match.close(p.room); }
    const here = p.members.filter((m) => m.client);
    const someone = (t) => here.some((m) => m.team === t) || p.cpus.some((c) => c.team === t);
    if (!someone(0) || !someone(1)) return this.note(client, 'Both teams need somebody. Invite a friend or add a CPU.');
    if (this.full()) return this.note(client, 'The server is busy with other matches. Try again in a minute.');
    this.match.start(p, here);
    this.tell(p);
  }

  // The match is over or was closed: back to the lobby.
  matchEnded(p, room) {
    if (p.room !== room) return;
    p.room = null;
    for (const m of p.members) m.pid = null;
    this.tell(p);
  }

  // comes: the same person is about to be back on another connection, so the match waits for them
  drop(client, comes = false) { client.member = null; if (client.room) this.match.leave(client, comes); }

  disconnected(client) {
    const m = client.member;
    if (!m) return;
    client.member = null; m.client = null; m.goneAt = Date.now();
    this.tell(m.party);
  }

  remove(m, why) {
    const p = m.party, i = p.members.indexOf(m);
    if (i < 0) return;
    p.members.splice(i, 1);
    if (m.client) { const c = m.client; this.drop(c); m.client = null; if (why) this.gone(c, why); }
    if (!p.members.length) return this.close(p);
    if (p.host === m) p.host = p.members.find((q) => q.client) || p.members[0];
    this.tell(p);
  }

  close(p) {
    this.all.delete(p.code);
    if (p.room) { const r = p.room; p.room = null; this.match.close(r); }
    console.log(`[party ${p.code}] closed`);
  }

  sweep() {
    const now = Date.now();
    if (now - this.missedAt > 600000) { this.missedAt = now; this.misses.clear(); }
    for (const p of this.all.values()) {
      if (p.members.some((m) => m.client)) p.seenAt = now;
      else if (now - p.seenAt > GRACE * 3) { this.close(p); continue; }
      else continue;
      if (!p.host.client && now - p.host.goneAt > GRACE) { p.host = p.members.find((m) => m.client); this.tell(p); }
      if (!p.room) for (const m of [...p.members]) if (!m.client && now - m.goneAt > GRACE) this.remove(m);
      if (!p.room && Math.floor(now / 1000) % 3 === 0) this.tell(p);      // fresh pings
    }
  }

  gone(client, why) { this.send(client.ws, { t: 'partyGone', why }); }
  note(client, text) { this.send(client.ws, { t: 'partyNote', text }); }
  tell(p) {
    if (!this.all.has(p.code)) return;
    const members = p.members.map((m) => ({ id: m.id, name: m.name, team: m.team, on: !!m.client, playing: !!m.client?.room, ping: m.client ? Math.round(m.client.rtt || 0) : 0, ar: m.client ? m.ar = this.arena(m.client) : m.ar || 0 }));
    for (const m of p.members) if (m.client) this.send(m.client.ws, { t: 'party', code: p.code, you: m.id, host: p.host.id, opts: p.opts, members, cpus: p.cpus, running: !!p.room, links: this.links(m.client) });
  }
}
