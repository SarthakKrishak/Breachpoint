// Private room test: node tools/partytest.js [ws://localhost:3000]. Walks through a room's life with plain sockets.
// Start the server with PUBLIC_URL=http://localhost:3000 so that the test does not open a public tunnel.
import WebSocket from 'ws';
import { decodeSnap } from '../shared/protocol.js';

const url = process.argv[2] || 'ws://localhost:3000';
let bad = 0;
const ok = (name, v, extra = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', name, extra); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = f(); if (v) return v; await wait(20); } return null; };
async function client(name, key = name) {
  const ws = new WebSocket(url), c = { name, ws, party: null, match: null, snaps: [], ev: [], gone: '', note: '', at: [], say: (m) => ws.send(JSON.stringify(m)) };
  c.p = (a, more) => c.say({ t: 'party', a, name, key, ...more });
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'rank') c.rank = m; else if (m.t === 'party') c.party = m; else if (m.t === 'partyGone') { c.gone = m.why; c.party = null; } else if (m.t === 'partyNote') c.note = m.text;
    else if (m.t === 'match') { c.match = m; c.snaps = []; c.ev = []; } else if (m.t === 'S') { c.last = decodeSnap(m); c.snaps.push(c.last.tick); c.at.push(performance.now()); c.ev.push(...c.last.ev); }
  });
  await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
  return c;
}

const a = await client('Ana'), b = await client('Ben'), x = await client('Cy');
a.p('create', { opts: { size: 1, gameMode: 'arena', mapId: 'dune', roundsToWin: 2, size2: 9, botLevel: 'nope' } });
await until(() => a.party); const code = a.party?.code;
ok('room created', /^[A-Z2-9]{5}$/.test(code), `${code} ${JSON.stringify(a.party.opts)} ${JSON.stringify(a.party.links)}`);
ok('bad options ignored', a.party.opts.botLevel === 'normal' && !('size2' in a.party.opts));
a.p('start'); await until(() => a.note); ok('cannot start without an opponent', /Both teams/.test(a.note) && !a.match, a.note);
a.p('cpu', { team: 0 }); await wait(120); ok('a full team takes no CPU', a.party.cpus.length === 0);
a.p('cpu', { team: 1 }); await until(() => a.party.cpus.length); ok('host adds a CPU', a.party.cpus.length === 1 && a.party.cpus[0].team === 1, a.party.cpus[0]?.name);
b.p('join', { code: 'zzzzz' }); await until(() => b.gone); ok('unknown code refused', /no room/.test(b.gone), b.gone);
b.p('join', { code: ` ${code.toLowerCase()} ` }); await until(() => b.party); ok('friend joins, code in any case', b.party?.members.length === 2 && b.party.members[1].team === 1); ok('and takes the seat of the CPU', b.party.cpus.length === 0);
x.p('join', { code }); await until(() => x.gone); ok('third player refused in 1v1', /full/.test(x.gone), x.gone);
b.p('set', { opts: { size: 5 } }); b.p('start'); b.p('kick', { id: a.party.you }); b.p('swap'); b.p('cpu', { team: -1 }); await wait(200); ok('guests cannot change, start, swap, kick or add CPUs', a.party.members[0].team === 0 && b.party.opts.size === 1 && !b.match && b.party.members.length === 2);
ok('keys are never sent out', !JSON.stringify(b.party).includes('key'));

a.p('start'); await until(() => a.match && b.match); ok('both enter the same match', a.match.id === b.match?.id && a.match.full.roster.length === 2 && a.match.full.opts.mapId === 'dune');
a.say({ t: 'ready' }); await wait(4200); ok('waits for the player still loading', a.last.phase === 'warmup' && a.ev.some((e) => e.e === 'wait' && e.n === 1), a.last.phase);
b.say({ t: 'ready' }); ok('starts once everybody has loaded', await until(() => a.last.phase === 'prep', 7000), a.last.phase);
a.at = []; await wait(5000);
const gap = a.at.slice(1).map((t, i) => t - a.at[i]).sort((p, q) => p - q), q = (p) => gap[Math.floor(gap.length * p)].toFixed(1);
ok('updates arrive evenly', +q(0.99) < 26 && gap.length > 290, `${(gap.length / 5).toFixed(1)}/s, gaps p1 ${q(0.01)} p50 ${q(0.5)} p99 ${q(0.99)} ms`);

