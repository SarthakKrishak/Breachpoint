// Effects. Everything here is simulated on the GPU from spawn parameters: a spawn writes one ring-buffer slot,
// after that the effect costs no CPU time and no uploads.
import * as THREE from 'three';
import { G, LIGHT_GLSL, VERT_GLSL, propMat } from './core.js';
import { decalAtlas, DECALS } from './sprites.js';

const inst = (n, geo, attrs) => {
  const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; g.attributes.position = geo.attributes.position; if (geo.attributes.normal) g.attributes.normal = geo.attributes.normal; g.instanceCount = n; g.a = {};
  for (const [k, s] of Object.entries(attrs)) { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * s).fill(k === 'aT' ? -1e4 : 0), s); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); g.a[k] = a; }
  return g;
};
class Ring {
  constructor(n, geo, attrs, mat, parent, order) { this.n = n; this.i = 0; this.lo = n; this.hi = -1; this.g = inst(n, geo, attrs); this.mesh = new THREE.Mesh(this.g, mat); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = order; parent.add(this.mesh); this.used = 0; }
  slot() { const i = this.i; this.i = (i + 1) % this.n; this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i); this.used = Math.max(this.used, i + 1); return i; }
  flush() { this.mesh.visible = this.used > 0; this.g.instanceCount = this.used; if (this.hi < 0) return; for (const a of Object.values(this.g.a)) { a.clearUpdateRanges(); a.addUpdateRange(this.lo * a.itemSize, (this.hi - this.lo + 1) * a.itemSize); a.needsUpdate = true; } this.lo = this.n; this.hi = -1; }
  clear() { this.g.a.aT.array.fill(-1e4); this.used = this.i = 0; this.lo = this.n; this.hi = -1; }
}
const R = Math.random, quad = new THREE.PlaneGeometry(1, 1), cube = new THREE.BoxGeometry(1, 1, 1), C = new THREE.Color();
const U = { ...G };

