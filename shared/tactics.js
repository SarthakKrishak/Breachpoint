// What bots know about a map, and how a side plays a round together. shared/bot.js does the walking, looking and shooting.
import { NADES, DT } from './constants.js';
import { eyePos } from './movement.js';
import { nadeLaunch, stepNade } from './nade.js';

const rand = Math.random, yawTo = (dx, dz) => Math.atan2(-dx, -dz), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const LEAN = 0.42, EYE = 1.55, LOW = 0.62;
const len = (p, a = 0, b = p.length - 1) => { let L = 0; for (let i = a + 1; i <= b; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; };

// ───────────────────────── map study: ways into the sites, corners, places to hold. It takes a computer about half a second per map, so the results
// are made in advance (tools/study.mjs → shared/intel/<map>.js) and a match only reads them. Without a fitting file it is worked out
// during the first match, in small pieces.
const BOOK = new Map(), STUDY = 1;      // raise STUDY when the study below changes
// a fingerprint of everything the study looks at, so notes about an older map are never used
export function mark(map) { let h = 2166136261; const s = JSON.stringify([STUDY, map.bounds, map.boxes.map((b) => [b.min, b.max]), map.softWalls.map((w) => [w.kind, w.axis, w.min, w.max]), map.sites, map.spawns]); for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); }
export function notes(map, book) { const round = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v), slim = (w) => { const { path, ...o } = w; return w.routes ? o : w; }, site = (s) => ({ ...s, ways: s.ways.map(slim) }); return JSON.stringify({ mark: mark(map), A: site(book.A), B: site(book.B), angles: book.angles }, (k, v) => round(v)); }
// true if the notes belong to this map
export function provide(map, n) { if (!n || n.mark !== mark(map)) return false; if (BOOK.get(map.id)?.ready) return true; for (const k of ['A', 'B']) for (const w of n[k].ways) w.path = w.routes[0]; BOOK.set(map.id, { ready: true, A: n.A, B: n.B, angles: n.angles, job: null, sim: null }); return true; }
export const forget = (id) => BOOK.delete(id), known = (id) => !!BOOK.get(id)?.ready;
export const prepare = async (map) => known(map.id) || import(`./intel/${map.id}.js`).then((m) => provide(map, m.default), () => false);
export function intel(sim) {
  let b = BOOK.get(sim.map.id); if (!b) BOOK.set(sim.map.id, b = { ready: false, A: null, B: null, angles: [], job: null, sim: null });
  if (!b.ready && (!b.job || (b.sim !== sim && Date.now() - (b.at || 0) > 2000))) { b.job = study(sim, b); b.sim = sim; }      // the match that began it may be over
  return b;
}
export function think(sim) { const b = intel(sim); if (b.ready || b.sim !== sim) return; b.at = Date.now(); if (b.job.next().done) { b.ready = true; b.job = b.sim = null; } }
export function learn(sim) { const b = intel(sim); while (!b.ready) { b.sim = sim; if (b.job.next().done) { b.ready = true; b.job = b.sim = null; } } return b; }      // all at once (tools and tests)

