// Sculpts the first-person gloves and sleeves: smooth-blended distance fields → surface nets → client/assets/models/hands.bin
// Hand space (right hand): wrist at the origin, fingers toward -Z, palm toward -Y, thumb on -X. The left hand is a mirror image.
//   node tools/make_hands.mjs
import fs from 'node:fs'; import { createHash } from 'node:crypto';
const L = Math.hypot, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const cone = (p, a, b, r0, r1) => { const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2], x = p[0] - a[0], y = p[1] - a[1], z = p[2] - a[2], t = clamp((x * ax + y * ay + z * az) / (ax * ax + ay * ay + az * az), 0, 1); return L(x - ax * t, y - ay * t, z - az * t) - (r0 + (r1 - r0) * t); };
const box = (p, c, h, r) => { const x = Math.abs(p[0] - c[0]) - h[0], y = Math.abs(p[1] - c[1]) - h[1], z = Math.abs(p[2] - c[2]) - h[2]; return L(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0)) + Math.min(0, Math.max(x, y, z)) - r; };
const noise = (x, y, z) => Math.sin(x * 1.7 + Math.sin(y * 2.3)) * Math.sin(y * 1.9 + Math.sin(z * 2.1)) * Math.sin(z * 1.5 + Math.sin(x * 1.3));

const FINGERS = [[[-0.030, 0.001, -0.090], [0.043, 0.027, 0.022], -0.10, 0.0112], [[-0.0095, 0.003, -0.095], [0.047, 0.030, 0.023], -0.02, 0.0115], [[0.011, 0.001, -0.090], [0.043, 0.028, 0.023], 0.05, 0.011], [[0.030, -0.003, -0.081], [0.034, 0.021, 0.021], 0.12, 0.0098]];
const POSES = {
  grip: { c: [[0.5, 0.75, 0.55], [0.88, 1.35, 0.9], [0.92, 1.35, 0.9], [0.98, 1.3, 0.9]], t: [[-0.024, -0.008, -0.028], [-0.045, -0.026, -0.054], [-0.044, -0.054, -0.074], [-0.039, -0.066, -0.094]] },
  hold: { c: [[0.5, 0.85, 0.5], [0.5, 0.9, 0.55], [0.55, 0.9, 0.55], [0.6, 0.9, 0.5]], t: [[-0.024, -0.008, -0.026], [-0.05, -0.02, -0.048], [-0.06, -0.044, -0.072], [-0.057, -0.064, -0.092]] },
  wrap: { c: [[0.72, 0.95, 0.6], [0.78, 0.95, 0.6], [0.82, 0.95, 0.6], [0.85, 0.95, 0.55]], t: [[-0.024, -0.006, -0.026], [-0.047, -0.010, -0.052], [-0.052, -0.014, -0.082], [-0.050, -0.020, -0.107]] },
  pinch: { c: [[0.7, 0.8, 0.45], [0.8, 0.9, 0.5], [0.95, 1.1, 0.6], [1.05, 1.15, 0.7]], t: [[-0.024, -0.010, -0.028], [-0.040, -0.036, -0.052], [-0.030, -0.060, -0.074], [-0.020, -0.068, -0.096]] },
  // closed around a handle that runs across the palm, from the index finger down to the heel of the hand (24 degrees), thumb over the fingers
  fist: { c: [[0.6, 1.35, 1.0], [0.8, 1.35, 0.95], [0.98, 1.35, 0.92], [1.15, 1.35, 0.9]], t: [[-0.024, -0.008, -0.028], [-0.045, -0.027, -0.054], [-0.044, -0.054, -0.080], [-0.026, -0.070, -0.094]] },
};
// colours are square roots of linear values, last number = surface kind of the gun shader (0 plain, 1 stipple, 2 brushed)
const GLOVE = [0.285, 0.275, 0.25, 0], PALM = [0.18, 0.178, 0.17, 1], GUARD = [0.15, 0.15, 0.15, 1], STRAP = [0.2, 0.198, 0.19, 0], SLEEVE = [1, 1, 1, 0], WATCH = [0.05, 0.05, 0.055, 0];

