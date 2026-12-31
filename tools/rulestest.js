// Verifies arena points, grenades, smoke and fire, money, training and the sidearm: node tools/rulestest.js
import { randomBytes } from 'node:crypto';
import { Sim } from '../shared/sim.js';
import { NADES, TIMING, WEAPONS } from '../shared/constants.js';
import { MONEY, PRICES, KIT_TIME } from '../shared/economy.js';
import { cleanSkins } from '../shared/skins.js';
import { SMOKE, FIRE, smokeCells } from '../shared/zones.js';
import { ARENAS, arenaOf } from '../shared/ranks.js';
import { Ranks } from '../server/ranks.js';
import { MAP_LIST, MAPS } from '../shared/maps.js';
import { learn, prepare } from '../shared/tactics.js';
import { reaches, stepMovement } from '../shared/movement.js';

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
  { const p = who(A, 0, 100), q = who(A, 1, 100), d = A.settle([p, q], -1, false).map((r) => r.change.d); ok('a draw moves nobody far', d.every((v) => Math.abs(v) <= 5) && p.rank.w === 0, d.join(' ')); }
  { const p = who(A, 0, 1000), q = who(A, 1, 1000), got = []; for (let i = 0; i < 13; i++) { p.rank.pts = q.rank.pts = 1000; got.push(A.settle([p, q], 0, false)[0].change.d); } ok('the same two players cannot feed each other points', got[0] === 28 && got[4] === 28 && got[5] === 14 && got[9] === 14 && got[10] === 0 && got[12] === 0, got.join(' ')); }
  { const p = { ...who(A, 0, 1000), address: 'x' }, got = []; for (let i = 0; i < 25; i++) { const q = { ...who(A, 1, 1000), address: 'y' }; p.rank.pts = 1000; got.push(A.settle([p, q], 0, false)[0].change.d); } ok('nor with a fresh opponent every time', got[0] === 28 && got[12] === 14 && got[24] === 0, got.join(' ')); }
}

