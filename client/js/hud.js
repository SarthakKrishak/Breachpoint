// Match HUD. Elements are looked up once and only touched when their value changes.
import { WEAPONS, OPTICS, ITEMS, NADES, NADE_SLOTS, KNIFE, SIDEARMS, held, opticFor } from '/shared/constants.js';
import { PRICES, GEAR, CARRY } from '/shared/economy.js';
import { reaches } from '/shared/movement.js';
import { badge, arenaName } from './badge.js';
import { keyName } from './input.js';

const $ = (id) => document.getElementById(id), esc = (t) => String(t).replace(/[<>&"]/g, ''), icon = (n) => `<svg><use href="#i-${n}"/></svg>`;
export const fmtTime = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const ICONS = { breach: 'breach', device: 'device', melee: 'knife', knife: 'knife', frag: 'frag', flash: 'flash', smoke: 'smoke', fire: 'fire' }, COUNT = { frag: 'fg', flash: 'fl', smoke: 'sm', fire: 'fi' };
export const cash = (n) => '$' + String(n).replace(/\B(?=(\d{3})+$)/g, ',');
export const REASONS = { eliminated: 'All opponents eliminated', time: 'The time ran out', timeAlive: 'More players left when the time ran out', timeHealth: 'More health left when the time ran out', draw: 'Both teams are even', detonated: 'The device detonated', defused: 'The device was defused' };

export class Hud {
  constructor(g) {
    this.g = g; this.v = {}; this.el = {}; this.timers = new Set(); this.slow = 0; this.mmT = 0; this.cards = new Map();
    for (const e of document.querySelectorAll('#hud [id]')) this.el[e.id] = e; this.el.hud = $('hud'); this.dmg = [...document.querySelectorAll('.dmg-ind')]; this.dmgI = 0; this.ctx = this.el.minimap.getContext('2d'); for (const id of ['killfeed', 'us-cards', 'them-cards']) this.el[id].textContent = ''; for (const id of ['center', 'banner', 'hint', 'progress', 'objective', 'spectate', 'cook', 'lineup']) this.show(id, false);
    this.el.hud.classList.remove('hidden');
  }
  destroy() { this.el.hud.classList.add('hidden'); this.timers.forEach(clearTimeout); }
  text(id, v) { if (this.v[id] !== v) { this.v[id] = v; this.el[id].textContent = v; } }
  html(id, v) { if (this.v[id] !== v) { this.v[id] = v; this.el[id].innerHTML = v; } }
  attr(id, a, v) { const k = id + '@' + a; if (this.v[k] !== v) { this.v[k] = v; this.el[id].setAttribute(a, v); } }
  cls(id, c, on) { const k = id + '.' + c; on = !!on; if (this.v[k] !== on) { this.v[k] = on; this.el[id].classList.toggle(c, on); } }
  side(id, s) { this.cls(id, 'atk', s === 'atk'); this.cls(id, 'def', s === 'def'); }
  show(id, on) { this.cls(id, 'hidden', !on); }
  width(id, f) { f = Math.round(f * 200) / 200; const k = id + ':w'; if (this.v[k] !== f) { this.v[k] = f; this.el[id].style.transform = `scaleX(${f})`; } }
  anim(id, c = 'show') { const e = this.el[id]; e.classList.remove(c); void e.offsetWidth; e.classList.add(c); }
  after(s, fn) { const t = setTimeout(() => { this.timers.delete(t); fn(); }, s * 1000); this.timers.add(t); return t; }
  later(k, s, fn) { const t = this.v['t' + k]; clearTimeout(t); this.timers.delete(t); this.v['t' + k] = this.after(s, fn); }

  hit(head, kill) { const e = this.el.hitmarker; e.className = (head ? 'head ' : '') + (kill ? 'kill' : ''); this.anim('hitmarker'); }
  damage(rel) { const e = this.dmg[this.dmgI = (this.dmgI + 1) % this.dmg.length]; e.style.setProperty('--a', `${-rel}rad`); e.classList.remove('show'); void e.offsetWidth; e.classList.add('show'); }
  center(t, s, sub = '') { this.text('center-t', t); this.text('center-s', sub); this.show('center', true); this.later('c', s, () => this.show('center', false)); }
  // money coming in: the amount rises from the total and fades. Several at once are added up.
  earned(n) { this.got = (this.gotAt && performance.now() - this.gotAt < 900 ? this.got : 0) + n; this.gotAt = performance.now(); this.text('money-up', '+' + cash(this.got)); this.anim('money-up'); }
  // the fuse of a grenade in the hand: a ring that burns down around the crosshair
  cook(left, fuse) { const on = left > 0; this.show('cook', on); if (!on) return; const k = Math.round(left / fuse * 100); if (this.v.ck !== k) { this.v.ck = k; this.el['cook-ring'].style.strokeDashoffset = 100 - k; } this.text('cook-t', left.toFixed(1)); this.cls('cook', 'hot', left < 1.3); }
  // who is playing, shown before the first round
  lineup(on) {
    this.show('lineup', on); if (!on || !this.g.latest) return; const g = this.g, us = g.me.team, team = (t) => { const q = g.latest.sides[t]; return `<div class="lu ${q}"><h3><svg><use href="#i-${q}"/></svg>${g.sideName(q)}</h3>${g.roster.filter((r) => r.team === t).map((r) => `<div class="lc ${r.id === g.myId ? 'me' : ''}">${r.ar >= 0 ? badge(r.ar) : `<img src="/assets/ui/face_${q}.webp" alt="">`}<span><b>${esc(r.name).replace(' [BOT]', '')}</b><small>${r.ar >= 0 ? arenaName(r.ar) + ' arena' : 'CPU'}</small></span></div>`).join('')}</div>`; };
    this.html('lineup', `${team(us)}<div class="vs">VS<small>${esc(g.map.name)}</small></div>${team(1 - us)}`);
  }
  arenaBadge(id) { const r = this.g.roster.find((x) => x.id === id); return r && r.ar >= 0 ? badge(r.ar) : ''; }
  // round result: which side won, why, and who did the most for it
  result(side, title, sub, mvp, s) {
    this.show('center', false); this.text('banner-t', title); this.text('banner-s', sub); this.attr('banner-em', 'href', `#i-${side || 'def'}`); this.side('banner', side);
    this.html('mvp', mvp ? `<img src="/assets/ui/face_${side}.webp" alt="">${mvp.badge || ''}<span><b>${esc(mvp.name)}</b> ${mvp.why}</span>` : ''); this.show('banner', true); this.anim('banner', 'in'); this.later('b', s, () => this.show('banner', false));
  }
  kill(e) {
    const g = this.g, me = e.a === g.myId || e.v === g.myId, b = (id) => `<b class="${g.sideOf(id)}">${esc(g.nameOf(id))}</b>`, d = document.createElement('div'); d.className = 'kf' + (me ? ' me' : '');
    d.innerHTML = `${e.a && e.a !== e.v ? b(e.a) : ''}${WEAPONS[e.w] ? `<img src="/assets/ui/${e.w}.webp" alt="${WEAPONS[e.w].name}">` : icon(ICONS[e.w] || 'skull')}${e.h ? icon('head') : ''}${b(e.v)}`;
    const kf = this.el.killfeed; kf.appendChild(d); while (kf.children.length > 6) kf.firstChild.remove(); this.after(6.5, () => d.remove());
  }

  update(dt, ms, alive, spec) {
    const g = this.g, s = g.latest, us = g.me.team, them = 1 - us, arena = g.arena, side = s.sides[us], dev = s.dev && s.dev.s === 'planted' ? s.dev : null, live = s.phase === 'action';
    this.text('time', g.training ? fmtTime(g.tr.t) : fmtTime(dev ? dev.left : s.pt)); this.cls('time', 'danger', dev || (live && !g.training && s.pt < 15));
    if (ms) {
      const def = held(ms.w), hp = Math.max(0, ms.hp), mag = def.item ? (COUNT[ms.w] ? ms[COUNT[ms.w]] : 1) : Math.min(ms.m, g.mag); this.text('hp', hp); this.text('vest', ms.vs || 0); this.cls('vest-box', 'hidden', !ms.vs); this.width('hp-fill', hp / 100); this.cls('vitals', 'low', hp <= 25 && alive); this.text('mag', mag); this.cls('mag', 'low', !def.item && mag <= def.mag * 0.25); this.text('res', def.item ? 0 : g.training ? '∞' : ms.r); this.cls('res', 'gone', def.item); this.cls('mag', 'gone', ms.w === 'device');
      this.text('firemode', def.item ? '' : ms.rl ? 'Reloading' : def.auto ? (g.semi[ms.w] ? 'Semi' : 'Auto') : ''); this.text('stance', g.me.prone > 0.5 ? 'Prone' : g.me.crouch > 0.5 ? 'Crouched' : '');
    }
    // crosshair: bars sit on the edge of the real spread cone
    const hip = alive && g.r.ads < 0.45 && g.ui === 'live'; this.cls('crosshair', 'off', !hip); if (hip) { const px = Math.max(3, Math.round(g.spread * window.innerHeight / 2 / g.r.baseTan())); if (this.v.gap !== px) { this.v.gap = px; this.el.crosshair.style.setProperty('--gap', px + 'px'); } }
    const act = ms && ms.act; this.show('progress', act); if (act) { this.text('progress-label', { plant: 'Planting the device', defuse: 'Defusing the device', reinforce: 'Reinforcing the wall' }[act]); this.width('progress-fill', ms.ap); }

    if ((this.slow -= dt) < 0) {                                        // things that change rarely
      this.slow = 0.1; this.text('us-score', s.score[us]); this.text('them-score', s.score[them]); for (const [id, q] of [['us-score', side], ['them-score', s.sides[them]], ['vitals', side]]) this.side(id, q); this.attr('side-em', 'href', `#i-${side}`); this.text('kills', g.kills || ''); this.players(s, us); if (s.phase === 'warmup' && !g.training) this.lineup(true); if (g.training) { const T = g.tr; this.html('tr', `<div><dt>Kills</dt><dd>${T.kills}</dd></div><div><dt>Accuracy</dt><dd>${T.shots ? Math.min(100, Math.round(T.hits / T.shots * 100)) : 0}%</dd></div><div><dt>Headshots</dt><dd>${T.kills ? Math.round(T.heads / T.kills * 100) : 0}%</dd></div><div><dt>Deaths</dt><dd>${T.deaths}</dd></div>`); }
      if (ms) {
        const n = side === 'atk' ? ms.br : ms.rf; this.text('weapon', held(ms.w).name); this.show('g-prim', ms.p0 || !ms.sl); if (ms.p0) this.attr('gi-prim', 'src', `/assets/ui/${ms.p0}.webp`); this.attr('gi-sec', 'src', `/assets/ui/${ms.p1 || 'pistol'}.webp`); this.cls('g-prim', 'on', !ms.sl); this.cls('g-sec', 'on', ms.sl === 1); this.cls('g-knife', 'on', ms.sl === KNIFE); for (const [s, k] of Object.entries(NADE_SLOTS)) this.cls('g-' + k, 'on', ms.sl === +s); this.show('money', g.eco); if (g.eco) this.text('cash', cash(ms.mo || 0)); this.show('g-kit', ms.kt && side === 'def');
        for (const [k, c] of [['frag', ms.fg], ['flash', ms.fl], ['smoke', ms.sm], ['fire', ms.fi], ['gear', n]]) { this.text('n-' + k, c); this.cls('g-' + k, 'off', !c); } this.show('g-gear', !arena && (side === 'atk' || !g.training)); this.attr('gear-i', 'href', side === 'atk' ? '#i-breach' : '#i-wall');
      }
      const obj = s.phase === 'prep' ? (arena ? 'Pick a weapon from the table' : g.eco ? 'Buy time' : 'Freeze time') : dev && live ? (side === 'atk' ? `Protect the device at site ${dev.site}` : `Defuse the device at site ${dev.site}`) : ''; this.text('objective', obj); this.show('objective', obj); this.cls('objective', 'hot', dev && live);
      this.html('hint', alive && ms && !act && !g.cook && g.ui === 'live' ? this.hint(ms, s, side, dev) : ''); this.show('hint', this.v.hint);
      this.show('spectate', !alive && s.phase !== 'matchEnd' && s.phase !== 'warmup'); if (!alive) { this.html('spec-name', spec ? this.arenaBadge(spec) + esc(g.nameOf(spec)) : ''); this.show('spec-row', spec); this.text('spec-killed', g.deathText || ''); }
      this.cls('vitals', 'gone', !alive); this.cls('gear', 'gone', !alive); if (g.ui === 'loadout') { $('lo-time').textContent = fmtTime(s.pt); if (g.eco) this.loadout(); }
      this.text('perf', g.settings.showFps ? `${g.fps} FPS${g.conn.local ? '' : ` · ${Math.round(g.conn.rtt || 0)} ms`}` : ''); if (g.scoreOpen) this.board($('sb-teams'));
    }
    if ((this.mmT -= dt) < 0) { this.mmT = 0.033; this.minimap(alive); }
  }
  // one card per player beside the clock: health for teammates, a skull for the dead
  players(s, us) {
    const ar = (id) => this.g.roster.find((r) => r.id === id)?.ar ?? -1, key = s.sides[0] + s.ps.map((p) => p.id + p.t + ar(p.id)).join(); if (this.v.cards !== key) { this.v.cards = key; this.cards.clear(); for (const id of ['us-cards', 'them-cards']) this.el[id].textContent = ''; for (const p of s.ps) { const d = document.createElement('div'), q = s.sides[p.t]; d.className = `pc ${q}`; d.innerHTML = `<img src="/assets/ui/face_${q}.webp" alt="">${icon('skull')}${p.t === us ? '<u></u>' : ''}${ar(p.id) >= 0 ? badge(ar(p.id)) : ''}`; this.el[p.t === us ? 'us-cards' : 'them-cards'].append(d); this.cards.set(p.id, { d, u: d.querySelector('u'), al: 1, hp: 100 }); } }
    for (const p of s.ps) { const c = this.cards.get(p.id); if (c.al !== p.al) { c.al = p.al; c.d.classList.toggle('dead', !p.al); } if (c.u && c.hp !== p.hp) { c.hp = p.hp; c.u.style.transform = `scaleX(${Math.max(0, p.hp) / 100})`; } }
  }

  hint(ms, s, side, dev) {
    const g = this.g, k = (a) => `<kbd>${esc(keyName(g.input.code(a)))}</kbd>`, live = s.phase === 'prep' || s.phase === 'action', nade = NADE_SLOTS[ms.sl];
    if (nade && ms.w === nade && s.phase === 'action' && g.throws < 3) return `Hold ${k('fire')} to pull the pin and aim, let go to throw <small>${nade === 'fire' ? 'burns where it lands' : nade === 'smoke' ? 'nobody sees through the cloud' : NADES[nade].fuse + ' s fuse'}</small>`;
    if (ms.sl === KNIFE && g.cuts < 4 && live) return `${k('fire')} Slash &nbsp; ${k('aim')} Stab <small>you run faster with the knife out</small>`;
    if (g.training) return g.tr.t < 14 ? `${k('loadout')} Change weapons` : '';
    if (g.arena) { const l = g.looking; if (l) { const w = WEAPONS[l.weapon]; return ms.p0 === w.id ? `${w.name} equipped` : `${k('use')} Take the ${w.name} <small>${w.cls.toLowerCase()}</small>`; } return !ms.p0 && live ? `Look at a weapon on the table and press ${k('use')}` : ''; }
    const site = g.siteAt(g.me.x, g.me.z); if (s.phase === 'action' && side === 'atk' && !s.dev && site) return `Hold ${k('use')} to plant the device`; if (dev && side === 'def' && reaches(g.world, g.me, dev)) return `Hold ${k('use')} to defuse`;
    const w = live && g.lookWall(); if (w) { if (side === 'def' && ms.rf > 0 && w.kind === 'soft' && !w.reinforced) return `Hold ${k('use')} to reinforce this wall`; if (side === 'atk' && ms.br > 0 && !w.reinforced && s.phase === 'action') return `${k('gadget')} Breach charge &nbsp; ${k('melee')} Smash`; if (w.kind === 'barricade') return `${k('melee')} Smash the barricade`; }
    return s.phase === 'prep' ? `${k('loadout')} ${g.eco ? 'Buy weapons and equipment' : 'Open loadout'}` : '';
  }

  // ───────── radar: the map is drawn once, then only moved and turned under a round window
  minimapBase() {
    const g = this.g, [x0, z0, x1, z1] = g.map.bounds, k = 5.2, c = document.createElement('canvas'), q = c.getContext('2d'), X = (x) => (x - x0) * k, Z = (z) => (z - z0) * k; this.mm = { X, Z, c, k }; c.width = Math.ceil((x1 - x0) * k); c.height = Math.ceil((z1 - z0) * k);
    q.fillStyle = 'rgba(74,78,82,.55)'; q.fillRect(0, 0, c.width, c.height); if (!g.arena) for (const s of Object.values(g.map.sites)) { q.fillStyle = 'rgba(214,92,62,.42)'; q.fillRect(X(s.min[0]), Z(s.min[1]), (s.max[0] - s.min[0]) * k, (s.max[1] - s.min[1]) * k); }
    for (const b of g.world.boxes) { if (b.kind !== 'solid' || b.min[1] > 1.2) continue; q.fillStyle = b.max[1] > 2.5 ? '#d9dad6' : 'rgba(150,154,156,.7)'; q.fillRect(X(b.min[0]), Z(b.min[2]), Math.max(2, (b.max[0] - b.min[0]) * k), Math.max(2, (b.max[2] - b.min[2]) * k)); }
    for (const w of g.world.walls) { if (w.min[1] > 0.5 && w.kind !== 'barricade') continue; q.fillStyle = w.kind === 'barricade' ? '#d99b55' : 'rgba(217,218,214,.75)'; q.fillRect(X(w.min[0]), Z(w.min[2]), Math.max(2.5, (w.max[0] - w.min[0]) * k), Math.max(2.5, (w.max[2] - w.min[2]) * k)); }
  }
  minimap(alive) {
    const g = this.g, q = this.ctx, { X, Z, c, k } = this.mm, W = this.el.minimap.width, H = W / 2, now = performance.now(), cam = g.r.camera, cx = cam.position.x, cz = cam.position.z, a = g.settings.radarTurn ? cam.rotation.y : 0, cs = Math.cos(a), sn = Math.sin(a), R = H - 4, at = (x, z, edge) => { const dx = (x - cx) * k, dz = (z - cz) * k; let u = dx * cs - dz * sn, v = dx * sn + dz * cs; const l = Math.hypot(u, v), m = R - 9; if (l > m) { if (!edge) return null; u *= m / l; v *= m / l; } return [H + u, H + v]; };
    q.clearRect(0, 0, W, W); q.save(); q.beginPath(); q.arc(H, H, R, 0, 6.3); q.fillStyle = 'rgba(14,15,16,.62)'; q.fill(); q.clip(); q.translate(H, H); q.rotate(a); q.drawImage(c, -X(cx), -Z(cz)); q.restore(); q.lineWidth = 2; q.strokeStyle = 'rgba(230,228,222,.5)'; q.beginPath(); q.arc(H, H, R, 0, 6.3); q.stroke();
    if (alive) { q.save(); q.translate(H, H); q.rotate(a - cam.rotation.y); q.fillStyle = 'rgba(255,255,255,.12)'; q.beginPath(); q.moveTo(0, 0); q.arc(0, 0, R, -2.35, -0.79); q.fill(); q.restore(); }
    q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = '700 19px Saira, sans-serif'; if (!g.arena) for (const [n, s] of Object.entries(g.map.sites)) { const p = at((s.min[0] + s.max[0]) / 2, (s.min[1] + s.max[1]) / 2, true); q.fillStyle = 'rgba(14,15,16,.8)'; q.fillRect(p[0] - 10, p[1] - 11, 20, 21); q.fillStyle = '#fff'; q.fillText(n, p[0], p[1] + 1); }
    for (const p of g.list) { if (!p.al || p.id === g.myId) continue; const ally = p.t === g.me.team; if (!ally && !((g.spotted.get(p.id) || 0) > now)) continue; const o = at(p.x, p.z, ally); if (!o) continue; q.save(); q.translate(o[0], o[1]); q.rotate(a - p.yaw); q.fillStyle = ally ? (g.latest.sides[p.t] === 'atk' ? '#e8bf6a' : '#86b6f0') : '#ff4a38'; q.beginPath(); q.arc(0, 0, 5.5, 0, 6.3); q.fill(); q.beginPath(); q.moveTo(-4, -4); q.lineTo(0, -11); q.lineTo(4, -4); q.fill(); q.restore(); }
    for (const z of g.latest.zn || []) { const o = at(z[2], z[4]), a = Math.min(1, (z[6] - g.viewTick) / 90); if (!o || a <= 0) continue; q.fillStyle = z[1] ? `rgba(255,120,40,${0.55 * a})` : `rgba(214,216,218,${0.6 * a})`; q.beginPath(); q.arc(o[0], o[1], (z[1] ? 2.5 : 4.2) * k, 0, 6.3); q.fill(); }      // smoke and fire
    const d = g.latest.dev; if (d && d.s === 'planted') { const o = at(d.x, d.z, true); q.fillStyle = now % 600 < 300 ? '#ff3b28' : '#ffc27a'; q.fillRect(o[0] - 6, o[1] - 6, 12, 12); }
    if (alive) { q.save(); q.translate(H, H); q.rotate(a - cam.rotation.y); q.fillStyle = '#fff'; q.beginPath(); q.moveTo(0, -9); q.lineTo(7, 7); q.lineTo(0, 3.5); q.lineTo(-7, 7); q.fill(); q.restore(); }
  }

  // ───────── scoreboard, end screen
  board(el, list) {
    const g = this.g, s = g.latest, alive = new Map((s?.ps || []).map((p) => [p.id, p.al])), purse = new Map((s?.ps || []).map((p) => [p.id, p.mo])), team = (t) => { const rich = g.eco && !list && t === g.me.team, q = s ? s.sides[t] : t ? 'def' : 'atk', rows = (list || g.roster).filter((r) => r.team === t).sort((a, b) => b.s - a.s || b.k - a.k); return `<div class="sb-team ${q}"><h4><span>${g.sideName(q)}</span><b>${s ? s.score[t] : 0}</b></h4><table><tr><th>Player</th>${rich ? '<th>Money</th>' : ''}<th>Kills</th><th>Deaths</th><th>K/D</th><th>Score</th>${g.conn.local ? '' : '<th>Ping</th>'}</tr>${rows.map((r) => `<tr class="${r.id === g.myId ? 'me' : ''} ${alive.get(r.id) || list ? '' : 'dead'}"><td><img src="/assets/ui/face_${q}.webp" alt="">${r.ar >= 0 ? badge(r.ar) : ''}${esc(r.name).replace(' [BOT]', ' <small>CPU</small>')}${r.ar >= 0 ? `<small>${arenaName(r.ar)}</small>` : ''}</td>${rich ? `<td>${cash(purse.get(r.id) || 0)}</td>` : ''}<td>${r.k}</td><td>${r.d}</td><td>${(r.k / Math.max(1, r.d)).toFixed(1)}</td><td>${r.s}</td>${g.conn.local ? '' : `<td>${g.pings?.[r.id] ?? ''}</td>`}</tr>`).join('')}</table></div>`; }, h = team(g.me.team) + team(1 - g.me.team);
    if (el._h !== h) { el._h = h; el.innerHTML = h; }
  }

  // ───────── loadout or buy menu, only during freeze time
  loadout() {
    $('lo-fav').classList.toggle('hidden', !this.g.eco); if (this.g.eco) return this.shop();
    const g = this.g, first = (g.training && g.trGun) || g.settings.primary || 'rifle', arm = g.settings.sidearm || 'pistol', id = g.arena ? this.optW || g.mine?.p0 || 'rifle' : this.optW || first, side = g.latest.sides[g.me.team]; $('lo-note').textContent = g.arena ? 'Choose the sight for each weapon on the table' : 'Choose a main weapon and a sidearm'; $('lo-op').src = `/assets/ui/op_${side}.webp`;
    $('lo-weapons').innerHTML = buyGrid(id, { all: g.arena || g.training, picks: g.arena ? [arm] : [first, arm] }); $('lo-optics').innerHTML = opticButtons(id, opticFor(id, g.settings.optics).id);
    $('lo-weapons').onclick = (e) => { const w = e.target.closest('button')?.dataset.w; if (!w) return; this.optW = w; if (SIDEARMS.includes(w)) { g.settings.sidearm = w; g.save(); } else if (w === 'sniper') g.trGun = w; else if (!g.arena) { g.trGun = null; g.settings.primary = w; g.save(); } this.loadout(); };
    $('lo-optics').onclick = (e) => { const o = e.target.closest('button')?.dataset.o; if (!o) return; g.settings.optics = { ...g.settings.optics, [id]: o }; g.save(); this.loadout(); };
  }
  // Everything that money can buy, redrawn only when something about it has changed.
  shop() {
    const g = this.g, m = g.mine, b = g.base; if (!m || !b) return; const has = g.gear(), side = g.latest.sides[g.me.team], id = this.optW || has.w0 || has.w1, sight = opticFor(id, g.settings.optics).id, key = JSON.stringify([has, m.mo, id, sight, side]); if (this.v.shop === key) return; this.v.shop = key;
    $('lo-note').innerHTML = `<b class="cash">${cash(m.mo)}</b> ${b.w0 || b.vest ? 'You kept your equipment from the last round' : 'Equipment lasts until you are eliminated'}`; $('lo-op').src = `/assets/ui/op_${side}.webp`;
    const own = (w) => has.w0 === w || has.w1 === w, item = (w, pic, name, on, count) => { const add = g.after(w), back = g.after(w, true), price = PRICES[w]; return `<div class="cw"><button class="cell ${w === id ? 'on' : ''} ${on ? 'pick' : ''} ${!on && (!add || add.money < 0) ? 'poor' : ''}" data-w="${w}" title="${name}${GEAR[w] ? ': ' + GEAR[w].note.toLowerCase() : ''}">${pic}<b>${name}</b><small>${price ? cash(price) : 'Free'}${count || ''}</small></button>${back && price ? `<button class="ret" data-r="${w}" title="Give back for ${cash(price)}" aria-label="Give back ${name}">Return</button>` : ''}</div>`; }, img = (w) => `<img src="/assets/ui/${w}.webp" alt="">`;
    $('lo-weapons').innerHTML = SHELVES(true).map(([t, l]) => `<div><h4>${t}</h4>${l.map((w) => item(w, img(w), WEAPONS[w].name, own(w))).join('')}</div>`).join('') + `<div><h4>Equipment</h4>${Object.values(GEAR).filter((q) => q.id !== 'kit' || side === 'def').map((q) => item(q.id, icon(q.id), q.name, q.id === 'kit' ? has.kit : has.vest > 0, q.id === 'vest' && has.vest ? `<i>${has.vest}</i>` : '')).join('')}${Object.values(NADE_SLOTS).map((w) => item(w, img(w), ITEMS[w].name, has.bag[w] > 0, `<i>${has.bag[w]}/${CARRY[w]}</i>`)).join('')}</div>`;
    $('lo-optics').innerHTML = opticButtons(id, sight); $('lo-fav').textContent = `Buy my loadout (${WEAPONS[g.settings.primary || 'rifle'].name})`;
    $('lo-weapons').onclick = (e) => { const q = e.target.closest('button'), w = q?.dataset.w, r = q?.dataset.r; if (r) return void g.buy(r, true); if (!w) return; if (WEAPONS[w]) this.optW = w; if (!own(w) || !WEAPONS[w]) g.buy(w); this.shop(); };
    $('lo-fav').onclick = () => g.buyFavourites(); $('lo-optics').onclick = (e) => { const o = e.target.closest('button')?.dataset.o; if (!o) return; g.settings.optics = { ...g.settings.optics, [id]: o }; g.save(); this.shop(); };
  }
}
const SHELVES = (all) => [['Sidearms', SIDEARMS], ['Close range', ['smg', 'pdw', 'shotgun', 'autosg', 'lmg']], ['Rifles', ['rifle', 'ak', 'bullpup', 'dmr', ...(all ? ['sniper'] : [])]]];

const cell = (id, on, picks) => `<button class="cell ${id === on ? 'on' : ''} ${picks.includes(id) ? 'pick' : ''}" data-w="${id}"><img src="/assets/ui/${id}.webp" alt=""><b>${WEAPONS[id].name}</b><small>${WEAPONS[id].mag}</small></button>`, fixed = (id) => `<div class="cell fixed"><img src="/assets/ui/${id}.webp" alt=""><b>${ITEMS[id].name}</b></div>`;
// on: the weapon being looked at. picks: the ones you will carry.
export const buyGrid = (on, { all = false, picks = [] } = {}) => [...SHELVES(all), ['Grenades', null]].map(([t, l]) => `<div><h4>${t}</h4>${l ? l.map((w) => cell(w, on, picks)).join('') : Object.values(NADE_SLOTS).map(fixed).join('')}</div>`).join('');
export const opticButtons = (id, cur) => WEAPONS[id].optics.map((o) => `<button class="chip ${o === cur ? 'on' : ''}" data-o="${o}"><b>${OPTICS[o].name}</b><small>${OPTICS[o].mag >= 1.4 ? OPTICS[o].mag.toFixed(1) + '× magnification' : 'No magnification'}</small></button>`).join('');
