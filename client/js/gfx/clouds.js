// Smoke clouds and burning ground on the screen. Which cells they fill comes from shared/zones.js, so the picture and the rules agree. The smoke
// itself is drawn by every material (smoke() in core.js) from one small 3D texture that holds how dense it is in each cell of the map.
import * as THREE from 'three';
import { G } from './core.js';
import { SMOKE, FIRE, smokeCells, smokeFront, fireCells } from '/shared/zones.js';
import { DT } from '/shared/constants.js';
import { DECALS } from './sprites.js';

const S = SMOKE.cell, MAX = 4, R = Math.random;

export class Clouds {
  constructor(fx) { this.fx = fx; this.on = new Map(); this.tex = null; this.at = 0; this.sig = ''; }
  map(map, world) {
    this.clear(); this.world = world; const [x0, z0, x1, z1] = this.bounds = map.bounds, nx = this.nx = Math.ceil((x1 - x0) / S), nz = this.nz = Math.ceil((z1 - z0) / S), ny = this.ny = SMOKE.levels + 1;      // the level on top stays empty
    this.tex?.dispose(); const t = this.tex = new THREE.Data3DTexture(new Uint8Array(nx * ny * nz), nx, ny, nz); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
    G.uSmoke.value = t; G.uSmokeOrg.value.set(x0, 0, z0); G.uSmokeInv.value.set(1 / (nx * S), 1 / (ny * S), 1 / (nz * S));
  }
  clear() { this.on.clear(); G.uSmokeN.value = 0; if (this.tex && this.sig) { this.tex.image.data.fill(0); this.tex.needsUpdate = true; } this.sig = ''; }

  // list: [[id, kind, x, y, z, from, until], …] with times in simulation steps, tick: the step that is being drawn
  sync(list, tick, dt, eye) {
    if (!list.length && !this.on.size) return; const seen = this.seen ||= new Set(); seen.clear();
    for (const z of list) {
      const [id, kind, x, y, w, at, end] = z; seen.add(id); let o = this.on.get(id);
      if (!o) { o = { kind, x, y, z: w, at, end, ...(kind ? { cells: fireCells(this.world, x, y, w) } : smokeCells(this.world, this.bounds, x, y, w)), next: 0 }; this.on.set(id, o); if (kind) this.scorch(o); }
      o.end = end;
    }
    for (const id of this.on.keys()) if (!seen.has(id)) this.on.delete(id);
    this.smoke(tick); this.fire(tick, dt, eye);
  }

  smoke(tick) {
    const L = this.live ||= []; L.length = 0; for (const o of this.on.values()) if (!o.kind && L.length < MAX) { const age = (tick - o.at) * DT, left = (o.end - tick) * DT; o.f = smokeFront(o, Math.max(0, age)); o.k = Math.max(0, Math.min(1, left / SMOKE.fade)); L.push(o); }
    G.uSmokeN.value = L.length; const sig = L.map((o) => o.x + ',' + o.f.toFixed(1) + ',' + o.k.toFixed(2)).join(); if (sig === this.sig) return; const now = performance.now(); if (now - this.at < 40 && L.length) return; this.at = now; this.sig = sig;
    const d = this.tex.image.data; d.fill(0); L.forEach((o, i) => {
      const own = SMOKE.levels, up = this.ny; for (let n = 0; n < o.cells.length; n++) { const c = o.cells[n], v = Math.min(1, (o.f - o.ways[n]) / 0.9) * o.k; if (v <= 0) continue; const k = Math.floor(c / (this.nx * own)), r = c - k * this.nx * own, j = Math.floor(r / this.nx), q = (k * up + j) * this.nx + r - j * this.nx; d[q] = Math.max(d[q], v * 255); }
      G.uSmokeLo.value.set([o.min[0] - 0.5, o.min[1] - 0.1, o.min[2] - 0.5], i * 3); G.uSmokeHi.value.set([o.max[0] + 0.5, o.max[1] + 0.5, o.max[2] + 0.5], i * 3);
    }); this.tex.needsUpdate = true;
  }

