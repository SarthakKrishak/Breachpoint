// Verifies arena points, the grenade fuse, training and the sidearm: node tools/rulestest.js
import { randomBytes } from 'node:crypto';
import { Sim } from '../shared/sim.js';
import { NADES } from '../shared/constants.js';
import { ARENAS, arenaOf } from '../shared/ranks.js';
import { Ranks } from '../server/ranks.js';

let bad = 0;
const ok = (name, v, more = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', name, more); };

// ───────── arena points
{
  const key = randomBytes(32), A = new Ranks(key), who = (R, team, pts, k = 5, d = 5) => { const rank = R.open(); rank.pts = pts; return { rank, team, k, d }; };
  ok('eight arenas in rising order', ARENAS.length === 8 && ARENAS.every((a, i) => arenaOf(a.at) === i && (!i || arenaOf(a.at - 1) === i - 1)));
  const a = who(A, 0, 90), b = who(A, 1, 90), [x, y] = A.settle([a, b], 0, false).map((r) => r.change);
  ok('winner gains, loser loses', x.d === 28 && y.d === -18, `${x.d} ${y.d}`); ok('promotion is reported', x.up && !y.up && a.rank.pts === 118);
  const t = A.token(a.rank), B = new Ranks(key); ok('a new server accepts the signed record', B.open(t).pts === 118 && B.open(t).id === a.rank.id);
  ok('another key does not', new Ranks(randomBytes(32)).open(t).pts === 0); ok('nor a changed one', B.open(t.replace('.118.', '.999.')).pts === 0);
  const old = A.token(a.rank); A.settle([a, b], 1, false); ok('an older copy gives the newest points', A.open(old).pts === a.rank.pts && a.rank.pts < 118, `${a.rank.pts}`);
  const solo = who(A, 0, 200); ok('private room without a real opponent changes nothing', !A.settle([solo], 0, false).length && solo.rank.pts === 200);
  ok('ranked against bots counts for half', A.settle([solo], 0, true)[0].change.d === 14);
  const me = who(A, 0, 50), me2 = { ...me, team: 1 }; ok('playing against yourself in two tabs changes nothing', !A.settle([me, me2], 0, false).length);
  const zero = who(A, 0, 5); A.settle([zero, who(A, 1, 5)], 1, false); ok('never below zero', zero.rank.pts === 0); ok('leaving early costs points', A.quit(who(A, 0, 100).rank).d === -25);
}

// ───────── grenades
const ready = (o) => { const s = new Sim({ mapId: 'dune', mode: 'normal', teamSize: 2, ...o }); s.addPlayer({ id: 'me', name: 'Me', team: 0 }); s.addPlayer({ id: 'it', name: 'It', team: 1 }); while (s.phase !== 'action') s.step(); return s; };
const run = (s, secs, input, each) => { const p = s.players.get('me'), ev = []; for (let i = 0; i < secs * 60; i++) { s.setInput('me', { mx: 0, mz: 0, yaw: 0, pitch: 0.2, pos: [p.x, p.y, p.z], h: 1.8, tp: p.tpSeq, ...input }); s.step(); const n = s.snapshot(); ev.push(...n.ev); each?.(n); } return ev; };
{
  const s = ready(), p = s.players.get('me'); let ev = run(s, 1, { slot: 2, cookSeq: 0, throwSeq: 0 });
  ok('taking a grenade in hand does not throw it', !ev.some((e) => e.e === 'cook' || e.e === 'throw') && p.frags === 1 && s.snapshot().ps.find((q) => q.id === 'me').w === 'frag');
  ev = run(s, 1.5, { slot: 2, cookSeq: 1, throwSeq: 0 }); ok('pin out, still in the hand', ev.some((e) => e.e === 'cook' && e.id === 'me') && !ev.some((e) => e.e === 'throw'));
  ev = run(s, 0.4, { slot: 2, cookSeq: 1, throwSeq: 1 }); ok('letting go throws it', ev.filter((e) => e.e === 'throw').length === 1 && p.frags === 0);
  let t = 0, at = 0; run(s, 4, { slot: 0, cookSeq: 1, throwSeq: 1 }, (n) => { t += 1 / 60; if (n.ev.some((e) => e.e === 'frag' || e.e === 'nadeBoom' || e.e === 'fragBoom' || (e.e === 'boom' && e.k === 0))) at ||= t; if (n.nd?.length) at = t; });
  ok('it goes off when the fuse has burnt down', Math.abs(at + 1.9 - NADES.frag.fuse) < 0.5, `${(at + 1.9).toFixed(1)} s after the pin`);
}
{
  const s = ready(), p = s.players.get('me'); run(s, 1, { slot: 2, cookSeq: 0, throwSeq: 0 }); run(s, NADES.frag.fuse + 0.4, { slot: 2, cookSeq: 1, throwSeq: 0 });
  ok('holding it too long is deadly', !p.alive);
}
// ───────── sidearm, training
{
  const s = new Sim({ mapId: 'dune', mode: 'normal', teamSize: 1 }); s.addPlayer({ id: 'me', name: 'Me', team: 0 }); s.addPlayer({ id: 'it', name: 'It', team: 1 }); while (s.phase !== 'prep') s.step();
  run(s, 0.3, { slot: 1, sidearm: 'revolver', loadout: 'ak' }); const m = s.snapshot().ps.find((q) => q.id === 'me'); ok('loadout: main weapon and sidearm', m.w === 'revolver' && m.p0 === 'ak' && m.p1 === 'revolver', `${m.p0} ${m.p1}`);
  run(s, 0.3, { slot: 1, sidearm: 'sniper', loadout: 'constructor' }); const q = s.snapshot().ps.find((r) => r.id === 'me'); ok('nonsense is refused', q.p1 === 'revolver' && q.p0 === 'ak');
}
for (const drill of ['still', 'move', 'fight']) {
  const s = new Sim({ mapId: 'highrise', mode: 'training', drill, teamSize: 3, targets: 3, botLevel: 'normal' }); s.addPlayer({ id: 'me', name: 'Me', team: 0 }); for (let i = 0; i < 3; i++) s.addBot(1, 'normal');
  let shots = 0, moved = 0; const from = new Map(); const each = (n) => { for (const e of n.ev) if (e.e === 'shot') shots++; for (const p of n.ps) if (p.id !== 'me') { const f = from.get(p.id); if (f && Math.hypot(p.x - f[0], p.z - f[1]) < 1) moved += Math.hypot(p.x - f[0], p.z - f[1]); from.set(p.id, [p.x, p.z]); } };
  run(s, 20, {}, each); const t = [...s.players.values()].find((p) => p.isBot), was = [t.x, t.z]; s.damage(t, 500, s.players.get('me'), 'rifle', false); const died = !t.alive; run(s, 3, {}, () => {});
  ok(`training, ${drill}`, died && t.alive && Math.hypot(t.x - was[0], t.z - was[1]) > 0.5 && s.phase === 'action' && (drill === 'fight' || !shots) && (drill === 'still' ? moved < 1 : moved > 5), `shots ${shots}, walked ${moved.toFixed(0)} m`);
}
console.log(bad ? `${bad} FAILED` : 'OK'); process.exit(bad ? 1 : 0);
