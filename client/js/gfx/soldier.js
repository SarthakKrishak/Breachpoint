// Operators: a rigged soldier with idle/walk/run clips plus IK for hands, crouch and lean.
// The first-person view uses the arms of the same model with posed fingers.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { propMat } from './core.js';
import { get } from './load.js';
import { gunMesh } from './guns.js';

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), A = V(), B = V(), D = V(), E = V(), H = V(), T1 = V(), T2 = V(), T3 = V(), T4 = V(), P1 = V(), P2 = V(), FR = V(), FL = V(), QR = Q(), QL = Q(), q0 = Q(), q1 = Q(), q2 = Q(), q3 = Q(), M = new THREE.Matrix4(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const TINT = [0xd6c6a4, 0x8ba3c9];
let asset = null, loading = null;

export function loadSoldier() {
  return loading ||= get('/assets/models/soldier.glb').then((b) => new GLTFLoader().parseAsync(b, '')).catch((e) => { loading = null; throw e; }).then((g) => {
    const root = g.scene, box = new THREE.Box3().setFromObject(root), mats = []; let body, visor;
    root.traverse((o) => { if (!o.isSkinnedMesh) return; if (/visor/i.test(o.name)) visor = o; else body = o; for (const k of Object.keys(o.geometry.attributes)) if (/^uv./.test(k)) o.geometry.deleteAttribute(k); const m = o.material; m.map.anisotropy = 4; for (const t of [0, 1]) (mats[t] ||= {})[o === visor ? 'visor' : 'body'] = propMat({ d: m.map, n: m.normalMap }, { tint: TINT[t], metal: 0, rough: o === visor ? 0.2 : 1, nscale: 1.2 }); });
    const [frames, poses] = [simplify(root, body, visor), {}]; for (const c of g.animations) if (c.name !== 'TPose') poses[c.name] = sample(root, c);
    return asset = { scene: root, poses, frames, k: 1.8 / (box.max.y - box.min.y), minY: box.min.y, mats };
  });
}
// Fingers never move on their own, so their pose is baked into the mesh and their bones removed. The visor becomes a plain mesh on the head.
function simplify(root, body, visor) {
  const sk = body.skeleton; sk.pose(); root.updateMatrixWorld(true); const R = bone(root, 'RightHand'), L = bone(root, 'LeftHand'), rf = handFrame(R, true), lf = handFrame(L, false); curl(R, rf, GRIP); curl(L, lf, HOLD); root.updateMatrixWorld(true);
  const finger = (b) => /Hand(Thumb|Index|Middle|Ring|Pinky)/.test(b.name), home = (b) => { while (finger(b)) b = b.parent; return b; }, bi = body.bindMatrix.clone().invert(), rel = (h) => h.matrixWorld.clone().multiply(sk.boneInverses[sk.bones.indexOf(h)]).invert(), move = sk.bones.map((b, i) => finger(b) ? bi.clone().multiply(rel(home(b))).multiply(b.matrixWorld).multiply(sk.boneInverses[i]).multiply(body.bindMatrix) : null), keep = sk.bones.map((b, i) => i).filter((i) => !finger(sk.bones[i])), to = sk.bones.map((b) => keep.indexOf(sk.bones.indexOf(home(b))));
  const G = body.geometry, P = G.attributes.position, N = G.attributes.normal, I = G.attributes.skinIndex, W = G.attributes.skinWeight, v = V(), n = V(), a = V(), c = V(), t = V(), ix = new Uint8Array(I.count * 4), PP = new Float32Array(P.count * 3), NN = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); n.fromBufferAttribute(N, i); a.set(0, 0, 0); c.set(0, 0, 0); for (let k = 0; k < 4; k++) { const j = I.getComponent(i, k), w = W.getComponent(i, k); ix[i * 4 + k] = Math.max(0, to[j]); if (!w) continue; const m = move[j]; a.addScaledVector(m ? t.copy(v).applyMatrix4(m) : v, w); c.addScaledVector(m ? t.copy(n).transformDirection(m) : n, w); } a.toArray(PP, i * 3); c.normalize().toArray(NN, i * 3); }
  G.setAttribute('position', new THREE.BufferAttribute(PP, 3)); G.setAttribute('normal', new THREE.BufferAttribute(NN, 3)); G.setAttribute('skinIndex', new THREE.BufferAttribute(ix, 4));
  const bones = keep.map((i) => sk.bones[i]), inv = keep.map((i) => sk.boneInverses[i]); for (const h of [R, L]) for (const b of [...h.children]) if (finger(b)) h.remove(b); body.bind(new THREE.Skeleton(bones, inv), body.bindMatrix);
  const head = bone(root, 'Head'), vm = visor.bindMatrix.clone().premultiply(sk.boneInverses[sk.bones.indexOf(head)]), plain = new THREE.Mesh(visor.geometry.clone().applyMatrix4(vm), visor.material); plain.name = 'visor'; plain.geometry.deleteAttribute('skinIndex'); plain.geometry.deleteAttribute('skinWeight'); visor.parent.remove(visor); head.add(plain); body.name = 'body'; return { rf, lf };
}
// clips become tables of bone rotations, 30 per second
function sample(root, clip) {
  const bones = []; root.traverse((o) => { if (o.isBone) bones.push(o); }); clip = clip.clone(); clip.tracks = clip.tracks.filter((t) => root.getObjectByName(t.name.split('.')[0])); const mx = new THREE.AnimationMixer(root), act = mx.clipAction(clip), n = Math.max(2, Math.round(clip.duration * 30)), q = new Float32Array(n * bones.length * 4), hips = new Float32Array(n * 3); act.play();
  for (let f = 0; f < n; f++) { act.time = f / n * clip.duration; mx.update(0); bones.forEach((b, i) => { b.quaternion.toArray(q, (f * bones.length + i) * 4); if (b.name.endsWith('Hips')) b.position.toArray(hips, f * 3); }); } mx.stopAllAction(); mx.uncacheRoot(root); return { n, q, hips, dur: clip.duration };
}
const bone = (r, n) => r.getObjectByName('mixamorig' + n) || r.getObjectByName('mixamorig:' + n);
const wq = (b, out) => out.setFromRotationMatrix(M.extractRotation(b.matrixWorld));

