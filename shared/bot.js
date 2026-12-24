// Bot AI: perception (sight + hearing), aim with human-like error/reaction, objective play, wall breaking.
import { BOT_LEVELS, WEAPONS, PHASE, NADES } from './constants.js';
import { eyePos } from './movement.js';
import { wrapAngle, rightVec } from './physics.js';

const rand = Math.random;
const gauss = () => (rand() + rand() + rand() - 1.5) * 1.4;
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);

export class BotBrain {
  constructor(sim, p, level) {
    this.sim = sim;
    this.p = p;
    this.level = BOT_LEVELS[level] ? level : 'normal';
    this.L = BOT_LEVELS[this.level];
    this.reset();
  }

  pickPrimary(arena = false) {
    const r = rand();
    if (r < 0.34) return 'rifle';
    if (r < 0.6) return 'smg';
    if (r < 0.72) return 'dmr';
    if (r < 0.84) return 'lmg';
    if (arena && r < 0.92) return 'sniper';
    return 'shotgun';
  }

  // Arena: walk to the table, grab a weapon, then hunt the other team.
  arenaObjective(now) {
    const sim = this.sim, p = this.p, I = p.input;
    const side = sim.sideOf(p);
    if (!p.weapons[0] && (sim.phase === PHASE.PREP || sim.phase === PHASE.ACTION)) {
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
    this.reactAt = 0; this.trackStart = 0; this.aimHead = false;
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
    this.guardPt = null; this.blindUntil = 0; this.nadeAt = now + 6 + rand() * 14; this.watchYaw = null;
  }

  // Lob a grenade at a remembered position. Solves the ballistic arc; gives up if a wall is in the way.
  tryNade(now) {
    const sim = this.sim, p = this.p, L = this.L;
    if (now < this.nadeAt || this.level === 'easy' || (!p.frags && !p.flashes) || p.act) return;
    const at = this.lastSeen && now - this.lastSeen.t < 4 ? this.lastSeen : this.alert && now - this.alert.t < 2 ? this.alert : null;
    if (!at) return;
    const dx = at.x - p.x, dz = at.z - p.z, d = Math.hypot(dx, dz);
    if (d < 9 || d > 26) return;
    this.nadeAt = now + 5 + rand() * 10;
    if (rand() > 0.35 + L.head) return;
    for (const q of sim.players.values()) if (q.alive && q.team === p.team && Math.hypot(q.x - at.x, q.z - at.z) < 8) return;
    const type = p.flashes && (!p.frags || rand() < 0.45) ? 'flash' : 'frag';
    const v = NADES.throwSpeed, k = 12 * d / (v * v);
    const a = k < 1 ? 0.5 * Math.asin(k) : 0.7;
    const l = Math.cos(a) / d, f = [dx * l, Math.sin(a), dz * l], eye = eyePos(sim.world, p);
    const h = sim.world.raycast(eye[0], eye[1], eye[2], f[0], f[1], f[2], 5);
    if (h) return;
    p.yaw = yawTo(dx, dz); this.aimYaw = p.yaw;
    sim.throwNade(p, type, f, v * 0.92);
    if (type === 'frag') { this.retreatUntil = now + 0.8; this.retreatYaw = p.yaw + Math.PI; }
  }

  onRoundStart() {
    this.reset();
    const sim = this.sim, p = this.p;
    const side = sim.sideOf(p);
    const mates = [...sim.players.values()].filter((q) => q.team === p.team).sort((a, b) => (a.id < b.id ? -1 : 1));
    const idx = mates.indexOf(p);
    if (sim.arena) {
      this.arenaPick = this.pickPrimary(true);
      sim.pickWeapon(p, this.arenaPick);          // bots take their table weapon at round start (they don't move in prep)
      this.role = idx % 2 ? 'hold' : 'push';
      this.huntPt = null;
      return;
    }
    if (side === 'def') {
      if (sim._defPlanRound !== sim.round) {
        sim._defPlanRound = sim.round;
        sim._defMain = rand() < 0.5 ? 'A' : 'B';
        sim._claims = new Set();
      }
      const other = sim._defMain === 'A' ? 'B' : 'A';
      let site = idx % 2 === 0 ? sim._defMain : other;
      if (mates.length >= 4 && idx === 3) this.role = 'roam';
      if (mates.length === 1) site = sim._defMain;
      this.site = site;
      this.anchor = this.randomPointIn(site);
      const [cx, cz] = sim.siteCenter(site);
      const atk = sim.map.spawns.atk[0];
      this.holdYaw = yawTo(atk[0] - cx, atk[1] - cz);
      this.pickReinforce();
    } else {
      this.goTime = (sim.phase === PHASE.PREP ? sim.phaseEnd : sim.time) + idx * 1.2 + rand() * 3;
      this.site = sim.attackSite;
      this.goal = null;
    }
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
    this.alert = { x: attacker.x, z: attacker.z, t: this.sim.time };
    if (!this.visible) {
      this.aimYaw = yawTo(attacker.x - this.p.x, attacker.z - this.p.z);
    }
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

    if (now >= this.nextPerceive) {
      this.nextPerceive = now + 0.1 + rand() * 0.04;
      this.perceive();
    }
    const tgt = this.target ? sim.players.get(this.target) : null;
    this.moving = false;
    if (now < this.blindUntil) {
      // blinded: back off and spray a little at the last known position
      const r = rightVec(p.yaw), w = Math.sin(now * 3 + this.goTime) > 0 ? 1 : -1;
      I.mx = r[0] * w * 0.7 + Math.sin(p.yaw) * 0.6; I.mz = r[2] * w * 0.7 + Math.cos(p.yaw) * 0.6;
      if (this.lastSeen && now - this.lastSeen.t < 2.5) I.fire = Math.sin(now * 11) > 0.2;
    } else if (tgt && tgt.alive && this.visible) this.combat(dt, tgt);
    else { this.tryNade(now); this.objective(dt); }

    // ammo management
    const ws = p.weapons[p.slot];
    if (ws) {
      const def = WEAPONS[ws.id];
      if (ws.mag === 0 && ws.reserve > 0) I.reload = true;
      else if (!this.visible && ws.mag < def.mag * 0.4 && ws.reserve > 0) I.reload = true;
      if (ws.mag === 0 && ws.reserve === 0 && p.slot === 0) I.slot = 1;
    }
    this.stuck(now);
    this.turn(dt);
  }

  turn(dt) {
    const p = this.p;
    const mt = this.L.turn * dt;
    const dy = wrapAngle(this.aimYaw - p.yaw);
    p.yaw = wrapAngle(p.yaw + Math.max(-mt, Math.min(mt, dy)));
    const dp = this.aimPitch - p.pitch;
    const mp = mt * 0.8;
    p.pitch = Math.max(-1.4, Math.min(1.4, p.pitch + Math.max(-mp, Math.min(mp, dp))));
  }

  perceive() {
    const sim = this.sim, p = this.p, now = sim.time;
    if (now < this.blindUntil) { this.visible = false; return; }
    const eye = eyePos(sim.world, p);
    let best = null, bd = Infinity;
    for (const q of sim.players.values()) {
      if (!q.alive || q.team === p.team) continue;
      const dx = q.x - p.x, dz = q.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 75) continue;
      const ang = Math.abs(wrapAngle(yawTo(dx, dz) - p.yaw));
      const aware = (q.id === this.target && now - this.lastSeenT < 1.5) || dist < 3.5;
      if (ang > 1.15 && !aware) continue;
      const hy = q.y + q.height - 0.2, cy = q.y + q.height * 0.55;
      const vis = sim.world.los(eye[0], eye[1], eye[2], q.x, hy, q.z) || sim.world.los(eye[0], eye[1], eye[2], q.x, cy, q.z);
      if (!vis) continue;
      // darker maps / long range: small chance to miss a far target this tick
      if (dist > 30 && rand() < 0.3) continue;
      if (dist < bd) { bd = dist; best = q; }
    }
    if (best) {
      if (best.id !== this.target || now - this.lastSeenT > 1.0) {
        this.target = best.id;
        this.reactAt = now + this.L.react * (0.8 + rand() * 0.4) * (bd < 6 ? 0.8 : 1);
        this.trackStart = now;
        this.aimHead = rand() < this.L.head;
        this.crouchCombat = this.L.strafe > 0.5 && bd > 9 && rand() < 0.25;
      }
      this.visible = true;
      this.lastSeen = { x: best.x, z: best.z, t: now };
      this.lastSeenT = now;
    } else {
      this.visible = false;
      if (this.target && now - this.lastSeenT > 1.5) this.target = null;
      if (!this.alert || now - this.alert.t > 3) {
        for (const n of sim.noises) {
          if (n.team === p.team) continue;
          if (Math.hypot(n.x - p.x, n.z - p.z) < 32) { this.alert = { x: n.x, z: n.z, t: n.t }; break; }
        }
      }
    }
  }