  scorch(o) { for (let i = 0; i < o.cells.length; i += 5) { const [x, y, z] = o.cells[i]; this.fx.decal(x, y, z, 0, 1, 0, DECALS.scorch, 1.5 + R()); } }
  fire(tick, dt, eye) {
    let best = null, bd = 1e9;
    for (const o of this.on.values()) {
      if (!o.kind || !o.cells.length) continue; const age = (tick - o.at) * DT, left = (o.end - tick) * DT, far = age / FIRE.grow * 5, live = o.cells.filter((c) => c[3] <= far); if (!live.length || left <= 0) continue;
      const k = Math.min(1, left / 1.2), d = Math.hypot(o.x - eye.x, o.z - eye.z), f = this.fx; o.next += dt * (d > 30 ? 45 : 105) * (0.25 + 0.75 * live.length / FIRE.count) * k;
      while (o.next > 1) {
        o.next--; const c = live[Math.floor(R() * live.length)], x = c[0] + (R() - 0.5) * FIRE.cell, z = c[2] + (R() - 0.5) * FIRE.cell, big = (0.5 + R() * R() * 0.95) * (0.55 + 0.45 * k) * (c[3] > 2.2 ? 0.75 : 1);
        f.part(6, x, c[1] - 0.07, z, (R() - 0.5) * 0.25, 0.25 + R() * 0.35, (R() - 0.5) * 0.25, big * 0.8, big, 0.38 + R() * 0.45, 0, 0, 1, 1, 1, 0.95);
        if (R() < 0.07) f.smoke(x, c[1] + 0.9, z, 0x2c2926, 1.3 + R(), 1.5 + R(), 0.22, (R() - 0.5) * 0.4, 1.3 + R(), (R() - 0.5) * 0.4, 0.4); if (R() < 0.09) f.part(1, x, c[1] + 0.3, z, (R() - 0.5) * 1.2, 1.4 + R() * 2, (R() - 0.5) * 1.2, 0.008, 0.003, 0.7 + R() * 0.8, -0.6, 0.6, 7, 2.6, 0.6, 1);
      }
      if (d < bd) { bd = d; best = [o, k]; }
    }
    if (best) { const [o, k] = best, t = performance.now() / 1000, w = (6.5 + Math.sin(t * 13) * 0.7 + Math.sin(t * 29 + 1) * 0.6 + R() * 0.5) * k; this.fx.light(o.x + Math.sin(t * 7) * 0.15, o.cells[0][1] + 0.75, o.z + Math.cos(t * 9) * 0.15, w, w * 0.44, w * 0.12, 0.09); }
    this.burning = best && best[0];
  }
}

// a tile of soft noise that repeats without a seam
export function noise3(n = 32) {
  let s = 7; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }, out = new Float32Array(n * n * n), sm = (t) => t * t * (3 - 2 * t);
  for (const [o, w] of [[4, 0.52], [8, 0.3], [16, 0.18]]) {
    const g = new Float32Array(o * o * o).map(() => r()), at = (x, y, z) => g[((z % o) * o + (y % o)) * o + (x % o)], k = o / n;
    for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { const X = Math.floor(x * k), Y = Math.floor(y * k), Z = Math.floor(z * k), a = sm(x * k - X), b = sm(y * k - Y), c = sm(z * k - Z), m = (p, q, t) => p + (q - p) * t; out[i] += w * m(m(m(at(X, Y, Z), at(X + 1, Y, Z), a), m(at(X, Y + 1, Z), at(X + 1, Y + 1, Z), a), b), m(m(at(X, Y, Z + 1), at(X + 1, Y, Z + 1), a), m(at(X, Y + 1, Z + 1), at(X + 1, Y + 1, Z + 1), a), b), c); }
  }
  let lo = 1e9, hi = -1e9; for (const v of out) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const t = new THREE.Data3DTexture(new Uint8Array(out.map((v) => (v - lo) / (hi - lo) * 255)), n, n, n); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}
