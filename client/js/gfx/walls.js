// Destructible walls: one mesh per wall. Intact areas are merged into a few big quads; panels next to a hole
// get ragged outlines and show the wall's core. Rebuilt only when damaged, a few walls per frame at most.
import * as THREE from 'three';
import { Geo } from './geo.js';
import { worldMat } from './core.js';

const h = (a, b, c) => { let v = Math.imul(a + 11, 374761393) ^ Math.imul(b + 7, 668265263) ^ Math.imul(c + 3, 1274126177); v = Math.imul(v ^ (v >>> 13), 1103515245); return ((v ^ (v >>> 16)) >>> 0) / 4294967296 - 0.5; };

export class Walls {
  constructor(world, group) {
    this.world = world; this.dirty = new Set(); this.changed = true;
    this.meshes = world.walls.map((w) => { const m = new THREE.Mesh(new THREE.BufferGeometry(), worldMat); m.layers.enable(2); m.matrixAutoUpdate = false; group.add(m); return m; });
    world.walls.forEach((w) => this.build(w));
  }
  touch(id) { this.dirty.add(id); }
  all() { for (const w of this.world.walls) this.dirty.add(w.id); }
  update(budget = 3) { for (const id of this.dirty) { if (budget-- <= 0) break; this.dirty.delete(id); this.build(this.world.walls[id]); this.changed = true; } }