// billboards: kind 0 smoke, 1 spark, 2 muzzle star, 3 glow, 4 fireball, 5 shock wave (lies flat on the ground), 6 flame (stands on the ground)
const pMat = new THREE.ShaderMaterial({
  uniforms: U, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  vertexShader: `${VERT_GLSL}
attribute vec3 aP, aV; attribute vec4 aS, aC; attribute vec4 aT; varying vec2 vQ; varying vec4 vC; varying float vK, vA, vR, vT;
void main() {
  float t = uTime - aT.x, k = t / aT.y; vQ = position.xy * 2.; vK = aS.w; vR = aT.w;
  if (t < 0. || k >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float dr = aS.z, e = dr > 0. ? (1. - exp(-dr * t)) / dr : t; vec3 P = aP + aV * e; P.y += -.5 * aT.z * t * t; if (vK < 1.5 && vK > .5) P.y = max(P.y, .015);
  float size = mix(aS.x, aS.y, vK < .5 || vK > 3.5 ? 1. - (1. - k) * (1. - k) : k); vec4 v = viewMatrix * vec4(P, 1.); vec2 q = position.xy;
  if (vK > .5 && vK < 1.5) { vec3 vel = aV * exp(-dr * t); vel.y -= aT.z * t; vec2 d = (viewMatrix * vec4(vel, 0.)).xy; float l = length(d); vec2 a = l > .01 ? d / l : vec2(0., 1.); v.xy += a * q.y * (size + l * .018) + vec2(a.y, -a.x) * q.x * size; }
  else if (vK > 5.5) v.xy += (viewMatrix * vec4(0., (q.y + .5) * size * 1.45, 0., 0.)).xy + vec2(q.x * size * 1.5, 0.);
  else if (vK > 4.5) v = viewMatrix * vec4(P + vec3(q.x, 0., q.y) * size, 1.);
  else { float r = aT.w + (vK < .5 ? t * (aT.w - 3.) * .12 : 0.), c = cos(r), s = sin(r); v.xy += mat2(c, s, -s, c) * q * size; }
  vA = k; vC = aC; vT = uSmokeN > 0 ? smoke(P).a : 1.;
  if (vK < .5) { vec3 a = texture(uVolA, clamp((P + vec3(0., .2, 0.) - uVolMin) * uVolInv, 0., 1.)).rgb, L = a * a * uVolScale * 1.1 + uSunCol * .35 * sunShadow(P, vec3(0., 1., 0.)); vec3 fl = uFlashPos - P; vC.rgb *= L + uFlashCol * .3 / (dot(fl, fl) + .5); vC.a *= smoothstep(.1, .8, -v.z); }
  gl_Position = projectionMatrix * v;
}`,
  fragmentShader: `varying vec2 vQ; varying vec4 vC; varying float vK, vA, vR, vT;
float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
void main() {
  float r = length(vQ); if (r > 1. && vK != 1. && vK < 5.5) discard; vec3 c = vC.rgb; float a, add = 0.;
  if (vK < .5) { float f = n(vQ * 1.7 + vR * 9.) * .6 + n(vQ * 4.1 + vR * 17.) * .4; a = smoothstep(1., .1, r + (f - .5) * .9) * vC.a * (1. - vA) * smoothstep(0., .06, vA + .03); c *= .75 + f * .5; }
  else if (vK < 1.5) { a = (1. - abs(vQ.x)) * (1. - vA * vA) * vC.a; add = 1.; }
  else if (vK < 2.5) { float g = atan(vQ.y, vQ.x), s = pow(abs(cos(g * 2.5 + vR)), 6.) * .7 + .3; a = pow(max(0., 1. - r / s), 1.6) * vC.a + smoothstep(.45, 0., r) * vC.a; add = 1.; }
  else if (vK < 3.5) { a = pow(1. - r, 2.5) * vC.a * (1. - vA); add = 1.; }
  else if (vK > 5.5) {                                                   // several ragged tongues in one picture, torn upwards, low and dense at the ground
    float y = vQ.y * .5 + .5, x = vQ.x + (n(vec2(y * 2.6 - vA * 3.2, vR * 7.)) - .5) * .9 * y, f = n(vec2(x * 2.1 + vR * 9., y * 1.5 - vA * 2.1)) * .52 + n(vec2(x * 4.6 - vR * 4., y * 3.1 - vA * 4.4)) * .31 + n(vec2(x * 9.5 + vR * 3., y * 6.4 - vA * 8.)) * .17;
    float lo = .11 + .3 * vQ.x * vQ.x + (n(vec2(vQ.x * 3.4 + vR * 6., vA * 3.)) - .5) * .2, d = (1. - x * x * 1.35) * (1.02 - y * 1.12) + (f - .5) * 2.3 * (.3 + y) - .06, s = smoothstep(.02, .4, d), q = d * (1.1 - y * .55) - vA * .12;
    a = s * smoothstep(lo, lo + .2, y) * smoothstep(0., .05, y) * smoothstep(1., .8, y) * smoothstep(1., .6, abs(vQ.x)) * smoothstep(0., .16, vA) * smoothstep(1., .5, vA) * vC.a; c = mix(vec3(.95, .06, .004), vec3(2.3, .5, .035), smoothstep(.02, .34, q)); c = mix(c, vec3(3.6, 1.75, .38), smoothstep(.34, .95, q)); add = .8;
  }
  else if (vK > 4.5) { a = smoothstep(.6, .94, r) * smoothstep(1., .95, r) * (1. - vA) * (1. - vA) * vC.a; add = .8; }
  else { float f = n(vQ * 2.3 + vR * 9.) * .6 + n(vQ * 5. + vR * 5.) * .4, q = smoothstep(1., .2, r + (f - .5) * 1.1 + vA * .5); c = mix(vec3(5., 1.25, .1), vec3(16., 9., 3.), clamp(q * 1.6 - vA * 1.3, 0., 1.)); a = q * (1. - vA); add = .75 * smoothstep(.1, .8, a); }
  gl_FragColor = vec4(c * a, a * (1. - add)) * vT;
}`,
});
// tumbling chunks and cartridge cases
const dMat = new THREE.ShaderMaterial({
  uniforms: U, toneMapped: false,
  vertexShader: `attribute vec3 aP, aV; attribute vec4 aS, aC, aT, aR; uniform float uTime; varying vec3 vP, vN, vC; varying float vM;
mat3 rot(vec3 a, float t) { float s = sin(t), c = cos(t), o = 1. - c; return mat3(o*a.x*a.x+c, o*a.x*a.y+a.z*s, o*a.z*a.x-a.y*s, o*a.x*a.y-a.z*s, o*a.y*a.y+c, o*a.y*a.z+a.x*s, o*a.z*a.x+a.y*s, o*a.y*a.z-a.x*s, o*a.z*a.z+c); }
void main() {
  float t = uTime - aT.x, k = t / aT.y; if (t < 0. || k >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float g = 9.8, fl = aT.z + min(aS.x, min(aS.y, aS.z)) * .5, y = aP.y - fl, th = (aV.y + sqrt(max(0., aV.y * aV.y + 2. * g * max(0., y)))) / g, f = min(t, th); vec3 P = aP + vec3(aV.x, 0., aV.z) * f; P.y += aV.y * f - .5 * g * f * f;
  if (t > th) { float u = t - th, vy = (g * th - aV.y) * .3, tb = 2. * vy / g, b = min(u, tb); P.y = fl + max(0., vy * b - .5 * g * b * b); P.xz += aV.xz * .35 * (1. - exp(-5. * u)) / 5. * 2.; f = th + min(u, tb) * .8; }
  mat3 M = rot(normalize(aR.xyz + .001), aR.w * f + aS.w); vec3 s = aS.xyz * smoothstep(1., .92, k); vP = P + M * (position * s); vN = M * normal; vC = aC.rgb; vM = aC.a; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}`,
  fragmentShader: `${LIGHT_GLSL} varying vec3 vP, vN, vC; varying float vM; void main() { vec3 N = normalize(vN), V = cameraPosition - vP; float d = length(V); gl_FragColor = vec4(fogged(shade(vP, N, N, V / d, vC, vM > .5 ? .3 : .9, vM, 1.), d, vP), 1.); }`,
});
// tracers: a hot streak running along the bullet path
const tMat = new THREE.ShaderMaterial({
  uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  vertexShader: `${VERT_GLSL} attribute vec3 aP, aV; attribute vec4 aT; varying vec2 vQ; varying float vA;
void main() { float t = uTime - aT.x, h = min(aT.y, t * aT.z + 1.5), l = max(0., t * aT.z - 9.); vQ = position.xy * 2.; vA = aT.w; if (t < 0. || l >= aT.y) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec3 a = (viewMatrix * vec4(aP + aV * l, 1.)).xyz, b = (viewMatrix * vec4(aP + aV * h, 1.)).xyz, p = mix(a, b, position.y + .5), s = normalize(cross(b - a, p)); float w = max(.007, -p.z * .0011); p += s * position.x * w; vA *= .012 / max(.012, w); if (uSmokeN > 0) vA *= smoke(mix(aP + aV * l, aP + aV * h, position.y + .5)).a; gl_Position = projectionMatrix * vec4(p, 1.); }`,
  fragmentShader: `varying vec2 vQ; varying float vA; void main() { float k = (1. - abs(vQ.x)) * smoothstep(-1., .8, vQ.y); gl_FragColor = vec4(vec3(9., 4.6, 1.7) * k * vA, 1.); }`,
});

