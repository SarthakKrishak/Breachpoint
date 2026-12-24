// Small mesh builder for world geometry: position / normal / uv / tint+surface id, in one growing buffer.
import * as THREE from 'three';
import { SURF, SURF_ID, tintOf } from './surfaces.js';

const tints = Object.fromEntries(Object.keys(SURF).map((k) => [k, tintOf(k).map((v) => Math.sqrt(v) * 255)]));
export class Geo {
  constructor() { this.p = []; this.n = []; this.u = []; this.t = []; this.i = []; this.m = null; this.shade = 1; }
  at(x = 0, y = 0, z = 0, ry = 0, s = 1) { this.m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s)); this.nm = new THREE.Matrix3().getNormalMatrix(this.m); return this; }
  world() { this.m = null; return this; }
  v(x, y, z, nx, ny, nz, u, v, mat, k = 1) {
    if (this.m) { const e = this.m.elements, q = this.nm.elements, X = e[0] * x + e[4] * y + e[8] * z + e[12], Y = e[1] * x + e[5] * y + e[9] * z + e[13], Z = e[2] * x + e[6] * y + e[10] * z + e[14]; x = X; y = Y; z = Z; const A = q[0] * nx + q[3] * ny + q[6] * nz, B = q[1] * nx + q[4] * ny + q[7] * nz, C = q[2] * nx + q[5] * ny + q[8] * nz, l = Math.hypot(A, B, C) || 1; nx = A / l; ny = B / l; nz = C / l; }
    const t = tints[mat] || tints.concrete; k *= this.shade;
    this.p.push(x, y, z); this.n.push(nx * 127, ny * 127, nz * 127); this.u.push(u, v); this.t.push(Math.min(255, t[0] * k), Math.min(255, t[1] * k), Math.min(255, t[2] * k), SURF_ID[mat] ?? 0);
    return this.p.length / 3 - 1;
  }
  tri(a, b, c) { this.i.push(a, b, c); }
  // four corners counter-clockwise; uv in metres
  quad(P, n, uv, mat, k = 1) { const T = 1 / (SURF[mat] || SURF.concrete).tile, a = P.map((q, i) => this.v(q[0], q[1], q[2], n[0], n[1], n[2], uv[i][0] * T, uv[i][1] * T, mat, Array.isArray(k) ? k[i] : k)); this.i.push(a[0], a[1], a[2], a[0], a[2], a[3]); }
  // axis-aligned box. skip: string of faces to leave out ('x' = +x, 'X' = -x, …)
  box(x0, y0, z0, x1, y1, z1, mat, skip = '', local = false) {
    const ou = local ? x0 : 0, ov = local ? y0 : 0, ow = local ? z0 : 0;
    const U = (x) => x - ou, V = (y) => y - ov, W = (z) => z - ow;
    if (!skip.includes('x')) this.quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], [[-W(z1), V(y0)], [-W(z0), V(y0)], [-W(z0), V(y1)], [-W(z1), V(y1)]], mat);
    if (!skip.includes('X')) this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], [[W(z0), V(y0)], [W(z1), V(y0)], [W(z1), V(y1)], [W(z0), V(y1)]], mat);
    if (!skip.includes('y')) this.quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], [[U(x0), -W(z1)], [U(x1), -W(z1)], [U(x1), -W(z0)], [U(x0), -W(z0)]], mat);
    if (!skip.includes('Y')) this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], [[U(x0), -W(z0)], [U(x1), -W(z0)], [U(x1), -W(z1)], [U(x0), -W(z1)]], mat);
    if (!skip.includes('z')) this.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], [[U(x0), V(y0)], [U(x1), V(y0)], [U(x1), V(y1)], [U(x0), V(y1)]], mat);
    if (!skip.includes('Z')) this.quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], [[-U(x1), V(y0)], [-U(x0), V(y0)], [-U(x0), V(y1)], [-U(x1), V(y1)]], mat);
    return this;
  }
  // box with chamfered vertical and horizontal edges
  cham(x0, y0, z0, x1, y1, z1, c, mat) {
    this.box(x0 + c, y0 + c, z0, x1 - c, y1 - c, z1, mat, 'xXyY'); this.box(x0, y0 + c, z0 + c, x1, y1 - c, z1 - c, mat, 'yYzZ'); this.box(x0 + c, y0, z0 + c, x1 - c, y1, z1 - c, mat, 'xXzZ');
    const q = Math.SQRT1_2, X = [x0, x1], Y = [y0, y1], Z = [z0, z1];
    for (const a of [0, 1]) for (const b of [0, 1]) {
      const sa = a ? 1 : -1, sb = b ? 1 : -1, f = (P, n, L) => { if (sa * sb < 0) { P.reverse(); } this.quad(P, n, [[0, 0], [c, 0], [c, L], [0, L]], mat, 1.12); };
      f([[X[a] - sa * c, y0 + c, Z[b]], [X[a], y0 + c, Z[b] - sb * c], [X[a], y1 - c, Z[b] - sb * c], [X[a] - sa * c, y1 - c, Z[b]]], [sa * q, 0, sb * q], y1 - y0);
      f([[x0 + c, Y[a], Z[b] - sb * c], [x0 + c, Y[a] - sa * c, Z[b]], [x1 - c, Y[a] - sa * c, Z[b]], [x1 - c, Y[a], Z[b] - sb * c]].reverse(), [0, sa * q, sb * q], x1 - x0);
      f([[X[a], Y[b] - sb * c, z0 + c], [X[a] - sa * c, Y[b], z0 + c], [X[a] - sa * c, Y[b], z1 - c], [X[a], Y[b] - sb * c, z1 - c]].reverse(), [sa * q, sb * q, 0], z1 - z0);
    }
    return this;
  }
  // tube along an axis from a to b (points), radii r0 → r1
  tube(a, b, r0, r1, mat, seg = 12, caps = true) {
    const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), L = D.length(), d = D.clone().normalize(), s = Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), e1 = s.clone().cross(d).normalize(), e2 = d.clone().cross(e1), T = 1 / (SURF[mat] || SURF.concrete).tile, ring = [];
    for (let k = 0; k <= seg; k++) { const t = k / seg * Math.PI * 2, n = e1.clone().multiplyScalar(Math.cos(t)).addScaledVector(e2, Math.sin(t)), p = A.clone().addScaledVector(n, r0), q = A.clone().add(D).addScaledVector(n, r1), u = t * Math.max(r0, r1) * T; ring.push([this.v(p.x, p.y, p.z, n.x, n.y, n.z, u, 0, mat), this.v(q.x, q.y, q.z, n.x, n.y, n.z, u, L * T, mat)]); }
    for (let k = 0; k < seg; k++) { const [p, q] = ring[k], [r, t] = ring[k + 1]; this.i.push(p, r, t, p, t, q); }
    if (caps) for (const [o, r, g] of [[A, r0, -1], [A.clone().add(D), r1, 1]]) { if (r < 1e-3) continue; const c = this.v(o.x, o.y, o.z, d.x * g, d.y * g, d.z * g, 0, 0, mat), f = []; for (let k = 0; k <= seg; k++) { const t = k / seg * Math.PI * 2, n = e1.clone().multiplyScalar(Math.cos(t) * r).addScaledVector(e2, Math.sin(t) * r); f.push(this.v(o.x + n.x, o.y + n.y, o.z + n.z, d.x * g, d.y * g, d.z * g, Math.cos(t) * r * T, Math.sin(t) * r * T, mat)); } for (let k = 0; k < seg; k++) g > 0 ? this.i.push(c, f[k], f[k + 1]) : this.i.push(c, f[k + 1], f[k]); }
    return this;
  }
  // extrude a side profile [[a, y], …] (counter-clockwise seen from +axis) along x or z
  prism(pts, c0, c1, axis, mat, k = 1) {
    const T = 1 / (SURF[mat] || SURF.concrete).tile, P = (q, c) => axis === 'x' ? [c, q[1], -q[0]] : [q[0], q[1], c], tri = THREE.ShapeUtils.triangulateShape(pts.map((q) => new THREE.Vector2(q[0], q[1])), []);
    for (const [c, s] of [[c0, -1], [c1, 1]]) { const n = axis === 'x' ? [s, 0, 0] : [0, 0, s], id = pts.map((q) => this.v(...P(q, c), ...n, q[0] * T * s, q[1] * T, mat, k)); for (const t of tri) s > 0 ? this.i.push(id[t[0]], id[t[1]], id[t[2]]) : this.i.push(id[t[0]], id[t[2]], id[t[1]]); }
    let l = 0;
    pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), n = axis === 'x' ? [0, -dx / L, -dy / L] : [dy / L, -dx / L, 0]; this.quad([P(a, c0), P(b, c0), P(b, c1), P(a, c1)].reverse(), n, [[c1, l], [c1, l + L], [c0, l + L], [c0, l]], mat, k); l += L; });
    return this;
  }
  get empty() { return !this.i.length; }
  build(g = new THREE.BufferGeometry()) {
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.n), 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.u), 2)); g.setAttribute('tint', new THREE.BufferAttribute(new Uint8Array(this.t), 4, true));
    g.setIndex(new THREE.BufferAttribute(this.p.length / 3 > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), 1)); g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
