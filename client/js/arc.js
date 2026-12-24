// The expected flight of a held grenade, computed with the same rules the simulation uses.
import { nadeLaunch, stepNade } from '/shared/nade.js';
export const ARC = 120;
const pts = new Float32Array(ARC * 3);
// breaks: it ends where it first touches the ground
export function flight(world, eye, yaw, pitch, vel, left, breaks = false) {
  const n = nadeLaunch(world, eye, yaw, pitch, vel), dt = 1 / 60; let k = 0; const put = () => { pts[k * 3] = n.x; pts[k * 3 + 1] = n.y; pts[k * 3 + 2] = n.z; k++; }; put();
  for (let i = 1; k < ARC && i * dt < Math.min(left, 4); i++) { stepNade(world, n, dt); if (i % 2 === 0) put(); if ((breaks && n.down) || (Math.abs(n.vx) + Math.abs(n.vz) < 0.25 && Math.abs(n.vy) < 0.3)) { if (i % 2) put(); break; } }
  return [pts, k];
}