function* study(sim, book) {
  const { nav, world, map } = sim, [x0, z0, x1, z1] = map.bounds, out = { angles: [] };
  // corners: free places beside something that hides a person. This is where people look when they come into a room
  for (let r = 1; r < nav.h - 1; r += 1) {
    if (r % 12 === 0) yield;
    for (let c = 1; c < nav.w - 1; c++) {
      if (nav.state[r * nav.w + c]) continue; let n = 0; for (const [a, b] of [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [-2, 2], [2, -2], [-2, -2]]) { const C = c + a, R = r + b; if (C < 0 || R < 0 || C >= nav.w || R >= nav.h || nav.state[R * nav.w + C] === 1) n++; }
      if (n < 2 || n > 5) continue; const [x, z] = nav.center(c, r); if (!out.angles.some((q) => Math.abs(q[0] - x) < 2.6 && Math.abs(q[1] - z) < 2.6)) out.angles.push([x, z]);
    }
  }
  const free = (za, zb) => { for (let i = 0; i < 30; i++) { const x = x0 + (0.04 + rand() * 0.92) * (x1 - x0), z = za + rand() * (zb - za); if (nav.isFree(x, z)) return [x, z]; } return null; };
  for (const k of ['A', 'B']) {
    const s = map.sites[k], [cx, cz] = sim.siteCenter(k), at = map.spawns.atk[0], df = map.spawns.def[0], other = sim.siteCenter(k === 'A' ? 'B' : 'A');
    const probe = [[cx, cz], [s.min[0] + 1.5, s.min[1] + 1.5], [s.max[0] - 1.5, s.min[1] + 1.5], [s.min[0] + 1.5, s.max[1] - 1.5], [s.max[0] - 1.5, s.max[1] - 1.5]];
    const inside = (x, z, m = 0) => x > s.min[0] - m && x < s.max[0] + m && z > s.min[1] - m && z < s.max[1] + m;
    // different ways in: from the start and from all over that half of the map. Two ways count as one when they arrive at the same corner
    const waysFrom = function* (home, starts) {
      const W = [], shut = []; let lost = 0;
      // first the way from home, then again and again with the entrances already known closed off; then from other places
      for (const q of [home, home, home, home, home, ...starts]) {
        yield; if (!q || (q === home && lost)) continue; const was = [];
        if (q === home) for (const [x, z] of shut) { const [c, r] = nav.cellOf(x, z); for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) { const n = (r + j) * nav.w + c + i; if (c + i >= 0 && r + j >= 0 && c + i < nav.w && r + j < nav.h && nav.state[n] !== 1) { was.push(n, nav.state[n]); nav.state[n] = 1; } } }
        const p = nav.findPath(q[0], q[1], cx, cz); for (let i = 0; i < was.length; i += 2) nav.state[was[i]] = was[i + 1]; if (!p || p.length < 12) { if (q === home) lost = 1; continue; }
        let e = p.findIndex(([x, z]) => inside(x, z, 1)); if (e < 6) continue; const entry = p[e]; shut.push(entry); if (W.some((w) => Math.hypot(w.entry[0] - entry[0], w.entry[1] - entry[1]) < 4.5)) continue;
        // walk back out until nothing of the site is in view: the last corner before it, where a team gathers
        let i = e, d = 0; while (i > 1 && d < 24) { const [x, z] = p[i]; if (d > 3.5 && !probe.some(([a, b]) => world.los(x, 1.4, z, a, 1.4, b))) break; i--; d += Math.hypot(p[i][0] - p[i + 1][0], p[i][1] - p[i + 1][1]); }
        const stage = p[i]; if (Math.hypot(stage[0] - home[0], stage[1] - home[1]) < 9) continue;
        if (W.some((w) => Math.hypot(w.stage[0] - stage[0], w.stage[1] - stage[1]) < 5)) continue;
        yield; const way = nav.findPath(home[0], home[1], stage[0], stage[1]); if (!way) continue;
        const deep = p[Math.min(p.length - 1, e + 4)]; W.push({ entry, stage, deep, last: p.slice(i, e + 1), path: way, len: len(way), id: W.length });
      }
      W.sort((a, b) => a.len - b.len); const best = W[0]?.len || 0; return W.filter((w, i) => i < 4 && w.len < best * 1.9 + 10).map((w, i) => ({ ...w, id: i }));
    };
    // other streets to the same corner: what is already used costs more, so the search goes round it
    const roads = function* (home, W) {
      for (const w of W) {
        w.routes = [w.path]; const cost = new Float32Array(nav.w * nav.h).fill(1);
        for (let t = 0; t < 4 && w.routes.length < 3; t++) {
          const last = w.routes[t] || w.tried; for (let i = 10; i < last.length - 8; i += 2) { const [c, r] = nav.cellOf(...last[i]); for (let a = -8; a <= 8; a++) for (let b = -8; b <= 8; b++) if (a * a + b * b < 66 && c + a >= 0 && r + b >= 0 && c + a < nav.w && r + b < nav.h) cost[(r + b) * nav.w + c + a] = Math.min(6, cost[(r + b) * nav.w + c + a] + 0.12); }
          yield; const p = nav.findPath(home[0], home[1], w.stage[0], w.stage[1], 120000, cost); if (!p) break; w.tried = p; if (len(p) > w.len * 1.7 + 14) continue;
          let far = 0; for (let i = 0; i < p.length; i += 4) if (!w.routes.some((q) => q.some((c, j) => j % 4 === 0 && Math.abs(c[0] - p[i][0]) + Math.abs(c[1] - p[i][1]) < 7))) far++; if (far * 2 > 14) w.routes.push(p);      // at least 14 m of it are new ground
        }
        delete w.tried;
      }
    };
    const many = (home, za, zb, n) => [home, ...Array.from({ length: n }, () => free(za, zb))];
    const ways = yield* waysFrom(at, many(at, Math.min(at[1], cz), Math.max(at[1], cz) + 6, 11)), back = yield* waysFrom(df, [...many(df, Math.min(df[1], cz) - 6, Math.max(df[1], cz), 8), other]);
    yield* roads(at, ways);
    // places that watch a way in. lean: seen only when leaning out to that side (1 = right), so nobody stands in the open
    const spots = function* (list, near, far, want) {
      const S = []; if (!list.length) return S; const lines = list.map((w) => [...w.path.slice(-10), ...w.last]);
      for (let i = 0; i < 420 && S.length < 60; i++) {
        if (i % 5 === 4) yield; const q = rand() < 0.45 ? out.angles[rand() * out.angles.length | 0] : [s.min[0] - far + rand() * (s.max[0] - s.min[0] + 2 * far), s.min[1] - far + rand() * (s.max[1] - s.min[1] + 2 * far)]; const [x, z] = q || [cx, cz];
        if (!inside(x, z, far) || !nav.isFree(x, z)) continue; const w = i % lines.length, L = lines[w]; let hit = null;
        for (let j = 0; j < L.length && !hit; j += 2) {
          const [a, b] = L[j], d = Math.hypot(a - x, b - z); if (d > 30 || d < near) continue; const yaw = yawTo(a - x, b - z), rx = Math.cos(yaw), rz = -Math.sin(yaw);
          if (world.los(x, EYE, z, a, 1.3, b)) hit = { lean: 0, yaw, d }; else for (const side of [1, -1]) if (world.los(x + rx * side * LEAN, EYE - 0.08, z + rz * side * LEAN, a, 1.3, b) && world.los(x, EYE, z, x + rx * side * (LEAN + 0.12), EYE, z + rz * side * (LEAN + 0.12))) { hit = { lean: side, yaw, d }; break; }
          if (hit) hit.low = !world.los(x, LOW, z, a, 1.3, b);
        }
        if (!hit || !want(x, z)) continue; S.push({ x, z, way: w, ...hit, v: Math.min(hit.d, 15) + (hit.lean ? 6 : 0) + (hit.low ? 4 : 0) + (inside(x, z, 3) ? 3 : 0) });
      }
      S.sort((a, b) => b.v - a.v); const K = []; for (const q of S) if (!K.some((r) => Math.hypot(r.x - q.x, r.z - q.z) < 2) && K.filter((r) => r.way === q.way).length < 7) K.push(q); return K;
    };
    const hold = yield* spots(ways, 5, 7, () => true), after = yield* spots(back, 5, 10, (x, z) => { const d = Math.hypot(x - cx, z - cz); return d > 3.5 && d < 17 && (world.los(x, EYE, z, cx, 0.9, cz) || d < 9); });
    // where to plant: a corner of the site the other side sees from few places
    const eyes = [...back, ...ways].flatMap((w) => [w.entry, w.stage, w.last[w.last.length >> 1]]), plant = [];
    for (let i = 0; i < 24; i++) { const x = s.min[0] + 0.6 + rand() * (s.max[0] - s.min[0] - 1.2), z = s.min[1] + 0.6 + rand() * (s.max[1] - s.min[1] - 1.2); if (nav.isFree(x, z)) plant.push([x, z, eyes.reduce((n, e) => n + (world.los(e[0], EYE, e[1], x, 1, z) ? 1 : 0), 0)]); }
    plant.sort((a, b) => a[2] - b[2]); out[k] = { ways, back, hold, after, plant: plant.slice(0, 6) }; yield;
  }
  Object.assign(book, out);
}