// ───────── grenades
const ready = (o) => { const s = new Sim({ mapId: 'dune', mode: 'normal', teamSize: 2, money: false, ...o }); s.addPlayer({ id: 'me', name: 'Me', team: 0 }); s.addPlayer({ id: 'it', name: 'It', team: 1 }); while (s.phase !== 'action') s.step(); return s; };
const run = (s, secs, input, each) => { const p = s.players.get('me'), ev = []; for (let i = 0; i < secs * 60; i++) { s.setInput('me', { mx: 0, mz: 0, yaw: 0, pitch: 0.2, pos: [p.x, p.y, p.z], h: 1.8, tp: p.tpSeq, ...input }); s.step(); const n = s.snapshot(); ev.push(...n.ev); each?.(n); } return ev; };
{
  const s = ready(), p = s.players.get('me'); let ev = run(s, 1, { slot: 2, cookSeq: 0, throwSeq: 0 });
  ok('taking a grenade in hand does not throw it', !ev.some((e) => e.e === 'cook' || e.e === 'throw') && p.bag.frag === 1 && s.snapshot().ps.find((q) => q.id === 'me').w === 'frag');
  ev = run(s, 1.5, { slot: 2, cookSeq: 1, throwSeq: 0 }); ok('pin out, still in the hand', ev.some((e) => e.e === 'cook' && e.id === 'me') && !ev.some((e) => e.e === 'throw'));
  ev = run(s, 0.4, { slot: 2, cookSeq: 1, throwSeq: 1 }); ok('letting go throws it', ev.filter((e) => e.e === 'throw').length === 1 && p.bag.frag === 0);
  let t = 0, at = 0; run(s, 4, { slot: 0, cookSeq: 1, throwSeq: 1 }, (n) => { t += 1 / 60; if (n.ev.some((e) => e.e === 'frag' || e.e === 'nadeBoom' || e.e === 'fragBoom' || (e.e === 'boom' && e.k === 0))) at ||= t; if (n.nd?.length) at = t; });
  ok('it goes off when the fuse has burnt down', Math.abs(at + 1.9 - NADES.frag.fuse) < 0.5, `${(at + 1.9).toFixed(1)} s after the pin`);
}
{
  const s = ready(), p = s.players.get('me'); run(s, 1, { slot: 2, cookSeq: 0, throwSeq: 0 }); run(s, NADES.frag.fuse + 0.4, { slot: 2, cookSeq: 1, throwSeq: 0 });
  ok('holding it too long is deadly', !p.alive);
}
// ───────── smoke and fire
const throwIt = (s, slot, pitch = 0.1, secs = 5) => { run(s, 1, { slot, cookSeq: 0, throwSeq: 0 }); return [...run(s, 0.3, { slot, pitch, cookSeq: 1, throwSeq: 0 }), ...run(s, secs, { slot, pitch, cookSeq: 1, throwSeq: 1 })]; };
{
  const s = ready(), p = s.players.get('me'), ev = throwIt(s, 4), z = s.zones[0]; ok('a smoke grenade makes a cloud', ev.filter((e) => e.e === 'smoke').length === 1 && z && !z.kind && z.cells.length > 60 && !p.bag.smoke, `${z?.cells.length} cells, ${(z.max[0] - z.min[0]).toFixed(1)} m wide`);
  const c = [z.x, 1.4, z.z]; ok('nobody sees through it', s.world.los(c[0] - 5, 1.6, c[2], c[0] + 5, 1.6, c[2]) ? !s.sight(c[0] - 5, 1.6, c[2], c[0] + 5, 1.6, c[2]) : !s.sight(c[0], 1.6, c[2] - 5, c[0], 1.6, c[2] + 5));
  ok('two people face to face inside it still see each other', s.sight(c[0], 1.5, c[2], c[0] + 0.7, 1.5, c[2]));
  const n = s.snapshot(); ok('the screens are told where and until when', n.zn.length === 1 && n.zn[0][6] - n.zn[0][5] === SMOKE.life * 60); run(s, SMOKE.life + 0.5, { slot: 0, cookSeq: 1, throwSeq: 1 }); ok('it clears', !s.zones.length);
}
{
  const s = ready(), m = s.map, bad2 = []; for (const [x, z] of [...m.spawns.atk, ...m.spawns.def]) { const a = smokeCells(s.world, m.bounds, x, 0.06, z), b = smokeCells(s.world, m.bounds, x, 0.06, z); if (a.cells.join() !== b.cells.join() || a.cells.length < 50) bad2.push(a.cells.length); } ok('the same cloud is worked out every time', !bad2.length, bad2.join(' '));
}
{
  const s = ready(), p = s.players.get('me'), it = s.players.get('it'), ev = throwIt(s, 5, -0.2, 2.5), f = s.zones.find((z) => z.kind); ok('a fire grenade burns where it lands', ev.filter((e) => e.e === 'fire').length === 1 && f && f.cells.length > 20, `${f?.cells.length} cells`);
  const pos = f.cells[3]; it.hp = 100; let t = 0; while (it.alive && t < 6) { it.x = pos[0]; it.z = pos[2]; it.y = pos[1]; s.step(); t += 1 / 60; } ok('standing in it kills in about two and a half seconds', !it.alive && t > 1.8 && t < 3.4, `${t.toFixed(1)} s`); ok('the kill is counted', p.kills === 1);
}
{
  const s = ready(), p = s.players.get('me'), ev = throwIt(s, 5, -0.2, 2), f = s.zones.find((z) => z.kind); void ev; p.bag.smoke = 1; s.nades.push({ id: 99, type: 'smoke', owner: 'me', team: 0, x: f.x, y: f.y + 0.1, z: f.z, vx: 0, vy: 0, vz: 0, at: s.time }); run(s, 1, { slot: 0, cookSeq: 1, throwSeq: 1 }); ok('smoke puts fire out', !s.zones.some((z) => z.kind) && s.zones.some((z) => !z.kind));
}
{
  const s = ready(), p = s.players.get('me'); run(s, 1, { slot: 5, cookSeq: 0, throwSeq: 0 }); run(s, NADES.fire.fuse + 3.5, { slot: 5, cookSeq: 1, throwSeq: 0 }); ok('a fire grenade held too long burns its owner', !p.alive || p.hp < 60, `${p.hp}`);
}

