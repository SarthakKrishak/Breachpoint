// Frame times in a real 5v5 bot match, with the player running, turning and shooting.
//   node tools/perf.mjs <map> [quality] [--sec=14] [--port=3000] [--w=1920 --h=1080] [--dyn=0] [--timer=0] [--cpu=4]
// --cpu=4: a processor four times slower
// --timer=0: as in Firefox and Safari, which do not say how long the graphics chip worked
import { launch } from './cdp.mjs';
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || `=${d}`).split('=')[1], [map = 'nightfall', quality = 'medium'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const b = await launch({ width: +arg('w', 1920), height: +arg('h', 1080), vsync: arg('vsync', 0) !== '0' });
try {
  await b.goto(`http://localhost:${arg('port', 3000)}/`); await b.until('window.__bp', 9000);
  await b.eval(`window.__bpNoLock = true; const B = __bp; Object.assign(B.settings, { fullscreen: false, quality: '${quality}', dynRes: ${arg('dyn', 1) !== '0'} }); ${arg('timer', 1) === '0' ? 'B.renderer.pipe.ext = null;' : ''} B.renderer.applyQuality(); Object.assign(B.opts, { mapId: '${map}', gameMode: '${arg('mode', 'normal')}', side: 'atk', botLevel: 'normal', size: 5, roundTime: 180 }); window.T0 = performance.now(); B.playBots()`);
  await b.until('__bp.game && __bp.game.active', 60000); const load = await b.eval('return Math.round(performance.now() - T0)');
  if (+arg('cpu', 1) > 1) await b.cmd('Emulation.setCPUThrottlingRate', { rate: +arg('cpu', 1) });
  const r = await b.eval(`const g = __bp.game, sim = g.conn.sim, I = __bp.input, info = g.r.gl.info; while (sim.phase !== 'action') sim.step(); await new Promise((r) => setTimeout(r, 2500));
    const F = [], C = [], S = [], orig = g.frame.bind(g); g.frame = (d) => { const p = sim.players.get('me'); if (p && p.alive) p.hp = 100; const t = performance.now(); g.me.yaw += Math.sin(t / 900) * d * 1.8; orig(d); C.push(performance.now() - t); S.push(g.r.pipe.scale); };
    I.held.add('forward'); const t0 = performance.now(); let last = 0, n = 0; await new Promise((done) => { const f = (t) => { if (last) F.push(t - last); last = t; const s = (performance.now() - t0) / 1000; const hold = (a, on) => I.held[on ? 'add' : 'delete'](a); hold('fire', s % 3 < 1); hold('aim', s % 6 > 3.5); if (s % 3 < 1 && n++ % 12 === 0) I.pressed = true; if (s % 2 < 0.02) { I.held[Math.random() < 0.5 ? 'add' : 'delete']('right'); I.held.add('forward'); } if (s < ${arg('sec', 14)}) requestAnimationFrame(f); else done(); }; requestAnimationFrame(f); });
    const q = (a, p) => { a = [...a].sort((x, y) => x - y); return +a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(1); }; return JSON.stringify({ frames: F.length, fps: Math.round(1000 / (F.reduce((a, x) => a + x, 0) / F.length)), p50: q(F, .5), p95: q(F, .95), p99: q(F, .99), max: q(F, 1), worst: F.map((x, i) => [Math.round(x), +(F.slice(0, i).reduce((a, y) => a + y, 0) / 1000).toFixed(1), +(C[i] || 0).toFixed(0)]).sort((x, y) => y[0] - x[0]).slice(0, 4).map((x) => x[0] + ' ms after ' + x[1] + ' s, own work ' + x[2]), over33: F.filter((x) => x > 33).length, cpu50: q(C, .5), cpu99: q(C, .99), cpuMax: q(C, 1), scale: +(S.reduce((a, x) => a + x, 0) / S.length).toFixed(2), end: +g.r.pipe.scale.toFixed(2), lite: g.r.pipe.lite, target: Math.round(g.r.pipe.target), hz: g.r.pipe.hz, draws: info.render.calls, tris: info.render.triangles, geos: info.memory.geometries, tex: info.memory.textures, heap: Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6) })`);
  console.log(map, quality, 'load', load, r); if (arg('shot', '')) await b.shot(arg('shot', ''));
} catch (e) { console.log(map, 'FAILED', e.message); }
for (const l of [...new Set(b.logs)].slice(0, 8)) console.log(l); await b.close();
