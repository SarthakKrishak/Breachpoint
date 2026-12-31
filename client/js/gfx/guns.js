// Weapon models built from side profiles. Every moving group (magazine, pump, bolt, slide) becomes one mesh with
// vertex colours, so a whole gun is two or three draw calls and all guns share one material.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { gunMat, vmGunMat, skinMat } from './core.js';
import { OPTICS, opticFor } from '/shared/constants.js';
import { EXTRA } from './arsenal.js';
import { loft, occlusion, soften } from './bodies.js';

// finishes: colour, metalness, roughness, grain (0 fine, 1 stippled, 2 brushed, 3 self-lit), and whether a skin covers it
const F = (c, m, r, k = 0, p = 0) => ({ c, m, r, k, p });
export const MAT = {
  // every finish has a tone of its own, or a gun is one black lump: anodised grey, blued and phosphated steel, matt plastic, near-black rubber
  alu: F(0x54565a, 0.6, 0.42, 0, 1), gunmetal: F(0x4a4d53, 0.85, 0.36, 0, 1), steel: F(0x62656a, 0.92, 0.36, 2), bright: F(0xa8adb2, 1, 0.22, 2),
  polymer: F(0x2d2c2a, 0, 0.62, 1, 1), tan: F(0x927a56, 0, 0.66, 1, 1), od: F(0x50573a, 0, 0.7, 1, 1), rubber: F(0x121213, 0, 0.9), wood: F(0x74421f, 0, 0.46, 2, 1), mark: F(0xc6c8ca, 0, 0.6), safe: F(0xe6e6e2, 0, 0.6),
  cloth: F(0x4a4b36, 0, 1), brass: F(0xc8a048, 1, 0.3), lensDark: F(0x1a2836, 1, 0.05), tube: F(0x060607, 0.2, 0.6), red: F(0xff2a14, 0, 0.5, 3), fiber: F(0xff6a1a, 0, 0.5, 3),
};

