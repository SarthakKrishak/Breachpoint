// Authoritative match simulation. Runs in the browser (vs bots) and on the server (online).
import {
  DT, PLAYER, PHASE, isFrozen, TIMING, LIMITS, WEAPONS, PRIMARIES, SIDEARMS, ARENA_WEAPONS, PANEL, BREACH, DEVICE, MELEE, BOT_NAMES,
  ZONES, BODY_PEN, VEST_PEN, MAT_PEN, PEN_DEFAULT, NADES, NADE_SLOTS, NADE_IDS, SLOTS, KNIFE, ITEMS, held, spreadOffset, shotSpread,
} from './constants.js';
import { MAPS } from './maps.js';
import { World, raySphere, forward, rightVec, wrapAngle } from './physics.js';
import { stepMovement, eyePos, reaches, stanceFromHeight } from './movement.js';
import { NavGrid } from './nav.js';
import { BotBrain } from './bot.js';
import { nadeLaunch, stepNade } from './nade.js';
import { think } from './tactics.js';
import { SMOKE, FIRE, smokeCells, smokeFront, fireCells } from './zones.js';
import { MONEY, VEST, KIT_TIME, startMoney, bounty, bare, spent, trade } from './economy.js';
import { SKINS } from './skins.js';
import { tableBoxes, tableSlots, arenaSpawn, lookSlot, PICK_RANGE } from './arena.js';

// What a person's own movement may add up to. PACE is the fastest anybody runs plus a margin and SLACK what can be ahead of it. Only a gap in
// the connection gives more, for the time nothing was heard (at most STALL seconds), so nobody can stand still and save up for a leap.
const PACE = PLAYER.runSpeed * Math.max(...Object.values(WEAPONS).map((w) => w.speedMult)) * 1.15, KNIFE_PACE = PLAYER.runSpeed * ITEMS.knife.speedMult * 1.15, SLACK = PACE * 0.4, STALL = 1.5;
const RISE = PLAYER.jumpVel ** 2 / (2 * PLAYER.gravity) + PLAYER.vaultMax + 0.2, AIRTIME = 2.5;
const HISTORY = 40;

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

function emptyInput() {
  return {
    mx: 0, mz: 0, walk: false, crouch: false, prone: false, jump: false, ads: false,
    fire: false, fireSeq: 0, reload: false, interact: false, gadgetSeq: 0, meleeSeq: 0, stabSeq: 0, mv: 0, cookSeq: 0, throwSeq: 0,
    slot: 0, lean: 0, pick: null,
  };
}

// Build the World a match uses (arena mode adds weapon tables). Client must use the same.
export function buildWorld(map, mode) {
  return new World(map, { extraBoxes: mode === 'arena' ? tableBoxes(map) : [] });
}

export class Sim {
  constructor(opts = {}) {
    this.opts = {
      mapId: 'nightfall', mode: 'normal', teamSize: 5, botLevel: 'normal', roundTime: 120, roundsToWin: 4,
      ...opts,
    };
    if (this.opts.mode !== 'arena' && this.opts.mode !== 'training') this.opts.mode = 'normal';
    this.arena = this.opts.mode === 'arena';
    this.training = this.opts.mode === 'training';
    this.economy = this.opts.mode === 'normal' && this.opts.money !== false && this.opts.money !== 0; this.losses = [0, 0]; this.newHalf = true;      // money: false makes every weapon free
    this.map = MAPS[this.opts.mapId];
    this.world = buildWorld(this.map, this.opts.mode);
    this.slots = this.arena ? tableSlots(this.map) : [];
    this.damagedThisTick = new Map();
    this.nav = new NavGrid(this.world);
    this.players = new Map();
    this.order = [];
    this.tick = 0;
    this.time = 0;
    this.acc = 0;
    this.teamSide = ['atk', 'def'];
    this.score = [0, 0];
    this.round = 0;
    this.phase = PHASE.WARMUP;
    this.phaseEnd = this.training ? 0.5 : TIMING.warmup;
    this.events = [];
    this.device = null;
    this.charges = [];
    this.chargeId = 1;
    this.noises = [];
    this.bullets = [];      // projectiles in flight
    this.impacts = [];      // bullet impacts this tick → one compact event
    this.nades = [];
    this.nadeId = 1;
    this.zones = [];        // smoke clouds and burning ground
    this.skins = {};        // player → { weapon: skin }
    this.attackSite = 'A';
    this.brokenThisTick = [];
    this.winner = -1;
    this.nextBotName = 0;
    this.trust = false;                                     // true: the only person plays on this computer, so there is nobody to cheat
    this.clock = () => performance.now() / 1000;            // real time, because the simulation of a busy server can run late
  }

  // ───────────── players
  // arena: the player's rank badge (index into ARENAS), shown to everybody
  addPlayer({ id, name, team, isBot = false, level, arena = null, skins = null }) {
    const p = {
      id, name, team, isBot, arena,
      alive: false, hp: PLAYER.maxHp,
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, onGround: true, crouch: 0, prone: 0, height: PLAYER.height,
      yaw: 0, pitch: 0, lean: 0,
      input: emptyInput(),
      lastFireSeq: 0, lastGadgetSeq: 0, lastMeleeSeq: 0, lastStabSeq: 0, lastCookSeq: 0, lastThrowSeq: 0, lastInteract: false,
      shots: [], shotNo: 0, ads: 0, bag: bare().bag, nadeNext: 0, cook: 0, letGo: false, nadeAim: null,
      loadout: { primary: 'rifle', sidearm: 'pistol' }, lastGun: 0, money: 0, vest: 0, kit: false, had: null,
      slot: 0, weapons: [], reloadEnd: 0, nextFire: 0, switchEnd: 0, bloom: 0,
      meleeNext: 0, act: null, reinforceLeft: 0, breachLeft: 0,
      kills: 0, deaths: 0, score: 0,
      speed: 0, velX: 0, velZ: 0, px: 0, pz: 0, sx: 0, sz: 0, hist: [],
      lastAttacker: null, lastHurtTime: -10,
      brain: null,
    };
    if (isBot) {
      p.brain = new BotBrain(this, p, level || this.opts.botLevel);
      p.brain.pickLoadout();
    }
    // place at spawn; during warmup players are alive (but frozen and invulnerable)
    const side = this.teamSide[team];
    const spawns = this.map.spawns[side];
    const n = [...this.players.values()].filter((q) => q.team === team).length;
    const sp = this.arena ? arenaSpawn(this.map, side, n) : spawns[n % spawns.length];
    p.x = p.px = sp[0]; p.z = p.pz = sp[1]; this.landed(p);
    p.yaw = Math.atan2(sp[0], sp[1]);
    p.alive = this.phase === PHASE.WARMUP;
    if (this.economy) { const m = [...this.players.values()].filter((q) => q.team === team); p.money = m.length && this.round ? Math.round(m.reduce((a, q) => a + q.money, 0) / m.length / 50) * 50 : startMoney(this.opts.roundsToWin); }      // who comes late has what the others have
    this.giveWeapons(p); this.setSkins(p, skins || (isBot ? this.botSkins() : null));
    this.players.set(id, p);
    this.order.push(id);
    this.emit({ e: 'roster', list: this.roster() });
    return p;
  }

  botName() {
    const n = BOT_NAMES[this.nextBotName % BOT_NAMES.length];
    this.nextBotName++;
    return n;
  }

  addBot(team, level, name = null) {
    const id = 'b' + Math.random().toString(36).slice(2, 8);
    return this.addPlayer({ id, name: (name || this.botName()) + ' [BOT]', team, isBot: true, level });
  }

