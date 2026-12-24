// Lighting core: every lit surface in the game uses one small shader family built here.
// Direct sun (shadow mapped) + baked irradiance volume (sky, lamps, bounces) + one dynamic flash light.
import * as THREE from 'three';
import { get } from './load.js';
import { SURF, LOOK } from './surfaces.js';

const tex3 = () => { const t = new THREE.Data3DTexture(new Uint8Array([90, 90, 90, 255]), 1, 1, 1); t.needsUpdate = true; return t; };
const flat = (r, g, b, a = 255) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1); t.needsUpdate = true; return t; };

// uniforms shared by all materials
export const G = {
  uVolA: { value: tex3() }, uVolB: { value: tex3() }, uVolMin: { value: new THREE.Vector3() }, uVolInv: { value: new THREE.Vector3(1, 1, 1) }, uVolScale: { value: 1 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Vector3() }, uShadowMap: { value: null }, uShadowMat: { value: new THREE.Matrix4() }, uShadowPx: { value: 0 }, uShadowDyn: { value: null }, uShadowDynMat: { value: new THREE.Matrix4() }, uVmProj: { value: new THREE.Matrix4() }, uVmDim: { value: 1 },
  uEnv: { value: flat(128, 128, 128) }, uEnvMul: { value: 1 }, uEnvRot: { value: 0 },
  uFlashPos: { value: new THREE.Vector3(0, -99, 0) }, uFlashCol: { value: new THREE.Vector3() },
  uFog: { value: new THREE.Vector4() }, uWet: { value: 0 }, uTime: { value: 0 },
};