// ───────────────────────── geometry helpers
// LOW = cheap level of detail for third-person / far guns (no bevels, fewer segments)
let LOW = false;
const geoCache = new Map();
function rbox(w, h, d, r) {
  const k = `${w},${h},${d},${r}`;
  if (!geoCache.has(k)) geoCache.set(k, r > 0 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2)) : new THREE.BoxGeometry(w, h, d));
  return geoCache.get(k);
}
function B(g, w, h, d, x, y, z, mat, r = 0.002, rx = 0) {
  if (LOW) { if (Math.min(w, h, d) < 0.004) return null; r = 0; }
  const m = new THREE.Mesh(rbox(w, h, d, r), mat);
  m.position.set(x, y, z); m.rotation.x = rx;
  g.add(m); return m;
}
// cylinder along Z (r = rear radius, r2 = front radius)
function C(g, r, len, x, y, z, mat, seg = 18, r2 = r, open = false) {
  if (LOW) seg = Math.min(seg, 8);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, len, seg, 1, open), mat);
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  g.add(m); return m;
}
// A body along the barrel with a rounded cross section, see bodies.js
function T(g, st, mat, x = 0) { const m = new THREE.Mesh(LOW ? loft(st, 1, 0) : loft(st), mat); m.position.x = x; g.add(m); return m; }
// Side profile [(z, y), ...] extruded symmetrically along X with bevelled edges. round: how far the edges are rounded towards the sides
function P(g, pts, depth, mat, { x = 0, bevel = 0.0022, holes = [], round = 0 } = {}) {
  if (LOW) { bevel = 0; holes = []; round = 0; }
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
  const th = Math.min(round || bevel, depth * 0.48), d = Math.max(0.001, depth - th * 2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: bevel > 0, bevelThickness: th, bevelSize: bevel * 0.8, bevelSegments: round ? 5 : 2, curveSegments: 6 });
  // shape space (u, v, w) → (x = d/2 - w, y = v, z = u)
  geo.applyMatrix4(new THREE.Matrix4().set(0, 0, -1, d / 2, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
  if (LOW) geo.computeVertexNormals(); else soften(geo);
  const m = new THREE.Mesh(geo, mat);
  m.position.x = x;
  g.add(m);
  return m;
}
// Front profile [(x, y), ...], with openings, extruded along the barrel from z0 to z1: hoods and frames one looks through
function H(g, pts, z0, z1, mat, holes = [], bevel = 0.001) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))); if (LOW) bevel = 0; for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.0005, Math.abs(z1 - z0) - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 2, curveSegments: 6 }); geo.translate(0, 0, Math.min(z0, z1) + bevel); if (LOW) geo.computeVertexNormals(); else soften(geo);
  const m = new THREE.Mesh(geo, mat); g.add(m); return m;
}
// Top profile [(x, z), ...] with a thickness, y = its underside: handles and latches
function V(g, pts, y, h, mat, bevel = 0.0012) { const m = H(new THREE.Group(), pts.map(([x, z]) => [x, -z]), 0, h, mat, [], bevel); m.rotation.x = -Math.PI / 2; m.position.y = y; g.add(m); return m; }
// rounded rectangle, r1 above and r2 below
function arch(w, y0, y1, r1, r2, n = LOW ? 2 : 6) { const h = w / 2, out = []; for (const [cx, cy, r, q] of [[h - r1, y1 - r1, r1, 0], [-h + r1, y1 - r1, r1, 1], [-h + r2, y0 + r2, r2, 2], [h - r2, y0 + r2, r2, 3]]) for (let i = 0; i <= n; i++) { const t = (q + i / n) * Math.PI / 2; out.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]); } return out; }
// What the maker engraved: small dots in rows of seven, the way a marking machine does it. side -1 is the left of the gun, z the end nearest the reader's left.
const DOTS = { A: '7e1111117e', B: '7f49494936', C: '3e41414122', D: '7f4141413e', E: '7f49494941', F: '7f09090901', H: '7f0808087f', I: '00417f4100', K: '7f08142241', L: '7f40404040', M: '7f020c027f', N: '7f0408107f', O: '3e4141413e', P: '7f09090906', R: '7f09192946', S: '4649494931', T: '01017f0101', U: '3f4040403f', V: '1f2040201f', X: '6314081463', 0: '3e5149453e', 1: '00427f4000', 2: '4261514946', 3: '2141454b31', 4: '1814127f10', 5: '2745454539', 6: '3c4a494930', 7: '0171090503', 8: '3649494936', 9: '064949291e', '.': '0060600000', '-': '0808080808' };
function mark(g, text, half, y, z, h = 0.0042, side = -1, mat = MAT.mark) {
  if (LOW) return; const d = h / 7, pos = [], x = side * (half + 0.0003), dir = side < 0 ? 1 : -1; let u = 0;
  for (const ch of text) { const c = DOTS[ch]; if (c) for (let k = 0; k < 5; k++) { const bits = parseInt(c.substr(k * 2, 2), 16); for (let r = 0; r < 7;) { if (!(bits >> r & 1)) { r++; continue; } let e = r; while (e < 7 && bits >> e & 1) e++; const a = z + dir * (u + k) * d, b = a + dir * d * 0.86, t = y + h - r * d, s = y + h - e * d + d * 0.14; pos.push(x, s, a, x, s, b, x, t, b, x, s, a, x, t, b, x, t, a); r = e; } } u += ch === ' ' ? 4 : 6; }
  const geo = new THREE.BufferGeometry(), n = new Float32Array(pos.length); for (let i = 0; i < n.length; i += 3) n[i] = side; geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.add(new THREE.Mesh(geo, mat));
}
// chamfered rectangle profile
function rr(z0, y0, z1, y1, c = 0.006) {
  const za = Math.min(z0, z1), zb = Math.max(z0, z1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
  return [[za, ya + c], [za, yb - c], [za + c, yb], [zb - c, yb], [zb, yb - c], [zb, ya + c], [zb - c, ya], [za + c, ya]];
}
function rail(g, y, z0, z1, w = 0.022) {
  const len = z1 - z0;
  B(g, w, 0.006, len, 0, y + 0.003, (z0 + z1) / 2, MAT.alu, 0.001);
  if (LOW) return;
  for (let z = z0 + 0.005; z < z1 - 0.002; z += 0.01) B(g, w, 0.005, 0.0052, 0, y + 0.0085, z, MAT.alu, 0.0006);
}
function slots(z0, n, step, y0, y1, w = 0.03) {
  const out = [];
  for (let k = 0; k < n; k++) { const z = z0 - k * step; out.push(rr(z, y0, z - w, y1, 0.004)); }
  return out;
}
// small parts that show on both sides: pins, screws, seams
function pin(g, y, z, half, r = 0.0032, mat = MAT.steel) { if (LOW) return; const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, half * 2 + 0.0024, 12), mat); m.rotation.z = Math.PI / 2; m.position.set(0, y, z); g.add(m); const s = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.45, r * 0.45, half * 2 + 0.003, 6), MAT.rubber); s.rotation.z = Math.PI / 2; s.position.copy(m.position); g.add(s); }
function seam(g, w, y, z0, z1, h = 0.0014, mat = MAT.rubber) { if (!LOW) B(g, w + 0.0008, h, Math.abs(z1 - z0), 0, y, (z0 + z1) / 2, mat, 0); }
function vseam(g, w, z, y0, y1, d = 0.0014) { if (!LOW) B(g, w + 0.0008, Math.abs(y1 - y0), d, 0, (y0 + y1) / 2, z, MAT.rubber, 0); }
function disc(g, x, y, z, r, t, mat) { if (LOW) return; const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, t, 14), mat); m.rotation.z = Math.PI / 2; m.position.set(x, y, z); g.add(m); }
function arControls(g) {
  if (LOW) return; seam(g, 0.052, 0.03, 0.084, -0.13); pin(g, 0.016, 0.068, 0.025, 0.0042); pin(g, 0.016, -0.118, 0.025, 0.0042); pin(g, 0.007, -0.004, 0.025, 0.0022); pin(g, 0.013, 0.022, 0.025, 0.0022);
  for (const s of [-1, 1]) { disc(g, s * 0.0262, 0.012, 0.04, 0.0065, 0.003, MAT.steel); const l = B(g, 0.003, 0.0065, 0.021, s * 0.0282, 0.0145, 0.048, MAT.steel, 0.001, -0.35); void l; }
  B(g, 0.004, 0.02, 0.0075, -0.0268, 0.016, -0.05, MAT.gunmetal, 0.001); B(g, 0.006, 0.009, 0.013, -0.028, 0.022, -0.05, MAT.gunmetal, 0.0015);      // bolt catch
  disc(g, 0.0262, 0.004, -0.052, 0.006, 0.004, MAT.steel); disc(g, -0.0256, 0.004, -0.058, 0.0045, 0.003, MAT.steel); B(g, 0.0535, 0.005, 0.072, 0, -0.031, -0.096, MAT.alu, 0.002); vseam(g, 0.05, -0.06, -0.006, 0.028);
  P(g, [[0.024, 0.044], [0.006, 0.044], [0.0, 0.066], [0.02, 0.068]], 0.01, MAT.alu, { x: 0.028, bevel: 0.002 }); B(g, 0.0532, 0.003, 0.14, 0, 0.0705, -0.03, MAT.alu, 0.001); seam(g, 0.052, 0.0425, -0.075, -0.128, 0.001); C(g, 0.0195, 0.007, 0, 0.046, 0.094, MAT.gunmetal, 20); C(g, 0.0205, 0.009, 0, 0.046, 0.104, MAT.steel, 8);
}
function triggerGroup(g, z = 0, y = -0.008) {
  P(g, [[z - 0.048, y], [z - 0.048, y - 0.034], [z + 0.03, y - 0.034], [z + 0.046, y]], 0.012, MAT.alu,
    { holes: [[[z - 0.041, y - 0.005], [z - 0.041, y - 0.028], [z + 0.024, y - 0.028], [z + 0.036, y - 0.005]]], bevel: 0.0012 });
  P(g, [[z - 0.004, y], [z - 0.011, y - 0.022], [z - 0.003, y - 0.024], [z + 0.003, y - 0.004]], 0.006, MAT.steel, { bevel: 0.0008 });
}
function grip(g, z = 0.038, y = -0.008, mat = MAT.polymer, len = 0.115) {
  P(g, [[z, y], [z + 0.037, y], [z + 0.037 + len * 0.3, y - len * 0.92], [z + 0.03 + len * 0.3, y - len * 1.02], [z + len * 0.25, y - len * 1.02], [z + 0.002, y - 0.025]], 0.032, mat, { bevel: 0.006, round: 0.013 });
}
function stanag(len = 1) {
  const g = new THREE.Group();
  const L = len;
  P(g, [[-0.034, 0], [0.034, 0], [0.035, -0.05 * L], [0.028, -0.12 * L], [0.016, -0.17 * L], [-0.05, -0.16 * L], [-0.038, -0.11 * L], [-0.034, -0.05 * L]], 0.025, MAT.polymer, { bevel: 0.003 });
  for (let k = 0; k < 4; k++) B(g, 0.027, 0.003, 0.05, 0, -0.04 - k * 0.025 * L, -0.002 - k * 0.006, MAT.polymer, 0.001);
  B(g, 0.03, 0.012, 0.075, 0, -0.168 * L, -0.017, MAT.polymer, 0.004, -0.15);
  return g;
}
function muzzleBrake(g, y, z, r = 0.015, len = 0.055) {
  C(g, r, len, 0, y, z, MAT.steel, 14);
  for (let k = 0; k < 3; k++) {
    B(g, r * 2.05, r * 0.6, 0.007, 0, y + r * 0.35, z - len / 2 + 0.012 + k * 0.014, MAT.rubber, 0);
  }
}