// ───────── money
{
  const s = new Sim({ mapId: 'dune', mode: 'normal', teamSize: 2, roundsToWin: 4 }), P = {}; for (const [id, team] of [['me', 0], ['pal', 0], ['it', 1], ['at', 1]]) P[id] = s.addPlayer({ id, name: id, team }) || s.players.get(id); const { me, pal, it, at } = P, prep = () => { while (s.phase !== 'prep') s.step(); }, go = () => { while (s.phase !== 'action') s.step(); }, end = (team, why = 'eliminated') => { s.endRoundTeam(team, why); };
  prep(); ok('everybody starts with a pistol and $800', [me, pal, it, at].every((p) => p.money === 800 && !p.weapons[0] && p.weapons[1].id === 'pistol' && !p.bag.frag)); ok('there is time to shop', Math.abs(s.phaseEnd - s.time - TIMING.shop) < 0.1);
  ok('no rifle for $800', !s.buy('me', 'rifle') && me.money === 800 && !me.weapons[0]); ok('a better pistol, exchanged, returned', s.buy('me', 'heavy') && me.money === 300 && s.buy('me', 'revolver') && me.money === 100 && me.weapons[1].id === 'revolver' && s.buy('me', 'revolver', true) && me.money === 800 && me.weapons[1].id === 'pistol');
  ok('armour and grenades', s.buy('me', 'vest') && !s.buy('me', 'vest') && me.money === 150 && !s.buy('me', 'smoke') && s.buy('me', 'vest', true) && s.buy('me', 'flash') && s.buy('me', 'flash') && !s.buy('me', 'flash') && s.buy('me', 'smoke') && me.money === 100 && me.bag.flash === 2, `$${me.money}`);
  const def = [me, it].find((p) => s.sideOf(p) === 'def'), atk = def === me ? it : me; def.money = def.had.money = 800; for (const k in def.had.bag) def.bag[k] = 0; ok('only Gatewards get a defuse kit', s.buy(def.id, 'kit') && !s.buy(atk.id, 'kit')); ok('nonsense is refused', ![null, 'constructor', '__proto__', 'toString', {}, 'knife', 'device'].some((w) => s.buy('me', w)));
  go(); ok('the shop is closed once the round is live', !s.buy('pal', 'heavy') && pal.money === 800); const before = me.money; s.damage(it, 500, me, 'pistol', false); ok('a kill pays', me.money === before + 300); const m0 = me.money, i0 = it.money, a0 = at.money; end(0);
  ok('winning pays more than losing', me.money === m0 + MONEY.win && it.money === i0 + MONEY.loss[0] && at.money === a0 + MONEY.loss[0], `$${me.money} $${it.money}`); const flash = me.bag.flash; prep(); ok('who survived keeps the equipment', me.bag.flash === flash && at.weapons[1].id === 'pistol' && it.weapons[1].id === 'pistol' && !it.bag.frag);
  me.money = me.had.money = 5000; ok('a rifle for the round', s.buy('me', 'ak') && s.buy('me', 'rifle') && me.money === 5000 - PRICES.rifle && me.weapons[0].id === 'rifle'); go(); me.weapons[0].mag = 3; s.damage(pal, 500, it, 'pistol', false); end(0); prep(); ok('it is still there in the next one, loaded', me.weapons[0]?.id === 'rifle' && me.weapons[0].mag > 20 && !pal.weapons[0]); ok('and cannot be sold', !s.buy('me', 'rifle', true));
  ok('a longer losing streak pays more', MONEY.loss[1] > MONEY.loss[0] && at.money === 800 + MONEY.loss[0] + MONEY.loss[1] && s.losses[1] === 2, `$${at.money}`); go(); end(1); prep(); ok('new half, everybody starts over', [me, pal, it, at].every((p) => p.money === 800 && !p.weapons[0]), `round ${s.round}`);
}
{
  const s = new Sim({ mapId: 'dune', mode: 'normal', teamSize: 1 }); s.addPlayer({ id: 'me', name: 'Me', team: 0 }); s.addPlayer({ id: 'it', name: 'It', team: 1 }); while (s.phase !== 'action') s.step(); const q = [...s.players.values()], a = q.find((p) => s.sideOf(p) === 'atk'), d = q.find((p) => s.sideOf(p) === 'def');
  for (const [kit, time] of [[false, TIMING.defuseTime], [true, KIT_TIME]]) { s.device = { state: 'planted', x: d.x, y: 0, z: d.z, site: 'A', explodeAt: s.time + 40, planter: a.id }; d.kit = kit; d.act = null; let t = 0; s.phase = 'action'; s.phaseEnd = s.time + 60; while (s.phase === 'action' && t < 9) { s.setInput(d.id, { yaw: 0, pitch: 0, pos: [d.x, d.y, d.z], h: 1.8, tp: d.tpSeq, interact: true }); s.step(); t += 1 / 60; } ok(kit ? 'the kit saves time' : 'defusing without a kit', Math.abs(t - time) < 0.3, `${t.toFixed(1)} s`); }
}
{
  const hurt = (vest) => { const s = ready(), me = s.players.get('me'), it = s.players.get('it'); it.vest = vest; const d = s.armoured(it, 30); void me; return [d, it.vest]; }, [a, av] = hurt(0), [b, bv] = hurt(100), [c, cv] = hurt(4); ok('body armour takes its share and wears out', a === 30 && Math.abs(b - 30 * 0.66) < 0.01 && bv === 85 && c > b && c < 30 && cv === 0 && av === 0, `${b.toFixed(1)} ${c.toFixed(1)}`);
}
{
  const c = cleanSkins({ rifle: 'sand', ak: 'fracture', nope: 'sand', smg: 'constructor', dmr: 5, sniper: '__proto__' }, 0); ok('skins: only known and unlocked ones pass', JSON.stringify(c) === '{"rifle":"sand"}' && cleanSkins({ ak: 'fracture' }, 7).ak === 'fracture' && !Object.keys(cleanSkins('x')).length && !Object.keys(cleanSkins(null)).length, JSON.stringify(c));
}