// two-bone IK without touching matrices: `a` → `b` → `c` reaches `target`, bending toward `pole`. Leaves c's world rotation in q3.
function ik(a, b, c, target, pole, k, hand) {
  k = T1.setFromMatrixColumn(a.parent.matrixWorld, 0).length();                 // bones may be in centimetres
  wq(a.parent, q0); A.setFromMatrixPosition(a.parent.matrixWorld); T1.copy(a.position).multiplyScalar(k).applyQuaternion(q0); A.add(T1);
  const la = b.position.length() * k, lb = c.position.length() * k; D.subVectors(target, A); const d = Math.max(0.05, Math.min(la + lb - 0.004, D.length())); D.normalize();
  const x = (la * la - lb * lb + d * d) / (2 * d), h = Math.sqrt(Math.max(0, la * la - x * x)); E.subVectors(pole, A); E.addScaledVector(D, -E.dot(D)); if (E.lengthSq() < 1e-8) E.set(0, -1, 0); E.normalize();
  H.copy(A).addScaledVector(D, x).addScaledVector(E, h); B.copy(A).addScaledVector(D, d);
  q1.copy(q0).multiply(a.quaternion); T1.copy(b.position).normalize().applyQuaternion(q1); T2.subVectors(H, A).normalize(); q1.premultiply(q2.setFromUnitVectors(T1, T2)); a.quaternion.copy(q0).invert().multiply(q1);
  q2.copy(q1).multiply(b.quaternion); T1.copy(c.position).normalize().applyQuaternion(q2); T2.subVectors(B, H).normalize(); q2.premultiply(q3.setFromUnitVectors(T1, T2)); b.quaternion.copy(q1).invert().multiply(q2);
  if (hand) c.quaternion.copy(q2).invert().multiply(hand);
}
// finger and palm directions of a hand in its own space
function handFrame(h, right) { const f = (n) => h.children.find((c) => c.name.includes(n)).position, F = f('Middle1').clone().normalize(), l = f('Index1').clone().sub(f('Pinky1')), n = F.clone().cross(l).normalize().multiplyScalar(right ? -1 : 1); return new THREE.Matrix4().makeBasis(F, n, F.clone().cross(n)).invert(); }
const orient = (frame, f, n, out) => { T3.copy(f).normalize(); T4.copy(n).addScaledVector(T3, -n.dot(T3)).normalize(); M.makeBasis(T3, T4, T1.crossVectors(T3, T4)).multiply(frame); return out.setFromRotationMatrix(M); };
function curl(h, frame, amounts) {                                     // bend the fingers toward the palm
  const inv = frame.clone().invert(), axis = new THREE.Vector3(0, 0, 1).transformDirection(inv);
  h.traverse((b) => { const m = /Hand(Thumb|Index|Middle|Ring|Pinky)([123])$/.exec(b.name); if (!m) return; b.userData.rest ||= b.quaternion.clone(); const a = amounts[m[1]][m[2] - 1]; let q = Q(), p = b.parent; while (p !== h) { q.premultiply(p.userData.rest || p.quaternion); p = p.parent; } const ax = axis.clone().applyQuaternion(q.invert()); b.quaternion.copy(b.userData.rest).premultiply(new THREE.Quaternion().setFromAxisAngle(ax, a)); });
}
const GRIP = { Thumb: [0.25, 0.35, 0.3], Index: [0.45, 0.75, 0.4], Middle: [1.05, 1.25, 0.6], Ring: [1.1, 1.25, 0.6], Pinky: [1.15, 1.2, 0.6] }, HOLD = { Thumb: [0.1, 0.25, 0.2], Index: [0.75, 0.9, 0.5], Middle: [0.8, 0.95, 0.5], Ring: [0.85, 0.95, 0.5], Pinky: [0.9, 0.9, 0.5] };

