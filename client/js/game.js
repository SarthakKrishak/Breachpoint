// Match client: prediction, weapons, interpolation, camera and event handling. Works the same against the
// in-browser simulation (bots) and the server (online).
import { MAPS } from '/shared/maps.js';
import { buildWorld } from '/shared/sim.js';
import { PLAYER, PHASE, isFrozen, WEAPONS, MODES, SIDES, BOT_LEVELS, NADES, NADE_SLOTS, NADE_IDS, KNIFE, MELEE, WHEEL, held, opticFor, shotSpread, spreadOffset, recoilKick } from '/shared/constants.js';
import { forward, rightVec, wrapAngle } from '/shared/physics.js';
import { stepMovement, eyePos, wishDir } from '/shared/movement.js';
import { tableSlots, lookSlot, PICK_RANGE } from '/shared/arena.js';
import { Hud, REASONS } from './hud.js';
import { flight } from './arc.js';
import { floorAt } from './gfx/floors.js';
import { trade, spent } from '/shared/economy.js';
import { CODE, typed } from './gfx/display.js';

const COUNT = { 2: 'fg', 3: 'fl', 4: 'sm', 5: 'fi' }, GEAR_KEYS = { smoke: 4, burn: 5, frag: 2, flash: 3, primary: 0, secondary: 1, knife: KNIFE };      // slot → its number in a snapshot, action → slot
const $ = (id) => document.getElementById(id), lerp = (a, b, t) => a + (b - a) * t, lerpAngle = (a, b, t) => a + wrapAngle(b - a) * t, clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class Game {
  constructor({ renderer, audio, input, settings, conn, save, onEnd }) {
    Object.assign(this, { r: renderer, audio, input, settings, conn, save, onEnd });
    this.snaps = []; this.offset = null; this.delay = conn.local ? 0.02 : 0.04; this.ages = []; this.ageN = 0; this.states = new Map(); this.list = []; this.roster = []; this.latest = null; this.mine = null; this.active = false; this.ui = 'live'; this.kills = 0; this.tally = new Map(); this.semi = {}; this.spotted = new Map();
    this.shots = []; this.drops = []; this.seq = Math.floor(Math.random() * 1e6); this.nextFire = 0; this.lastShot = -9; this.shotIdx = 0; this.mag = 0; this.bloom = 0; this.spread = 0.03; this.kickP = this.kickY = 0; this.pool = 0; this.lean = 0; this.slot = 0; this.slotAt = -9; this.cuts = 0; this.seqs = { gadgetSeq: 0, stabSeq: 0, meleeSeq: 0, cookSeq: 0, throwSeq: 0 }; this.lastGun = 0; this.throws = 0; this.cook = null; this.backAt = 0; this.typed = new Map(); this.reloadT = 0; this.sendT = 0; this.stepOff = 0; this.dist = 0; this.airT = 0; this.flashT = 0; this.hurtK = 0; this.deadK = 0; this.deathAt = -99; this.specId = null; this.fps = 0; this.fpsN = 0; this.fpsT = 0; this.vmState = {}; this.nadeAt = -9; this.steps = new Map(); this.t = 0;
    conn.onMessage = (m) => this.onMessage(m); this.bind();
  }

  // ───────── lifecycle
  onMessage(m) {
    if (m.t === 'match') return void this.start(m); if (m.t === 's') return this.onSnap(m);
    if ((m.t === 'disconnected' || m.t === 'roomError') && this.active && !this.ended && !this.conn.local) { this.setUi('over'); this.onEnd({ lost: true }); }
  }
  async start(m) {
    this.myId = m.you; this.opts = m.full.opts; this.mode = this.opts.mode || 'normal'; this.arena = this.mode === 'arena'; this.training = this.mode === 'training'; this.eco = this.mode === 'normal' && this.opts.money !== false; if (this.training) this.tr = { shots: 0, hits: 0, heads: 0, kills: 0, deaths: 0, t: 0, hitAt: -1 }; document.body.classList.toggle('training', this.training); this.map = MAPS[this.opts.mapId]; const prep = this.takePrep?.(this.map.id, this.mode); this.world = prep ? prep.world : buildWorld(this.map, this.mode); this.slots = this.arena ? tableSlots(this.map) : [];
    for (const id of m.full.reinforced || []) this.world.walls[id].reinforced = true; for (const id of m.full.broken || []) this.world.panels[id].alive = false;
    this.roster = m.full.roster || []; const r = this.roster.find((x) => x.id === this.myId); this.me = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, onGround: true, crouch: 0, prone: 0, height: PLAYER.height, yaw: 0, pitch: 0, lean: 0, team: r ? r.team : 0 };
    const name = MODES[this.mode].name; $('sb-map').textContent = this.map.name; $('sb-mode').textContent = this.training ? `${{ still: 'Standing targets', move: 'Walking targets', fight: 'Targets that shoot back' }[this.opts.drill] || name}` : this.conn.local ? `${name} · ${this.opts.teamSize}v${this.opts.teamSize} · ${BOT_LEVELS[this.opts.botLevel]?.name || ''} bots` : `${name} · ${m.party ? `Room ${m.party}` : 'Ranked'} ${m.mode}`; $('load-map').textContent = this.map.name; $('load-mode').textContent = $('sb-mode').textContent; $('p-map').textContent = this.map.name; $('p-mode').textContent = $('sb-mode').textContent; $('load-em').firstElementChild.setAttribute('href', `#i-${this.map.id}`); $('screen-loading').style.backgroundImage = `linear-gradient(rgba(6,8,11,.35), rgba(6,8,11,.92)), url(/assets/ui/${this.map.id}.webp)`;
    this.hud = new Hud(this); this.hud.minimapBase(); this.audio.loadSamples(); this.audio.prime(); this.audio.blocked = (p) => { const c = this.r.camera.position, dx = p[0] - c.x, dy = p[1] - c.y, dz = p[2] - c.z, d = Math.hypot(dx, dy, dz), h = this.world.raycast(c.x, c.y, c.z, dx / d, dy / d, dz / d, d); return !!h && h.t < d - 0.5; };
    const bar = (p) => { $('load-bar').style.transform = `scaleX(${p})`; }; let ok = false; if (prep) { bar(prep.v || 0); prep.on = bar; ok = await prep.promise; if (ok) this.r.resetWalls(); } if (!ok && !this.dead) try { ok = await this.r.loadMap(this.map, this.world, this.mode, bar); } catch (e) { console.error(e); if (!this.dead) this.onFail?.(); return; } if (!ok || this.dead) return; if (this.conn.local) this.conn.tick(0.02);
    this.audio.setAmbience(this.map.theme); this.active = true; this.rolled = 0; for (let i = 0; i < 300 && this.rolled < 12 && !this.dead; i++) await new Promise((r) => setTimeout(r, 16)); if (this.dead) return; await this.warmUi(); if (this.dead) return; this.input.enabled = true; $('screen-loading').classList.remove('active'); this.setUi('live'); this.last = 0; this.conn.send({ t: 'ready' });
  }
  destroy() {
    this.dead = true; this.active = false; this.input.enabled = false; this.input.off(); this.input.unlock(); this.conn.onMessage = () => {}; this.conn.close(); this.hud?.destroy(); this.r.hurtAmt = this.r.flashAmt = this.r.deadAmt = 0; this.audio.deafen(0); this.audio.setAmbience(null);
    for (const id of ['overlay-loadout', 'overlay-score', 'overlay-pause', 'overlay-end', 'prompt']) $(id).classList.add('hidden');
  }
  // Draw every panel once, invisibly, while the loading screen is still up. Otherwise the browser prepares their type and gradients mid-round.
  async warmUi() {
    const H = this.hud, L = ['overlay-loadout', 'overlay-score', 'overlay-pause'], P = ['center', 'progress', 'spectate']; document.body.classList.add('warming'); H.result('atk', 'Cinderjacks win', REASONS.time, { name: 'Operator', why: 'is the MVP' }, 9); H.hit(true, true); H.damage(0); if (this.latest) { H.loadout(); H.board($('sb-teams')); }
    for (const id of L) $(id).classList.remove('hidden'); for (const id of P) H.show(id, true); await new Promise((r) => setTimeout(r, 420)); for (const id of L) $(id).classList.add('hidden'); for (const id of [...P, 'banner']) H.show(id, false); document.body.classList.remove('warming');
  }
  // What the player is doing right now. Exactly one of these is true at any time, and nothing else opens or closes a match menu:
  //   live     playing or watching, mouse captured (or waiting for the click that captures it)
  //   loadout  choosing weapons, only possible during freeze time
  //   menu     paused
  //   over     the match has ended
  setUi(ui) {
    if (this.ui === 'over' && ui !== 'over') return; this.ui = ui; for (const [k, id] of [['loadout', 'overlay-loadout'], ['menu', 'overlay-pause']]) $(id).classList.toggle('hidden', ui !== k);
    if (this.conn.local) this.conn.paused = ui === 'menu'; if (ui === 'loadout') { this.hud.show('center', false); this.hud.optW = null; this.hud.loadout(); } if (ui === 'live') this.input.lock(); else { this.score(false); this.input.unlock(); } this.prompt(false);
  }
  get ended() { return this.ui === 'over'; }
  resume() { if (this.active) this.setUi('live'); }
  score(on) { this.scoreOpen = on; $('overlay-score').classList.toggle('hidden', !on); if (on) this.hud.board($('sb-teams')); }
  prompt(v) { $('prompt').classList.toggle('hidden', !v || this.ui !== 'live'); }
  bind() {
    const I = this.input; I.off();
    I.on('lock', (on) => { if (!this.active) return; if (on) this.prompt(false); else if (this.ui === 'live') this.setUi('menu'); });
    I.on('lockfail', () => { if (this.active) this.prompt(true); });
    I.on('key', (a, code) => {
      if (!this.active || this.ended) return; if (code === 'Escape') { if (this.ui === 'loadout') this.setUi('live'); else if (this.ui === 'live') this.setUi('menu'); return; }
      if (a === 'loadout' && this.ui !== 'menu') { if (this.ui === 'loadout') this.setUi('live'); else if ((this.latest?.phase === PHASE.PREP || this.training) && this.mine?.al) this.setUi('loadout'); return; }      // locked once the round is live
      if (this.ui !== 'live') return;
      const ms = this.mine, now = this.t;
      if (a === 'swap') this.cycle(1); else if (a === 'prev') this.cycle(-1); else if (a in GEAR_KEYS) this.setSlot(GEAR_KEYS[a]); else if (a === 'reload') this.reloadT = 0.2; else if (a === 'score') this.score(true);
      else if (a === 'melee' && ms?.al && !this.cook) this.strike(this.slot === KNIFE ? 'slash' : 'strike'); else if (a === 'gadget') this.seqs.gadgetSeq++;
      else if (a === 'mode' && ms && held(ms.w).modes) { this.semi[ms.w] = !this.semi[ms.w]; this.audio.click(null, 3200); }
      else if (a === 'prone') this.prone = !this.prone; else if (a === 'jump' && this.prone) { this.prone = false; this.stood = true; } else if (a === 'crouch') { this.prone = false; if (this.settings.crouchToggle) this.crouchOn = !this.crouchOn; }
      else if (a === 'leanL' || a === 'leanR') { const d = a === 'leanL' ? -1 : 1; this.lastLean = d; if (!this.settings.leanHold) this.lean = this.lean === d ? 0 : d; }
    });
    I.on('up', (a) => { if (a === 'score') this.score(false); if (a === 'jump') this.stood = false; });
    I.on('aim', () => { if (this.settings.adsToggle) this.adsOn = !this.adsOn; }); I.on('click', () => { if (this.mine && !this.mine.al) this.cycleSpec(); });
  }
  has(s) { const m = this.mine; return !m || (s === 0 ? !!m.p0 : s === 1 || s === KNIFE ? true : m[COUNT[s]] > 0); }
  cycle(d) { const n = WHEEL.length, at = WHEEL.indexOf(this.slot); for (let i = 1; i < n; i++) { const s = WHEEL[(at + d * i + n * 2) % n]; if (this.has(s)) return this.setSlot(s); } }
  // a blow with the gun, or the knife: 'strike', 'slash' or 'stab'
  strike(kind) {
    const M = MELEE[kind], ms = this.mine; if (this.t < (this.nextCut || 0) || ms.act || (M.k && (ms.sl !== KNIFE || this.t - this.slotAt < 0.45))) return;
    this.nextCut = this.t + M.every; this.seqs[kind === 'stab' ? 'stabSeq' : 'meleeSeq']++; this.r.vm.melee(M.k); this.audio.swing(null, M.k); if (M.k) this.cuts++;
  }
  setSlot(s) { if (!this.has(s) || s === this.slot || this.cook) return; this.slot = s; this.backAt = 0; if (s < 2) this.lastGun = s; this.slotAt = this.t; this.adsOn = false; }

  // ───────── money. The server decides; the same rules here only show what is possible.
  gear() { const m = this.mine; return { w0: m.p0 || null, w1: m.p1 || 'pistol', bag: Object.fromEntries(NADE_IDS.map((k, i) => [k, m[COUNT[i + 2]] || 0])), vest: m.vs || 0, kit: !!m.kt }; }
  // what buying (or giving back) one thing would leave in the pocket, or null when it is not possible
  after(what, back = false, has = this.gear()) { const b = this.base; if (!b) return null; const e = trade(b, has, what, back, this.latest.sides[this.me.team]); return e && { gear: e, money: b.money - spent(b, e) }; }
  buy(what, back = false) {
    const r = this.after(what, back); if (!r || r.money < 0) { this.audio.deny(); return false; } this.conn.send({ t: 'buy', i: what, n: back ? -1 : 1 }); this.audio.buy(back); if (WEAPONS[what] && !back) this.wantGun = what; return true;
  }
  // the weapon chosen in the menu, then armour and grenades, as far as the money goes
  buyFavourites() {
    const b = this.base; if (!b) return; let has = this.gear(), n = 0; const list = [...(has.w0 ? [] : [this.settings.primary || 'rifle']), 'vest', 'kit', 'smoke', 'flash', 'frag', 'fire', this.settings.sidearm || 'pistol'];
    for (const w of list) { const r = this.after(w, false, has); if (!r || r.money < 0) continue; has = r.gear; n++; this.conn.send({ t: 'buy', i: w, n: 1 }); if (WEAPONS[w] && !WEAPONS[w].slot) this.wantGun = w; } if (n) this.audio.buy(); else this.audio.deny();
  }

  // ───────── snapshots and events
  onSnap(s) {
    if (!this.me || !this.active) { if (this.me) { this.pending ||= []; for (const e of s.ev) if (/^(tp|rf|pb|reset|swap|roster|ping)$/.test(e.e)) this.pending.push(e); } return; }
    const now = performance.now() / 1000, off = s.time - now;
    if (this.offset === null || Math.abs(off - this.offset) > 0.5) this.offset = off; else this.offset += (off - this.offset) * (this.conn.local ? 0.2 : 0.04);
    this.snaps.push(s); if (this.snaps.length > 30) this.snaps.shift(); this.latest = s; const ms = this.mine = s.ps.find((p) => p.id === this.myId) || null; if (this.pending) { for (const e of this.pending) this.onEvent(e); this.pending = null; }
    if (ms && this.eco) { if (s.phase === PHASE.PREP) this.base ||= { ...this.gear(), money: ms.mo }; else this.base = null; if (this.cash !== undefined && ms.mo > this.cash && s.phase !== PHASE.PREP) this.hud.earned(ms.mo - this.cash); this.cash = ms.mo; if (this.wantGun && (ms.p0 === this.wantGun || ms.p1 === this.wantGun)) { this.slot = this.lastGun = ms.p0 === this.wantGun ? 0 : 1; this.slotAt = this.t; this.wantGun = null; } }
    if (ms) { this.me.team = ms.t; if (this.t - this.lastShot > Math.max(0.3, (this.conn.rtt || 0) / 700) || ms.rl) this.mag = ms.m; if (this.t - this.slotAt > 0.5) this.slot = ms.sl; if (ms.hp <= 0) this.prone = false; }
    for (const e of s.ev) this.onEvent(e);
  }
  nameOf(id) { const r = this.roster.find((x) => x.id === id); return r ? r.name.replace(' [BOT]', '') : '?'; }
  teamOf(id) { const r = this.roster.find((x) => x.id === id); return r ? r.team : -1; }
  sideOf(id) { return this.latest ? this.latest.sides[this.teamOf(id)] || '' : ''; }
  sideName(s) { return this.arena ? (s === 'atk' ? 'Alpha team' : 'Bravo team') : this.training ? (s === 'atk' ? 'You' : 'Targets') : SIDES[s].name; }

  onEvent(e) {
    const A = this.audio, R = this.r, H = this.hud, me = e.id === this.myId, st = e.id ? this.states.get(e.id) : null;
    switch (e.e) {
      case 'roster': this.roster = e.list; break;
      case 'ping': this.pings = e.l; break;
      case 'wait': if (e.n) H.center('Waiting for players', 30, e.n === 1 ? 'One player is still loading' : `${e.n} players are still loading`); else H.show('center', false); break;
      case 'tp': if (me) { this.tp = e.n; Object.assign(this.me, { x: e.x, y: e.y, z: e.z, vx: 0, vy: 0, vz: 0, vault: null }); this.stepOff = 0; if (typeof e.yaw === 'number') { Object.assign(this.me, { yaw: e.yaw, pitch: 0, height: PLAYER.height, lean: 0 }); this.prone = this.crouchOn = this.adsOn = false; this.lean = 0; } this.endCook(); if (this.training) { this.slot = this.lastGun = 0; this.slotAt = this.t; } } break;
      case 'round': this.endCook(); H.lineup(false); this.specId = null; this.base = this.mine && this.eco ? { ...this.gear(), money: this.mine.mo } : null; this.wantGun = null; this.slot = this.lastGun = this.mine && !this.mine.p0 ? 1 : 0; this.shotIdx = 0; this.deathText = ''; this.kills = 0; this.tally.clear(); this.hero = null; this.spotted.clear(); H.show('banner', false); { const s = this.latest?.score, last = s && Math.max(...s) === this.opts.roundsToWin - 1, sw = this.swapped; this.swapped = false; this.tenSaid = false; if (this.training) { H.center('Training', 4, 'Targets keep coming. Change your weapons at any time.'); A.ui('go'); break; } H.center(last ? 'Match point' : sw ? 'Switching sides' : `Round ${e.n}`, 3.5, this.arena ? 'Pick a weapon from the table' : this.eco && e.n === 1 ? `You are with the ${SIDES[e.sides[this.me.team]].name}. Buy your equipment` : `You are with the ${SIDES[e.sides[this.me.team]].name}: ${SIDES[e.sides[this.me.team]].job.toLowerCase()}`); A.ui('round'); if (sw) A.say('swap', 0.6); else if (last) A.say('last', 0.6); } break;
      case 'reset': this.world.resetWalls(); R.clearRoundFx(); R.resetWalls(); break;
      case 'phase': if (this.training) break; if (this.ui === 'loadout') this.setUi('live'); if (e.phase === PHASE.ACTION) { H.center('Go', 1.4, this.arena ? 'Eliminate the enemy team' : this.latest.sides[this.me.team] === 'atk' ? 'Plant the device at site A or B' : 'Defend sites A and B'); A.ui('go'); } break;
      case 'im': for (const [by, stage, x, y, z, n, k, pid] of e.l) { if (by === this.myId && stage === 0 && k !== 1) continue; R.impact(x, y, z, n, k, pid === undefined ? -1 : pid); if (k === 1) A.flesh([x, y, z]); else if (stage === 0 || k < 4) A.impact([x, y, z], R.lastMat); } break;
      case 'pb': { for (const id of e.ids) this.world.panels[id].alive = false; R.breakPanels(e.ids); const p = this.world.panels[e.ids[0]]; if (p) A.debris(p.min, p.mat, e.ids.length); break; }
      case 'pd': e.ids.forEach((id, i) => { const p = this.world.panels[id]; p.hp = p.maxHp * e.r[i]; }); break;
      case 'rf': { const w = this.world.walls[e.w]; w.reinforced = true; for (const p of w.panels) p.alive = true; R.reinforce(w); A.clank([(w.min[0] + w.max[0]) / 2, 1.5, (w.min[2] + w.max[2]) / 2]); break; }
      case 'shot': this.enemyShot(e, me); break;
      case 'hit':
        if (e.a === this.myId && e.v !== this.myId) { H.hit(e.h, !!e.k); if (e.w !== 'fire' || e.k) A.hit(e.h); const T = this.tr; if (T && WEAPONS[e.w || this.mine?.w] && T.hitAt !== this.lastShot) { T.hitAt = this.lastShot; T.hits++; } }
        if (e.v === this.myId) { A.hurt(); this.me.tag = Math.min(1, (this.me.tag || 0) + e.d / 60); this.hurtK = Math.min(1, this.hurtK + 0.25 + e.d / 90); this.kickP += 0.006 + e.d * 0.00012; this.kickY += (Math.random() - 0.5) * 0.012; const s = this.states.get(e.a); if (s && e.a !== this.myId && e.w !== 'fire') H.damage(wrapAngle(Math.atan2(-(s.x - this.me.x), -(s.z - this.me.z)) - this.me.yaw)); }
        if (e.a && e.v && this.teamOf(e.v) !== this.me.team && this.teamOf(e.a) === this.me.team) this.spotted.set(e.v, performance.now() + 1500); break;
      case 'kill': { H.kill(e); if (e.a && this.teamOf(e.a) !== this.teamOf(e.v)) { this.tally.set(e.a, (this.tally.get(e.a) || 0) + 1); if (e.a === this.myId) { this.kills++; if (this.tr) { this.tr.kills++; if (e.h) this.tr.heads++; } } } const v = this.states.get(e.v), a = this.states.get(e.a); if (v) { const d = a ? Math.hypot(v.x - a.x, v.z - a.z) || 1 : 1; R.blood(v.x, v.y + 1.3, v.z, a ? (v.x - a.x) / d : 0, a ? 0 : -1, a ? (v.z - a.z) / d : 0); A.fall([v.x, v.y, v.z], this.surface(v.x, v.y, v.z)); } if (e.a === this.myId && e.v !== this.myId) A.kill(e.h); if (e.v === this.myId) { this.endCook(); if (this.tr) this.tr.deaths++; this.deathAt = this.t; this.specId = null; this.killer = e.a; this.deathText = e.a && e.a !== this.myId ? `Killed by ${this.nameOf(e.a)}${e.h ? ' · headshot' : ''}` : 'You died'; this.adsOn = false; } break; }
      case 'rl': { const w = WEAPONS[e.w]; if (e.x && !w.shell && w.id !== 'revolver' && w.id !== 'lmg') this.drops.push({ at: this.t + e.d * 0.3, id: e.id, small: !!w.slot }); if (me) { this.adsOn = false; R.vm.reload(w.shell ? w.reload : e.d, !!e.x); A.reload(null, e.w, w.shell ? w.reload : e.d, e.x); this.rack = w.shell && e.x; } else if (st && this.near(st, 16)) A.reload([st.x, st.y + 1.2, st.z], e.w, w.shell ? w.reload : e.d, e.x); break; }
      case 'rs': if (me) { A.shell(null); const w = held(this.mine.w); if (this.mine.rl) R.vm.reload(w.shell, false); else if (this.rack) { const v = R.vm.s; v.act = v.actD = 0.4; v.actK = 'pump'; A.pump(null, 0.08); this.rack = 0; } } else if (st && this.near(st, 14)) A.shell([st.x, st.y + 1.2, st.z]); break;
      case 'dry': if (me) A.click(null, 3000); break;
      case 'sw': if (me) { if (e.slot === KNIFE) A.blade(); else A.draw(); } break;
      case 'pick': if (me) { this.slot = 0; this.slotAt = this.t; A.draw(); H.center('', 1.4, `${WEAPONS[e.w].name} equipped`); } break;
      case 'plant': this.hero = [e.id, 'for planting the device']; H.center('The device has been planted', 3, '40 seconds to detonation'); A.say('plant'); A.clicks([e.x, e.y + 0.1, e.z], [[0, 700, 0.9, 0.07], [0.09, 1500, 0.5, 0.04]], 0.6); break;
      case 'defuse': this.hero = [e.id, 'for defusing the device']; break;
      case 'cook': if (!me && st && this.near(st, 20)) A.pin([st.x, st.y + 1.4, st.z]); break;
      case 'throw': if (!me && st) A.lob([st.x, st.y + 1.5, st.z]); break;
      case 'clink': A.clink([e.x, e.y, e.z]); break;
      case 'frag': R.explosion(e.x, e.y, e.z, 0.8); A.boom([e.x, e.y, e.z], 0.8); this.concuss(e, 6); break;
      case 'flash': { R.flashbang(e.x, e.y, e.z); A.bang([e.x, e.y, e.z]); const v = e.v.find((q) => q[0] === this.myId); if (v) { this.flashT = Math.max(this.flashT, v[1]); A.deafen(v[1]); } break; }
      case 'smoke': R.smokePop(e.x, e.y, e.z); A.smokePop([e.x, e.y + 0.1, e.z]); break;
      case 'fire': R.ignite(e.x, e.y, e.z, e.ok); if (e.ok) { A.ignite([e.x, e.y + 0.2, e.z]); this.burnT = 0.5; } else A.fizzle([e.x, e.y + 0.1, e.z]); break;
      case 'bc': R.addCharge(e.c); A.beep([e.c.x, e.c.y, e.c.z], 2400); break;
      case 'boom': R.removeCharge(e.id); R.explosion(e.x, e.y, e.z, 0.7); A.boom([e.x, e.y, e.z], 0.7); this.concuss(e, 5); break;
      case 'devBoom': { R.detonation(e.x, e.y, e.z); A.detonation([e.x, e.y, e.z]); const d = Math.hypot(e.x - this.me.x, e.z - this.me.z); if (d < 26) { setTimeout(() => { if (!this.dead) A.deafen((1 - d / 26) * 3); }, 260 + d * 3); this.flashT = Math.max(this.flashT, 0.45 * (1 - d / 26)); } break; }
      case 'nope': if (me) H.center('', 1.3, 'Aim at a breakable wall or barricade'); break;
      case 'melee': if (!me && st) { A.swing([st.x, st.y + 1.2, st.z], e.k); if (e.id === this.specId) R.vm.melee(e.k); else R.players.get(e.id)?.op.strike(e.k); } break;
      case 'smash': A.smash([e.x, e.y, e.z]); R.fx.smoke(e.x, e.y, e.z, 0xd8d2c4, 1.2, 1.2, 0.4, 0, 0.3, 0); break;
      case 'clank': A.clank([e.x, e.y, e.z]); R.fx.sparks(e.x, e.y, e.z, 8, 3, 0.2); break;
      case 'roundEnd': {
        const show = () => { if (this.dead || this.ended) return; const won = e.team === this.me.team; if (e.team < 0) { H.result('', 'Round draw', REASONS[e.reason] || '', null, 5); A.roundEnd('draw', false); return; } H.result(e.side, `${this.sideName(e.side)} win`.replace('team win', 'team wins'), REASONS[e.reason] || '', this.mvp(e), 5); A.roundEnd(this.arena ? (e.side === 'atk' ? 'alpha' : 'bravo') : e.side, won, e.reason === 'defused' ? 'defuse' : null); };
        if (e.reason === 'detonated') setTimeout(show, 1500); else show(); break;      // let the blast have its moment
      }
      case 'swap': this.swapped = true; break;                          // announced with the next round
      case 'matchEnd': this.endCook(); this.endT = setTimeout(() => { if (this.dead) return; this.setUi('over'); const win = e.winner === this.me.team, draw = e.winner < 0; $('end-result').textContent = draw ? 'Draw' : win ? 'Victory' : 'Defeat'; $('end-result').className = draw ? '' : win ? 'win' : 'lose'; $('end-score').textContent = `${e.score[this.me.team]} : ${e.score[1 - this.me.team]}`; $('end-sub').textContent = `${this.map.name}, ${MODES[this.mode].name}`; H.show('banner', false); H.show('center', false); this.hud.board($('end-teams'), e.roster); $('overlay-end').classList.remove('hidden'); if (draw) A.say('draw'); else A.matchEnd(win); this.onEnd({ win, me: e.roster.find((r) => r.id === this.myId) }); }, 2600); break;
    }
  }
  // most valuable player: whoever finished the job with the device, otherwise the most kills
  mvp(e) {
    const k = [...this.tally].filter(([id]) => this.teamOf(id) === e.team).sort((a, b) => b[1] - a[1])[0]; if (this.hero && /defused|detonated/.test(e.reason) && this.teamOf(this.hero[0]) === e.team) return { name: this.nameOf(this.hero[0]), badge: this.hud.arenaBadge(this.hero[0]), why: `is the MVP ${this.hero[1]}` };
    return k ? { name: this.nameOf(k[0]), badge: this.hud.arenaBadge(k[0]), why: `is the MVP with ${k[1]} ${k[1] === 1 ? 'kill' : 'kills'}` } : null;
  }
  near(s, d) { return (s.x - this.me.x) ** 2 + (s.z - this.me.z) ** 2 < d * d; }
  concuss(e, r) { const d = Math.hypot(e.x - this.me.x, e.y - this.me.y - 1, e.z - this.me.z); if (d < r && this.mine?.al) this.audio.deafen((1 - d / r) * 1.8); }
  enemyShot(e, me) {
    if (me) return; const R = this.r, w = WEAPONS[e.w], own = e.id === this.specId, m = own ? R.vm.muzzle(R.camera) : R.muzzleOf(e.id) || { x: e.o[0], y: e.o[1], z: e.o[2] }; if (own) R.vm.fire(w); else R.players.get(e.id)?.op.fire();
    this.audio.gun(e.w, own ? null : e.o); R.muzzleFlash(m, w.slot || w.like === 'smg' || e.w === 'smg' ? 0.7 : 1, own); const c = R.camera.position, foe = this.teamOf(e.id) !== this.me.team; if (foe) this.spotted.set(e.id, performance.now() + 1200);
    e.d.forEach((d, i) => { const h = this.world.raycast(e.o[0], e.o[1], e.o[2], d[0], d[1], d[2], 110), L = h ? h.t : 110; if (i % 3 === 0 && L > 3) R.tracer(m, d, L, w.v0); if (foe && i === 0) { const k = clamp((c.x - e.o[0]) * d[0] + (c.y - e.o[1]) * d[1] + (c.z - e.o[2]) * d[2], 0, L), x = e.o[0] + d[0] * k, y = e.o[1] + d[1] * k, z = e.o[2] + d[2] * k; if (k > 4 && Math.hypot(x - c.x, y - c.y, z - c.z) < 3.2) this.audio.crack([x, y, z], k / w.v0, w.v0 > 420); } });
  }

  // ───────── interpolation: players are drawn a little in the past, between two snapshots. If the next one is late, they keep moving for up to
  // a twentieth of a second as they did, instead of stopping and jumping
  interpolate() {
    // Online, the buffer is only as long as it has to be: the age of the newest update at the moment a frame is drawn (98% of
    // the last three seconds), so an even connection shows the others almost live and an uneven one stays smooth.
    if (!this.conn.local) {
      const age = clamp(performance.now() / 1000 + this.offset - this.latest.time, 0, 0.2), A = this.ages; A[this.ageN++ % 180] = age;
      if (this.ageN % 15 === 0) { const s = A.slice().sort((a, b) => a - b); this.wantDelay = clamp(s[Math.floor((s.length - 1) * 0.98)] + 0.002, 0.012, 0.15); }
      if (this.wantDelay) this.delay += (this.wantDelay - this.delay) * 0.05;
    }
    const S = this.snaps, rt = performance.now() / 1000 + this.offset - this.delay; let i = S.length - 1; while (i > 0 && S[i - 1].time > rt) i--; const b = S[i], a = i > 0 ? S[i - 1] : b, t = b === a ? 1 : clamp((rt - a.time) / Math.max(1e-4, b.time - a.time), 0, 1 + 0.05 / Math.max(1 / 60, b.time - a.time)); this.viewTick = Math.round(lerp(a.tick, b.tick, t)); this.list.length = 0;
    for (let n = 0; n < b.ps.length; n++) {
      const p = b.ps[n]; let o = this.states.get(p.id), q = a.ps[n]; if (!o) this.states.set(p.id, o = {}); if (q?.id !== p.id) q = a.ps.find((v) => v.id === p.id) || p; const e = q.al !== p.al || Math.abs(q.x - p.x) + Math.abs(q.z - p.z) > 3 ? 1 : t, k = Math.min(1, e); Object.assign(o, p);
      o.x = lerp(q.x, p.x, e); o.y = lerp(q.y, p.y, k); o.z = lerp(q.z, p.z, e); o.yaw = lerpAngle(q.yaw, p.yaw, k); o.pitch = lerp(q.pitch, p.pitch, k); o.c = lerp(q.c, p.c, k); o.pn = lerp(q.pn, p.pn, k); o.l = lerp(q.l, p.l, k); o.sk = b.sk?.[p.id]?.[p.w] || null; this.list.push(o);
    }
    if (this.states.size > b.ps.length) for (const id of this.states.keys()) if (!b.ps.some((p) => p.id === id)) this.states.delete(id);
  }

  // ───────── frame
  frame(raw) {
    if (!this.active) return; const dt = Math.min(raw, 0.1), I = this.input, S = this.settings, R = this.r; this.t += dt; this.rolled++; this.fpsN++; this.fpsT += raw; if (this.fpsT > 0.5) { this.fps = Math.round(this.fpsN / this.fpsT); this.fpsN = this.fpsT = 0; }
    if (!this.latest) { this.conn.tick(raw); if (!this.latest) return; }
    if (this.ui === 'menu' && this.conn.local && !R.redraw) { this.input.dx = this.input.dy = 0; return; }      // a paused match keeps its last picture and costs nothing
    if (!this.tenSaid && this.latest.phase === PHASE.ACTION && !this.latest.dev && this.latest.pt < 10.5) { this.tenSaid = true; this.audio.say('ten'); }
    const ms = this.mine, me = this.me, alive = !!(ms && ms.al), phase = this.latest.phase, side = this.latest.sides[me.team], frozen = isFrozen(phase), halted = this.ui === 'menu' && this.conn.local, act = this.ui === 'live' && I.locked, def = held(ms ? ms.w : 'rifle'), optic = opticFor(def.id, S.optics), vm = R.vm;

    // look
    let mdx = 0, mdy = 0; if (act) { mdx = I.dx; mdy = I.dy; } I.dx = I.dy = 0; if (!S.adsToggle) this.adsOn = I.down('aim'); const adsWant = act && alive && !def.item && !!this.adsOn && !vm.busy() && !me.vault, ads = alive ? vm.s.ads : 0;
    if (adsWant !== this.wasAds) { this.audio.ads(adsWant); this.wasAds = adsWant; } const sens = 0.0022 * S.sens * lerp(1, S.adsSens, ads) / R.zoom, dp = -mdy * sens * (S.invert ? -1 : 1); me.yaw = wrapAngle(me.yaw - mdx * sens); if (dp < 0) this.pool = Math.max(0, this.pool + dp); me.pitch = clamp(me.pitch + dp, -1.48, 1.48);
    // recoil turns the real view quickly, then part of it settles back
    if (this.kickP || this.kickY) { const k = 1 - Math.exp(-dt * 38), p = this.kickP * k, y = this.kickY * k; this.kickP -= p; this.kickY -= y; me.pitch = Math.min(1.48, me.pitch + p); me.yaw = wrapAngle(me.yaw + y); this.pool += p * def.recover; if (Math.abs(this.kickP) + Math.abs(this.kickY) < 1e-5) this.kickP = this.kickY = 0; }
    if (this.pool > 0 && this.t - this.lastShot > Math.min(0.14, 70 / def.rpm)) { const d = this.pool * (1 - Math.exp(-dt * 7.5)); this.pool -= d; me.pitch -= d; if (this.pool < 1e-5) this.pool = 0; }

    // move
    let f = 0, s = 0; if (act && alive) { f = (I.down('forward') ? 1 : 0) - (I.down('back') ? 1 : 0); s = (I.down('right') ? 1 : 0) - (I.down('left') ? 1 : 0); } const [mx, mz] = wishDir(f, s, me.yaw), crouch = act && alive && (S.crouchToggle ? !!this.crouchOn : I.down('crouch')), prone = alive && !!this.prone && !crouch, walk = act && I.down('walk'), jump = act && alive && I.down('jump') && !this.prone && !this.stood, inp = { mx, mz, walk, crouch, prone, jump, ads: ads > 0.5 }, wasG = me.onGround, y0 = me.y;
    if (jump && S.crouchToggle) this.crouchOn = false;
    if (S.leanHold) { const l = I.down('leanL'), r = I.down('leanR'); this.lean = l && r ? this.lastLean : l ? -1 : r ? 1 : 0; } const lean = act && alive && me.prone < 0.5 && !me.vault ? this.lean : 0;
    if (alive && !halted) {      // online the match goes on behind the menu: the player stands still, but falls, lands and lets go of things
      for (let rem = dt; rem > 1e-5; rem -= 1 / 60) stepMovement(this.world, me, inp, Math.min(rem, 1 / 60), def.speedMult, frozen);
      me.lean = lerp(me.lean, lean, Math.min(1, dt * 11));
      if (wasG && me.onGround && Math.abs(me.y - y0) > 0.03) this.stepOff += me.y - y0; this.stepOff *= Math.exp(-dt * 13); if (!me.onGround) this.airT += dt; else { if (this.airT > 0.28) { this.audio.land(null, this.surface(me.x, me.y, me.z), this.airT); vm.land(this.airT * 14); } this.airT = 0; }
    }
    const speed = Math.hypot(me.vx, me.vz); if (alive && me.onGround) { const st = me.crouch > 0.5 || walk ? 1.3 : 1.75, n = Math.floor(this.dist); this.dist += speed * dt / st; if (Math.floor(this.dist) > n && speed > 0.8) this.audio.step(null, this.surface(me.x, me.y, me.z), speed > 2.6 ? 0.42 : 0.12); }

    // fire. The sight always points exactly where the player looks: no artificial sway.
    const yaw = me.yaw, pitch = me.pitch;
    const eye = eyePos(this.world, me); this.bloom = Math.max(0, this.bloom - dt * 0.045); this.spread = shotSpread(def, { ads, speed, air: !me.onGround, crouch: me.crouch, prone: me.prone, bloom: this.bloom, walk });
    this.nades(dt, ms, alive, act, phase, eye, yaw, pitch);
    if (alive && act && ms && !frozen && !ms.act && !def.item && this.slot === ms.sl && vm.s.sw < 0.1 && vm.s.melee <= 0 && vm.s.nade <= 0) {
      const auto = def.auto && !this.semi[def.id]; if (this.t - this.lastShot > 0.28) this.shotIdx = 0; let trig = auto ? I.down('fire') || I.pressed : I.pressed || (this.buffer > this.t); if (I.pressed && !auto && this.nextFire > this.t && this.nextFire - this.t < 0.16) this.buffer = this.nextFire + 0.03;
      if (trig && (!ms.rl || (def.shell && this.mag > 0))) { if (this.mag > 0) { if (this.nextFire < this.t - dt) this.nextFire = this.t; for (let n = 0; this.nextFire <= this.t && this.mag > 0 && n < (auto ? 3 : 1); n++) { this.fire(def, eye, yaw, pitch, ads); this.nextFire += 60 / def.rpm; this.buffer = 0; } } else if (I.pressed) { this.audio.click(null, 3000); this.reloadT = 0.2; } }
    }
    if (alive && act && ms && this.slot === KNIFE) { if (I.down('aim')) this.strike('stab'); else if (I.pressed || I.down('fire')) this.strike('slash'); }
    I.pressed = false;

    // tell the simulation, then let it run
    this.looking = this.arena && alive && (phase === PHASE.PREP || phase === PHASE.ACTION) ? lookSlot(this.slots, side, eye[0], eye[1], eye[2], ...forward(yaw, pitch), frozen ? PICK_RANGE : undefined) : null; if (this.looking !== this.wasLook) { this.wasLook = this.looking; R.highlightSlot(this.looking); }
    this.reloadT = Math.max(0, this.reloadT - dt); this.sendT += dt;
    // 64 times a second, whatever the display does: what is left of the interval counts for the next one. Anything that cannot wait goes out at once.
    const q = this.seqs, using = act && I.down('use'), key = q.gadgetSeq + q.stabSeq + q.meleeSeq + q.cookSeq + q.throwSeq + this.slot * 1e4 + (using ? 1e6 : 0) + (adsWant ? 2e6 : 0) + (this.reloadT > 0 ? 4e6 : 0), now = key !== this.sentKey;
    if (!halted && (this.conn.local || this.sendT >= 1 / 64 || this.shots.length || now)) { this.sentKey = key; this.sendT = Math.min(1 / 64, Math.max(0, this.sendT - 1 / 64)); this.conn.send({ t: 'in', walk, ads: adsWant, shots: this.shots, reload: this.reloadT > 0, interact: using, ...q, view: this.viewTick, slot: this.slot, lean, yaw, pitch, pos: alive ? [me.x, me.y, me.z] : null, h: me.height, tp: this.tp || 0, loadout: this.training ? this.trGun || this.settings.primary || null : this.settings.primary || null, sidearm: this.settings.sidearm || 'pistol' }); this.shots = []; }
    this.conn.tick(raw); this.interpolate();

    // camera
    const live = !!this.mine?.al, spec = live ? null : this.spectate(), ss = spec && this.states.get(spec); let v, view = this.vmState;
    if (live) { v = [eye[0], eye[1] - this.stepOff, eye[2], yaw, pitch, -me.lean * 0.24]; Object.assign(view, { visible: true, ads: adsWant, adsTime: def.ads, speed: me.onGround ? speed : 0, mdx: mdx * (1 - ads * 0.5), mdy: mdy * (1 - ads * 0.5), lean: me.lean, crouch, phase: this.dist * Math.PI, air: !me.onGround, empty: this.mag === 0, cook: !!this.cook && !this.cook.gone, plant: ms.act === 'plant' ? ms.ap : 0, timer: 40, work: ms.act === 'defuse' || ms.act === 'reinforce', near: this.crowded(eye, yaw, pitch, vm) }); vm.set(def.id, me.team, optic.id, this.latest.sk?.[this.myId]?.[def.id] || null); }
    else if (ss) { const h = PLAYER.height - (PLAYER.height - PLAYER.crouchHeight) * ss.c - (PLAYER.crouchHeight - PLAYER.proneHeight) * ss.pn, e = eyePos(this.world, { x: ss.x, y: ss.y, z: ss.z, yaw: ss.yaw, lean: ss.l, height: h, prone: ss.pn }), w = held(ss.w); v = [...e, ss.yaw, ss.pitch, -ss.l * 0.24]; vm.set(ss.w, ss.t, opticFor(ss.w).id, ss.sk); this.sDist = (this.sDist || 0) + ss.sp * dt / 1.75; Object.assign(view, { visible: true, ads: !!ss.ads, adsTime: w.ads, speed: ss.sp, mdx: 0, mdy: 0, lean: ss.l, crouch: ss.c > 0.5, phase: this.sDist * Math.PI, air: false, empty: false, cook: ss.ck > 0, plant: ss.act === 'plant' ? ss.ap : 0, timer: 40, work: ss.act === 'defuse' || ss.act === 'reinforce', near: 0 }); }
    else { const k = clamp((this.t - this.deathAt) / 0.7, 0, 1), e = k * k * (3 - 2 * k), ks = this.states.get(this.killer); if (ks && k >= 1) { me.yaw = lerpAngle(me.yaw, Math.atan2(-(ks.x - me.x), -(ks.z - me.z)), Math.min(1, dt * 3)); me.pitch = lerp(me.pitch, 0.1, Math.min(1, dt * 3)); } v = [me.x, me.y + lerp(1.6, 0.28, e), me.z, me.yaw, me.pitch, e * 0.55]; view.visible = false; view.ads = false; }
    view.tan = 1; R.setView(...v); this.deadK = lerp(this.deadK, !live && !ss ? 1 : 0, Math.min(1, dt * 4)); this.hurtK *= Math.exp(-dt * 2.2); this.flashT = Math.max(0, this.flashT - dt); const low = live ? clamp((40 - this.mine.hp) / 40, 0, 1) : 0; R.hurtAmt = Math.max(this.hurtK * 0.8, low * (0.55 + 0.1 * Math.sin(this.t * 5.5))); R.flashAmt = clamp(this.flashT / 1.3, 0, 1) ** 0.7; R.deadAmt = this.deadK;
    this.audio.listen(v[0], v[1], v[2], v[3]); if ((this.inT = (this.inT || 0) - dt) < 0) { this.inT = 0.25; this.audio.setIndoor(!!this.world.raycast(v[0], v[1], v[2], 0, 1, 0, 9)); }
    R.syncPlayers(this.list, live ? this.myId : ss ? spec : null, this.roster, me.team, dt, this.latest.sides); if (!live && !ss && this.r.players.get(this.myId)) this.r.players.get(this.myId).op.root.visible = false;
    this.footsteps(dt); const d = this.latest.dev; R.setDevice(d); if (d && d.s === 'planted') { const iv = clamp(d.left / 26, 0.12, 1); if (this.t - (this.beepAt || 0) > iv) { this.beepAt = this.t; this.audio.beep([d.x, d.y + 0.3, d.z], d.left < 8 ? 2100 : 1700); } }
    if ((this.workT = (this.workT || 0) - dt) < 0) { this.workT = 0.42; for (const s of this.list) if (s.al && s.act === 'defuse') this.audio.clicks(s.id === this.myId ? null : [s.x, s.y + 0.4, s.z], [[Math.random() * 0.1, 2600 + Math.random() * 900, 0.6, 0.02], [0.16 + Math.random() * 0.1, 1700 + Math.random() * 600, 0.5, 0.035]], 0.42); }      // hands on the device can be heard
    for (const s of this.list) { const n = s.al && s.act === 'plant' ? typed(s.ap) : 0, o = this.typed.get(s.id) || 0; if (n !== o) { this.typed.set(s.id, n); if (n > o) this.audio.key(s.id === this.myId ? null : [s.x, s.y + 1.1, s.z], CODE[n - 1]); } }
    if (this.tr) this.tr.t += dt;
    // an empty magazine is let go of and falls to the ground
    for (let i = this.drops.length; i--;) { const d = this.drops[i], s = d.id === this.myId ? me : this.states.get(d.id); if (this.t < d.at) continue; this.drops.splice(i, 1); if (!s || (d.id === this.myId ? !alive : !s.al)) continue; const p = [s.x - Math.sin(s.yaw) * 0.42 + Math.cos(s.yaw) * 0.12, s.y + (s.c > 0.5 || s.crouch > 0.5 ? 0.6 : 1.05), s.z - Math.cos(s.yaw) * 0.42 - Math.sin(s.yaw) * 0.12]; R.magazine(p, s.y, d.small); if (d.id === this.myId || this.near(s, 14)) this.audio.clicks([p[0], s.y + 0.05, p[2]], [[0.42, 780, 0.7, 0.06], [0.55, 1300, 0.35, 0.04]], 0.32); }
    if ((this.burnT = (this.burnT || 0) - dt) < 0) { this.burnT = 0.62; for (const z of this.latest.zn || []) if (z[1] === 1) this.audio.burn([z[2], z[3] + 0.3, z[4]], clamp((z[6] - this.viewTick) / 60, 0.25, 1)); }
    R.syncNades(this.latest.nd); R.syncZones(this.latest.zn || [], this.viewTick, dt); R.update(dt, view); R.render(raw * 1000); this.hud.update(dt, this.mine, live, spec);
  }

  fire(def, eye, yaw, pitch, ads) {
    const R = this.r, me = this.me, seq = ++this.seq & 0x7fffffff; this.shots.push([seq, yaw, pitch, this.viewTick || 0]); this.mag--; this.lastShot = this.t;
    if (this.tr) this.tr.shots++; R.vm.fire(def); this.audio.gun(def.id, null); if (def.action) this.audio[def.action](null, def.action === 'pump' ? 0.22 : 0.3);
    const f = forward(yaw, pitch), r = rightVec(yaw), u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]], m = R.vm.muzzle(R.camera); R.muzzleFlash(m, def.slot || def.like === 'smg' || def.id === 'smg' ? 0.65 : 1, true); if (def.id === 'revolver') { /* the cases stay in the cylinder */ } else if (!def.action) R.casing(R.vm.eject(R.camera), yaw, false); else setTimeout(() => { if (!this.dead && this.active) R.casing(R.vm.eject(R.camera), this.me.yaw, def.id === 'shotgun'); }, 330);
    for (let i = 0; i < def.pellets; i++) {
      const [ox, oy] = spreadOffset(seq, i, this.spread), d = [f[0] + r[0] * ox + u[0] * oy, f[1] + r[1] * ox + u[1] * oy, f[2] + r[2] * ox + u[2] * oy], l = Math.hypot(...d); d[0] /= l; d[1] /= l; d[2] /= l;
      const h = this.world.raycast(eye[0], eye[1], eye[2], d[0], d[1], d[2], 140), L = h ? h.t : 140, who = this.bodyHit(eye, d, L); if (i % 3 === 0 && L > 4) R.tracer(m, d, who || L, def.v0, ads > 0.5 ? 0.5 : 0.8);
      if (h && !who) { const n = h.nx ? (h.nx > 0 ? 0 : 1) : h.ny ? (h.ny > 0 ? 2 : 3) : h.nz > 0 ? 4 : 5; R.impact(h.x, h.y, h.z, n, h.box && h.box.pid !== undefined ? 3 : 2, h.box && h.box.pid !== undefined ? h.box.pid : -1, h.box ? null : this.map.ground); if (i < 3) this.audio.impact([h.x, h.y, h.z], R.lastMat); }
    }
    this.bloom = Math.min(def.bloomMax, this.bloom + def.bloomPerShot); const [kv, kh] = recoilKick(def, this.shotIdx++), k = (0.95 + Math.random() * 0.1) * (ads > 0.5 ? 0.85 : 1) * (me.prone > 0.5 ? 0.55 : me.crouch > 0.5 ? 0.8 : 1); this.kickP += kv * k; this.kickY += kh * k;
  }
  // Grenades: pressing fire pulls the pin, holding aims, letting go throws. The fuse burns from the moment the pin is out.
  nades(dt, ms, alive, act, phase, eye, yaw, pitch) {
    const I = this.input, id = NADE_SLOTS[this.slot], c = this.cook, R = this.r, t = this.t, me = this.me;
    if (this.backAt && t > this.backAt) { this.backAt = 0; if (id) { this.cook = null; this.setSlot(this.has(this.lastGun) ? this.lastGun : 1); } }
    if (!c) {
      if (!I.down('fire')) this.wantCook = false; if (I.pressed && id) this.wantCook = true;
      if ((this.wantCook || I.pressed) && id && alive && act && ms.sl === this.slot && !ms.act && this.has(this.slot) && phase === PHASE.ACTION && t - this.slotAt > 0.42 && t - this.nadeAt > 0.7) { this.wantCook = false; this.cook = { id, at: t, fuse: NADES[id].fuse }; this.seqs.cookSeq++; this.audio.pin(); }
      return;
    }
    const left = c.fuse - (t - c.at); if (ms.ck > 0) c.seen = true;
    if (!alive || left < -0.4 || (!c.seen && t - c.at > 1.8 && !c.gone) || (c.seen && !ms.ck && !c.rel && left > 0.3)) { this.endCook(); if (alive) this.backAt = t + 0.05; return; }      // it went off, or was never pulled
    if (!c.rel && !(act && I.down('fire'))) { c.rel = true; this.seqs.throwSeq++; }
    if (c.rel && !c.gone && t - c.at >= NADES.windup + 0.06) { c.gone = true; this.throws++; R.vm.throwNade(); this.audio.lob(null); this.nadeAt = t; this.backAt = t + 0.4; this.hud.cook(0); R.setArc(null); }
    if (c.gone) { if (t - this.nadeAt > 0.39) this.cook = null; return; }
    this.hud.cook(Math.max(0, left), c.fuse); if (Math.ceil(left) !== c.beep) { if (c.beep) this.audio.click(null, 1700); c.beep = Math.ceil(left); }
    const [p, n] = flight(this.world, eye, yaw, pitch, [me.vx, me.vz], Math.max(0.05, left), c.id === 'fire'), r = rightVec(yaw); const m = Math.min(n - 1, 42); for (let i = 0; i < m; i++) { const k = (1 - i / m) ** 2; p[i * 3] += r[0] * 0.26 * k; p[i * 3 + 1] -= 0.12 * k; p[i * 3 + 2] += r[2] * 0.26 * k; }      // drawn from the hand, not from the eye
    R.setArc(p, n, clamp(1.6 - left, 0, 1));
  }
  // whatever ends it here, the server is told to let go: a live grenade must never stay in a hand that no longer shows it
  // 0 … 1: how far a wall right in front pushes the gun back. Only what it looks like: shots leave from the eye, as always
  crowded(eye, yaw, pitch, vm) { if (!vm.U || vm.U.item || this.t - this.lastShot < 0.5) return 0; const d = forward(yaw, pitch), reach = 0.36 + Math.abs(vm.U.muzzle || 0) * 0.9, h = this.world.raycast(eye[0], eye[1], eye[2], d[0], d[1], d[2], reach); return h ? clamp((reach - h.t) / 0.45, 0, 1) : 0; }
  endCook() { if (this.cook) { if (!this.cook.rel) this.seqs.throwSeq++; this.cook = null; this.hud?.cook(0); this.r.setArc(null); } this.wantCook = false; }
  // rough body test, only to decide whether to draw a bullet hole on the wall behind somebody
  bodyHit(o, d, L) { for (const p of this.list) { if (!p.al || p.id === this.myId) continue; const x = p.x - o[0], z = p.z - o[2], h2 = d[0] * d[0] + d[2] * d[2], t = (x * d[0] + z * d[2]) / (h2 || 1); if (t < 0 || t > L) continue; const y = o[1] + d[1] * t - p.y; if ((x - d[0] * t) ** 2 + (z - d[2] * t) ** 2 < 0.09 && y > 0 && y < 1.85 - p.c * 0.6 - p.pn * 0.6) return t; } return 0; }

  footsteps(dt) {
    for (const s of this.list) { if (!s.al || s.id === this.myId || s.id === this.specId || s.c > 0.5 || s.cr || s.sp < 2.4 || !this.near(s, 32)) continue; const o = this.steps.get(s.id) || 0, n = o + s.sp * dt / 1.75; this.steps.set(s.id, n); if (Math.floor(n) > Math.floor(o)) this.audio.step([s.x, s.y + 0.1, s.z], this.surface(s.x, s.y, s.z), s.t === this.me.team ? 0.4 : 0.85); }
  }
  surface(x, y, z) {
    if (y > 0.05) { let m = null; this.world.query(x - 0.1, y - 0.08, z - 0.1, x + 0.1, y + 0.02, z + 0.1, (b) => { m = b.mat; return true; }); if (m) return /metal|container|car_|truck|barrel|rack|roof$|reinforced|glass|crane/.test(m) ? 'metal' : /crate|wood|desk|table|plywood|palm/.test(m) ? 'wood' : m === 'counter' ? 'tile' : 'concrete'; }
    return floorAt(this.map, x, z);
  }
  mates() { return this.list.filter((p) => p.al && p.t === this.me.team && p.id !== this.myId); }
  spectate() { if (this.t - this.deathAt < 2.4) return null; const m = this.mates(); if (!m.length) return this.specId = null; if (!m.some((p) => p.id === this.specId)) this.specId = m[0].id; return this.specId; }
  cycleSpec() { const m = this.mates(); if (m.length) this.specId = m[(m.findIndex((p) => p.id === this.specId) + 1) % m.length].id; }
  siteAt(x, z) { for (const [k, s] of Object.entries(this.map.sites)) if (x >= s.min[0] && x <= s.max[0] && z >= s.min[1] && z <= s.max[1]) return k; return null; }
  lookWall() { const e = eyePos(this.world, this.me), h = this.world.raycast(...e, ...forward(this.me.yaw, this.me.pitch), 2.4); return h && h.box && h.box.wallId !== undefined ? this.world.walls[h.box.wallId] : null; }
}
