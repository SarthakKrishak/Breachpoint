// Online smoke test: N players queue, get matched, receive updates and send input.
//   node tools/nettest.js [players=2] [mode=1v1] [url=ws://localhost:3000] [gameMode=normal] [ms=26000]
import { player, wait } from './player.mjs';

const N = +(process.argv[2] || 2), mode = process.argv[3] || '1v1', url = process.argv[4] || 'ws://localhost:3000', gameMode = process.argv[5] || 'normal', ms = +(process.argv[6] || 26000);

async function one(i) {
  const r = { i, matched: false, map: null, tpCorrections: 0 }, t0 = Date.now(); let at = 0, you, tp = 0, n = 0;
  const c = await player(url, { on: {
    match(m) { c.say({ t: 'ready' }); r.matched = true; r.map = `${m.full.opts.mapId}/${m.full.opts.mode}`; you = m.you; at = Date.now(); c.bytes = c.snaps = 0; r.matchAfterSec = (at - t0) / 1000; r.players = m.full.roster.map((p) => p.name).join(', '); },
    snap(s) {
      r.phase = s.phase; r.round = s.round; for (const e of s.ev) if (e.e === 'tp' && e.id === you) { r.tpCorrections++; tp = e.n; }
      const me = s.ps.find((p) => p.id === you); if (me) c.move({ yaw: me.yaw + 0.01, pos: me.al ? [me.x, me.y, me.z] : null, tp, slot: 0, shots: ++n % 20 === 0 ? [[n, me.yaw, 0, s.tick]] : [] });
    },
  } });
  c.say({ t: 'queue', mode, gameMode, name: 'tester' + i, map: 'any' }); await wait(ms); const secs = (Date.now() - at) / 1000; c.ws.close();
  return { ...r, updatesPerSec: +(c.snaps / secs).toFixed(1), kbPerSec: +(c.bytes / 1024 / secs).toFixed(1), ping: c.rtt };
}
for (const r of await Promise.all(Array.from({ length: N }, (_, i) => one(i)))) console.log(JSON.stringify(r));
process.exit(0);