function hand({ c, t }) {
  const seg = [];                                                      // [a, b, r0, r1, joint?]
  FINGERS.forEach(([base, len, splay, r], f) => { let p = base, a = 0.05; for (let k = 0; k < 3; k++) { a += c[f][k]; const s = Math.sin(splay) * Math.cos(a), q = [p[0] + len[k] * s, p[1] - len[k] * Math.sin(a), p[2] - len[k] * Math.cos(a) * Math.cos(splay)]; seg.push([p, q, r * (1 - k * 0.09), r * (0.91 - k * 0.1), a]); p = q; } });
  const th = [[t[0], t[1], 0.0165, 0.0135], [t[1], t[2], 0.0132, 0.0118], [t[2], t[3], 0.0118, 0.0098]];
  const field = (p) => {
    let d = box(p, [0, -0.001, -0.048], [0.031, 0.004, 0.036], 0.0125);
    d = smin(d, cone(p, [0, 0, -0.012], [0, 0.001, 0.026], 0.0265, 0.0255), 0.03);                                      // wrist
    d = smin(d, cone(p, [0.024, -0.008, -0.022], [0.026, -0.008, -0.062], 0.0135, 0.0125), 0.016);                    // heel of the hand
    let fing = 9, g = 9;
    for (let i = 0; i < 4; i++) { let e = 9; for (let k = 0; k < 3; k++) { const s = seg[i * 3 + k]; e = smin(e, cone(p, s[0], s[1], s[2], s[3]), 0.004); } fing = smin(fing, e, 0.0028); }
    for (const s of th) g = smin(g, cone(p, ...s), 0.006);
    d = smin(d, fing, 0.010); d = smin(d, g, 0.014);
    let col = p[1] < -0.012 && p[2] > -0.1 ? PALM : GLOVE;
    // stitched seams between glove sections and flex creases
    d += 0.0007 * Math.max(0, Math.sin(p[2] * 520) * Math.exp(-((p[2] + 0.004) ** 2) / 0.0004)) + noise(p[0] * 130, p[1] * 130, p[2] * 90) * 0.0006;
    for (let i = 0; i < 4; i++) for (let k = 0; k < 2; k++) { const s = seg[i * 3 + k], e = L(p[0] - s[1][0], p[1] - s[1][1], p[2] - s[1][2]); d += 0.0011 * Math.exp(-((e - 0.0) ** 2) / 0.00002) * 0.2; }
    // moulded knuckle guard and finger plates
    let k = 9; for (let i = 0; i < 4; i++) { const s = seg[i * 3], b = s[0]; k = smin(k, L((p[0] - b[0]) * 0.92, (p[1] - b[1] - 0.0085) * 1.25, (p[2] - b[2] - 0.003) * 0.8) - 0.0095, 0.005); }
    k = Math.min(k, box(p, [0, 0.0125, -0.056], [0.021, 0.0002, 0.012], 0.0035));
    if (k < d + 0.0006) col = GUARD; d = Math.min(d, k);
    for (let i = 0; i < 4; i++) { const s = seg[i * 3], q = seg[i * 3 + 1], up = Math.cos(s[4]), fw = Math.sin(s[4]), m = [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2 + up * 0.0075, (s[0][2] + s[1][2]) / 2 - fw * 0.0075], e = cone(p, [m[0], m[1] + fw * 0.007, m[2] + up * 0.007], [m[0], m[1] - fw * 0.007, m[2] - up * 0.007], 0.0058, 0.0052); void q; if (e < d) { d = smin(d, e, 0.0015); col = GUARD; } }
    // wrist strap
    const w = Math.max(Math.abs(p[2] - 0.014) - 0.010, Math.abs(L(p[0], p[1]) - 0.028) - 0.003) - 0.0008; if (w < d) { d = w; col = STRAP; }
    return [d, col];
  };
  return net(field, [-0.085, -0.115, -0.17], [0.06, 0.042, 0.082], 0.0028);
}
// sleeve: runs from the wrist (z = 0.02) back to the elbow (z = 0.33), folds bunch up near the cuff
function sleeve() {
  const field = (p) => {
    const z = p[2], a = Math.atan2(p[1], p[0]), r = L(p[0] * 0.97, p[1] * 1.04), t = clamp((z - 0.02) / 0.3, 0, 1), R = 0.0385 + 0.017 * Math.sqrt(t);
    const fold = Math.sin(z * 150 + Math.sin(a * 2 + 1) * 1.6 + Math.sin(a * 3 - z * 20) * 0.9) * (0.0022 * Math.exp(-t * 3) + 0.0011) + Math.sin(a * 3 + z * 42) * 0.0016 + noise(p[0] * 55, p[1] * 55, z * 28) * 0.0024;
    let d = Math.max(r - R - fold, 0.018 - z, z - 0.335), col = SLEEVE;
    const cuff = Math.max(Math.abs(r - 0.0395) - 0.0022, Math.abs(z - 0.027) - 0.010) - 0.0012; if (cuff < d) { d = cuff; col = [0.86, 0.86, 0.86, 0]; }
    const tab = box(p, [0.012, 0.0395, 0.027], [0.013, 0.0012, 0.0062], 0.0012); if (tab < d) { d = tab; col = [0.7, 0.7, 0.7, 0]; }
    void WATCH;
    return [d * 0.75, col];
  };
  return net(field, [-0.07, -0.07, 0.006], [0.07, 0.07, 0.342], 0.0044);
}

