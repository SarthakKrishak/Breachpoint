// Arena points without a database. The server signs a small record and the player's browser keeps it; nobody can change the points
// without the key. While the server runs it also remembers the newest record of everybody, so an older copy is worth nothing.
import fs from 'node:fs';
import path from 'node:path';
import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { arenaOf, matchPoints } from '../shared/ranks.js';

// RANK_SECRET is the proper way. Without it a hosted server falls back to its service id, which at least stays the same between restarts.
export function rankKey(root, env = process.env) {
  if (env.RANK_SECRET) return createHash('sha256').update(env.RANK_SECRET).digest();
  if (env.RENDER) { console.warn('[ranks] Set RANK_SECRET to a long random text, so that nobody can forge arena points.'); return createHash('sha256').update('breachpoint ' + (env.RENDER_SERVICE_ID || 'render')).digest(); }
  const file = path.join(root, '.rank-secret');
  try { return createHash('sha256').update(fs.readFileSync(file, 'utf8')).digest(); } catch { /* first start */ }
  const s = randomBytes(32).toString('hex');
  try { fs.writeFileSync(file, s, { mode: 0o600 }); } catch { console.warn('[ranks] The key could not be saved, so arena points will be lost when the server stops.'); }
  return createHash('sha256').update(s).digest();
}

const pair = (a, b) => (a < b ? a + ',' + b : b + ',' + a);
const MAX = 50000, RECORD = /^([a-f0-9]{16})\.(\d{1,6})\.(\d{1,6})\.(\d{1,6})\.([A-Za-z0-9_-]{27})$/;

export class Ranks {
  constructor(key) { this.key = key; this.seen = new Map(); this.met = new Map(); this.day = 0; }
  sign(text) { return createHmac('sha256', this.key).update(text).digest('base64url').slice(0, 27); }
  token(r) { const t = `${r.id}.${r.pts}.${r.n}.${r.w}`; return `${t}.${this.sign(t)}`; }

  // The record in a token, or a fresh one if the token is missing, damaged or signed with another key.
  open(token) {
    const m = typeof token === 'string' && token.length < 100 ? RECORD.exec(token) : null;
    if (m) {
      const a = Buffer.from(m[5]), b = Buffer.from(this.sign(token.slice(0, token.lastIndexOf('.'))));
      if (a.length === b.length && timingSafeEqual(a, b)) {
        const known = this.seen.get(m[1]), r = { id: m[1], pts: +m[2], n: +m[3], w: +m[4] };
        return known && known.n >= r.n ? known : this.keep(r);
      }
    }
    return { id: randomBytes(8).toString('hex'), pts: 0, n: 0, w: 0 };
  }
  keep(r) {
    this.seen.delete(r.id); this.seen.set(r.id, r);
    if (this.seen.size > MAX) this.seen.delete(this.seen.keys().next().value);
    return r;
  }
  message(r, more) { return { t: 'rank', token: this.token(r), pts: r.pts, n: r.n, w: r.w, ...more }; }

  add(r, d, win) {
    const before = r.pts;
    r.pts = Math.max(0, r.pts + d); r.n++; if (win) r.w++;
    this.keep(r);
    return { before, d: r.pts - before, up: arenaOf(r.pts) > arenaOf(before), down: arenaOf(r.pts) < arenaOf(before) };
  }

  // How many matches this person has already played today against the opponent they met most often. Without a limit two friends (or one
  // person in two browsers) could hand each other as many points as they like. A fresh record does not help, because connections count
  // too, but only half: a whole school can share one address.
  again(p, foes) {
    const day = Math.floor(Date.now() / 86400000); if (day !== this.day || this.met.size > MAX) { this.day = day; this.met.clear(); }
    return Math.max(0, ...foes.map((q) => Math.max(this.met.get(pair(p.rank.id, q.rank.id)) || 0, (this.met.get(pair(p.address, q.address)) || 0) >> 1)));
  }

  // people: [{ rank, team, k, d, address }] of everybody real who is still there. Counts when there was somebody to beat: a real opponent, or a
  // ranked match that the server filled with bots (for half the points). → [{ who, change }]
  settle(people, winner, ranked) {
    const ids = new Map(), out = [];
    for (const p of people) if (!ids.has(p.rank.id)) ids.set(p.rank.id, p);      // the same record twice in one match counts once
    const all = [...ids.values()], pairs = new Set(), start = new Map(all.map((p) => [p, p.rank.pts])), mean = (l) => l.reduce((s, p) => s + start.get(p), 0) / l.length;
    for (const p of all) {
      const foes = all.filter((q) => q.team !== p.team), win = p.team === winner, again = this.again(p, foes);
      for (const q of foes) { pairs.add(pair(p.rank.id, q.rank.id)); if (p.address) pairs.add(pair(p.address, q.address)); }
      if (!foes.length && !ranked) continue;
      const pts = matchPoints({ win, draw: winner < 0, k: p.k, d: p.d, bots: !foes.length, diff: foes.length ? mean(foes) - start.get(p) : 0, again });
      out.push({ who: p, change: { ...this.add(p.rank, pts, win), again: again >= 5 } });
    }
    for (const k of pairs) this.met.set(k, (this.met.get(k) || 0) + 1);
    return out;
  }
  quit(rank, bots) { return this.add(rank, matchPoints({ left: true, bots }), false); }
}
