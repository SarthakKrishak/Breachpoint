// App shell: menus, settings, matchmaking, and getting in and out of matches.
import { MAPS, MAP_LIST } from '/shared/maps.js';
import { buildWorld } from '/shared/sim.js';
import { WEAPONS, ITEMS, MODES, SIDES, PRIMARIES, SIDEARMS, opticFor } from '/shared/constants.js';
import { ARENAS } from '/shared/ranks.js';
import { SKINS, SKIN, cleanSkins } from '/shared/skins.js';
import { badge, arenaName, standing } from './badge.js';
import { Renderer } from './render.js';
import { Audio } from './audio.js';
import { Input, BINDS, BIND_GROUPS, keyName } from './input.js';
import { Game } from './game.js';
import { opticButtons, buyGrid, cash } from './hud.js';
import { PRICES } from '/shared/economy.js';
import { LocalConnection, WsConnection } from './net.js';
import { Room } from './room.js';

const $ = (id) => document.getElementById(id), $$ = (q, r = document) => [...r.querySelectorAll(q)];
// Saved values are only used where they still have the right type, so an old or damaged entry can never break the menu.
const like = (v, d) => typeof v === typeof d && (typeof v !== 'number' || Number.isFinite(v)) && Array.isArray(v) === Array.isArray(d), plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const store = (k, d) => { let s; try { s = JSON.parse(localStorage.getItem(k)); } catch { /* damaged, or a private window */ } const o = { ...d }; if (plain(s)) for (const q in s) if (!Object.hasOwn(d, q) || like(s[q], d[q])) o[q] = s[q]; return o; }, put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } };

// ───────── state
const DEFAULTS = { name: 'Operator' + Math.floor(100 + Math.random() * 900), sens: 1, adsSens: 1, hfov: 100, brightness: 1, volume: 0.7, voice: 0.8, music: 0.6, quality: 'medium', targetFps: 0, paced: 0, chipTold: false, dynRes: true, crosshair: '#7dff8a', invert: false, adsToggle: false, crouchToggle: false, radarTurn: true, leanHold: true, hrtf: true, fullscreen: true, showFps: false, usage: true, usageAsked: false, optics: {}, skins: {}, binds: {} };
const settings = store('bp_settings', DEFAULTS), save = () => put('bp_settings', settings), words = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => typeof v === 'string')); settings.binds = words(settings.binds); settings.optics = words(settings.optics); settings.skins = cleanSkins(settings.skins, ARENAS.length); if (!settings.paced) { settings.paced = 1; if (settings.targetFps === 60) settings.targetFps = 0; } /* 60 used to be the default */ if (settings.paced < 2) { settings.paced = 2; settings.leanHold = true; } /* pressing once used to be the default for leaning */ if (!PRIMARIES.includes(settings.primary)) delete settings.primary; if (!SIDEARMS.includes(settings.sidearm)) delete settings.sidearm; save();
const stats = store('bp_stats', { matches: 0, wins: 0, k: 0, d: 0 }), rank = store('bp_rank', { token: '', pts: 0, n: 0, w: 0 });
const opts = store('bp_lobby', { kind: 'bots', gameMode: 'normal', size: 5, botLevel: 'normal', roundTime: 120, roundsToWin: 5, money: 1, side: 'atk', mapId: 'nightfall', online: 'any', drill: 'move', targets: 3 }); for (const s of $$('[data-opt]')) { const k = s.dataset.opt, L = $$('button', s).map((b) => b.dataset.v); if (L.length && !L.includes(String(opts[k]))) opts[k] = isNaN(+L[0]) ? L[0] : +L[0]; } if (!MAPS[opts.mapId]) opts.mapId = 'nightfall'; if (!MAPS[opts.online]) opts.online = 'any';
const TIPS = ['Reload with a round left in the chamber: it is faster and you keep one extra bullet.', 'A flashbang does far less if you look away before it goes off.', 'Bullets keep going through drywall. Listen for footsteps and shoot through the wall.', 'A rifle round goes on behind a body. Do not stand in a line with your team mates.', 'Lean before you peek. You show less of yourself and keep both hands on the gun.', 'Leaning can work by pressing once or by holding the key. Choose under Controls.', 'Reinforced walls stop everything, breach charges included. Plan around them.', 'Crouched and walking players make almost no noise.', 'Frag grenades bounce. Bank them off a door frame.', 'Hold a frag for a second or two before you throw it, and nobody has time to run.', 'You run fastest with the knife in your hand. Have your gun out again before the next corner.', 'A stab in the back kills at once, whatever armour the other one wears.', 'Hard and Elite bots split up, fake a site and throw grenades before they come. Watch both sides.', 'Stop before you shoot. Tapping the opposite direction stops you at once.', 'Every automatic gun has its own spray pattern. Learn it, and pull the mouse the other way.', 'Every key and mouse button can be changed under Controls.', 'Throw smoke at the place you want to cross, not at your feet.', 'Fire makes people leave a corner. Be ready where they come out.', 'A smoke grenade puts out a fire at once.', 'No money for a rifle? Save it, and buy together with your team next round.', 'Close-range weapons pay the most for a kill.', 'If you survive a round, you keep your weapon, armour and grenades.', 'A defuse kit halves the time you need at the device.'];