export const LIGHT_GLSL = /* glsl */`
precision highp sampler3D; precision highp sampler2DShadow; precision highp sampler2DArray;
uniform sampler3D uVolA, uVolB; uniform vec3 uVolMin, uVolInv; uniform float uVolScale;
uniform vec3 uSunDir, uSunCol; uniform sampler2DShadow uShadowMap; uniform mat4 uShadowMat; uniform float uShadowPx; uniform sampler2DShadow uShadowDyn; uniform mat4 uShadowDynMat;
uniform sampler2D uEnv; uniform float uEnvMul, uEnvRot; uniform vec3 uFlashPos, uFlashCol; uniform vec4 uFog; uniform float uTime;
vec3 envAt(vec3 d, float lod) { return textureLod(uEnv, vec2(atan(d.z, d.x) * .15915494 + .5 + uEnvRot, acos(clamp(d.y, -1., 1.)) * .31830989), lod).rgb * uEnvMul; }
float sunShadow(vec3 P, vec3 Ng) {
  if (uShadowPx <= 0.) return 1.;
  vec3 s = (uShadowMat * vec4(P + Ng * .05, 1.)).xyz;
  if (any(greaterThan(abs(s - .5), vec3(.5)))) return 1.;
  s.z -= .00025; float o = uShadowPx * .8, k = 1.;
  vec3 e = (uShadowDynMat * vec4(P + Ng * .04, 1.)).xyz; if (all(lessThan(abs(e - .5), vec3(.49)))) k = texture(uShadowDyn, e - vec3(0, 0, .0005));
  return k * (texture(uShadowMap, s + vec3(-o, -o * .4, 0)) + texture(uShadowMap, s + vec3(o * .4, -o, 0)) + texture(uShadowMap, s + vec3(o, o * .4, 0)) + texture(uShadowMap, s + vec3(-o * .4, o, 0))) * .25;
}
vec3 spec(vec3 N, vec3 V, vec3 L, vec3 F0, float a2, float nv, float nl) {
  vec3 H = normalize(V + L); float nh = max(dot(N, H), 0.), vh = max(dot(V, H), 0.);
  float d = nh * nh * (a2 - 1.) + 1., k = .5 * sqrt(a2) + .01;
  float D = a2 / (d * d), Vis = .25 / ((nv * (1. - k) + k) * (nl * (1. - k) + k));
  return (F0 + (1. - F0) * exp2(-8.6 * vh)) * min(D * Vis, 60.);
}
vec3 volume(vec3 P, vec3 N) { vec3 q = (P - uVolMin) * uVolInv; vec3 a = texture(uVolA, q).rgb; return a * a * uVolScale * max(.2, 1. + 2. * dot(texture(uVolB, q).xyz * 2. - 1., N)); }
// alb: linear albedo, Ng: geometric normal
vec3 shade(vec3 P, vec3 N, vec3 Ng, vec3 V, vec3 alb, float rough, float metal, float ao) {
  vec3 q = (P + Ng * .27 - uVolMin) * uVolInv;
  vec4 A = texture(uVolA, q); vec3 D = texture(uVolB, q).xyz * 2. - 1.;
  vec3 avg = A.rgb * A.rgb * uVolScale, dif = alb * (1. - metal), F0 = mix(vec3(.04), alb, metal), R = reflect(-V, N);
  float nv = clamp(dot(N, V), .03, 1.), a = max(rough * rough, .004), a2 = a * a;
  vec3 col = dif * avg * max(.2, 1. + 2. * dot(D, N)) * ao;
  // reflections: sky where it is visible, otherwise the light arriving locally from that direction
  vec4 r = rough * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04);
  float a4 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y; vec2 ab = vec2(-1.04, 1.04) * a4 + r.zw;
  col += mix(avg * max(.1, 1. + 1.8 * dot(D, R)), envAt(R, rough * 6.), A.a * .85 + .1) * (F0 * ab.x + ab.y) * ao;
  float dl = length(D);
  if (dl > .15) { vec3 L = D / dl; float nl = max(dot(N, L), 0.); col += spec(N, V, L, F0, max(a2, .02), nv, nl) * avg * 3. * dl * nl * ao; }
  float nl = dot(N, uSunDir);
  if (nl > 0. && uSunCol.r > 0.) { float s = sunShadow(P, Ng) * smoothstep(-.05, .1, dot(Ng, uSunDir)); if (s > 0.) col += (dif + spec(N, V, uSunDir, F0, max(a2, .003), nv, nl)) * uSunCol * nl * s; }
  if (uFlashCol.r > .001) { vec3 l = uFlashPos - P; float d2 = dot(l, l); if (d2 < 100.) { l /= sqrt(d2 + 1e-4); float n = max(dot(N, l), 0.), w = 1. - d2 * .01; col += (dif + spec(N, V, l, F0, max(a2, .02), nv, n)) * uFlashCol * n * w * w / (d2 + .25); } }
  return col;
}
vec3 fogged(vec3 c, float d) { return mix(uFog.rgb, c, exp(-d * uFog.w)); }
`;

const VERT = /* glsl */`
#include <common>
#include <skinning_pars_vertex>
varying vec3 vP, vN; varying vec2 vUv2;
#ifdef WORLD
attribute vec4 tint; varying vec3 vTint; flat varying int vMat;
#endif
#ifdef GUN
attribute vec4 tint; attribute vec2 mr; varying vec3 vTint, vObj, vObjN; varying vec2 vMR; varying float vKind;
#endif
#ifdef USE_INSTANCING
#define MODEL (modelMatrix * instanceMatrix)
#else
#define MODEL modelMatrix
#endif
#ifdef VM
uniform mat4 uVmProj;
#endif
#ifdef DECAL
attribute vec2 cell;
#endif
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  mat4 M = MODEL;
  vec4 w = M * vec4(transformed, 1.);
  vP = w.xyz; vN = normalize(mat3(M) * objectNormal); vUv2 = uv;
  #ifdef WORLD
    vTint = tint.rgb * tint.rgb; vMat = int(tint.a * 255. + .5);
  #endif
  #ifdef GUN
    vTint = tint.rgb * tint.rgb; vKind = tint.a * 255.; vMR = mr; vObj = position; vObjN = normal;
  #endif
  #ifdef DECAL
    vUv2 = (uv + cell) * vec2(.25, .5);
  #endif
  #ifdef VM
    gl_Position = uVmProj * modelViewMatrix * vec4(transformed, 1.); gl_Position.z = gl_Position.z * .04 - gl_Position.w * .96;     // own field of view, always in front of the world
  #else
    gl_Position = projectionMatrix * viewMatrix * w;
  #endif
}`;