function net(field, lo, hi, h) {                                        // naive surface nets
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / h) + 1), S = n[0] * n[1], D = new Float32Array(S * n[2]), at = (i, j, k) => (k * n[1] + j) * n[0] + i;
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) D[at(i, j, k)] = field([lo[0] + i * h, lo[1] + j * h, lo[2] + k * h])[0];
  const V = new Map(), P = [], I = [], EDGE = []; for (let a = 0; a < 8; a++) for (const b of [1, 2, 4]) if (!(a & b)) EDGE.push([a, a | b]);
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    let s = 0; const v = []; for (let c = 0; c < 8; c++) { v.push(D[at(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))]); if (v[c] < 0) s++; } if (!s || s === 8) continue;
    let x = 0, y = 0, z = 0, m = 0; for (const [a, b] of EDGE) if (v[a] < 0 !== v[b] < 0) { const t = v[a] / (v[a] - v[b]); x += (a & 1) + ((b & 1) - (a & 1)) * t; y += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; z += (a >> 2) + ((b >> 2) - (a >> 2)) * t; m++; }
    V.set(at(i, j, k), P.length); P.push([lo[0] + (i + x / m) * h, lo[1] + (j + y / m) * h, lo[2] + (k + z / m) * h]);
  }
  const st = [1, n[0], S]; for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) { const q = at(i, j, k); for (let a = 0; a < 3; a++) { const A = D[q] < 0, B = D[q + st[a]] < 0; if (A === B) continue; const u = st[(a + 1) % 3], w = st[(a + 2) % 3], f = [q, q - u, q - u - w, q - w].map((c) => V.get(c)); if (f.some((c) => c === undefined)) continue; if (!A) f.reverse(); I.push(f[0], f[2], f[1], f[0], f[3], f[2]); } }
  const N = P.map((p) => { const e = h * 0.35, g = [0, 1, 2].map((a) => { const u = p.slice(), w = p.slice(); u[a] += e; w[a] -= e; return field(u)[0] - field(w)[0]; }), l = L(...g) || 1; return g.map((v) => v / l); });
  // winding check
  { let s = 0; for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [P[I[t]], P[I[t + 1]], P[I[t + 2]]], u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]), m = N[I[t]]; s += (u[1] * w[2] - u[2] * w[1]) * m[0] + (u[2] * w[0] - u[0] * w[2]) * m[1] + (u[0] * w[1] - u[1] * w[0]) * m[2]; } if (s < 0) for (let t = 0; t < I.length; t += 3) [I[t], I[t + 1]] = [I[t + 1], I[t]]; }
  // cavities get a little darker
  const C = P.map((p, i) => { const col = field(p)[1], q = p.map((v, a) => v + N[i][a] * 0.007), o = clamp(0.62 + field(q)[0] / 0.007 * 0.4, 0.5, 1); return [col[0] * o, col[1] * o, col[2] * o, col[3]]; });
  return { P, N, C, I };
}
const out = {}, bufs = []; let off = 0; const put = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = (4 - (b.length % 4)) % 4, o = off; bufs.push(b, Buffer.alloc(pad)); off += b.length + pad; return o; };
for (const [k, m] of [...Object.entries(POSES).map(([k, p]) => [k, hand(p)]), ['sleeve', sleeve()]]) {
  const nv = m.P.length; out[k] = { nv, ni: m.I.length, p: put(new Int16Array(m.P.flat().map((v) => Math.round(v * 65536)))), n: put(new Int8Array(m.N.flat().map((v) => Math.round(v * 127)))), c: put(new Uint8Array(m.C.flatMap((c) => [c[0] * 255, c[1] * 255, c[2] * 255, c[3]]))), i: put(new Uint16Array(m.I)) };
  if (nv > 65535) throw new Error('too many vertices'); console.log(k, nv, 'vertices', m.I.length / 3, 'triangles');
}
let js = JSON.stringify(out); while (js.length % 4) js += ' '; const len = Buffer.alloc(4); len.writeUInt32LE(js.length);
const file = Buffer.concat([len, Buffer.from(js), ...bufs]), code = new URL('../client/js/gfx/hands.js', import.meta.url); fs.writeFileSync(new URL('../client/assets/models/hands.bin', import.meta.url), file);
fs.writeFileSync(code, fs.readFileSync(code, 'utf8').replace(/hands\.bin\?\w+/, 'hands.bin?' + createHash('sha256').update(file).digest('hex').slice(0, 8)));      // a new address, or browsers go on using the hands they have saved
