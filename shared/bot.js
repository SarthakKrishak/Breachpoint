// Bot AI: perception (sight + hearing), aim with human-like error/reaction, objective play, wall breaking.
import { BOT_LEVELS, WEAPONS, PHASE, NADES, NADE_IDS, KNIFE, TIMING } from './constants.js';
import { PRICES, CARRY, KIT_TIME } from './economy.js';
import { eyePos, reaches } from './movement.js';
import { wrapAngle, rightVec } from './physics.js';
import { intel, plan, lineup } from './tactics.js';

const rand = Math.random;
const gauss = () => (rand() + rand() + rand() - 1.5) * 1.4;
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
// nobody opens fire from further away than this with these guns: they move closer instead
const REACH = { shotgun: 15, autosg: 14, pdw: 30, smg: 36, pistol: 32, heavy: 28, revolver: 38, ak: 58, bullpup: 60, rifle: 62 };
const MIX = [['rifle', 20], ['ak', 16], ['bullpup', 14], ['smg', 13], ['pdw', 9], ['shotgun', 7], ['autosg', 5], ['dmr', 9], ['lmg', 7]];

export class BotBrain {
  constructor(sim, p, level) {
    this.sim = sim;
    this.p = p;
    this.level = BOT_LEVELS[level] ? level : 'normal';
    this.L = BOT_LEVELS[this.level];
    this.reset();
  }

  pickPrimary(arena = false) {
    if (arena && rand() < 0.08) return 'sniper';
    let r = rand() * 100;
    for (const [id, w] of MIX) if ((r -= w) < 0) return id;
    return 'rifle';
  }
  pickLoadout() { const r = rand(); this.p.loadout.primary = this.pickPrimary(); this.p.loadout.sidearm = r < 0.6 ? 'pistol' : r < 0.85 ? 'heavy' : 'revolver'; }

  // Freeze time with money. The team saves together: a full round of rifles needs about 3500 each, a poor team keeps its money for the next one.
  shop() {
    const sim = this.sim, p = this.p, buy = (w) => sim.buy(p.id, w), mates = [...sim.players.values()].filter((q) => q.team === p.team), avg = mates.reduce((a, q) => a + q.money, 0) / mates.length;
    const rtw = sim.opts.roundsToWin, last = sim.round === rtw - 1 || Math.max(...sim.score) === rtw - 1, first = sim.round === 1 || sim.round === rtw, r = rand(), def = sim.sideOf(p) === 'def';
    if (!p.weapons[0] && !first) {
      const rich = p.money >= 3300 || last, half = !rich && avg > 1700 && sim.force[p.team];
      const max = p.money - (rich && p.vest < 50 && p.money > 3400 ? PRICES.vest : 0), list = rich || half ? MIX.filter(([w]) => PRICES[w] <= max && (rich || PRICES[w] <= 2000)) : [], sum = list.reduce((a, [, w]) => a + w, 0);
      let k = rand() * sum; for (const [w, c] of list) if ((k -= c) < 0) { buy(w); break; }
    }
    const armed = !!p.weapons[0]; if (p.vest < 50 && (armed || (first && r < 0.45))) buy('vest');
    if (!armed && p.weapons[1].id === 'pistol' && p.money >= 500 && (first ? r > 0.45 && r < 0.8 : p.money > 2600 && r < 0.4)) buy(p.money >= 700 && rand() < 0.4 ? 'revolver' : 'heavy');
    if (def && !p.kit && (armed ? rand() < 0.6 : first && rand() < 0.25)) buy('kit');
    if (this.level !== 'easy' && (armed || first)) for (const w of NADE_IDS.slice().sort(() => rand() - 0.5)) if (rand() < (armed ? 0.75 : 0.5) && p.bag[w] < CARRY[w]) buy(w);
  }

  // Arena: walk to the table, grab a weapon, then hunt the other team.
  arenaObjective(now) {
    const sim = this.sim, p = this.p, I = p.input;
    const side = sim.sideOf(p);
    if (sim.arena && !p.weapons[0] && (sim.phase === PHASE.PREP || sim.phase === PHASE.ACTION)) {
      const s = sim.slots.find((q) => q.side === side && q.weapon === this.arenaPick);
      if (s) {
        if (this.goto(s.x, s.z + s.face * 0.85)) {
          this.aimYaw = yawTo(s.x - p.x, s.z - p.z);
          this.aimPitch = -0.5;
          I.pick = this.arenaPick;
        }
        return;
      }
    }
    if (sim.phase !== PHASE.ACTION) { this.scan(now); return; }
    if (this.peek && now < this.peek.until && this.doPeek(now)) return;
    if (now > (this.coverUntil || 0) && (this.keepAngle(now) || this.help(now, side) || this.noise(now, 'atk'))) return;
    if (!this.huntPt || now > this.huntUntil) {
      const enemy = side === 'atk' ? 'def' : 'atk';
      const own = sim.map.spawns[side][0], far = sim.map.spawns[enemy][0];
      // hold-role bots take a middle position first, pushers go deep
      const gone = now - (sim.phaseEnd - sim.opts.roundTime), late = gone > 32 + (this.role === 'hold' ? 14 : 0), k = late ? 0.7 + rand() * 0.35 : this.role === 'hold' && gone < 20 ? 0.35 + rand() * 0.2 : 0.55 + rand() * 0.45;
      let x = own[0] + (far[0] - own[0]) * k + (rand() - 0.5) * 14, z = own[1] + (far[1] - own[1]) * k + (rand() - 0.5) * 14;
      if (late) { const L = [...sim.players.values()].filter((q) => q.alive && q.team !== p.team), q = L[rand() * L.length | 0], w = Math.max(8, 30 - gone * 0.25); if (q) { x = q.x + (rand() - 0.5) * w * 2; z = q.z + (rand() - 0.5) * w * 2; } }      // a rough idea of where they are, as a person gets it from what is quiet and what is not
      this.huntPt = sim.nav.nearestFree(x, z, 16) || [far[0], far[1]]; this.huntUntil = now + 10 + rand() * 8; this.spot = null;
      // a corner on the way to them that can be looked round: that is where to wait for somebody
      if (!sim.training && sim.pathStep !== sim.tick && rand() < (late ? 0.25 : 0.2 + this.L.peek * 0.7)) {
        sim.pathStep = sim.tick; const P = sim.nav.findPath(p.x, p.z, far[0], far[1]), n = P ? P.length : 0; let i = Math.max(6, Math.floor(n * (this.role === 'hold' ? 0.1 + rand() * 0.25 : 0.25 + rand() * 0.35)));
        for (const e = Math.min(n - 8, i + 70); i < e; i++) { const q = this.leanAt(P[i][0], 1.5, P[i][1], P, i + 2); if (q) { this.huntPt = P[i]; this.huntUntil += late ? 0 : 8; this.holdYaw = q.yaw; this.spot = { x: P[i][0], z: P[i][1], lean: q.side, yaw: q.yaw }; break; } }
      }
    }
    if (this.advance(this.huntPt[0], this.huntPt[1], now < (this.coverUntil || 0) ? 0 : this.role === 'hold' ? 2 : 1)) {
      if (this.spot) this.hold(now); else if (!this.lookAround(now, 3.2)) this.scan(now); I.ads = this.level !== 'easy'; I.crouch = this.quiet;
      if (now > this.huntUntil - 6) this.huntPt = null;
    }
  }

  reset() {
    const now = this.sim.time;
    this.target = null; this.visible = false; this.lastSeen = null; this.lastSeenT = -10;
    this.reactAt = 0; this.trackStart = 0; this.headAt = Infinity; this.seeBody = true; this.tvx = this.tvz = 0; this.wantAds = false;
    this.notice = new Map();                        // enemy → how far along recognising them is (1 = seen)
    this.wakeAt = now; this.hurtFrom = null; this.hearLag = 0.25 + rand() * 0.5; this.heardT = -9; this.nade = null; this.glanceAt = now + 1; this.glance = 0; this.quiet = rand() < 0.35;
    this.tempo = 0.8 + rand() * 0.5;                // some people are quicker than others
    this.errY = 0; this.errP = 0; this.errNext = 0;
    this.burstEnd = 0; this.burstPauseEnd = 0; this.nextTap = 0;
    this.strafeDir = 0; this.strafeNext = 0; this.crouchCombat = false;
    this.aimYaw = this.p.yaw; this.aimPitch = 0;
    this.path = null; this.pathIdx = 0; this.goal = null; this.repathAt = 0;
    this.nextPerceive = now + rand() * 0.1;
    this.stuckCheck = now + 0.5; this.stuckCount = 0; this.lastPos = [this.p.x, this.p.z];
    this.moving = false; this.moveYaw = this.p.yaw;
    this.alert = null;
    this.retreatUntil = 0; this.retreatYaw = 0;
    this.holdYaw = this.p.yaw; this.swayNext = 0;
    this.task = null; this.anchor = null; this.role = 'anchor';
    this.goTime = now;
    this.wanderNext = 0; this.wanderPt = null;
    this.guardPt = null; this.smash = null; this.via = null; this.fall = null; this.fallUntil = 0; this.fallNext = now + 1; this.crowd = 0; this.blindUntil = 0; this.nadeAt = now + 6 + rand() * 14; this.watchYaw = null;
    this.peek = null; this.peeked = []; this.cornerAt = 0; this.lookAt = null; this.lookNext = 0; this.cleared = new Map(); this.fast = false; this.spot = null; this.patience = 1 + rand() * 2; this.listenNext = now; this.out = true; this.outNext = 0; this.turnOff = new Map(); this.guard = null; this.goal = null; this.plantAt = null; this.swayTo = null; this.triedThief = false; this.movedFor = false; this.asked = false;
  }