const FRAG = /* glsl */`
${LIGHT_GLSL}
#ifdef VM
uniform float uVmDim;
#endif
varying vec3 vP, vN; varying vec2 vUv2;
#ifdef WORLD
varying vec3 vTint; flat varying int vMat; uniform sampler2DArray uTexA, uTexN; uniform vec4 uM1[NMAT], uM2[NMAT]; uniform float uWet;
#endif
#ifdef GUN
varying vec3 vTint, vObj, vObjN; varying vec2 vMR; varying float vKind; uniform sampler2D uDetail;
#endif
#ifdef PROP
uniform sampler2D tD, tN, tA; uniform vec4 uProp; uniform vec3 uTintC, uEmis;
#endif
vec3 perturb(vec3 N, vec3 m, vec2 uv) {
  vec3 dx = dFdx(vP), dy = dFdy(vP); vec2 ux = dFdx(uv), uy = dFdy(uv);
  vec3 a = cross(dy, N), b = cross(N, dx), T = a * ux.x + b * uy.x, B = a * ux.y + b * uy.y;
  float s = max(dot(T, T), dot(B, B)); return s < 1e-20 ? N : normalize((T * m.x + B * m.y) * inversesqrt(s) + N * m.z);
}
void main() {
  vec3 Ng = normalize(vN); if (!gl_FrontFacing) Ng = -Ng;
  vec3 N = Ng, V = cameraPosition - vP, alb = vec3(.5), emis = vec3(0.); float dist = length(V), rough = .7, metal = 0., ao = 1., alpha = 1.; V /= dist;
  #ifdef WORLD
    vec4 m1 = uM1[vMat], m2 = uM2[vMat]; vec3 uvl = vec3(vUv2, m1.x);
    vec4 t = texture(uTexA, uvl); vec3 nm = texture(uTexN, uvl).xyz * 2. - 1.;
    alb = min(t.rgb * vTint * m1.w, vec3(.9)); rough = clamp((t.a * 2. - 1.) * m1.z, .05, 1.); metal = m1.y;
    #ifdef MACRO
      float mac = texture(uTexA, vec3(vUv2 * .137 + .31, m1.x)).g / max(.02, textureLod(uTexA, vec3(.5, .5, m1.x), 12.).g); alb *= mix(1., clamp(mac, .55, 1.5), .45);
    #else
      float mac = 1.;
    #endif
    nm.xy *= m2.x; vec3 an = abs(Ng), T = an.x > .7 ? vec3(0., 0., -sign(Ng.x)) : an.y > .7 ? vec3(1., 0., 0.) : vec3(sign(Ng.z), 0., 0.), B = an.y > .7 ? vec3(0., 0., -1.) : vec3(0., 1., 0.);
    #ifdef FREEUV
      N = perturb(Ng, nm, vUv2);
    #else
      N = normalize(T * nm.x + B * nm.y + Ng * nm.z);
    #endif
    if (m2.y > 0.) { vec2 g = abs(fract(vP.xz / m2.y) - .5) * m2.y, w = fwidth(vP.xz) + .006; vec2 l = smoothstep(m2.y * .5 - w - .006, vec2(m2.y * .5) - .003, g); float j = max(l.x, l.y); alb *= 1. - j * .55; }
    if (an.y < .5) alb *= mix(.62, 1., smoothstep(-.02, .45 + (mac - 1.) * .3, vP.y));                     // grime at the foot of walls
    emis = vTint * m2.z;
    if (uWet > 0. && Ng.y > .9 && vP.y < .05) { float sky = texture(uVolA, (vP + vec3(0., .3, 0.) - uVolMin) * uVolInv).a, p = sin(vP.x * .37 + sin(vP.z * .29) * 1.7) * sin(vP.z * .41 + sin(vP.x * .23) * 1.3) + (t.g - .1) * 1.6, w = smoothstep(.1, .5, p) * uWet * smoothstep(.2, .7, sky); alb *= 1. - w * .55; rough = mix(rough, .07, w); N = normalize(mix(N, Ng, w * .93)); }
  #endif
  #ifdef GUN
    alb = vTint; metal = vMR.x; rough = vMR.y;
    vec3 on = abs(vObjN); vec2 duv = (on.x > on.y && on.x > on.z ? vObj.zy : on.y > on.z ? vObj.xz : vObj.xy) * 16.;
    vec4 dt = texture(uDetail, vKind > 1.5 ? duv * vec2(.35, 2.5) : vKind > .5 ? duv : duv * 2.2); float dk = vKind > 1.5 ? .25 : vKind > .5 ? .8 : .28;
    vec3 dn = vec3((vKind > .5 && vKind < 1.5 ? dt.xy : dt.zw) * 2. - 1., 1.); dn.xy *= dk; N = perturb(Ng, normalize(dn), duv);
    float wear = texture(uDetail, duv * .11).z; rough = clamp(rough + (wear - .5) * .35, .08, 1.); alb *= .86 + wear * .28; if (vKind > 2.5) emis = alb * 2.5;
  #endif
  #ifdef PROP
    vec4 d = texture(tD, vUv2);
    #ifdef CUT
      if (d.a < .5) discard;
    #endif
    #if defined(DECAL) || defined(PAINT)
      alpha = d.a; if (alpha < .01) discard;
    #endif
    alb = d.rgb * uTintC; vec3 arm = texture(tA, vUv2).rgb; ao = mix(1., arm.r, uProp.w); rough = clamp(arm.g * uProp.x, .05, 1.); metal = arm.b * uProp.y;
    vec3 pn = texture(tN, vUv2).xyz * 2. - 1.; pn.xy *= uProp.z; N = perturb(Ng, pn, vUv2); emis = uEmis;
  #endif
  vec3 lit = shade(vP, N, Ng, V, alb, rough, metal, ao);
  #ifdef VM
    lit *= uVmDim;      // hands and eyes adapt together: right under a lamp a black gun stays black
  #endif
  gl_FragColor = vec4(fogged(lit + emis, dist), alpha);
}`;

