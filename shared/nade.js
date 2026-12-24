// Flight of a grenade. The simulation moves the real one with it, the thrower's screen draws the expected path with it.
import { NADES } from './constants.js';
import { forward } from './physics.js';

// Where and how fast a grenade leaves the hand. vel = the thrower's own movement [x, z].
export function nadeLaunch(world, eye, yaw, pitch, vel, dir = null, speed = NADES.throwSpeed) {
  const f = dir || forward(yaw, Math.min(1.4, pitch + 0.12));
  const wh = world.raycast(eye[0], eye[1], eye[2], f[0], f[1], f[2], 0.5), o = wh ? Math.max(0, wh.t - 0.1) : 0.4;
  return {
    x: eye[0] + f[0] * o, y: eye[1] + f[1] * o, z: eye[2] + f[2] * o,
    vx: f[0] * speed + vel[0] * 0.6, vy: f[1] * speed, vz: f[2] * speed + vel[1] * 0.6,
  };
}

// One step. hit(n, speed) is called for every bounce that can be heard.
export function stepNade(world, n, dt, hit) {
  n.vy -= NADES.gravity * dt;
  let left = dt;
  for (let i = 0; i < 3 && left > 1e-5; i++) {
    const v = Math.hypot(n.vx, n.vy, n.vz);
    if (v < 1e-3) break;
    const dx = n.vx / v, dy = n.vy / v, dz = n.vz / v, len = v * left, R = NADES.size;
    const h = world.raycast(n.x, n.y, n.z, dx, dy, dz, len + R);
    if (!h) { n.x += dx * len; n.y += dy * len; n.z += dz * len; break; }
    const go = Math.max(0, h.t - R); n.x += dx * go; n.y += dy * go; n.z += dz * go; left -= go / v;
    const vn = n.vx * h.nx + n.vy * h.ny + n.vz * h.nz;
    if (vn < -2.2) hit?.(n, -vn);
    const B = 1.42, K = 0.72;                        // bounce off the surface, lose speed along it
    n.vx = (n.vx - B * vn * h.nx) * K; n.vy = (n.vy - B * vn * h.ny) * K; n.vz = (n.vz - B * vn * h.nz) * K;
    if (h.ny > 0.5) { n.down = true; if (Math.abs(n.vy) < 0.8) { n.vy = 0; n.y = h.y + R; } }
  }
}
