// First-person weapon: aiming, recoil springs, sway, reloads, action cycling, and picture-in-picture optics.
import * as THREE from 'three';
import { G, propMat } from './core.js';
import { gunMesh, MAT, addBox, addCyl, mergeModel, PARTS } from './guns.js';
import { Display, CODE, typed, mmss } from './display.js';
import { loadProp } from './props.js';
import { reticleTexture } from './sprites.js';
import { Arms, handsReady } from './hands.js';
import { vmGunMat, setJoints } from './core.js';
import { work } from './bodies.js';
import { WEAPONS } from '/shared/constants.js';
import { beats, falls } from '../reload.js';

const RELIEF = { holo: 0.2, reddot: 0.19, reflex: 0.23, iron: 0.24, prism: 0.044, acog: 0.041, sniper: 0.047 }, RET = { holo: 0.03, dot: 0.0105, reflex: 0.034 };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), sm = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); }, _a = V(), _b = V(), _q = new THREE.Quaternion();
// value of a keyframed track at time k. Keys are [time, ease, ...values]; ease shapes the way INTO that key: s smooth, i speeding up, o slowing down
const track = (k, K) => { let i = 0; while (i < K.length && K[i][0] < k) i++; if (!i) return K[0].slice(2); if (i === K.length) return K[i - 1].slice(2); const a = K[i - 1], b = K[i], u = (k - a[0]) / (b[0] - a[0]), e = b[1] === 'i' ? u * u : b[1] === 'o' ? 1 - (1 - u) ** 2 : u * u * (3 - 2 * u); return b.slice(2).map((v, j) => a[j + 2] + (v - a[j + 2]) * e); };
export const VM_FOV = 52, TV = Math.tan(VM_FOV * Math.PI / 360);
const VS = 'uniform mat4 uVmProj; varying vec4 vC; varying vec2 vL; void main() { vL = uv * 2. - 1.; vC = uVmProj * modelViewMatrix * vec4(position, 1.); gl_Position = vC; gl_Position.z = gl_Position.z * .04 - gl_Position.w * .96; }';

