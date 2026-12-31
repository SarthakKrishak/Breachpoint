// Private room test: node tools/partytest.js [ws://localhost:3000]. Walks through a room's life with plain sockets.
// Start the server with PUBLIC_URL=http://localhost:3000 so that the test does not open a public tunnel.
import { player, wait, until } from './player.mjs';

const url = process.argv[2] || 'ws://localhost:3000';
let bad = 0;
const ok = (name, v, extra = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', name, extra); };
async function client(name, key = name, more) {
  const s = { name, rank: null, party: null, gone: '', note: '', ev: [], at: [] };
  const c = await player(url, { ...more, on: {
    rank(m) { s.rank = m; }, party(m) { s.party = m; }, partyGone(m) { s.gone = m.why; s.party = null; }, partyNote(m) { s.note = m.text; },
    match() { s.ev = []; }, snap(q) { s.at.push(performance.now()); s.ev.push(...q.ev); },
  } });
  Object.assign(c, s); for (const k in s) Object.defineProperty(c, k, { get: () => s[k], set: (v) => { s[k] = v; } });
  c.p = (a, more2) => c.say({ t: 'party', a, name, key, ...more2 });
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
const foe = a.last.ps.find((p) => p.id !== a.match.you); ok('nothing about the opponent beyond what can be seen', foe.p0 === null && foe.m === 0 && foe.r === 0 && foe.fg === 0 && a.last.ps.find((p) => p.id === a.match.you).p1 === 'pistol');
a.at = []; await wait(5000);
const gap = a.at.slice(1).map((t, i) => t - a.at[i]).sort((p, q) => p - q), q = (p) => gap[Math.floor(gap.length * p)].toFixed(1);
ok('updates arrive evenly', +q(0.99) < 26 && gap.length > 290, `${(gap.length / 5).toFixed(1)}/s, gaps p1 ${q(0.01)} p50 ${q(0.5)} p99 ${q(0.99)} ms`);

const was = b.match.you; b.ws.terminate(); await until(() => a.ev.some((e) => e.e === 'roster' && e.list.some((r) => r.id === was && r.bot)));
ok('a bot covers a dropped player', a.ev.some((e) => e.e === 'roster' && e.list.some((r) => r.id === was && r.bot)));
let ben; const B = () => ben, b2 = await client('Ben'); b2.p('join', { code }); await until(() => b2.party); ok('dropped player finds the room again', b2.party?.running && b2.party.members.length === 2);
b2.p('enter'); await until(() => b2.match && b2.last); ok('and gets the same seat back', b2.match?.you === was && !b2.match.full.roster.find((r) => r.id === was).bot);
await until(() => b2.ev.some((e) => e.e === 'tp' && e.id === was)); const tp = b2.ev.find((e) => e.e === 'tp' && e.id === was), me = () => b2.last.ps.find((p) => p.id === was);
b2.say({ t: 'in', mx: 0, mz: 0, yaw: 1.25, pitch: 0, pos: [tp.x, tp.y, tp.z], tp: tp.n }); await wait(150); ok('and controls it', Math.abs(me().yaw - 1.25) < 0.01, `yaw ${me().yaw}`);

{ const id = a.match.id, again = await client('Ben'); a.say({ t: 'leave', m: id }); await until(() => a.party.members.some((m) => !m.playing)); again.p('join', { code }); await until(() => again.party && b2.gone); await wait(200); ok('the last player opening the room in the same tab again does not end the match', again.party?.running && /another tab/.test(b2.gone), b2.gone); again.p('enter'); await until(() => again.match && again.last); ok('and they are back in their seat', again.match?.id === id && again.match.you === was); b2.ws.close(); a.p('enter'); await until(() => a.party.members.every((m) => m.playing)); ben = again; }
a.say({ t: 'leave', m: 'r0' }); await wait(120); ok('a late leave for an older match is ignored', a.party.members[0].playing);
a.say({ t: 'leave', m: a.match.id }); B().say({ t: 'leave', m: B().match.id }); await until(() => !a.party.running); ok('everybody left: back in the lobby', !a.party.running && a.party.members.every((m) => !m.playing));

a.p('set', { opts: { size: 3 } }); await until(() => a.party.opts.size === 3); a.p('cpu', { team: -1 }); await until(() => a.party.cpus.length === 4); ok('host fills the empty places', a.party.cpus.length === 4 && new Set(a.party.cpus.map((c) => c.name)).size === 4);
a.p('nocpu', { id: a.party.cpus[0].id }); await until(() => a.party.cpus.length === 3); ok('host removes one CPU', a.party.cpus.length === 3);
a.p('set', { opts: { size: 2 } }); await until(() => a.party.opts.size === 2); ok('smaller teams drop CPUs, not people', a.party.members.length === 2 && a.party.cpus.length === 2, `${a.party.cpus.length} CPUs`); a.match = B().match = null; a.p('start'); await until(() => a.match && B().match);
ok('2v2 with two CPUs', a.match?.full.roster.length === 4 && a.match.full.roster.filter((r) => r.bot).length === 2);
x.p('join', { code }); await until(() => x.party); x.p('enter'); await until(() => x.match); ok('late friend takes a bot seat', x.match && x.match.full.roster.length === 4 && x.match.full.roster.filter((r) => r.bot).length === 1);
a.p('kick', { id: x.party.you }); x.gone = ''; await until(() => x.gone); ok('host removes a player', /removed/.test(x.gone) && a.party.members.length === 2, x.gone);
x.gone = ''; x.p('join', { code }); await until(() => x.gone); ok('and they cannot come straight back', /few minutes/.test(x.gone) && !x.party && a.party.members.length === 2, x.gone);
a.p('leave'); await until(() => B().party.members.length === 1); ok('host leaves, the next player is host', B().party.host === B().party.you);
B().p('leave'); for (const c of [a, B(), x]) c.ws.close();
// Breach with money on the harbour map: buying, prices, finishes and what the other side may know
const m1 = await client('Moe'), m2 = await client('Mia'); m1.say({ t: 'skins', s: { pistol: 'sand', rifle: 'fracture', nonsense: 'sand' } }); m1.p('create', { opts: { size: 1, gameMode: 'normal', mapId: 'breakwater', money: true } }); await until(() => m1.party);
m2.p('join', { code: m1.party.code }); await until(() => m2.party); m1.p('start'); await until(() => m1.match && m2.match); m1.say({ t: 'ready' }); m2.say({ t: 'ready' }); await until(() => m1.last?.phase === 'prep', 9000);
const mine = () => m1.last.ps.find((p) => p.id === m1.match.you), hers = () => m1.last.ps.find((p) => p.id === m2.match.you); ok('a match with money on the harbour map', m1.match.full.opts.mapId === 'breakwater' && mine().mo === 800 && mine().p1 === 'pistol' && !mine().p0, `$${mine().mo}`);
m1.say({ t: 'buy', i: 'rifle', n: 1 }); m1.say({ t: 'buy', i: 'smoke', n: 1 }); m1.say({ t: 'buy', i: 'toString', n: 1 }); m1.say({ t: 'buy' }); await until(() => mine().sm === 1); ok('buys what the money allows, nothing else', mine().sm === 1 && !mine().p0 && mine().mo === 500, `$${mine().mo}`);
m1.say({ t: 'buy', i: 'smoke', n: -1 }); await until(() => mine().sm === 0); ok('and gets it back when it is returned', mine().mo === 800); ok('the other side does not learn about the money', !hers().mo && !hers().vs, JSON.stringify([hers().mo, hers().vs]));
ok('finishes: only what the arena includes', JSON.stringify(m2.last.sk?.[m1.match.you]) === '{"pistol":"sand"}', JSON.stringify(m2.last.sk)); m1.p('leave'); m2.p('leave'); for (const c of [m1, m2]) c.ws.close();
// arena points: a record is only accepted with the server's signature
const r1 = await client('Rae'); await until(() => r1.rank); ok('new player starts at 0', r1.rank.pts === 0 && r1.rank.token.split('.').length === 5);
const r2 = await client('Rio', 'Rio', { rank: r1.rank.token.replace(/^(\w+)\.0\./, '$1.1900.') }); await until(() => r2.rank); ok('a forged record is worth nothing', r2.rank.pts === 0);
const r3 = await client('Rue', 'Rue', { rank: r1.rank.token }); await until(() => r3.rank); ok('a real record comes back', r3.rank.token === r1.rank.token); for (const c of [r1, r2, r3]) c.ws.close();
const o1 = await client('Old', 'Old', { version: 'before' }); o1.p('create'); await until(() => o1.gone); ok('an outdated page is told to reload', /Reload/.test(o1.gone) && !o1.party, o1.gone); o1.ws.close();
console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