  build(w) {
    const g = new Geo(), X = w.axis === 'x', a = X ? 0 : 2, c = X ? 2 : 0, P = w.panels, nx = P[P.length - 1].ix + 1, ny = P[P.length - 1].iy + 1, a0 = w.min[a], y0 = w.min[1], sa = (w.max[a] - a0) / nx, sy = (w.max[1] - y0) / ny, live = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny && P[j * nx + i].alive, inside = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny;
    const re = w.reinforced, bar = w.kind === 'barricade', mat = re ? 'reinforced' : bar ? 'wood_barricade' : w.mat, core = bar ? 'wood' : w.mat === 'plywood' ? 'wood' : 'core', T = re ? 0.03 : 0, c0 = w.min[c] - T, c1 = w.max[c] + T, amp = bar ? [0.42, 0.1] : [0.34, 0.34];
    const at = (u, y, d) => X ? [u, y, d] : [d, y, u];
    // point on the panel grid (half steps allowed), pushed around where it borders a hole
    const pt = (i2, j2) => {
      let u = a0 + i2 * sa / 2, y = y0 + j2 * sy / 2, hole = false;
      for (const di of i2 % 2 ? [(i2 - 1) / 2] : [i2 / 2 - 1, i2 / 2]) for (const dj of j2 % 2 ? [(j2 - 1) / 2] : [j2 / 2 - 1, j2 / 2]) if (inside(di, dj) && !live(di, dj)) hole = true;
      if (hole && !re) { if (i2 > 0 && i2 < nx * 2) u += h(i2, j2, w.id) * sa * amp[0] * 1.6; if (j2 > 0 && j2 < ny * 2) y += h(j2, i2, w.id + 99) * sy * amp[1] * 1.6; }
      return [u, y, hole];
    };
    const face = (poly, s) => {                                         // s: 1 = positive side, -1 = negative side
      const d = s > 0 ? c1 : c0, n = X ? [0, 0, s] : [s, 0, 0], flip = X ? s < 0 : s > 0, q = flip ? poly.slice().reverse() : poly, k = 1 / 1, uv = (p) => X ? [p[0] * s, p[1]] : [-p[0] * s, p[1]];
      if (q.length === 4) g.quad(q.map((p) => at(p[0], p[1], d)), n, q.map(uv), mat, k);
      else for (let i = 1; i < q.length - 1; i += 2) { const t = [q[0], q[i], q[i + 1], q[i + 2] || q[i + 1]]; g.quad(t.map((p) => at(p[0], p[1], d)), n, t.map(uv), mat, k); }
    };
    // merge untouched panels
    const done = new Uint8Array(nx * ny), clean = (i, j) => { for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (inside(i + x, j + y) && !live(i + x, j + y)) return false; return true; };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (done[j * nx + i] || !live(i, j)) continue;
      if (!clean(i, j)) {
        const poly = []; for (const [x, y] of [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]]) { const p = pt(i * 2 + x, j * 2 + y); if (p[2] || !(x === 1 || y === 1)) poly.push(p); }
        if (poly.length % 2) poly.push(poly[poly.length - 1]);
        face(poly, 1); face(poly, -1); done[j * nx + i] = 1; continue;
      }
      let e = i + 1; while (e < nx && !done[j * nx + e] && live(e, j) && clean(e, j)) e++;
      let f = j + 1; grow: for (; f < ny; f++) for (let x = i; x < e; x++) if (done[f * nx + x] || !live(x, f) || !clean(x, f)) break grow;
      for (let y = j; y < f; y++) for (let x = i; x < e; x++) done[y * nx + x] = 1;
      const q = [[a0 + i * sa, y0 + j * sy], [a0 + e * sa, y0 + j * sy], [a0 + e * sa, y0 + f * sy], [a0 + i * sa, y0 + f * sy]]; face(q, 1); face(q, -1);
    }
    // broken edges and the wall's own ends
    const edge = (p, q, nu, ny2, m, k) => { const A = at(p[0], p[1], c0), B = at(q[0], q[1], c0), C = at(q[0], q[1], c1), D = at(p[0], p[1], c1), n = X ? [nu, ny2, 0] : [0, ny2, nu], L = Math.hypot(q[0] - p[0], q[1] - p[1]), t = c1 - c0, u = new THREE.Vector3(B[0] - A[0], B[1] - A[1], B[2] - A[2]).cross(new THREE.Vector3(C[0] - A[0], C[1] - A[1], C[2] - A[2])), pos = u.x * n[0] + u.y * n[1] + u.z * n[2] > 0, Q = [A, B, C, D], U = [[0, 0], [L, 0], [L, t], [0, t]]; g.quad(pos ? Q : Q.reverse(), n, pos ? U : U.reverse(), m, k); };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (!live(i, j)) continue;
      for (const [di, dj, A, B, C] of [[-1, 0, [0, 0], [0, 1], [0, 2]], [1, 0, [2, 0], [2, 1], [2, 2]], [0, -1, [0, 0], [1, 0], [2, 0]], [0, 1, [0, 2], [1, 2], [2, 2]]]) {
        if (live(i + di, j + dj)) continue; const out = !inside(i + di, j + dj); if (out && dj && w.min[1] < 0.01 && dj < 0) continue;
        const p = pt(i * 2 + A[0], j * 2 + A[1]), q = pt(i * 2 + B[0], j * 2 + B[1]), r = pt(i * 2 + C[0], j * 2 + C[1]);
        if (out) edge(p, r, di, dj, mat, 1); else { edge(p, q, di, dj, core, 0.75); edge(q, r, di, dj, core, 0.75); }
      }
    }
    if (re) {                                                           // steel frame with ribs
      const L = nx * sa, n = Math.max(2, Math.round(L / 1.2)), b = (u0, v0, u1, v1) => { for (const s of [0, 1]) { const d0 = s ? c1 : c0 - 0.035, d1 = s ? c1 + 0.035 : c0; X ? g.box(u0, v0, d0, u1, v1, d1, 'metal') : g.box(d0, v0, u0, d1, v1, u1, 'metal'); } };
      for (let i = 0; i <= n; i++) { const u = a0 + (L - 0.09) * i / n; b(u, y0, u + 0.09, w.max[1]); } for (const y of [y0, y0 + (w.max[1] - y0) * 0.48, w.max[1] - 0.09]) b(a0, y, a0 + L, y + 0.09);
    } else if (!bar && y0 < 0.01) {                                     // skirting board under intact parts
      const m = w.mat === 'drywall' ? 'white' : w.mat === 'plaster' ? 'sandstone_dark' : 'wood', H = 0.1, d = 0.014; let s = -1;
      for (let i = 0; i <= nx; i++) { const ok = i < nx && live(i, 0) && clean(i, 0); if (ok && s < 0) s = i; if (!ok && s >= 0) { const u0 = a0 + s * sa, u1 = a0 + i * sa; g.shade = 0.8; X ? g.box(u0, 0, c0 - d, u1, H, c1 + d, m, 'Y') : g.box(c0 - d, 0, u0, c1 + d, H, u1, m, 'Y'); g.shade = 1; s = -1; } }
    }
    const m = this.meshes[w.id], old = m.geometry;
    m.visible = !g.empty; m.geometry = g.empty ? new THREE.BufferGeometry() : g.build(); old.dispose();
  }
  dispose() { for (const m of this.meshes) m.geometry.dispose(); }
}