  // Is this a moment for a grenade? What the attack throws before it goes in is planned (tactics.js); this is for everything else: somebody seen or heard
  // behind a corner, a way in that has to be closed, smoke for the work at the device.
  tryNade(now) {
    const sim = this.sim, p = this.p, B = p.bag, U = this.L.util;
    if (now < this.nadeAt || !U || sim.training || p.act || this.nade || this.visible || this.peek || sim.phase !== PHASE.ACTION || !(B.frag || B.flash || B.smoke || B.fire)) return;
    this.nadeAt = now + 0.6; const side = sim.sideOf(p), dev = sim.device?.state === 'planted' ? sim.device : null, near = (x, z, r) => { for (const q of sim.players.values()) if (q.alive && q !== p && q.team === p.team && Math.hypot(q.x - x, q.z - z) < r) return true; return false; };
    if (!sim.arena && !sim.training && side === 'def') {
      const d = dev ? Math.hypot(dev.x - p.x, dev.z - p.z) : 0;
      if (dev && B.smoke && d > 7 && d < 20 && rand() < U * 0.5 && !sim.zones.some((z) => !z.kind && Math.hypot(z.x - dev.x, z.z - dev.z) < 6) && !sim.nades.some((n) => n.type === 'smoke' && n.team === p.team)) { this.aimNade('smoke', dev.x, dev.z, now); return; }
      if (dev && B.flash && d > 8 && d < 22 && this.goInAt && this.goInAt - now < 2.6 && rand() < U * 0.6) { this.aimNade('flash', dev.x, dev.z, now); return; }
      // they are coming in here: close the way with fire or smoke
      const c = sim._contact, D = plan(sim, 'def', this.L); if (!dev && c && c.site === this.site && now - c.t < 2.5 && now > (D.threw || 0) && (B.fire || B.smoke) && intel(sim).ready) {
        const w = intel(sim)[this.site].ways.slice().sort((a, b) => Math.hypot(a.entry[0] - c.x, a.entry[1] - c.z) - Math.hypot(b.entry[0] - c.x, b.entry[1] - c.z))[0], e = w && w.entry, l = e ? Math.hypot(e[0] - p.x, e[1] - p.z) : 0;
        if (e && l > 6 && l < 25 && Math.hypot(e[0] - c.x, e[1] - c.z) < 14 && rand() < U * 0.7 && !near(...e, 5)) { D.threw = now + 4; this.aimNade(B.fire ? 'fire' : 'smoke', e[0], e[1], now); return; }
      }
    }
    const at = this.lastSeen && now - this.lastSeen.t < 4 ? this.lastSeen : this.alert && now - this.alert.t < 2 ? this.alert : null;
    if (!at) return;
    const d = Math.hypot(at.x - p.x, at.z - p.z); if (d < 9 || d > 28) return;
    this.nadeAt = now + (4 + rand() * 9) / (0.4 + U); if (rand() > 0.25 + U * 0.6) return;
    const list = ['frag', 'flash', 'fire'].filter((k) => B[k]); if (!list.length) return;
    const type = list[Math.floor(rand() * list.length)]; if (near(at.x, at.z, type === 'fire' ? 4.5 : 8)) return;
    this.aimNade(type, at.x, at.z, now);
  }

  // Works out a throw that really gets there. popAt: when a flash should go off. false: there is no way to throw it there from here. null: ask again
  aimNade(type, x, z, now, popAt = 0) {
    const sim = this.sim, p = this.p; if (sim.lineTick === sim.tick) return null; sim.lineTick = sim.tick;
    const a = lineup(sim, p, type, x, z, type === 'smoke' ? 3 : 2.4); if (!a) return false;
    const fuse = NADES[type].fuse, late = fuse - a.t, hold = type === 'flash' ? Math.max(0.25, Math.min(1.6, late - 0.1)) : type === 'frag' ? Math.max(0.35, Math.min(this.L.util > 0.8 ? 1.9 : 0.8, late - 0.4)) : 0.3 + rand() * 0.2;
    this.nade = { type, f: a.f, v: a.v, yaw: a.yaw, pitch: a.pitch, from: popAt ? popAt - fuse : 0, until: Math.max(now, popAt - fuse) + 3.5, hold, cooking: false }; this.peek = null; return true;
  }

  // Take it in hand, pull the pin, throw, and go back to the gun.
  useNade(now) {
    const p = this.p, I = p.input, n = this.nade, slot = 2 + NADE_IDS.indexOf(n.type);
    if ((!p.cook && this.visible) || now > n.until) { this.nade = null; if (!p.cook) I.slot = p.lastGun; else I.throwSeq++; return false; }
    I.slot = slot; this.aimYaw = n.yaw; this.aimPitch = Math.min(0.9, n.pitch * 0.7);
    if (p.slot !== slot || now < p.switchEnd || now < n.from) return true;
    if (!n.cooking) { n.cooking = true; I.cookSeq++; return true; }
    if (!p.cook) { this.nade = null; I.slot = p.lastGun; return false; }
    if (now - p.cook >= n.hold && (Math.abs(wrapAngle(p.yaw - n.yaw)) < 0.2 || now - p.cook > n.hold + 0.5)) {
      p.nadeAim = { f: n.f, v: n.v }; I.throwSeq++; this.nade = null; I.slot = p.lastGun;
    }
    return true;
  }

  // A flash in the air: look away from our own, and from theirs if there is time to notice it.
  shield(now) {
    const sim = this.sim, p = this.p; for (const n of sim.nades) {
      if (n.type !== 'flash') continue; const left = n.at - now, d = Math.hypot(n.x - p.x, n.z - p.z), mine = n.team === p.team; if (left > (mine ? 0.9 : 0.55) || d > 17) continue;
      if (!this.turnOff.has(n.id)) this.turnOff.set(n.id, rand() < (mine ? 0.35 + this.L.team * 0.6 : this.L.util * 0.5)); if (!this.turnOff.get(n.id)) continue;
      const e = eyePos(sim.world, p); if (d > 1 && !sim.world.los(e[0], e[1], e[2], n.x, n.y + 0.1, n.z)) continue; this.aimYaw = yawTo(p.x - n.x, p.z - n.z); this.aimPitch = -0.3; return true;
    }
    return false;
  }

  onRoundStart() {
    this.reset();
    const sim = this.sim, p = this.p;
    const side = sim.sideOf(p);
    // everybody needs their own moment to get going when the round goes live
    this.wakeAt = (sim.phase === PHASE.PREP ? sim.phaseEnd : sim.time) + 0.15 + rand() * 0.7;
    if (sim.training) { this.drill = sim.opts.drill || 'fight'; this.role = 'push'; this.wanderPt = null; return; }
    const mates = [...sim.players.values()].filter((q) => q.team === p.team).sort((a, b) => (a.id < b.id ? -1 : 1));
    const idx = mates.indexOf(p);
    if (sim.arena) {
      this.arenaPick = this.pickPrimary(true);
      sim.pickWeapon(p, this.arenaPick);          // bots take their table weapon at round start (they don't move in prep)
      this.role = idx % 2 ? 'hold' : 'push';
      this.coverUntil = this.wakeAt + (idx % 5 === 0 ? 0.3 : 1 + rand() * 3);      // both teams start in the open: most run for cover before they fight
      this.huntPt = this.coverFrom(sim.map.spawns[side === 'atk' ? 'def' : 'atk'][0]);
      this.huntUntil = this.coverUntil + 6;
      return;
    }
    if (side === 'def') {
      const D = plan(sim, 'def', this.L); if (sim._defPlanRound !== sim.round) { sim._defPlanRound = sim.round; sim._claims = new Set(); sim._contact = null; }
      let site = idx % 2 === 0 ? D.main : D.main === 'A' ? 'B' : 'A'; if (mates.length === 1) site = D.main;
      if (mates.length >= 4 && idx === 3) this.role = 'roam';
      this.site = site; this.rotates = rand() < 0.6 + this.L.team * 0.35; this.runner = idx >= 2 && idx <= 3; this.rotateAt = 0; this.moveAt = 0; this.forwardUntil = 0;
      this.takeSpot(); this.reinforceAt = rand() < 0.3 ? this.wakeAt + 12 : this.wakeAt + 18 + rand() * 30;
      this.goTime = this.wakeAt;
    } else {
      this.goTime = (sim.phase === PHASE.PREP ? sim.phaseEnd : sim.time) + 0.1 + idx * 0.2 + rand() * 0.8;
      this.site = sim.attackSite; plan(sim, 'atk', this.L);
    }
  }

  // A place to defend from. Until the map study is finished (first round only): anywhere on the site, facing the attackers.
  takeSpot() {
    const sim = this.sim, p = this.p, D = plan(sim, 'def', this.L), atk = sim.map.spawns.atk[0]; let h = null;
    if (this.role === 'roam' && this.L.team > 0.5 && !this.forwardUntil) { h = D.forward(p, this.site); this.forwardUntil = Math.max(sim.time, this.wakeAt) + 22 + rand() * 26; }
    h ||= D.spot(p, this.site); this.spot = h; this.peek = null;
    if (h) { this.anchor = [h.x, h.z]; this.holdYaw = h.yaw; return; }
    const [cx, cz] = sim.siteCenter(this.site); this.anchor = this.randomPointIn(this.site); this.holdYaw = yawTo(atk[0] - cx, atk[1] - cz);
  }