// ───────────────────────── optics. Each returns { axisY, eyeZ, eyeR, magnified }
function opticBase(g, y, z, len) {
  B(g, 0.03, 0.012, len, 0, y + 0.006, z, MAT.alu, 0.002);
  B(g, 0.012, 0.012, 0.012, 0.02, y + 0.004, z, MAT.gunmetal, 0.002);           // throw lever / screw
}
function holo(g, y, z) {
  opticBase(g, y, z, 0.08);
  T(g, [[z + 0.046, 0.032, y + 0.013, y + 0.031, 0.006, 0.003], [z + 0.036, 0.037, y + 0.011, y + 0.0335, 0.007, 0.003], [z - 0.036, 0.037, y + 0.011, y + 0.0335, 0.005, 0.003]], MAT.alu);      // body with the battery across the front
  if (!LOW) { const b = C(g, 0.0082, 0.046, 0, y + 0.021, z - 0.034, MAT.gunmetal, 18); b.rotation.set(0, 0, Math.PI / 2); disc(g, -0.0235, y + 0.021, z - 0.034, 0.0066, 0.003, MAT.steel); disc(g, 0.0235, y + 0.021, z - 0.034, 0.0066, 0.003, MAT.steel); }
  // the hood: a thin frame round the glass, open at the back, with a stronger rim at both ends
  const out = arch(0.0445, y + 0.0315, y + 0.0755, 0.0085, 0.003), hole = arch(0.0365, y + 0.0345, y + 0.0715, 0.0055, 0.002).reverse(); H(g, out, z - 0.036, z + 0.024, MAT.alu, [hole], 0.0008);
  const rim = arch(0.0468, y + 0.031, y + 0.0768, 0.0095, 0.003); H(g, rim, z - 0.0385, z - 0.031, MAT.gunmetal, [hole], 0.0012); H(g, rim, z + 0.02, z + 0.0265, MAT.gunmetal, [hole], 0.0012);
  if (!LOW) {
    for (const s of [-1, 1]) { for (const dz of [-0.022, 0.012]) { disc(g, s * 0.0226, y + 0.0405, z + dz, 0.0032, 0.0016, MAT.steel); disc(g, s * 0.0228, y + 0.0405, z + dz, 0.0015, 0.0018, MAT.rubber); } B(g, 0.0014, 0.014, 0.022, s * 0.0224, y + 0.057, z - 0.005, MAT.tube, 0.0006); disc(g, s * 0.0186, y + 0.024, z + 0.012, 0.0035, 0.0018, MAT.steel); }      // screws, recesses, windage and elevation
    for (const s of [-1, 1]) B(g, 0.0095, 0.0085, 0.004, s * 0.0068, y + 0.0215, z + 0.0462, MAT.rubber, 0.0016); B(g, 0.004, 0.012, 0.034, -0.0172, y + 0.0055, z + 0.004, MAT.steel, 0.0015);      // brighter, darker; the throw lever
  }
  return { axisY: y + 0.052, eyeZ: z + 0.04, eyeR: 0.017, magnified: false, win: { w: 0.034, h: 0.034, y: y + 0.052, z: z - 0.03 } };
}
function reddot(g, y, z) {
  opticBase(g, y, z, 0.045);
  B(g, 0.024, 0.014, 0.035, 0, y + 0.017, z, MAT.alu, 0.003);
  C(g, 0.0175, 0.036, 0, y + 0.038, z, MAT.alu, 24, 0.0175, true);              // open tube — you look through it
  C(g, 0.0135, 0.0372, 0, y + 0.038, z, MAT.tube, 24, 0.0135, true);
  if (!LOW) for (const s of [-1, 1]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0162, 0.0024, 8, 28), MAT.gunmetal); ring.position.set(0, y + 0.038, z + s * 0.0182); g.add(ring); } if (!LOW) { const c = C(g, 0.0062, 0.004, 0, y + 0.064, z, MAT.steel, 14); c.rotation.x = 0; disc(g, 0.0268, y + 0.038, z, 0.0052, 0.003, MAT.steel); }      // rims, caps over the screws
  B(g, 0.012, 0.01, 0.012, 0, y + 0.058, z, MAT.alu, 0.002);
  B(g, 0.01, 0.012, 0.012, 0.021, y + 0.038, z, MAT.alu, 0.002);
  return { axisY: y + 0.038, eyeZ: z + 0.019, eyeR: 0.0135, magnified: false , win: { r: 0.0134, y: y + 0.038, z: z - 0.017 } };
}
function reflex(g, y, z) {
  B(g, 0.028, 0.01, 0.045, 0, y + 0.005, z, MAT.alu, 0.002);
  const prof = [[z + 0.022, y + 0.01], [z - 0.02, y + 0.01], [z - 0.02, y + 0.036], [z - 0.013, y + 0.04], [z + 0.006, y + 0.03], [z + 0.022, y + 0.016]];
  P(g, prof, 0.005, MAT.alu, { x: -0.0125, bevel: 0.001 });
  P(g, prof, 0.005, MAT.alu, { x: 0.0125, bevel: 0.001 });
  B(g, 0.03, 0.005, 0.01, 0, y + 0.039, z - 0.015, MAT.alu, 0.0015);
  return { axisY: y + 0.025, eyeZ: z + 0.022, eyeR: 0.012, magnified: false , win: { w: 0.0225, h: 0.026, y: y + 0.026, z: z - 0.018 } };
}
function lens(g, ay, z, r) {
  // dark front glass + eyepiece tube interior: at full ADS the camera sits right behind the eyepiece
  const obj = new THREE.Mesh(new THREE.CircleGeometry(r, 28), MAT.lensDark); obj.rotation.y = Math.PI; obj.position.set(0, ay, z); g.add(obj);
}
function prism(g, y, z, mag) {
  const L = mag >= 2 ? 0.085 : 0.07;
  opticBase(g, y, z, L * 0.8);
  const ay = y + 0.036;
  P(g, [[z + L / 2, y + 0.012], [z - L / 2 + 0.01, y + 0.012], [z - L / 2, y + 0.02], [z - L / 2, y + 0.054], [z - L / 2 + 0.01, y + 0.06], [z + L / 2 - 0.012, y + 0.058], [z + L / 2, y + 0.05]], 0.036, MAT.alu, { bevel: 0.004 });
  C(g, 0.019, 0.02, 0, ay, z - L / 2 - 0.008, MAT.alu, 28);
  lens(g, ay, z - L / 2 - 0.0185, 0.017);
  C(g, 0.0175, 0.024, 0, ay, z + L / 2 + 0.01, MAT.alu, 28);
  C(g, 0.0145, 0.0245, 0, ay, z + L / 2 + 0.01, MAT.tube, 28, 0.0145, true);
  B(g, 0.012, 0.012, 0.016, 0.02, ay, z, MAT.alu, 0.003);                        // illumination knob
  return { axisY: ay, eyeZ: z + L / 2 + 0.022, eyeR: 0.0145, magnified: true };
}
function acog(g, y, z, mag) {
  const L = mag >= 3 ? 0.13 : 0.115;
  opticBase(g, y, z, 0.06);
  const ay = y + 0.034;
  C(g, 0.0215, 0.05, 0, ay, z - L / 2 + 0.025, MAT.alu, 30, 0.0225);             // objective bell
  lens(g, ay, z - L / 2 - 0.0005, 0.02);
  C(g, 0.0165, L - 0.07, 0, ay, z + 0.01, MAT.alu, 26);                           // body
  B(g, 0.03, 0.022, 0.05, 0, ay - 0.012, z + 0.005, MAT.alu, 0.004);              // prism housing
  C(g, 0.017, 0.028, 0, ay, z + L / 2 - 0.004, MAT.alu, 30, 0.0175);              // eyepiece
  C(g, 0.0145, 0.029, 0, ay, z + L / 2 - 0.004, MAT.tube, 30, 0.0145, true);
  C(g, 0.0035, 0.07, 0, ay + 0.02, z - 0.005, MAT.fiber, 8);                      // fibre-optic light pipe
  C(g, 0.0045, 0.074, 0, ay + 0.02, z - 0.005, MAT.alu, 8, 0.0045, true);
  if (mag >= 3) B(g, 0.01, 0.014, 0.014, 0.022, ay, z, MAT.alu, 0.003);
  return { axisY: ay, eyeZ: z + L / 2 + 0.01, eyeR: 0.0145, magnified: true };
}
function sniperScope(g, y, z) {
  const ay = y + 0.04;
  for (const dz of [-0.05, 0.05]) {                                                 // rings
    B(g, 0.03, 0.014, 0.022, 0, y + 0.007, z + dz, MAT.alu, 0.002);
    C(g, 0.019, 0.022, 0, ay, z + dz, MAT.alu, 26);
  }
  C(g, 0.0155, 0.22, 0, ay, z, MAT.alu, 26);
  C(g, 0.016, 0.07, 0, ay, z - 0.14, MAT.alu, 30, 0.026);                          // objective bell
  C(g, 0.026, 0.03, 0, ay, z - 0.19, MAT.alu, 30);
  lens(g, ay, z - 0.2055, 0.024);
  C(g, 0.02, 0.055, 0, ay, z + 0.135, MAT.alu, 30, 0.016);                         // eyepiece
  C(g, 0.0172, 0.0555, 0, ay, z + 0.135, MAT.tube, 30, 0.0172, true);
  const t1 = C(g, 0.011, 0.024, 0, ay + 0.022, z - 0.015, MAT.alu, 18); t1.rotation.x = 0;          // elevation turret
  const t2 = C(g, 0.011, 0.024, 0.022, ay, z - 0.015, MAT.alu, 18); t2.rotation.set(0, 0, Math.PI / 2);
  return { axisY: ay, eyeZ: z + 0.162, eyeR: 0.0172, magnified: true };
}
function mountOptic(g, optic, y, z) {
  switch (optic.kind) {
    case 'holo': return holo(g, y, z);
    case 'reddot': return reddot(g, y, z);
    case 'reflex': return reflex(g, y, z - 0.01);
    case 'prism': return prism(g, y, z, optic.mag);
    case 'acog': return acog(g, y, z, optic.mag);
    case 'sniper': return sniperScope(g, y, z);
    default: return null;
  }
}

