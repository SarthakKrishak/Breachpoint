// A player without a screen, for the online tests: connects like the browser does, answers the server's probes and decodes updates.
import WebSocket from 'ws';
import { SnapReader, InputWriter } from '../shared/protocol.js';

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (f, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = f(); if (v) return v; await wait(20); } return null; };

// on: { any message type: fn(message), snap: fn(snapshot, bytes) }. Resolves once the server has said hello.
export function player(url, { on = {}, rank = true, headers, version } = {}) {
  const ws = new WebSocket(url, { headers }), c = { ws, reader: new SnapReader(), writer: new InputWriter(), match: null, last: null, bytes: 0, snaps: 0, rtt: 0 };
  c.say = (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
  c.move = (i) => { const t = c.writer.message({ yaw: 0, pitch: 0, h: 1.8, ...i }, performance.now() / 1000); if (t && ws.readyState === 1) ws.send(t); };
  ws.binaryType = 'arraybuffer';
  return new Promise((res, rej) => {
    ws.on('error', rej); ws.on('unexpected-response', (q, r) => rej(new Error('refused ' + r.statusCode)));
    ws.on('message', (d, binary) => {
      if (binary) { c.bytes += d.byteLength; c.snaps++; const s = c.reader.read(d); if (s) { c.last = s; on.snap?.(s, d.byteLength); } return; }
      const m = JSON.parse(d.toString()); if (m.t === 'pg') { c.rtt = m.r; return c.say({ t: 'po', n: m.n }); }
      if (m.t === 'match') { c.match = m; c.last = null; c.reader = new SnapReader(); c.writer = new InputWriter(); }
      if (m.t === 'hello') { c.hello = m; if (rank !== false) c.say({ t: 'rank', token: typeof rank === 'string' ? rank : '', v: version ?? m.v }); res(c); }
      on[m.t]?.(m);
    });
  });
}
