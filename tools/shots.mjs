// Renders fixed views of the maps, weapons and operators to image files.
//   node tools/shots.mjs <outDir> [name filter] [--q=low|medium|high] [--port=3000]
import { launch } from './cdp.mjs';
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || `=${d}`).split('=')[1], [out = 'shots', filter = ''] = process.argv.slice(2).filter((a) => !a.startsWith('--')), re = new RegExp(filter || '.');
const EYE = 1.62, VIEWS = {
  nightfall: { street: [-26, EYE, -20, -2.3, 0], yard: [21, EYE, -9, 2.2, 0.02], front: [0, EYE, -20, Math.PI, 0.05], hall: [-15, EYE, 0, -2.4, 0], siteA: [10, EYE, 14, 0.8, -0.05], top: [0, 48, 34, 0, -0.95] },
  dune: { mid: [3.5, EYE, -27, 2.9, 0], court: [-16, EYE, -14, -2.2, 0.03], arch: [8, EYE, 2, 2.2, 0], in: [-14, EYE, 6, -2.4, 0], street: [24, EYE, -20, 2.5, 0.05], top: [0, 52, 40, 0, -0.95] },
  highrise: { lobby: [-24, EYE, -16, -2.2, 0], corridor: [-26, EYE, 0, -Math.PI / 2, 0], office: [10, EYE, -14, 2.4, 0], meeting: [18, EYE, -12, -2.2, -0.05], servers: [16, EYE, 8, -2.4, -0.05], kitchen: [17, EYE, -12, -0.62, -0.2], window: [-20, EYE, 18, 0.7, 0.02] },
  breakwater: { road: [-20, EYE, -17, -1.9, 0.05], quay: [34, EYE, -30, Math.PI - 0.12, 0.12], yard: [26, EYE, 4, 1.7, 0], hall: [-28.5, EYE, 0.5, -2.5, 0], spawn: [2, EYE, -29, Math.PI, 0.04], west: [-34, EYE, 28, -0.35, 0.05], cranes: [6, EYE, -24, -2.1, 0.3], top: [0, 50, 40, 0, -0.95] },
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