  // Weapon finishes. The caller has checked them (cleanSkins). About a third of the bots like to show off.
  setSkins(p, list) { const s = { ...this.skins }; delete s[p.id]; if (list && Object.keys(list).length) s[p.id] = list; this.skins = s; }
  botSkins() { if (Math.random() > 0.35) return null; const s = SKINS[Math.floor(Math.random() * SKINS.length)].id; return Object.fromEntries(Object.keys(WEAPONS).map((w) => [w, s])); }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.setSkins(p, null);
    this.players.delete(id);
    this.order = this.order.filter((x) => x !== id);
    this.emit({ e: 'roster', list: this.roster() });
    if (p.alive) this.emit({ e: 'leave', id });
  }

  // Convert a human slot to a bot (e.g. on disconnect).
  replaceWithBot(id) {
    const p = this.players.get(id);
    if (!p || p.isBot) return;
    p.isBot = true;
    p.name = p.name + ' [BOT]';
    p.brain = new BotBrain(this, p, this.opts.botLevel);
    p.input = emptyInput();
    p.lastFireSeq = p.lastGadgetSeq = p.lastMeleeSeq = p.lastStabSeq = p.lastCookSeq = p.lastThrowSeq = 0;
    p.input.slot = p.slot > 1 && !p.cook ? p.lastGun : p.slot; p.letGo = !!p.cook;
    p.shots.length = 0; p.vault = null;
    if (!this._claims) this._claims = new Set();
    p.brain.onRoundStart();
    this.emit({ e: 'roster', list: this.roster() });
  }

  // The reverse: a person takes a bot's seat, where it stands and with what it carries.
  takeOver(id, name, fresh = false, arena = null, skins = null) {
    const p = this.players.get(id);
    if (!p || !p.isBot) return false;
    p.isBot = false; p.brain = null; p.name = name; p.arena = arena; this.setSkins(p, skins);
    p.input = { ...emptyInput(), slot: p.slot };
    p.lastFireSeq = p.lastGadgetSeq = p.lastMeleeSeq = p.lastStabSeq = p.lastCookSeq = p.lastThrowSeq = 0; p.letGo = !!p.cook; p.nadeAim = null;
    p.shots.length = 0; p.shotNo = 0; p.act = null; p.vault = null; p.lastInteract = false;
    this.landed(p); p.tpAck = -1;
    if (fresh) p.kills = p.deaths = p.score = 0;
    this.emit({ e: 'roster', list: this.roster() });
    this.emit({ e: 'tp', id, n: p.tpSeq = (p.tpSeq || 0) + 1, x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: r3(p.yaw) });
    return true;
  }

  roster() {
    return this.order.map((id) => {
      const p = this.players.get(id);
      return { id, name: p.name, team: p.team, bot: p.isBot, k: p.kills, d: p.deaths, s: p.score, ...(p.arena === null || p.isBot ? {} : { ar: p.arena }) };
    });
  }

  sideOf(p) { return this.teamSide[p.team]; }
  // the first player for whom f is true
  who(f) { for (const p of this.players.values()) if (f(p)) return p; return null; }
  teamOfSide(side) { return this.teamSide[0] === side ? 0 : 1; }

  emit(ev) { this.events.push(ev); }

  // ───────────── input from humans
  setInput(id, inp) {
    const p = this.players.get(id);
    if (!p || p.isBot) return;
    const I = p.input, now = this.clock(), gap = Math.max(0, now - p.heardAt), pace = I.slot === KNIFE || p.slot === KNIFE || inp.slot === KNIFE ? KNIFE_PACE : PACE, gain = Math.min(STALL, gap) * pace; p.heardAt = now;
    p.reach = Math.min(p.reach + gain, Math.max(pace * 0.4, p.reach - gain, gain)); p.airT += p.onGround ? 0 : Math.min(gap, 0.25);
    const num = (v, m) => (typeof v === 'number' ? Math.max(-m, Math.min(m, v)) || 0 : 0);
    I.mx = num(inp.mx, 1); I.mz = num(inp.mz, 1);
    I.walk = !!inp.walk; I.crouch = !!inp.crouch; I.prone = !!inp.prone; I.jump = !!inp.jump; I.ads = !!inp.ads;
    I.fire = !!inp.fire; I.reload = !!inp.reload; I.interact = !!inp.interact;
    if (typeof inp.fireSeq === 'number') I.fireSeq = inp.fireSeq;
    if (typeof inp.gadgetSeq === 'number') I.gadgetSeq = inp.gadgetSeq;
    if (typeof inp.meleeSeq === 'number') I.meleeSeq = inp.meleeSeq;
    if (typeof inp.stabSeq === 'number') I.stabSeq = inp.stabSeq;
    if (typeof inp.mv === 'number') I.mv = inp.mv | 0;
    if (typeof inp.cookSeq === 'number') I.cookSeq = inp.cookSeq;
    if (typeof inp.throwSeq === 'number') I.throwSeq = inp.throwSeq;
    // every shot carries the exact aim at the moment the trigger broke: [number, yaw, pitch, viewTick]. The number decides where in the
    // spread the bullet goes, so it has to count on; otherwise somebody could always send the one that flies straight.
    if (Array.isArray(inp.shots)) {
      for (const q of inp.shots.slice(0, 6)) {
        if (Array.isArray(q) && q.length >= 3 && q.slice(0, 3).every((v) => typeof v === 'number' && Math.abs(v) < 3e9) && p.shots.length < 6) {
          const n = q[0] & 0x7fffffff, on = n - p.shotNo; p.shotNo = !p.shotNo || (on > 0 && on < 5) ? n : p.shotNo + 1 & 0x7fffffff;
          p.shots.push([p.shotNo, q[1], Math.max(-1.5, Math.min(1.5, q[2])), q[3] | 0]);
        }
      }
    }
    if (Number.isInteger(inp.slot) && inp.slot >= 0 && inp.slot < SLOTS) I.slot = inp.slot;
    I.lean = num(inp.lean, 1);
    // without money, weapons can be changed until the round goes live, in training at any time
    const L = p.loadout, open = !this.economy && (this.phase === PHASE.PREP || this.phase === PHASE.WARMUP || this.training);
    if (!this.arena && inp.loadout !== L.primary && (PRIMARIES.includes(inp.loadout) || (this.training && inp.loadout === 'sniper'))) { L.primary = inp.loadout; if (open) this.giveWeapons(p); }
    if (inp.sidearm !== L.sidearm && SIDEARMS.includes(inp.sidearm)) { L.sidearm = inp.sidearm; if (open) p.weapons[1] = this.fresh(L.sidearm); }
    if (typeof inp.yaw === 'number' && Math.abs(inp.yaw) < 1e5) p.yaw = inp.yaw;
    if (typeof inp.pitch === 'number' && isFinite(inp.pitch)) p.pitch = Math.max(-1.5, Math.min(1.5, inp.pitch));
    if (typeof inp.tp === 'number') p.tpAck = inp.tp;
    if (Array.isArray(inp.pos) && p.alive && (p.tpAck === undefined || p.tpAck === (p.tpSeq || 0))) this.acceptMove(p, inp.pos, inp.h);
  }

  // People move on their own computer, so their game feels immediate. The server checks that the result is possible: not faster than
  // running, not through walls, not higher than a jump and a climb, and not in the air for longer than those take.
  acceptMove(p, pos, hIn) {
    const [x, y, z] = pos;
    if (![x, y, z].every((v) => typeof v === 'number' && isFinite(v)) || this.phase === PHASE.MATCH_END) return;
    const now = this.clock(), h = Math.max(PLAYER.proneHeight, Math.min(PLAYER.height, +hIn || PLAYER.height)), d = Math.hypot(x - p.x, z - p.z);
    let ok = y > -0.1 && y < 6, ground = p.onGround;
    if (this.isFrozen()) ok &&= d <= 0.05 && (this.phase !== PHASE.PREP || Math.hypot(x - p.sx, z - p.sz) <= 0.3);      // small steps must not add up
    else if (!this.trust) {
      const cost = d * (h < 0.8 ? 2.5 : h < 1.25 && p.onGround ? 1.6 : 1); ok &&= cost <= p.reach + 0.05; if (ok) p.reach -= cost;
      ok &&= d <= 0.3 || this.passable(p, x, y, z, h);
    }
    ok &&= !this.world.overlapsBody(x, y + 0.05, z, PLAYER.radius - 0.08, h - 0.1);
    if (ok) {
      ground = this.standing(x, y, z);
      if (ground) { p.groundY = Math.max(0, y); p.airT = 0; } else if (!this.trust) {
        if (y > p.groundY + (now < p.heavy ? 0.3 : RISE)) ok = false; else if (p.airT > AIRTIME) { ok = false; this.settle(p); p.heavy = now + 5; }      // nobody hovers, and who tried stays down for a while
      }
    }
    if (!ok) return this.emit({ e: 'tp', id: p.id, n: p.tpSeq = (p.tpSeq || 0) + 1, x: r2(p.x), y: r2(p.y), z: r2(p.z) });
    p.x = x; p.y = y; p.z = z; p.height = h; p.onGround = ground;
    stanceFromHeight(p);
  }

  // a new place: the movement checks start over
  landed(p) { p.heardAt = this.clock(); p.reach = SLACK; p.airT = p.heavy = 0; p.groundY = p.y; p.onGround = true; }

  // Something underfoot: the ground, or a box that ends just below the feet.
  standing(x, y, z) { const r = PLAYER.radius + 0.01; return y <= 0.03 || this.world.query(x - r, y - 0.06, z - r, x + r, y + 0.03, z + r, (b) => b.y1 <= y + 0.03); }

  // A long step (slow computers and lost packets make them) has to have a clear way, straight or around one corner.
  passable(p, x, y, z, h) {
    const at = Math.max(p.y, y) + h * 0.55, W = this.world, free = (ax, az, bx, bz) => W.los(ax, at, az, bx, at, bz);
    return free(p.x, p.z, x, z) || (free(p.x, p.z, x, p.z) && free(x, p.z, x, z)) || (free(p.x, p.z, p.x, z) && free(p.x, z, x, z));
  }

  // Down to whatever is below.
  settle(p) { const s = { x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, onGround: false, height: p.height }; for (let i = 0; i < 40 && !s.onGround; i++) this.world.moveBody(s, 0, -0.2, 0); p.y = s.y; p.groundY = s.y; p.airT = 0; p.onGround = true; }

  // Freeze time: until the round goes live nobody leaves their spawn. Looking, crouching and choosing weapons still work.
  isFrozen() { return isFrozen(this.phase); }

  // ───────────── main loop
  update(dt) {
    this.acc += Math.min(dt, 0.25);
    let steps = 0;
    while (this.acc >= DT && steps < 8) {
      this.step();
      this.acc -= DT;
      steps++;
    }
    return steps;
  }

  step() {
    this.tick++;
    this.time += DT;
    this.nav.flush();
    const t = this.time;

    // phases
    if (this.phase === PHASE.WARMUP && t >= this.phaseEnd) { if (this.training) this.startTraining(); else this.startRound(); }
    else if (this.phase === PHASE.PREP && t >= this.phaseEnd) {
      this.phase = PHASE.ACTION;
      this.phaseEnd = t + this.opts.roundTime;
      this.emit({ e: 'phase', phase: this.phase });
    } else if (this.phase === PHASE.ROUND_END && t >= this.phaseEnd) {
      this.nextRoundOrEnd();
    }

    if (!this.training && this.who((p) => p.isBot)) think(this);
    for (const id of this.order) {
      const p = this.players.get(id);
      if (!p.alive) continue;
      if (p.isBot) {
        p.brain.update(DT);
        const w = held(this.inHand(p));
        stepMovement(this.world, p, p.input, DT, w.speedMult, this.isFrozen());
        if (!this.isFrozen()) this.separate(p);
        p.lean += ((p.input.lean || 0) - p.lean) * Math.min(1, DT * 10);
      } else {
        p.lean += (p.input.lean - p.lean) * Math.min(1, DT * 12);
      }
      // human positions arrive per client frame, not per tick: smooth the derived velocity
      const kv = p.isBot ? 1 : 0.3;
      p.velX = (p.velX || 0) + ((p.x - p.px) / DT - (p.velX || 0)) * kv;
      p.velZ = (p.velZ || 0) + ((p.z - p.pz) / DT - (p.velZ || 0)) * kv;
      p.speed = Math.hypot(p.velX, p.velZ);
      p.px = p.x; p.pz = p.z;
      const cw = held(this.inHand(p));
      const aim = p.input.ads && !cw.item && !p.reloadEnd && t >= p.switchEnd ? 1 : 0;
      p.ads = Math.max(0, Math.min(1, p.ads + (aim ? DT / cw.ads : -DT / cw.ads * 1.4)));
      this.updateWeapon(p);
      this.updateInteract(p);
      this.updateGadgets(p);
    }

    this.updateBullets();
    this.updateNades();
    if (this.zones.length) this.updateZones();
    this.updateCharges();
    if (this.training) this.updateTraining(); else this.updateObjective();
    this.recordHistory();

    if (this.impacts.length) { this.emit({ e: 'im', l: this.impacts }); this.impacts = []; }
    if (this.brokenThisTick.length) {
      this.emit({ e: 'pb', ids: this.brokenThisTick });
      this.brokenThisTick = [];
    }
    if (this.damagedThisTick.size) {
      const ids = [], r = [];
      for (const [pid, b] of this.damagedThisTick) if (b.alive) { ids.push(pid); r.push(r2(Math.max(0, b.hp / b.maxHp))); }
      if (ids.length) this.emit({ e: 'pd', ids, r });
      this.damagedThisTick.clear();
    }
    // expire noises
    if (this.noises.length && this.noises[0].t < t - 2) this.noises = this.noises.filter((n) => n.t > t - 2);
  }

  // keep bots from standing inside each other / inside players
  separate(p) {
    for (const q of this.players.values()) {
      if (q === p || !q.alive || Math.abs(q.y - p.y) > 1.4) continue;
      const dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz);
      if (d >= 0.62 || d < 1e-4) continue;
      const k = (0.62 - d) * 0.25 / d;
      this.world.moveBody(p, dx * k, 0, dz * k);
    }
  }

  // ───────────── rounds
  startRound() {
    this.round++;
    this.phase = PHASE.PREP;
    this.phaseEnd = this.time + (this.arena ? TIMING.pick : this.economy ? TIMING.shop : TIMING.prep);
    this.world.resetWalls();
    this.nav.rebuild();
    this.device = null;
    this.charges = [];
    this.bullets = []; this.nades = []; this.zones = [];
    this.attackSite = Math.random() < 0.5 ? 'A' : 'B';
    const counters = { atk: 0, def: 0 };
    for (const id of this.order) {
      const p = this.players.get(id), lived = p.alive && !this.newHalf;
      const side = this.sideOf(p);
      const spawns = this.map.spawns[side];
      const i = counters[side]++;
      if (this.arena) {
        [p.x, p.z] = arenaSpawn(this.map, side, i);
      } else {
        const sp = spawns[i % spawns.length];
        const j = Math.floor(i / spawns.length);
        p.x = sp[0] + (j ? (Math.random() - 0.5) * 1.5 : 0);
        p.z = sp[1] + (j ? (Math.random() - 0.5) * 1.5 : 0);
      }
      p.y = 0; p.vx = p.vy = p.vz = 0; p.crouch = 0; p.prone = 0; p.height = PLAYER.height; p.lean = 0;
      p.px = p.sx = p.x; p.pz = p.sz = p.z; p.tag = p.slow = 0;
      // face toward the objective (normal) or the weapon table (arena)
      const tgt = this.arena ? [this.map.arena[side].x, this.map.arena[side].z]
        : side === 'atk' ? this.siteCenter(this.attackSite) : [0, 0];
      p.yaw = Math.atan2(-(tgt[0] - p.x), -(tgt[1] - p.z));
      p.pitch = 0;
      p.alive = true; p.hp = PLAYER.maxHp;
      p.act = null; p.vault = null; p.shots.length = 0; p.ads = 0;
      p.velX = p.velZ = p.speed = 0;
      if (!this.economy) p.bag = { ...LIMITS.nades }; p.nadeNext = 0; p.cook = 0; p.letGo = false; p.nadeAim = null;
      p.reinforceLeft = side === 'def' && !this.arena ? LIMITS.reinforcePerPlayer : 0;
      p.breachLeft = side === 'atk' && !this.arena ? LIMITS.breachPerPlayer : 0;
      this.landed(p);
      p.lastAttacker = null;
      if (this.economy) this.outfit(p, lived); else { if (p.isBot) p.brain.pickLoadout(); this.giveWeapons(p); }
      p.input.slot = p.slot;
      if (p.isBot) p.brain.onRoundStart();
      this.emit({ e: 'tp', id: p.id, n: p.tpSeq = (p.tpSeq || 0) + 1, x: r2(p.x), y: 0, z: r2(p.z), yaw: r3(p.yaw) });
    }
    if (this.newHalf) this.losses = [0, 0]; this.newHalf = false;
    if (this.economy) { this.force = [Math.random() < 0.5, Math.random() < 0.5]; for (const p of this.players.values()) if (p.isBot) p.brain.shop(); }      // once everybody's money is known
    this.emit({ e: 'round', n: this.round, sides: this.teamSide.slice(), site: null });
    this.emit({ e: 'reset' });
    this.emit({ e: 'phase', phase: this.phase });
  }

  // ───────────── training: one player, targets that keep coming, no rounds
  startTraining() {
    this.round = 1; this.phase = PHASE.ACTION; this.phaseEnd = Infinity;
    for (const id of this.order) this.respawn(this.players.get(id));
    this.emit({ e: 'round', n: 1, sides: this.teamSide.slice(), site: null });
    this.emit({ e: 'phase', phase: this.phase });
  }

  respawn(p) {
    let at = null;
    if (p.isBot) at = this.targetSpot(p);
    else { const L = this.map.spawns.atk; at = L[Math.floor(Math.random() * L.length)]; }
    Object.assign(p, { x: at[0], z: at[1], y: 0, vx: 0, vy: 0, vz: 0, crouch: 0, prone: 0, height: PLAYER.height, lean: 0, px: at[0], pz: at[1], sx: at[0], sz: at[1], tag: 0, slow: 0, velX: 0, velZ: 0, speed: 0, alive: true, hp: PLAYER.maxHp, act: null, vault: null, ads: 0, cook: 0, letGo: false, nadeAim: null, nadeNext: 0, breachLeft: p.isBot ? 0 : LIMITS.breachPerPlayer, reinforceLeft: 0, pitch: 0 });
    p.bag = { ...LIMITS.nades }; p.shots.length = 0; this.landed(p);
    const foe = this.who((q) => q.isBot !== p.isBot), to = foe && p.isBot ? foe : { x: 0, z: 0 };
    p.yaw = Math.atan2(-(to.x - p.x), -(to.z - p.z));
    if (p.isBot) p.brain.pickLoadout();
    this.giveWeapons(p); p.input.slot = p.slot;
    if (p.isBot) p.brain.onRoundStart();
    this.emit({ e: 'tp', id: p.id, n: p.tpSeq = (p.tpSeq || 0) + 1, x: r2(p.x), y: 0, z: r2(p.z), yaw: r3(p.yaw) });
  }

  // A place for the next target: a fair distance from the player. Targets that don't shoot appear where they can be seen, the others out of sight.
  targetSpot(p) {
    const me = this.who((q) => !q.isBot) || { x: 0, y: 0, z: 0 }, fight = this.opts.drill === 'fight', [x0, z0, x1, z1] = this.map.bounds;
    let best = null, bs = -Infinity;
    for (let i = 0; i < 60; i++) {
      const x = x0 + 1 + Math.random() * (x1 - x0 - 2), z = z0 + 1 + Math.random() * (z1 - z0 - 2);
      if (!this.nav.isFree(x, z)) continue;
      const d = Math.hypot(x - me.x, z - me.z), seen = this.world.los(me.x, me.y + 1.6, me.z, x, 1.4, z);
      let s = Math.random() * 4 - Math.abs(d - (fight ? 24 : 16)) * 0.35 - (d < 7 ? 30 : 0) + (seen === fight ? -9 : 0);
      for (const q of this.players.values()) if (q !== p && q.isBot && q.alive && Math.hypot(q.x - x, q.z - z) < 3) s -= 8;
      if (s > bs) { bs = s; best = [x, z]; }
    }
    return best || this.map.spawns.def[0];
  }

  updateTraining() {
    if (this.phase !== PHASE.ACTION) return;
    for (const p of this.players.values()) {
      if (!p.alive) { if (this.time > (p.diedAt || 0) + (p.isBot ? 1.6 : 2.6)) this.respawn(p); continue; }
      if (p.isBot) continue;
      for (const w of p.weapons) if (w) w.reserve = WEAPONS[w.id].reserve;                                // endless ammunition
      if (this.time > p.nadeNext + 2 && !p.cook) { p.bag = { ...LIMITS.nades }; p.breachLeft = LIMITS.breachPerPlayer; }
      if (p.hp < PLAYER.maxHp && this.time > p.lastHurtTime + 4) p.hp = Math.min(PLAYER.maxHp, p.hp + 1);
    }
  }

  // ───────────── money (see economy.js)
  gearOf(p) { return { w0: p.weapons[0]?.id || null, w1: p.weapons[1].id, bag: { ...p.bag }, vest: p.vest, kit: p.kit }; }
  // the start of a round: who survived the last one keeps everything and gets full magazines, the others have a pistol
  outfit(p, lived) {
    if (this.newHalf) p.money = startMoney(this.opts.roundsToWin);
    const e = lived ? this.gearOf(p) : bare(); this.wear(p, e); p.had = { ...e, bag: { ...e.bag }, money: p.money }; p.slot = e.w0 ? 0 : 1; p.lastGun = p.slot; p.rack = {};
    p.reloadEnd = 0; p.nextFire = 0; p.switchEnd = 0; p.bloom = 0; p.cook = 0;
  }
  wear(p, e) { p.weapons = [e.w0, e.w1].map((id, i) => (!id ? null : p.weapons[i]?.id === id && this.phase !== PHASE.PREP ? p.weapons[i] : this.fresh(id))); p.bag = { ...e.bag }; p.vest = e.vest; p.kit = e.kit; }
  // Freeze time only. back = true returns something bought in this freeze time.
  buy(id, what, back = false) {
    const p = this.players.get(id); if (!this.economy || this.phase !== PHASE.PREP || !p?.alive || !p.had || typeof what !== 'string') return false;
    const e = trade(p.had, this.gearOf(p), what, !!back, this.sideOf(p)); if (!e) return false; const left = p.had.money - spent(p.had, e); if (left < 0) return false;
    this.wear(p, e); p.money = left; if (!p.weapons[p.slot]) p.slot = p.lastGun = p.input.slot = 1; return true;
  }
  pay(p, n) { if (this.economy) p.money = Math.max(0, Math.min(MONEY.max, p.money + n)); }
  // everybody's money for the round that has just ended
  payday(team, reason) {
    const device = reason === 'detonated' || reason === 'defused', planted = this.device && reason === 'defused';
    if (team < 0) { for (const p of this.players.values()) this.pay(p, MONEY.loss[0]); return; }
    const lost = MONEY.loss[Math.min(MONEY.loss.length - 1, this.losses[1 - team])]; this.losses[1 - team]++; this.losses[team] = Math.max(0, this.losses[team] - 1);
    for (const p of this.players.values()) this.pay(p, p.team === team ? (device ? MONEY.winDevice : MONEY.win) : lost + (planted ? MONEY.plantLost : 0));
  }

  // what a player holds: a gun, the knife, or a grenade in slots 2 to 5
  inHand(p) { return p.act?.type === 'plant' ? 'device' : p.slot === KNIFE ? 'knife' : NADE_SLOTS[p.slot] || p.weapons[p.slot]?.id || 'pistol'; }
  fresh(id) { const w = WEAPONS[id]; return { id, mag: w.mag, reserve: w.reserve }; }

  giveWeapons(p) {
    const pistol = this.fresh(this.economy ? 'pistol' : p.loadout.sidearm); p.rack = {};
    if (this.arena || this.economy) {
      // arena: start with a sidearm, grab a primary from the table
      p.weapons = [null, pistol];
      p.slot = 1;
    } else {
      const pr = WEAPONS[p.loadout.primary] || WEAPONS.rifle;
      p.weapons = [{ id: pr.id, mag: pr.mag, reserve: pr.reserve }, pistol];
      p.slot = 0;
    }
    p.reloadEnd = 0; p.nextFire = 0; p.switchEnd = 0; p.bloom = 0; p.lastGun = p.slot; p.cook = 0;
  }

  // Arena: take a weapon from the table.
  pickWeapon(p, id) {
    if (!ARENA_WEAPONS.includes(id)) return;
    p.weapons[0] = p.rack[id] ||= this.fresh(id);             // putting a gun back and taking it again does not refill it
    p.slot = 0; p.input.slot = 0;
    p.reloadEnd = 0; p.lastGun = 0;
    p.switchEnd = this.time + 0.6;
    this.emit({ e: 'pick', id: p.id, w: id });
  }

  endRound(winSide, reason) {
    this.endRoundTeam(this.teamOfSide(winSide), reason);
  }

  // team = -1 → draw (no point awarded)
  endRoundTeam(team, reason) {
    if (this.phase !== PHASE.ACTION && this.phase !== PHASE.PREP) return;
    if (team >= 0) this.score[team]++;
    if (this.economy) this.payday(team, reason);
    this.phase = PHASE.ROUND_END;
    this.phaseEnd = this.time + TIMING.roundEnd;
    this.emit({ e: 'roundEnd', team, side: team >= 0 ? this.teamSide[team] : null, reason, score: this.score.slice() });
    this.emit({ e: 'phase', phase: this.phase });
  }

  updateArenaObjective() {
    const alive = [0, 0], hp = [0, 0], total = [0, 0];
    for (const p of this.players.values()) {
      total[p.team]++;
      if (p.alive) { alive[p.team]++; hp[p.team] += p.hp; }
    }
    if (total[0] && total[1]) {
      if (alive[0] === 0 && alive[1] === 0) return this.endRoundTeam(-1, 'draw');
      if (alive[0] === 0) return this.endRoundTeam(1, 'eliminated');
      if (alive[1] === 0) return this.endRoundTeam(0, 'eliminated');
    }
    if (this.time >= this.phaseEnd) {
      if (alive[0] !== alive[1]) return this.endRoundTeam(alive[0] > alive[1] ? 0 : 1, 'timeAlive');
      if (hp[0] !== hp[1]) return this.endRoundTeam(hp[0] > hp[1] ? 0 : 1, 'timeHealth');
      return this.endRoundTeam(-1, 'draw');
    }
  }

  nextRoundOrEnd() {
    const rtw = this.opts.roundsToWin, [a, b] = this.score;
    if (a >= rtw || b >= rtw || this.round >= rtw * 2 + 1) {      // drawn rounds count for nobody, so the match also ends after a fixed number of rounds
      this.phase = PHASE.MATCH_END;
      this.winner = a === b ? -1 : a > b ? 0 : 1;
      this.phaseEnd = Infinity;
      this.emit({ e: 'matchEnd', winner: this.winner, score: this.score.slice(), roster: this.roster() });
      this.emit({ e: 'phase', phase: this.phase });
      return;
    }
    if (this.round === rtw - 1) {
      this.teamSide.reverse(); this.newHalf = true;
      this.emit({ e: 'swap', sides: this.teamSide.slice() });
    }
    this.startRound();
  }

  // The device takes everything near it along: soft walls within a few metres, and anybody without distance or cover.
  detonate(d) {
    d.state = 'exploded';
    this.emit({ e: 'devBoom', x: d.x, y: d.y, z: d.z });
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const k = 1 - Math.hypot(p.x - d.x, p.y - d.y, p.z - d.z) / DEVICE.radius;
      if (k <= 0) continue;
      const open = this.world.los(d.x, d.y + 1, d.z, p.x, p.y + p.height * 0.7, p.z);
      this.damage(p, DEVICE.damage * k * k * (open ? 1 : 0.6), null, 'device', false);
    }
    this.blast(d.x, d.y + 0.8, d.z, DEVICE.wallRadius);
  }

  updateObjective() {
    const armed = this.device && this.device.state === 'planted' && this.time >= this.device.explodeAt;
    if (armed && this.phase === PHASE.ROUND_END) this.detonate(this.device);
    if (this.phase !== PHASE.ACTION) return;
    if (this.arena) { this.updateArenaObjective(); return; }
    let atk = 0, def = 0;
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      if (this.sideOf(p) === 'atk') atk++; else def++;
    }
    const d = this.device;
    if (d && d.state === 'planted') {
      if (armed) {
        this.detonate(d);
        this.endRound('atk', 'detonated');
      } else if (def === 0) {
        // nobody is left to stop it: the round is won, and the device still goes off
        this.endRound('atk', 'eliminated');
        d.explodeAt = Math.min(d.explodeAt, this.time + 3);
        this.phaseEnd = this.time + TIMING.roundEnd + 2.5;
      }
      return;
    }
    if (atk === 0 && this.countSide('atk') > 0) this.endRound('def', 'eliminated');
    else if (def === 0 && this.countSide('def') > 0) this.endRound('atk', 'eliminated');
    else if (this.time >= this.phaseEnd) this.endRound('def', 'time');
  }

  countSide(side) {
    let n = 0;
    for (const p of this.players.values()) if (this.sideOf(p) === side) n++;
    return n;
  }

  siteCenter(s) {
    const st = this.map.sites[s];
    return [(st.min[0] + st.max[0]) / 2, (st.min[1] + st.max[1]) / 2];
  }

  siteAt(x, z) {
    for (const k of Object.keys(this.map.sites)) {
      const s = this.map.sites[k];
      if (x >= s.min[0] && x <= s.max[0] && z >= s.min[1] && z <= s.max[1]) return k;
    }
    return null;
  }

  // ───────────── weapons
  curWeapon(p) { return p.weapons[p.slot]; }

  startReload(p, ws, def) {
    if (p.reloadEnd || ws.reserve <= 0) return;
    const cap = def.mag + (def.chamber && !def.shell && ws.mag > 0 ? 1 : 0);
    if (ws.mag >= cap) return;
    const empty = ws.mag === 0;
    const dur = def.shell ? def.reload : empty ? def.reloadEmpty : def.reload;
    p.reloadEnd = this.time + dur;
    p.reloadEmpty = empty;
    const total = def.shell ? def.reload + def.shell * Math.min(def.mag - ws.mag, ws.reserve) : dur;
    this.emit({ e: 'rl', id: p.id, w: def.id, d: r2(total), x: empty ? 1 : 0 });
  }

  updateWeapon(p) {
    const I = p.input, t = this.time;
    // weapon switch (also covers an empty hand in arena mode). With the pin pulled there is no way back.
    const nade = NADE_SLOTS[I.slot], can = nade ? p.bag[nade] > 0 : I.slot === KNIFE || !!p.weapons[I.slot];
    if (NADE_SLOTS[p.slot] && !p.cook && p.bag[NADE_SLOTS[p.slot]] <= 0 && t >= p.switchEnd && !can) I.slot = p.lastGun;      // thrown: back to the gun
    if (I.slot !== p.slot && !p.cook && can) {
      p.slot = I.slot; if (p.slot < 2) p.lastGun = p.slot;
      p.reloadEnd = 0; p.shots.length = 0; p.ads = 0;
      p.switchEnd = t + 0.45;
      this.emit({ e: 'sw', id: p.id, slot: p.slot });
      return;
    }
    const ws = p.weapons[p.slot];
    if (!ws) { p.shots.length = 0; p.lastFireSeq = I.fireSeq; return; }
    const def = WEAPONS[ws.id];
    p.bloom = Math.max(0, p.bloom - DT * 0.045);

    // reload completion: magazines swap at once (keeping a chambered round), shotguns load shell by shell
    if (p.reloadEnd && t >= p.reloadEnd) {
      if (def.shell) {
        ws.mag++; ws.reserve--;
        this.emit({ e: 'rs', id: p.id });
        p.reloadEnd = ws.mag < def.mag && ws.reserve > 0 ? t + def.shell : 0;
        if (!p.reloadEnd && p.reloadEmpty) p.nextFire = t + 0.45;      // rack the pump
      } else {
        const cap = def.mag + (def.chamber && ws.mag > 0 ? 1 : 0);
        const take = Math.min(cap - ws.mag, ws.reserve);
        ws.mag += take; ws.reserve -= take;
        p.reloadEnd = 0;
      }
    }
    if (t < p.switchEnd || p.act) { p.shots.length = 0; p.lastFireSeq = I.fireSeq; return; }     // busy
    if (I.reload) this.startReload(p, ws, def);

    // nobody fires during preparation (or warmup / after the match)
    if (this.phase === PHASE.PREP || this.phase === PHASE.WARMUP || this.phase === PHASE.MATCH_END) { p.lastFireSeq = I.fireSeq; p.shots.length = 0; return; }

    const interval = 60 / def.rpm;
    if (p.isBot) {
      const pressed = I.fireSeq > p.lastFireSeq;
      if (!(def.auto ? (I.fire || pressed) : pressed) || t < p.nextFire - 1e-6) return;
      p.lastFireSeq = I.fireSeq;
      this.tryFire(p, ws, def, interval, p.yaw, p.pitch, 0, ++p.shotNo);
      return;
    }
    // humans: the client decides when the trigger breaks; the server enforces the rate of fire on average
    while (p.shots.length) {
      if (t < p.nextFire - DT * 2.5) return;           // too early: keep it queued
      const [seq, yaw, pitch, vt] = p.shots.shift();
      const rewind = this.rewindFor(p, vt);
      if (!this.tryFire(p, ws, def, interval, yaw, pitch, rewind, seq)) { p.shots.length = 0; return; }
    }
  }

  tryFire(p, ws, def, interval, yaw, pitch, rewind, seq) {
    if (ws.mag <= 0) {
      if (!p.reloadEnd && ws.reserve > 0) this.startReload(p, ws, def);
      else if (!p.reloadEnd) this.emit({ e: 'dry', id: p.id });
      return false;
    }
    if (p.reloadEnd) { if (!def.shell) return false; p.reloadEnd = 0; }        // a shell-fed shotgun can shoot mid-reload
    p.nextFire = Math.max(p.nextFire, this.time - DT) + interval;
    ws.mag--;
    this.fire(p, def, yaw, pitch, rewind, seq);
    return true;
  }

  spreadFor(p, def) {
    const s = shotSpread(def, { ads: p.ads, speed: p.speed, air: !p.onGround, crouch: p.crouch, prone: p.prone, bloom: p.bloom, walk: p.input.walk });
    return p.isBot ? s * p.brain.L.spreadMult : s;
  }

  fire(p, def, yaw, pitch, rewind, seq) {
    const eye = eyePos(this.world, p);
    const spread = this.spreadFor(p, def);
    const f = forward(yaw, pitch), r = rightVec(yaw);
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const dirs = [];
    for (let i = 0; i < def.pellets; i++) {
      const [ox, oy] = spreadOffset(seq, i, spread);
      let dx = f[0] + r[0] * ox + u[0] * oy, dy = f[1] + r[1] * ox + u[1] * oy, dz = f[2] + r[2] * ox + u[2] * oy;
      const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
      const b = {
        p, def, x: eye[0], y: eye[1], z: eye[2], vx: dx * def.v0, vy: dy * def.v0, vz: dz * def.v0,
        dist: 0, power: def.pen, mult: 1, rewind, stage: 0, seq, ignore: new Set(), life: 1.2,
      };
      dirs.push([r3(dx), r3(dy), r3(dz)]);
      if (this.stepBullet(b, DT)) this.bullets.push(b);
    }
    p.bloom = Math.min(def.bloomMax, p.bloom + def.bloomPerShot);
    if (p.isBot) {
      p.pitch += def.recoil * (0.7 + Math.random() * 0.6);
      p.yaw += (Math.random() - 0.5) * def.recoilYaw * 2;
    }
    p.shotAt = this.time;
    this.emit({ e: 'shot', id: p.id, w: def.id, o: [r2(eye[0]), r2(eye[1]), r2(eye[2])], d: dirs });
    this.noises.push({ x: p.x, z: p.z, t: this.time, team: p.team, id: p.id });
  }

  updateBullets() {
    if (!this.bullets.length) return;
    this.bullets = this.bullets.filter((b) => this.stepBullet(b, DT));
  }

  // Advance a bullet by dt with gravity and drag. Handles hits, penetration and exits. Returns false when spent.
  stepBullet(b, dt) {
    b.life -= dt;
    if (b.life <= 0) return false;
    b.vy -= 9.81 * dt;
    const v = Math.hypot(b.vx, b.vy, b.vz);
    const dx = b.vx / v, dy = b.vy / v, dz = b.vz / v;
    let left = v * dt;
    for (let iter = 0; iter < 8 && left > 1e-4; iter++) {
      const wh = this.world.raycast(b.x, b.y, b.z, dx, dy, dz, left, b.ignore);
      const limit = wh ? wh.t : left;
      const ph = this.raycastPlayers(b.p, b.x, b.y, b.z, dx, dy, dz, limit, b.rewind, b.through);
      if (ph) {
        const head = ph.zone === 'head';
        let dmg = b.def.damage * b.mult * this.falloff(b.def, b.dist + ph.t) * (head ? b.def.headMult : ZONES[ph.zone]);
        const torso = ph.zone === 'chest' || ph.zone === 'stomach', cost = torso && ph.p.vest > 0 ? VEST_PEN : BODY_PEN; if (torso) dmg = this.armoured(ph.p, dmg);
        this.impact(b, b.x + dx * ph.t, b.y + dy * ph.t, b.z + dz * ph.t, -dx, 0, -dz, 1, -1);
        this.damage(ph.p, dmg, b.p, b.def.id, head);
        if (cost >= b.power - 0.05) return false;
        b.mult *= 0.35 + 0.65 * (1 - cost / b.power); b.power -= cost; (b.through ||= new Set()).add(ph.p);      // it goes on behind them, slower: do not stand in a line
        b.x += dx * ph.t; b.y += dy * ph.t; b.z += dz * ph.t; b.dist += ph.t; left -= ph.t; continue;
      }
      if (!wh) { b.x += dx * left; b.y += dy * left; b.z += dz * left; b.dist += left; break; }
      const box = wh.box, wall = box && box.wallId !== undefined ? this.world.walls[box.wallId] : null;
      this.impact(b, wh.x, wh.y, wh.z, wh.nx, wh.ny, wh.nz, wall ? 3 : 2, wall ? box.pid : -1);
      if (!box || (wall && wall.reinforced)) return false;
      if (wall) this.damagePanel(box, b.def.damage * b.mult * PANEL.bulletPanelMult);
      // penetration: material cost × thickness along the bullet's path
      const out = this.world.exitT(box, b.x, b.y, b.z, dx, dy, dz);
      const cost = (MAT_PEN[box.mat] ?? PEN_DEFAULT) * Math.max(0.01, out - wh.t);
      if (cost >= b.power) return false;
      const keep = 1 - cost / b.power;
      b.power -= cost;
      b.mult *= 0.35 + 0.65 * keep;
      b.ignore.add(box);
      b.x += dx * out; b.y += dy * out; b.z += dz * out; b.dist += out; left -= out;
      this.impact(b, b.x, b.y, b.z, -wh.nx, -wh.ny, -wh.nz, wall ? 5 : 4, wall ? box.pid : -1);
      if (left < 0) left = 0;
    }
    const k = Math.exp(-b.def.drag * v * dt);
    b.vx *= k; b.vy *= k; b.vz *= k;
    return b.dist < 160 && b.y > -0.5;
  }

  // [shooter, stage, x, y, z, normal index, kind, panel id] — kinds: 1 flesh, 2 world, 3 panel, 4/5 exit holes
  impact(b, x, y, z, nx, ny, nz, kind, pid) {
    const ax = Math.abs(nx) > Math.abs(ny) ? (Math.abs(nx) > Math.abs(nz) ? 0 : 2) : (Math.abs(ny) > Math.abs(nz) ? 1 : 2);
    const n = ax * 2 + ((ax === 0 ? nx : ax === 1 ? ny : nz) < 0 ? 1 : 0);
    if (this.impacts.length < 80) this.impacts.push([b.p.id, b.stage++, r3(x), r3(y), r3(z), n, kind, pid]);
  }

  falloff(def, dist) {
    if (dist <= def.range) return 1;
    return Math.max(1 - def.falloff, 1 - def.falloff * (dist - def.range) / def.range);
  }

  // where was q when the shooter pulled the trigger (lag compensation)
  hitboxOf(q, rewind) {
    if (rewind > 0) { const t = this.tick - rewind, h = q.hist[t % HISTORY]; if (h && h.tick === t) return h; }
    return q;
  }

  // Ray vs body: head sphere + oriented chest / stomach / leg boxes that follow yaw, lean, crouch and prone.
  raycastPlayers(shooter, ox, oy, oz, dx, dy, dz, maxT, rewind, through = null) {
    let best = null;
    for (const q of this.players.values()) {
      if (!q.alive || q === shooter || q.team === shooter.team || through?.has(q)) continue;
      const s = this.hitboxOf(q, rewind);
      // quick reject: closest approach to the body axis
      const rx = ox - s.x, ry = oy - s.y, rz = oz - s.z;
      const along = -(rx * dx + (ry - 0.9) * dy + rz * dz);
      if (along < -2 || along > maxT + 2) continue;
      const cx = rx + dx * along, cy = ry - 0.9 + dy * along, cz = rz + dz * along;
      if (cx * cx + cy * cy + cz * cz > 2.6) continue;
      const sn = Math.sin(s.yaw), cs = Math.cos(s.yaw);
      // local frame: x = right, z = back
      const lx = rx * cs - rz * sn, lz = rx * sn + rz * cs;
      const ldx = dx * cs - dz * sn, ldz = dx * sn + dz * cs;
      const h = s.height, L = (s.lean || 0) * PLAYER.leanDist;
      let t = Infinity, zone = null, k;
      const prone = (s.prone || 0) > 0.5;
      const hs = prone ? raySphere(lx, ry, lz, ldx, dy, ldz, 0, 0.34, -0.5, 0.14)
        : raySphere(lx, ry, lz, ldx, dy, ldz, L, h - 0.15 - Math.abs(s.lean || 0) * 0.08, -0.04, 0.135);
      if (prone) {
        k = slab(lx, ry, lz, ldx, dy, ldz, -0.24, 0, -0.38, 0.24, 0.36, 0.15); if (k >= 0) { t = k; zone = 'chest'; }
        k = slab(lx, ry, lz, ldx, dy, ldz, -0.22, 0, 0.15, 0.22, 0.32, 0.4); if (k >= 0 && k < t) { t = k; zone = 'stomach'; }
        k = slab(lx, ry, lz, ldx, dy, ldz, -0.2, 0, 0.4, 0.2, 0.26, 1.25); if (k >= 0 && k < t) { t = k; zone = 'leg'; }
      } else {
        const c = s.crouch ?? Math.max(0, (PLAYER.height - h) / 0.6);
        k = slab(lx, ry, lz, ldx, dy, ldz, L * 0.6 - 0.23, h * 0.62, -0.19, L * 0.6 + 0.23, h - 0.27, 0.17); if (k >= 0) { t = k; zone = 'chest'; }
        k = slab(lx, ry, lz, ldx, dy, ldz, L * 0.25 - 0.21, h * 0.5, -0.17, L * 0.25 + 0.21, h * 0.62, 0.16); if (k >= 0 && k < t) { t = k; zone = 'stomach'; }
        k = slab(lx, ry, lz, ldx, dy, ldz, -0.19, 0, -0.16 - c * 0.18, 0.19, h * 0.5, 0.16 + c * 0.1); if (k >= 0 && k < t) { t = k; zone = 'leg'; }
      }
      if (hs >= 0 && hs <= t + 0.03) { t = hs; zone = 'head'; }
      if (t < maxT && (!best || t < best.t)) best = { p: q, t, zone };
    }
    return best;
  }

  recordHistory() {
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const h = p.hist[this.tick % HISTORY] ||= {}; h.tick = this.tick;
      h.x = p.x; h.y = p.y; h.z = p.z; h.height = p.height; h.lean = p.lean; h.yaw = p.yaw; h.prone = p.prone; h.crouch = p.crouch;
    }
  }

  damage(victim, amount, attacker, weapon, head) {
    if (!victim.alive || amount <= 0) return;
    if (this.phase === PHASE.WARMUP || this.phase === PHASE.MATCH_END || this.phase === PHASE.PREP) return;
    amount = Math.round(amount); if (!amount) return;
    victim.hp -= amount;
    victim.lastHurtTime = this.time;
    victim.tag = Math.min(1, (victim.tag || 0) + amount / 60);     // hits slow you down
    if (attacker) victim.lastAttacker = attacker.id;
    this.emit({ e: 'hit', a: attacker ? attacker.id : null, v: victim.id, d: amount, h: head ? 1 : 0, k: victim.hp <= 0 ? 1 : 0, w: weapon });
    if (victim.brain && attacker) victim.brain.onHurt(attacker);
    if (victim.hp <= 0) {
      victim.hp = 0;
      victim.alive = false; victim.diedAt = this.time;
      victim.act = null;
      if (victim.cook) this.throwNade(victim, 0.6);                 // it slips out of the hand, still live
      if (this.phase === PHASE.ACTION || attacker) victim.deaths++;      // the device going off after the round is decided does not count, being shot then does
      if (attacker && attacker !== victim) {
        if (attacker.team !== victim.team) { attacker.kills++; attacker.score += 100 + (head ? 25 : 0); this.pay(attacker, bounty(weapon)); }
        else { attacker.score -= 100; this.pay(attacker, -300); }
      }
      this.emit({ e: 'kill', a: attacker ? attacker.id : null, v: victim.id, w: weapon, h: head ? 1 : 0 });
      this.emit({ e: 'roster', list: this.roster() });
    }
  }

  // body armour takes its share and wears out
  armoured(q, dmg) { if (q.vest <= 0) return dmg; const take = Math.min(q.vest / VEST.wear, dmg) * (1 - VEST.keep); q.vest = Math.max(0, Math.round(q.vest - dmg * VEST.wear)); return dmg - take; }

  damagePanel(b, amount) {
    if (!b.alive) return;
    if (this.world.walls[b.wallId].reinforced) return;
    b.hp -= amount;
    if (b.hp <= 0) this.breakPanel(b);
    else this.damagedThisTick.set(b.pid, b);
  }

  breakPanel(b) {
    if (!b.alive) return;
    b.alive = false;
    this.brokenThisTick.push(b.pid);
    this.nav.updateBox(b);
  }

  // break panels of non-reinforced walls within radius of a point
  blast(x, y, z, radius, onlyWall = null) {
    for (const w of this.world.walls) {
      if (w.reinforced) continue;
      if (onlyWall !== null && w.id !== onlyWall) continue;
      if (x < w.min[0] - radius || x > w.max[0] + radius || z < w.min[2] - radius || z > w.max[2] + radius) continue;
      for (const b of w.panels) {
        if (!b.alive) continue;
        const cx = Math.max(b.min[0], Math.min(x, b.max[0]));
        const cy = Math.max(b.min[1], Math.min(y, b.max[1]));
        const cz = Math.max(b.min[2], Math.min(z, b.max[2]));
        if (Math.hypot(cx - x, cy - y, cz - z) <= radius) this.breakPanel(b);
      }
    }
  }

  // ───────────── interact: plant / defuse / reinforce
  lookPanel(p, range) {
    const eye = eyePos(this.world, p);
    const f = forward(p.yaw, p.pitch);
    const h = this.world.raycast(eye[0], eye[1], eye[2], f[0], f[1], f[2], range);
    if (h && h.box && h.box.wallId !== undefined) return h;
    return null;
  }

  // Arena: which table weapon is this player looking at?
  lookTableWeapon(p) {
    if (!this.arena) return null;
    const eye = eyePos(this.world, p);
    const f = forward(p.yaw, p.pitch);
    return lookSlot(this.slots, this.sideOf(p), eye[0], eye[1], eye[2], f[0], f[1], f[2], this.isFrozen() ? PICK_RANGE : undefined);
  }

  updateInteract(p) {
    const I = p.input;
    const side = this.sideOf(p);
    if (this.arena) {
      const pressed = I.interact && !p.lastInteract;
      p.lastInteract = I.interact;
      if (this.phase !== PHASE.PREP && this.phase !== PHASE.ACTION) return;
      if (I.pick) {
        // bots pick by name when standing at the table
        const s = this.slots.find((q) => q.side === side && q.weapon === I.pick);
        if (s && Math.hypot(s.x - p.x, s.z - p.z) < 2.4) this.pickWeapon(p, I.pick);
        I.pick = null;
      } else if (pressed) {
        const s = this.lookTableWeapon(p);
        if (s) this.pickWeapon(p, s.weapon);
      }
      return;
    }
    if (!I.interact || p.cook || this.training || this.phase === PHASE.ROUND_END || this.phase === PHASE.MATCH_END || this.phase === PHASE.WARMUP) {
      if (p.act) { p.act = null; }
      return;
    }
    const d = this.device;
    let type = null, target = null;
    if (this.phase === PHASE.ACTION && side === 'atk' && !d) {
      const site = this.siteAt(p.x, p.z);
      if (site && p.onGround) { type = 'plant'; target = site; }
    } else if (this.phase === PHASE.ACTION && side === 'def' && d && d.state === 'planted' && reaches(this.world, p, d)) {
      type = 'defuse'; target = 'dev';
    }
    if (!type && side === 'def' && p.reinforceLeft > 0 && (this.phase === PHASE.PREP || this.phase === PHASE.ACTION)) {
      const h = this.lookPanel(p, 2.4);
      if (h) {
        const w = this.world.walls[h.box.wallId];
        if (w.kind === 'soft' && !w.reinforced) {
          const alive = w.panels.filter((b) => b.alive).length;
          if (alive / w.panels.length >= 0.75) { type = 'reinforce'; target = w.id; }
        }
      }
    }
    if (!type || p.speed > 1.0) { p.act = null; return; }
    if (!p.act || p.act.type !== type || p.act.target !== target) {
      p.act = { type, target, start: this.time };
      p.reloadEnd = 0;
    }
    const need = type === 'plant' ? TIMING.plantTime : type === 'defuse' ? (p.kit ? KIT_TIME : TIMING.defuseTime) : TIMING.reinforceTime;
    p.act.prog = Math.min(1, (this.time - p.act.start) / need);
    if (type === 'reinforce' && p.act.prog >= 1) {              // the plates wait until nobody stands in the gap
      const w = this.world.walls[target], r = PLAYER.radius;
      if (this.who((q) => q.alive && q.x + r > w.min[0] && q.x - r < w.max[0] && q.z + r > w.min[2] && q.z - r < w.max[2] && q.y < w.max[1] && q.y + q.height > w.min[1])) p.act.prog = 0.99;
    }
    if (p.act.prog >= 1) {
      if (type === 'plant') {
        // set down in front of the planter, against the wall if there is one
        const f = forward(p.yaw, 0), wh = this.world.raycast(p.x, p.y + 0.25, p.z, f[0], 0, f[2], 0.85), k = wh ? Math.max(0, wh.t - 0.3) : 0.55, dx = r2(p.x + f[0] * k), dz = r2(p.z + f[2] * k);
        this.device = { state: 'planted', x: dx, y: p.y, z: dz, yaw: r2(p.yaw), site: target, explodeAt: this.time + TIMING.deviceTimer, planter: p.id, from: [p.x, p.z] };
        p.score += 50; this.pay(p, MONEY.plant);
        this.emit({ e: 'plant', id: p.id, site: target, x: dx, y: r2(p.y), z: dz });
      } else if (type === 'defuse') {
        this.device.state = 'defused';
        p.score += 50; this.pay(p, MONEY.defuse);
        this.emit({ e: 'defuse', id: p.id });
        this.endRound('def', 'defused');
      } else if (type === 'reinforce') {
        const w = this.world.walls[target];
        w.reinforced = true;
        for (const b of w.panels) { b.alive = true; b.hp = b.maxHp; this.nav.updateBox(b); }
        p.reinforceLeft--;
        this.emit({ e: 'rf', w: w.id, id: p.id });
      }
      p.act = null;
    }
  }

  // ───────────── grenades: held like a weapon. Pressing fire pulls the pin and starts the fuse, letting go throws.
  updateHand(p) {
    const I = p.input, t = this.time, type = NADE_SLOTS[p.slot];
    if (I.cookSeq > p.lastCookSeq) {
      p.lastCookSeq = I.cookSeq;
      if (type && !p.cook && p.bag[type] > 0 && t >= p.switchEnd - 0.12 && t >= p.nadeNext && !p.act && this.phase === PHASE.ACTION) {
        p.cook = t; p.letGo = false;
        this.emit({ e: 'cook', id: p.id, k: type });
      }
    }
    if (I.throwSeq > p.lastThrowSeq) { p.lastThrowSeq = I.throwSeq; p.letGo = !!p.cook; }
    if (!p.cook) return;
    if (t - p.cook >= NADES[type].fuse) {                            // held too long
      const eye = eyePos(this.world, p), f = forward(p.yaw, 0);
      this.spend(p, type);
      this.popNade({ id: this.nadeId++, type, owner: p.id, team: p.team, x: eye[0] + f[0] * 0.3, y: eye[1] - 0.15, z: eye[2] + f[2] * 0.3 });
    } else if (p.letGo && t - p.cook >= NADES.windup) this.throwNade(p);
  }

  spend(p, type) { p.bag[type]--; p.cook = 0; p.letGo = false; p.nadeNext = this.time + NADES.cooldown; p.switchEnd = Math.max(p.switchEnd, this.time + 0.35); }

  throwNade(p, speed = NADES.throwSpeed) {
    const type = NADE_SLOTS[p.slot], at = p.cook + NADES[type].fuse, aim = p.nadeAim;
    const n = { id: this.nadeId++, type, owner: p.id, team: p.team, at, ...nadeLaunch(this.world, eyePos(this.world, p), p.yaw, p.pitch, [p.velX || 0, p.velZ || 0], aim?.f, aim?.v || speed) };
    p.nadeAim = null;
    this.spend(p, type);
    this.nades.push(n);
    this.emit({ e: 'throw', id: p.id, n: n.id, k: type });
  }

  updateNades() {
    if (!this.nades.length) return;
    const hit = (n) => this.emit({ e: 'clink', x: r2(n.x), y: r2(n.y), z: r2(n.z) });
    const list = this.nades, stay = this.nades = [];                 // one that goes off can make somebody drop another: that one lands in the new list
    for (const n of list) {
      const over = this.time - n.at, moving = n.type === 'smoke' && over < 1.5 && Math.hypot(n.vx, n.vy, n.vz) > 1;      // a smoke grenade first comes to rest
      if ((over >= 0 && !moving) || (n.type === 'fire' && n.down)) { this.popNade(n); continue; }
      stepNade(this.world, n, DT, hit); stay.push(n);
    }
  }

  popNade(n) {
    const spec = NADES[n.type], owner = this.players.get(n.owner) || null;
    this.noises.push({ x: n.x, z: n.z, t: this.time, team: n.team, id: n.owner });
    if (n.type === 'frag') {
      this.emit({ e: 'frag', n: n.id, x: r2(n.x), y: r2(n.y), z: r2(n.z) });
      for (const q of this.players.values()) {
        if (!q.alive) continue;
        const d = Math.hypot(q.x - n.x, q.y + q.height * 0.5 - n.y, q.z - n.z);
        if (d > spec.radius) continue;
        const seen = this.world.los(n.x, n.y + 0.1, n.z, q.x, q.y + q.height * 0.8, q.z) || this.world.los(n.x, n.y + 0.1, n.z, q.x, q.y + 0.3, q.z);
        if (!seen) continue;
        const k = 1 - d / spec.radius, mate = q.team === n.team && q.id !== n.owner;
        this.damage(q, spec.damage * Math.pow(k, 1.35) * (mate ? 0.3 : 1), owner, 'frag', false);
      }
      this.blast(n.x, n.y, n.z, spec.wall);
    } else if (n.type === 'smoke') {
      const x = r3(n.x), y = r3(n.y), zz = r3(n.z), z = { id: n.id, kind: 0, x, y, z: zz, at: -1e9, end: this.tick + Math.round(SMOKE.life / DT), ...smokeCells(this.world, this.map.bounds, x, y, zz) };
      if (z.cells.length) { this.zones.push(z); for (const f of this.zones) if (f.kind && this.inSmoke(f.x, f.cells[0][1] + 0.3, f.z, z)) f.end = Math.min(f.end, this.tick + 20); z.at = this.tick; }      // smoke smothers fire
      this.emit({ e: 'smoke', n: n.id, x: r2(n.x), y: r2(n.y), z: r2(n.z) });
    } else if (n.type === 'fire') {
      const cells = this.zones.some((s) => !s.kind && s.end - this.tick > 90 && this.inSmoke(n.x, n.y + 0.2, n.z, s)) ? [] : fireCells(this.world, r3(n.x), r3(n.y), r3(n.z));
      if (cells.length) this.zones.push({ id: n.id, kind: 1, x: r3(n.x), y: r3(n.y), z: r3(n.z), at: this.tick, end: this.tick + Math.round(FIRE.life / DT), cells, owner: n.owner, team: n.team });
      this.emit({ e: 'fire', n: n.id, x: r2(n.x), y: r2(n.y), z: r2(n.z), ok: cells.length ? 1 : 0 });
    } else {
      const v = [];
      for (const q of this.players.values()) {
        if (!q.alive) continue;
        const e = eyePos(this.world, q), dx = n.x - e[0], dy = n.y - e[1], dz = n.z - e[2], d = Math.hypot(dx, dy, dz);
        if (d > spec.radius || !this.sight(e[0], e[1], e[2], n.x, n.y + 0.1, n.z)) continue;
        const f = forward(q.yaw, q.pitch), facing = (dx * f[0] + dy * f[1] + dz * f[2]) / Math.max(0.01, d);
        const dur = spec.blind * (1 - 0.6 * d / spec.radius) * (facing > 0.35 ? 1 : facing > -0.2 ? 0.55 : 0.2);
        if (q.brain) q.brain.blindUntil = this.time + dur * 0.9;
        v.push([q.id, r2(dur)]);
      }
      this.emit({ e: 'flash', n: n.id, x: r2(n.x), y: r2(n.y), z: r2(n.z), v });
    }
  }

  // ───────────── smoke and fire
  updateZones() {
    const t = this.tick; if (this.zones.some((z) => t >= z.end)) this.zones = this.zones.filter((z) => t < z.end);
    if (t % FIRE.every) return;
    for (const z of this.zones) {
      if (!z.kind) continue; const owner = this.players.get(z.owner) || null;
      for (const q of this.players.values()) if (q.alive && this.burning(q.x, q.y, q.z, 0, z)) this.damage(q, FIRE.damage * (q.team === z.team && q.id !== z.owner ? 0.3 : 1), owner, 'fire', false);
    }
  }
  // does the ground burn here? more: metres of extra distance to keep
  burning(x, y, z, more = 0, only = null) {
    const r = FIRE.reach + more; for (const f of this.zones) { if (!f.kind || (only && f !== only) || Math.abs(x - f.x) > 8 || Math.abs(z - f.z) > 8) continue; const far = (this.tick - f.at) * DT / FIRE.grow * 5; for (const c of f.cells) if (c[3] <= far && Math.abs(c[0] - x) < r && Math.abs(c[2] - z) < r && y > c[1] - 0.4 && y < c[1] + 1.1) return f; }
    return null;
  }
  inSmoke(x, y, z, s) {
    const S = SMOKE.cell, b = this.map.bounds, i = Math.floor((x - b[0]) / S), j = Math.floor(y / S), k = Math.floor((z - b[1]) / S); if (i < 0 || j < 0 || k < 0 || i >= s.nx || j >= s.ny || k >= s.nz) return false;
    const w = s.way.get((k * s.ny + j) * s.nx + i); return w !== undefined && w <= smokeFront(s, (this.tick - s.at) * DT);
  }
  // Can somebody at a see b? Walls and smoke are in the way. The thin edge of a cloud is not, and neither is one that is almost gone.
  sight(ax, ay, az, bx, by, bz) {
    if (!this.world.los(ax, ay, az, bx, by, bz)) return false;
    let thick = 0; for (const s of this.zones) {
      if (s.kind || s.end - this.tick < SMOKE.fade * 0.6 / DT) continue;
      const dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dy, dz) || 1; let t0 = 0, t1 = 1;      // the part of the line inside the box of the cloud
      for (const [o, d, a] of [[ax, dx, 0], [ay, dy, 1], [az, dz, 2]]) { if (Math.abs(d) < 1e-6) { if (o < s.min[a] || o > s.max[a]) t1 = -1; continue; } const p = (s.min[a] - o) / d, q = (s.max[a] - o) / d; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); }
      for (let t = t0 + 0.1 / l; t < t1; t += 0.25 / l) if (this.inSmoke(ax + dx * t, ay + dy * t, az + dz * t, s) && (thick += 0.25) >= SMOKE.block) return false;
    }
    return true;
  }

  // ───────────── gadgets & melee
  updateGadgets(p) {
    const I = p.input;
    this.updateHand(p);
    if (I.gadgetSeq > p.lastGadgetSeq) {
      p.lastGadgetSeq = I.gadgetSeq;
      if (this.sideOf(p) === 'atk' && p.breachLeft > 0 && this.phase === PHASE.ACTION) {
        const h = this.lookPanel(p, 2.6);
        if (h && !this.world.walls[h.box.wallId].reinforced) {
          p.breachLeft--;
          const c = {
            id: this.chargeId++, owner: p.id, team: p.team,
            x: h.x + h.nx * 0.06, y: h.y + h.ny * 0.06, z: h.z + h.nz * 0.06,
            nx: h.nx, nz: h.nz, at: this.time + TIMING.breachFuse,
          };
          this.charges.push(c);
          this.emit({ e: 'bc', c: { id: c.id, x: r2(c.x), y: r2(c.y), z: r2(c.z), nx: c.nx, nz: c.nz } });
        } else {
          this.emit({ e: 'nope', id: p.id });
        }
      }
    }
    // a quick blow with whatever is in the hands; with the knife out, a slash or a slow, heavy stab
    const hit = I.meleeSeq > p.lastMeleeSeq, stab = I.stabSeq > p.lastStabSeq, blade = p.slot === KNIFE;
    if (hit || stab) {
      p.lastMeleeSeq = I.meleeSeq; p.lastStabSeq = I.stabSeq; const kind = !blade ? hit && 'strike' : stab ? 'stab' : 'slash';
      if (kind && this.time >= p.meleeNext && this.phase !== PHASE.WARMUP && !(blade && (p.act || this.time < p.switchEnd))) { p.meleeNext = this.time + MELEE[kind].every - 0.05; this.melee(p, kind, this.rewindFor(p, I.mv)); }
    }
  }

  // no further back in time than the connection explains
  rewindFor(p, vt) { return vt && !p.isBot ? Math.max(0, Math.min(30, p.lag === undefined ? 30 : Math.ceil(p.lag * 0.06) + 12, this.tick - vt)) : 0; }

  melee(p, kind = 'strike', rewind = 0) {
    const eye = eyePos(this.world, p), M = MELEE[kind];
    const f = forward(p.yaw, p.pitch);
    this.emit({ e: 'melee', id: p.id, k: M.k });
    if (this.isFrozen()) return;                              // before the round is live a swing does nothing
    const wh = this.world.raycast(eye[0], eye[1], eye[2], f[0], f[1], f[2], M.range);
    for (const a of M.arc) {                                  // a slash sweeps: straight ahead counts first, then to the sides
      const g = a ? forward(p.yaw + a, p.pitch) : f, w = a ? this.world.raycast(eye[0], eye[1], eye[2], g[0], g[1], g[2], M.range) : wh;
      const ph = this.raycastPlayers(p, eye[0], eye[1], eye[2], g[0], g[1], g[2], w ? w.t : M.range, rewind); if (!ph) continue;
      const behind = Math.abs(wrapAngle(ph.p.yaw - p.yaw)) < 1.0;           // nobody survives a stab in the back
      this.impacts.push([p.id, 1, r3(eye[0] + g[0] * ph.t), r3(eye[1] + g[1] * ph.t), r3(eye[2] + g[2] * ph.t), 0, 1, -1]);
      this.damage(ph.p, behind ? M.back : M.damage, p, kind === 'strike' ? 'melee' : 'knife', false);
      return;
    }
    if (wh && wh.box && wh.box.wallId !== undefined) {
      const w = this.world.walls[wh.box.wallId];
      if (w.reinforced) { this.emit({ e: 'clank', x: r2(wh.x), y: r2(wh.y), z: r2(wh.z) }); return; }
      this.blast(wh.x, wh.y, wh.z, w.kind === 'barricade' ? (kind === 'slash' ? 0.85 : 1.15) : 0.55, w.id);
      this.emit({ e: 'smash', x: r2(wh.x), y: r2(wh.y), z: r2(wh.z) });
    }
  }

  updateCharges() {
    if (!this.charges.length) return;
    const keep = [];
    for (const c of this.charges) {
      if (this.time < c.at) { keep.push(c); continue; }
      this.blast(c.x, c.y, c.z, BREACH.radius);
      const owner = this.players.get(c.owner);
      for (const q of this.players.values()) {
        if (!q.alive) continue;
        const d = Math.hypot(q.x - c.x, (q.y + 1) - c.y, q.z - c.z);
        if (d < BREACH.playerRadius) {
          const dmg = BREACH.playerDamage * (1 - d / BREACH.playerRadius);
          this.damage(q, q.team === c.team && q.id !== c.owner ? dmg * 0.3 : dmg, owner || null, 'breach', false);
        }
      }
      this.emit({ e: 'boom', id: c.id, x: r2(c.x), y: r2(c.y), z: r2(c.z) });
      this.noises.push({ x: c.x, z: c.z, t: this.time, team: c.team, id: c.owner });
    }
    this.charges = keep;
  }

  // ───────────── snapshot
  snapshot() {
    const ps = [];
    for (const id of this.order) {
      const p = this.players.get(id);
      const w = p.weapons[p.slot];
      ps.push({
        id, x: r3(p.x), y: r3(p.y), z: r3(p.z), yaw: r3(p.yaw), pitch: r3(p.pitch),
        c: r2(p.crouch), pn: r2(p.prone || 0), l: r2(p.lean), hp: p.hp, al: p.alive ? 1 : 0, t: p.team,
        sl: p.slot, w: this.inHand(p), p0: p.weapons[0] ? p.weapons[0].id : null, p1: p.weapons[1] ? p.weapons[1].id : null,
        ck: p.cook ? r2(Math.max(0.01, NADES[NADE_SLOTS[p.slot]].fuse - (this.time - p.cook))) : 0, m: w ? w.mag : 0, r: w ? w.reserve : 0,
        rl: p.reloadEnd ? 1 : 0, ads: p.ads > 0.5 ? 1 : 0, sp: r2(p.speed), cr: p.input.walk ? 1 : 0,
        act: p.act ? p.act.type : null, ap: p.act ? r2(p.act.prog || 0) : 0,
        rf: p.reinforceLeft, br: p.breachLeft, pr: p.loadout.primary, fg: p.bag.frag, fl: p.bag.flash, sm: p.bag.smoke, fi: p.bag.fire, kt: p.kit ? 1 : 0, vs: p.vest, mo: p.money,
      });
    }
    const d = this.device;
    const snap = {
      t: 's', tick: this.tick, time: r3(this.time), phase: this.phase,
      pt: this.phaseEnd === Infinity ? 0 : r2(Math.max(0, this.phaseEnd - this.time)),
      round: this.round, score: this.score.slice(), sides: this.teamSide.slice(),
      dev: d ? { s: d.state, x: r2(d.x), y: r2(d.y), z: r2(d.z), yw: d.yaw, site: d.site, at: Math.round(d.explodeAt / DT), left: r2(Math.max(0, d.explodeAt - this.time)) } : null,
      nd: this.nades.map((n) => [n.id, NADE_IDS.indexOf(n.type), r2(n.x), r2(n.y), r2(n.z)]),
      zn: this.zones.map((z) => [z.id, z.kind, r3(z.x), r3(z.y), r3(z.z), z.at, z.end]), sk: this.skins,      // smoke and fire: the screens work out the cells themselves
      ps,
      ev: this.events,
    };
    this.events = [];
    return snap;
  }

  // full state for a client joining (panels etc.)
  fullState() {
    return {
      opts: this.opts,
      roster: this.roster(),
      broken: this.world.panels.filter((b) => !b.alive).map((b) => b.pid),
      reinforced: this.world.walls.filter((w) => w.reinforced).map((w) => w.id),
    };
  }
}

// Ray vs AABB with scalar arguments (no allocation) → t or -1
function slab(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1) {
  let lo = 0, hi = Infinity, a, b, i;
  i = 1 / (Math.abs(dx) < 1e-9 ? 1e-9 : dx); a = (x0 - ox) * i; b = (x1 - ox) * i; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
  i = 1 / (Math.abs(dy) < 1e-9 ? 1e-9 : dy); a = (y0 - oy) * i; b = (y1 - oy) * i; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
  i = 1 / (Math.abs(dz) < 1e-9 ? 1e-9 : dz); a = (z0 - oz) * i; b = (z1 - oz) * i; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
  return lo <= hi ? lo : -1;
}
