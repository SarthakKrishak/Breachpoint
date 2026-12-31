// Character movement shared by client prediction and server/bot simulation.
import { PLAYER } from './constants.js';
import { rightVec } from './physics.js';

// Derive crouch (0..1) and prone (0..1) amounts from body height.
export function stanceFromHeight(s) {
  const h = s.height;
  s.crouch = Math.max(0, Math.min(1, (PLAYER.height - h) / (PLAYER.height - PLAYER.crouchHeight)));
  s.prone = Math.max(0, Math.min(1, (PLAYER.crouchHeight - h) / (PLAYER.crouchHeight - PLAYER.proneHeight)));
}

// Is there a ledge in front that can be climbed? Returns its top height or null.
export function vaultTop(world, s, dx, dz) {
  const px = s.x + dx * 0.62, pz = s.z + dz * 0.62, r = 0.16;
  let top = 0;
  world.query(px - r, s.y + PLAYER.vaultMin, pz - r, px + r, s.y + 2.6, pz + r, (b) => { if (b.min[1] < s.y + PLAYER.vaultMax) top = Math.max(top, b.max[1]); });
  const h = top - s.y;
  if (h < PLAYER.vaultMin || h > PLAYER.vaultMax) return null;
  const room = PLAYER.crouchHeight;
  if (world.overlapsBody(px, top + 0.03, pz, PLAYER.radius - 0.06, room) || world.overlapsBody(s.x, top + 0.03, s.z, PLAYER.radius - 0.06, room)) return null;
  return top;
}

// s: {x,y,z,vx,vy,vz,onGround,height,crouch,prone, tag (0..1, just been hit), slow (s, just landed)}
// inp: {mx, mz (world-space wish dir, len<=1), walk, crouch, prone, jump, ads}
export function stepMovement(world, s, inp, dt, speedMult = 1, frozen = false) {
  if (!s.height) s.height = PLAYER.height;
  const target = inp.prone && !s.vault ? PLAYER.proneHeight : inp.crouch || s.vault ? PLAYER.crouchHeight : PLAYER.height;
  const rate = (s.height < PLAYER.crouchHeight || target < PLAYER.crouchHeight) ? 1.6 : 4.2;
  if (target < s.height) {
    s.height = Math.max(target, s.height - dt * rate);
  } else if (target > s.height) {
    const nh = Math.min(target, s.height + dt * rate);
    if (!world.overlapsBody(s.x, s.y + 0.01, s.z, PLAYER.radius - 0.02, nh - 0.01)) s.height = nh;
  }
  stanceFromHeight(s);

  // climbing over a ledge: rise first, then slide onto it
  if (s.vault) {
    const v = s.vault;
    s.vx = v.dx * 1.2; s.vz = v.dz * 1.2; s.vy = 0; s.onGround = false; v.t -= dt;
    if (s.y < v.top + 0.02) s.y = Math.min(v.top + 0.02, s.y + PLAYER.vaultSpeed * dt);
    else { const d = Math.min(v.left, 3.2 * dt); v.left -= d; world.moveBody(s, v.dx * d, 0, v.dz * d); }
    if (v.left <= 0 || v.t <= 0 || frozen) { s.vault = null; s.vx = v.dx * 2; s.vz = v.dz * 2; }
    return;
  }

  let max = PLAYER.runSpeed;
  if (s.prone > 0.5) max = PLAYER.proneSpeed;
  else if (s.crouch > 0.5) max = PLAYER.crouchSpeed;
  else if (inp.walk) max = PLAYER.walkSpeed;
  if (inp.ads) max *= PLAYER.adsSpeedMult;
  max *= speedMult * (1 - 0.5 * (s.tag || 0)) * (s.slow > 0 ? 0.6 : 1);
  if (s.tag > 0) s.tag = Math.max(0, s.tag - dt * 1.7);
  if (s.slow > 0) s.slow -= dt;
  if (frozen) { max = 0; s.vx = s.vz = 0; }

  let wx = inp.mx || 0, wz = inp.mz || 0;
  const wl = Math.hypot(wx, wz);
  if (wl > 1) { wx /= wl; wz /= wl; }
  if (s.yaw !== undefined && wl > 0.01) max *= 1 - (1 - PLAYER.backSpeedMult) * Math.max(0, (wx * Math.sin(s.yaw) + wz * Math.cos(s.yaw)) / Math.min(1, wl));      // nobody runs backwards as fast as forwards
  const tx = wx * max, tz = wz * max;
  const brake = s.vx * tx + s.vz * tz < -0.01;
  const k = 1 - Math.exp(-(s.onGround ? (brake ? PLAYER.counter : PLAYER.accel) : PLAYER.airAccel) * dt);     // same feel at any frame rate
  s.vx += (tx - s.vx) * k;
  s.vz += (tz - s.vz) * k;

  const press = inp.jump && !s.jumpHeld;
  s.jumpHeld = !!inp.jump;
  if (press && s.prone < 0.3 && !frozen) {
    const top = wl > 0.3 ? vaultTop(world, s, wx / Math.max(1e-6, Math.hypot(wx, wz)), wz / Math.max(1e-6, Math.hypot(wx, wz))) : null;
    if (top !== null) {
      const l = Math.hypot(wx, wz);
      s.vault = { top, dx: wx / l, dz: wz / l, left: 0.62, t: 1.2 };
    } else if (s.onGround && s.crouch < 0.3) {
      s.vy = PLAYER.jumpVel;
      s.onGround = false;
    }
  }
  if (s.vault) return;
  s.vy -= PLAYER.gravity * dt;
  if (s.vy < -30) s.vy = -30;
  const air = !s.onGround && s.vy < -3;
  world.moveBody(s, s.vx * dt, s.vy * dt, s.vz * dt);
  if (air && s.onGround) s.slow = PLAYER.landSlow;
}

