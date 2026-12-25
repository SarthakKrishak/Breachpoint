// Headless sanity test: nav connectivity + full bot-vs-bot matches on every map.
import { Sim } from '../shared/sim.js';
import { MAP_LIST, MAPS } from '../shared/maps.js';
import { prepare } from '../shared/tactics.js';
for (const m of Object.values(MAPS)) await prepare(m);      // as in the real game

const level = process.argv[2] || 'normal';
const mode = process.argv[3] || 'normal';
let failures = 0;

for (const mapId of MAP_LIST) {
  const sim = new Sim({ mapId, mode, teamSize: 5, botLevel: level, roundTime: mode === 'arena' ? 90 : 120, roundsToWin: 4 });
  const map = MAPS[mapId];
  // nav connectivity
  for (const side of ['atk', 'def']) {
    for (const sp of map.spawns[side]) {
      if (!sim.nav.isFree(sp[0], sp[1])) { console.log(`  ! ${mapId} ${side} spawn ${sp} not free`); failures++; }
      for (const s of ['A', 'B']) {
        const c = sim.siteCenter(s);
        const path = sim.nav.findPath(sp[0], sp[1], c[0], c[1]);
        if (!path) { console.log(`  ! ${mapId}: no path ${side} spawn ${sp} -> site ${s}`); failures++; }
      }
    }
  }
  console.log(`${mapId}: panels=${sim.world.panels.length} walls=${sim.world.walls.length} boxes=${sim.world.boxes.length} nav=${sim.nav.w}x${sim.nav.h}`);

  for (let i = 0; i < 5; i++) sim.addBot(0);
  for (let i = 0; i < 5; i++) sim.addBot(1);
  const reasons = {};
  let kills = 0, shots = 0, plants = 0, breaks = 0, reinf = 0, booms = 0, picks = 0;
  const t0 = Date.now();
  let ticks = 0;
  while (sim.phase !== 'matchEnd' && ticks < 60 * 60 * 25) {
    sim.step();
    ticks++;
    if (ticks % 6 === 0) {
      const snap = sim.snapshot();
      for (const e of snap.ev) {
        if (e.e === 'roundEnd') reasons[e.reason] = (reasons[e.reason] || 0) + 1;
        if (e.e === 'kill') kills++;
        if (e.e === 'shot') shots++;
        if (e.e === 'plant') plants++;
        if (e.e === 'pb') breaks += e.ids.length;
        if (e.e === 'rf') reinf++;
        if (e.e === 'boom') booms++;
        if (e.e === 'pick') picks++;
      }
    }
  }
  const ms = Date.now() - t0;
  console.log(`  match: rounds=${sim.round} score=${sim.score} reasons=${JSON.stringify(reasons)} kills=${kills} shots=${shots} plants=${plants} panelsBroken=${breaks} reinforced=${reinf} breaches=${booms} picks=${picks}`);
  console.log(`  sim time=${(sim.time / 60).toFixed(1)}min  cpu=${ms}ms  (${(ms / ticks * 1000).toFixed(0)}us/tick)`);
  if (sim.phase !== 'matchEnd') { console.log('  ! match did not finish'); failures++; }
}
console.log(failures ? `FAILURES: ${failures}` : 'OK');
process.exit(failures ? 1 : 0);