for (const id of [opts.mapId, 'op_atk', ...MAP_LIST.map((m) => m + '_s'), ...Object.keys(WEAPONS), ...Object.keys(ITEMS), 'face_atk', 'face_def']) { const i = new Image(); i.fetchPriority = 'high'; i.src = `/assets/ui/${id}.webp`; (window.__pics ||= []).push(i); }      // before the game files queue up
let renderer, audio, input, game = null, relaunch = null, prep = null;
const canvas = $('view');
try { renderer = new Renderer(canvas, settings); } catch (e) { console.error(e); $('bg').src = '/assets/ui/nightfall.webp'; $('bg').classList.add('on'); notice('This browser could not start WebGL 2. Turn on hardware acceleration, or try a current version of Chrome, Edge or Firefox.', 0); throw e; }
audio = new Audio(settings); input = new Input(canvas, settings); const ws = new WsConnection();
function notice(t, s = 6) { const n = $('notice'); n.textContent = t; n.classList.remove('hidden'); clearTimeout(notice.t); if (s) notice.t = setTimeout(() => n.classList.add('hidden'), s * 1000); }

// The next match is built while the menu is open, so Deploy starts almost at once.
function prepare(delay = 500) {
  clearTimeout(prepare.t); prepare.t = setTimeout(() => {
    if (game) return; const R = room.p?.opts, id = R ? (R.mapId === 'any' ? null : R.mapId) : opts.kind === 'online' && opts.online === 'any' ? null : opts.kind === 'online' ? opts.online : opts.mapId, mode = !R && opts.kind === 'training' ? 'training' : (R || opts).gameMode; if (!id) { if (prep) return; } const map = MAPS[id || opts.mapId]; if (prep && prep.id === map.id && prep.mode === mode) return;
    const p = prep = { id: map.id, mode, world: buildWorld(map, mode), done: false }; p.promise = renderer.loadMap(map, p.world, mode, (v) => { p.v = v; p.on?.(v); }).then((ok) => { p.done = ok; return ok; }).catch((e) => { console.error(e); if (prep === p) prep = null; return false; });
  }, delay);
}

// ───────── screens. `current` is the only record of where the menu is; everything else follows from it.
let current = 'home', tab = 'controls', usage = null;
// every screen has its own address, so a reload stays where it was and visits can be counted per screen
const PAGES = { home: '/', play: '/play', room: '/room', armoury: '/loadout', arenas: '/arenas', guide: '/guide', settings: '/settings' };
function address() {
  const p = current === 'settings' && tab === 'controls' ? '/controls' : PAGES[current], to = p && !game && p !== location.pathname ? p + location.search : null;
  if (usage) usage.screen(!game && !room.p && !/[?&]room=/.test(location.search), to); else if (to) history.replaceState(null, '', to);
}
function show(id) {
  if (id === 'play' && room.p) id = 'room';
  if (id === 'controls') { tab = 'controls'; id = 'settings'; } else if (id === 'settings' && current !== 'settings') tab = 'video';
  current = id; input.capture = null; for (const s of $$('.screen')) s.classList.toggle('active', s.id === 'screen-' + id); document.body.classList.toggle('menu', !game); $('backdrop').classList.toggle('soft', id !== 'home'); markNav();
  if (id === 'home') home(); else if (id === 'play') lobby(); else if (id === 'room') { room.draw(); roomBg(); } else if (id === 'armoury') armoury(); else if (id === 'arenas') arenas(); else if (id === 'guide') guide(); else if (id === 'settings') buildSettings(); address();
}
const markNav = () => { const on = current === 'settings' && tab === 'controls' ? 'controls' : current === 'room' ? 'play' : current; for (const b of $$('#nav [data-go]')) b.classList.toggle('on', b.dataset.go === on); };
document.addEventListener('click', (e) => {
  audio.unlock(); const t = e.target.closest('button, a'); if (!t) return; if (t.closest('.menu, .screen, .overlay')) audio.ui('click');
  if (t.dataset.go) { e.preventDefault(); $('overlay-pause').classList.add('hidden'); show(t.dataset.go); } if ('back' in t.dataset && game) { show(null); $('overlay-pause').classList.remove('hidden'); }
});
document.addEventListener('pointerover', (e) => { const b = e.target.closest?.('#nav button, .subnav button, .menu-box button, .maps button, .go, .tile'); if (b && b !== show.over) audio.ui('over'); show.over = b; });

