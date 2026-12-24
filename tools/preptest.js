// Verifies the rules around the start of a round and the device: nobody moves or fires early, and the blast does what it should.
import { Sim } from '../shared/sim.js';
import { arenaSpawn, lookSlot, PICK_RANGE } from '../shared/arena.js';
for (const mode of ['normal', 'arena']) {
  const s = new Sim({ mapId: 'highrise', mode, teamSize: 5, botLevel: 'elite' });
  for (let i = 0; i < 5; i++) { s.addBot(0); s.addBot(1); }
  let prepShots = 0, actionShots = 0, moved = 0, rounds = 0;
  let startPos = null;
  for (let t = 0; t < 60 * 200 && rounds < 3; t++) {
    const before = s.phase;
    s.step();
    if (s.phase === 'prep' && before !== 'prep') { rounds++; startPos = new Map([...s.players.values()].map((p) => [p.id, [p.x, p.z]])); }
    const ev = s.snapshot().ev;
    for (const e of ev) if (e.e === 'shot') { if (s.phase === 'prep') prepShots++; else if (s.phase === 'action') actionShots++; }
    if (s.phase === 'prep' && startPos) for (const p of s.players.values()) { const sp = startPos.get(p.id); if (Math.hypot(p.x - sp[0], p.z - sp[1]) > 0.3) moved++; }
  }
  console.log(mode, { rounds, prepShots, botMovesInPrep: moved, actionShots });
}

// a person cannot leave the spawn either, whatever the client claims: neither with one jump nor with many small steps
for (const mode of ['normal', 'arena']) {
  const s = new Sim({ mapId: 'dune', mode, teamSize: 2 });
  s.addPlayer({ id: 'me', name: 'Tester', team: 0 }); s.addPlayer({ id: 'it', name: 'Other', team: 1 });
  while (s.phase !== 'prep') s.step();
  const ids = ['me', 'it'], from = ids.map((id) => { const p = s.players.get(id); return [p.x, p.z]; });
  let k = 0, far = 0;
  while (s.phase === 'prep') {
    k++;
    for (const id of ids) { const p = s.players.get(id); s.setInput(id, { mx: 1, mz: 0, tp: p.tpSeq, pos: [p.x + (k % 50 ? 0.04 : 3), p.y, p.z], h: 1.8, yaw: 0, pitch: 0 }); }
    s.step();
    if (s.phase === 'prep') ids.forEach((id, i) => { const p = s.players.get(id); far = Math.max(far, Math.hypot(p.x - from[i][0], p.z - from[i][1])); });
  }
  console.log(mode, { furthestFromSpawnInPrep: +far.toFixed(2) });
  if (far > 0.35) { console.error('FAILED: a player moved before the round started'); process.exitCode = 1; }
}
// every weapon on the arena table can be taken from every spawn point without moving
{
  const s = new Sim({ mapId: 'dune', mode: 'arena', teamSize: 5 });
  let missing = 0;
  for (let i = 0; i < 5; i++) for (const side of ['atk', 'def']) {
    const [x, z] = arenaSpawn(s.map, side, i);
    for (const w of s.slots.filter((q) => q.side === side)) { const dx = w.x - x, dy = w.y + 0.05 - 1.63, dz = w.z - z, l = Math.hypot(dx, dy, dz); if (lookSlot(s.slots, side, x, 1.63, z, dx / l, dy / l, dz / l, PICK_RANGE)?.weapon !== w.weapon) missing++; }
  }
  console.log('arena table', { unreachable: missing });
  if (missing) process.exitCode = 1;
}
// the device: the round is won when the defenders are gone, and it still goes off; standing on it is deadly, 21 m away is safe
{
  const s = new Sim({ mapId: 'dune', mode: 'normal', teamSize: 2 });
  s.addPlayer({ id: 'a', name: 'A', team: 0 }); s.addPlayer({ id: 'b', name: 'B', team: 0 }); s.addPlayer({ id: 'd', name: 'D', team: 1 });
  while (s.phase !== 'action') s.step();
  const [a, b, d] = ['a', 'b', 'd'].map((id) => s.players.get(id)), atk = s.sideOf(a) === 'atk' ? [a, b] : null;
  if (atk) {
    s.device = { state: 'planted', x: a.x, y: 0, z: a.z, site: 'A', explodeAt: s.time + 30, planter: 'a' }; b.x = a.x + 21; d.hp = 0; d.alive = false;
    let boom = 0; for (let i = 0; i < 60 * 5; i++) { s.step(); if (s.snapshot().ev.some((e) => e.e === 'devBoom')) boom = i / 60; }
    console.log('device', { goesOffAfter: +boom.toFixed(1), next: a.alive ? 'alive' : 'dead', far: b.alive ? 'alive' : 'dead', phase: s.phase });
    if (!boom || a.alive || !b.alive) process.exitCode = 1;
  } else console.log('device: skipped, sides are random');
}