// ───────── the knife
{
  const face = (it, yaw, extra = {}) => { const s = ready(), p = s.players.get('me'), q = s.players.get('it'), [x, z] = [p.x, p.z]; s.world.boxes = []; s.world.raycast = () => null; run(s, 1, { slot: 6, meleeSeq: 0, stabSeq: 0 }); Object.assign(q, { x, y: 0, z: z - 1.2, yaw, hp: 100, vest: 0 }); q.input.pos = null; const hp = q.hp, hold = () => { q.x = x; q.z = z - 1.2; q.yaw = yaw; }; const ev = run(s, 0.25, { slot: 6, pitch: 0, meleeSeq: 0, stabSeq: 0, ...it, ...extra }, hold); return { lost: hp - q.hp, dead: !q.alive, ev, s, p, q, hold }; };
  const a = face({ meleeSeq: 1 }, Math.PI), b = face({ meleeSeq: 1 }, 0), c = face({ stabSeq: 1 }, Math.PI), d = face({ stabSeq: 1 }, 0);
  ok('knife: always there, a slash and a stab hurt', a.p.slot === 6 && a.s.inHand(a.p) === 'knife' && a.lost === 40 && c.lost === 70, `${a.lost} ${c.lost}`); ok('knife: from behind a slash almost kills, a stab does', b.lost === 90 && d.dead, `${b.lost}`); ok('knife: the kill is written down as one', d.ev.some((e) => e.e === 'kill' && e.w === 'knife'));
  const n = a.q.hp; run(a.s, 0.3, { slot: 6, pitch: 0, meleeSeq: 2, stabSeq: 0 }, a.hold); const early = a.q.hp === n; run(a.s, 0.3, { slot: 6, pitch: 0, meleeSeq: 3, stabSeq: 0 }, a.hold); ok('knife: not faster than the arm', early && a.q.hp === n - 40, `${n} ${a.q.hp}`);
  const g = face({ stabSeq: 1 }, Math.PI, { slot: 1 }); ok('knife: no stab with a gun in the hands', g.lost === 0, `${g.lost}`);
  // running: six metres a second pass with the knife in the hands and not with a rifle
  const pace = (slot, v) => { const s = ready(), p = s.players.get('me'); s.clock = () => s.time; s.trust = false; p.reach = 0; p.heardAt = s.time; s.passable = () => true; s.world.overlapsBody = () => false; let back = 0; run(s, 1, { slot }); const x = p.x; let at = x; for (let i = 0; i < 150; i++) { at += v / 60; s.setInput('me', { mx: 0, mz: 0, yaw: 0, pitch: 0, slot, pos: [at, 0, p.z], h: 1.8, tp: p.tpSeq }); s.step(); if (s.snapshot().ev.some((e) => e.e === 'tp')) { back++; at = p.x; } } return back; };
  const k = pace(6, 5.98), r = pace(0, 6.9), w = pace(6, 8.5); ok('knife: faster on foot, but not without limit', k === 0 && r > 0 && w > 0, `sent back ${k}, with a rifle at 6.9 m/s ${r}, with it at 8.5 m/s ${w}`);
}