// ───────── home
const setBg = (id) => { const b = $('bg'), src = `/assets/ui/${id}.webp`; if (b.getAttribute('src') === src) return; b.classList.remove('on'); b.onload = () => b.classList.add('on'); b.src = src; };
const shown = () => (opts.kind === 'online' && opts.online !== 'any' ? opts.online : opts.mapId), MODE = { normal: MODES.normal.name, arena: MODES.arena.name };
function home() {
  const m = MAPS[shown()], side = opts.side === 'def' ? 'def' : 'atk'; setBg(m.id); $('quick-img').src = `/assets/ui/${m.id}_s.webp`; $('quick-t').textContent = room.p ? `Room ${room.p.code}` : opts.kind === 'online' ? 'Ranked' : opts.kind === 'room' ? 'Play with friends' : opts.kind === 'training' ? 'Training' : m.name; $('quick-s').textContent = summary(); $('hero').src = `/assets/ui/op_${side}.webp`; $('hero-name').innerHTML = badge(standing(rank.pts).i); $('hero-name').append(settings.name); $('standing').innerHTML = rankCard(rank.pts);
  const cell = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`; $('career').innerHTML = stats.matches ? `<h3>Your record</h3><dl>${cell('Matches', stats.matches)}${cell('Won', stats.wins)}${cell('Kills', stats.k)}${cell('K/D', (stats.k / Math.max(1, stats.d)).toFixed(2))}</dl>` : '<h3>Your record</h3><p>Play a match and your results appear here.</p>';
  if (!$('home-tip').textContent) $('home-tip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)]; prepare(100);
}
const DRILL = { still: 'standing targets', move: 'walking targets', fight: 'targets that shoot back' };
// badge, name and the way to the next arena
function rankCard(pts, extra = '') { const { i, a, next, f } = standing(pts); return `<div class="rank" style="--r:${a.color}">${badge(i, 'big')}<div><b>${a.name}</b>${extra || `<small>${next ? `${next.at - pts} points to ${next.name}` : 'The highest arena'}</small>`}<i class="rbar"><u style="width:${Math.round(f * 100)}%"></u></i></div><em>${pts}</em></div>`; }
function arenas() {
  const { i } = standing(rank.pts); $('ar-me').innerHTML = rankCard(rank.pts) + (rank.n ? `<p>${rank.n} ranked ${rank.n === 1 ? 'match' : 'matches'}, ${rank.w} won</p>` : '<p>You have not played a ranked match yet.</p>');
  $('ar-list').innerHTML = ARENAS.map((a, k) => `<div class="${k === i ? 'on' : ''} ${k > i ? 'later' : ''}" style="--r:${a.color}">${badge(k, 'big')}<b>${a.name}</b><small>${k === i ? 'You are here' : a.at ? `${a.at} points` : 'Everybody starts here'}</small></div>`).join('');
}
const summary = () => room.p ? room.summary() : opts.kind === 'training' ? `${opts.targets} ${opts.targets === 1 ? DRILL[opts.drill].replace('targets', 'target').replace('shoot back', 'shoots back') : DRILL[opts.drill]}` : `${opts.size}v${opts.size} ${MODE[opts.gameMode]}, ${opts.kind === 'room' ? 'private room' : opts.kind === 'online' ? (opts.online === 'any' ? 'any map' : MAPS[opts.online].name) : `${opts.botLevel} bots`}`, go = () => (room.p ? show('room') : opts.kind === 'room' ? createRoom() : opts.kind === 'online' ? findMatch() : opts.kind === 'training' ? train() : playBots());
$('quick').addEventListener('click', go); $('deploy').addEventListener('click', go);

// ───────── play
function lobby() {
  put('bp_lobby', opts); const online = opts.kind === 'online', friends = opts.kind === 'room', el = $$('.setup')[0], id = shown(), sel = online ? opts.online : opts.mapId;
  for (const k of ['online', 'room', 'bots', 'training']) el.classList.toggle(k, opts.kind === k); el.classList.toggle('arena', opts.gameMode === 'arena'); $('mode-nav').classList.toggle('hidden', opts.kind === 'training'); $('drill-level').classList.toggle('hidden', opts.drill !== 'fight'); for (const s of $$('[data-opt]')) for (const b of $$('button', s)) { const on = b.dataset.v === String(opts[s.dataset.opt]); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  $('mode-note').textContent = opts.kind === 'training' ? 'Practice alone, without rounds or a time limit.' : opts.gameMode === 'arena' ? 'Take a weapon off the table. The last team standing wins the round.' : 'Two sites. The Cinderjacks plant the device, the Gatewards stop them. Walls can be opened and reinforced.';
  const card = (k, name, note, pic) => `<button data-map="${k}" class="${k === sel ? 'on' : ''}" aria-pressed="${k === sel}" style="background-image:url(/assets/ui/${pic}.webp)"><span class="badge"><svg><use href="#i-${k}"/></svg></span><b>${name}</b><small>${note}</small></button>`;
  const key = online + sel; if (lobby.key !== key) { lobby.key = key; $('maps').innerHTML = (online ? card('any', 'Any map', 'Joins the first match with room', opts.mapId + '_s') : '') + MAP_LIST.map((k) => card(k, MAPS[k].name, MAPS[k].desc.split('. ')[0].replace(/\.$/, ''), k)).join(''); }
  $('go-sum').textContent = `${summary()}${online ? '' : `, ${MAPS[id].name}`}`; $('deploy').textContent = online ? 'Find match' : friends ? 'Create room' : 'Go'; setBg(id); prepare(600); if (online || friends) wake();
}
for (const s of $$('[data-opt]')) s.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const v = b.dataset.v; opts[s.dataset.opt] = isNaN(+v) ? v : +v; lobby(); });
$('maps').addEventListener('click', (e) => { const id = e.target.closest('button')?.dataset.map; if (!id) return; if (opts.kind === 'online') opts.online = id; if (id !== 'any') opts.mapId = id; lobby(); });
$('lobby-name').addEventListener('input', (e) => { settings.name = e.target.value.trim() || DEFAULTS.name; save(); });

// ───────── loadout
let armW = 'rifle'; const bar = (l, v, t) => `<span class="stat"><em>${l}</em><i><u style="width:${Math.round(Math.max(0.05, Math.min(1, v)) * 100)}%"></u></i><b>${t}</b></span>`;
function armoury() {
  const w = WEAPONS[armW], o = opticFor(armW, settings.optics); $('arm-list').innerHTML = buyGrid(armW, { all: true, picks: [settings.primary || 'rifle', settings.sidearm || 'pistol'] }); $('arm-img').src = `/assets/ui/${armW}_${o.id}.webp`; $('arm-img').alt = `${w.name} with ${o.name.toLowerCase()}`; $('arm-name').textContent = w.name; $('arm-cls').textContent = `${w.cls[0]}${w.cls.slice(1).toLowerCase()}, ${w.cal}`;
  $('arm-stats').innerHTML = bar('Damage', w.damage * Math.min(w.pellets, 6) / 110, w.pellets > 1 ? `${w.damage}×${w.pellets}` : w.damage) + bar('Fire rate', w.rpm / 1000, w.rpm) + bar('Magazine', w.mag / 80, w.mag) + bar('Range', w.range / 120, w.range + ' m') + bar('Mobility', (w.speedMult - 0.7) / 0.42, Math.round(w.speedMult * 100) + '%') + bar('Aiming', 1 - (w.ads - 0.1) / 0.5, Math.round(w.ads * 1000) + ' ms') + bar('Reload', 1 - (w.shell ? 2 : w.reload) / 6, (w.shell || w.reload) + ' s');
  $('arm-optics').innerHTML = opticButtons(armW, o.id); $('arm-note').textContent = armW === 'sniper' ? `Sold for ${cash(PRICES.sniper)} in ${MODE.normal}, and found on the ${MODE.arena} table.` : armW === (settings.sidearm || 'pistol') ? 'This is your sidearm.' : armW === (settings.primary || 'rifle') ? `Your main weapon. It costs ${cash(PRICES[armW])} when you play with money.` : '';
  finishes(o.id);
}
// Finishes: the standard one, those that come with an arena, and a picture of the gun made on the spot with the finish on it.
const paint = (s) => { const c = (n) => '#' + n.toString(16).padStart(6, '0'), [a, b, d] = [c(s.base), c(s.second), c(s.third)]; return ['linear-gradient(' + a + ',' + a + ')', `radial-gradient(ellipse at 22% 34%, ${b} 0 26%, transparent 27%), radial-gradient(ellipse at 72% 70%, ${d} 0 24%, transparent 25%), radial-gradient(ellipse at 88% 16%, ${b} 0 18%, transparent 19%), linear-gradient(${a}, ${a})`, `repeating-linear-gradient(125deg, ${a} 0 13px, ${b} 13px 24px)`, `repeating-linear-gradient(60deg, ${b} 0 2px, transparent 2px 13px), repeating-linear-gradient(-60deg, ${b} 0 2px, transparent 2px 13px), linear-gradient(100deg, ${a}, ${d}, ${a})`, `conic-gradient(${b} 25%, ${a} 0 50%, ${d} 0 75%, ${a} 0) 0 0 / 18px 18px`, `linear-gradient(115deg, ${a} 20%, ${b} 38%, ${d} 50%, ${b} 62%, ${a} 80%)`, `repeating-radial-gradient(ellipse at 30% 60%, ${a} 0 7px, ${b} 7px 8.5px)`, `linear-gradient(90deg, ${d}, ${b} 40%, ${a} 85%)`, `linear-gradient(75deg, transparent 48%, ${b} 48% 51%, transparent 51%), linear-gradient(-40deg, transparent 38%, ${b} 38% 40.5%, transparent 40.5%), linear-gradient(20deg, transparent 63%, ${b} 63% 65%, transparent 65%), linear-gradient(${a}, ${a})`][s.pattern]; };
function finishes(optic) {
  const ar = standing(rank.pts).i, now = cleanSkins(settings.skins, ar)[armW] || '', w = WEAPONS[armW].name; $('arm-skins').innerHTML = `<button class="skin ${now ? '' : 'on'}" data-s=""><i style="background:linear-gradient(110deg, #26282a, #44474a 50%, #1d1e20)"></i><b>Standard</b></button>` + SKINS.map((s) => `<button class="skin ${s.id === now ? 'on' : ''} ${s.arena > ar ? 'locked' : ''}" data-s="${s.id}"><i style="background:${paint(s)}"></i>${s.arena > ar ? badge(s.arena) : ''}<b>${s.name}</b></button>`).join('');
  $('skin-note').textContent = now ? `${SKIN[now].name} on the ${w}. Other players see it too.` : 'More finishes unlock with every arena you reach.'; $('skin-all').classList.toggle('hidden', !now); picture(armW, optic, now);
}
let picN = 0, picT = 0; const pics = new Map();
function picture(id, optic, skin) {
  const n = ++picN, key = [id, optic, skin].join(), img = $('arm-img'); clearTimeout(picT); if (!skin) return; if (pics.has(key)) { img.src = pics.get(key); return; }
  const make = async () => { if (n !== picN || current !== 'armoury' || game) return; if (!renderer.ready) { picT = setTimeout(make, 250); return; } const { gunPicture } = await import('./gfx/picture.js'); if (n !== picN || game || !renderer.ready) return; const url = gunPicture(renderer, id, optic, skin); if (url) { pics.set(key, url); if (pics.size > 40) pics.delete(pics.keys().next().value); img.src = url; } }; picT = setTimeout(make, 30);
}
const wear = (list) => { settings.skins = list; save(); ws.send({ t: 'skins', s: settings.skins }); armoury(); };
$('arm-skins').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const s = SKIN[b.dataset.s]; if (s && s.arena > standing(rank.pts).i) { $('skin-note').textContent = `${s.name} unlocks when you reach the ${ARENAS[s.arena].name} arena.`; return; } const { [armW]: _, ...rest } = settings.skins; wear(s ? { ...rest, [armW]: s.id } : rest); });
$('skin-all').addEventListener('click', () => { const s = settings.skins[armW]; if (s) wear(Object.fromEntries(Object.keys(WEAPONS).map((w) => [w, s]))); });
$('arm-list').addEventListener('click', (e) => { const w = e.target.closest('button')?.dataset.w; if (!w) return; armW = w; if (SIDEARMS.includes(w)) { settings.sidearm = w; save(); } else if (w !== 'sniper') { settings.primary = w; save(); } armoury(); }); $('arm-optics').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { settings.optics = { ...settings.optics, [armW]: b.dataset.o }; save(); armoury(); } });
function guide() { $('guide-keys').innerHTML = Object.entries(BINDS).map(([k, [l]]) => `<dt>${l}</dt><dd><kbd>${keyName(input.code(k))}</kbd></dd>`).join(''); for (const k of $$('[data-key]')) k.textContent = keyName(input.code(k.dataset.key)); }

// ───────── settings: tabs of rows, plus the key bindings
const pct = (v) => Math.round(v * 100) + '%', TABS = {
  video: ['Video', [['Picture', [['quality', 'Quality', { low: 'Low', medium: 'Medium', high: 'High' }, 'Low is for integrated graphics, High needs a graphics card'], ['targetFps', 'Frame rate goal', { 0: 'Same as the display', 60: '60 fps', 75: '75 fps', 90: '90 fps', 120: '120 fps', 144: '144 fps' }], ['dynRes', 'Adjust resolution to hold the frame rate'], ['hfov', 'Field of view', 80, 120, 1, (v) => v + '°'], ['brightness', 'Brightness', 0.6, 1.6, 0.05, pct], ['fullscreen', 'Fullscreen during matches', null, 'Also keeps Ctrl+W from closing the tab'], ['showFps', 'Show frame rate and ping']]]]],
  audio: ['Audio', [['Volume', [['volume', 'Master volume', 0, 1, 0.01, pct], ['voice', 'Announcer', 0, 1, 0.01, pct], ['music', 'Round music', 0, 1, 0.01, pct], ['hrtf', '3D sound for headphones']]]]],
  game: ['Game', [['Game', [['name', 'Name'], ['crosshair', 'Crosshair', { '#7dff8a': 'Green', '#ffffff': 'White', '#5ff2ff': 'Cyan', '#ffe14a': 'Yellow', '#ff6ad5': 'Pink' }], ['radarTurn', 'Radar turns with you']]]]],
  controls: ['Keyboard and mouse', [['Mouse', [['sens', 'Sensitivity', 0.1, 5, 0.05, (v) => v.toFixed(2)], ['adsSens', 'Sensitivity while aiming', 0.3, 2, 0.05, (v) => v.toFixed(2) + '×'], ['invert', 'Invert vertical axis']]], ['Hold or press once', [['adsToggle', 'Aim down sight', { false: 'Hold the button', true: 'Press once' }], ['crouchToggle', 'Crouch', { false: 'Hold the key', true: 'Press once' }], ['leanHold', 'Lean (peek)', { true: 'Hold the key', false: 'Press once' }, 'With hold, letting go brings you straight back behind cover']]]]],
};
const chip = renderer.chip(), CARD = 'If your computer also has a graphics card, let the browser use it: Windows Settings, System, Display, Graphics, choose your browser, High performance. Then restart the browser.';
function chipNote() { return chip.none ? 'Your browser draws without the graphics chip, which is slow. Turn on hardware acceleration in its settings, then restart it.' : chip.name ? `Drawn by: ${chip.name}, ${renderer.pipe.hz} pictures a second at most. ${chip.small ? 'This is the small chip inside the processor. ' + CARD : ''}` : ''; }
function applySetting(k) { save(); if (/volume|voice|music/.test(k)) audio.setVolume(); if (/quality|targetFps|dynRes/.test(k)) renderer.applyQuality(); if (k === 'crosshair') document.documentElement.style.setProperty('--xh', settings.crosshair); if (k === 'name') $('lobby-name').value = settings.name; if (k === 'usage') answer(settings.usage); }
function group(root, title) { const g = document.createElement('div'); g.className = 'sgroup'; g.innerHTML = `<h3>${title}</h3>`; root.append(g); return g; }
function buildRows(root, set) {
  for (const [title, rows] of set) {
    const g = group(root, title);
    for (const [k, label, a, b, c, fmt] of rows) {
      const l = document.createElement('label'), v = settings[k], note = typeof b === 'string' ? `<small>${b}</small>` : ''; l.className = 'set'; let h;
      if (typeof a === 'number') h = `<span class="val"><input type="range" min="${a}" max="${b}" step="${c}"><output></output></span>`; else if (a) h = `<select>${Object.entries(a).map(([q, t]) => `<option value="${q}">${t}</option>`).join('')}</select>`; else h = typeof v === 'boolean' ? '<input type="checkbox">' : '<input class="input" maxlength="16" autocomplete="off" spellcheck="false">';
      l.innerHTML = `<span>${label}${note}</span>${h}`; const i = l.querySelector('input, select'), out = l.querySelector('output'); if (i.type === 'checkbox') i.checked = v; else i.value = v; if (out) out.textContent = fmt(v);
      i.addEventListener(a && typeof a === 'object' ? 'change' : 'input', () => { settings[k] = i.type === 'checkbox' ? i.checked : typeof settings[k] === 'boolean' ? i.value === 'true' : typeof settings[k] === 'number' ? +i.value : i.value.trim() || DEFAULTS[k]; if (out) out.textContent = fmt(settings[k]); applySetting(k); }); g.append(l);
    }
  }
}
function buildSettings(note = '') {
  const root = $('settings'); root.textContent = ''; markNav(); $('set-tabs').innerHTML = Object.entries(TABS).map(([k, [n]]) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}" class="${k === tab ? 'on' : ''}">${n}</button>`).join(''); buildRows(root, TABS[tab][1]);
  $('controls-note').textContent = tab === 'controls' ? note || 'Click an action, then press the key or mouse button you want. Esc cancels.' : tab === 'video' ? chipNote() : ''; if (tab === 'controls') bindRows(root);
}
$('set-tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { input.capture = null; tab = b.dataset.tab; buildSettings(); $('screen-settings').scrollTop = 0; } });
// Every action has one key, mouse button or wheel direction. Taking one that is in use swaps the two.
function bindRows(root) {
  let g; for (const [title, list] of BIND_GROUPS) {
    g = group(root, title);
    for (const k of list) {
      const label = BINDS[k][0], d = document.createElement('div'); d.className = 'set'; d.innerHTML = `<span>${label}</span><button class="key" data-bind="${k}" aria-label="${label}: ${keyName(input.code(k))}. Change">${keyName(input.code(k))}</button>`; const b = d.lastChild; g.append(d);
      b.addEventListener('click', () => { for (const w of $$('.key.wait')) { w.classList.remove('wait'); w.textContent = keyName(input.code(w.dataset.bind)); } b.textContent = 'Press a key'; b.classList.add('wait'); b.blur(); input.capture = (c) => rebind(k, c); });
    }
  }
  const r = document.createElement('button'); r.className = 'btn'; r.id = 'controls-reset'; r.textContent = 'Reset keys'; r.addEventListener('click', () => { settings.binds = {}; input.rebuild(); save(); buildSettings('All keys are back to their defaults.'); $('screen-settings').scrollTop = 0; }); g.append(r);
}
function rebind(k, c) {
  let note = ''; if (c) { const old = input.code(k), other = Object.keys(BINDS).find((q) => q !== k && input.code(q) === c); settings.binds = { ...settings.binds, [k]: c }; if (other && old !== c) { settings.binds[other] = old; note = `${keyName(c)} is now ${BINDS[k][0].toLowerCase()}. ${BINDS[other][0]} moved to ${keyName(old)}.`; } input.rebuild(); save(); }
  const s = $('screen-settings'), y = s.scrollTop; buildSettings(note); s.scrollTop = y; $('settings').querySelector(`[data-bind="${k}"]`).focus({ preventScroll: true });
}

// ───────── visitor numbers, only if the server has a project number for them (see usage.js)
const clarity = document.querySelector('meta[name="clarity"]')?.content, answer = (yes) => { settings.usage = yes; settings.usageAsked = true; save(); $('ask').classList.add('hidden'); usage?.changed(); };
if (clarity && !navigator.globalPrivacyControl && navigator.doNotTrack !== '1') {
  TABS.game[1].push(['Privacy', [['usage', 'Count my visits and menu clicks', null, 'Helps to improve the game. Never during matches or in rooms']]]); $('privacy').classList.remove('hidden');
  const load = () => setTimeout(() => import('./usage.js').then((m) => { m.init(clarity, { get usage() { return settings.usage; }, get usageAsked() { return settings.usageAsked; }, ready: () => $('ask').classList.toggle('hidden', settings.usageAsked) }); usage = m; address(); }).catch(() => { /* blocked by the visitor's browser: fine */ }), 2000);
  if (document.readyState === 'complete') load(); else addEventListener('load', load, { once: true }); $('ask-yes').addEventListener('click', () => answer(true)); $('ask-no').addEventListener('click', () => answer(false));
}
const kindOf = (conn) => (!conn.local ? (room.p ? 'Friends' : 'Ranked') : relaunch === train ? 'Training' : 'Bots'), smooth = (g) => (g.t > 5 ? Math.round(g.rolled / g.t / 10) * 10 : undefined);

// ───────── matches
async function enterFullscreen() { window.onbeforeunload = (e) => { if (game && !game.ended) { e.preventDefault(); return ''; } }; if (!settings.fullscreen) return; try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await navigator.keyboard?.lock?.(); } catch { /* refused: the leave-page question still protects the match */ } }
function start(conn) {
  if (game) game.destroy(); clearTimeout(prepare.t); $('load-tip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)]; $('load-bar').style.transform = 'scaleX(0)'; audio.unlock(); input.off(); usage?.tell('Match started', { Match: kindOf(conn), Mode: opts.gameMode === 'arena' ? 'Showdown' : 'Breach', Map: conn.local ? opts.mapId : undefined, Bots: conn.local ? opts.botLevel : undefined, Quality: settings.quality });
  game = new Game({ renderer, audio, input, settings, conn, save, onEnd: ended }); game.takePrep = (id, mode) => { const p = prep; prep = null; return p && p.id === id && p.mode === mode ? p : null; }; game.onFail = () => { leave(); notice('Some game files could not be downloaded. Check your connection, then try again.', 0); }; show('loading'); enterFullscreen().then(() => { if (game && !game.ended) input.lock(); }); return game;
}
function playBots() { relaunch = playBots; tries++; const c = new LocalConnection({ mode: opts.gameMode, mapId: opts.mapId, teamSize: opts.size, botLevel: opts.botLevel, roundTime: opts.roundTime, roundsToWin: opts.roundsToWin, money: !!opts.money, side: opts.side }, settings.name, standing(rank.pts).i, cleanSkins(settings.skins, standing(rank.pts).i)); start(c); c.start(); }
function train() { relaunch = train; tries++; const c = new LocalConnection({ mode: 'training', mapId: opts.mapId, teamSize: opts.targets, targets: opts.targets, drill: opts.drill, botLevel: opts.botLevel, side: 'atk' }, settings.name, standing(rank.pts).i, cleanSkins(settings.skins, standing(rank.pts).i)); start(c); c.start(); }
function ended(r) { window.onbeforeunload = null; try { navigator.keyboard?.unlock?.(); } catch { /* unsupported */ } if (r.lost) { leave(); notice('The connection to the server was lost.'); return; } stats.matches++; if (r.win) stats.wins++; if (r.me) { stats.k += r.me.k; stats.d += r.me.d; } put('bp_stats', stats); usage?.tell('Match finished', { Map: game.map?.id, Result: r.win ? 'Won' : 'Not won', Fps: smooth(game) }); showGain(game.conn.local); }
// points won or lost, on the end screen
let gain = null;
function showGain(local) {
  const el = $('end-rank'); if (local || !gain) { el.innerHTML = local ? '<p class="small">Practice matches do not change your arena.</p>' : '<p class="small">This match had no real opponent, so your arena stays the same.</p>'; return; }
  const g = gain, sign = g.d >= 0 ? '+' : '−', word = g.again ? 'You have met these players often today, so the match counted for less.' : g.up ? `You reached ${arenaName(standing(rank.pts).i)}` : g.down ? `You dropped to ${arenaName(standing(rank.pts).i)}` : ''; gain = null; el.innerHTML = rankCard(rank.pts, `<small><strong class="${g.d >= 0 ? 'win' : 'lose'}">${sign}${Math.abs(g.d)} points</strong> ${word}</small>`); if (g.up) audio.say('arena', 2.2);
}
function leave() { if (game) { if (chip.small && !settings.chipTold && game.t > 40 && (renderer.pipe.lite || renderer.pipe.scale < 0.75)) { settings.chipTold = true; save(); notice(`Your browser draws the game with the small graphics chip inside the processor. ${CARD}`, 25); } if (!game.ended) usage?.tell('Match left early', { Map: game.map?.id, Fps: smooth(game) }); game.destroy(); game = null; } prep = null; window.onbeforeunload = null; try { navigator.keyboard?.unlock?.(); } catch { /* unsupported */ } if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); ws.onMessage = () => {}; show(room.p ? 'room' : 'home'); }