  // The nearest free spot that the given place cannot see.
  coverFrom([ex, ez]) {
    const sim = this.sim, p = this.p; let best = null, bs = Infinity;
    for (let i = 0; i < 40; i++) {
      const a = rand() * 6.283, d = 3 + rand() * 12, x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      if (!sim.nav.isFree(x, z)) continue;
      const s = d + (sim.world.los(ex, 1.5, ez, x, 1.2, z) ? 25 : 0) + rand() * 4;
      if (s < bs) { bs = s; best = [x, z]; }
    }
    return best;
  }

  randomPointIn(site) {
    if (!this.sim.map.sites[site]) site = this.sim.attackSite || 'A';
    const s = this.sim.map.sites[site];
    for (let i = 0; i < 20; i++) {
      const x = s.min[0] + rand() * (s.max[0] - s.min[0]);
      const z = s.min[1] + rand() * (s.max[1] - s.min[1]);
      if (this.sim.nav.isFree(x, z)) return [x, z];
    }
    const c = this.sim.siteCenter(site);
    return this.sim.nav.nearestFree(c[0], c[1]) || c;
  }

  pickReinforce() {
    const sim = this.sim;
    if (this.p.reinforceLeft <= 0) { this.task = null; return; }
    const [cx, cz] = sim.siteCenter(this.site);
    const cands = [];
    for (const w of sim.world.walls) {
      if (w.kind !== 'soft' || w.reinforced || w.min[1] > 0.5 || sim._claims.has(w.id)) continue;
      const len = w.axis === 'x' ? w.max[0] - w.min[0] : w.max[2] - w.min[2];
      if (len < 1.5) continue;
      const wx = (w.min[0] + w.max[0]) / 2, wz = (w.min[2] + w.max[2]) / 2;
      const d = Math.hypot(wx - cx, wz - cz);
      if (d < 11) cands.push({ w, d, wx, wz });
    }
    if (!cands.length) { this.task = null; return; }
    cands.sort((a, b) => a.d - b.d);
    const c = cands[Math.floor(rand() * Math.min(3, cands.length))];
    sim._claims.add(c.w.id);
    const s = c.w.axis === 'x' ? Math.sign(cz - c.wz) || 1 : Math.sign(cx - c.wx) || 1;
    let sx = c.wx, sz = c.wz;
    if (c.w.axis === 'x') sz += s * 0.9; else sx += s * 0.9;
    const nf = sim.nav.nearestFree(sx, sz, 4);
    if (!nf) { this.task = null; return; }
    this.task = { type: 'reinforce', wall: c.w, wx: c.wx, wz: c.wz, sx: nf[0], sz: nf[1], until: 0 };
  }

  onHurt(attacker) {
    // the hit is felt at once, but it takes a moment to work out where it came from
    if (this.visible || this.hurtFrom) return;
    const d = Math.hypot(attacker.x - this.p.x, attacker.z - this.p.z), off = Math.min(5, d * 0.1);
    this.hurtFrom = { x: attacker.x + (rand() - 0.5) * 2 * off, z: attacker.z + (rand() - 0.5) * 2 * off, at: this.sim.time + this.L.react * (0.5 + rand() * 0.6) };
  }

  // ───────────────────────── main update
  update(dt) {
    const sim = this.sim, p = this.p, I = p.input, now = sim.time;
    I.mx = 0; I.mz = 0; I.fire = false; I.interact = false; I.jump = false; I.reload = false;
    I.walk = false; I.ads = false; I.crouch = false; I.lean = 0; this.fast = false;
    if (sim.phase === PHASE.WARMUP || sim.phase === PHASE.MATCH_END) return;
    // preparation phase: hold position and look around — no moving, no shooting until the round is live
    if (sim.phase === PHASE.PREP) {
      this.target = null; this.visible = false;
      this.scan(now, true);
      this.turn(dt);
      return;
    }

    if (this.drill && this.drill !== 'fight') { this.stand(now, dt); return; }
    if (now >= this.nextPerceive) {
      const gap = 0.1 + rand() * 0.04;
      this.nextPerceive = now + gap;
      this.perceive(gap);
    }
    if (this.hurtFrom && now >= this.hurtFrom.at) {
      const h = this.hurtFrom; this.hurtFrom = null;
      if (!this.visible) { this.alert = { x: h.x, z: h.z, t: now }; this.aimYaw = yawTo(h.x - p.x, h.z - p.z); this.aimPitch = 0; this.strafeDir = rand() < 0.5 ? -1 : 1; this.dodgeUntil = now + 0.35 + rand() * 0.4; }
    }
    const tgt = this.target ? sim.players.get(this.target) : null;
    this.moving = false;
    if (now < this.blindUntil) {
      // blinded: back off and spray a little at the last known position
      const r = rightVec(p.yaw), w = Math.sin(now * 3 + this.goTime) > 0 ? 1 : -1;
      I.mx = r[0] * w * 0.7 + Math.sin(p.yaw) * 0.6; I.mz = r[2] * w * 0.7 + Math.cos(p.yaw) * 0.6;
      if (this.lastSeen && now - this.lastSeen.t < 1.2 && this.tempo < 1) I.fire = Math.sin(now * 11) > 0.4;
    } else if (this.nade && this.useNade(now)) { /* both hands are busy */ } else if (tgt && tgt.alive && this.visible) this.combat(dt, tgt);
    else { this.tryNade(now); this.objective(dt); }
    if (sim.nades.length && !this.nade && this.level !== 'easy') this.shield(now);
    this.hands(now);

    // ammo management
    const ws = p.weapons[p.slot];
    if (ws) {
      const def = WEAPONS[ws.id];
      if (ws.mag === 0 && ws.reserve > 0) I.reload = true;
      else if (!this.visible && ws.mag < def.mag * 0.4 && ws.reserve > 0) I.reload = true;
      if (ws.mag === 0 && ws.reserve === 0 && p.slot === 0) I.slot = 1;
      // caught with an empty gun: the sidearm is faster than a new magazine. Back to the main gun once it is quiet.
      else if (ws.mag === 0 && p.slot === 0 && this.visible && this.level !== 'easy' && p.weapons[1]?.mag > 0 && this.near < 20) { I.slot = 1; I.reload = false; }
      else if (p.slot === 1 && I.slot === 1 && p.weapons[0] && (p.weapons[0].mag || p.weapons[0].reserve) && now - this.lastSeenT > 1.4) I.slot = 0;
    }
    if (now < (this.dodgeUntil || 0) && !this.visible && !p.act) { const r = rightVec(p.yaw); I.mx = r[0] * this.strafeDir; I.mz = r[2] * this.strafeDir; this.moving = false; }
    if (sim.zones.length) this.shunFire();
    this.stuck(now);
    // breaking through: look at the board in the way, swing once the gun points there
    const k = this.smash; if (k && now < k.until && !this.visible && !I.fire && !this.nade) { this.aimYaw = k.yaw; this.aimPitch = k.pitch; if (!k.done && Math.abs(wrapAngle(p.yaw - k.yaw)) < 0.2 && Math.abs(p.pitch - k.pitch) < 0.16) { k.done = true; I.meleeSeq++; } }
    this.turn(dt);
  }

  // The knife comes out for the long run at the start, the gun is back in the hands well before anybody can be there.
  hands(now) {
    const p = this.p, I = p.input, g = p.weapons[0], gun = g && (g.mag || g.reserve) ? 0 : 1; if (this.nade || p.cook) return;
    const ok = this.fast && !this.visible && this.level !== 'easy' && (!g || g.mag > WEAPONS[g.id].mag * 0.6) && now - this.lastSeenT > 6 && !(this.alert && now - this.alert.t < 5);
    if (ok) I.slot = KNIFE; else if (p.slot === KNIFE || I.slot === KNIFE) { I.slot = gun; if (this.visible && this.near < 1.7 && now >= this.nextTap) { I.slot = KNIFE; I.meleeSeq++; this.nextTap = now + 0.55; } }
  }

