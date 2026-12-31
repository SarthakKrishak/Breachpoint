// Builds everything static for a map: ground, structures, scenery, sky, surroundings, arena tables.
import * as THREE from 'three';
import { G, LIGHT_GLSL, VERT_GLSL, worldMat, freeMat, propMat } from './core.js';
import { Geo } from './geo.js';
import { Dresser } from './props.js';
import { LOOK, SURF } from './surfaces.js';
import { letterTexture, labelSprite } from './sprites.js';
import { gunMesh } from './guns.js';
import { TABLE, tableSlots } from '/shared/arena.js';
import { WEAPONS } from '/shared/constants.js';
import { edgeWall, crane, beyond } from './port.js';
import { facade, lift, officeWall } from './facades.js';
import { FLOORS } from './floors.js';

const CH = 24, rng = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
export const mapSurfaces = (map) => [...new Set([...Object.keys(SURF)])].filter((k) => map.theme === 'office' ? !/sand|mud|palm|brick|asphalt|rock|leaf/.test(k) : map.theme === 'night' ? !/sandstone|mud|palm|plaster|leaf|laminate|carpet/.test(k) : map.theme === 'port' ? !/sand|stone|mud|palm|plaster|leaf|laminate|carpet|brick|rock|sofa|partition/.test(k) : !/brick|asphalt|laminate|carpet/.test(k)).concat(map.theme === 'night' ? ['mud'] : map.theme === 'office' ? ['mud', 'sandstone'] : map.theme === 'port' ? [] : ['sofa']);

export function skyMesh(tex, look) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(450, 32, 16), new THREE.ShaderMaterial({
    uniforms: { ...G, tex: { value: tex }, rot: { value: look.rot }, mul: { value: look.skyMul * (look.skyGain || 1) }, hz: { value: look.sky === 'city' ? 0 : 1 } }, side: THREE.BackSide, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; gl_Position.z *= .99999; }',
    fragmentShader: `${LIGHT_GLSL} varying vec3 vD; uniform sampler2D tex; uniform float rot, mul, hz;
float hash(vec2 p) { p = fract(p * vec2(.1031, .1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
// the city seen from a high floor: the skyline half of the panorama, mirrored once, above streets and lit windows far below
vec3 city(vec3 d) {
  float el = asin(clamp(d.y, -1., 1.)), base = -.07, u = abs(fract(atan(d.z, d.x) * .15915494 + rot) * 2. - 1.);
  vec3 far = textureLod(tex, vec2(mix(.352, .805, u), .4935 - max(el - base, 0.) * .31830989), 0.).rgb;
  vec2 p = d.xz / max(-d.y, .02) * 75., w = fwidth(p); float f = max(w.x, w.y), k = 1. - smoothstep(1.2, 4., f), s = 1. - smoothstep(60., 220., length(w) * 12.);
  vec2 b = 36. - abs(fract(p / 72.) - .5) * 72., q = floor(p / 4.5), o = abs(fract(p / 4.5) - .5); float e = min(b.x, b.y), block = hash(floor(p / 72.) + 7.), street = smoothstep(7. + f, 3., e), h = hash(q);
  vec3 g = vec3(.012, .014, .024) + street * vec3(.16, .085, .03) * mix(.5, 1., s) + (1. - street) * mix(.035, step(.8, h) * step(max(o.x, o.y), .3), k) * mix(vec3(.75, .5, .24), vec3(.4, .55, .8), step(.72, block)) * (.25 + .5 * block);
  vec3 haze = vec3(.075, .06, .1); g = mix(g, haze, smoothstep(-.42, base, el) * .85);
  return mix(g, far, smoothstep(base - .004, base + .006, el));
}
void main() { vec3 d = normalize(vD); vec3 c = hz < .5 ? city(d) : textureLod(tex, vec2(atan(d.z, d.x) * .15915494 + .5 + rot, acos(clamp(d.y, -1., 1.)) * .31830989), 0.).rgb; c = c * mul * (1. + 1.4 * c * c); float s = max(dot(d, uSunDir), 0.); c += uSunCol * (pow(s, 900.) * 6. + pow(s, 24.) * .05); c = mix(uFog.rgb, c, hz > 0. ? smoothstep(-.02, .16, d.y) : 1.); if (uSmokeN > 0) { vec4 q = smoke(cameraPosition + d * 120.); c = c * q.a + q.rgb; } gl_FragColor = vec4(c, 1.); }`,
  }));
  m.frustumCulled = false; m.renderOrder = 5; return m;
}