let qTimer = 0;
// Every online match arrives here: from the queue, a room's start button, or the next match of a room while the last one is still on screen.
ws.onOpen = () => { ws.send({ t: 'rank', token: rank.token }); ws.send({ t: 'skins', s: settings.skins }); };
ws.onRank = (m) => { Object.assign(rank, { token: m.token, pts: m.pts, n: m.n, w: m.w }); put('bp_rank', rank); if (m.change) { gain = m.change; if (m.left) { gain = null; notice(`You left a ranked match early: ${m.change.d || 'no'} points.`); } else if (game?.ended) showGain(false); } if (!game && current === 'home') home(); if (!game && current === 'arenas') arenas(); };
ws.onMatch = (m) => { gain = null; queued = false; clearInterval(qTimer); audio.ui('go'); const g = start(ws); ws.matchId = m.id; g.onMessage(m); };

// ───────── private rooms
// The game server is only asked when somebody wants to play online, and let go when nobody does: a free one sleeps after 15 quiet minutes
// and has a limited number of hours a month. Waking takes up to a minute, which this shows. `tries` tells a waiting call that it was given up.
let tries = 0, waiting = 0, queued = false, needAt = -1e9; const DOWN = 'The server cannot be reached. You can still play against bots.';
async function online() {
  audio.unlock(); needAt = performance.now(); const n = ++tries, here = () => n === tries; if (ws.live) return true;
  ws.onMessage = () => {}; waiting = n; status({ waking: true }); const t0 = performance.now(), slow = setTimeout(() => { if (!here()) return;
    show('queue'); $('q-bots').classList.remove('hidden'); $('queue-title').textContent = 'Starting the server'; $('queue-sub').textContent = 'It sleeps while nobody plays online. Waking it takes up to a minute.';
    const tick = () => { const s = (performance.now() - t0) / 1000; $('q-bar').style.transform = `scaleX(${1 - Math.exp(-s / 25)})`; $('q-text').textContent = s < 75 ? `${Math.floor(s)} seconds` : 'This takes longer than usual. Still trying.'; }; clearInterval(qTimer); qTimer = setInterval(tick, 200); tick();
  }, 900);
  const ok = await ws.reach(here); clearTimeout(slow); if (waiting === n) waiting = 0; if (!here()) return false; clearInterval(qTimer);
  needAt = performance.now(); if (!ok) { wake.not = needAt + 30000; status({ closed: true }); if (current === 'queue') show('play'); notice(DOWN); } return ok;
}
// Somebody is looking at the online options, or plays bots until the server is there: wake it in the background.
async function wake(done) {
  needAt = performance.now(); if (ws.live || wake.on || needAt < (wake.not || 0)) return; wake.on = true; status({ waking: true }); const until = needAt + 150000, ok = await ws.reach(() => performance.now() < until && document.visibilityState === 'visible'); wake.on = false;
  if (!ok) { if (!waiting) status(null); } else if (wake.tell) notice(game ? 'The server is ready. Leave this match to play online.' : 'The server is ready. You can play online now.', 10); wake.tell = false;
}
setInterval(() => { const now = performance.now(); if (waiting || wake.on || queued || room.wanted || (game && !game.conn.local && !game.ended)) needAt = now; else if (now - needAt > 120000) ws.rest(); }, 10000);
$('q-bots').addEventListener('click', () => { clearInterval(qTimer); wake.tell = true; playBots(); wake(); });
const roomBg = () => { const m = room.p.opts.mapId; setBg(m === 'any' ? opts.mapId : m); prepare(600); };
const endButtons = () => { const p = room.p; $('end-home').textContent = p ? 'Back to the room' : 'Main menu'; $('end-again').classList.toggle('hidden', !!p && !room.host); $('end-wait').classList.toggle('hidden', !p || room.host); };
async function createRoom() { if (await online()) room.create({ gameMode: opts.gameMode, size: opts.size, mapId: opts.mapId, roundTime: opts.roundTime, roundsToWin: opts.roundsToWin, money: !!opts.money, botLevel: opts.botLevel }); }
async function joinRoom(code) { if (await online()) room.join(code); }
const room = new Room({ ws, settings, on: {
  change(first) { save(); endButtons(); if (game) return; if (first) show('room'); else if (current === 'room') roomBg(); else if (current === 'home') home(); },
  closed(why) { queued = false; endButtons(); const was = game && !game.conn.local; clearInterval(qTimer); if (was) leave(); else if (current === 'room' || current === 'queue') show('play'); notice(why, 12); },
  note: notice,
} });
// The connection dropped: keep trying for a while, the server holds the place for 20 seconds or until the match ends.
ws.onDrop = async () => {
  queued = false; const code = room.wanted; if (!code || ws.retrying) { if (!code && !waiting) status(null); return; } ws.retrying = true; room.p = null; if (!game) show('home');
  for (let i = 0; i < 12 && room.wanted === code; i++) { notice('Connection lost. Reconnecting to your room…', 0); await new Promise((r) => setTimeout(r, i ? 2500 : 600)); try { await ws.connect(); $('notice').classList.add('hidden'); room.join(code); ws.retrying = false; return; } catch { /* next try */ } }
  ws.retrying = false; room.forget(); endButtons(); notice('The connection to the room was lost.');
};
$('join-form').addEventListener('submit', (e) => { e.preventDefault(); joinRoom($('join-code').value); });
$('rm-leave').addEventListener('click', () => { room.leave(); endButtons(); show('play'); });
$('rm-go').addEventListener('click', () => { audio.unlock(); room.ask(room.p.running ? 'enter' : 'start'); });
async function findMatch() {
  relaunch = () => { if (game) { game.destroy(); game = null; } findMatch(); }; if (!await online()) return;
  const mode = `${opts.size}v${opts.size}`, t0 = performance.now(); let info = null; show('queue'); $('q-bots').classList.add('hidden'); $('queue-title').textContent = 'Searching for a match'; $('queue-sub').textContent = summary(); const tick = () => { const s = (performance.now() - t0) / 1000; $('q-bar').style.transform = `scaleX(${Math.min(1, s / 15)})`; $('q-text').textContent = info ? `${info.inQueue} of ${info.need} players. ${info.busy ? 'The server is busy, your match starts as soon as there is room.' : info.fillIn > 0 ? `Bots join in ${info.fillIn} s.` : 'Starting…'}` : 'Joining the queue…'; }; clearInterval(qTimer); qTimer = setInterval(tick, 200); tick();
  ws.onMessage = (m) => { if (m.t === 'queued') info = m; if (m.t === 'disconnected') { queued = false; clearInterval(qTimer); show('play'); notice('The connection to the server was lost.'); } }; queued = true; ws.send({ t: 'queue', mode, map: opts.online, gameMode: opts.gameMode, name: settings.name });
}
$('cancel-queue').addEventListener('click', () => { tries++; queued = false; clearInterval(qTimer); if (!ws.live && !wake.on) status(null); ws.send({ t: 'cancel' }); ws.onMessage = () => {}; show('play'); });
// s: null while the server is not needed
function status(s) { const el = $('server-status'); el.className = !s || s.waking ? '' : s.closed ? 'bad' : 'ok'; el.textContent = !s ? 'Ready to play' : s.waking ? 'Starting the server' : s.closed ? 'Server offline, bots still work' : `${s.online} online`; }
ws.onStatus = status;

