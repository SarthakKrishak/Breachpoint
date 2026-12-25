// Works out what bots know about the maps and saves it in shared/intel/. The study tries places at random, so it runs many times and the
// best result for each site is kept. Run it after every change to a map or to the study in shared/tactics.js.
//   node tools/study.mjs          tools/rulestest.js fails if a file does not fit its map any more
import fs from 'node:fs'; import { Sim } from '../shared/sim.js'; import { MAPS } from '../shared/maps.js'; import { learn, forget, notes } from '../shared/tactics.js';
const dir = new URL('../shared/intel/', import.meta.url); fs.mkdirSync(dir, { recursive: true });
for (const map of Object.values(MAPS)) {
  const t = performance.now(), b = {}, worth = (s) => s.ways.length * 12 + s.ways.reduce((n, w) => n + w.routes.length, 0) * 3 + s.back.length * 6 + s.hold.length + s.after.length * 0.6 + new Set(s.hold.map((h) => h.way)).size * 4;
  for (let i = 0; i < 40; i++) { forget(map.id); const n = learn(new Sim({ mapId: map.id, teamSize: 5 })); b.angles = n.angles; for (const k of ['A', 'B']) if (!b[k] || worth(n[k]) > worth(b[k])) b[k] = n[k]; }
  const s = notes(map, b); fs.writeFileSync(new URL(map.id + '.js', dir), `// made by tools/study.mjs\nexport default ${s};\n`); console.log(map.id, Math.round(performance.now() - t) + ' ms', Math.round(s.length / 1024) + ' KB', `ways ${b.A.ways.length} + ${b.B.ways.length}, back ${b.A.back.length} + ${b.B.back.length}, places ${b.A.hold.length} + ${b.B.hold.length}`);
}