export class Operator {
  constructor(tint = 0) {
    this.root = new THREE.Group(); this.body = new THREE.Group(); this.root.add(this.body); this.model = SkeletonUtils.clone(asset.scene); this.k = asset.k; this.model.scale.setScalar(asset.k); this.model.position.y = -asset.minY * asset.k; this.body.add(this.model);
    this.bones = []; this.model.traverse((o) => { if (o.isBone) { this.bones.push(o); o.quaternion._onChange(() => {}); } if (o.name === 'body' || o.name === 'visor') { (this.skins ||= []).push(o); o.frustumCulled = false; o.layers.enable(o.isSkinnedMesh ? 3 : 4); } });
    this.w = { Idle: 1, Walk: 0, Run: 0 }; this.tm = { Idle: Math.random() * 2, Walk: 0, Run: 0 };
    const b = this.b = {}; for (const n of ['Hips', 'Spine', 'Spine1', 'Spine2', 'Head', 'RightArm', 'RightForeArm', 'RightHand', 'LeftArm', 'LeftForeArm', 'LeftHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot']) b[n] = bone(this.model, n);
    // Bones draw nothing, but the renderer would look at every one of them in every pass. So they are hidden from it, and the visor, which hangs on the head, goes along by itself.
    { const v = this.skins.find((o) => o.name === 'visor'), head = b.Head; if (v && v.parent === head) { this.root.add(v); v.matrixAutoUpdate = v.matrixWorldAutoUpdate = false; v.onBeforeRender = () => { v.matrixWorld.copy(head.matrixWorld); }; b.Hips.visible = false; } }
    this.rf = asset.frames.rf; this.lf = asset.frames.lf;
    this.pitch = new THREE.Group(); this.pitch.position.set(0.1, 1.42, -0.12); this.body.add(this.pitch); this.gunId = null; this.dead = 0; this.dir = 0; this.kick = 0; this.up = 0; this.hot = 0; this.low = 0; this.lx = null; this.side = Math.random() < 0.5 ? -1 : 1; this.muzzle = V(); this.setTint(tint);
  }
  setTint(k) { if (this.tint === k) return; this.tint = k; for (const o of this.skins) o.material = asset.mats[k][o.name]; }      // 0 attacker, 1 defender
  setGun(id, skin = null) { if (this.gunId === id && this.skin === skin) return; this.gunId = id; this.skin = skin; if (this.gun) this.pitch.remove(this.gun); this.gun = gunMesh(id, null, true, skin); const I = this.gun.userData; this.item = !I.item ? null : id === 'device' ? [-0.1, -0.3, -0.36, -0.95] : id === 'knife' ? [0.1, -0.22, -0.3, -0.85] : [0.06, -0.24, -0.24, 0]; this.knife = id === 'knife'; this.gun.position.set(0, 0, -0.2); this.gun.traverse((o) => { if (o.isMesh) o.layers.enable(4); }); this.pitch.add(this.gun); }
  fire() { this.kick = this.hot = 1; } strike() { this.cut = 1; }      // cut: a blow, running down from 1
  // blend the clips straight into the bones
  pose(dt) {
    const B = this.bones, nb = B.length, W = this.w; let first = true, acc = 0; const hip = this.b.Hips.position; let hx = 0, hy = 0, hz = 0;
    for (const n in W) {
      const w = W[n], c = asset.poses[n]; this.tm[n] = (((this.tm[n] + dt * this.rate[n]) % c.dur) + c.dur) % c.dur; if (w < 0.01) continue; const f = this.tm[n] / c.dur * c.n, f0 = Math.floor(f) % c.n, f1 = (f0 + 1) % c.n, t = f - Math.floor(f), k0 = (1 - t) * w, k1 = t * w, Q = c.q, a = f0 * nb * 4, b = f1 * nb * 4; acc += w; hx += (c.hips[f0 * 3] * (1 - t) + c.hips[f1 * 3] * t) * w; hy += (c.hips[f0 * 3 + 1] * (1 - t) + c.hips[f1 * 3 + 1] * t) * w; hz += (c.hips[f0 * 3 + 2] * (1 - t) + c.hips[f1 * 3 + 2] * t) * w;
      for (let i = 0; i < nb; i++) { const q = B[i].quaternion, x = a + i * 4, y = b + i * 4; if (first) q._x = q._y = q._z = q._w = 0; const s0 = first || q._x * Q[x] + q._y * Q[x + 1] + q._z * Q[x + 2] + q._w * Q[x + 3] >= 0 ? k0 : -k0, s1 = (Q[x] * Q[y] + Q[x + 1] * Q[y + 1] + Q[x + 2] * Q[y + 2] + Q[x + 3] * Q[y + 3] >= 0 ? k1 : -k1) * (s0 < 0 ? -1 : 1); q._x += Q[x] * s0 + Q[y] * s1; q._y += Q[x + 1] * s0 + Q[y + 1] * s1; q._z += Q[x + 2] * s0 + Q[y + 2] * s1; q._w += Q[x + 3] * s0 + Q[y + 3] * s1; } first = false;
    }
    for (let i = 0; i < nb; i++) B[i].quaternion.normalize(); hip.set(hx / acc, hy / acc, hz / acc);
  }
  update(s, dt) {
    this.setGun(s.w, s.sk); const c = s.c || 0, pn = s.pn || 0, b = this.b, r = this.root; r.position.set(s.x, s.y, s.z); r.rotation.y = s.yaw; let sp = s.sp || 0;
    // which way are the feet going, relative to the aim?
    if (this.lx !== null && dt > 0) { const dx = s.x - this.lx, dz = s.z - this.lz; if (sp > 0.4 && dx * dx + dz * dz > 1e-7) { const cs = Math.cos(s.yaw), sn = Math.sin(s.yaw), f = -(dx * sn + dz * cs), q = dx * cs - dz * sn; let a = Math.atan2(-q, f); this.back = Math.abs(a) > 1.75; if (this.back) a -= Math.sign(a) * Math.PI; this.dir += (a - this.dir) * Math.min(1, dt * 9); } else if (sp <= 0.4) this.dir *= Math.exp(-8 * dt); } this.lx = s.x; this.lz = s.z;
    const run = s.al && sp > 3.2 && c < 0.5 ? 1 : 0, walk = s.al && sp > 0.35 && !run ? 1 : 0, k = Math.min(1, dt * 9); for (const [n, t] of [['Run', run], ['Walk', walk], ['Idle', 1 - run - walk]]) { this.w[n] += (t - this.w[n]) * k; (this.rate ||= {})[n] = n === 'Idle' ? 1 : (this.back ? -1 : 1) * (n === 'Walk' ? Math.max(0.5, Math.min(1.7, sp / 1.5)) : sp / 4.3); }
    this.pose(dt);
    const drop = c * 0.45 * (1 - pn); this.body.position.set(0, -drop + pn * 0.13, pn * 0.85); this.body.rotation.set(-pn * 1.5, 0, 0); this.kick *= Math.exp(-14 * dt);
    if (!s.al) {
      this.dead += dt; const t = Math.min(1, this.dead * 1.9), e = t * t * (3 - 2 * t), kn = Math.sin(Math.min(1, t * 1.4) * Math.PI) * 0.8; this.body.rotation.set(e * 1.5, 0, e * 0.35 * this.side); this.body.position.set(0, 0.11 * e, 0); if (this.gun) this.gun.visible = false;
      const pre = (o, ax, a) => o.quaternion.premultiply(q0.setFromAxisAngle(ax, a)); pre(b.LeftLeg, X, -kn * 0.8); pre(b.RightLeg, X, -kn); pre(b.Spine, X, e * 0.25); pre(b.Head, Y, e * 0.7 * this.side); pre(b.LeftArm, X, e * 0.7); pre(b.RightArm, X, e * 0.9); return;
    }
    this.dead = 0; this.gun.visible = true;
    // legs follow the movement, chest follows the aim
    if (Math.abs(this.dir) > 0.02 && pn < 0.5) { b.Hips.rotateY(this.dir * 0.85); b.Spine.rotateY(-this.dir * 0.45); b.Spine1.rotateY(-this.dir * 0.4); }
    // the gun: at the eye with the sights up, against the shoulder while walking, lowered across the chest on the run. A shot brings it up at once.
    const pt = s.pitch || 0, e = Math.min(1, dt * 11), gun = !this.item, U0 = this.gun.userData; this.hot = Math.max(0, this.hot - dt * 1.3); this.up += ((s.ads && gun && !s.rl ? 1 : 0) - this.up) * e; this.low += ((gun ? this.w.Run * (1 - Math.min(1, this.hot * 2)) * (1 - this.up) : 0) - this.low) * Math.min(1, dt * 7); const up = this.up, low = this.low, gx = 0.115 - up * 0.075, gy = gun ? 1.375 + (1.632 - (U0.axisY || 0.09) - 1.375) * up - low * 0.1 : 1.42;
    this.pitch.rotation.x = pt * (1 - low * 0.6) + pn * 1.5; this.gun.position.set(-low * 0.03, 0, -0.2 + this.kick * 0.035 + (U0.isPistol ? -0.1 - up * 0.08 : up * 0.05) + low * 0.06); this.gun.rotation.set(this.kick * 0.03 - low * 0.42, low * 0.62, low * 0.12, 'YXZ'); if (this.item) { const [x, y, z, a] = this.item, c = this.cock = (this.cock || 0) + ((s.ck > 0 ? 1 : 0) - (this.cock || 0)) * Math.min(1, dt * 10); this.gun.position.set(x + c * 0.12, y + c * 0.36, z + c * 0.3); this.gun.rotation.x = a; } this.cut = Math.max(0, (this.cut || 0) - dt * 2.6); if (this.cut > 0) { const k = 1 - this.cut, m = Math.sin(Math.min(1, k * 1.25) * Math.PI), w = k < 0.2 ? k * 5 : Math.max(0, 1 - (k - 0.2) * 1.6); this.gun.position.x += 0.14 * w * (this.item ? 1 : 0.2) - 0.24 * m; this.gun.position.y += 0.16 * m * (this.item ? 1 : 0.3); this.gun.position.z -= 0.26 * m; this.gun.rotation.y += 0.7 * m; b.Spine1.rotateY(-0.25 * w + 0.45 * m); } b.Spine1.rotateX(-pt * 0.18); b.Spine2.rotateX(-pt * 0.22); b.Head.rotateX(-pt * 0.35 - up * 0.1); if (up > 0.02) b.Head.rotateZ(-up * 0.13);
    r.updateMatrixWorld(true);
    if (Math.abs(s.l || 0) > 0.01 && pn < 0.5) { const a = s.l * 0.4; wq(b.Spine.parent, q0); T1.set(0, 0, -1).applyQuaternion(r.quaternion); q1.setFromAxisAngle(T1, a); q2.copy(q0).multiply(b.Spine.quaternion).premultiply(q1); b.Spine.quaternion.copy(q0.invert().multiply(q2)); this.pitch.position.set(gx + s.l * 0.3, gy - Math.abs(s.l) * 0.08, -0.12); b.Spine.updateMatrixWorld(true); this.pitch.updateMatrixWorld(true); } else { this.pitch.position.set(gx, gy, -0.12); this.pitch.updateMatrixWorld(true); }
    if (drop > 0.02) for (const [u, l, f, sd] of [['LeftUpLeg', 'LeftLeg', 'LeftFoot', -1], ['RightUpLeg', 'RightLeg', 'RightFoot', 1]]) { P1.setFromMatrixPosition(b[f].matrixWorld); P1.y = Math.max(s.y + 0.09, P1.y - 0 ); T2.set(0, 0, -1).applyQuaternion(r.quaternion); P1.addScaledVector(T2, (sd < 0 ? 0.2 : -0.16) * c * (1 - this.w.Run)); P2.setFromMatrixPosition(b[u].matrixWorld).addScaledVector(T2, 2); wq(b[f], q3); const keep = q3.clone(); ik(b[u], b[l], b[f], P1, P2, this.k, keep); }
    // hands
    const U = this.gun.userData, gm = this.gun.matrixWorld; wq(this.gun, q3); this.gq ||= Q(); this.gq.copy(q3); const gq = this.gq;
    this.muzzle.set(0, 0.045, U.muzzle).applyMatrix4(gm);
    const hq = this.hq ||= Q(); T1.set(0, -1, 0); const free = this.knife ? this.w.Run * (1 - Math.min(1, this.cut * 4)) : 0; if (free > 0.01) { FR.setFromMatrixPosition(b.RightHand.matrixWorld); wq(b.RightHand, QR); FL.setFromMatrixPosition(b.LeftHand.matrixWorld); wq(b.LeftHand, QL); }      // on the run with the knife the arms swing
    P2.setFromMatrixPosition(b.RightArm.matrixWorld).add(P1.set(0.5, -1, 0.1).applyQuaternion(r.quaternion)); orient(this.rf, P1.set(-0.12, -0.35, -1).applyQuaternion(gq), B.set(-1, 0, 0).applyQuaternion(gq), hq); T2.set(U.right[0] + 0.035, U.right[1] + 0.03, U.right[2] + 0.08).applyMatrix4(gm); if (free > 0.01) { q0.copy(hq).invert(); T2.lerp(FR, free); hq.slerp(QR, free); q0.premultiply(hq); q1.copy(gq).premultiply(q0); this.gun.parent.updateWorldMatrix(true, false); T1.set(U.right[0] + 0.035, U.right[1] + 0.03, U.right[2] + 0.08).applyQuaternion(q1); T1.subVectors(T2, T1); this.gun.position.copy(this.pitch.worldToLocal(T1)); wq(this.pitch, q0); this.gun.quaternion.copy(q0.invert().multiply(q1)); this.gun.updateMatrixWorld(true); } H.copy(T2); ik(b.RightArm, b.RightForeArm, b.RightHand, P1.copy(T2), P2, this.k, hq);
    P2.setFromMatrixPosition(b.LeftArm.matrixWorld).add(P1.set(-0.5, -1, 0).applyQuaternion(r.quaternion)); const pistol = U.isPistol; orient(this.lf, P1.set(...(pistol ? [0.5, -0.1, -0.85] : [0.5, 0.2, -0.85])).applyQuaternion(gq), B.set(...(pistol ? [1, 0, 0.3] : [0.3, 1, 0])).applyQuaternion(gq), hq); T2.set(U.left[0] - (pistol ? 0.05 : 0.055), U.left[1] - (pistol ? 0 : 0.045), U.left[2] + 0.075).applyMatrix4(gm); if (free > 0.01) { T2.lerp(FL, free); hq.slerp(QL, free); } ik(b.LeftArm, b.LeftForeArm, b.LeftHand, P1.copy(T2), P2, this.k, hq);
  }
}