const solid = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
export async function buildMap(map, world, mode) {
  const group = new THREE.Group(), chunks = new Map(), look = LOOK[map.id], office = map.theme === 'office', night = map.theme === 'night', port = map.theme === 'port', steel = night || port, [x0, z0, x1, z1] = map.bounds, R = rng(4711);
  const geoAt = (x, z) => { const k = Math.floor(x / CH) + ',' + Math.floor(z / CH); if (!chunks.has(k)) chunks.set(k, { w: new Geo(), f: new Geo() }); return chunks.get(k); };
  const at = (b) => geoAt((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2), D = new Dresser(geoAt); D.office = office;

  // ── ground, split into its surfaces
  let rects = [[x0, z0, x1, z1, look.floor]];
  for (const f of FLOORS[map.id] || []) { const out = []; for (const r of rects) { const a = Math.max(r[0], f[0]), b = Math.max(r[1], f[1]), c = Math.min(r[2], f[2]), d = Math.min(r[3], f[3]); if (a >= c || b >= d) { out.push(r); continue; } if (r[1] < b) out.push([r[0], r[1], r[2], b, r[4]]); if (d < r[3]) out.push([r[0], d, r[2], r[3], r[4]]); if (r[0] < a) out.push([r[0], b, a, d, r[4]]); if (c < r[2]) out.push([c, b, r[2], d, r[4]]); } out.push(f); rects = out; }
  for (const [a, b, c, d, m] of rects) for (let x = a; x < c;) { const X = Math.min(c, (Math.floor(x / CH) + 1) * CH); for (let z = b; z < d;) { const Z = Math.min(d, (Math.floor(z / CH) + 1) * CH); geoAt((x + X) / 2, (z + Z) / 2).w.box(x, -0.1, z, X, 0, Z, m, 'xXYzZ'); z = Z; } x = X; }

  // ── solid boxes
  for (const b of world.boxes) {
    if (b.kind !== 'solid') continue;
    const [a, y0, c] = b.min, [A, Y, C] = b.max, g = at(b).w, edge = a < x0 || A > x1 || c < z0 || C > z1;
    if (office && edge && b.mat === 'concrete_wall' && Y > 3) { windows(b, g); continue; }
    if (port && edge) { edgeWall(b, map.bounds, geoAt); continue; }
    if (!b.block && D.dress(b)) continue;
    const m = SURF[b.mat] ? b.mat : 'concrete';
    // long pieces are cut at chunk borders so they cull well
    const nx = Math.max(1, Math.ceil((A - a) / 30)), nz = Math.max(1, Math.ceil((C - c) / 30));
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) { const p = a + (A - a) * i / nx, P = a + (A - a) * (i + 1) / nx, q = c + (C - c) * k / nz, Q = c + (C - c) * (k + 1) / nz; geoAt((p + P) / 2, (q + Q) / 2).w.box(p, y0, q, P, Y, Q, m, (y0 < 0.01 ? 'Y' : '') + (i ? 'X' : '') + (i < nx - 1 ? 'x' : '') + (k ? 'Z' : '') + (k < nz - 1 ? 'z' : '')); }
    if (!b.block) trims(b, g, edge);
    if (office && b.mat === 'concrete_wall' && y0 < 0.1 && Y > 3) officeWall(b, geoAt, (X, p) => X && map.decor.some((d) => d.type === 'lift' && Math.abs(d.z - p) < 0.1));
  }
  function trims(b, g, edge) {
    const [a, y0, c] = b.min, [A, Y, C] = b.max, w = A - a, d = C - c, X = w > d, e = 0.05;
    if (/^roof/.test(b.mat)) { const m = steel ? 'metal_dark' : 'sandstone', p = 0.45; for (const [p0, q0, p1, q1] of [[a, c, A, c + 0.22], [a, C - 0.22, A, C], [a, c, a + 0.22, C], [A - 0.22, c, A, C]]) g.box(p0, Y, q0, p1, Y + p, q1, m, 'Y');
      const n = Math.floor(w / 4); for (let i = 1; i < n; i++) { const x = a + w * i / n; if (steel) { g.box(x - 0.09, y0 - 0.32, c + 0.4, x + 0.09, y0, C - 0.4, 'metal_dark', 'y'); g.box(x - 0.16, y0 - 0.34, c + 0.4, x + 0.16, y0 - 0.32, C - 0.4, 'metal_dark'); } else g.box(x - 0.1, y0 - 0.2, c + 0.3, x + 0.1, y0, C - 0.3, 'wood', 'y'); }
      const u = R; for (let i = 0; i < 4; i++) { const x = a + 3 + u() * (w - 6), z = c + 3 + u() * (d - 6); if (steel) { g.box(x, Y, z, x + 1.8, Y + 1.1, z + 1.3, 'metal', 'Y'); g.box(x + 0.2, Y + 1.1, z + 0.2, x + 1.6, Y + 1.16, z + 1.1, 'black', 'Y'); } else g.box(x, Y, z, x + 1.2, Y + 0.7, z + 1.2, 'sandstone', 'Y'); } return; }
    if (edge && !office) { const n = Math.floor((X ? w : d) / 6), t = 0.18, m = night ? 'brick' : 'sandstone'; for (let i = 0; i <= n; i++) { const p = X ? Math.max(x0, Math.min(x1 - 0.6, a + w * i / n - 0.3)) : Math.max(z0, Math.min(z1 - 0.6, c + d * i / n - 0.3)); if (X) { const z = c < z0 ? C : c; geoAt(p, z).w.box(p, 2.4, z - t, p + 0.6, Y + 0.3, z + t, m); } else { const x = a < x0 ? A : a; geoAt(x, p).w.box(x - t, 2.4, p, x + t, Y + 0.3, p + 0.6, m); } } g.box(a - 0.08, Y, c - 0.08, A + 0.08, Y + 0.18, C + 0.08, night ? 'concrete' : 'stone'); return; }
    if (b.mat === 'mud' && Y > 2) g.box(a - 0.04, Y - 0.02, c - 0.04, A + 0.04, Y + 0.1, C + 0.04, 'sandstone', 'Y');
    if ((b.mat === 'brick' || b.mat === 'sandstone' || b.mat === 'shed') && y0 < 0.1 && Y > 3) { const m = b.mat === 'sandstone' ? 'stone' : 'concrete', h = 0.42; g.box(a - (X ? 0 : e), 0, c - (X ? e : 0), A + (X ? 0 : e), h, C + (X ? e : 0), m, 'Y'); }
  }
  function windows(b, g0) {
    const [a, , c] = b.min, [A, Y, C] = b.max, X = A - a > C - c, L = X ? A - a : C - c, s0 = X ? a : c, I = X ? (c < z0 ? C : c) : (a < x0 ? A : a), out = X ? (c < z0 ? -1 : 1) : (a < x0 ? -1 : 1), t = 0.35;
    const bx = (u0, y, u1, y1, d0, d1, m, sk = '') => { const p = I + out * d0, q = I + out * d1, lo = Math.min(p, q), hi = Math.max(p, q); const g = X ? geoAt((u0 + u1) / 2, I).w : geoAt(I, (u0 + u1) / 2).w; X ? g.box(u0, y, lo, u1, y1, hi, m, sk) : g.box(lo, y, u0, hi, y1, u1, m, sk); };
    const n = Math.round(L / 4); for (let i = 0; i < n; i++) { const u = s0 + L * i / n, v = s0 + L * (i + 1) / n; bx(u, 0, v, 0.8, 0, t, 'concrete_wall'); bx(u, 2.7, v, Y, 0, t, 'concrete_wall'); bx(u, 0.8, u + 0.22, 2.7, 0, t, 'concrete_wall'); bx(v - 0.03, 0.8, v, 2.7, 0.02, 0.1, 'metal_dark'); bx((u + v) / 2 + 0.08, 0.8, (u + v) / 2 + 0.13, 2.7, 0.08, 0.16, 'metal_dark'); bx(u, 0.78, v, 0.83, -0.12, 0.2, 'white'); bx(u, 0.83, v, 0.88, 0.08, 0.16, 'metal_dark'); bx(u, 2.62, v, 2.7, 0.08, 0.16, 'metal_dark'); bx(u + 0.3, 0.12, v - 0.1, 0.6, -0.09, 0, 'metal', 'y'); }
    void g0;
  }

  // ── door frames
  const solids = world.boxes.filter((q) => q.kind === 'solid'); for (const b of [...solids, ...world.walls]) {
    if (!(b.min[1] > 1.8 && b.min[1] < 2.9 && b.max[1] - b.min[1] < 2.2 && b.max[1] - b.min[1] > 0.2)) continue;
    const g = at(b).w, X = b.max[0] - b.min[0] > b.max[2] - b.min[2], y = b.min[1], w = 0.075, m = office ? 'metal' : steel ? 'metal_dark' : 'wood', e = 0.035, a0 = X ? b.min[0] : b.min[2], a1 = X ? b.max[0] : b.max[2], c0 = (X ? b.min[2] : b.min[0]) - e, c1 = (X ? b.max[2] : b.max[0]) + e, bx = (p, y0, q, Y) => X ? g.box(p, y0, c0, q, Y, c1, m, 'Y') : g.box(c0, y0, p, c1, Y, q, m, 'Y');
    const px = (b.min[0] + b.max[0]) / 2, pz = (b.min[2] + b.max[2]) / 2, sill = solids.find((s) => s.min[1] < 0.1 && s.max[1] > 0.5 && s.max[1] < 1.6 && px > s.min[0] && px < s.max[0] && pz > s.min[2] && pz < s.max[2] && Math.abs((X ? s.max[0] - s.min[0] : s.max[2] - s.min[2]) - (a1 - a0)) < 0.05), q0 = sill ? sill.max[1] : 0;
    bx(a0, q0, a0 + w, y); bx(a1 - w, q0, a1, y); bx(a0 + w, y - w, a1 - w, y); if (sill) { const o = 0.06; X ? g.box(a0 - o, q0 - 0.06, c0 - o, a1 + o, q0 + 0.03, c1 + o, steel ? 'concrete' : 'stone') : g.box(c0 - o, q0 - 0.06, a0 - o, c1 + o, q0 + 0.03, a1 + o, steel ? 'concrete' : 'stone'); continue; } g.box(X ? a0 : c0 + e, 0, X ? c0 + e : a0, X ? a1 : c1 - e, 0.012, X ? c1 - e : a1, 'metal_dark', 'Y');
  }

  // ── lamps, palms
  const halos = [];
  for (const d of map.decor) {
    const g = geoAt(d.x || 0, d.z || 0);
    if (d.type === 'lampHead') { const cool = (d.color & 255) > 200; g.w.box(d.x - 0.28, d.y - 0.02, d.z - 0.17, d.x + 0.28, d.y + 0.1, d.z + 0.17, 'metal_dark'); g.w.box(d.x - 0.22, d.y - 0.05, d.z - 0.12, d.x + 0.22, d.y - 0.02, d.z + 0.12, cool ? 'glow_cool' : 'glow_warm'); halos.push([d.x, d.y - 0.1, d.z, 3.4, cool ? [0.35, 0.55, 1] : [1, 0.55, 0.2]]); }
    if (d.type === 'hangLight') { D.scan('hanging_industrial_lamp', d.x, d.y - 0.62, d.z, 0, 0.94, 0); halos.push([d.x, d.y - 0.54, d.z, 1.9, [1, 0.72, 0.4]]); }
    if (d.type === 'ceilLight') { g.w.box(d.x - 0.62, d.y - 0.03, d.z - 0.32, d.x + 0.62, d.y, d.z + 0.32, 'white', 'y'); g.w.box(d.x - 0.57, d.y - 0.034, d.z - 0.27, d.x + 0.57, d.y - 0.03, d.z + 0.27, 'glow_cool', 'xXyzZ'); }
    if (d.type === 'crane') crane(d, geoAt);
    if (d.type === 'block') facade(d, map.theme, map.bounds, geoAt);
    if (d.type === 'lift') lift(d, geoAt);
    if (d.type === 'palm') { const f = g.f; for (let i = 0; i < 15; i++) { const a = i * 2.4, L = 2.5 + R() * 0.8, up = 0.95 - (i % 3) * 0.5, n = 6; let p = [0, 0]; const P = [p]; for (let k = 1; k <= n; k++) { const s = up - k * 0.33; p = [p[0] + Math.cos(s) * L / n, p[1] + Math.sin(s) * L / n]; P.push(p); } const ca = Math.cos(a), sa = Math.sin(a), W = (k) => 0.42 * Math.sin(Math.PI * Math.min(1, (k + 0.6) / (n + 0.7))) ; for (let k = 0; k < n; k++) for (const s of [-1, 1]) { const q = (j, e) => { const w = W(j) * e * s; return [d.x + ca * P[j][0] - sa * w, d.y + P[j][1] - e * 0.16, d.z + sa * P[j][0] + ca * w]; }, A = q(k, 0), B = q(k + 1, 0), C2 = q(k + 1, 1), D2 = q(k, 1), nn = [0, 1, 0], uv = [[0, k], [0, k + 1], [0.4, k + 1], [0.4, k]], sh = 0.7 + R() * 0.35; f.quad([A, B, C2, D2], nn, uv, 'leaf', sh); f.quad([D2, C2, B, A], [0, -0.6, 0], uv, 'leaf', sh * 0.7); } } }
  }

  // ── arena tables
  const labels = [];
  if (mode === 'arena') for (const side of ['atk', 'def']) { const t = map.arena[side], { w: g } = geoAt(t.x, t.z), L = TABLE.length / 2, W = TABLE.depth / 2, H = TABLE.height; g.cham(t.x - L, H - 0.06, t.z - W, t.x + L, H, t.z + W, 0.01, 'table'); for (const a of [-1, 1]) for (const b of [-1, 1]) g.box(t.x + a * (L - 0.1) - 0.04, 0, t.z + b * (W - 0.1) - 0.04, t.x + a * (L - 0.1) + 0.04, H - 0.06, t.z + b * (W - 0.1) + 0.04, 'metal_dark'); g.box(t.x - L + 0.1, 0.22, t.z - W + 0.1, t.x + L - 0.1, 0.25, t.z + W - 0.1, 'metal_dark'); g.box(t.x - L + 0.06, H - 0.16, t.z - W + 0.06, t.x + L - 0.06, H - 0.06, t.z + W - 0.06, 'wood'); for (let i = 0; i < 7; i++) D.scan('ammo_box', t.x - L + 0.4 + i * 0.7, 0.25, t.z, 0, 0.24, 0, i % 2, 0.2); }
  if (mode === 'arena') for (const s of tableSlots(map)) { const g = gunMesh(s.weapon, null, true); g.rotation.set(0, s.face < 0 ? Math.PI : 0, Math.PI / 2, 'YXZ'); g.position.set(s.x, s.y + 0.01, s.z); g.traverse((o) => { o.userData.shared = true; if (o.isMesh) o.layers.enable(2); }); group.add(g); const l = labelSprite(WEAPONS[s.weapon].name, '#ffd08a', 0.09); l.position.set(s.x, s.y + 0.36, s.z); group.add(l); labels.push({ slot: s, l }); }

  // ── site markings
  if (mode !== 'arena') for (const [k, s] of Object.entries(map.sites)) {
    const cx = (s.min[0] + s.max[0]) / 2, cz = (s.min[1] + s.max[1]) / 2, z = Math.min(3, Math.min(s.max[0] - s.min[0], s.max[1] - s.min[1]) * 0.6), m = new THREE.Mesh(new THREE.PlaneGeometry(z, z).rotateX(-Math.PI / 2), propMat({ d: letterTexture(k) }, { decal: false, paint: true, metal: 0, rough: 0.9 })); m.position.set(cx, 0.012, cz); m.renderOrder = 1; group.add(m);
    const { f } = geoAt(cx, cz), q = 0.045, y = 0.012; for (const [a, b, c, d] of [[s.min[0], s.min[1], s.max[0], s.min[1] + q * 2], [s.min[0], s.max[1] - q * 2, s.max[0], s.max[1]], [s.min[0], s.min[1], s.min[0] + q * 2, s.max[1]], [s.max[0] - q * 2, s.min[1], s.max[0], s.max[1]]]) f.quad([[a, y, d], [c, y, d], [c, y, b], [a, y, b]], [0, 1, 0], [[a, d], [c, d], [c, b], [a, b]], 'glow_warm', 0.22);
  }

  // ── beyond the map
  const far = new Geo(), pad = 160;
  if (!office) { const m = look.floor; for (const [a, b, c, d] of [[x0 - pad, z0 - pad, x1 + pad, z0], [x0 - pad, z1, x1 + pad, z1 + pad], [x0 - pad, z0, x0, z1], [x1, z0, x1 + pad, z1]]) far.box(a, -0.1, b, c, 0, d, m, 'xXYzZ'); }
  if (night) for (let i = 0; i < 64; i++) {
    const side = i % 4, u = R(), w = 9 + R() * 13, h = 11 + R() * 30, d = 9 + R() * 10, off = 7 + R() * 26, x = side < 2 ? x0 - 20 + u * (x1 - x0 + 40) : side === 2 ? x0 - off - w / 2 : x1 + off + w / 2, z = side === 0 ? z0 - off - d / 2 : side === 1 ? z1 + off + d / 2 : z0 - 10 + u * (z1 - z0 + 20), a = x - w / 2, b = z - d / 2; far.shade = 0.5 + R() * 0.5; far.box(a, 0, b, a + w, h, b + d, R() > 0.5 ? 'facade' : 'brick_dark', 'Y'); far.shade = 1; far.box(a - 0.2, h, b - 0.2, a + w + 0.2, h + 0.5, b + d + 0.2, 'concrete', 'Y');
    const rows = Math.floor((h - 7) / 3.1), S = side < 2 ? w : d, cols = Math.floor(S / 2.4); for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) { const lit = R(), y = 7 + r * 3.1, s = (S - cols * 2.4) / 2 + k * 2.4 + 0.6, m = lit > 0.8 ? 'glow_win' : 'glass_dark'; far.shade = lit > 0.8 ? 0.4 + R() * 0.6 : 1; if (side === 0) far.box(a + s, y, b + d, a + s + 1.2, y + 1.5, b + d + 0.05, m, 'ZxXyY'); else if (side === 1) far.box(a + s, y, b - 0.05, a + s + 1.2, y + 1.5, b, m, 'zxXyY'); else if (side === 2) far.box(a + w, y, b + s, a + w + 0.05, y + 1.5, b + s + 1.2, m, 'XzZyY'); else far.box(a - 0.05, y, b + s, a, y + 1.5, b + s + 1.2, m, 'xzZyY'); far.shade = 1; }
  }
  if (port) beyond(far, R, map.bounds);
  const farF = new Geo();
  if (map.theme === 'desert') {                                         // dunes and houses on all four sides, never inside the walls
    const around = (rx, rz, off, i) => { const u = R() * 1.3 - 0.15, s = i % 4; return s < 2 ? [x0 + (x1 - x0) * u, s ? z1 + rz + off : z0 - rz - off] : [s === 2 ? x0 - rx - off : x1 + rx + off, z0 + (z1 - z0) * u]; };
    for (let i = 0; i < 34; i++) { const rx = 16 + R() * 26, rz = 10 + R() * 18, h = 2.5 + R() * 6, N = 12, M = 6, id = [], [cx, cz] = around(rx, rz, 1 + R() * 70, i); for (let m = 0; m <= M; m++) for (let n = 0; n <= N; n++) { const a = n / N * 6.2832, r = m / M, y = (0.5 + 0.5 * Math.cos(r * Math.PI)) * h - 0.05, s = 0.5 * Math.PI * Math.sin(r * Math.PI) * h; id.push(farF.v(cx + Math.cos(a) * rx * r, y, cz + Math.sin(a) * rz * r, Math.cos(a) * s / rx, 1, Math.sin(a) * s / rz, (cx + Math.cos(a) * rx * r) / 4, (cz + Math.sin(a) * rz * r) / 4, 'sand')); } for (let m = 0; m < M; m++) for (let n = 0; n < N; n++) { const a = m * (N + 1) + n, b = a + N + 1; farF.i.push(a, a + 1, b + 1, a, b + 1, b); } }
    for (let i = 0; i < 30; i++) { const w = 5 + R() * 8, d = 5 + R() * 8, h = 6 + R() * 8, [x, z] = around(w / 2, d / 2, 4 + R() * 34, i); far.shade = 0.8 + R() * 0.2; far.box(x - w / 2, 0, z - d / 2, x + w / 2, h, z + d / 2, R() > 0.5 ? 'plaster' : 'mud', 'Y'); far.shade = 1; for (let k = 0; k < 5; k++) { const u = x - w / 2 + 0.6 + R() * (w - 1.8); far.box(u, h - 2.2, z - d / 2 - 0.05, u + 0.8, h - 1, z + d / 2 + 0.05, 'black', 'xXyY'); } }
  }

  const add = (g, m, cast) => { if (g.empty) return; const o = new THREE.Mesh(g.build(), m); o.matrixAutoUpdate = false; if (cast) o.layers.enable(2); group.add(o); };
  for (const { w, f } of chunks.values()) { add(w, worldMat, true); add(f, freeMat, true); } add(far, worldMat, false); add(farF, freeMat, false);
  // The big faces of the map once more, only for the depth buffer and before everything else: what stands behind a wall is then not lit first and painted
  // over afterwards. One draw call, and it saves the graphics chip up to a sixth of a picture.
  { const p = [], i = [], E = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); for (const { w } of chunks.values()) { const at = new Map(), P = (k) => [w.p[k * 3], w.p[k * 3 + 1], w.p[k * 3 + 2]], put = (k) => { if (!at.has(k)) { at.set(k, p.length / 3); p.push(...P(k)); } return at.get(k); }; for (let t = 0; t < w.i.length; t += 3) { const [a, b, c] = [w.i[t], w.i[t + 1], w.i[t + 2]], A = P(a), B = P(b), C = P(c); if (Math.min(E(A, B), E(B, C), E(C, A)) > 0.35) i.push(put(a), put(b), put(c)); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(i); const m = new THREE.Mesh(g, solid); m.matrixAutoUpdate = false; m.frustumCulled = false; m.renderOrder = -1; m.userData.solid = true; group.add(m); }
  await D.build(group);

  if (halos.length) {                                                   // glow around lamps
    const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1); g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('aP', new THREE.InstancedBufferAttribute(new Float32Array(halos.flatMap((h) => h.slice(0, 4))), 4)); g.setAttribute('aC', new THREE.InstancedBufferAttribute(new Float32Array(halos.flatMap((h) => h[4])), 3)); g.instanceCount = halos.length;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: G, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, vertexShader: VERT_GLSL + 'attribute vec4 aP; attribute vec3 aC; varying vec2 q; varying vec3 c; void main() { q = position.xy * 2.; vec4 v = viewMatrix * vec4(aP.xyz, 1.); v.xyz += normalize(-v.xyz) * .3; c = uSmokeN > 0 ? aC * smoke(aP.xyz).a : aC; v.xy += position.xy * aP.w; gl_Position = projectionMatrix * v; }', fragmentShader: 'varying vec2 q; varying vec3 c; void main() { float r = 1. - length(q); if (r < 0.) discard; gl_FragColor = vec4(c * (pow(r, 4.) * .55 + pow(r, 20.) * 2.), 1.); }' })); m.frustumCulled = false; m.renderOrder = 4; group.add(m);
  }
  if (office) {                                                         // window glass: faint reflection only
    const g = new THREE.BufferGeometry(), P = [], q = (a, b) => { P.push(a[0], 0.85, a[1], b[0], 0.85, b[1], b[0], 2.65, b[1], a[0], 0.85, a[1], b[0], 2.65, b[1], a[0], 2.65, a[1]); }, e = 0.11; q([x0 - e, z0 - e], [x1 + e, z0 - e]); q([x1 + e, z0 - e], [x1 + e, z1 + e]); q([x1 + e, z1 + e], [x0 - e, z1 + e]); q([x0 - e, z1 + e], [x0 - e, z0 - e]); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: G, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, vertexShader: 'varying vec3 p; void main() { p = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }', fragmentShader: `${LIGHT_GLSL} varying vec3 p; void main() { vec3 V = normalize(cameraPosition - p), n = normalize(cross(dFdx(p), dFdy(p))); if (dot(n, V) < 0.) n = -n; float f = .03 + .6 * pow(1. - dot(n, V), 5.); gl_FragColor = vec4(envAt(reflect(-V, n), 2.) * f * .7 * (uSmokeN > 0 ? smoke(p).a : 1.), 1.); }` })); m.frustumCulled = false; m.renderOrder = 3; group.add(m);
  }
  return { group, labels };
}