// ───────── sidearm, training
{
  const s = new Sim({ mapId: 'dune', mode: 'normal', teamSize: 1, money: false }); s.addPlayer({ id: 'me', name: 'Me', team: 0 }); s.addPlayer({ id: 'it', name: 'It', team: 1 }); while (s.phase !== 'prep') s.step();
  run(s, 0.3, { slot: 1, sidearm: 'revolver', loadout: 'ak' }); const m = s.snapshot().ps.find((q) => q.id === 'me'); ok('loadout: main weapon and sidearm', m.w === 'revolver' && m.p0 === 'ak' && m.p1 === 'revolver', `${m.p0} ${m.p1}`);
  run(s, 0.3, { slot: 1, sidearm: 'sniper', loadout: 'constructor' }); const q = s.snapshot().ps.find((r) => r.id === 'me'); ok('nonsense is refused', q.p1 === 'revolver' && q.p0 === 'ak');
}
for (const drill of ['still', 'move', 'fight']) {
  const s = new Sim({ mapId: 'highrise', mode: 'training', drill, teamSize: 3, targets: 3, botLevel: 'normal' }); s.addPlayer({ id: 'me', name: 'Me', team: 0 }); for (let i = 0; i < 3; i++) s.addBot(1, 'normal');
  let shots = 0, moved = 0; const from = new Map(); const each = (n) => { for (const e of n.ev) if (e.e === 'shot') shots++; for (const p of n.ps) if (p.id !== 'me') { const f = from.get(p.id); if (f && Math.hypot(p.x - f[0], p.z - f[1]) < 1) moved += Math.hypot(p.x - f[0], p.z - f[1]); from.set(p.id, [p.x, p.z]); } };
  run(s, 20, {}, each); const t = [...s.players.values()].find((p) => p.isBot); let died = true, away = false; for (let k = 0; k < 3 && !away; k++) { const was = [t.x, t.z]; s.damage(t, 500, s.players.get('me'), 'rifle', false); died &&= !t.alive; run(s, 3, {}, () => {}); away = Math.hypot(t.x - was[0], t.z - was[1]) > 0.5; }      // the places are drawn by lot, so the same one can come twice
  ok(`training, ${drill}`, died && t.alive && away && s.phase === 'action' && (drill === 'fight' || !shots) && (drill === 'still' ? moved < 1 : moved > 5), `shots ${shots}, walked ${moved.toFixed(0)} m`);
}
// ───────── things that once went wrong, and what bodies and legs do
{
  const start = (o = {}) => { const s = new Sim({ mapId: 'dune', teamSize: 3, money: false, ...o }); for (let i = 0; i < 6; i++) s.addPlayer({ id: 'p' + i, name: 'P', team: i % 2 }); while (s.phase !== 'action') s.step(); return [s, ...['p0', 'p1', 'p2', 'p3'].map((k) => s.players.get(k))]; };
  { const [s, a, b] = start(); Object.assign(a, { x: 0, z: 0, y: 0 }); Object.assign(b, { x: 1, z: 0, y: 0 }); s.world.los = () => true; b.cook = { type: 'frag', at: s.time + 9 }; b.bag.frag = 1; let dropped = 0; const old = s.throwNade; s.throwNade = function (...x) { dropped++; this.nades.push({ id: 99, type: 'frag', x: 1, y: 1, z: 0, vx: 0, vy: 0, vz: 0, at: this.time + 5, owner: 'p1', team: 1 }); void old; }; s.nades = [{ id: 98, type: 'frag', x: 0.8, y: 1, z: 0, vx: 0, vy: 0, vz: 0, at: s.time - 1, owner: 'p0', team: 0 }]; s.updateNades(); ok('a grenade dropped by somebody a grenade kills is still there', dropped === 1 && !b.alive && s.nades.length === 1 && s.nades[0].id === 99, `${s.nades.length} left`); }
  { const [s, a, b] = start(); s.events = []; s.damage(b, 12, a, 'fire', false); s.damage(b, 0.2, a, 'fire', false); const h = s.events.filter((e) => e.e === 'hit'); ok('a hit says what it was, and nothing is no hit', h.length === 1 && h[0].w === 'fire', JSON.stringify(h)); }
  { const [s] = start(), w = s.world, d = { x: 0, y: 0, z: 0 }, me = { x: 1, y: 0, z: 0, height: 1.8 }, los = w.los; w.los = () => true; const near = reaches(w, me, d), up = reaches(w, { ...me, y: 3 }, d), far = reaches(w, { ...me, x: 2 }, d); w.los = () => false; const wall = reaches(w, me, d); w.los = los; ok('the device is only in reach nearby, on the same floor and without a wall between', near && !up && !far && !wall); }
  { const through = (gun, vest) => { const [s, a, b, , c] = start(); s.world.raycast = () => null; for (const q of s.players.values()) if (![a, b, c].includes(q)) q.alive = false; Object.assign(a, { x: 0, y: 0, z: 0, height: 1.8 }); b.hist = c.hist = []; Object.assign(b, { x: 0, y: 0, z: -4, vest, hp: 1e4 }); Object.assign(c, { x: 0, y: 0, z: -6, vest: 0, hp: 1e4 }); s.hitboxOf = (q) => q; s.spreadFor = () => 0; s.fire(a, WEAPONS[gun], 0, -0.05, 0, 1); for (let i = 0; i < 5; i++) s.updateBullets(); return [1e4 - b.hp, 1e4 - c.hp]; }, r = through('rifle', 0), p = through('pistol', 0), v = through('rifle', 100), n = through('sniper', 100); ok('a rifle round goes on behind a body, weaker; a pistol round does not', r[0] > 0 && r[1] > 0 && r[1] < r[0] * 0.8 && p[0] > 0 && !p[1], `rifle ${r}, pistol ${p}`); ok('a vest takes more out of it', v[0] > 0 && v[1] < r[1] && n[1] > r[1], `rifle ${v}, sniper ${n}`); }
  { const run = (mx, mz) => { const s = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, onGround: true, yaw: 0 }, w = { overlapsBody: () => false, moveBody: (q, x, y, z) => { q.x += x; q.z += z; q.y = 0; q.onGround = true; } }; for (let i = 0; i < 120; i++) stepMovement(w, s, { mx, mz }, 1 / 60); return Math.hypot(s.vx, s.vz); }, f = run(0, -1), b = run(0, 1), l = run(1, 0), d = run(Math.SQRT1_2, Math.SQRT1_2); ok('backwards is slower than forwards, sideways is not', Math.abs(f - l) < 0.01 && b < f * 0.9 && b > f * 0.8 && d > b && d < f, [f, l, d, b].map((q) => q.toFixed(2)).join(' ')); }
}
// ───────── maps: nobody sees the other side while everybody is frozen, and there is more than one way to every site
for (const mapId of MAP_LIST) {
  for (const mode of ['normal', 'arena']) {
    const s = new Sim({ mapId, mode, teamSize: 5 }); for (let i = 0; i < 10; i++) s.addPlayer({ id: 'p' + i, name: 'P', team: i % 2 }); while (s.phase !== 'prep') s.step(); const P = [...s.players.values()], A = P.filter((p) => p.team === 0), B = P.filter((p) => p.team === 1);
    let see = 0; for (const a of A) for (const b of B) for (const [ax, az] of [[0, 0], [0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]]) if ([0.3, 1, 1.7].some((y) => s.world.los(a.x + ax, a.y + 1.6, a.z + az, b.x, b.y + y, b.z))) see++; ok(`${mapId}, ${mode}: the teams cannot see each other at the start`, A.length === 5 && B.length === 5 && !see, see ? `${see} lines of sight` : '');
  }
  ok(`${mapId}: what bots know about the map is up to date (node tools/study.mjs)`, await prepare(MAPS[mapId]));
  const s = new Sim({ mapId, teamSize: 5 }), I = learn(s); for (const k of ['A', 'B']) ok(`${mapId}, site ${k}: several ways in, places to hold`, I[k].ways.length >= 2 && I[k].ways.some((w) => w.routes.length >= 2) && I[k].back.length >= 1 && I[k].hold.length >= 6 && I[k].after.length >= 5 && I[k].plant.length >= 3, `${I[k].ways.length} ways, ${I[k].ways.reduce((n, w) => n + w.routes.length, 0)} routes, ${I[k].hold.length} places`);
}
// ───────── good bots do not simply run in: they lean, use grenades and go in together
{
  let lean = 0, all = 0, thrown = 0, rounds = 0, early = 0, plans = 0; for (const mapId of ['nightfall', 'breakwater']) {
    const s = new Sim({ mapId, teamSize: 5, botLevel: 'elite', money: false, roundsToWin: 6 }); for (let i = 0; i < 10; i++) s.addBot(i % 2); let n = 0, t0 = 0;
    while (n < 4 && s.phase !== 'matchEnd') { const ph = s.phase; s.step(); if (s.phase === 'action' && ph !== 'action') t0 = s.time; if (s.phase === 'action' && s.tick % 12 === 0) for (const p of s.players.values()) if (p.alive) { all++; if (Math.abs(p.lean) > 0.5) lean++; if (s.sideOf(p) === 'atk' && s.time - t0 < 12 && s.siteAt(p.x, p.z)) early++; } if (ph === 'action' && s.phase === 'roundEnd') { n++; rounds++; if (s.tac?.atk?.kind !== 'rush') plans++; } if (s.tick % 6 === 0) for (const e of s.snapshot().ev) if (e.e === 'throw') thrown++; }
  }
  ok('elite bots look round corners and use grenades', lean / all > 0.03 && thrown / rounds > 1.5, `leaning ${(lean / all * 100).toFixed(0)} % of the time, ${(thrown / rounds).toFixed(1)} grenades a round`); ok('and most rounds follow a plan', plans / rounds >= 0.5, `${plans} of ${rounds}, ${early} early on the site`);
}
console.log(bad ? `${bad} FAILED` : 'OK'); process.exit(bad ? 1 : 0);