function make(defines, uniforms = {}, o = {}) {
  return new THREE.ShaderMaterial({ defines, uniforms: { ...G, ...uniforms }, vertexShader: VERT, fragmentShader: FRAG, toneMapped: false, ...o });
}

// ───────── world surfaces: one material, texture arrays
const ids = Object.keys(SURF), v4 = () => ids.map(() => new THREE.Vector4());
export const worldU = { uTexA: { value: null }, uTexN: { value: null }, uM1: { value: v4() }, uM2: { value: v4() }, uWet: G.uWet, uVmDim: G.uVmDim };
const NM = { WORLD: 1, NMAT: ids.length };
export const worldMat = make({ ...NM, MACRO: 1 }, worldU);
export const freeMat = make({ ...NM, FREEUV: 1 }, worldU);            // rotated / curved geometry
export function setMacro(on) { if (!!worldMat.defines.MACRO === on) return; if (on) worldMat.defines.MACRO = 1; else delete worldMat.defines.MACRO; worldMat.needsUpdate = true; }

export const propMat = (t, o = {}) => make({ PROP: 1, ...(o.cut ? { CUT: 1 } : {}), ...(o.vm ? { VM: 1 } : {}), ...(o.decal ? { DECAL: 1 } : {}), ...(o.paint ? { PAINT: 1 } : {}) }, {
  tD: { value: t.d || white }, tN: { value: t.n || bump }, tA: { value: t.a || arm }, uProp: { value: new THREE.Vector4(o.rough ?? 1, o.metal ?? 1, o.nscale ?? 1, o.ao ?? 0) },
  uTintC: { value: new THREE.Color(o.tint ?? 0xffffff) }, uEmis: { value: Array.isArray(o.emis) ? new THREE.Vector3(...o.emis) : new THREE.Color(o.emis ?? 0) },
}, { side: o.cut ? THREE.DoubleSide : THREE.FrontSide, ...(o.decal || o.paint ? { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 } : {}) });
const white = flat(255, 255, 255), bump = flat(128, 128, 255), arm = flat(255, 200, 0);

