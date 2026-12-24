// Online smoke test: N clients queue, get matched, receive snapshots, send inputs.
import WebSocket from 'ws';
import { decodeSnap } from '../shared/protocol.js';

const N = +(process.argv[2] || 2);
const mode = process.argv[3] || '1v1';
const url = process.argv[4] || 'ws://localhost:3000';
const gameMode = process.argv[5] || 'normal';
const results = [];

function client(i) {
  return new Promise((resolve) => {
    const ws = new WebSocket(url);
    const r = { i, matched: false, snaps: 0, map: null, phase: null, myTeam: null, tps: 0, t0: Date.now(), matchAt: 0 };
    results.push(r);
    let seq = 0;
    ws.on('open', () => ws.send(JSON.stringify({ t: 'queue', mode, gameMode, name: 'tester' + i, map: 'any' })));
    ws.on('message', (d) => {
      r.bytes = (r.bytes || 0) + d.length;
      let m = JSON.parse(d);
      if (m.t === 'S') m = decodeSnap(m);
      if (m.t === 'match') {
        ws.send('{"t":"ready"}');
        r.matched = true; r.map = m.full.opts.mapId + '/' + m.full.opts.mode; r.you = m.you; r.matchAt = (Date.now() - r.t0) / 1000;
        r.players = m.full.roster.map((p) => p.name).join(', ');
      }
      if (m.t === 's') {
        r.snaps++;
        r.phase = m.phase; r.round = m.round;
        const me = m.ps.find((p) => p.id === r.you);
        if (me) {
          // walk forward and shoot
          seq++;
          ws.send(JSON.stringify({ t: 'in', mx: 0, mz: 0, fire: seq % 20 < 5, fireSeq: seq, yaw: me.yaw, pitch: 0, pos: [me.x, me.y, me.z], viewTick: m.tick, tp: r.tp || 0 }));
        }
        for (const e of m.ev) if (e.e === 'tp' && e.id === r.you) { r.tps++; r.tp = e.n; }
      }
    });
    setTimeout(() => { ws.close(); resolve(r); }, +(process.argv[6] || 26000));
  });
}

const all = await Promise.all(Array.from({ length: N }, (_, i) => client(i)));
for (const r of all) console.log(JSON.stringify({ i: r.i, matched: r.matched, matchAfterSec: r.matchAt, map: r.map, snaps: r.snaps, phase: r.phase, round: r.round, tpCorrections: r.tps, snapsPerSec: +(r.snaps / ((Date.now() - r.t0) / 1000 - r.matchAt)).toFixed(1), kbPerSec: +((r.bytes / 1024) / ((Date.now() - r.t0) / 1000)).toFixed(1), roster: r.players }));
process.exit(0);