function opticGroup(g, U) {
  const og = new THREE.Group(); og.userData.plain = true;      // sights keep their colour
  g.add(og);
  U.opticGroup = og;
  return og;
}

// ───────────────────────── weapons. Barrel along -Z, origin at the trigger.
// userData: muzzle, axisY (sight line), eyeZ, eyeR, magnified, optic, mag (reload part), left/right hand, eject
function buildGun(id, opticId, opts = {}) {
  LOW = !!opts.low;
  try { return buildGunInner(id, opticId); } finally { LOW = false; }
}

function buildGunInner(id, opticId) {
  const g = new THREE.Group();
  const optic = opticId ? OPTICS[opticId] || opticFor(id) : opticFor(id);
  const U = { muzzle: -0.6, mag: null, eject: [0.03, 0.05, -0.03], left: [0, 0, -0.3], right: [0, -0.06, 0.07], optic, isPistol: false };
  let sight = null, railY = 0.078, mountZ = -0.05;
  const iron = (frontZ, frontY, rearZ, rearY, post = 0.016) => {
    B(g, 0.0035, post, 0.005, 0, frontY + post / 2, frontZ, MAT.gunmetal, 0);
    P(g, [[frontZ + 0.012, frontY], [frontZ - 0.008, frontY], [frontZ - 0.004, frontY + post * 0.6], [frontZ + 0.008, frontY + post * 0.6]], 0.016, MAT.gunmetal, { bevel: 0.001 });
    B(g, 0.006, post * 0.85, 0.008, -0.0062, rearY + post * 0.42, rearZ, MAT.gunmetal, 0.001);
    B(g, 0.006, post * 0.85, 0.008, 0.0062, rearY + post * 0.42, rearZ, MAT.gunmetal, 0.001);
    return { axisY: frontY + post - 0.0012, eyeZ: rearZ, eyeR: 0.015, magnified: false };
  };

  if (EXTRA[id]) sight = EXTRA[id](g, U, { B, C, P, T, H, V, arch, mark, rr, rail, slots, pin, seam, vseam, disc, triggerGroup, grip, stanag, muzzleBrake, mountOptic, opticGroup, iron, MAT, low: LOW });
  else if (id === 'rifle' || id === 'dmr') {
    const dmr = id === 'dmr';
    const furn = dmr ? MAT.tan : MAT.polymer;
    const hgEnd = dmr ? -0.56 : -0.46;
    P(g, [[0.085, 0.03], [-0.13, 0.03], [-0.13, -0.032], [-0.062, -0.032], [-0.054, -0.008], [0.085, -0.008]], 0.05, MAT.alu, { round: 0.006 });           // lower
    T(g, [[0.09, 0.046, 0.026, 0.076, 0.016, 0.004], [0.066, 0.0515, 0.026, 0.0795, 0.0165, 0.004], [-0.146, 0.0515, 0.026, 0.0795, 0.0165, 0.004]], MAT.alu);      // upper
    if (!LOW) { T(g, [[0.03, 0.02, 0.036, 0.062, 0.009, 0.009], [-0.004, 0.012, 0.036, 0.064, 0.006, 0.006]], MAT.alu, 0.024); P(g, [[-0.128, 0.032], [-0.128, 0.05], [-0.108, 0.06], [-0.08, 0.036], [-0.08, 0.032]], 0.054, MAT.alu, { bevel: 0.0015 }); B(g, 0.0545, 0.007, 0.012, 0, 0.0145, -0.118, MAT.alu, 0.003); }      // brass deflector, forge lines
    B(g, 0.003, 0.018, 0.06, 0.0265, 0.052, -0.035, MAT.rubber, 0.001);                                                                  // ejection port cover
    if (!LOW) { const bolt = new THREE.Group(); bolt.name = 'bolt'; B(bolt, 0.004, 0.014, 0.055, 0.0268, 0.052, -0.035, MAT.bright, 0.001); g.add(bolt); U.bolt = bolt; }
    C(g, 0.008, 0.03, 0.024, 0.058, 0.055, MAT.gunmetal, 12);                                                                           // forward assist
    V(g, [[-0.0065, 0.085], [0.0065, 0.085], [0.0075, 0.097], [0.021, 0.1005], [0.0225, 0.106], [0.0205, 0.1105], [-0.0205, 0.1105], [-0.0255, 0.1075], [-0.0265, 0.1], [-0.0225, 0.0965], [-0.0075, 0.097]], 0.0715, 0.0072, MAT.gunmetal); if (!LOW) { B(g, 0.009, 0.0085, 0.0115, -0.0215, 0.0752, 0.1035, MAT.steel, 0.0014); for (let k = 0; k < 4; k++) B(g, 0.0092, 0.0014, 0.0012, -0.0215, 0.0798, 0.0995 + k * 0.0027, MAT.rubber, 0); }      // charging handle with its latch
    mark(g, dmr ? 'BREACHPOINT DMR-4' : 'BREACHPOINT AR-7', 0.02575, 0.037, -0.076, 0.0072); mark(g, 'BREACHPOINT', 0.0251, 0.0085, -0.1235, 0.0036); mark(g, dmr ? 'MODEL DMR-4' : 'MODEL AR-7', 0.0251, 0.0025, -0.1235, 0.003); mark(g, dmr ? 'CAL. 7.62 MM' : 'CAL. 5.56 MM', 0.0251, -0.0022, -0.1235, 0.003); mark(g, dmr ? 'DM 04-2217' : 'AR 07-1127', 0.0251, -0.0245, -0.123, 0.0034); mark(g, 'SAFE', 0.0251, 0.0225, 0.036, 0.0026, -1, MAT.safe); mark(g, 'SEMI', 0.0251, 0.0035, 0.021, 0.0026, -1, MAT.safe); if (!dmr) mark(g, 'AUTO', 0.0251, 0.0118, 0.0575, 0.0026, -1, MAT.safe);
    rail(g, 0.078, -0.14, 0.085);
    triggerGroup(g); arControls(g);
    grip(g, 0.038, -0.008, furn); if (!LOW) { for (let k = 0; k < (dmr ? 4 : 3); k++) pin(g, 0.018, -0.16 - k * 0.1, 0.0325, 0.0028, MAT.steel); seam(g, 0.064, 0.0725, -0.152, hgEnd + 0.008, 0.0012); disc(g, 0, 0.012, 0.29, 0.007, 0.0475, MAT.steel); disc(g, 0, 0.012, 0.29, 0.0045, 0.049, MAT.rubber); B(g, 0.012, 0.007, 0.05, 0, dmr ? 0.02 : 0.024, 0.19, MAT.polymer, 0.002); }
    T(g, [[-0.146, 0.058, 0.006, 0.089, 0.018, 0.02], [-0.16, 0.0605, 0.004, 0.09, 0.019, 0.022], [hgEnd + 0.012, 0.0605, 0.004, 0.09, 0.019, 0.022], [hgEnd, 0.057, 0.007, 0.088, 0.018, 0.02]], dmr ? MAT.tan : MAT.alu);      // handguard
    for (let k = 0; k < (LOW ? 0 : dmr ? 7 : 5); k++) { const z = -0.19 - k * 0.054; for (const s of [-1, 1]) { B(g, 0.0016, 0.0085, 0.034, s * 0.0298, 0.046, z, MAT.tube, 0.0008); const q = B(g, 0.0016, 0.0085, 0.034, s * 0.0242, 0.0102, z, MAT.tube, 0.0008); q.rotation.z = -s * 0.8; } }
    rail(g, 0.088, hgEnd, -0.146);
    C(g, dmr ? 0.0125 : 0.0105, dmr ? 0.2 : 0.16, 0, 0.045, hgEnd - (dmr ? 0.1 : 0.08), MAT.steel, 14);
    B(g, 0.024, 0.024, 0.02, 0, 0.045, hgEnd + 0.012, MAT.gunmetal, 0.003);                                                              // gas block
    muzzleBrake(g, 0.045, hgEnd - (dmr ? 0.225 : 0.19), dmr ? 0.017 : 0.015, dmr ? 0.065 : 0.055);
    C(g, 0.0165, 0.17, 0, 0.046, 0.175, MAT.alu, 16);                                                                                   // buffer tube
    if (dmr) {
      P(g, [[0.16, 0.08], [0.33, 0.078], [0.346, 0.062], [0.346, -0.046], [0.31, -0.056], [0.26, -0.032], [0.2, 0.0], [0.16, 0.022]], 0.046, MAT.tan, { bevel: 0.006, round: 0.016 });
      B(g, 0.03, 0.02, 0.11, 0, 0.09, 0.27, MAT.tan, 0.006);                                                                           // cheek riser
      B(g, 0.048, 0.13, 0.014, 0, 0.012, 0.352, MAT.rubber, 0.005);
    } else {
      P(g, [[0.16, 0.072], [0.3, 0.072], [0.316, 0.06], [0.316, -0.04], [0.3, -0.05], [0.27, -0.034], [0.21, 0.008], [0.16, 0.026]], 0.045, MAT.polymer,
        { holes: [[[0.225, 0.045], [0.285, 0.045], [0.285, 0.006], [0.25, 0.006]]], bevel: 0.005, round: 0.015 });
      B(g, 0.047, 0.118, 0.013, 0, 0.012, 0.322, MAT.rubber, 0.004);
    }
    const mag = new THREE.Group(); mag.position.set(0, -0.03, -0.096);
    if (dmr) {
      P(mag, rr(-0.035, -0.12, 0.035, 0, 0.006), 0.028, MAT.polymer, { bevel: 0.003 });
      B(mag, 0.032, 0.012, 0.075, 0, -0.124, 0, MAT.polymer, 0.004);
    } else mag.add(stanag(1));
    g.add(mag); U.mag = mag; mag.name = 'mag';
    sight = mountOptic(opticGroup(g, U), optic, 0.087, -0.05);
    U.magAt = [0, -0.17, -0.1]; U.muzzle = hgEnd - (dmr ? 0.26 : 0.22); U.left = [0, 0.008, -0.25]; U.right = [0, -0.065, 0.075]; U.eject = [0.03, 0.052, -0.035];
  } else if (id === 'smg') {
    T(g, [[0.074, 0.047, 0.0, 0.07, 0.017, 0.003], [0.055, 0.052, 0.0, 0.0735, 0.019, 0.003], [-0.205, 0.052, 0.0, 0.0735, 0.019, 0.003]], MAT.alu);
    P(g, [[0.075, 0.0], [-0.08, 0.0], [-0.08, -0.022], [0.075, -0.022]], 0.048, MAT.polymer, { bevel: 0.004 });
    rail(g, 0.072, -0.2, 0.07); mark(g, 'VX-9 COMPACT', 0.026, 0.03, -0.062, 0.0064); mark(g, 'CAL. 9 MM', 0.026, 0.0215, -0.062, 0.0044);
    triggerGroup(g, 0, -0.022); if (!LOW) { seam(g, 0.052, 0.0, 0.07, -0.2); B(g, 0.003, 0.018, 0.055, 0.0265, 0.044, -0.065, MAT.rubber, 0.001); const bolt = new THREE.Group(); bolt.name = 'bolt'; B(bolt, 0.004, 0.013, 0.05, 0.0268, 0.044, -0.065, MAT.bright, 0.001); g.add(bolt); U.bolt = bolt; B(g, 0.0535, 0.0055, 0.11, 0, 0.0555, -0.13, MAT.rubber, 0.001); B(g, 0.014, 0.009, 0.011, -0.032, 0.0555, -0.165, MAT.steel, 0.003); for (const z of [0.055, -0.185]) pin(g, 0.012, z, 0.026, 0.0036); pin(g, -0.011, -0.004, 0.024, 0.0024); pin(g, -0.011, 0.055, 0.024, 0.0034); for (const s of [-1, 1]) { disc(g, s * 0.0248, -0.009, 0.03, 0.006, 0.003, MAT.steel); B(g, 0.003, 0.006, 0.019, s * 0.0266, -0.007, 0.038, MAT.steel, 0.001, -0.3); } B(g, 0.0505, 0.006, 0.058, 0, -0.0225, -0.069, MAT.polymer, 0.002); C(g, 0.013, 0.012, 0, 0.055, 0.078, MAT.gunmetal, 14); C(g, 0.013, 0.012, 0, 0.012, 0.078, MAT.gunmetal, 14); }
    grip(g, 0.038, -0.022, MAT.polymer, 0.105);
    T(g, [[-0.203, 0.055, 0.004, 0.073, 0.019, 0.02], [-0.216, 0.058, 0.0, 0.0745, 0.02, 0.022], [-0.318, 0.058, 0.0, 0.0745, 0.02, 0.022], [-0.332, 0.05, 0.007, 0.07, 0.018, 0.018]], MAT.polymer);
    if (!LOW) for (let k = 0; k < 3; k++) for (const s of [-1, 1]) { B(g, 0.0016, 0.011, 0.024, s * 0.0287, 0.042, -0.238 - k * 0.036, MAT.tube, 0.0008); for (let j = 0; j < 2; j++) B(g, 0.0022, 0.0035, 0.09, s * 0.0288, 0.0245 - j * 0.0065, -0.268, MAT.polymer, 0.001); }
    C(g, 0.0095, 0.05, 0, 0.04, -0.35, MAT.steel, 12);
    C(g, 0.013, 0.045, 0, 0.04, -0.395, MAT.steel, 14);
    for (let k = 0; k < 4; k++) B(g, 0.027, 0.004, 0.02, 0, 0.04 + (k % 2 ? 0.01 : -0.01), -0.4, MAT.rubber, 0);
    // folding stock: two rods + buttplate
    C(g, 0.006, 0.2, 0, 0.055, 0.175, MAT.gunmetal, 8);
    C(g, 0.006, 0.2, 0, 0.012, 0.175, MAT.gunmetal, 8);
    B(g, 0.04, 0.1, 0.014, 0, 0.03, 0.28, MAT.rubber, 0.004);
    const mag = new THREE.Group(); mag.position.set(0, -0.02, -0.07);
    P(mag, [[-0.016, 0], [0.018, 0], [0.022, -0.09], [0.012, -0.175], [-0.022, -0.17], [-0.02, -0.09]], 0.026, MAT.polymer, { bevel: 0.003 });
    B(mag, 0.03, 0.01, 0.045, 0, -0.176, -0.005, MAT.polymer, 0.003, -0.1);
    g.add(mag); U.mag = mag; mag.name = 'mag';
    sight = mountOptic(opticGroup(g, U), optic, 0.081, -0.07);
    U.magAt = [0, -0.17, -0.07]; U.muzzle = -0.42; U.left = [0, 0.005, -0.25]; U.right = [0, -0.078, 0.07]; U.eject = [0.03, 0.045, -0.06];
  } else if (id === 'shotgun') {
    T(g, [[0.074, 0.036, -0.004, 0.045, 0.014, 0.008], [0.056, 0.046, -0.006, 0.061, 0.017, 0.008], [0.03, 0.0515, -0.006, 0.0665, 0.02, 0.008], [-0.165, 0.0515, -0.006, 0.0665, 0.02, 0.008], [-0.184, 0.045, -0.004, 0.062, 0.02, 0.01]], MAT.gunmetal);
    triggerGroup(g, 0, -0.006); if (!LOW) { B(g, 0.003, 0.022, 0.075, 0.0265, 0.04, -0.075, MAT.rubber, 0.002); B(g, 0.004, 0.017, 0.06, 0.0266, 0.04, -0.078, MAT.bright, 0.002); B(g, 0.03, 0.003, 0.085, 0, -0.0072, -0.085, MAT.rubber, 0.001); for (const [y, z] of [[0.004, 0.045], [0.004, -0.03], [0.052, 0.03]]) pin(g, y, z, 0.026, 0.0032); pin(g, -0.001, 0.022, 0.026, 0.0045, MAT.gunmetal); seam(g, 0.052, 0.014, 0.068, -0.03, 0.001); B(g, 0.003, 0.046, 0.12, -0.0275, 0.028, -0.085, MAT.gunmetal, 0.001); for (let k = 0; k < 5; k++) { const z = -0.035 - k * 0.0245, s = new THREE.Mesh(new THREE.CylinderGeometry(0.0098, 0.0098, 0.043, 14), F(0xa3231a, 0, 0.5)), c = new THREE.Mesh(new THREE.CylinderGeometry(0.0103, 0.0103, 0.012, 14), MAT.brass); s.position.set(-0.0385, 0.034, z); c.position.set(-0.0385, 0.0095, z); g.add(s, c); } B(g, 0.021, 0.012, 0.124, -0.0375, 0.027, -0.084, MAT.polymer, 0.003); }
    P(g, [[0.07, 0.05], [0.11, 0.03], [0.31, 0.026], [0.34, 0.014], [0.34, -0.072], [0.3, -0.078], [0.16, -0.03], [0.118, -0.122], [0.078, -0.122], [0.042, -0.006], [0.07, -0.006]], 0.044, MAT.polymer, { bevel: 0.006, round: 0.017 });
    B(g, 0.046, 0.13, 0.014, 0, -0.01, 0.346, MAT.rubber, 0.004);
    C(g, 0.0125, 0.54, 0, 0.044, -0.45, MAT.steel, 16);
    C(g, 0.0115, 0.44, 0, 0.012, -0.4, MAT.steel, 14);
    C(g, 0.013, 0.02, 0, 0.012, -0.625, MAT.gunmetal, 14);
    B(g, 0.03, 0.026, 0.02, 0, 0.03, -0.66, MAT.gunmetal, 0.004);                                                                       // barrel clamp
    const pump = new THREE.Group(); pump.position.set(0, 0, 0);
    P(pump, [[-0.3, -0.014], [-0.48, -0.014], [-0.49, -0.002], [-0.49, 0.03], [-0.48, 0.04], [-0.3, 0.04], [-0.29, 0.03], [-0.29, -0.002]], 0.05, MAT.polymer, { bevel: 0.006, round: 0.018 });
    if (!LOW) for (let k = 0; k < 8; k++) T(pump, [[-0.315 - k * 0.021, 0.0535, -0.0205, 0.036, 0.016, 0.02], [-0.326 - k * 0.021, 0.0535, -0.0205, 0.036, 0.016, 0.02]], MAT.polymer);
    g.add(pump); U.pump = pump; pump.name = 'pump';
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.0038, 10, 8), MAT.brass); bead.position.set(0, 0.0605, -0.705); g.add(bead);
    if (optic.kind === 'iron') sight = iron(-0.705, 0.058, 0.04, 0.066, 0.017);
    else { rail(g, 0.066, -0.15, 0.05); sight = mountOptic(opticGroup(g, U), optic, 0.075, -0.05); }
    U.port = [0, -0.02, -0.07]; U.muzzle = -0.72; U.left = [0, -0.014, -0.35]; U.right = [0, -0.08, 0.075]; U.eject = [0.03, 0.04, -0.06];
  } else if (id === 'lmg') {
    T(g, [[0.104, 0.062, -0.016, 0.07, 0.014, 0.008], [0.09, 0.0735, -0.02, 0.078, 0.012, 0.008], [-0.222, 0.0735, -0.02, 0.078, 0.008, 0.008]], MAT.gunmetal);
    T(g, [[0.088, 0.05, 0.066, 0.09, 0.012, 0.003], [0.066, 0.066, 0.066, 0.104, 0.016, 0.003], [-0.11, 0.071, 0.066, 0.106, 0.014, 0.003], [-0.175, 0.071, 0.066, 0.104, 0.014, 0.003], [-0.2, 0.058, 0.066, 0.094, 0.012, 0.003]], MAT.gunmetal); if (!LOW) { for (const s of [-1, 1]) { T(g, [[0.03, 0.004, 0.076, 0.094, 0.002, 0.002], [-0.09, 0.004, 0.076, 0.094, 0.002, 0.002]], MAT.gunmetal, s * 0.0352); B(g, 0.007, 0.014, 0.022, s * 0.034, 0.082, 0.062, MAT.steel, 0.002); } C(g, 0.005, 0.076, 0, 0.078, -0.2, MAT.steel, 12).rotation.set(0, 0, Math.PI / 2); for (const s of [-1, 1]) B(g, 0.0024, 0.006, 0.28, s * 0.0316, 0.012, -0.06, MAT.gunmetal, 0.001); }                                                                             // feed cover
    rail(g, 0.106, -0.18, 0.05); mark(g, 'HL-60', 0.0368, 0.046, -0.02, 0.0085); mark(g, 'CAL. 7.62 MM', 0.0368, 0.037, -0.02, 0.005);
    triggerGroup(g, 0, -0.02); if (!LOW) { seam(g, 0.0735, 0.066, 0.07, -0.218); for (const [y, z] of [[0.0, 0.075], [0.0, -0.02], [0.0, -0.2], [0.06, 0.082], [0.06, -0.2]]) pin(g, y, z, 0.0375, 0.004); B(g, 0.004, 0.03, 0.09, -0.0385, 0.055, -0.08, MAT.rubber, 0.002); for (let k = 0; k < 6; k++) { const c = C(g, 0.0046, 0.04, -0.042 - k * 0.0015, 0.062 - k * 0.0105, -0.08, MAT.brass, 8); c.rotation.set(0, 0, 0); c.rotation.x = Math.PI / 2; } B(g, 0.0765, 0.01, 0.16, 0, 0.025, 0.005, MAT.gunmetal, 0.002); B(g, 0.02, 0.012, 0.014, 0.046, 0.055, 0.02, MAT.steel, 0.003); B(g, 0.077, 0.006, 0.012, 0, 0.098, 0.05, MAT.steel, 0.002); disc(g, -0.039, 0.0, 0.035, 0.008, 0.004, MAT.steel); B(g, 0.004, 0.007, 0.024, -0.0415, 0.003, 0.045, MAT.steel, 0.001, -0.3); }
    grip(g, 0.045, -0.02, MAT.polymer, 0.11);
    T(g, [[-0.222, 0.056, -0.002, 0.08, 0.02, 0.022], [-0.24, 0.0625, -0.006, 0.083, 0.022, 0.026], [-0.41, 0.0625, -0.006, 0.083, 0.022, 0.026], [-0.43, 0.055, 0.002, 0.078, 0.02, 0.022]], MAT.polymer); if (!LOW) for (let k = 0; k < 3; k++) for (const s of [-1, 1]) { B(g, 0.0016, 0.012, 0.036, s * 0.0309, 0.046, -0.265 - k * 0.055, MAT.tube, 0.0008); B(g, 0.0022, 0.0036, 0.15, s * 0.0308, 0.028 - k * 0.007, -0.325, MAT.polymer, 0.001); }
    C(g, 0.0145, 0.27, 0, 0.042, -0.565, MAT.steel, 16);
    muzzleBrake(g, 0.042, -0.725, 0.018, 0.06);
    P(g, [[-0.25, 0.096], [-0.25, 0.135], [-0.385, 0.135], [-0.385, 0.096], [-0.37, 0.096], [-0.37, 0.12], [-0.265, 0.12], [-0.265, 0.096]], 0.016, MAT.alu, { bevel: 0.002 });  // carry handle
    C(g, 0.006, 0.26, -0.022, 0.0, -0.45, MAT.gunmetal, 8);                                                                             // folded bipod
    C(g, 0.006, 0.26, 0.022, 0.0, -0.45, MAT.gunmetal, 8);
    C(g, 0.017, 0.17, 0, 0.05, 0.185, MAT.alu, 16);
    P(g, [[0.18, 0.08], [0.32, 0.08], [0.336, 0.064], [0.336, -0.05], [0.31, -0.06], [0.26, -0.03], [0.2, 0.012], [0.18, 0.03]], 0.05, MAT.polymer, { bevel: 0.006, round: 0.018 });
    B(g, 0.052, 0.14, 0.014, 0, 0.012, 0.343, MAT.rubber, 0.004);
    const mag = new THREE.Group(); mag.position.set(-0.035, -0.08, -0.08);
    B(mag, 0.085, 0.12, 0.14, 0, -0.03, 0, MAT.cloth, 0.018);                                                                           // soft ammo pouch
    B(mag, 0.088, 0.02, 0.1, 0, 0.03, 0, MAT.rubber, 0.006);
    for (let k = 0; k < 7; k++) { const b = C(mag, 0.0042, 0.03, 0.045, 0.035 + k * 0.006, 0.03 - k * 0.012, MAT.brass, 8); b.rotation.set(0, Math.PI / 2, 0); }
    g.add(mag); U.mag = mag; mag.name = 'mag';
    sight = mountOptic(opticGroup(g, U), optic, 0.115, -0.06);
    U.magAt = [0, -0.17, -0.08]; U.muzzle = -0.76; U.left = [0, 0, -0.27]; U.right = [0, -0.078, 0.082]; U.eject = [0.04, 0.03, -0.05];
  } else if (id === 'sniper') {
    P(g, [[-0.36, 0.0], [-0.36, 0.046], [0.06, 0.046], [0.1, 0.038], [0.38, 0.046], [0.4, 0.032], [0.4, -0.085], [0.37, -0.095], [0.25, -0.042], [0.16, -0.034],
      [0.125, -0.135], [0.085, -0.135], [0.052, -0.022], [-0.06, -0.022], [-0.36, 0.0]], 0.056, MAT.od,
    { holes: [[[0.095, -0.03], [0.14, -0.03], [0.115, -0.11], [0.098, -0.11]]], bevel: 0.006, round: 0.019 });
    B(g, 0.032, 0.024, 0.12, 0, 0.06, 0.29, MAT.od, 0.008);                                                                              // cheek piece
    B(g, 0.054, 0.15, 0.016, 0, -0.022, 0.405, MAT.rubber, 0.005);
    C(g, 0.022, 0.2, 0, 0.048, -0.01, MAT.gunmetal, 20);                                                                                // receiver
    C(g, 0.0135, 0.5, 0, 0.048, -0.36, MAT.steel, 16);
    for (let k = 0; k < 6; k++) B(g, 0.003, 0.004, 0.28, 0, 0.048 + 0.0125 * (k % 2 ? 1 : -1), -0.3, MAT.rubber, 0);                // flutes
    muzzleBrake(g, 0.048, -0.64, 0.019, 0.07);
    const mag = new THREE.Group(); mag.name = 'mag'; g.add(mag); U.mag = mag; mag.name = 'mag'; B(mag, 0.03, 0.05, 0.07, 0, -0.04, -0.03, MAT.polymer, 0.004);                                                                        // box mag
    B(g, 0.016, 0.014, 0.012, 0, -0.03, 0.0, MAT.steel, 0.002);
    triggerGroup(g, 0.02, -0.022); if (!LOW) { for (const z of [-0.08, 0.075]) pin(g, 0.012, z, 0.028, 0.005); for (let k = 0; k < 4; k++) B(g, 0.0575, 0.009, 0.026, 0, 0.027, -0.165 - k * 0.046, MAT.rubber, 0.003); B(g, 0.004, 0.018, 0.075, 0.0205, 0.055, -0.01, MAT.rubber, 0.002); rail(g, 0.066, -0.1, 0.08, 0.02); B(g, 0.0575, 0.004, 0.09, 0, -0.012, 0.18, MAT.rubber, 0.001); disc(g, 0, -0.03, 0.33, 0.007, 0.0575, MAT.steel); B(g, 0.008, 0.012, 0.016, 0.018, 0.064, 0.088, MAT.steel, 0.002); }
    const bolt = new THREE.Group(); bolt.position.set(0.024, 0.048, 0.06);
    C(bolt, 0.004, 0.05, 0.022, -0.012, 0, MAT.bright, 8).rotation.set(0.6, 0, Math.PI / 2);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 10), MAT.gunmetal); knob.position.set(0.045, -0.026, 0); bolt.add(knob);
    g.add(bolt); U.bolt = bolt; bolt.name = 'bolt';
    sight = mountOptic(opticGroup(g, U), optic, 0.07, -0.02);
    U.magAt = [0, -0.08, -0.03]; U.muzzle = -0.68; U.left = [0, 0, -0.2]; U.right = [0, -0.075, 0.105]; U.eject = [0.03, 0.05, 0.02];
  } else {
    // pistol (striker-fired, polymer frame)
    U.isPistol = true;
    P(g, [[0.035, 0.012], [-0.122, 0.012], [-0.122, -0.008], [0.035, -0.008]], 0.026, MAT.polymer, { bevel: 0.003 });
    P(g, [[-0.045, -0.008], [-0.045, -0.032], [0.01, -0.038], [0.022, -0.008]], 0.012, MAT.polymer, { holes: [[[-0.038, -0.012], [-0.038, -0.027], [0.006, -0.031], [0.014, -0.012]]], bevel: 0.0015 });
    P(g, [[0.0, -0.008], [-0.006, -0.026], [0.0, -0.028], [0.005, -0.01]], 0.006, MAT.polymer, { bevel: 0.0008 });
    P(g, [[0.012, -0.008], [0.042, -0.008], [0.072, -0.11], [0.066, -0.124], [0.03, -0.124], [0.01, -0.03]], 0.03, MAT.polymer, { bevel: 0.005 });
    B(g, 0.031, 0.012, 0.042, 0, -0.127, 0.049, MAT.polymer, 0.003, -0.28);
    const slide = new THREE.Group();
    P(slide, [[0.042, 0.012], [0.042, 0.04], [0.034, 0.046], [-0.128, 0.046], [-0.135, 0.039], [-0.135, 0.012]], 0.028, MAT.gunmetal, { bevel: 0.002, round: 0.005 });
    for (let k = 0; k < 7; k++) B(slide, 0.0295, 0.022, 0.0025, 0, 0.03, 0.03 - k * 0.006, MAT.rubber, 0);
    B(slide, 0.003, 0.012, 0.03, 0.0142, 0.035, -0.04, MAT.rubber, 0);
    C(slide, 0.006, 0.012, 0, 0.03, -0.136, MAT.steel, 10);
    g.add(slide); U.slide = slide; slide.name = 'slide';
    sight = iron(-0.123, 0.046, 0.035, 0.046, 0.0065);
    U.muzzle = -0.145; U.left = [-0.014, -0.07, 0.035]; U.right = [0, -0.062, 0.035]; U.eject = [0.025, 0.04, -0.045];
  }
  if (!sight) sight = { axisY: 0.08, eyeZ: 0.05, eyeR: 0.015, magnified: false };
  Object.assign(U, sight);
  g.userData = U;
  return g;
}