export class Viewmodel {
  constructor(scene) {
    this.root = new THREE.Group(); this.root.rotation.order = 'YXZ'; scene.add(this.root); this.hold = new THREE.Group(); this.root.add(this.hold); this.cam = new THREE.PerspectiveCamera(VM_FOV, 1, 0.012, 8);
    const s = { uVmProj: G.uVmProj, uTan: { value: new THREE.Vector2(1, 1) }, asp: { value: 1 }, ads: { value: 0 } };
    this.lens = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.ShaderMaterial({ uniforms: { ...s, tex: { value: null }, ret: { value: null }, R: { value: 1 }, M: { value: 1.25 }, off: { value: new THREE.Vector2() }, uEnv: G.uEnv }, toneMapped: false, vertexShader: VS, fragmentShader: `uniform sampler2D tex, ret; uniform float R, M, asp, ads; uniform vec2 off; varying vec4 vC; varying vec2 vL;
void main() { vec2 n = vC.xy / vC.w * vec2(asp, 1.) / R; vec2 q = n / M; float ca = dot(vL, vL) * .006; vec3 c = vec3(texture(tex, .5 + .5 * q * (1. + ca)).r, texture(tex, .5 + .5 * q).g, texture(tex, .5 + .5 * q * (1. - ca)).b) * .94;
  vec4 r = texture(ret, .5 + .5 * n); float red = step(.3, r.r - r.b); c = mix(c, red > 0. ? r.rgb * 5. : r.rgb, r.a * step(max(abs(n.x), abs(n.y)), 1.));
  float e = length(vL), s = smoothstep(1., .9, e) * smoothstep(1.06, .86, length(vL + off * 1.6)); c *= s; c = mix(vec3(.006, .009, .012), c, smoothstep(.25, .7, ads)); gl_FragColor = vec4(c + vec3(.01, .014, .02) * smoothstep(.93, 1., e), 1.); }` }));
    this.win = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: { ...s, ret: { value: null }, size: { value: 0.03 }, round: { value: 0 } }, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide, vertexShader: VS, fragmentShader: `uniform sampler2D ret; uniform vec2 uTan; uniform float size, round, ads; varying vec4 vC; varying vec2 vL; void main() { if (round > .5 && dot(vL, vL) > 1.) discard; vec2 q = .5 + .5 * vC.xy / vC.w * uTan / size; vec4 r = all(lessThan(abs(q - .5), vec2(.5))) ? texture(ret, q) : vec4(0.); gl_FragColor = vec4(r.rgb * r.a * 7. + vec3(.004, .006, .008), .05); }` }));
    for (const m of [this.lens, this.win]) { m.layers.set(1); m.frustumCulled = false; m.visible = false; } this.lens.renderOrder = -1; this.win.renderOrder = 30;
    this.disp = new Display(); this.screen = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: { uVmProj: G.uVmProj, tex: { value: this.disp.tex } }, toneMapped: false, vertexShader: VS, fragmentShader: 'uniform sampler2D tex; varying vec2 vL; varying vec4 vC; void main() { gl_FragColor = vec4(texture(tex, vL * .5 + .5).rgb * 1.6, 1.); }' }));
    const ld = new THREE.Group(); for (let i = 0; i < 6; i++) { const a = (i + 0.5) * Math.PI / 3, x = Math.cos(a) * 0.0128, y = Math.sin(a) * 0.0128; addCyl(ld, 0.0054, 0.026, x, y, -0.006, MAT.brass, 10); addCyl(ld, 0.0052, 0.012, x, y, -0.024, { c: 0x8a4a2a, m: 0.9, r: 0.35, k: 0 }, 10, 0.0028); } addCyl(ld, 0.018, 0.012, 0, 0, 0.012, MAT.rubber, 16); addCyl(ld, 0.009, 0.014, 0, 0, 0.025, MAT.alu, 12); this.loader = mergeModel(ld, vmGunMat); this.loader.visible = false; this.root.add(this.loader);
    const sh = new THREE.Group(); addCyl(sh, 0.0105, 0.058, 0, 0, 0, { c: 0xa3231a, m: 0, r: 0.5, k: 0 }, 12); addCyl(sh, 0.011, 0.014, 0, 0, 0.03, MAT.brass, 12); this.shell = mergeModel(sh, vmGunMat); this.shell.visible = false; this.root.add(this.shell);
    this.s = { raw: 0, ads: 0, kz: 0, vz: 0, kr: 0, vr: 0, ky: 0, vy: 0, sx: 0, sy: 0, bob: 0, sw: 0, re: 0, rd: 1, empty: 0, melee: 0, act: 0, nade: 0, lean: 0, land: 0, air: 0, slideBack: 0, tilt: 0, k0: 0, pull: 0, cock: 0 }; this.scope = { k: 0, mag: 1, R: 1, tan: 1, cx: 0, cy: 0 }; this.key = ''; this.id = null; this.setLayer(this.root);
    loadProp('service_pistol').then((p) => { this.p11 = p; if (this.id === 'pistol') { this.key = ''; this.set(...this.last); } }).catch(() => {});
  }
  setLayer(o) { o.traverse((m) => { if (m.isMesh) { m.layers.set(1); m.frustumCulled = false; if (m !== this.lens && m !== this.win) m.renderOrder = -2; } }); }
  resize(aspect) { this.cam.aspect = aspect; this.cam.updateProjectionMatrix(); this.aspect = aspect; for (const m of [this.lens, this.win]) m.material.uniforms.asp.value = aspect; }

  set(id, team, optic, skin = null) {
    const key = id + team + optic + handsReady() + skin; this.last = [id, team, optic, skin]; if (this.key === key) return; const same = this.id === id && this.key; this.key = key; this.id = id; if (this.gun) this.hold.remove(this.gun);
    const g = this.gun = gunMesh(id, optic, false, skin), U = this.U = g.userData; setJoints(U.joints); if (id === 'pistol' && this.p11) this.scanPistol(g, U, skin);
    for (const k of PARTS) if (U[k]) U[k].userData.p = U[k].position.clone(); this.hold.remove(this.screen); if (U.screen) { const [x, y, z, w, h] = U.screen; this.screen.position.set(x, y, z); this.screen.scale.set(w, h, 1); this.hold.add(this.screen); } this.hold.add(g); this.setLayer(g);
    const o = U.optic, r = o.reticle; this.lens.visible = !!U.magnified; this.win.visible = !!U.win; if (r) this.lens.material.uniforms.ret.value = this.win.material.uniforms.ret.value = reticleTexture(r);
    if (U.magnified) { this.hold.add(this.lens); this.lens.scale.setScalar(U.eyeR * 0.985); this.lens.position.set(0, U.axisY, U.eyeZ + 0.004); this.scope.R = this.lens.material.uniforms.R.value = U.eyeR / RELIEF[o.kind] / TV; this.scope.mag = o.mag; }
    if (U.win) { const w = U.win; this.hold.add(this.win); this.win.position.set(0, w.y, w.z); this.win.scale.set(w.r ? w.r * 2 : w.w, w.r ? w.r * 2 : w.h, 1); this.win.material.uniforms.round.value = w.r ? 1 : 0; this.win.material.uniforms.size.value = RET[r] || 0.03; }
    if (handsReady()) { if (!this.arm) { this.arm = new Arms(); this.root.add(this.arm.root); } this.arm.team = team; }
    if (!same) { this.s.sw = 0.5; this.s.cut = this.s.melee = this.s.re = this.s.act = this.s.pull = this.s.cock = this.s.nade = 0; }
  }
  scanPistol(g, U, skin) {
    g.clear(); const t = new THREE.Group(); t.rotation.y = Math.PI / 2; g.add(t); this.pm ||= this.p11.parts.map((p) => { const u = p.mat.uniforms, m = propMat({ d: u.tD.value, n: u.tN.value, a: u.tA.value }, { ao: 1, vm: true }); return m; });
    const grp = (n, x = 0, y = 0) => { const q = new THREE.Group(); q.name = n; q.position.set(x, y, 0); g.add(q); const i = new THREE.Group(); i.rotation.y = Math.PI / 2; q.add(i); return [q, i]; }, [sl, si] = grp('slide'), [mg, mi] = grp('mag');
    if (skin) { const u = this.pm[this.p11.parts.findIndex((p) => p.name === 'slide')].uniforms; (this.ps ||= {})[skin] ||= propMat({ d: u.tD.value, n: u.tN.value, a: u.tA.value }, { ao: 1, vm: true, skin }); }      // the finish goes on the slide
    this.p11.parts.forEach((p, i) => { const m = new THREE.Mesh(p.geo, skin && p.name === 'slide' ? this.ps[skin] : this.pm[i]); m.userData.shared = true; if (p.name === 'slide') si.add(m); else if (p.name === 'mag') { mi.add(m); m.position.set(0.045, -0.055 - 0.0, 0); } else t.add(m); if (p.name === 'mag') m.position.set(0.1 - 0.05, 0.15 - 0.175, 0); else m.position.set(-0.05, -0.175, 0); });
    U.slide = sl; U.mag = mg; const b = new THREE.Box3().setFromObject(sl); U.axisY = b.max.y - 0.0005; U.eyeZ = b.max.z - 0.01; U.muzzle = b.min.z - 0.04; U.right = [0, -0.05, 0.055]; U.left = [-0.012, -0.06, 0.03]; U.magAt = [0, -0.12, 0.07]; U.eject = [0.015, 0.045, 0.0];
  }
  fire(def) {
    const s = this.s, a = s.ads, big = Math.min(1.6, def.recoil / 0.0125 * 0.55 + 0.4), sc = this.U.magnified ? 1 - 0.85 * a : 1; s.vz += 0.95 * big * (1 - a * 0.45) * sc; s.vr += (2.1 * big * (1 - a * 0.72)) * sc; s.vy += (Math.random() - 0.5) * 1.7 * big * (1 - a * 0.6) * sc; s.act = def.action ? 60 / def.rpm * 0.92 : 0; s.actD = s.act; s.actK = def.action; s.slideBack = 1;
  }
  reload(d, empty) { this.s.re = this.s.rd = d; this.s.empty = empty; this.s.k0 = 0; } cancel() { this.s.re = 0; } melee(kind = 0) { const s = this.s; if (this.id === 'knife') { s.cutK = kind === 2 ? 2 : s.cutK === 0 && s.t - s.cutAt < 1.4 ? 1 : 0; s.cut = s.cutD = kind === 2 ? 0.85 : 0.46; s.cutAt = s.t; } else s.melee = 0.4; } throwNade() { this.s.nade = 0.42; this.s.re = 0; } land(v) { this.s.land = Math.min(0.05, v * 0.006); }
  busy() { return this.s.re > 0 || this.s.sw > 0.12 || this.s.melee > 0 || this.s.nade > 0; }

  update(dt, st) {
    const s = this.s; this.root.visible = st.visible; if (!st.visible || !this.gun) { s.raw = s.ads = 0; this.scope.k = 0; return; }
    const J = this.U.joints; if (J?.todo && work(J, 2)) setJoints(J); this.loader.visible = this.shell.visible = false; s.t = (s.t || 0) + dt; if (this.id === 'knife') return this.blade(dt, st, s); if (this.U.item) return this.item(dt, st, s); const U = this.U, pistol = U.isPistol, want = st.ads && !this.busy() ? 1 : 0, rate = dt / Math.max(0.08, st.adsTime || 0.3); s.raw = want ? Math.min(1, s.raw + rate) : Math.max(0, s.raw - rate * 1.25); const a = s.ads = s.raw * s.raw * (3 - 2 * s.raw), h = 1 - a;
    for (let n = Math.ceil(dt / 0.008), d = dt / n; n--;) { s.vz += (-520 * s.kz - 34 * s.vz) * d; s.kz += s.vz * d; s.vr += (-330 * s.kr - 25 * s.vr) * d; s.kr += s.vr * d; s.vy += (-300 * s.ky - 24 * s.vy) * d; s.ky += s.vy * d; }
    const sk = Math.min(1, dt * 11); s.sx += (Math.max(-60, Math.min(60, st.mdx)) * 0.00075 - s.sx) * sk; s.sy += (Math.max(-60, Math.min(60, st.mdy)) * 0.00075 - s.sy) * sk; s.lean += ((st.lean || 0) - s.lean) * Math.min(1, dt * 10); s.land *= Math.exp(-7 * dt); s.air += ((st.air ? 1 : 0) - s.air) * Math.min(1, dt * 8); s.bob = st.phase || 0;
    const mv = Math.min(1, st.speed / 4.6), ba = mv * h, t = performance.now() / 1000, br = h, run = st.speed > 3.6 && !st.ads ? h : 0; s.run = (s.run || 0) + (run - (s.run || 0)) * Math.min(1, dt * 7);
    s.sw = Math.max(0, s.sw - dt); s.melee = Math.max(0, s.melee - dt); s.nade = Math.max(0, s.nade - dt); const sw = sm(0, 0.5, s.sw);
    const kind = U.optic.kind, hp = _a.set(pistol ? 0.085 : 0.122, pistol ? -0.125 : -0.172 - (st.crouch ? 0.008 : 0), pistol ? -0.38 : -0.35), ap = _b.set(0, -U.axisY, -(RELIEF[kind] * (pistol ? 1.75 : 1)) - U.eyeZ), p = this.hold.position.copy(hp).lerp(ap, a); p.y -= Math.sin(a * Math.PI) * 0.012;
    let rx = 0, ry = 0, rz = 0; p.x += Math.sin(s.bob) * 0.009 * ba - s.sx * h * 0.8; p.y += -Math.abs(Math.cos(s.bob)) * 0.009 * ba + Math.sin(t * 1.5) * 0.0012 * br + s.sy * h * 0.8 - sw * 0.2 - s.land * (h * 0.85 + 0.15) + s.air * 0.012 * h - s.run * 0.012; p.z += s.kz * (0.35 + h * 0.65) + s.run * 0.01;
    rx += s.kr * (0.03 + h * 0.29) - sw * 0.9 + s.sy * 0.9 * h - s.land * 1.5 * h - s.run * 0.05; ry += s.ky * 0.12 * h - s.sx * 1.2 * h + s.run * 0.1; rz += -s.lean * 0.12 * h + 0.03 * h + Math.sin(s.bob) * 0.012 * ba - s.sx * 0.8 * h + s.run * 0.06;
    for (const k of PARTS) if (U[k]) { U[k].position.copy(U[k].userData.p); U[k].rotation.set(0, 0, 0); U[k].visible = true; }
    // hand targets in gun space
    const L = V(U.left[0], U.left[1], U.left[2]), Lf = pistol ? V(0.55, -0.15, -0.8) : V(0.55, 0.28, -0.8), Ln = pistol ? V(1, 0, 0.3) : V(0.35, 0.93, 0), Lo = pistol ? V(-0.055, -0.012, 0.075) : V(-0.052, -0.052, 0.072), Rg = V(U.right[0] + 0.03, U.right[1] + 0.028, U.right[2] + 0.085), Rf = V(-0.1, -0.3, -1), Rn = V(-1, 0, 0.05); L.add(Lo);
    if (s.slideBack > 0) { s.slideBack = Math.max(0, s.slideBack - dt * 13); const k = Math.sin(s.slideBack * Math.PI); if (U.slide) U.slide.position.z += k * 0.032; else if (U.bolt && !WEAPONS[this.id].action) U.bolt.position.z += k * 0.045; }
    if (U.slide && st.empty && s.re <= 0) U.slide.position.z += 0.03;
    if (s.act > 0) {                                                    // pump / bolt cycle
      s.act = Math.max(0, s.act - dt); const k = 1 - s.act / s.actD;
      if (s.actK === 'pump') { const m = sm(0.25, 0.45, k) * (1 - sm(0.5, 0.72, k)); U.pump.position.z += m * 0.085; L.z += m * 0.085; rx += m * 0.05 * h; rz += m * 0.05; p.y -= m * 0.008; }
      else if (U.bolt) { const up = sm(0.2, 0.3, k) * (1 - sm(0.72, 0.82, k)), m = sm(0.3, 0.46, k) * (1 - sm(0.52, 0.7, k)), hn = sm(0.08, 0.2, k) * (1 - sm(0.84, 0.97, k)); U.bolt.rotation.z = up * 1.1; U.bolt.position.z += m * 0.075; const b = U.bolt.position; Rg.lerp(V(b.x + 0.07, b.y - 0.01 + up * 0.05, b.z + 0.075), hn); Rf.lerp(V(-0.5, 0.1, -0.85), hn); Rn.lerp(V(-0.4, -0.9, 0), hn); rz -= hn * 0.07 * (h * 0.7 + 0.3); p.y -= hn * 0.004 * h; }
    }
    s.tilt += ((s.re > 0 && this.id === 'shotgun' ? 1 : 0) - s.tilt) * Math.min(1, dt * 9);
    if (s.re > 0 || s.tilt > 0.01) this.anim(s, U, pistol, L, Lf, Ln, Lo, Rg, Rf, Rn, (dx, dy, dz, a1, a2, a3) => { p.x += dx; p.y += dy; p.z += dz; rx += a1; ry += a2; rz += a3; }, dt);
    if (s.melee > 0) { const k = 1 - s.melee / 0.4, m = sm(0, 0.35, k) * (1 - sm(0.45, 1, k)); p.z -= m * 0.2; p.x -= m * 0.06; rx -= m * 0.2; ry += m * 0.7; rz += m * 0.5; }
    if (st.work) { const w = s.work = Math.min(1, (s.work || 0) + dt * 5); p.y -= w * 0.16; rx -= w * 0.5; rz += w * 0.25; } else if (s.work > 0) { s.work = Math.max(0, s.work - dt * 4); p.y -= s.work * 0.16; rx -= s.work * 0.5; rz += s.work * 0.25; }      // hands busy on the ground
    s.near = (s.near || 0) + ((s.re > 0 ? 0 : st.near || 0) - (s.near || 0)) * Math.min(1, dt * 9); if (s.near > 0.001) { const n = s.near * h; p.z += n * 0.085; p.y -= n * 0.03; rx += n * 0.4; ry += n * 0.16; }      // a wall right in front: muzzle up, elbows in
    this.hold.rotation.set(rx, ry, rz, 'YXZ');
    // hands: gun space → camera space
    if (this.arm) { const q = _q.setFromEuler(this.hold.rotation), A = this.arm; A.R.p.copy(Rg).applyQuaternion(q).add(p); A.R.f.copy(Rf).applyQuaternion(q); A.R.n.copy(Rn).applyQuaternion(q); A.L.p.copy(L).applyQuaternion(q).add(p); A.L.f.copy(Lf).applyQuaternion(q); A.L.n.copy(Ln).applyQuaternion(q);
      if (this.loader.visible) { this.loader.position.copy(A.L.p).addScaledVector(A.L.f, 0.15).addScaledVector(A.L.n, 0.034); this.loader.quaternion.copy(q); } if (this.shell.visible) this.shell.position.copy(A.L.p).addScaledVector(A.L.f, 0.145).addScaledVector(A.L.n, 0.034), this.shell.quaternion.copy(q); A.R.wrist = A.L.wrist = 0; A.R.pose = 'grip'; A.L.pose = this.shell.visible || this.loader.visible ? 'pinch' : pistol && !(s.re > 0) ? 'wrap' : 'hold'; A.update(s.ads); }
    // optics
    const u = this.lens.material.uniforms, w = this.win.material.uniforms; w.uTan.value.set(st.tan * this.aspect, st.tan); u.ads.value = w.ads.value = a; this.scope.k = U.magnified ? sm(0.3, 0.75, a) : 0;
    if (U.magnified) { _a.set(0, U.axisY, U.eyeZ).applyEuler(this.hold.rotation).add(p); const z = -_a.z * TV; this.scope.cx = _a.x / z; this.scope.cy = _a.y / z; u.off.value.set(this.scope.cx, this.scope.cy).divideScalar(this.scope.R); this.scope.r = U.eyeR / z; }
  }

  // The knife: held low with the point up, two slashes that alternate, and a stab
  blade(dt, st, s) {
    const p = this.hold.position, A = this.arm, t = performance.now() / 1000, sk = Math.min(1, dt * 11), run = st.speed > 3.2 ? 1 : 0; s.raw = s.ads = this.scope.k = 0; s.sw = Math.max(0, s.sw - dt); s.cut = Math.max(0, (s.cut || 0) - dt); s.run = (s.run || 0) + (run - (s.run || 0)) * Math.min(1, dt * 6); s.land *= Math.exp(-7 * dt); s.bob = st.phase || 0; s.air += ((st.air ? 1 : 0) - s.air) * Math.min(1, dt * 8);
    s.sx += (Math.max(-60, Math.min(60, st.mdx)) * 0.00075 - s.sx) * sk; s.sy += (Math.max(-60, Math.min(60, st.mdy)) * 0.00075 - s.sy) * sk; s.lean += ((st.lean || 0) - s.lean) * Math.min(1, dt * 10);
    const mv = Math.min(1, st.speed / 4.6), sw = sm(0, 0.5, s.sw), swing = Math.sin(s.bob), k = s.cut > 0 ? 1 - s.cut / s.cutD : 1, work = s.work = Math.max(0, Math.min(1, (s.work || 0) + (st.work ? dt * 5 : -dt * 4)));
    // [time, ease, x, y, z, pitch, yaw, roll] on top of the way it is carried
    const C = [
      [[0, 's', 0, 0, 0, 0, 0, 0], [0.2, 'o', 0.05, 0.055, 0.04, 0.15, -0.5, -0.55], [0.46, 'i', -0.17, 0.0, -0.13, -0.62, 0.75, 0.95], [0.6, 'o', -0.25, -0.045, -0.06, -0.6, 1.0, 1.15], [1, 's', 0, 0, 0, 0, 0, 0]],
      [[0, 's', 0, 0, 0, 0, 0, 0], [0.22, 'o', -0.23, 0.0, -0.01, -0.3, 1.15, 0.75], [0.48, 'i', -0.02, 0.035, -0.14, -0.5, 0.1, -0.35], [0.62, 'o', 0.07, 0.03, -0.05, -0.35, -0.5, -0.7], [1, 's', 0, 0, 0, 0, 0, 0]],
      [[0, 's', 0, 0, 0, 0, 0, 0], [0.24, 'o', 0.02, 0.0, 0.1, -0.3, -0.12, -0.1], [0.36, 'i', -0.07, 0.008, -0.17, -0.7, 0.1, 0.32], [0.5, 'o', -0.072, 0.006, -0.155, -0.66, 0.08, 0.36], [1, 's', 0, 0, 0, 0, 0, 0]],
    ][s.cutK || 0], [x, y, z, a, b, c] = track(k, C), h = s.run * (1 - Math.min(1, s.cut * 5));
    p.set(0.13 + x + h * 0.012 - s.sx * 0.8 + Math.sin(s.bob) * 0.008 * mv, -0.112 + y - h * 0.03 - sw * 0.26 - s.land + s.air * 0.015 + s.sy * 0.8 + Math.sin(t * 1.5) * 0.0016 - work * 0.2 + (h ? swing * 0.022 * h : -Math.abs(Math.cos(s.bob)) * 0.008 * mv), -0.335 + z + h * swing * 0.05);
    this.hold.rotation.set(-0.34 + a + s.sy * 0.9 - sw * 1.1 + h * (swing * 0.16 - 0.12) - work * 0.5, 0.42 + b - s.sx * 1.2 - sw * 0.5, 0.3 + c - s.lean * 0.12 - s.sx * 0.8 + sw * 0.6, 'YXZ'); const q = _q.setFromEuler(this.hold.rotation); this.gun.visible = true;
    if (A) {
      A.R.p.set(0.028, -0.049, 0.08).applyQuaternion(q).add(p); A.R.f.set(0, 0.407, -0.914).applyQuaternion(q); A.R.n.set(-1, 0, 0).applyQuaternion(q); A.R.pose = 'fist'; A.R.wrist = A.L.wrist = 0.8;      // the handle lies across the palm, the forearm in line with the hand
      const g = s.cut > 0 ? Math.sin(k * Math.PI) : 0; A.L.p.set(-0.165 + g * 0.02, -0.178 - h * 0.02 - swing * h * 0.035 - sw * 0.12 - work * 0.1, -0.29 - swing * h * 0.075 + g * 0.05); A.L.f.set(0.42, 0.42, -0.85); A.L.n.set(0.75, -0.45, 0.2); A.L.pose = 'fist'; A.update(0);
    }
  }

  // Grenades and the device. st.cook: pin pulled and held back; st.plant: planting progress 0 → 1
  item(dt, st, s) {
    if (this.arm) this.arm.R.wrist = this.arm.L.wrist = 0; const U = this.U, t = performance.now() / 1000, p = this.hold.position, A = this.arm, dev = this.id === 'device'; s.raw = s.ads = this.scope.k = 0; s.sw = Math.max(0, s.sw - dt); s.nade = Math.max(0, s.nade - dt); s.melee = Math.max(0, s.melee - dt); const sw = sm(0, 0.5, s.sw), mv = Math.min(1, st.speed / 4.6);
    const sk = Math.min(1, dt * 11); s.sx += (Math.max(-60, Math.min(60, st.mdx)) * 0.00075 - s.sx) * sk; s.sy += (Math.max(-60, Math.min(60, st.mdy)) * 0.00075 - s.sy) * sk; s.land *= Math.exp(-7 * dt); s.bob = st.phase || 0; for (const k of PARTS) if (U[k]) { U[k].position.copy(U[k].userData.p); U[k].rotation.set(0, 0, 0); U[k].visible = true; }
    let rx = s.sy * 0.9, ry = -s.sx * 1.2, rz = 0; const sway = V(Math.sin(s.bob) * 0.008 * mv - s.sx * 0.8, -Math.abs(Math.cos(s.bob)) * 0.008 * mv + Math.sin(t * 1.5) * 0.0014 + s.sy * 0.8 - s.land - sw * 0.24, 0), q = _q, put = (o, x, y, z) => o.set(x, y, z).applyQuaternion(q).add(p);
    if (dev) {
      const k = st.plant || 0, n = typed(k), down = sm(0.86, 1, k), show = sm(0, 0.08, k); p.set(0.005, -0.112 - (1 - show) * 0.2 - down * 0.2, -0.365 - down * 0.06).add(sway); rx += -0.62 - down * 0.5; ry += 0.05; this.hold.rotation.set(rx, ry, rz, 'YXZ'); q.setFromEuler(this.hold.rotation);
      this.disp.set(k > 0.8 ? (Math.sin(t * 22) > -0.4 ? mmss(st.timer || 40) : '') : CODE.slice(0, n).join('') + '_'.repeat(CODE.length - n)); if (U.led) U.led.visible = k > 0.8 || Math.sin(t * 9) > 0.3;
      if (A) {
        const u = Math.min(CODE.length, Math.max(0, (k - 0.14) / 0.1)), i = Math.min(CODE.length - 1, Math.floor(u)), f = u - Math.floor(u), key = (d) => (d < 0 ? V(0.03, -0.02, 0.05) : V(-0.0215 + ((d - 1) % 3) * 0.0215, 0.0045 - Math.floor((d - 1) / 3) * 0.0148, 0.031)), done = sm(0.75, 0.84, k), a = key(i ? CODE[i - 1] : -1).lerp(key(CODE[i]), sm(0.15, 0.75, f)); a.z += 0.02 * (1 - sm(0.75, 0.97, f)) + done * 0.05; a.x += done * 0.09; a.y -= done * 0.05;
        const F = V(-0.42, 0.42, -0.8).normalize(), N = V(-0.25, -0.62, -0.62).normalize(); put(A.R.p, a.x, a.y, a.z); A.R.f.copy(F).applyQuaternion(q); A.R.n.copy(N).applyQuaternion(q); A.R.p.addScaledVector(A.R.f, -0.15).addScaledVector(A.R.n, -0.034); A.R.pose = 'pinch';
        put(A.L.p, -0.152, -0.105, 0.052); A.L.f.set(0.3, 0.62, -0.72).applyQuaternion(q); A.L.n.set(0.95, -0.05, -0.1).applyQuaternion(q); A.L.pose = 'hold'; A.update(0);
      }
      return;
    }
    // grenade: carried low, pin pulled with the left hand, arm drawn back while fire is held, then thrown
    s.pull = st.cook || s.nade > 0 ? Math.min(1, s.pull + dt / 0.26) : 0; s.cock += ((st.cook && s.pull > 0.55 ? 1 : 0) - s.cock) * Math.min(1, dt * (st.cook ? 11 : 30)); if (st.cook) s.from = s.cock; const k = s.nade > 0 ? 1 - s.nade / 0.42 : 0, c = s.nade > 0 ? (s.from || 0) * (1 - sm(0, 0.12, k)) : s.cock, tr = 0.0016 * s.cock;
    p.set(0.118, -0.118, -0.35).lerp(V(0.165, -0.022, -0.31), c); if (s.nade > 0) { const a = sm(0, 0.3, k), b = sm(0.3, 1, k); p.lerp(V(0.075, -0.045, -0.44), a * (1 - b)).lerp(V(0.1, -0.44, -0.34), b); rx -= a * 0.55; ry += a * 0.2; } p.add(sway); p.x += Math.sin(t * 31) * tr; p.y += Math.sin(t * 37) * tr;
    if (s.melee > 0) { const m = 1 - s.melee / 0.4, o = sm(0, 0.35, m) * (1 - sm(0.45, 1, m)); p.z -= o * 0.2; p.x -= o * 0.08; ry += o * 0.6; }
    rx += 0.12 + c * 0.5; rz += -0.16 - c * 0.25; ry += 0.25; this.hold.rotation.set(rx, ry, rz, 'YXZ'); q.setFromEuler(this.hold.rotation); const gone = s.nade > 0 && k > 0.28, u = s.pull, reach = sm(0, 0.42, u) * (1 - sm(0.75, 1, u)), out = sm(0.45, 0.85, u); this.gun.visible = !gone;
    if (U.pin) { U.pin.position.x -= out * 0.13; U.pin.position.y += out * 0.02; U.pin.rotation.z = out * 0.7; U.pin.visible = u < 0.9; }
    if (A) {
      put(A.R.p, 0.03, 0.012, 0.086); A.R.f.set(-0.1, -0.12, -1).applyQuaternion(q); A.R.n.set(-1, 0, 0.05).applyQuaternion(q); A.R.pose = 'grip';
      const F = V(0.82, 0.28, -0.5).normalize(), N = V(0.3, -0.85, 0.1).normalize(), r = U.pinY || (this.id === 'flash' ? 0.056 : 0.05); put(A.L.p, -0.028 - out * 0.13, r + out * 0.02, 0); A.L.f.copy(F).applyQuaternion(q); A.L.n.copy(N).applyQuaternion(q); A.L.p.addScaledVector(A.L.f, -0.145).addScaledVector(A.L.n, -0.034); A.L.pose = 'pinch';
      A.L.p.lerp(V(-0.17, -0.27, -0.3).add(sway), 1 - reach); A.L.f.lerp(V(0.3, 0.5, -0.8), 1 - reach); A.L.n.lerp(V(0.8, -0.2, 0.1), 1 - reach); A.update(0);
    }
  }

  // reload choreography, k runs 0 → 1 over the reload time
  anim(s, U, pistol, L, Lf, Ln, Lo, Rg, Rf, Rn, body, dt) {
    s.re = Math.max(0, s.re - dt); const k = s.re > 0 ? 1 - s.re / s.rd : 1, id = this.id, hold = L.clone(), was = s.k0; s.k0 = k; const at = (t) => t && was < t && k >= t;
    if (id === 'shotgun') {                                             // one shell at a time; the gun stays rolled over until the last one is in
      const o = s.tilt, P = U.port, [x, y, z, a] = track(k, [[0, 's', 0, 0.012, -0.05, 0], [0.12, 's', -0.012, -0.03, -0.02, 0.1], [0.42, 's', -0.1, -0.21, 0.16, 0.5], [0.72, 'o', -0.004, -0.034, 0.012, 0.12], [0.8, 's', 0, -0.012, 0, 0], [0.96, 'i', 0, 0.012, -0.05, 0], [1, 's', 0, 0.012, -0.05, 0]]);
      if (at(0.9)) { s.vr += 1.6; s.vz -= 0.12; } body(-0.05 * o, 0.115 * o, -0.03 * o, 0.18 * o, 0.2 * o, -0.62 * o); L.lerp(V(P[0] - 0.045 + x, P[1] - 0.075 + y, P[2] + 0.105 + z), o); Lf.lerp(V(0.3 + a * 0.3, 0.5 + a * 0.4, -0.8), o); Ln.lerp(V(0.45, 0.8, 0.15), o); this.shell.visible = o > 0.5 && k > 0.4 && k < 0.95; return;
    }
    if (id === 'revolver') {                                            // cylinder out, muzzle up to drop the cases, six in at once, cylinder shut
      const B = beats(id, s.empty), open = sm(B.out - 0.05, B.out, k) * (1 - sm(B.tap - 0.05, B.tap, k)); if (U.cyl) U.cyl.rotation.z = open * 1.55; if (at(B.out)) s.vy += 0.9; if (at(B.out + 0.1)) { s.vr -= 1.6; s.vz += 0.2; } if (at(B.inn)) { s.vr += 1.8; s.vz -= 0.2; } if (at(B.tap)) { s.vy -= 1.3; s.vr += 1.2; }
      body(...track(k, [[0, 's', 0, 0, 0, 0, 0, 0], [0.12, 's', -0.06, 0.07, -0.02, 0.15, 0.2, -0.25], [0.22, 's', -0.06, 0.085, 0, 0.95, 0.2, -0.3], [0.31, 's', -0.06, 0.08, 0, 0.85, 0.2, -0.3], [0.46, 's', -0.07, 0.085, -0.02, -0.12, 0.3, -0.35], [B.inn, 's', -0.07, 0.09, -0.03, -0.18, 0.32, -0.38], [B.tap, 's', -0.05, 0.06, -0.01, 0.1, 0.16, -0.12], [0.95, 's', 0, 0, 0, 0, 0, 0]]));
      const near = V(-0.075, -0.045, 0.075), fl = V(0.35, 0.6, -0.72).normalize(), nl = V(0.7, -0.35, -0.6).normalize(), z = 0.05 - 0.036 * sm(B.inn - 0.08, B.inn, k), ld = V(-0.0265, 0.016, z).addScaledVector(fl, -0.15).addScaledVector(nl, -0.034), low = V(-0.14, -0.36, 0.14), a = sm(0.02, 0.1, k), b = sm(0.24, 0.36, k), c = sm(0.38, 0.52, k), d = sm(B.inn + 0.02, B.tap - 0.03, k), e = sm(B.tap + 0.02, 0.95, k), f0 = Lf.clone(), n0 = Ln.clone();
      L.lerp(near, a).lerp(low, b).lerp(ld, c).lerp(near, d).lerp(hold, e); Lf.lerp(fl, Math.max(a * 0.5, c)).lerp(f0, Math.max(d, e)); Ln.lerp(nl, Math.max(a * 0.5, c)).lerp(n0, Math.max(d, e)); this.loader.visible = k > 0.34 && k < B.inn + 0.015; return;
    }
    const B = beats(id, s.empty), drop = falls(id, s.empty), M = U.magAt || [0, -0.17, -0.09], big = id === 'lmg' ? 1.25 : 1, sl = pistol ? 0.28 : 0.1, i = B.inn, end = B.rack || B.tap || i, back = Math.min(0.97, end + 0.2);
    // the gun: rolled towards the player so the magazine well shows, dipping as the hand works on it
    const [px, py, pz, ax, ay, az] = track(k, pistol
      ? [[0, 's', 0, 0, 0, 0, 0, 0], [0.13, 's', -0.07, 0.115, -0.03, 0.3, 0.42, -0.42], [i - 0.2, 's', -0.055, 0.08, -0.01, 0.18, 0.3, -0.26], [i - 0.04, 's', -0.072, 0.125, -0.035, 0.36, 0.44, -0.48], [i + 0.09, 's', -0.06, 0.1, -0.02, 0.24, 0.32, -0.32], [end + 0.04, 's', -0.03, 0.045, 0, 0.16, 0.12, -0.12], [back, 's', 0, 0, 0, 0, 0, 0]]
      : [[0, 's', 0, 0, 0, 0, 0, 0], [0.13, 's', -0.06, 0.112, -0.05, 0.2, 0.24, -0.5], [i - 0.2, 's', -0.045, 0.068, -0.03, 0.08, 0.15, -0.3], [i - 0.04, 's', -0.066, 0.128, -0.055, 0.25, 0.28, -0.58], [i + 0.09, 's', -0.058, 0.104, -0.05, 0.17, 0.22, -0.44], [end + 0.03, 's', B.rack ? -0.04 : -0.05, B.rack ? 0.07 : 0.09, -0.03, B.rack ? 0.09 : 0.15, 0.18, B.rack ? -0.12 : -0.38], [back, 's', 0, 0, 0, 0, 0, 0]]);
    body(px, py, pz, ax, ay, az);
    if (at(B.out)) { s.vr -= 1.4; s.vy += 0.7; } if (at(i)) { s.vr += 3.4; s.vz -= 0.3; s.vy -= 0.6; } if (at(B.tap)) { s.vr += 2; s.vz -= 0.12; } if (at(B.rack)) { s.vz += 0.35; s.vr -= 1.2; s.vy += 0.9; if (id === 'sniper') { s.act = s.actD = 0.95; s.actK = 'bolt'; } }
    // the magazine in the hand, as an offset from where it sits in the gun: [x, y, z, tilt]. It is changed while out of sight.
    const o = B.out, low = [-0.13 * big, -0.36 * big, 0.14, 0.6], m = track(k, [...(drop ? [[0.02, 's', ...low]] : [[o, 's', 0, 0, 0, 0], [o + 0.03, 's', 0, -0.014, 0.014 * sl * 3, pistol ? 0 : 0.12], [o + 0.13, 'i', ...low]]), [i - 0.27, 's', ...low], [i - 0.09, 'o', -0.018, -0.085, 0.085 * sl + 0.012, 0.2], [i - 0.045, 's', -0.003, -0.05, 0.05 * sl, 0.04], [i, 'i', 0, 0, 0, 0]]);
    const swap = i - 0.29, held = k > swap || !drop; if (U.mag) { const q = U.mag; if (held) { q.position.x += m[0]; q.position.y += m[1]; q.position.z += m[2]; q.rotation.x = m[3] * 0.8; q.visible = drop ? true : Math.abs(k - (o + i - 0.14) / 2) > 0.02; } else { const t = Math.max(0, k - o) * s.rd, y = 4.9 * t * t; q.position.y -= y; q.position.z += y * sl; q.position.x -= t * 0.12; q.rotation.x = t * 1.6; q.rotation.z = t * 0.9; q.visible = y < 0.7; } }
    // the left hand: leaves the handguard, works the magazine, taps it or pulls the handle, goes back
    const g = V(M[0] - (pistol ? 0.035 : 0.05) + m[0], M[1] - (pistol ? 0.025 : 0.05) + m[1], M[2] + (pistol ? 0.075 : 0.06) + m[2]); if (B.tap) g.y -= Math.sin(sm(i + 0.02, B.tap, k) * Math.PI) * 0.055;
    const on = sm(0.03, drop ? 0.2 : o - 0.03, k), off = sm(end + 0.05, back, k); L.copy(hold).lerp(g, on); const gf = pistol ? V(0.42, 0.78, -0.46) : V(0.3, 0.86, -0.4), gn = pistol ? V(0.86, -0.12, -0.48) : V(0.93, -0.2, -0.3), f0 = Lf.clone(), n0 = Ln.clone(); Lf.lerp(gf, on); Ln.lerp(gn, on);
    if (B.rack && id !== 'sniper') {
      const r = B.rack, go = sm(i + 0.03, r - 0.05, k), slap = id === 'rifle' || id === 'dmr' || id === 'bullpup', pull = slap ? 0 : sm(r - 0.04, r, k) * (1 - sm(r + 0.01, r + 0.035, k));
      if (pistol) { L.lerp(V(hold.x - 0.01, hold.y + 0.012, hold.z + 0.005), go); Lf.lerp(f0, go); Ln.lerp(n0, go); }
      else if (slap) { const hit = Math.sin(sm(r - 0.05, r + 0.05, k) * Math.PI); L.lerp(V(-0.1 + hit * 0.03, -0.02, 0.075), go); Lf.lerp(V(0.55, 0.5, -0.7), go); Ln.lerp(V(0.95, 0.05, 0.2), go); }
      else { L.lerp(id === 'lmg' ? V(-0.085, 0.0, 0.03 + pull * 0.075) : V(-0.075, 0.005, -0.1 + pull * 0.07), go); Lf.lerp(V(0.45, 0.35, -0.82), go); Ln.lerp(V(0.9, 0.3, 0.3), go); body(0, 0, pull * 0.02, pull * 0.05, 0, -pull * 0.08); }
      const shut = sm(r, r + 0.02, k); if (U.slide) U.slide.position.z += 0.03 * (1 - shut); if (U.bolt) U.bolt.position.z += slap ? 0.045 * (1 - shut) : pull * 0.06;
    }
    L.lerp(hold, off); Lf.lerp(f0, off); Ln.lerp(n0, off); void Lo; void Rg; void Rf; void Rn;
  }

  // place at the camera (after the camera is final for this frame)
  place(cam) { this.cam.matrixWorldInverse.copy(cam.matrixWorldInverse); G.uVmProj.value.copy(this.cam.projectionMatrix); this.root.position.copy(cam.position); this.root.quaternion.copy(cam.quaternion); this.root.updateMatrixWorld(true); }
  // a point on the gun, moved to where it appears in the world projection
  toWorld(x, y, z, cam, depth = 0.55) { const p = _a.set(x, y, z).applyMatrix4(this.hold.matrixWorld).applyMatrix4(cam.matrixWorldInverse), k = Math.tan(cam.fov * Math.PI / 360) / TV, d = Math.max(0.1, -p.z); return V(p.x / d * k * depth, p.y / d * k * depth, -depth).applyMatrix4(cam.matrixWorld); }
  muzzle(cam) { return this.toWorld(0, 0.045, this.U.muzzle, cam, 0.8); }
  eject(cam) { const e = this.U.eject; return this.toWorld(e[0], e[1], e[2], cam, 0.42); }
}