export class Fx {
  constructor(parent, q = 1) {
    this.t = 0; const n = (v) => Math.round(v * q);
    this.p = new Ring(n(1400), quad, { aP: 3, aV: 3, aS: 4, aC: 4, aT: 4 }, pMat, parent, 6);
    this.d = new Ring(n(700), cube, { aP: 3, aV: 3, aS: 4, aC: 4, aT: 4, aR: 4 }, dMat, parent, 0);
    this.tr = new Ring(64, quad, { aP: 3, aV: 3, aT: 4 }, tMat, parent, 7);
    // decals
    this.nd = n(420); this.dg = quad.clone(); this.cell = new THREE.InstancedBufferAttribute(new Float32Array(this.nd * 2), 2); this.dg.setAttribute('cell', this.cell);
    this.dm = new THREE.InstancedMesh(this.dg, propMat({ d: decalAtlas() }, { decal: true, metal: 0, rough: 1.1 }), this.nd); this.dm.frustumCulled = false; this.dm.count = 0; this.dm.renderOrder = 2; this.dm.instanceMatrix.setUsage(THREE.DynamicDrawUsage); parent.add(this.dm);
    this.pid = new Int32Array(this.nd).fill(-2); this.di = 0; this.o = new THREE.Object3D(); this.flash = { t: 0, d: 0.05, r: 0, g: 0, b: 0 };
  }
  part(kind, x, y, z, vx, vy, vz, s0, s1, life, grav, drag, r, g, b, a, delay = 0) { const R1 = this.p, i = R1.slot(), A = R1.g.a; A.aP.setXYZ(i, x, y, z); A.aV.setXYZ(i, vx, vy, vz); A.aS.setXYZW(i, s0, s1, drag, kind); A.aC.setXYZW(i, r, g, b, a); A.aT.setXYZW(i, this.t + delay, life, grav, R() * 6.28); }
  chunk(x, y, z, vx, vy, vz, sx, sy, sz, r, g, b, metal = 0, floor = 0, life = 5) { const R1 = this.d, i = R1.slot(), A = R1.g.a; A.aP.setXYZ(i, x, y, z); A.aV.setXYZ(i, vx, vy, vz); A.aS.setXYZW(i, sx, sy, sz, R() * 6); A.aC.setXYZW(i, r, g, b, metal); A.aT.setXYZW(i, this.t, life * (0.7 + R() * 0.5), floor, 0); A.aR.setXYZW(i, R() - 0.5, R() - 0.5, R() - 0.5, 8 + R() * 16); }
  sparks(x, y, z, n, v, life = 0.25, nx = 0, ny = 0, nz = 0, hot = 1) { for (let i = 0; i < n; i++) { const s = v * (0.3 + R()); this.part(1, x, y, z, (R() - 0.5 + nx) * s, (R() - 0.35 + ny) * s, (R() - 0.5 + nz) * s, 0.008, 0.004, life * (0.4 + R()), 9, 1.5, 9 * hot, 4.6 * hot, 1.4 * hot, 1); } }
  smoke(x, y, z, col, size, life, a, vx = 0, vy = 0.2, vz = 0, drag = 1.5, delay = 0) { C.set(col); this.part(0, x, y, z, vx, vy, vz, size * 0.35, size, life, -0.05, drag, C.r, C.g, C.b, a, delay); }
  chips(x, y, z, n, v, col, size, nx = 0, ny = 0, nz = 0, floor = 0) { C.set(col); for (let i = 0; i < n; i++) { const s = v * (0.3 + R()), q = size * (0.35 + R()), k = 0.65 + R() * 0.45; this.chunk(x + nx * 0.03, y + ny * 0.03, z + nz * 0.03, ((R() - 0.5) * 1.3 + nx) * s, (R() * 0.9 + ny * 0.7) * s, ((R() - 0.5) * 1.3 + nz) * s, q, q * (0.3 + R() * 0.6), q * (0.4 + R() * 0.7), C.r * k, C.g * k, C.b * k, 0, floor, 4); } }
  tracer(a, dir, dist, speed, k = 1) { if (dist < 1) return; const T = this.tr, i = T.slot(), A = T.g.a; A.aP.setXYZ(i, a.x, a.y, a.z); A.aV.setXYZ(i, dir[0], dir[1], dir[2]); A.aT.setXYZW(i, this.t, dist, Math.min(520, speed * 0.6), k); }
  light(x, y, z, r, g, b, d = 0.05) { const f = this.flash; if (f.t > 0 && f.r * f.t / f.d > r) return; G.uFlashPos.value.set(x, y, z); f.r = r; f.g = g; f.b = b; f.t = f.d = d; }