  combat(dt, q) {
    const sim = this.sim, p = this.p, I = p.input, now = sim.time, L = this.L;
    p.act = null;
    const eye = eyePos(sim.world, p);
    const ay = this.aimHead ? q.y + q.height - 0.2 : q.y + q.height * 0.6;
    const wv = WEAPONS[p.weapons[p.slot]?.id || 'pistol'].v0, tof = Math.hypot(q.x - eye[0], q.z - eye[2]) / wv;
    const dx = q.x + (q.velX || 0) * tof - eye[0], dy = ay + 4.9 * tof * tof - eye[1], dz = q.z + (q.velZ || 0) * tof - eye[2];
    const hd = Math.hypot(dx, dz);
    const dist = Math.hypot(hd, dy);
    const dYaw = yawTo(dx, dz), dPitch = Math.atan2(dy, hd);
    if (now >= this.errNext) {
      this.errNext = now + 0.22 + rand() * 0.2;
      const k = L.aimErr * Math.max(0.3, 1 - (now - this.trackStart) * 0.7) * (q.speed > 1.5 ? 1.35 : 1);
      this.errY = gauss() * k; this.errP = gauss() * k * 0.6;
    }
    this.aimYaw = dYaw + this.errY;
    this.aimPitch = dPitch + this.errP;

    const ws = p.weapons[p.slot];
    const def = WEAPONS[ws ? ws.id : 'rifle'];
    if (dist > 12 && def.id !== 'shotgun' && this.level !== 'easy') I.ads = true;
    const tol = Math.max(0.03, Math.atan(0.32 / Math.max(1, dist))) + L.aimErr * 0.6;
    const aligned = Math.abs(wrapAngle(p.yaw - dYaw)) < tol && Math.abs(p.pitch - dPitch) < tol * 1.2;
    if (now >= this.reactAt && aligned && ws && ws.mag > 0) {
      if (def.auto) {
        if (now < this.burstEnd) I.fire = true;
        else if (now >= this.burstPauseEnd) {
          const len = dist < 10 ? 0.7 : L.burst * (0.5 + rand() * 0.7) * (dist > 25 ? 0.6 : 1);
          this.burstEnd = now + len;
          this.burstPauseEnd = this.burstEnd + 0.1 + rand() * 0.25 * Math.min(2, dist / 15);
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
    const r = rightVec(p.yaw);
    let mx = r[0] * this.strafeDir, mz = r[2] * this.strafeDir;
    if ((def.id === 'shotgun' && dist > 9) || dist > 40) {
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

    if (sim.arena) { this.arenaObjective(now); return; }

    if (now < this.retreatUntil) {
      I.mx = -Math.sin(this.retreatYaw); I.mz = -Math.cos(this.retreatYaw);
      this.aimYaw = this.retreatYaw + Math.PI; this.aimPitch = 0;
      return;
    }

    if (phase === PHASE.ROUND_END) { this.scan(now); return; }

    if (phase === PHASE.PREP) {
      if (side === 'atk') { this.scan(now, true); return; }
      if (this.task) { this.doReinforce(now); return; }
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
        if (inSite) {
          // plant if nobody else on team is already planting
          const busy = [...sim.players.values()].some((q) => q !== p && q.alive && q.team === p.team && q.act && q.act.type === 'plant');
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
      const thief = [...sim.players.values()].find((q) => q.alive && q.team !== p.team && q.act && q.act.type === 'defuse');
      if (thief && Math.hypot(thief.x - p.x, thief.z - p.z) < 30) {
        if (!this.thiefAt) this.thiefAt = now + this.L.react + 0.3 + rand() * 0.8;
        if (now > this.thiefAt) {
          const dx = thief.x - p.x, dz = thief.z - p.z, eye = eyePos(sim.world, p);
          if (sim.world.los(eye[0], eye[1], eye[2], thief.x, thief.y + thief.height * 0.7, thief.z)) this.scan(now, true); else this.goto(dev.x, dev.z, true);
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
          this.holdCrouch = rand() < 0.5;
        }
        I.crouch = !!this.holdCrouch;
      }
      return;
    }

    // defender
    if (dev) {
      const d = Math.hypot(dev.x - p.x, dev.z - p.z);
      // one defuses, the others cover
      const busy = [...sim.players.values()].some((q) => q !== p && q.alive && q.team === p.team && q.act && q.act.type === 'defuse');
      if (busy && d < 6) { this.scan(now); return; }
      if (d < 1.3) { I.interact = true; I.crouch = true; this.aimPitch = -0.6; return; }
      this.goto(dev.x, dev.z, true);
      return;
    }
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
    if (this.anchor && this.goto(this.anchor[0], this.anchor[1])) this.hold(now);
  }

  doReinforce(now) {
    const sim = this.sim, p = this.p, I = p.input, t = this.task;
    if (t.wall.reinforced || p.reinforceLeft <= 0) { this.pickReinforce(); return; }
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
      this.aimYaw = this.holdYaw + (rand() - 0.5) * 1.6;
      this.aimPitch = (rand() - 0.5) * 0.1;
      this.holdCrouch = rand() < 0.35;
    }
    I.crouch = !!this.holdCrouch;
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
    this.aimYaw = this.moveYaw;
    this.aimPitch = 0;
    if (this.pathIdx >= path.length - 1 && l < 0.5) { this.path = null; return true; }
    return false;
  }

  stuck(now) {
    const p = this.p, I = p.input, sim = this.sim;
    if (now < this.stuckCheck) return;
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
    for (const y of [eye[1] - 0.3, 1.0, 0.6]) {
      h = sim.world.raycast(p.x, y, p.z, fx, 0, fz, 1.6);
      if (h && h.box && h.box.wallId !== undefined) break;
      h = null;
    }
    if (h) {
      const w = sim.world.walls[h.box.wallId];
      if (!w.reinforced) {
        this.aimYaw = this.moveYaw;
        this.aimPitch = Math.atan2(h.y - eye[1], Math.max(0.3, h.t));
        if (sim.sideOf(p) === 'atk' && p.breachLeft > 0 && w.kind === 'soft' && sim.phase === PHASE.ACTION && rand() < 0.5) {
          I.gadgetSeq++;
          this.retreatUntil = now + 3.2;
          this.retreatYaw = this.moveYaw + Math.PI;
        } else {
          I.meleeSeq++;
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