// ───────────────────────── merge each group into one mesh
const lin = new THREE.Color(), _m = new THREE.Matrix4();
function mergeGroup(g, mat, fine) {
  const list = g.children.filter((c) => c.isMesh), inv = new THREE.Matrix4();
  const parts = list.map((m) => { m.updateMatrix(); const q = m.geometry.index ? m.geometry : null, geo = q || m.geometry; return { geo, m: _m.copy(m.matrix).clone(), mat: m.material }; });
  let nv = 0, ni = 0; for (const p of parts) { nv += p.geo.attributes.position.count; ni += p.geo.index ? p.geo.index.count : p.geo.attributes.position.count; }
  const P = new Float32Array(nv * 3), N = new Int8Array(nv * 3), T = new Uint8Array(nv * 4), R = new Uint8Array(nv * 2), I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), Q = fine && new Float32Array(nv * 3), nm = new THREE.Matrix3(); let o = 0, q = 0;
  for (const { geo, m, mat: f } of parts) {
    const p = geo.attributes.position, n = geo.attributes.normal; nm.getNormalMatrix(m); lin.set(f.c); const c = [lin.r, lin.g, lin.b].map((x) => Math.sqrt(x) * 255);
    const X = p.array, Y = n.array, e = m.elements, r = nm.elements, w = g.matrixWorld.elements, ky = f.k + (f.p && !g.userData.plain ? 8 : 0), mt = f.m * 255, rg = f.r * 255, k0 = Y instanceof Int8Array ? 1 / 127 : 1;      // plain numbers: this runs for tens of thousands of points
    for (let i = 0, a = 0, b = o * 3, t = o * 4, u = o * 2; i < p.count; i++, a += 3, b += 3, t += 4, u += 2) {
      const x = X[a], y = X[a + 1], z = X[a + 2], px = P[b] = e[0] * x + e[4] * y + e[8] * z + e[12], py = P[b + 1] = e[1] * x + e[5] * y + e[9] * z + e[13], pz = P[b + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      if (Q) { Q[b] = w[0] * px + w[4] * py + w[8] * pz + w[12]; Q[b + 1] = w[1] * px + w[5] * py + w[9] * pz + w[13]; Q[b + 2] = w[2] * px + w[6] * py + w[10] * pz + w[14]; }
      const nx = Y[a] * k0, ny = Y[a + 1] * k0, nz = Y[a + 2] * k0, qx = r[0] * nx + r[3] * ny + r[6] * nz, qy = r[1] * nx + r[4] * ny + r[7] * nz, qz = r[2] * nx + r[5] * ny + r[8] * nz, l = 127 / (Math.sqrt(qx * qx + qy * qy + qz * qz) || 1); N[b] = qx * l; N[b + 1] = qy * l; N[b + 2] = qz * l;
      T[t] = c[0]; T[t + 1] = c[1]; T[t + 2] = c[2]; T[t + 3] = ky; R[u] = mt; R[u + 1] = rg;
    }
    if (geo.index) for (let i = 0, J = geo.index.array; i < J.length; i++) I[q++] = o + J[i]; else for (let i = 0; i < p.count; i++) I[q++] = o + i;
    o += p.count;
  }
  for (const m of list) g.remove(m); if (!nv) return; void inv;
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.BufferAttribute(N, 3, true)); G.setAttribute('tint', new THREE.BufferAttribute(T, 4, true)); G.setAttribute('mr', new THREE.BufferAttribute(R, 2, true)); G.setIndex(new THREE.BufferAttribute(I, 1)); G.computeBoundingSphere();
  if (fine) { fine.push({ P: Q.slice(), I }); for (let i = 0; i < Q.length; i += 3) Q[i] += 10; G.setAttribute('rest', new THREE.BufferAttribute(Q, 3)); }      // where the point is on the whole gun; + 10 marks it as a gun
  const mesh = new THREE.Mesh(G, mat); mesh.userData.shared = true; g.add(mesh);
}
export function mergeModel(root, mat = gunMat, joints = false) { const gs = [], fine = joints ? [] : null; root.traverse((o) => { if (!o.isMesh) gs.push(o); }); root.updateMatrixWorld(true); gs.forEach((g) => mergeGroup(g, mat, fine)); if (fine) root.userData.joints = occlusion(fine); return root; }