// ───────── guns: vertex colour + metal/rough per vertex, tiny tiling detail normals (xy stipple, zw fine grain)
function detail(size = 256) {
  let s = 99; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }, h1 = new Float32Array(size * size), h2 = new Float32Array(size * size);
  for (let i = 0; i < 1500; i++) { const cx = r() * size | 0, cy = r() * size | 0, R = 2 + r() * 3; for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) { const d = Math.hypot(x, y); if (d < R) { const k = ((cy + y + size) % size) * size + (cx + x + size) % size; h1[k] = Math.max(h1[k], 1 - d / R); } } }
  for (let o = 4; o <= 64; o *= 2) { const g = new Float32Array(o * o).map(() => r()); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const u = x / size * o, v = y / size * o, i = u | 0, j = v | 0, a = u - i, b = v - j, q = (p, w) => g[(w % o) * o + p % o], sm = (t) => t * t * (3 - 2 * t); h2[y * size + x] += ((q(i, j) * (1 - sm(a)) + q(i + 1, j) * sm(a)) * (1 - sm(b)) + (q(i, j + 1) * (1 - sm(a)) + q(i + 1, j + 1) * sm(a)) * sm(b)) * (o < 16 ? .28 : .2); } }
  const d = new Uint8Array(size * size * 4), g = (h, x, y, k) => [h[y * size + (x + size - 1) % size] - h[y * size + (x + 1) % size], h[((y + size - 1) % size) * size + x] - h[((y + 1) % size) * size + x]].map((v) => Math.max(0, Math.min(255, 127.5 + v * k)));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const a = g(h1, x, y, 90), b = g(h2, x, y, 380), i = (y * size + x) * 4; d[i] = a[0]; d[i + 1] = a[1]; d[i + 2] = b[0]; d[i + 3] = b[1]; }
  const t = new THREE.DataTexture(d, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
export const gunMat = make({ GUN: 1 }, { uDetail: { value: detail() } });
gunMat.side = THREE.DoubleSide;
// first-person variants: own projection, drawn in front of the world
export const vmGunMat = make({ GUN: 1, VM: 1 }, { uDetail: gunMat.uniforms.uDetail }); vmGunMat.side = THREE.DoubleSide;

// ───────── textures
export const bitmap = async (url, o) => createImageBitmap(new Blob([await get(url)]), o);
export async function loadTex(url, srgb, aniso = 4) {
  const t = new THREE.Texture(await bitmap(url)); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t;
}
const pixels = new Map();
async function layerPixels(name, size) {
  const k = name + size;
  if (!pixels.has(k)) pixels.set(k, (async () => { const c = new OffscreenCanvas(size, size), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(await bitmap(`/assets/tex/${name}.webp`), 0, 0, size, size); return x.getImageData(0, 0, size, size).data; })());
  return pixels.get(k);
}
// Load the texture sets used by a map into two arrays (albedo + roughness, normals).
export async function loadSurfaces(keys, size, aniso) {
  const names = [...new Set(keys.map((k) => SURF[k].tex))], n = names.length;
  const A = new Uint8Array(size * size * 4 * n), B = new Uint8Array(size * size * 4 * n);
  await Promise.all(names.map(async (t, i) => { const [a, b] = await Promise.all([layerPixels(t, size), layerPixels(t + '_n', size)]); A.set(a, i * size * size * 4); B.set(b, i * size * size * 4); }));
  pixels.clear();
  const mk = (d, srgb) => { const t = new THREE.DataArrayTexture(d, size, size, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; t.onUpdate = () => { t.image.data = null; t.onUpdate = null; }; return t; };
  worldU.uTexA.value?.dispose(); worldU.uTexN.value?.dispose();
  worldU.uTexA.value = mk(A, true); worldU.uTexN.value = mk(B, false);
  ids.forEach((k, i) => { const s = SURF[k]; worldU.uM1.value[i].set(Math.max(0, names.indexOf(s.tex)), s.metal, s.rough, s.gain || 1); worldU.uM2.value[i].set(s.n, s.grid, s.glow, 0); });
}

// Raw RGBE (256×128) → half-float equirect with mips, used for blurred reflections.
export async function loadEnv(name) {
  const b = new Uint8Array(await get(`/assets/sky/${name}.rgbe`)), d = new Uint16Array(b.length), h = THREE.DataUtils.toHalfFloat, one = h(1);
  for (let i = 0; i < b.length; i += 4) { const f = 2 ** (b[i + 3] - 136); d[i] = h(Math.min(12, b[i] * f)); d[i + 1] = h(Math.min(12, b[i + 1] * f)); d[i + 2] = h(Math.min(12, b[i + 2] * f)); d[i + 3] = one; }
  const t = new THREE.DataTexture(d, 256, 128, THREE.RGBAFormat, THREE.HalfFloatType); t.wrapS = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

export async function loadVolume(id) {
  const buf = await get(`/assets/light/${id}.bin`), n = new DataView(buf).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), len = h.n[0] * h.n[1] * h.n[2] * 4;
  const mk = (off) => { const t = new THREE.Data3DTexture(new Uint8Array(buf, off, len), ...h.n); t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping; t.unpackAlignment = 4; t.needsUpdate = true; return t; };
  h.a = mk(4 + n); h.b = mk(4 + n + len); h.data = new Uint8Array(buf, 4 + n, len); return h;
}
export function applyLook(id, vol, env) {
  const L = LOOK[id], s = L.sunMul / Math.PI;
  G.uVolA.value.dispose(); G.uVolB.value.dispose(); if (G.uEnv.value !== env) G.uEnv.value.dispose();
  G.uVolA.value = vol.a; G.uVolB.value = vol.b; G.uVolMin.value.fromArray(vol.min); G.uVolInv.value.set(1 / (vol.n[0] * vol.cell), 1 / (vol.n[1] * vol.cell), 1 / (vol.n[2] * vol.cell)); G.uVolScale.value = vol.scale;
  G.uSunDir.value.fromArray(vol.sun).normalize(); G.uSunCol.value.fromArray(L.sun).multiplyScalar(s); G.uEnv.value = env; G.uEnvMul.value = L.env ? 0.5 : L.skyMul; G.uEnvRot.value = L.env ? 0 : L.rot;
  G.uFog.value.fromArray(L.fog); G.uWet.value = id === 'nightfall' ? 1 : 0; G.uFlashCol.value.set(0, 0, 0);
}

// brightness of the surroundings (used for eye adaptation), read on the CPU from the baked volume
export function lightAt(v, x, y, z) {
  const c = (a, n) => Math.max(0, Math.min(n - 1, Math.floor(a))), i = ((c((z - v.min[2]) / v.cell, v.n[2]) * v.n[1] + c(y / v.cell, v.n[1])) * v.n[0] + c((x - v.min[0]) / v.cell, v.n[0])) * 4, d = v.data;
  return (d[i] * d[i] + d[i + 1] * d[i + 1] + d[i + 2] * d[i + 2]) / 195075 * v.scale;
}
