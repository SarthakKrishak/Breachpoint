// First-person gloves and sleeves (sculpted offline by tools/make_hands.mjs), placed by a small two-bone solver.
import * as THREE from 'three';
import { vmGunMat } from './core.js';
import { get } from './load.js';

const V = () => new THREE.Vector3(), X = V(), Y = V(), Z = V(), E = V(), D = V(), P = V(), M = new THREE.Matrix4();
const GLOVE = [1.55, 1.46, 1.3];      // worn leather, not the same black as the gun it holds
const CLOTH = [[0.36, 0.325, 0.255], [0.215, 0.25, 0.32]];             // sleeve colour per team (square roots of linear values)
// Browsers keep files under /assets/ for a day. The mark after the question mark is made from the content (tools/make_hands.mjs writes it), so new code never gets old hands.
const FILE = '/assets/models/hands.bin?f93db0a3';
let data = null, loading = null;
export const handsReady = () => !!data;
export function loadHands() {
  return loading ||= get(FILE).catch((e) => { loading = null; throw e; }).then((buf) => {
    const n = new DataView(buf).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), o = 4 + n, d = {};
    for (const [k, m] of Object.entries(h)) {
      const q = new Int16Array(buf, o + m.p, m.nv * 3), nr = new Int8Array(buf, o + m.n, m.nv * 3), c = new Uint8Array(buf, o + m.c, m.nv * 4), ix = new Uint16Array(buf, o + m.i, m.ni);
      const make = (s, tint) => {
        const p = new Float32Array(q.length), nn = new Int8Array(nr), cc = new Uint8Array(c), mr = new Uint8Array(m.nv * 2), I = new Uint16Array(ix); for (let i = 0; i < p.length; i++) p[i] = q[i] / 65536;
        for (let i = 0; i < m.nv; i++) { p[i * 3] *= s; nn[i * 3] *= s; for (let a = 0; a < 3; a++) cc[i * 4 + a] = Math.min(255, c[i * 4 + a] * (tint || GLOVE)[a]); mr[i * 2 + 1] = tint ? 238 : c[i * 4 + 3] === 1 ? 175 : 215; }
        if (s < 0) for (let i = 0; i < I.length; i += 3) { const t = I[i]; I[i] = I[i + 1]; I[i + 1] = t; }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nn, 3, true)); g.setAttribute('tint', new THREE.BufferAttribute(cc, 4, true)); g.setAttribute('mr', new THREE.BufferAttribute(mr, 2, true)); g.setAttribute('uv', new THREE.BufferAttribute(new Uint8Array(m.nv * 2), 2)); g.setIndex(new THREE.BufferAttribute(I, 1)); return g;
      };
      d[k] = k === 'sleeve' ? CLOTH.map((t) => make(1, t)) : { R: make(1), L: make(-1) };
    }
    return data = d;
  });
}

// R/L: { p wrist position, f finger direction, n palm direction, pose, wrist: 0 … 1 how straight the wrist is kept } in camera space
export class Arms {
  constructor() {
    this.root = new THREE.Group(); this.side = {};
    for (const s of ['R', 'L']) { const hand = new THREE.Mesh(data.grip[s], vmGunMat), sleeve = new THREE.Mesh(data.sleeve[0], vmGunMat); for (const m of [hand, sleeve]) { m.layers.set(1); m.frustumCulled = false; m.renderOrder = -2; m.userData.shared = true; this.root.add(m); } this.side[s] = { hand, sleeve }; this[s] = { p: V(), f: V(), n: V(), pose: s === 'R' ? 'grip' : 'hold' }; }
  }
  set team(t) { for (const s of ['R', 'L']) this.side[s].sleeve.geometry = data.sleeve[t]; }
  update(ads) {
    for (const s of ['R', 'L']) {
      const o = this[s], { hand, sleeve } = this.side[s], r = s === 'R'; hand.geometry = (data[o.pose] || data.grip)[s];
      Z.copy(o.f).normalize().negate(); Y.copy(o.n).negate(); Y.addScaledVector(Z, -Y.dot(Z)).normalize(); X.crossVectors(Y, Z); hand.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z)); hand.position.copy(o.p);
      // elbow: bent down and outwards from a shoulder beside the camera
      P.set(r ? 0.19 : -0.17, -0.24 - ads * 0.015, r ? 0.14 : 0.06); D.subVectors(o.p, P); const d = Math.min(0.57, D.length()), h = Math.sqrt(Math.max(0, 0.29 * 0.29 - d * d / 4)); D.normalize(); E.set(r ? 0.42 : -0.6, -1, 0.1); E.addScaledVector(D, -E.dot(D)).normalize();
      P.addScaledVector(D, d / 2).addScaledVector(E, h); Z.subVectors(P, o.p).normalize(); if (o.wrist) { Z.lerp(D.copy(o.f).normalize().negate(), o.wrist); Z.y = Math.min(Z.y, -0.22); Z.normalize(); }      // the elbow always stays below the hand
      Y.addScaledVector(Z, -Y.dot(Z)).normalize(); X.crossVectors(Y, Z); sleeve.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z)); sleeve.position.copy(o.p);
    }
  }
}