// ───────────────────────── a throw that lands where it should: tries a few arcs and speeds and follows each one to its end
export function lineup(sim, p, type, x, z, tol = 2.2) {
  const eye = eyePos(sim.world, p), dx = x - eye[0], dz = z - eye[2], d = Math.hypot(dx, dz), g = NADES.gravity, top = NADES.throwSpeed; if (d < 3) return null; let best = null;
  for (const a of [0.32, 0.6, 0.9, 1.15, 0.12]) {
    let v = Math.sqrt(d * g / Math.sin(2 * a)) * 0.94; if (v > top * 1.04) continue; v = Math.max(5, Math.min(top, v));
    for (let i = 0; i < 2; i++) {
      const f = [dx / d * Math.cos(a), Math.sin(a), dz / d * Math.cos(a)], n = nadeLaunch(sim.world, eye, 0, 0, [0, 0], f, v), end = Math.min(3.4, NADES[type].fuse); let t = 0, down = 0;
      while (t < end) { stepNade(sim.world, n, DT * 2); t += DT * 2; if (n.down && !down) { down = t; if (type === 'fire') break; } if (Math.abs(n.vx) + Math.abs(n.vz) < 0.25 && Math.abs(n.vy) < 0.3) break; }
      const off = Math.hypot(n.x - x, n.z - z), got = Math.hypot(n.x - eye[0], n.z - eye[2]); if (n.y < 1.4 && off < tol && (!best || off < best.off)) best = { f, v, off, t: down || t, yaw: yawTo(dx, dz), pitch: a };
      if (off < tol * 0.6 || got < 1) break; v = Math.max(5, Math.min(top, v * Math.sqrt(d / got)));
    }
    if (best && best.off < tol * 0.6) break;
  }
  return best;
}