const resume = () => { audio.unlock(); game?.resume(); enterFullscreen(); };
$('p-resume').addEventListener('click', resume); $('prompt').addEventListener('click', resume); $('p-leave').addEventListener('click', leave); $('end-home').addEventListener('click', leave); $('end-again').addEventListener('click', () => (room.p ? room.ask('start') : relaunch?.())); $('lo-close').addEventListener('click', () => game?.resume());

// ───────── frame loop
if (matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches) notice('Breachpoint needs a mouse and keyboard. You can look around, but not play, on a touch screen.', 0);
// how often the display shows a new picture, measured while the menu is open
const beats = []; function display(ms) {
  if (ms < 200) beats.push(ms); if (beats.length < 90) return; beats.sort((a, b) => a - b); const hz = 1000 / beats[45]; beats.length = 0; const near = [60, 75, 90, 100, 120, 144, 165, 180, 240].find((r) => Math.abs(r - hz) < r * 0.05); renderer.pipe.hz = near || Math.round(Math.max(58, Math.min(240, hz)));
  if (hz < 40 && !display.told && ++display.slow > 2) { display.told = true; notice('Your browser shows only ' + Math.round(hz) + ' pictures a second. Usually its energy saver does that: plug in the charger, or turn it off in the browser settings under Performance.', 14); } if (hz >= 40) display.slow = 0;
} display.slow = 0;
let last = 0; function loop(now) { requestAnimationFrame(loop); if (!game) display(now - last); const dt = Math.min(0.25, Math.max(0, (now - last) / 1000)); last = now; if (game && game.active) { const t0 = performance.now(); game.frame(dt); const p = renderer.pipe; p.work += (performance.now() - t0 - p.work) * 0.1; } } requestAnimationFrame(loop);
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (game) leave(); notice('The graphics driver was reset. Reload the page to continue.', 0); });
document.documentElement.style.setProperty('--xh', settings.crosshair); $('lobby-name').value = settings.name; show(location.pathname === '/controls' ? 'controls' : Object.keys(PAGES).find((k) => k !== 'room' && PAGES[k] === location.pathname) || 'home'); { const code = new URLSearchParams(location.search).get('room'); if (code) { opts.kind = 'room'; joinRoom(code); } }
if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) window.__bp = { renderer, audio, input, settings, opts, stats, rank, room, get game() { return game; }, get prep() { return prep; }, playBots, train, leave };
