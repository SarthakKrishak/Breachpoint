// The network format: what comes out of the reader must be what went into the writer, for both teams, with gaps and for people who
// come later, and an opponent's health, ammunition and loadout must never be in it.   node tools/prototest.js
import { Sim } from '../shared/sim.js';
import { SnapWriter, SnapReader } from '../shared/protocol.js';
let seed = 5, all = 0; Math.random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
for (const [map, mode] of [['nightfall', 'normal'], ['highrise', 'arena']]) {
  const s = new Sim({ mapId: map, mode, teamSize: 5, roundTime: 60, roundsToWin: 9 }), w = new SnapWriter(), R = [new SnapReader(), new SnapReader()]; let late = new SnapReader(), miss = [], bad = 0, bytes = 0, n = 0, wt = 0, rt = 0, evs = 0, big = 0; for (let i = 0; i < 5; i++) { s.addBot(0); s.addBot(1); }
  const near = (a, b, e) => Math.abs(a - b) <= e, ab = (u) => { const c = new ArrayBuffer(u.length); new Uint8Array(c).set(u); return c; };
  for (let k = 0; k < 60 * 100; k++) {
    s.step(); if (k === 900) s.removePlayer(s.order[3]); if (k === 1200) s.addBot(1); const q = s.snapshot(); let t = performance.now(); w.next(q); const m = [w.message(0), w.message(1)]; wt += performance.now() - t; bytes += m[0].length; n++; big = Math.max(big, m[0].length);
    t = performance.now(); const o = [R[0].read(ab(m[0])), R[1].read(ab(m[1]))]; rt += (performance.now() - t) / 2; if (k % 50 > 20) miss.push(...q.ev); else { const x = late.read(ab(w.message(1, miss.length || k % 50 === 0 ? miss : null))); if (x) evs += x.ev.length; miss = []; o.push(x); }
    o.forEach((g, i) => { const team = i ? 1 : 0; if (!g || g.tick !== q.tick || g.phase !== q.phase || JSON.stringify([g.score, g.sides, g.round]) !== JSON.stringify([q.score, q.sides, q.round]) || !near(g.pt, q.pt, 0.006) || !near(g.time, q.time, 0.001) || (i < 2 && JSON.stringify(g.ev) !== JSON.stringify(q.ev)) || !!g.dev !== !!q.dev || (g.dev && (!near(g.dev.left, q.dev.left, 0.02) || g.dev.s !== q.dev.s || g.dev.x !== q.dev.x)) || g.nd.length !== q.nd.length || JSON.stringify([g.zn, g.sk]) !== JSON.stringify([q.zn, q.sk])) { if (bad++ < 3) console.log('header', i, g && { ...g, ps: 0, ev: 0 }, { ...q, ps: 0, ev: 0 }); return; }
      q.ps.forEach((p, j) => { const r = g.ps[j], own = p.t === team; for (const [f, e] of Object.entries({ x: 0.0011, y: 0.0011, z: 0.0011, pitch: 0.0001, c: 0.006, pn: 0.006, l: 0.006, sp: 0.03, ap: 0.003, ck: 0.011 })) if (!near(p[f], r[f], e)) { if (bad++ < 5) console.log(f, p[f], r[f]); }
        if (!near(Math.cos(p.yaw - r.yaw), 1, 1e-6)) bad++; for (const f of ['id', 'al', 't', 'sl', 'w', 'rl', 'ads', 'cr', 'act', ...(own ? ['hp', 'm', 'r', 'p0', 'p1', 'rf', 'br', 'fg', 'fl', 'sm', 'fi', 'kt', 'vs', 'mo', 'pr'] : [])]) if (p[f] !== r[f]) { if (bad++ < 5) console.log(f, p[f], r[f]); } if (!own && ((p.al && r.hp !== 100) || r.mo || r.vs || r.kt || r.sm)) bad++; }); });
  }
  all += bad; console.log(bad ? 'FAIL' : 'ok  ', map, mode, 'differences', bad, `| ${(bytes / n).toFixed(0)} B a message (largest ${big}) = ${(bytes / n * 60 / 1024).toFixed(1)} KiB/s | write ${(wt / n * 1000).toFixed(0)} us, read ${(rt / n * 1000).toFixed(0)} us`);
}
console.log(all ? 'FAILED' : 'OK'); process.exit(all ? 1 : 0);