const was = b.match.you; b.ws.terminate(); await until(() => a.ev.some((e) => e.e === 'roster' && e.list.some((r) => r.id === was && r.bot)));
ok('a bot covers a dropped player', a.ev.some((e) => e.e === 'roster' && e.list.some((r) => r.id === was && r.bot)));
const b2 = await client('Ben'); b2.p('join', { code }); await until(() => b2.party); ok('dropped player finds the room again', b2.party?.running && b2.party.members.length === 2);
b2.p('enter'); await until(() => b2.match && b2.last); ok('and gets the same seat back', b2.match?.you === was && !b2.match.full.roster.find((r) => r.id === was).bot);
await until(() => b2.ev.some((e) => e.e === 'tp' && e.id === was)); const tp = b2.ev.find((e) => e.e === 'tp' && e.id === was), me = () => b2.last.ps.find((p) => p.id === was);
b2.say({ t: 'in', mx: 0, mz: 0, yaw: 1.25, pitch: 0, pos: [tp.x, tp.y, tp.z], tp: tp.n }); await wait(150); ok('and controls it', Math.abs(me().yaw - 1.25) < 0.01, `yaw ${me().yaw}`);

a.say({ t: 'leave', m: 'r0' }); await wait(120); ok('a late leave for an older match is ignored', a.party.members[0].playing);
a.say({ t: 'leave', m: a.match.id }); b2.say({ t: 'leave', m: b2.match.id }); await until(() => !a.party.running); ok('everybody left: back in the lobby', !a.party.running && a.party.members.every((m) => !m.playing));

a.p('set', { opts: { size: 3 } }); await until(() => a.party.opts.size === 3); a.p('cpu', { team: -1 }); await until(() => a.party.cpus.length === 4); ok('host fills the empty places', a.party.cpus.length === 4 && new Set(a.party.cpus.map((c) => c.name)).size === 4);
a.p('nocpu', { id: a.party.cpus[0].id }); await until(() => a.party.cpus.length === 3); ok('host removes one CPU', a.party.cpus.length === 3);
a.p('set', { opts: { size: 2 } }); await until(() => a.party.opts.size === 2); ok('smaller teams drop CPUs, not people', a.party.members.length === 2 && a.party.cpus.length === 2, `${a.party.cpus.length} CPUs`); a.match = b2.match = null; a.p('start'); await until(() => a.match && b2.match);
ok('2v2 with two CPUs', a.match?.full.roster.length === 4 && a.match.full.roster.filter((r) => r.bot).length === 2);
x.p('join', { code }); await until(() => x.party); x.p('enter'); await until(() => x.match); ok('late friend takes a bot seat', x.match && x.match.full.roster.length === 4 && x.match.full.roster.filter((r) => r.bot).length === 1);
a.p('kick', { id: x.party.you }); x.gone = ''; await until(() => x.gone); ok('host removes a player', /removed/.test(x.gone) && a.party.members.length === 2, x.gone);
a.p('leave'); await until(() => b2.party.members.length === 1); ok('host leaves, the next player is host', b2.party.host === b2.party.you);
b2.p('leave'); for (const c of [a, b2, x]) c.ws.close();
// arena points: a record is only accepted with the server's signature
const r1 = await client('Rae'); r1.say({ t: 'rank', token: '' }); await until(() => r1.rank); ok('new player starts at 0', r1.rank.pts === 0 && r1.rank.token.split('.').length === 5);
const r2 = await client('Rio'); r2.say({ t: 'rank', token: r1.rank.token.replace(/^(\w+)\.0\./, '$1.1900.') }); await until(() => r2.rank); ok('a forged record is worth nothing', r2.rank.pts === 0);
const r3 = await client('Rue'); r3.say({ t: 'rank', token: r1.rank.token }); await until(() => r3.rank); ok('a real record comes back', r3.rank.token === r1.rank.token); for (const c of [r1, r2, r3]) c.ws.close();
console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
