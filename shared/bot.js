// Bot AI: perception (sight + hearing), aim with human-like error/reaction, objective play, wall breaking.
import { BOT_LEVELS, WEAPONS, PHASE, NADES, NADE_IDS } from './constants.js';
import { PRICES, CARRY } from './economy.js';
import { eyePos } from './movement.js';
import { wrapAngle, rightVec } from './physics.js';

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
    if (this.alert && now - this.alert.t < 4) {
      if (this.goto(this.alert.x, this.alert.z, true)) this.alert = null;
      return;
    }
    if (!this.huntPt || now > this.huntUntil) {
      const enemy = side === 'atk' ? 'def' : 'atk';
      const own = sim.map.spawns[side][0], far = sim.map.spawns[enemy][0];
      // hold-role bots take a middle position first, pushers go deep
      const k = this.role === 'hold' && now - (sim.phaseEnd - sim.opts.roundTime) < 20 ? 0.35 + rand() * 0.2 : 0.55 + rand() * 0.45;
      const x = own[0] + (far[0] - own[0]) * k + (rand() - 0.5) * 14;
      const z = own[1] + (far[1] - own[1]) * k + (rand() - 0.5) * 14;
      this.huntPt = sim.nav.nearestFree(x, z, 16) || [far[0], far[1]];
      this.huntUntil = now + 10 + rand() * 8;
    }
    if (this.goto(this.huntPt[0], this.huntPt[1], true)) {
      this.hold(now);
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
  }

  // Is this a moment for a grenade? Smoke covers the way onto the site or the work at the device; the others go to where somebody was seen or heard.
  tryNade(now) {
    const sim = this.sim, p = this.p, B = p.bag;
    if (now < this.nadeAt || this.level === 'easy' || p.act || this.nade || this.visible || sim.phase !== PHASE.ACTION || !(B.frag || B.flash || B.smoke || B.fire)) return;
    this.nadeAt = now + 0.6; const side = sim.sideOf(p), dev = sim.device?.state === 'planted' ? sim.device : null;
    if (B.smoke && !sim.arena && !sim.training && rand() < 0.35) {
      const c = dev ? (side === 'def' ? [dev.x, dev.z] : null) : side === 'atk' && this.site ? sim.siteCenter(this.site) : null, d = c ? Math.hypot(c[0] - p.x, c[1] - p.z) : 0;
      if (c && d > 8 && d < 18 && !sim.zones.some((z) => !z.kind && Math.hypot(z.x - c[0], z.z - c[1]) < 6) && !sim.nades.some((n) => n.type === 'smoke' && n.team === p.team)) { this.aimNade('smoke', c[0] + (rand() - 0.5) * 3, c[1] + (rand() - 0.5) * 3, now); return; }
    }
    const at = this.lastSeen && now - this.lastSeen.t < 4 ? this.lastSeen : this.alert && now - this.alert.t < 2 ? this.alert : null;
    if (!at) return;
    const d = Math.hypot(at.x - p.x, at.z - p.z); if (d < 9 || d > 26) return;
    this.nadeAt = now + 5 + rand() * 10;
    const list = ['frag', 'flash', 'fire'].filter((k) => B[k] && (k !== 'fire' || d < 20)); if (!list.length || rand() > 0.7) return;
    const type = list[Math.floor(rand() * list.length)], near = type === 'fire' ? 4.5 : 8;
    for (const q of sim.players.values()) if (q.alive && q.team === p.team && Math.hypot(q.x - at.x, q.z - at.z) < near) return;
    this.aimNade(type, at.x, at.z, now);
  }

  // Solves the ballistic arc; gives up if a wall is in the way.
  aimNade(type, x, z, now) {
    const sim = this.sim, p = this.p, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
    const v = NADES.throwSpeed, k = 12 * d / (v * v);
    const a = k < 1 ? 0.5 * Math.asin(k) : 0.7;
    const l = Math.cos(a) / d, f = [dx * l, Math.sin(a), dz * l], eye = eyePos(sim.world, p);
    const h = sim.world.raycast(eye[0], eye[1], eye[2], f[0], f[1], f[2], 5);
    if (h) return;
    this.nade = { type, f, v: v * 0.92, yaw: yawTo(dx, dz), pitch: a, until: now + 3, hold: 0.35 + rand() * 0.5, cooking: false };
  }

  // Take it in hand, pull the pin, throw, and go back to the gun.
  useNade(now) {
    const p = this.p, I = p.input, n = this.nade, slot = 2 + NADE_IDS.indexOf(n.type);
    if ((!p.cook && this.visible) || now > n.until) { this.nade = null; if (!p.cook) I.slot = p.lastGun; else I.throwSeq++; return false; }
    I.slot = slot; this.aimYaw = n.yaw; this.aimPitch = n.pitch * 0.6;
    if (p.slot !== slot || now < p.switchEnd) return true;
    if (!n.cooking) { n.cooking = true; I.cookSeq++; return true; }
    if (!p.cook) { this.nade = null; I.slot = p.lastGun; return false; }
    if (now - p.cook >= n.hold) {
      p.nadeAim = { f: n.f, v: n.v }; I.throwSeq++; this.nade = null; I.slot = p.lastGun;
      if (n.type === 'frag') { this.retreatUntil = now + 0.8; this.retreatYaw = n.yaw + Math.PI; }
    }
    return true;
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
      if (sim._defPlanRound !== sim.round) {
        sim._defPlanRound = sim.round;
        sim._defMain = rand() < 0.62 ? sim.attackSite : sim.attackSite === 'A' ? 'B' : 'A';      // a good guess, no more
        sim._claims = new Set(); sim._routes = {}; sim._contact = null;
      }
      const other = sim._defMain === 'A' ? 'B' : 'A';
      let site = idx % 2 === 0 ? sim._defMain : other;
      if (mates.length >= 4 && idx === 3) this.role = 'roam';
      if (mates.length === 1) site = sim._defMain;
      this.site = site; this.rotates = rand() < 0.75; this.rotateAt = 0; this.moveAt = 0;
      this.takeSpot(); this.reinforceAt = rand() < 0.3 ? this.wakeAt + 1 : this.wakeAt + 14 + rand() * 30;
    } else {
      this.goTime = (sim.phase === PHASE.PREP ? sim.phaseEnd : sim.time) + 0.1 + idx * 0.3 + rand() * 1.1;
      this.site = sim.attackSite;
      this.goal = null;
      // the attack: now and then everybody runs straight in, mostly two or three of five come from another side a little later
      if (sim._atkPlanRound !== sim.round) { sim._atkPlanRound = sim.round; sim._atkRush = rand() < 0.25; sim._atkVia = rand() < 0.5 ? null : this.wayPoint(); }
      this.via = sim._atkRush ? null : idx >= Math.ceil(mates.length * 0.55) ? this.wayPoint() : sim._atkVia; this.viaUntil = this.goTime + 16;
    }
  }

  // somewhere between the attackers' start and the site, anywhere across the map
  wayPoint() {
    const sim = this.sim, [x0, , x1] = sim.map.bounds, a = sim.map.spawns.atk[0], cz = sim.siteCenter(sim.attackSite)[1];
    for (let i = 0; i < 12; i++) { const x = x0 + (0.08 + rand() * 0.84) * (x1 - x0), z = a[1] + (cz - a[1]) * (0.3 + rand() * 0.6); if (sim.nav.isFree(x, z)) return [x, z]; }
    return null;
  }

  // The ways into a site, worked out once per round: from where the attackers start, and from a random place on their half.
  routes(site) {
    const sim = this.sim, all = sim._routes ||= {}; if (all[site]) return all[site];
    const [cx, cz] = sim.siteCenter(site), a = sim.map.spawns.atk[0], [x0, , x1] = sim.map.bounds, L = [[a[0], a[1]]];
    for (let i = 0; i < 12 && L.length < 3; i++) { const x = x0 + rand() * (x1 - x0), z = a[1] + (cz - a[1]) * (0.2 + rand() * 0.5); if (sim.nav.isFree(x, z)) L.push([x, z]); }
    return all[site] = L.map(([x, z]) => sim.nav.findPath(x, z, cx, cz)).filter((r) => r && r.length > 8);
  }

  // A place to defend from: on the site or just beside it, with a view of the point where somebody walking in first shows up, best with something to hide the legs.
  takeSpot() {
    const sim = this.sim, R = this.routes(this.site), s = sim.map.sites[this.site], atk = sim.map.spawns.atk[0]; let bs = -1; this.anchor = null;
    for (let i = 0; i < 12 && R.length; i++) {
      const m = i % 3 ? 0 : 4, x = s.min[0] - m + rand() * (s.max[0] - s.min[0] + 2 * m), z = s.min[1] - m + rand() * (s.max[1] - s.min[1] + 2 * m), route = R[(i * 7 + (rand() * 3 | 0)) % R.length]; if (!sim.nav.isFree(x, z)) continue;
      for (let k = 0; k < route.length; k += 3) {
        const [a, b] = route[k], d = Math.hypot(a - x, b - z); if (d > 26) continue; if (d < 4) break;
        if (!sim.world.los(x, 1.5, z, a, 1.4, b)) continue;
        const v = Math.min(d, 13) + (sim.world.los(x, 0.6, z, a, 1.4, b) ? 0 : 6) + rand() * 5; if (v > bs) { bs = v; this.anchor = [x, z]; this.holdYaw = yawTo(a - x, b - z); } break;
      }
    }
    if (!this.anchor) { const [cx, cz] = sim.siteCenter(this.site); this.anchor = this.randomPointIn(this.site); this.holdYaw = yawTo(atk[0] - cx, atk[1] - cz); }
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
    I.walk = false; I.ads = false; I.crouch = false; I.lean = 0;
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
      this.lastSeenT = now;
      if (sim.sideOf(p) === 'def' && !sim.arena && !sim.training) { const [A, B] = [sim.siteCenter('A'), sim.siteCenter('B')]; sim._contact = { x: best.x, z: best.z, t: now, site: Math.hypot(best.x - A[0], best.z - A[1]) < Math.hypot(best.x - B[0], best.z - B[1]) ? 'A' : 'B' }; }      // "contact!"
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
    const firing = now < this.burstEnd;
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
          I.fire = true;
        }
      } else if (now >= this.nextTap) {
        I.fireSeq++;
        this.nextTap = now + Math.max(60 / def.rpm, (0.12 + (1 - L.burst) * 0.35) * (0.7 + rand() * 0.6));
      }
    }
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

    if (phase === PHASE.ROUND_END) { this.scan(now); return; }
    if (this.fall) { if (now > this.fallUntil) this.fall = null; else { const at = this.goto(this.fall[0], this.fall[1]), l = this.lastSeen; if (l) { this.aimYaw = yawTo(l.x - p.x, l.z - p.z); this.aimPitch = 0; } if (at) { I.ads = true; I.crouch = this.tempo > 1; } return; } }

    if (phase === PHASE.PREP) {
      if (side === 'atk') { this.scan(now, true); return; }
      if (this.anchor && this.goto(this.anchor[0], this.anchor[1])) this.hold(now);
      return;
    }

    // ACTION phase
    const dev = sim.device && sim.device.state === 'planted' ? sim.device : null;
    // react to alerts (heard shots / took damage)
    if (this.alert && now - this.alert.t < 4 && !dev) {
      const ad = Math.hypot(this.alert.x - p.x, this.alert.z - p.z);
      const aggressive = side === 'atk' || this.role === 'roam' || ad < 10;
      if (aggressive && ad > 2 && (this.level === 'hard' || this.level === 'elite' || ad < 14)) {
        if (this.goto(this.alert.x, this.alert.z, true)) this.alert = null;
        if (ad < 18) { this.aimYaw = yawTo(this.alert ? this.alert.x - p.x : 0, this.alert ? this.alert.z - p.z : -1); }
        return;
      }
      this.aimYaw = yawTo(this.alert.x - p.x, this.alert.z - p.z);
      this.aimPitch = 0;
      if (side === 'def' && this.anchor && Math.hypot(this.anchor[0] - p.x, this.anchor[1] - p.z) < 2) { I.crouch = rand() < 0.5; return; }
    }

    if (side === 'atk') {
      if (now < this.goTime) { this.scan(now, true); return; }
      if (!dev) {
        const inSite = sim.siteAt(p.x, p.z) === this.site;
        if (this.via && !inSite && now < this.viaUntil && !(sim.phaseEnd - now < 40)) { if (this.goto(this.via[0], this.via[1])) this.via = null; return; }
        if (inSite) {
          // plant if nobody else on team is already planting
          const busy = sim.who((q) => q !== p && q.alive && q.team === p.team && q.act?.type === 'plant');
          if (!busy) {
            I.interact = true;
            I.crouch = true;
            this.scan(now);
            return;
          }
          this.scan(now);
          return;
        }
        if (!this.goal || this.goalSite !== this.site) { this.goal = this.randomPointIn(this.site); this.goalSite = this.site; }
        if (this.goto(this.goal[0], this.goal[1])) this.goal = null;
        return;
      }
      // somebody is working on the device: everyone in earshot turns on them
      const thief = sim.who((q) => q.alive && q.team !== p.team && q.act?.type === 'defuse');
      if (thief && Math.hypot(thief.x - p.x, thief.z - p.z) < 30) {
        if (!this.thiefAt) this.thiefAt = now + this.L.react + 0.3 + rand() * 0.8;
        if (now > this.thiefAt) {
          const dx = thief.x - p.x, dz = thief.z - p.z, eye = eyePos(sim.world, p);
          if (sim.sight(eye[0], eye[1], eye[2], thief.x, thief.y + thief.height * 0.7, thief.z)) this.scan(now, true); else this.goto(dev.x, dev.z, true);
          this.aimYaw = yawTo(dx, dz); this.aimPitch = Math.atan2(thief.y + 0.9 - eye[1], Math.hypot(dx, dz));
          return;
        }
      } else this.thiefAt = 0;
      // guard planted device
      if (!this.guardPt || Math.hypot(this.guardPt[0] - dev.x, this.guardPt[1] - dev.z) > 11) {
        const a = rand() * Math.PI * 2, r = 4 + rand() * 6;
        this.guardPt = sim.nav.nearestFree(dev.x + Math.cos(a) * r, dev.z + Math.sin(a) * r) || [dev.x, dev.z];
      }
      if (this.goto(this.guardPt[0], this.guardPt[1])) {
        // watch the device itself most of the time, glance outwards now and then
        if (now >= this.swayNext) {
          this.swayNext = now + 1.2 + rand() * 1.6;
          const dd = Math.hypot(dev.x - p.x, dev.z - p.z);
          this.aimYaw = rand() < 0.7 ? yawTo(dev.x - p.x, dev.z - p.z) + (rand() - 0.5) * 0.5 : yawTo(p.x - dev.x, p.z - dev.z) + (rand() - 0.5) * 1.8;
          this.aimPitch = dd < 5 ? -0.12 : 0;
          this.holdCrouch = rand() < 0.5; this.holdAds = this.level !== 'easy' && rand() < 0.6;
        }
        I.crouch = !!this.holdCrouch; I.ads = !!this.holdAds;
      }
      return;
    }

    // defender
    if (dev) {
      const d = Math.hypot(dev.x - p.x, dev.z - p.z);
      // one defuses, the others cover
      const busy = sim.who((q) => q !== p && q.alive && q.team === p.team && q.act?.type === 'defuse');
      if (busy && d < 6) { this.scan(now); return; }
      // the team goes in together: whoever is early waits a little way off, watching the place
      if (this.gather !== dev.explodeAt) { this.gather = dev.explodeAt; this.goInAt = now + 5 + rand() * 1.5; }
      if (now < this.goInAt && d > 9 && d < 17) { const wait = [...sim.players.values()].some((q) => q !== p && q.alive && q.team === p.team && Math.hypot(q.x - dev.x, q.z - dev.z) > 19); if (wait) { this.scan(now, true); this.aimYaw = yawTo(dev.x - p.x, dev.z - p.z) + (this.glance || 0) * 0.6; I.crouch = this.tempo > 1; return; } }
      if (d < 1.3) { I.interact = true; I.crouch = true; this.aimPitch = -0.6; return; }
      this.goto(dev.x, dev.z, true);
      return;
    }
    // a mate has met them at the other site: most go over and help
    const c = sim._contact;
    if (c && this.rotates && c.site !== this.site && now - c.t < 6 && now - c.t >= 0) {
      if (!this.rotateAt) this.rotateAt = now + 0.7 + rand() * 1.8;
      if (now > this.rotateAt) { this.site = c.site; this.rotateAt = 0; this.role = 'anchor'; this.task = null; this.moveAt = 0; this.takeSpot(); }
    } else if (!c || now - c.t > 6) this.rotateAt = 0;
    // walls are reinforced when it is quiet; taking up a position comes first
    const calm = !this.alert && !(c && now - c.t < 10); if (!this.task && calm && p.reinforceLeft > 0 && now > this.reinforceAt && now < this.reinforceAt + 5) { this.reinforceAt = now + 25 + rand() * 30; this.pickReinforce(); this.taskEnd = now + 9; }
    if (this.task && (!calm || now > this.taskEnd)) this.task = null;
    if (this.task) { this.doReinforce(now); return; }
    if (this.role === 'roam') {
      if (!this.wanderPt || now > this.wanderNext) {
        const [x0, z0, x1, z1] = sim.map.bounds;
        for (let i = 0; i < 10; i++) {
          const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0);
          if (sim.nav.isFree(x, z)) { this.wanderPt = [x, z]; break; }
        }
        this.wanderNext = now + 8 + rand() * 8;
      }
      if (this.wanderPt && this.goto(this.wanderPt[0], this.wanderPt[1], false, true)) this.hold(now);
      return;
    }
    if (this.anchor && this.goto(this.anchor[0], this.anchor[1])) { if (!this.moveAt) this.moveAt = now + 14 + rand() * 22; else if (now > this.moveAt && !(c && now - c.t < 8)) { this.moveAt = 0; this.takeSpot(); } this.hold(now); }      // not in the same corner all round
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

  hold(now) {
    const I = this.p.input;
    if (now >= this.swayNext) {
      this.swayNext = now + 1.5 + rand() * 2.5;
      this.aimYaw = this.holdYaw + (rand() - 0.5) * (rand() < 0.7 ? 0.24 : 1.8);      // eyes on the way in, a look around now and then
      this.aimPitch = (rand() - 0.5) * 0.1;
      this.holdCrouch = rand() < 0.35; this.holdAds = this.level !== 'easy' && rand() < 0.85;
    }
    I.crouch = !!this.holdCrouch; I.ads = !!this.holdAds;      // an angle is held with the sights up, most of the time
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
    I.walk = walk || (this.quiet && dGoal < 13 && dGoal > 2 && !sim.device && sim.phase === PHASE.ACTION && !sim.arena && !sim.training);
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