// ───────────────────────── the attack. One plan per round for the whole side:
//   rush    everybody runs in by the shortest way (the exception, more often on easy)
//   default groups take different ways, stop half way and listen, then gather at the last corners and go in together behind grenades
//   split   like default, but the two halves come from two sides at the same moment
//   fake    one or two make noise at the other site first
export class Attack {
  constructor(sim, L) {
    this.sim = sim; this.L = L; this.round = sim.round; this.site = sim.attackSite; const r = rand();
    this.kind = r < L.rush ? 'rush' : r < L.rush + 0.14 * L.team ? 'fake' : r < L.rush + 0.14 * L.team + 0.34 ? 'split' : 'default';
    this.t0 = (sim.phase === 'prep' ? sim.phaseEnd : sim.time); const k = this.k = Math.max(0.55, Math.min(1.25, sim.opts.roundTime / 120));
    this.lookUntil = this.t0 + (15 + rand() * 11) * k * (0.5 + L.team * 0.5); this.goBy = this.t0 + (36 + rand() * 24) * k * (0.55 + L.team * 0.45); this.goAt = 0; this.ready = new Map(); this.jobs = new Map(); this.used = new Set(); this.next = 0; this.moved = 0; this.crew = new Map();
  }
  men() { return [...this.sim.players.values()].filter((q) => q.alive && this.sim.sideOf(q) === 'atk'); }
  // who goes where. idx = place in the team
  assign() {
    const I = intel(this.sim); if (!I.ready) return; const W = I[this.site].ways; this.crew.clear(); this.ready.clear(); if (!W.length) return;
    const men = this.men().sort((a, b) => (a.id < b.id ? -1 : 1)), n = men.length, a = W[rand() < 0.65 ? 0 : rand() * W.length | 0], rest = W.filter((w) => w !== a), b = rest.length ? rest[rand() * rest.length | 0] : a, c = rest.filter((w) => w !== b)[0] || b;
    const from = new Map(), turn = this.kind === 'rush' && rand() < 0.6 ? 0 : rand() * 3 | 0; men.forEach((q, i) => { let w = a; if (this.kind === 'split') w = i % 2 ? b : a; else if (this.kind !== 'rush' && n > 2) w = i < Math.ceil(n * 0.55) ? a : i === n - 1 && n > 3 ? c : b; const n0 = from.get(w) || 0, R = w.routes; from.set(w, n0 + 1); this.crew.set(q.id, { way: w, route: R[this.kind === 'rush' ? (turn + (n0 > 2 ? 1 : 0)) % R.length : (turn + (n0 >> 1)) % R.length], lurk: this.kind === 'default' && i === n - 1 && n > 3 }); });
    this.done = true;
    if (this.kind === 'fake' && n > 2) { const o = I[this.site === 'A' ? 'B' : 'A'].ways; if (o.length) for (const q of men.slice(-Math.min(2, n >> 1))) this.crew.set(q.id, { way: o[0], route: o[0].routes[turn % o[0].routes.length], decoy: true }); }
  }
  // men at the last corner report in; from then on the clock runs
  report(p, now) { if (!this.ready.has(p.id)) this.ready.set(p.id, now); }
  update(now) {
    if (now < this.next) return; this.next = now + 0.25; const sim = this.sim; if (!this.done) { this.assign(); if (!this.done) return; }
    const men = this.men(), n = men.length, left = sim.phaseEnd - now; for (const q of men) if (!this.crew.has(q.id)) { const w = [...this.crew.values()][0]?.way; this.crew.set(q.id, { way: w, route: w?.path }); }
    if (sim.device || this.goAt) { return; }
    // a person on the team goes somewhere: the bots go with them
    if (this.moved < 1) for (const q of men) if (!q.isBot) for (const k of ['A', 'B']) if (k !== this.site) { const [x, z] = sim.siteCenter(k); if (Math.hypot(q.x - x, q.z - z) < 17) { this.switch(k, now, 12); return; } }
    // two men down before it even began, and nothing to show for it: the other site is weaker now
    const gone = this.crew.size - n, foes = [...sim.players.values()].filter((q) => sim.sideOf(q) === 'def'), kills = foes.length - foes.filter((q) => q.alive).length;
    if (gone >= 2 && gone > kills && this.moved < 1 && left > 60 && this.L.team > 0.8 && rand() < 0.02) { this.switch(this.site === 'A' ? 'B' : 'A', now, 24); return; }
    const main = men.filter((q) => { const c = this.crew.get(q.id); return !c.decoy && !c.lurk && q.isBot; }), here = main.filter((q) => this.ready.has(q.id)).length, first = Math.min(...this.ready.values());
    if (this.kind === 'rush') { if (now > this.t0 + 1) this.go(now, false); return; }
    if ((main.length && here >= main.length) || (here && (here >= main.length * 0.6 && now - first > 5 || now - first > 11)) || now > this.goBy + 8 || left < 42) this.go(now, true);
  }
  switch(k, now, sec) { this.site = k; this.moved++; this.kind = 'default'; this.assign(); this.lookUntil = now; this.goBy = now + sec; }
  // go: who has something throws it first, then everybody goes in at the same moment
  go(now, tools) {
    const sim = this.sim, I = intel(sim)[this.site], men = this.men().filter((q) => q.isBot && this.crew.has(q.id)); let wait = 0.3; this.jobs.clear();
    if (tools && this.L.util > 0) {
      const ways = new Set(men.map((q) => this.crew.get(q.id)).filter((c) => !c.decoy).map((c) => c.way)), near = (q) => this.ready.has(q.id), take = (type, x, z, by, at = 0) => { for (const q of men) if (near(q) && q.bag[type] > 0 && rand() < this.L.util && (!by || this.crew.get(q.id).way === by)) { const l = this.jobs.get(q.id) || []; if (l.length > 1 || l.some((j) => j.type === type)) continue; l.push({ type, x, z, at }); this.jobs.set(q.id, l); return true; } return false; };
      // smoke where the other side would come from or look from, not where we go in ourselves
      const mine = [...ways].map((w) => w.entry); let k = 0; for (const b of I.back) if (k < 2 && !mine.some((e) => Math.hypot(e[0] - b.entry[0], e[1] - b.entry[1]) < 6) && take('smoke', ...b.entry)) k++;
      for (const w of ways) {
        const S = I.hold.filter((h) => I.ways[h.way] === w).slice(0, 5), h = S[rand() * S.length | 0];
        if (h && rand() < 0.5 + this.L.util * 0.4) take(rand() < 0.5 ? 'frag' : 'fire', h.x, h.z, w) || take('frag', h.x, h.z, w) || take('fire', h.x, h.z, w);
        take('flash', ...w.deep, w, 1);
      }
      if (this.jobs.size) wait = 3.4;
    }
    this.goAt = now + wait; for (const l of this.jobs.values()) for (const j of l) if (j.at) j.at = this.goAt - 0.1;      // the flash goes off as they come round the corner
    const rank = new Map(); for (const q of men.sort((a, b) => (this.ready.get(a.id) ?? 1e9) - (this.ready.get(b.id) ?? 1e9))) { const c = this.crew.get(q.id); c.rank = rank.get(c.way) || 0; rank.set(c.way, c.rank + 1); }      // who stood there first goes first
  }
  // what is left to throw for this man
  job(p) { return this.jobs.get(p.id)?.[0]; }
  drop(p) { this.jobs.get(p.id)?.shift(); }
}