  // Out of burning ground by the shortest way, and never into it.
  shunFire() {
    const sim = this.sim, p = this.p, I = p.input, f = sim.burning(p.x, p.y, p.z, 0.25);
    if (!f) { if ((I.mx || I.mz) && sim.burning(p.x + I.mx * 0.9, p.y, p.z + I.mz * 0.9, 0.2)) { I.mx = I.mz = 0; this.moving = false; } return; }
    let best = Infinity; for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283, x = Math.cos(a), z = Math.sin(a); for (let d = 0.8; d < 4; d += 0.8) { if (!sim.nav.isFree(p.x + x * d, p.z + z * d)) break; if (!sim.burning(p.x + x * d, p.y, p.z + z * d, 0.3)) { if (d + rand() * 0.2 < best) { best = d; I.mx = x; I.mz = z; } break; } } }
    I.interact = I.crouch = I.walk = false; if (p.act) p.act = null; this.moving = false;
  }

  // Turning like a hand on a mouse: quick at first, then settling onto the target.
  turn(dt) {
    const p = this.p, k = 1 - Math.exp(-dt * (3 + this.L.turn) * (p.ads > 0.5 ? 0.85 : 1));
    const mt = this.L.turn * dt;
    const dy = wrapAngle(this.aimYaw - p.yaw) * k;
    p.yaw = wrapAngle(p.yaw + Math.max(-mt, Math.min(mt, dy)));
    const dp = (this.aimPitch - p.pitch) * k;
    const mp = mt * 0.8;
    p.pitch = Math.max(-1.4, Math.min(1.4, p.pitch + Math.max(-mp, Math.min(mp, dp))));
  }

  // Training targets that never shoot: some stand and look at you, others walk from place to place.
  stand(now, dt) {
    const sim = this.sim, p = this.p, I = p.input, me = sim.who((q) => !q.isBot);
    if (this.drill === 'move') {
      if (!this.wanderPt || now > this.wanderNext) { const a = rand() * 6.283, d = 3 + rand() * 7; this.wanderPt = sim.nav.nearestFree(p.x + Math.cos(a) * d, p.z + Math.sin(a) * d, 5); this.wanderNext = now + 2 + rand() * 3; }
      if (this.wanderPt && this.goto(this.wanderPt[0], this.wanderPt[1], true, this.tempo > 1.1)) { I.crouch = this.quiet; this.wanderNext = Math.min(this.wanderNext, now + 0.6 + rand()); }
      this.stuck(now); I.gadgetSeq = p.lastGadgetSeq; I.meleeSeq = p.lastMeleeSeq;
    }
    if (me) { this.aimYaw = yawTo(me.x - p.x, me.z - p.z); this.aimPitch = 0; }
    this.turn(dt);
  }

  // Seconds an average person needs to notice q: longer when far away, at the edge of view, standing still or crouched.
  timeToSee(q, dist, ang) {
    let t = 0.05 + (dist / 45) ** 2 * 0.95;
    t *= ang < 0.22 ? 1 : ang < 0.55 ? 1.7 : 3;
    if (this.p.speed < 0.6 && ang < 0.3) t *= 0.8; else if (this.p.speed > 3) t *= 1.3;      // who waits for somebody sees them first, who runs in sees less
    if (q.speed < 1) t *= 1.6;
    if (q.crouch > 0.5) t *= 1.3;
    if (this.sim.time - (q.shotAt ?? -9) < 0.6) t *= 0.4;      // a muzzle flash draws the eye
    if (this.alert && this.sim.time - this.alert.t < 3) t *= 0.6;
    return t * this.tempo / this.L.see;
  }

  perceive(gap = 0.12) {
    const sim = this.sim, p = this.p, now = sim.time;
    if (now < this.blindUntil || now < this.wakeAt) { this.visible = false; return; }
    const eye = eyePos(sim.world, p);
    let best = null, bd = Infinity; this.crowd = 0;
    for (const q of sim.players.values()) {
      if (!q.alive || q.team === p.team) continue;
      const dx = q.x - p.x, dz = q.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 75) continue;
      const ang = Math.abs(wrapAngle(yawTo(dx, dz) - p.yaw));
      const aware = (q.id === this.target && now - this.lastSeenT < 1.5) || dist < 3.5;
      if (ang > (p.ads > 0.5 ? 0.8 : 1.15) && !aware) continue;      // looking through the sights hides what is beside them
      const hy = q.y + q.height - 0.2, cy = q.y + q.height * 0.55;
      const body = sim.sight(eye[0], eye[1], eye[2], q.x, cy, q.z), vis = body || sim.sight(eye[0], eye[1], eye[2], q.x, hy, q.z);
      if (!vis) {
        const had = this.notice.get(q.id); if (had) { if (had < 0.05) this.notice.delete(q.id); else this.notice.set(q.id, had * 0.9); }
        // running feet close by
        if (dist < 12 && q.speed > 3 && q.crouch < 0.5 && !q.input.walk && rand() < 0.2 * this.L.see && (!this.alert || now - this.alert.t > 2)) this.alert = { x: q.x + (rand() - 0.5) * 3, z: q.z + (rand() - 0.5) * 3, t: now, soft: true };
        continue;
      }
      if (!aware) {
        const k = (this.notice.get(q.id) || 0) + gap / this.timeToSee(q, dist, ang) * (0.7 + rand() * 0.6);
        this.notice.set(q.id, Math.min(1.5, k));
        if (k < 1) continue;
      }
      this.crowd++; if (dist < bd) { bd = dist; best = q; this.seeBody = body; }
    }
    if (best) {
      if (best.id !== this.target || now - this.lastSeenT > 1.0) {
        this.target = best.id;
        this.reactAt = now + Math.max(0.15, this.L.react * (0.8 + rand() * 0.7) * this.tempo * (p.speed > 3 ? 1.25 : p.speed < 0.6 && Math.abs(wrapAngle(yawTo(best.x - p.x, best.z - p.z) - p.yaw)) < 0.3 ? 0.9 : 1.1));      // expected or not
        this.trackStart = 0;                        // set when the hands begin to move
        this.crouchCombat = this.L.strafe > 0.5 && bd > 9 && rand() < 0.25;
        this.wantAds = bd > 3.5 + rand() * 2.5;     // only at arm's length is there no time for the sights
      } else if (now - this.lastSeenT > 0.3) this.reactAt = Math.max(this.reactAt, now + this.L.react * (0.4 + rand() * 0.4));      // back in view: expected, but not to the split second
      this.visible = true; this.near = bd; this.hurtFrom = null;
      this.lastSeen = { x: best.x, z: best.z, t: now };
      this.lastSeenT = now; this.patience = 1 + rand() * 2.4; (sim._seen ||= [null, null])[p.team] = { x: best.x, z: best.z, t: now, by: p.id };
      if (sim.sideOf(p) === 'def' && !sim.arena && !sim.training) { const [A, B] = [sim.siteCenter('A'), sim.siteCenter('B')]; const was = sim._contact && now - sim._contact.t < 6 ? sim._contact.ids : new Set(); was.add(best.id); sim._contact = { x: best.x, z: best.z, t: now, ids: was, site: Math.hypot(best.x - A[0], best.z - A[1]) < Math.hypot(best.x - B[0], best.z - B[1]) ? 'A' : 'B' }; }      // "contact!"
    } else {
      this.visible = false;
      if (this.target && now - this.lastSeenT > 1.5) this.target = null;
      if (!this.alert || now - this.alert.t > 3) {
        // a shot is heard at once, but turning to it takes a moment, and the ear only gives a rough place
        for (const n of sim.noises) {
          if (n.team === p.team || n.t <= this.heardT || now - n.t < this.hearLag) continue;
          const d = Math.hypot(n.x - p.x, n.z - p.z);
          if (d < 32) { this.heardT = n.t; this.hearLag = (0.2 + rand() * 0.6) * this.tempo; this.alert = { x: n.x + (rand() - 0.5) * d * 0.25, z: n.z + (rand() - 0.5) * d * 0.25, t: now }; break; }
        }
      }
    }
  }

  // A fight the way a person has it: see, react, bring gun and sights over, shoot at the body, correct, and only with time move up to the head.
  combat(dt, q) {
    const sim = this.sim, p = this.p, I = p.input, now = sim.time, L = this.L;
    if (now < this.reactAt) { this.objective(dt); I.interact &&= !!p.act; return; }      // the eyes have it, the hands do not yet
    p.act = null;
    const eye = eyePos(sim.world, p), flick = !this.trackStart;
    if (flick) { this.trackStart = now; this.headAt = rand() < L.head ? now + 0.55 + rand() * 0.7 : Infinity; this.tvx = this.tvz = 0; }
    // where the target seems to be: a change of direction is only followed after a moment
    const vx = q.velX || 0, vz = q.velZ || 0, kt = 1 - Math.exp(-dt / L.track); this.tvx += (vx - this.tvx) * kt; this.tvz += (vz - this.tvz) * kt;
    const ay = q.y + (!this.seeBody || now > this.headAt ? q.height - 0.2 : q.height * 0.65);
    const wv = WEAPONS[p.weapons[p.slot]?.id || 'pistol'].v0, tof = Math.hypot(q.x - eye[0], q.z - eye[2]) / wv;
    const dx = q.x - (vx - this.tvx) * L.track + this.tvx * tof - eye[0], dy = ay + 4.9 * tof * tof - eye[1], dz = q.z - (vz - this.tvz) * L.track + this.tvz * tof - eye[2];
    const hd = Math.hypot(dx, dz);
    const dist = Math.hypot(hd, dy);
    const dYaw = yawTo(dx, dz), dPitch = Math.atan2(dy, hd);
    if (flick) {                                    // a quick swing goes a little too far and is then corrected
      const w = wrapAngle(dYaw - p.yaw); this.errY = w * (0.02 + rand() * L.aimErr * 5) + gauss() * L.aimErr; this.errP = gauss() * L.aimErr * 0.7; this.errNext = now + 0.14 + Math.min(0.25, Math.abs(w) * 0.2) + rand() * 0.12;
    } else if (now >= this.errNext) {
      this.errNext = now + 0.2 + rand() * 0.22;
      const k = L.aimErr * Math.max(0.42, 1.15 - (now - this.trackStart) * 0.6) * (q.speed > 1.5 ? 1.25 : 1) * (p.ads > 0.5 ? 1 : 1.3) * (now - p.lastHurtTime < 0.35 ? 1.6 : 1);
      this.errY = gauss() * k; this.errP = gauss() * k * 0.45;
    }
    this.aimYaw = dYaw + this.errY;
    this.aimPitch = dPitch + this.errP;

    const ws = p.weapons[p.slot];
    const def = WEAPONS[ws ? ws.id : 'rifle'];
    // out of reach for this gun: keep moving towards the objective, unless somebody is already shooting at us
    if ((dist > (REACH[def.id] || 90) || (now < (this.coverUntil || 0) && dist > 12)) && now - p.lastHurtTime > 1.5) { const y = this.aimYaw, q2 = this.aimPitch; this.objective(dt); if (rand() < 0.7) { this.aimYaw = y; this.aimPitch = q2; } return; }
    // alone against several, or badly hurt: into cover, gun still on them, and wait there for help
    if (!this.fall && now > this.fallNext && dist > 4 && !sim.training && (this.crowd > 1 || p.hp < 35)) {
      this.fallNext = now + 1.5; const alone = ![...sim.players.values()].some((m) => m !== p && m.alive && m.team === p.team && Math.hypot(m.x - p.x, m.z - p.z) < 9);
      if ((alone || p.hp < 35) && rand() < 0.25 + L.strafe * 0.6) { this.fall = this.coverFrom([q.x, q.z]); this.fallUntil = now + 3 + rand() * 3; this.fallNext = now + 9; }
    }
    if (this.fall && now < this.fallUntil) { const y = this.aimYaw, q2 = this.aimPitch; this.goto(this.fall[0], this.fall[1]); this.aimYaw = y; this.aimPitch = q2; if (dist < 9 && Math.abs(wrapAngle(p.yaw - dYaw)) < 0.12 && ws && ws.mag > 0) { if (def.auto) I.fire = true; else if (now >= this.nextTap) { I.fireSeq++; this.nextTap = now + 0.3; } } return; }
    const firing = now < this.burstEnd, P = this.peek; if (P && (dist < 4 || Math.hypot(P.x - p.x, P.z - p.z) > 1)) this.peek = null;
    if (dist > 7) this.wantAds = true; else if (dist < 2.5) this.wantAds = false;
    I.ads = this.wantAds && !p.reloadEnd;
    const up = !I.ads || p.ads >= (firing ? 0.5 : 0.92);      // nobody pulls the trigger while the sights are still on the way up
    const tol = Math.max(0.03, Math.atan(0.32 / Math.max(1, dist))) + L.aimErr * 0.6;
    const aligned = Math.abs(wrapAngle(p.yaw - dYaw)) < tol && Math.abs(p.pitch - dPitch) < tol * 1.2;
    if (aligned && up && ws && ws.mag > 0) {
      if (def.auto) {
        if (now < this.burstEnd) I.fire = true;
        else if (now >= this.burstPauseEnd) {
          const len = dist < 6 ? 0.7 : L.burst * (0.5 + rand() * 0.7) * (dist > 25 ? 0.6 : dist < 12 ? 1.3 : 1);
          this.burstEnd = now + len;
          this.burstPauseEnd = this.burstEnd + 0.14 + rand() * 0.28 * Math.min(2, dist / 15);
          if (this.peek && rand() < L.peek * 0.7) { P.hideAt = this.burstEnd; P.hideFor = 0.35 + rand() * 0.6; }
          I.fire = true;
        }
      } else if (now >= this.nextTap) {
        I.fireSeq++;
        this.nextTap = now + Math.max(60 / def.rpm, (0.12 + (1 - L.burst) * 0.35) * (0.7 + rand() * 0.6));
      }
    }
    if (this.peek) { P.until = now + 1.6; this.lean(P, now); I.crouch = this.crouchCombat; this.moving = false; return; }      // out for a burst, back behind the wall
    // movement during fights
    if (now >= this.strafeNext) {
      this.strafeNext = now + 0.35 + rand() * 0.6;
      this.strafeDir = rand() < L.strafe ? (rand() < 0.5 ? -1 : 1) : 0;
    }
    if (ws && ws.mag === 0 && !this.strafeDir) this.strafeDir = rand() < 0.5 ? -1 : 1;      // never stand still while reloading
    const r = rightVec(p.yaw);
    // at a distance: move between bursts, stop to shoot
    const still = dist > 7 && this.level !== 'easy' && (def.auto ? firing || !up : now > this.nextTap - 0.16) && ws && ws.mag > 0;
    let mx = still ? 0 : r[0] * this.strafeDir, mz = still ? 0 : r[2] * this.strafeDir;
    if ((def.pellets > 1 && dist > 7) || (dist > 40 && !still)) {
      const f = [-Math.sin(p.yaw), -Math.cos(p.yaw)];
      mx += f[0]; mz += f[1];
    }
    I.mx = mx; I.mz = mz;
    if (this.crouchCombat) I.crouch = true;
    this.moving = false; // don't count strafing as stuck
  }

  // ───────────────────────── objective logic
  objective(dt) {
    const sim = this.sim, p = this.p, I = p.input, now = sim.time;
    const side = sim.sideOf(p);
    const phase = sim.phase;

    if (sim.arena || sim.training) { this.arenaObjective(now); return; }

    if (now < this.retreatUntil) {
      I.mx = -Math.sin(this.retreatYaw); I.mz = -Math.cos(this.retreatYaw);
      this.aimYaw = this.retreatYaw + Math.PI; this.aimPitch = 0;
      return;
    }

    if (phase === PHASE.ROUND_END) { const d = sim.device; if (d?.state === 'planted' && Math.hypot(d.x - p.x, d.z - p.z) < 24) { this.fast = true; this.flee(now, d); } else this.scan(now); return; }      // won, but it still ticks: run
    if (this.fall) { if (now > this.fallUntil) this.fall = null; else { const at = this.goto(this.fall[0], this.fall[1]), l = this.lastSeen; if (l) { this.aimYaw = yawTo(l.x - p.x, l.z - p.z); this.aimPitch = 0; } if (at) { I.ads = true; I.crouch = this.tempo > 1; } return; } }
    if (phase === PHASE.PREP) { this.scan(now, true); return; }

    const dev = sim.device && sim.device.state === 'planted' ? sim.device : null, A = side === 'atk' ? plan(sim, 'atk', this.L) : null, going = A && !dev && (A.kind === 'rush' || (A.goAt && now >= A.goAt - 0.2));
    if (A) A.update(now);
    if (this.peek && now < this.peek.until && !(dev && side === 'def') && this.doPeek(now)) return;      // half way through looking round a corner
    if (!going && !dev && this.keepAngle(now)) return;
    if (!dev && !going && this.noise(now, side)) return;
    if (!(dev && side === 'def') && this.help(now, side)) return;
    if (side === 'atk') { if (now < this.goTime) this.scan(now, true); else if (dev) this.afterPlant(now, dev); else this.attack(now, A); return; }
    if (dev) { this.retake(now, dev); return; }

    // a mate has met them at the other site: most go over and help. Good players wait until it is more than one man
    // grenades of the other side bursting on a site mean that they are coming there, everybody hears that
    if (this.L.team > 0.5) for (const n of sim.nades) if (n.team !== p.team && n.at - now < 1) for (const k of ['A', 'B']) { const [x, z] = sim.siteCenter(k); if (Math.hypot(n.x - x, n.z - z) < 13 && !(sim._contact && sim._contact.site !== k && now - sim._contact.t < 3)) { const ids = sim._contact && sim._contact.site === k && now - sim._contact.t < 9 ? sim._contact.ids : new Set(); ids.add('n' + n.id); sim._contact = { x: n.x, z: n.z, t: now, ids, site: k }; } }
    const c = sim._contact, sure = c && (c.ids.size > 1 || this.L.team < 0.8 || this.runner);
    if (c && this.rotates && sure && c.site !== this.site && now - c.t < 6 && now - c.t >= 0) {
      if (!this.rotateAt) this.rotateAt = now + 0.7 + rand() * 1.8;
      if (now > this.rotateAt) { this.site = c.site; this.rotateAt = 0; this.role = 'anchor'; this.task = null; this.moveAt = 0; this.takeSpot(); }
    } else if (!c || now - c.t > 6) this.rotateAt = 0;
    // the man in front falls back to the site when they come, or when nothing has come for a while
    if (this.role === 'roam' && this.L.team > 0.5 && (now > this.forwardUntil || (c && now - c.t < 3 && now - this.lastSeenT > 1.5))) { this.role = 'anchor'; this.moveAt = 0; this.takeSpot(); }
    // walls are reinforced when it is quiet; taking up a position comes first
    const calm = !this.alert && !(c && now - c.t < 10); if (!this.task && calm && p.reinforceLeft > 0 && now > this.reinforceAt && now < this.reinforceAt + 5) { this.reinforceAt = now + 25 + rand() * 30; this.pickReinforce(); this.taskEnd = now + 9; }
    if (this.task && (!calm || now > this.taskEnd)) this.task = null;
    if (this.task) { this.doReinforce(now); return; }
    if (this.role === 'roam' && !this.spot) {
      if (!this.wanderPt || now > this.wanderNext) {
        const [x0, z0, x1, z1] = sim.map.bounds, s = sim.siteCenter(this.site);
        for (let i = 0; i < 10; i++) { const x = s[0] + (rand() - 0.5) * 50, z = s[1] + (rand() - 0.5) * 40; if (x > x0 && x < x1 && z > z0 && z < z1 && sim.nav.isFree(x, z)) { this.wanderPt = [x, z]; break; } }
        this.wanderNext = now + 8 + rand() * 8;
      }
      if (this.wanderPt && this.advance(this.wanderPt[0], this.wanderPt[1], 2)) this.hold(now);
      return;
    }
    if (!this.anchor || (!this.spot && intel(sim).ready && !this.asked)) { this.asked = true; this.takeSpot(); }
    if (this.advance(this.anchor[0], this.anchor[1], now - this.goTime < 14 ? 0 : 1, now - this.goTime < 13)) {
      // hurt or seen here: they know this corner now. And nobody stays in the same one all round
      if (!this.moveAt) this.moveAt = now + 16 + rand() * 26; if (this.lastSeenT > now - 4 && this.L.team > 0.8 && !this.movedFor && now - this.lastSeenT > 1.5) { this.movedFor = true; if (rand() < 0.6) this.moveAt = now; }
      if (now > this.moveAt && !(c && now - c.t < 3)) { this.moveAt = 0; this.takeSpot(); }
      this.hold(now);
    }
  }

  // Lost sight of somebody a moment ago: hold the angle on the place where they went, instead of running after them.
  keepAngle(now) {
    const p = this.p, I = p.input, l = this.lastSeen; if (!l || now - l.t > this.patience || this.level === 'easy') return false;
    const d = Math.hypot(l.x - p.x, l.z - p.z); if (d < 3) return false; this.aimYaw = yawTo(l.x - p.x, l.z - p.z) + this.errY * 0.5; this.aimPitch = 0; I.ads = d > 5; I.crouch = this.quiet && d > 10; return true;
  }

  // Heard something. Stop, turn, listen with the sights up. Only now and then somebody goes to look.
  noise(now, side) {
    const p = this.p, I = p.input, al = this.alert; if (!al) return false; if (now - al.t > 4.5) { this.alert = null; return false; }
    const d = Math.hypot(al.x - p.x, al.z - p.z), stay = side === 'def' && this.role !== 'roam';
    if (!al.do) {
      const r = rand(); al.do = this.level === 'easy' ? (!stay && d < 16 ? 'hunt' : 'look') : stay ? 'look' : d < 14 && r < 0.3 ? 'hunt' : now > this.listenNext ? 'wait' : 'look'; al.until = now + 1 + rand() * 1.8; if (al.do === 'wait') this.listenNext = now + 7 + rand() * 6;
    }
    if (al.do === 'hunt') { if (d < 2 || this.advance(al.x, al.z, 2)) this.alert = null; return true; }
    if (al.do === 'wait' && now < al.until) { this.aimYaw = yawTo(al.x - p.x, al.z - p.z) + (this.glance || 0) * 0.3; this.aimPitch = 0; I.ads = d > 6; I.crouch = this.quiet; return true; }
    if (al.do === 'look' && stay && now < al.until && this.anchor && Math.hypot(this.anchor[0] - p.x, this.anchor[1] - p.z) < 1.5) { this.aimYaw = yawTo(al.x - p.x, al.z - p.z); this.aimPitch = 0; I.ads = d > 7; return true; }
    return false;
  }

  // A mate close by is in a fight: get an angle on the same man, so that a death is paid back at once.
  help(now, side) {
    const sim = this.sim, p = this.p, s = sim._seen?.[p.team]; if (!s || s.by === p.id || now - s.t > 1.6 || rand() > 0.15 + this.L.team && !this.helping) { this.helping = false; return false; }
    const m = sim.players.get(s.by), d = Math.hypot(s.x - p.x, s.z - p.z); if (!m || Math.hypot(m.x - p.x, m.z - p.z) > (side === 'atk' ? 15 : 9) || d > 26 || d < 3) return false;
    if (side === 'def' && this.role !== 'roam' && this.spot && this.site !== sim._contact?.site) return false; this.helping = true;
    const e = eyePos(sim.world, p); if (sim.sight(e[0], e[1], e[2], s.x, 1.2, s.z)) { this.aimYaw = yawTo(s.x - p.x, s.z - p.z); this.aimPitch = 0; p.input.ads = d > 6; return true; }
    this.advance(s.x, s.z, 1); return true;
  }

  // ───────────── attackers before the device is down (the plan is in tactics.js)
  attack(now, A) {
    const sim = this.sim, p = this.p, I = p.input, c = A.crew.get(p.id), left = sim.phaseEnd - now; if (this.site !== A.site) { this.site = A.site; this.goal = null; }
    const inSite = sim.siteAt(p.x, p.z) === A.site, W = c?.way; if (!W || inSite || left < 36 || (A.goAt && now >= A.goAt + (c.rank || 0) * 0.45) || (A.kind === 'rush' && !c.decoy)) { this.enter(now, A, inSite); return; }
    if (A.goAt) {                                   // the signal is given: throw what is planned, then wait at the corner
      const j = A.job(p); if (j && !this.nade && !(j.at && now < j.at - 3.3)) { const r = this.aimNade(j.type, j.x, j.z, now, j.at); if (r !== null) A.drop(p); } if (!this.nade) this.atCorner(now, W, c); return;
    }
    if (c.decoy) {                                  // make them believe it is the other site, then come round
      if (!c.noise) { if (this.follow(c, c.route.length - 1, 1, now - this.goTime < 12)) { c.noise = now; const B = p.bag, e = W.deep; c.do = ['smoke', 'flash', 'frag', 'fire'].filter((k) => B[k]).slice(0, 2).map((type) => ({ type, x: e[0], z: e[1] })); } return; }
      if (c.do?.length && now - c.noise < 9) { if (!this.nade) { const r = this.aimNade(c.do[0].type, c.do[0].x, c.do[0].z, now); if (r !== null) c.do.shift(); } return; }
      if (now - c.noise < 5) { if (now > this.nextTap && p.weapons[p.slot]?.mag > 0) { I.fireSeq++; this.nextTap = now + 0.25 + rand() * 0.5; } return; }
      const w = intel(sim)[A.site].ways; c.decoy = false; c.way = w[w.length > 1 ? 1 : 0]; c.route = sim.nav.findPath(p.x, p.z, ...c.way.stage) || c.way.path; c.step = c.mid = 0; c.on = true; return;
    }
    // first half of the way, then stop at a corner, look and listen for a while
    const P = c.route, with_ = [...A.crew.values()].filter((o) => o.route === P), n = [...A.crew.values()].filter((o) => o.way === W).indexOf(c); if (!c.mid) c.mid = Math.max(6, Math.min(P.length - 8, Math.floor(P.length * (c.lurk ? 0.5 : 0.6)) - with_.indexOf(c) * 5));
    const wait = A.lookUntil + (c.lurk ? 9 : 0);
    if (now < wait && !c.on) { if (this.follow(c, c.mid, this.L.team < 0.4 ? 0 : 1, now - this.goTime < 12)) this.watch(now, c); return; }
    c.on = true;
    // on to the last corner before the site. Quiet from here
    const [cx, cz] = sim.siteCenter(A.site), near = Math.hypot(cx - p.x, cz - p.z) < 27;
    if (A.ready.has(p.id) || this.follow(c, Math.max(0, P.length - 1 - n * 3), near && this.L.team > 0.4 && left > 55 ? 2 : 1)) { A.report(p, now); this.atCorner(now, W, c, n); }
  }
  // Along the planned street, a piece at a time, as far as its point number end.
  follow(c, end, care, fast) {
    const p = this.p, R = c.route; let k = Math.min(c.step || Math.min(end, 24), end); if (k < end && Math.hypot(R[k][0] - p.x, R[k][1] - p.z) < 2.5) k = Math.min(end, k + 20); c.step = k;
    const done = this.advance(R[k][0], R[k][1], care, fast && (end - k > 14 ? 2 : 1)); return done && k >= end;
  }
  // Waiting at the last corner: the first one looks round it now and then, the others cover the sides.
  atCorner(now, W, c, n = c.rank || 0) {
    const p = this.p; if (n === 0 && this.L.peek > 0.3) { if (now > (c.peekNext || 0)) { c.peekNext = now + 2 + rand() * 2.5; this.startPeek(now, W.last, 0, 0.6 + rand() * 0.8); } const e = W.last[Math.min(W.last.length - 1, 5)]; this.aimYaw = yawTo(e[0] - p.x, e[1] - p.z); this.aimPitch = 0; p.input.crouch = this.quiet; return; }
    this.watch(now, c);
  }
  // Standing guard on the way: eyes on where the path goes on and on the corners around.
  watch(now, c) {
    const p = this.p; if (!this.lookAround(now, 3.2)) { if (now >= this.swayNext) { this.swayNext = now + 1 + rand() * 2; const L = c.route, k = L.findIndex((q) => Math.hypot(q[0] - p.x, q[1] - p.z) < 1.2), e = L[Math.min(L.length - 1, k + 12)]; this.watchYaw = rand() < 0.65 ? yawTo(e[0] - p.x, e[1] - p.z) : p.yaw + (rand() - 0.5) * 2.4; } this.aimYaw = this.watchYaw ?? p.yaw; this.aimPitch = 0; } p.input.crouch = this.quiet && this.tempo > 1;
  }
  // Onto the site. One plants in a corner that few can see, the others watch the ways the defenders come from.
  enter(now, A, inSite) {
    const sim = this.sim, p = this.p, I = p.input, B = intel(sim)[A.site], rush = A.kind === 'rush' ? 0 : 1;
    if (!inSite) { if (!this.goal || this.goalSite !== A.site) { const q = B?.plant?.length && rand() < 0.6 ? B.plant[rand() * B.plant.length | 0] : this.randomPointIn(A.site); this.goal = [q[0], q[1]]; this.goalSite = A.site; } if (this.advance(this.goal[0], this.goal[1], rush, rush === 0 && now - this.goTime < 7)) this.goal = null; return; }
    A.first ||= now; const mates = [...sim.players.values()].filter((q) => q !== p && q.alive && q.team === p.team), busy = mates.some((q) => q.act?.type === 'plant'), boss = A.planter && sim.players.get(A.planter);
    if (!busy && (!boss || !boss.alive || boss === p || sim.siteAt(boss.x, boss.z) !== A.site || !boss.isBot)) {
      if (this.level === 'easy' || !mates.length || now - A.first > 1 + (this.L.team > 0.8 ? 0.8 : 0) || sim.phaseEnd - now < 25) {
        A.planter = p.id;
        if (!this.plantAt) { const q = this.L.team > 0.4 && B?.plant?.length ? B.plant.slice(0, 4).sort((a, b) => Math.hypot(a[0] - p.x, a[1] - p.z) - Math.hypot(b[0] - p.x, b[1] - p.z))[0] : [p.x, p.z]; this.plantAt = { x: q[0], z: q[1], by: now + 4 }; }
        if (!p.act && !this.plantAt.ok && now < this.plantAt.by && sim.phaseEnd - now > 9) { if (this.advance(this.plantAt.x, this.plantAt.z, 0)) this.plantAt.ok = true; return; }
        I.interact = true; I.crouch = true; this.scan(now); return;
      }
    }
    this.cover(now, A, B, sim.siteCenter(A.site));
  }
  // A place that watches the defenders' ways to (x, z), each man another one.
  cover(now, A, B, [x, z]) {
    const p = this.p, sim = this.sim;
    if (!this.guard || Math.hypot(this.guard.for[0] - x, this.guard.for[1] - z) > 1) {
      let best = null, bs = -1e9; for (const h of B?.after || []) { const d = Math.hypot(h.x - x, h.z - z); if (d < 3 || d > 18 || (h.lean && rand() > this.L.peek)) continue; let s = h.v - Math.hypot(h.x - p.x, h.z - p.z) * 0.6 + rand() * 6 + (sim.world.los(h.x, 1.55, h.z, x, 0.9, z) ? 7 : 0); for (const o of A.used) if (o.by !== p.id && Math.hypot(o.x - h.x, o.z - h.z) < 3) s -= 20; if (s > bs) { bs = s; best = h; } }
      if (!best) { const a = rand() * Math.PI * 2, r = 4 + rand() * 6, q = sim.nav.nearestFree(x + Math.cos(a) * r, z + Math.sin(a) * r) || [x, z]; best = { x: q[0], z: q[1], lean: 0, yaw: yawTo(q[0] - x, q[1] - z) }; }
      this.guard = { ...best, for: [x, z], by: p.id }; for (const o of A.used) if (o.by === p.id) A.used.delete(o); A.used.add(this.guard);
    }
    const g = this.guard; if (this.advance(g.x, g.z, 1)) { this.spot = g; this.holdYaw = g.yaw; this.hold(now, [x, z]); }
  }
  // The device ticks: keep them away from it.
  afterPlant(now, dev) {
    const sim = this.sim, p = this.p, A = plan(sim, 'atk', this.L), B = p.bag;
    // somebody is working on the device: everyone in earshot turns on them
    const thief = sim.who((q) => q.alive && q.team !== p.team && q.act?.type === 'defuse');
    if (thief && Math.hypot(thief.x - p.x, thief.z - p.z) < 32) {
      if (!this.thiefAt) this.thiefAt = now + this.L.react + 0.3 + rand() * 0.8;
      if (now > this.thiefAt) {
        const dx = thief.x - p.x, dz = thief.z - p.z, eye = eyePos(sim.world, p), sees = sim.sight(eye[0], eye[1], eye[2], thief.x, thief.y + thief.height * 0.7, thief.z), d = Math.hypot(dx, dz);
        if (!sees && !this.nade && this.L.util && !this.triedThief && d > 6 && d < 26 && (B.fire || B.frag)) { const r = this.aimNade(B.fire ? 'fire' : 'frag', dev.x, dev.z, now); if (r !== null) this.triedThief = true; if (r) return; }
        this.peek = null; if (sees) this.scan(now, true); else this.goto(dev.x, dev.z, true);
        this.aimYaw = yawTo(dx, dz); this.aimPitch = Math.atan2(thief.y + 0.9 - eye[1], d); return;
      }
    } else this.thiefAt = 0;
    if (!thief && dev.explodeAt - now < 6.5 && this.L.team > 0.4) { this.flee(now, dev); return; }      // nobody can stop it any more: get away from it
    this.cover(now, A, intel(sim)[dev.site], [dev.x, dev.z]);
  }
  flee(now, dev) {
    if (!this.away || this.away.for !== dev.explodeAt) { const sim = this.sim, p = this.p; let best = null, bs = -1e9; for (let i = 0; i < 24; i++) { const a = rand() * 6.283, d = 12 + rand() * 14, x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d; if (!sim.nav.isFree(x, z)) continue; const s = Math.hypot(x - dev.x, z - dev.z) + (sim.world.los(x, 1, z, dev.x, 1, dev.z) ? 0 : 8) - d * 0.5; if (s > bs) { bs = s; best = [x, z]; } } this.away = { at: best || [p.x, p.z], for: dev.explodeAt }; }
    this.peek = null; if (this.goto(...this.away.at)) this.scan(now);
  }
  // Defenders after the plant: one defuses, the others cover. They go in together, whoever is early waits a little way off.
  retake(now, dev) {
    const sim = this.sim, p = this.p, I = p.input, d = Math.hypot(dev.x - p.x, dev.z - p.z), busy = sim.who((q) => q !== p && q.alive && q.team === p.team && q.act?.type === 'defuse');
    if (busy && d < 7) { if (!this.lookAround(now, 3.2)) this.scan(now); I.crouch = this.quiet; return; }
    const need = (p.kit ? KIT_TIME : TIMING.defuseTime) + Math.max(0, d - 1.3) / 4.4; if (!p.act && dev.explodeAt - now < need - 0.3 && this.L.team > 0.4) { this.flee(now, dev); return; }      // too late: save yourself
    if (this.gather !== dev.explodeAt) { this.gather = dev.explodeAt; this.goInAt = now + (6 + rand() * 1.5) * (0.6 + this.L.team * 0.4) + 1; }
    if (now < this.goInAt && d > 9 && d < 18) { const wait = [...sim.players.values()].some((q) => q !== p && q.alive && q.team === p.team && Math.hypot(q.x - dev.x, q.z - dev.z) > 19); if (wait) { this.scan(now, true); this.aimYaw = yawTo(dev.x - p.x, dev.z - p.z) + (this.glance || 0) * 0.6; I.crouch = this.tempo > 1; return; } }
    if (d < 1.3) { if (reaches(sim.world, p, dev)) { this.peek = null; I.interact = true; I.crouch = true; this.aimPitch = -0.6; return; } if (dev.from) { this.advance(dev.from[0], dev.from[1], 0); return; } }      // something is in the way: go where it was set down from
    this.advance(dev.x, dev.z, d < 22 && dev.explodeAt - now > 16 ? 1 : 0);
  }

  doReinforce(now) {
    const sim = this.sim, p = this.p, I = p.input, t = this.task;
    if (t.wall.reinforced || p.reinforceLeft <= 0) { this.task = null; return; }
    if (this.goto(t.sx, t.sz)) {
      const eye = eyePos(sim.world, p);
      this.aimYaw = yawTo(t.wx - p.x, t.wz - p.z);
      this.aimPitch = Math.atan2(1.3 - eye[1], Math.hypot(t.wx - p.x, t.wz - p.z));
      if (Math.abs(wrapAngle(p.yaw - this.aimYaw)) < 0.15) I.interact = true;
      if (!t.until) t.until = now + 5;
      if (now > t.until) { this.task = null; }
    }
  }

  // Holding an angle. Behind a corner only the head comes out to that side, and goes back in now and then.
  hold(now, back = null) {
    const p = this.p, I = p.input, s = this.spot, lean = s && s.lean && Math.hypot(s.x - p.x, s.z - p.z) < 0.9;
    if (now >= this.swayNext) {
      const look = lean ? 0.94 : 0.78; this.swayNext = now + 1.5 + rand() * 2.5;
      const r = rand(); this.swayTo = back && r > 0.72 && !lean ? yawTo(back[0] - p.x, back[1] - p.z) + (rand() - 0.5) * 0.4 : this.holdYaw + (rand() - 0.5) * (r < look ? 0.2 : 1.7);      // eyes on the way in, a look around now and then
      this.holdCrouch = rand() < (s?.low ? 0.6 : 0.3); this.holdAds = this.level !== 'easy' && rand() < 0.85; this.holdPitch = -0.025 - rand() * 0.035;      // people wait with the sights on the chest
    }
    this.aimYaw = this.swayTo ?? this.holdYaw; this.aimPitch = this.holdPitch ?? -0.03;
    if (lean) { if (now > this.outNext) { this.out = !this.out; this.outNext = now + (this.out ? 2 + rand() * 3.5 : 0.5 + rand() * 1.3); } if (this.out) this.aimYaw = this.holdYaw + (this.swayTo - this.holdYaw || 0) * 0.35; this.peek = { hold: true, side: s.lean, yaw: this.holdYaw, x: p.x, z: p.z, until: now, hideAt: this.out ? 0 : now, hideFor: 0.2 }; I.lean = this.out ? s.lean : 0; }
    I.crouch = !!this.holdCrouch && !lean; I.ads = !!this.holdAds;      // an angle is held with the sights up, most of the time
  }

  scan(now, still) {
    if (now >= this.swayNext) {
      this.swayNext = now + 1 + rand() * 2;
      this.aimYaw = this.p.yaw + (rand() - 0.5) * (still ? 0.8 : 2);
      this.aimPitch = 0;
    }
  }

  // Navigate toward (x,z). Returns true when arrived.
  goto(x, z, run = true, walk = false) {
    const sim = this.sim, p = this.p, I = p.input, now = sim.time;
    const dGoal = Math.hypot(x - p.x, z - p.z);
    if (dGoal < 0.6) { this.path = null; return true; }
    if (!this.path && now < (this.noPathUntil || 0)) return false;
    if (!this.path || !this.pathGoal || Math.hypot(this.pathGoal[0] - x, this.pathGoal[1] - z) > 1 || now > this.repathAt) {
      if (sim.pathStep === sim.tick) { if (!this.path) return false; } else {        // one search per step, the others follow in the next steps
      sim.pathStep = sim.tick;
      this.path = sim.nav.findPath(p.x, p.z, x, z);
      this.pathIdx = 0;
      this.pathGoal = [x, z];
      this.repathAt = now + 2.5 + rand();
      if (!this.path) { this.noPathUntil = now + 1; return false; } }
    }
    const path = this.path;
    while (this.pathIdx < path.length - 1 && Math.hypot(path[this.pathIdx][0] - p.x, path[this.pathIdx][1] - p.z) < 0.45) this.pathIdx++;
    // smoothing: furthest walkable waypoint within the next few
    let tgt = path[this.pathIdx];
    for (let k = Math.min(path.length - 1, this.pathIdx + 6); k > this.pathIdx; k--) {
      if (sim.nav.walkable(p.x, p.z, path[k][0], path[k][1])) { tgt = path[k]; this.pathIdx = Math.max(this.pathIdx, k - 1); break; }
    }
    const dx = tgt[0] - p.x, dz = tgt[1] - p.z;
    const l = Math.hypot(dx, dz) || 1;
    I.mx = dx / l; I.mz = dz / l;
    I.walk = walk;
    this.moving = true;
    this.moveYaw = yawTo(dx, dz);
    // eyes on where the path leads, a few metres ahead, with a look to the side now and then
    let ax = dx, az = dz;
    for (let k = this.pathIdx, d = l; k < path.length && d < 5; k++) { ax = path[k][0] - p.x; az = path[k][1] - p.z; d = Math.hypot(ax, az); }
    if (now > this.glanceAt) { const on = !this.glance; this.glance = on ? (rand() < 0.5 ? -1 : 1) * (0.4 + rand() * 0.6) : 0; this.glanceAt = now + (on ? 0.35 + rand() * 0.4 : 1.2 + rand() * 2.8); }
    this.aimYaw = (ax * ax + az * az > 0.5 ? yawTo(ax, az) : this.moveYaw) + this.glance;
    this.aimPitch = 0;
    if (this.pathIdx >= path.length - 1 && l < 0.5) { this.path = null; return true; }
    return false;
  }

  // Going somewhere like somebody who expects company. care 0: just run. 1: run, eyes on every corner, a look round some of them. 2: quiet, and a look round each.
  advance(x, z, care = 1, fast = false) {
    const sim = this.sim, p = this.p, I = p.input, now = sim.time; if (this.peek && !this.peek.hold && now < this.peek.until && this.doPeek(now)) return false; if (this.peek?.hold) this.peek = null;
    const far = Math.hypot(x - p.x, z - p.z); if (this.goto(x, z, true, care === 2)) return true; if (!this.moving) return false;
    if (fast && (far > 9 || fast === 2)) { this.fast = true; return false; }
    if (!care || this.level === 'easy' && care < 2) return false;
    if (now > this.cornerAt) {
      this.cornerAt = now + 0.1; const P = this.path, e = eyePos(sim.world, p); let L = 0, a = p.x, b = p.z, k = this.pathIdx, hid = -1;
      for (; k < P.length && L < 6; k++) { L += Math.hypot(P[k][0] - a, P[k][1] - b); [a, b] = P[k]; if (!sim.world.los(e[0], 1.55, e[2], a, 1.4, b)) { hid = k; break; } }
      if (hid >= 0 && L < 2.8 && !this.peeked.some((q) => now - q[2] < 14 && Math.hypot(q[0] - p.x, q[1] - p.z) < 3)) { if (rand() < this.L.peek * (care === 2 ? 1 : 0.4)) { if (this.startPeek(now, P, hid, 0.4 + rand() * 0.7)) { this.doPeek(now); return false; } } else this.peeked.push([p.x, p.z, now]); if (this.peeked.length > 6) this.peeked.shift(); }
    }
    this.lookAround(now, 1.5);
    // not on each other's heels
    for (const q of sim.players.values()) if (q !== p && q.alive && q.team === p.team && Math.abs(q.x - p.x) < 1.5 && Math.abs(q.z - p.z) < 1.5 && q.isBot && Math.hypot(q.x - x, q.z - z) < far - 0.3 && (q.x - p.x) * I.mx + (q.z - p.z) * I.mz > 0.5 && now > (this.queue || 0)) { if (!this.queueFrom) this.queueFrom = now; if (now - this.queueFrom > 0.7) { this.queueFrom = 0; this.queue = now + 2.5; } else { I.mx = I.mz = 0; this.moving = false; } break; }
    return false;
  }
  // Can leaning show something of path L (from node i on) that is hidden from here? Then do it for a moment.
  leanAt(x, y, z, L, i) {
    const w = this.sim.world; let best = -1, side = 0, yaw = 0;
    for (const s of [1, -1]) for (let k = Math.min(L.length - 1, i + 9); k >= i && k > best; k--) { const h = yawTo(L[k][0] - x, L[k][1] - z), rx = Math.cos(h) * 0.42 * s, rz = -Math.sin(h) * 0.42 * s; if (!w.los(x, y, z, L[k][0], 1.4, L[k][1]) && w.los(x, y, z, x + rx * 1.3, y, z + rz * 1.3) && w.los(x + rx, y, z + rz, L[k][0], 1.4, L[k][1])) { best = k; side = s; yaw = h; break; } }
    return side ? { side, yaw } : null;
  }
  startPeek(now, L, i, dur) {
    const p = this.p, q = this.leanAt(p.x, p.y + p.height - 0.25, p.z, L, i); if (!q) return false; this.peeked.push([p.x, p.z, now]); this.peek = { side: q.side, yaw: q.yaw, x: p.x, z: p.z, until: now + 0.25 + dur, hideAt: 0, hideFor: 0 }; return true;
  }
  lean(P, now) { this.p.input.lean = P.hideAt && now >= P.hideAt && now < P.hideAt + P.hideFor ? 0 : P.side; }
  doPeek(now) {
    const p = this.p, I = p.input, P = this.peek; if (Math.hypot(P.x - p.x, P.z - p.z) > 1) { this.peek = null; return false; }
    this.lean(P, now); this.aimYaw = this.lastSeen && now - this.lastSeen.t < 3 ? yawTo(this.lastSeen.x - p.x, this.lastSeen.z - p.z) : P.yaw + Math.sin(now * 2.6 + this.goTime) * 0.12; this.aimPitch = 0; I.ads = this.L.peek > 0.3; this.moving = false; return true;
  }
  // Eyes on the corners somebody could stand in, one after the other. wide: how far to the side of the way ahead (rad)
  lookAround(now, wide) {
    const sim = this.sim, p = this.p, A = intel(sim).angles; if (!A.length || this.L.peek < 0.2) return false;
    if (now > this.lookNext) {
      this.lookNext = now + (0.35 + rand() * 0.35) / (0.6 + this.L.peek * 0.4); this.lookAt = null; const to = this.moving ? this.moveYaw : p.yaw, L = [];
      for (let i = 0; i < A.length; i++) { const dx = A[i][0] - p.x, dz = A[i][1] - p.z, d = Math.abs(dx) + Math.abs(dz); if (d < 3.5 || d > 24 || (this.cleared.get(i) || 0) > now) continue; const a = Math.abs(wrapAngle(yawTo(dx, dz) - to)); if (a < wide) L.push([a + d * 0.045 + rand() * 0.3, i]); }
      L.sort((a, b) => a[0] - b[0]); const e = eyePos(sim.world, p); for (let k = 0; k < Math.min(6, L.length); k++) { const i = L[k][1], [x, z] = A[i]; if (sim.world.los(e[0], e[1], e[2], x, 1.3, z)) { this.lookAt = A[i]; this.cleared.set(i, now + 7 + rand() * 4); break; } }
    }
    if (!this.lookAt) return false; this.aimYaw = yawTo(this.lookAt[0] - p.x, this.lookAt[1] - p.z); this.aimPitch = 0; return true;
  }

  stuck(now) {
    const p = this.p, I = p.input, sim = this.sim;
    if (now < this.stuckCheck || (this.smash && !this.smash.done && now < this.smash.until)) return;
    this.stuckCheck = now + 0.5;
    const moved = Math.hypot(p.x - this.lastPos[0], p.z - this.lastPos[1]);
    this.lastPos = [p.x, p.z];
    if (!this.moving || moved > 0.25) { this.stuckCount = 0; return; }
    this.stuckCount++;
    if (this.stuckCount < 2) return;
    // something breakable in front? smash or breach it
    const eye = eyePos(sim.world, p);
    const fx = -Math.sin(this.moveYaw), fz = -Math.cos(this.moveYaw);
    let h = null;
    for (const y of [eye[1] - 0.3, 1.0, 0.6, 0.2]) {
      h = sim.world.raycast(p.x, y, p.z, fx, 0, fz, 1.6);
      if (h && h.box && h.box.wallId !== undefined) break;
      h = null;
    }
    if (h) {
      const w = sim.world.walls[h.box.wallId];
      if (!w.reinforced) {
        if (sim.sideOf(p) === 'atk' && p.breachLeft > 0 && w.kind === 'soft' && sim.phase === PHASE.ACTION && rand() < 0.5) {
          I.gadgetSeq++;
          this.retreatUntil = now + 3.2;
          this.retreatYaw = this.moveYaw + Math.PI;
        } else {
          this.smash = { yaw: this.moveYaw, pitch: Math.max(-1.35, Math.atan2(h.y - eye[1], Math.max(0.3, h.t))), until: now + 1.2, done: false };
        }
        return;
      }
    }
    I.jump = true;
    if (this.stuckCount >= 4) {
      this.path = null;
      this.stuckCount = 0;
      const r = rightVec(p.yaw);
      const s = rand() < 0.5 ? -1 : 1;
      I.mx = r[0] * s; I.mz = r[2] * s;
    }
  }
}
