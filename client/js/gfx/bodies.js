// Shapes for the big parts of a weapon (receivers, covers, stocks, handguards), soft edges, and the dark in the joints.
import * as THREE from 'three';

// A body along the barrel: st = [[z, width, bottom, top, corner radius above, corner radius below], …] from the back to the front.
// The cross section is a rounded rectangle, both ends get a small bevel.
export function loft(st, seg = 5, bevel = 0.0022) {
  const S = st.slice(); if (bevel) { const cut = (a, s) => [[a[0], a[1] - bevel * 1.6, a[2] + bevel * 0.8, a[3] - bevel * 0.8, a[4], a[5]], [a[0] - s * bevel, ...a.slice(1)]], b = cut(S[0], Math.sign(S[0][0] - S[1][0])), n = S.length - 1, e = cut(S[n], Math.sign(S[n][0] - S[n - 1][0])); S.splice(n, 1, e[1], e[0]); S.splice(0, 1, ...b); }
  const N = (seg + 1) * 4, ring = ([z, w, y0, y1, rt = 0.004, rb = 0.004]) => {
    const h = w / 2, H = y1 - y0, a = Math.min(rt, h, H / 2), b = Math.min(rb ?? rt, h, H / 2), out = [];
    for (const [cx, cy, r, q] of [[h - a, y1 - a, a, 0], [-h + a, y1 - a, a, 1], [-h + b, y0 + b, b, 2], [h - b, y0 + b, b, 3]]) for (let i = 0; i <= seg; i++) { const t = (q + i / seg) * Math.PI / 2, c = Math.cos(t), s = Math.sin(t); out.push([cx + c * r, cy + s * r, z, c, s]); }
    return out;
  };
  const R = S.map(ring), pos = [], nor = [], idx = [], put = (p, n) => { pos.push(p[0], p[1], p[2]); const l = Math.hypot(...n) || 1; nor.push(n[0] / l, n[1] / l, n[2] / l); return pos.length / 3 - 1; };
  // slope of the surface between two rings, at point i
  const slope = (k, i) => { const a = R[k][i], b = R[k + 1][i], dz = b[2] - a[2], d = (b[0] - a[0]) * a[3] + (b[1] - a[1]) * a[4], s = Math.sign(dz) || -1; return Math.abs(dz) < 1e-6 ? [0, 0, d > 0 ? 1 : -1] : (() => { const l = Math.hypot(dz, d); return [a[3] * Math.abs(dz) / l, a[4] * Math.abs(dz) / l, -d * s / l]; })(); };
  for (let k = 0; k + 1 < R.length; k++) {
    const at = [0, 1].map((e) => R[k + e].map((p, i) => { let n = slope(k, i); const o = e ? k + 1 : k - 1; if (o >= 0 && o + 1 < R.length) { const m = slope(o, i); if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] > 0.5) n = [n[0] + m[0], n[1] + m[1], n[2] + m[2]]; } return put(p, n); }));
    const back = R[k + 1][0][2] < R[k][0][2]; for (let i = 0; i < N; i++) { const j = (i + 1) % N, a = at[0][i], b = at[0][j], c = at[1][j], d = at[1][i]; if (back) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); }
  }
  for (const [r, s] of [[R[0], Math.sign(R[0][0][2] - R[1][0][2]) || 1], [R[R.length - 1], Math.sign(R[R.length - 1][0][2] - R[R.length - 2][0][2]) || -1]]) { const c = put([0, r.reduce((q, p) => q + p[1], 0) / N, r[0][2]], [0, 0, s]), v = r.map((p) => put(p, [0, 0, s])); for (let i = 0; i < N; i++) { const j = (i + 1) % N; if (s > 0) idx.push(c, v[i], v[j]); else idx.push(c, v[j], v[i]); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
}

// Normals that run smoothly over bevels but leave big faces flat: every face counts by its size. geo has no index.
export function soften(geo, cos = 0.62) {
  const p = geo.attributes.position.array, n = p.length / 9, F = new Float32Array(n * 3), A = new Float32Array(n), at = new Map(), out = new Float32Array(p.length), q = (v) => Math.round(v * 2e4) + 65536, K = Float64Array.from({ length: p.length / 3 }, (_, i) => (q(p[i * 3]) * 131072 + q(p[i * 3 + 1])) * 131072 + q(p[i * 3 + 2]));
  for (let f = 0; f < n; f++) { const o = f * 9, ax = p[o + 3] - p[o], ay = p[o + 4] - p[o + 1], az = p[o + 5] - p[o + 2], bx = p[o + 6] - p[o], by = p[o + 7] - p[o + 1], bz = p[o + 8] - p[o + 2], x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = Math.hypot(x, y, z) || 1e-20; F[f * 3] = x / l; F[f * 3 + 1] = y / l; F[f * 3 + 2] = z / l; A[f] = l; for (let c = 0; c < 3; c++) { const k = K[f * 3 + c], l = at.get(k); if (l) l.push(f); else at.set(k, [f]); } }
  for (let f = 0; f < n; f++) for (let c = 0; c < 3; c++) { const o = f * 9 + c * 3; let x = 0, y = 0, z = 0; for (const e of at.get(K[f * 3 + c])) { const X = F[e * 3], Y = F[e * 3 + 1], Z = F[e * 3 + 2]; if (X * F[f * 3] + Y * F[f * 3 + 1] + Z * F[f * 3 + 2] > cos) { x += X * A[e]; y += Y * A[e]; z += Z * A[e]; } } const l = Math.hypot(x, y, z) || 1; out[o] = x / l; out[o + 1] = y / l; out[o + 2] = z / l; }
  geo.setAttribute('normal', new THREE.BufferAttribute(out, 3)); return geo;
}

// How much of a weapon is around each point of it: a coarse grid of its surfaces, blurred. The shader looks a little way out from the surface
// and darkens where something is close: joints, rails, under the sight, between hand guard and barrel.
// Counting takes tens of milliseconds, so it is done bit by bit for the weapon in the hands (`work`), not for all of them while loading.
export function work(a, ms = 1e9) { const end = performance.now() + ms; while (a.todo) { if (a.todo.next().done) a.todo = null; else if (performance.now() > end) return false; } return true; }
export function occlusion(parts, cell = 0.004) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const { P } of parts) for (let i = 0; i < P.length; i++) { const k = i % 3; if (P[i] < lo[k]) lo[k] = P[i]; if (P[i] > hi[k]) hi[k] = P[i]; }
  const pad = 0.02, n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k] + pad * 2) / cell)), [nx, ny, nz] = n, o = lo.map((v) => v - pad), out = { tex: null, min: new THREE.Vector3(...o), inv: new THREE.Vector3(...n.map((q) => 1 / (q * cell))) }; out.todo = fill(out, parts, cell, o, n); return out;
}
function* fill(out, parts, cell, o, [nx, ny, nz]) {
  let a = new Uint16Array(nx * ny * nz), b = new Uint16Array(a.length), c = 0;
  for (const { P, I } of parts) for (let t = 0; t < I.length; t += 3) {
    if (++c % 1500 === 0) yield;
    const A = I[t] * 3, B = I[t + 1] * 3, C = I[t + 2] * 3, ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], vx = P[C] - P[A], vy = P[C + 1] - P[A + 1], vz = P[C + 2] - P[A + 2], m = Math.max(1, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(vx - ux, vy - uy, vz - uz)) / (cell * 0.8)));
    for (let i = 0; i <= m; i++) for (let j = 0; j <= m - i; j++) { const u = i / m, v = j / m, x = (P[A] + ux * u + vx * v - o[0]) / cell | 0, y = (P[A + 1] + uy * u + vy * v - o[1]) / cell | 0, z = (P[A + 2] + uz * u + vz * v - o[2]) / cell | 0; a[(z * ny + y) * nx + x] = 64; }
  }
  const step = [1, nx, nx * ny]; for (let pass = 0; pass < 2; pass++) for (let k = 0; k < 3; k++) { const s = step[k], end = a.length - s; for (let i = s; i < end;) { const e = Math.min(end, i + 150000); for (; i < e; i++) b[i] = a[i - s] + a[i] + a[i + s]; yield; } [a, b] = [b, a]; }      // six sums of three: 64 · 3⁶ still fits into 16 bits
  const d = new Uint8Array(a.length); for (let i = 0; i < d.length; i++) d[i] = a[i] * 255 / 46656; const t = new THREE.Data3DTexture(d, nx, ny, nz); t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
  out.tex = t;
}
