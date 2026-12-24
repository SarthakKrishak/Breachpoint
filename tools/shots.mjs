// Renders fixed views of the maps, weapons and operators to image files.
//   node tools/shots.mjs <outDir> [name filter] [--q=low|medium|high] [--port=3000]
import { launch } from './cdp.mjs';
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || `=${d}`).split('=')[1], [out = 'shots', filter = ''] = process.argv.slice(2).filter((a) => !a.startsWith('--')), re = new RegExp(filter || '.');
const EYE = 1.62, VIEWS = {
  nightfall: { spawn: [-6, EYE, -44, 2.6, 0], road: [-40, EYE, -18, -1.75, 0.03], front: [8, EYE, -24.6, 2.5, 0.05], hall: [-15, EYE, -8, -2.4, 0], garage: [-30, EYE, -0.6, 2.4, -0.03], yard: [29.6, EYE, 6, -2.2, 0.03], alley: [-25, EYE, 27, 0.2, 0.05], back: [-14, EYE, 26.4, -1.5, 0.05], top: [0, 66, 52, 0, -0.93] },
  dune: { spawn: [6, EYE, -45, 2.6, 0], street: [-20, EYE, -26, -1.9, 0.03], court: [0, EYE, -16.4, 3.0, 0.03], house: [-14, EYE, -2, -2.4, 0], ruins: [-31, EYE, 22.6, 0.75, 0], market: [31, EYE, 18.8, -0.9, 0], west: [-51, EYE, -6, -2.9, 0.04], back: [23, EYE, 25, 1.2, 0.05], top: [0, 68, 56, 0, -0.93] },
  highrise: { lobby: [-8, EYE, -27, -0.9, 0], reception: [-12, EYE, -12, -0.75, 0], ring: [-11.6, EYE, 10, -0.05, 0], lifts: [-9.6, EYE, 1.2, -1.5, 0], office: [-14.4, EYE, -23, 1.15, 0], siteA: [-20.4, EYE, 4, 2.0, -0.03], servers: [21, EYE, 2, -2.3, -0.03], cafe: [12, EYE, 25, 0.9, -0.03], kitchen: [14, EYE, -21, -0.8, -0.05], window: [-27, EYE, 33, 0.7, 0.02] },
  breakwater: { spawn: [-4, EYE, -45, 2.9, 0.02], road: [-20, EYE, -23, -1.75, 0.05], quay: [51, EYE, -30, 2.95, 0.12], yard: [39, EYE, 7, 1.7, 0], hall: [-42.5, EYE, 3.5, -2.5, 0], customs: [-11, EYE, 2, -1.2, 0], lane: [-14, EYE, 14, 0.12, 0.03], stacks: [23.6, EYE, -25, -0.6, 0.1], cranes: [22, EYE, -24, -2.1, 0.3], top: [0, 64, 54, 0, -0.93] },
};
const b = await launch({ width: 1600, height: 900 });
try {
  await b.goto(`http://localhost:${arg('port', 3000)}/dev.html?debug&q=${arg('q', 'medium')}`); await b.until('window.ready', 8000);
  for (const [id, views] of Object.entries(VIEWS)) {
    if (!Object.keys(views).some((v) => re.test(`${id}-${v}`))) continue;
    const ms = await b.eval(`const t = performance.now(); await load('${id}'); return Math.round(performance.now() - t)`);
    for (const [v, a] of Object.entries(views)) if (re.test(`${id}-${v}`)) { await b.eval(`view(${a.join()})`); await b.shot(`${out}/${id}-${v}.jpg`); }
    console.log(id, `loaded in ${ms} ms`, await b.eval('return JSON.stringify({ ...r.gl.info.render, ...r.gl.info.memory, prog: r.gl.info.programs.length, expo: +r.pipe.u.exposure.value.toFixed(2) })'));
  }
} catch (e) { console.log('FAILED', e.message); }
for (const l of [...new Set(b.logs)]) console.log(l);
await b.close();
