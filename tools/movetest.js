// The server's movement checks: whoever plays normally must never be put back, on any map and with a bad connection, and whoever cheats
// must gain nothing.   node tools/movetest.js [seconds of play per map]
import { Sim } from '../shared/sim.js';
import { MAP_LIST } from '../shared/maps.js';
import { PLAYER, WEAPONS, held } from '../shared/constants.js';
import { stepMovement, wishDir } from '../shared/movement.js';
import { InputWriter } from '../shared/protocol.js';

let bad = 0; const ok = (name, v, more = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', name, more); };
let seed = 42; const R = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const start = (mapId, mode = 'normal') => {
  const s = new Sim({ mapId, mode, teamSize: 2, roundTime: 1e6 }); s.clock = () => s.time; s.addPlayer({ id: 'me', name: 'Me', team: 0 }); s.addPlayer({ id: 'it', name: 'It', team: 1 }); while (s.phase !== 'action') s.step(); s.snapshot(); return s;
};

// ───────── honest play: the same movement code the browser runs, uneven frames, and a connection that stalls for up to 1.2 seconds
const secs = +(process.argv[2] || 240);
for (const mapId of MAP_LIST) {
  const s = start(mapId), p = s.players.get('me'), me = { x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, onGround: true, height: 1.8, crouch: 0, prone: 0 }, out = new InputWriter(), line = [], W = s.world;
  const t0 = s.time; let t = 0, tp = p.tpSeq, put = 0, dir = 0, stall = 0, next = 0, fps = 60, inp = {}, far = 0, jumps = 0, vaults = 0, was = null, off = 0, slot = 1, sent = 0;
  while (t < secs) {
    const dt = Math.min(0.1, (0.6 + R() * 0.8) / fps); t += dt;
    if (t > next) { next = t + 0.2 + R() * 1.5; dir = R() * 6.283; if (R() < 0.1) fps = [12, 30, 60, 144, 240][R() * 5 | 0]; const q = R(); inp = { crouch: q < 0.12, prone: q > 0.95, walk: R() < 0.1, jump: R() < 0.5, ads: R() < 0.2 }; if (R() < 0.03) stall = t + R() * 1.2; slot = [0, 1, 1, 6][R() * 4 | 0]; }
    const [mx, mz] = wishDir(1, 0, dir); if (inp.jump) inp.jump = R() < 0.9; else inp.jump = R() < 0.04;
    for (let rem = dt; rem > 1e-5; rem -= 1 / 60) stepMovement(W, me, { ...inp, mx, mz }, Math.min(rem, 1 / 60), held(slot === 6 ? 'knife' : slot ? 'pistol' : 'rifle').speedMult, false);
    if (me.vault && !was) vaults++; if (!me.onGround && me.vy > 5) jumps++; was = me.vault; far += Math.hypot(me.vx, me.vz) * dt;
    if (t - sent > 1 / 63) { sent = t; const m = out.message({ yaw: dir, pitch: 0, pos: [me.x, me.y, me.z], h: me.height, tp, slot }, t); if (m) line.push(JSON.parse(m)); }
    if (t > stall) { while (line.length) s.setInput('me', line.shift()); }
    while (s.time - t0 < t) s.step();
    for (const e of s.snapshot().ev) if (e.e === 'tp' && e.id === 'me') { put++; tp = e.n; if (put < 4) console.log('  put back at', t.toFixed(1), [me.x, me.y, me.z].map((v) => v.toFixed(2)).join(' '), '→', e.x, e.y, e.z); Object.assign(me, { x: e.x, y: e.y, z: e.z, vx: 0, vy: 0, vz: 0, vault: null }); }
    if (!line.length) off = Math.max(off, Math.hypot(p.x - me.x, p.z - me.z)); if (R() < 0.002) { const w = W.walls[R() * W.walls.length | 0]; s.blast((w.min[0] + w.max[0]) / 2, 1, (w.min[2] + w.max[2]) / 2, 1.2); }
  }
  ok(`honest play on ${mapId}`, put === 0, `${far.toFixed(0)} m, ${vaults} climbs, put back ${put} times`);
}

// ───────── cheating
const go = (s, n, f) => { const p = s.players.get('me'); let back = 0; for (let i = 0; i < n; i++) { const m = f(p, i); if (m) s.setInput('me', { yaw: 0, pitch: 0, h: 1.8, tp: p.tpSeq, ...m }); s.step(); for (const e of s.snapshot().ev) if (e.e === 'tp' && e.id === 'me') back++; } return back; };
const open = (s) => { const n = s.nav, [x0, z0, x1, z1] = s.map.bounds; let best = null; for (let z = z0 + 2; z < z1 - 2; z += 0.5) { let run = 0; for (let x = x0 + 1; x < x1 - 1; x += 0.25) { run = !s.world.overlapsBody(x, 0.05, z, 0.32, 1.7) ? run + 0.25 : 0; if (!best || run > best[2]) best = [x - run, z, run]; } } return best; };      // the longest free line
{
  const s = start('dune'), p = s.players.get('me'), [x, z, len] = open(s), pace = PLAYER.runSpeed * 1.1; p.x = x; p.z = z; go(s, 300, () => ({})); let d = 0, dir = 1, last = x;
  go(s, 1200, (q) => { d += Math.abs(q.x - last); last = q.x; if (q.x > x + len - 1) dir = -1; if (q.x < x + 0.5) dir = 1; return { pos: [q.x + dir * pace * 2 / 60, 0, q.z] }; });
  ok('running twice as fast gains next to nothing', d < pace * 20 * 1.2, `${(d / 20).toFixed(2)} m/s instead of ${(pace * 2).toFixed(1)}`);
  { p.x = x; let far = 0, at = x; dir = 1; for (let i = 0; i < 1200; i++) { for (let k = 0; k < 3; k++) { if (p.x > x + len - 1) dir = -1; if (p.x < x + 0.5) dir = 1; s.setInput('me', { yaw: 0, pitch: 0, h: 1.8, tp: p.tpSeq, pos: [p.x + dir * 0.049, 0, p.z] }); far += Math.abs(p.x - at); at = p.x; } s.step(); } s.snapshot(); ok('many tiny steps gain nothing either', far < pace * 20 * 1.2, `${(far / 20).toFixed(2)} m/s`); }
  p.x = x; go(s, 300, () => ({})); go(s, 60, (q, i) => (i === 0 ? { pos: [q.x + 4, 0, q.z] } : null)); ok('standing still saves nothing up for a leap', Math.abs(p.x - x) < 0.01);
  p.x = x; go(s, 300, () => null); go(s, 1, (q) => ({ pos: [q.x + 12, 0, q.z] })); ok('no jump across the map after a silence', Math.abs(p.x - x) < 0.01);
}
{
  const s = start('dune'), p = s.players.get('me'), [x, z, len] = open(s); p.x = x + len / 2; p.z = z; s.landed(p); let top = 0; go(s, 400, (q) => { top = Math.max(top, q.y); return { pos: [q.x, q.y + 0.1, q.z] }; }); ok('no flying up', top < 2.8, `${top.toFixed(2)} m`);
  let high = 0; go(s, 60 * 12, (q, i) => { if (q.y > 1.5) high++; return { pos: [q.x, q.y < 2 ? q.y + 0.1 : q.y, q.z] }; }); ok('no hovering', high < 60 * 12 * 0.5, `${(high / 60).toFixed(1)} of 12 s in the air`);
  ok('a shot from the air spreads', (() => { p.onGround = false; const a = s.spreadFor(p, WEAPONS.rifle); p.onGround = true; return a > s.spreadFor(p, WEAPONS.rifle) + 0.05; })());
}
{
  // through every wall of every map, in steps of all sizes
  let through = 0, tried = 0;
  for (const mapId of MAP_LIST) {
    const s = start(mapId), p = s.players.get('me');
    for (const b of s.world.boxes) {
      if (!b.alive || b.y1 - b.y0 < 2 || b.y0 > 0.1) continue; const tx = b.x1 - b.x0 < b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, half = (tx ? b.x1 - b.x0 : b.z1 - b.z0) / 2; if (half > 0.4) continue;
      const A = tx ? [cx - half - 0.4, cz] : [cx, cz - half - 0.4], B = tx ? [cx + half + 0.4, cz] : [cx, cz + half + 0.4]; if (s.world.overlapsBody(A[0], 0.05, A[1], 0.3, 1.7) || s.world.overlapsBody(B[0], 0.05, B[1], 0.3, 1.7)) continue;
      for (const step of [0.1, 0.29, 0.6, 1.5]) { p.x = A[0]; p.z = A[1]; p.y = 0; s.landed(p); p.reach = 9; const L = 2 * half + 0.8; for (let d = step; ; d += step) { const k = Math.min(1, d / L); s.setInput('me', { yaw: 0, pitch: 0, h: 1.8, tp: p.tpSeq, pos: [A[0] + (B[0] - A[0]) * k, 0, A[1] + (B[1] - A[1]) * k] }); if (k === 1) break; } tried++; if (Math.hypot(p.x - B[0], p.z - B[1]) < 0.05) { through++; if (through < 4) console.log('  through', mapId, b.mat, b.min, b.max, step); } }
    }
  }
  ok('no way through walls', through === 0, `${tried} tries`);
}
{
  const s = start('dune'), p = s.players.get('me'), n = []; const f = s.fire; s.fire = function (q, d, y, pi, r, seq) { n.push([seq, r]); return f.call(this, q, d, y, pi, r, seq); };
  p.lag = 50; go(s, 60, (q, i) => (i % 8 === 0 ? { shots: [[777, 0, 0, s.tick - 29]] } : null)); ok('the same shot number again and again is not accepted', n.length > 4 && n.every(([v], i) => v === 777 + i), n.map((v) => v[0]).join(' ')); ok('shots reach back only as far as the connection explains', n.every(([, r]) => r <= 15), `${Math.max(...n.map((v) => v[1]))} steps`);
}
console.log(bad ? `${bad} FAILED` : 'OK'); process.exit(bad ? 1 : 0);
