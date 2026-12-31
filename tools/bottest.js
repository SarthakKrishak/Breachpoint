// How bots fight. A person who strafes but never shoots walks into a bot's view, a few hundred times for every level and distance.
//   node tools/bottest.js [--n=120] [--gun=rifle]     exits with an error when a level is faster or more exact than people are
import { Sim } from '../shared/sim.js';
import { DT, PHASE, PLAYER } from '../shared/constants.js';
import { MAPS } from '../shared/maps.js'; import { prepare } from '../shared/tactics.js';
for (const m of Object.values(MAPS)) await prepare(m);      // as in the real game
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || `=${d}`).split('=')[1], N = +arg('n', 120), GUN = arg('gun', 'rifle');
let seed = 11; Math.random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const mid = (a, q = 0.5) => { a = [...a].sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * q))] : NaN; }, pc = (a, b) => (b ? Math.round(a / b * 100) : 0);
// fastest median kill (s), fastest median first shot (s), most headshot kills (%), fewest aimed shots (%) that still look human, at 18 m
const LIMIT = { easy: [3, 0.9, 38, 60], normal: [1.7, 0.7, 38, 80], hard: [1.1, 0.5, 35, 85], elite: [0.85, 0.42, 40, 85] };
let bad = 0;
// 120 fights can look too good by luck: then it is looked at again with three times as many, and that counts
for (const level of ['easy', 'normal', 'hard', 'elite']) for (const dist of [7, 18, 32]) if (!fights(level, dist, N) && !fights(level, dist, N * 3)) bad++;
function fights(level, dist, N) {
  const s = new Sim({ mapId: 'dune', mode: 'normal', teamSize: 1, botLevel: level, roundTime: 1e6, roundsToWin: 99, money: 0 }), me = s.addPlayer({ id: 'me', name: 'me', team: 0 }), b = s.addBot(1), [x0, z0, x1, z1] = s.map.bounds;
  while (s.phase !== PHASE.ACTION) s.step(); s.updateObjective = () => {}; const first = [], kill = []; let shots = 0, aimed = 0, blind = 0, hits = 0, heads = 0, hk = 0, one = 0, lost = 0;
  for (let i = 0; i < N; i++) {
    let at = null; while (!at) { const x = x0 + Math.random() * (x1 - x0), z = z0 + Math.random() * (z1 - z0), a = Math.random() * 6.283, X = x + Math.cos(a) * dist, Z = z + Math.sin(a) * dist; if (!s.nav.isFree(x, z) || !s.nav.isFree(X, Z)) continue; let ok = true; for (const k of [-1.2, 0, 1.2]) if (!s.world.los(x, 1.6, z, X - Math.sin(a) * k, 1, Z + Math.cos(a) * k) || !s.nav.isFree(X - Math.sin(a) * k, Z + Math.cos(a) * k)) ok = false; if (ok) at = [x, z, X, Z, a]; }
    const [bx, bz, X, Z, a] = at; for (const [p, x, z] of [[b, bx, bz], [me, X, Z]]) { Object.assign(p, { x, z, y: 0, px: x, pz: z, vx: 0, vz: 0, vy: 0, velX: 0, velZ: 0, hp: 100, alive: true, height: PLAYER.height, crouch: 0, act: null, lastHurtTime: -9, reloadEnd: 0, bloom: 0, ads: 0, cook: 0, frags: 0, flashes: 0 }); s.landed(p); }
    b.loadout.primary = GUN; s.giveWeapons(b); b.input.slot = 0; b.yaw = Math.atan2(-(X - bx), -(Z - bz)) + (Math.random() - 0.5) * 0.9; b.pitch = 0; s.noises = []; s.bullets = []; s.world.resetWalls(); b.brain.reset(); b.brain.wakeAt = 0; b.brain.role = 'anchor'; b.brain.takeSpot = () => {}; b.brain.forwardUntil = 0; b.brain.spot = { x: bx, z: bz, yaw: b.yaw }; b.brain.anchor = [bx, bz]; b.brain.holdYaw = b.yaw;      // it stays here and does not walk to a post of its own
    b.brain.rotates = false; b.brain.reinforceAt = Infinity; b.brain.moveAt = Infinity;
    const t0 = s.time; let sees = 0, shot = 0, n = 0, side = 1, off = 0; s.events = [];
    while (s.time - t0 < 14 && me.alive) {
      if (Math.random() < DT * 1.6) side = -side; off += side * 3.2 * DT; if (Math.abs(off) > 1.2) { off = Math.sign(off) * 1.2; side = -side; } me.x = X - Math.sin(a) * off; me.z = Z + Math.cos(a) * off; me.yaw = a > 0 ? 0 : 1;
      s.step(); if (!sees && b.brain.visible) sees = s.time;
      for (const e of s.events) { if (e.e === 'shot' && e.id === b.id) { shots++; n++; if (b.ads > 0.85) aimed++; if (!shot) { shot = s.time; first.push(s.time - t0); } } if (e.e === 'hit' && e.v === 'me') { hits++; if (e.h) { heads++; if (e.k) { hk++; if (n === 1) one++; } } } } s.events = [];
    }
    if (!sees) blind++; if (me.alive) { lost++; kill.push(14); } else kill.push(s.time - t0);
  }
  const L = LIMIT[level], m = [mid(kill), mid(first), pc(hk, N - lost), pc(aimed, shots)], no = blind > N * 0.1 || dist === 18 && (m[0] < L[0] || m[1] < L[1] || m[2] > L[2] || m[3] < L[3]);
  console.log(!no ? 'ok  ' : N === +arg('n', 120) ? 'more' : 'FAIL', level.padEnd(6), String(dist).padStart(2) + ' m', `first shot ${m[1].toFixed(2)} s (fastest tenth ${mid(first, .1).toFixed(2)})`, `| dead after ${m[0].toFixed(2)} s (fastest tenth ${mid(kill, .1).toFixed(2)})`, `| shots that hit ${pc(hits, shots)}%`, `| kills by headshot ${m[2]}%, by the very first bullet ${pc(one, N)}%`, `| sights up ${m[3]}%`, lost ? `| ${lost} survived 14 s` : '', blind ? `| ${blind} never seen` : '');
  return !no;
}
console.log(bad ? 'FAILED' : 'OK'); process.exit(bad ? 1 : 0);