  decal(x, y, z, nx, ny, nz, kind, size, pid = -1, rot = R() * 6.28) {
    const i = this.di; this.di = (i + 1) % this.nd; const o = this.o; o.position.set(x + nx * 0.004, y + ny * 0.004, z + nz * 0.004); o.up.set(0, Math.abs(ny) > 0.9 ? 0 : 1, Math.abs(ny) > 0.9 ? 1 : 0); o.lookAt(o.position.x + nx, o.position.y + ny, o.position.z + nz); if (kind !== DECALS.wood) o.rotateZ(rot); o.scale.set(size, size, 1); o.updateMatrix();
    this.dm.setMatrixAt(i, o.matrix); this.cell.setXY(i, kind % 4, 1 - (kind >> 2)); this.pid[i] = pid; this.dm.count = Math.max(this.dm.count, i + 1); this._up(i);
  }
  _up(i) { for (const a of [this.dm.instanceMatrix, this.cell]) { a.addUpdateRange(i * a.itemSize, a.itemSize); a.needsUpdate = true; } }
  dropDecals(set) { const Z = Fx.Z; for (let i = 0; i < this.dm.count; i++) if (set.has(this.pid[i])) { this.dm.setMatrixAt(i, Z); this.pid[i] = -2; this._up(i); } }

  update(dt) {
    this.t += dt; G.uTime.value = this.t; this.p.flush(); this.d.flush(); this.tr.flush();
    const f = this.flash; if (f.t > 0) { f.t = Math.max(0, f.t - dt); const k = f.t / f.d; G.uFlashCol.value.set(f.r * k, f.g * k, f.b * k); }
  }
  clear() { this.p.clear(); this.d.clear(); this.tr.clear(); this.dm.count = 0; this.di = 0; this.pid.fill(-2); G.uFlashCol.value.set(0, 0, 0); this.flash.t = 0; }
}
Fx.Z = new THREE.Matrix4().makeScale(0, 0, 0);