const cache = new Map();
export const PARTS = ['mag', 'pump', 'bolt', 'slide', 'cyl', 'pin', 'lever', 'led'];
// low: cheap version for other players and tables; otherwise the first-person version
export function gunMesh(id, opticId, low = false, skin = null) {
  const optic = low ? null : opticId, key = id + '|' + (optic || '') + '|' + low;
  if (!cache.has(key)) { const m = mergeModel(buildGun(id, optic, { low }), low ? gunMat : vmGunMat, !low); cache.set(key, [m, m.userData]); m.userData = {}; }      // clone() would serialise userData
  const [src, info] = cache.get(key), g = src.clone(), U = { ...info }; for (const k of PARTS) if (U[k]) U[k] = g.getObjectByName(k); if (skin && !info.item) { const m = skinMat(skin, !low); g.traverse((o) => { if (o.isMesh) o.material = m; }); } g.userData = U; return g;
}
// full detail, but lit as part of the world: thrown grenades and the planted device
const world = new Map();
export function worldMesh(id) { if (!world.has(id)) { const m = mergeModel(buildGun(id, null), gunMat); m.userData = {}; world.set(id, m); } const g = world.get(id).clone(); g.traverse((o) => { if (o.isMesh) o.layers.enable(4); }); return g; }
export { B as addBox, C as addCyl, P as addProfile };