// ───────────────────────── the defence: everybody a different place, both ways into a site watched, one man further forward
export class Defence {
  constructor(sim, L) { this.sim = sim; this.L = L; this.round = sim.round; this.main = rand() < 0.62 ? sim.attackSite : sim.attackSite === 'A' ? 'B' : 'A'; this.used = new Map(); this.threw = 0; }      // a good guess, no more
  // a place to hold at this site. old = the place given up
  spot(p, site) {
    const I = intel(this.sim); this.used.delete(p.id); if (!I.ready) return null; const H = I[site].hold, taken = [...this.used.values()]; let best = null, bs = -1e9;
    for (const h of H) { if (taken.some((q) => q === h || Math.hypot(q.x - h.x, q.z - h.z) < 2.6)) continue; if (h.lean && rand() > 0.25 + this.L.peek) continue; const s = h.v + rand() * 9 - taken.filter((q) => q.site === site && q.way === h.way).length * 7 - (p.brain?.spot === h ? 20 : 0) - Math.hypot(h.x - p.x, h.z - p.z) * (this.sim.time > (this.sim.phaseEnd - this.sim.opts.roundTime + 15) ? 0.25 : 0); if (s > bs) { bs = s; best = h; } }
    if (best) this.used.set(p.id, { ...best, site, x: best.x, z: best.z, way: best.way }); return best;
  }
  // further forward, on the way they are likely to come: sees them early and falls back
  forward(p, site) {
    const I = intel(this.sim); if (!I.ready || !I[site].ways.length) return null; const W = I[site].ways, w = W[rand() * Math.min(3, W.length) | 0], P = w.path, sim = this.sim; let i = P.length - 1, d = 0; const far = 2 + rand() * 9; while (i > 12 && d < far) { i--; d += Math.hypot(P[i][0] - P[i + 1][0], P[i][1] - P[i + 1][1]); }
    const [x, z] = P[i]; for (let k = Math.max(0, i - 56); k < i - 8; k += 2) if (sim.world.los(x, EYE, z, P[k][0], 1.3, P[k][1])) return { x, z, lean: 0, yaw: yawTo(P[k][0] - x, P[k][1] - z), d: Math.hypot(P[k][0] - x, P[k][1] - z), low: false, way: w.id };
    return null;
  }
}
export const plan = (sim, side, L) => { const T = sim.tac ||= {}; if (!T[side] || T[side].round !== sim.round || T[side].sim !== sim) T[side] = side === 'atk' ? new Attack(sim, L) : new Defence(sim, L); return T[side]; };
export { len as pathLen, yawTo, wrap };