// Eye position including lean, clamped so you can't lean through walls.
// Close enough to the device to work on it, and nothing solid in between. The same rule decides on the server, for bots and for the hint on the screen.
export function reaches(world, p, d) {
  if (Math.hypot(p.x - d.x, p.z - d.z) >= 1.8 || Math.abs(p.y - d.y) > 1.2) return false;
  const h = p.height ?? PLAYER.height;
  return world.los(p.x, p.y + h * 0.5, p.z, d.x, d.y + 0.2, d.z) || world.los(p.x, p.y + h - PLAYER.eyeOffset, p.z, d.x, d.y + 0.2, d.z);
}

export function eyePos(world, p) {
  const h = p.height ?? PLAYER.height;
  const prone = p.prone || 0;
  const baseY = p.y + h - PLAYER.eyeOffset * (1 - prone * 0.4);
  const lean = prone > 0.5 ? 0 : (p.lean || 0);
  let bx = p.x, bz = p.z;
  if (prone > 0.01) {
    // prone: head is forward of the body centre
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    let d = 0.45 * prone;
    const hit = world.raycast(p.x, baseY, p.z, fx, 0, fz, d + 0.15);
    if (hit) d = Math.max(0, hit.t - 0.15);
    bx += fx * d; bz += fz * d;
  }
  if (Math.abs(lean) < 0.01) return [bx, baseY, bz];
  const r = rightVec(p.yaw);
  let off = lean * PLAYER.leanDist;
  const sx = Math.sign(off);
  const hit = world.raycast(bx, baseY, bz, r[0] * sx, 0, r[2] * sx, Math.abs(off) + 0.15);
  if (hit) off = sx * Math.max(0, hit.t - 0.15);
  return [bx + r[0] * off, baseY - Math.abs(lean) * 0.08, bz + r[2] * off];
}

// world-space wish vector from local keys and yaw
export function wishDir(fwd, strafe, yaw) {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  let mx = fx * fwd + rx * strafe, mz = fz * fwd + rz * strafe;
  const l = Math.hypot(mx, mz);
  if (l > 1) { mx /= l; mz /= l; }
  return [mx, mz];
}
