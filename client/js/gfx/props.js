// Turns the map's collision boxes into detailed scenery. Everything keeps the footprint of its box, so
// what you see is what stops bullets. Scanned props are instanced; the rest is built with Geo.
import * as THREE from 'three';
import { get } from './load.js';
import { propMat, loadTex } from './core.js';

// ───────── packed prop files (see tools/pack_props.mjs)
const cache = new Map();
export function loadProp(id) {
  if (!cache.has(id)) cache.set(id, (async () => {
    const buf = await get(`/assets/props/${id}/model.bin`), n = new DataView(buf).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), box = new THREE.Box3(), tex = new Map();
    const T = (f, s) => { if (!f) return Promise.resolve(null); if (!tex.has(f)) tex.set(f, loadTex(`/assets/props/${id}/${f}`, s)); return tex.get(f); };
    const parts = await Promise.all(h.parts.map(async (p) => {
      let o = 4 + n + p.off; const al = (v) => v + (4 - (v % 4)) % 4, g = new THREE.BufferGeometry();
      const q = new Uint16Array(buf, o, p.nv * 3); o += al(p.nv * 6); const uv = new Uint16Array(buf, o, p.nv * 2); o += al(p.nv * 4); const nr = new Int8Array(buf, o, p.nv * 3); o += al(p.nv * 3); const ix = new Uint16Array(buf, o, p.ni);
      const P = new Float32Array(p.nv * 3), U = new Float32Array(p.nv * 2); for (let i = 0; i < P.length; i++) P[i] = p.po[i % 3] + q[i] / 65535 * p.ps[i % 3]; for (let i = 0; i < U.length; i++) U[i] = p.uo[i % 2] + uv[i] / 65535 * p.us[i % 2];
      g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(nr), 3, true)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(ix), 1));
      g.computeBoundingBox(); box.union(g.boundingBox); let lo = null; if (p.lo) { lo = new THREE.BufferGeometry(); for (const k in g.attributes) lo.setAttribute(k, g.attributes[k]); lo.setIndex(new THREE.BufferAttribute(new Uint16Array(new Uint16Array(buf, 4 + n + p.lo.off, p.lo.ni)), 1)); lo.boundingBox = g.boundingBox; }      // the same points with fewer triangles (tools/prop_lod.mjs)
      const [d, nn, a] = await Promise.all([T(p.tex.d, true), T(p.tex.n), T(p.tex.a)]);
      return { name: p.name, geo: g, lo, mat: propMat({ d, n: nn, a }, { cut: p.alpha, metal: a ? 1 : 0, rough: a ? 1 : 0.6, ao: /arm/i.test(p.tex.a || '') ? 1 : 0, emis: p.tex.d ? 0 : [9, 7, 4.5] }), map: d, cut: p.alpha };
    }));
    return { parts, box };
  })().catch((e) => { cache.delete(id); throw e; }));
  return cache.get(id);
}

const hash = (a, b, c = 0) => { let h = Math.imul(Math.round(a * 10), 374761393) ^ Math.imul(Math.round(b * 10), 668265263) ^ Math.imul(c + 1, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// Collects scenery: static geometry goes to geoAt(x, z) → {w: axis-aligned Geo, f: free Geo}, scans to `inst`.
export class Dresser {
  constructor(geoAt) { this.geoAt = geoAt; this.inst = new Map(); }
  // fit a scan into a box (sx,sy,sz sizes), turned by `rot` quarter turns; keep = keep proportions
  scan(id, x, y, z, sx, sy, sz, rot = 0, spin = 0) { if (!this.inst.has(id)) this.inst.set(id, []); this.inst.get(id).push({ x, y, z, sx, sy, sz, rot, spin }); }
  async build(group) {
    await Promise.all([...this.inst].map(async ([id, list]) => {
      const { parts, box } = await loadProp(id), S = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3()), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
      for (const p of parts) {
        const im = new THREE.InstancedMesh(p.geo, p.mat, list.length);
        list.forEach((o, i) => {
          const [w, d] = o.rot % 2 ? [o.sz, o.sx] : [o.sx, o.sz], s = new THREE.Vector3(w ? w / S.x : o.sy / S.y, o.sy / S.y, d ? d / S.z : o.sy / S.y);
          m.compose(new THREE.Vector3(o.x, o.y, o.z), q.setFromAxisAngle(up, o.rot * Math.PI / 2 + o.spin), s).multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z)); im.setMatrixAt(i, m);
        });
        im.computeBoundingSphere(); im.userData.shared = true; if (!p.cut) im.layers.enable(2); group.add(im);
        if (p.lo) { const f = new THREE.InstancedMesh(p.lo, p.mat, list.length); f.instanceMatrix.array.set(im.instanceMatrix.array); f.boundingSphere = im.boundingSphere.clone(); f.count = 0; f.userData.shared = f.userData.far = true; im.userData.lo = f; group.add(f); }      // filled by the renderer with whatever is far away
      }
    }));
  }

  // returns true when the box was replaced by scenery
  dress(b) {
    const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, w = x1 - x0, h = y1 - y0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, X = w >= d, L = Math.max(w, d), G = this.geoAt(cx, cz), g = G.w, f = this[b.mat];
    if (!f || typeof f !== 'function' || b.plain) return false;
    return f.call(this, { x0, y0, z0, x1, y1, z1, w, h, d, cx, cz, X, L, g, f: G.f, r: hash(cx, cz) }) !== false;
  }

  // wooden shipping crates: a 1.2 m grid of framed boxes filling the volume
  crate(o) {
    const nx = Math.max(1, Math.round(o.w / 1.25)), ny = Math.max(1, Math.round(o.h / 1.2)), nz = Math.max(1, Math.round(o.d / 1.25)), W = o.w / nx, H = o.h / ny, D = o.d / nz;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
      const r = hash(o.cx + i * 3, o.cz + k * 5, j), a = o.x0 + i * W + 0.012, b = o.y0 + j * H, c = o.z0 + k * D + 0.012, A = a + W - 0.024, B = b + H - 0.006, C = c + D - 0.024, m = 'crate', g = o.g, e = 0.035, t = 0.1;
      if (r > 0.86 && H < 1.3 && W > 0.9) { this.scan('old_military_crate', (a + A) / 2, b, (c + C) / 2, A - a, B - b, C - c, 0); continue; }
      g.shade = 0.72 + r * 0.25; g.box(a + e, b + e, c + e, A - e, B - e, C - e, 'wood', '', true); g.shade = 0.86 + r * 0.22;
      for (const [p, q, s, u] of [[a, a + t, c, c + t], [A - t, A, c, c + t], [a, a + t, C - t, C], [A - t, A, C - t, C]]) g.box(p, b, s, q, B, u, m, '', true);
      for (const [y, Y] of [[b, b + t], [B - t, B]]) { g.box(a + t, y, c, A - t, Y, c + t, m, 'xX', true); g.box(a + t, y, C - t, A - t, Y, C, m, 'xX', true); g.box(a, y, c + t, a + t, Y, C - t, m, 'zZ', true); g.box(A - t, y, c + t, A, Y, C - t, m, 'zZ', true); }
      const F = o.f, l = Math.hypot(W - 2 * t, H - 2 * t), an = Math.atan2(H - 2 * t, W - 2 * t);          // diagonal braces
      for (const s of [c + e / 2 + 0.004, C - e / 2 - 0.004]) { const dx = Math.cos(an) * l / 2, dy = Math.sin(an) * l / 2, X = (a + A) / 2, Y = (b + B) / 2, nx2 = -Math.sin(an) * 0.045, ny2 = Math.cos(an) * 0.045, z = s < (c + C) / 2 ? s - 0.012 : s + 0.012, n = [0, 0, s < (c + C) / 2 ? -1 : 1], P = [[X - dx - nx2, Y - dy - ny2, z], [X + dx - nx2, Y + dy - ny2, z], [X + dx + nx2, Y + dy + ny2, z], [X - dx + nx2, Y - dy + ny2, z]]; F.quad(n[2] > 0 ? P : P.reverse(), n, [[0, 0], [l, 0], [l, .09], [0, .09]], m, g.shade); }
      g.shade = 1;
    }
  }
  container(o, m) {
    const { x0, y0, z0, x1, y1, z1, g, X } = o, e = 0.05, t = 0.13;
    g.box(x0 + e, y0 + 0.1, z0 + e, x1 - e, y1 - 0.03, z1 - e, m, '', true); g.shade = 0.8;
    for (const [a, c] of [[x0, z0], [x1 - t, z0], [x0, z1 - t], [x1 - t, z1 - t]]) { g.box(a, y0, c, a + t, y1, c + t, m, '', true); for (const y of [y0, y1 - t]) g.box(a - 0.012, y, c - 0.012, a + t + 0.012, y + t, c + t + 0.012, 'metal_dark', '', true); }
    for (const y of [y0 + 0.02, y1 - t]) { g.box(x0 + t, y, z0, x1 - t, y + t * 0.9, z0 + 0.07, m, 'xX', true); g.box(x0 + t, y, z1 - 0.07, x1 - t, y + t * 0.9, z1, m, 'xX', true); g.box(x0, y, z0 + t, x0 + 0.07, y + t * 0.9, z1 - t, m, 'zZ', true); g.box(x1 - 0.07, y, z0 + t, x1, y + t * 0.9, z1 - t, m, 'zZ', true); }
    g.shade = 1;                                                       // doors with locking bars on one end
    for (const k of [0.16, 0.38, 0.62, 0.84]) { if (X) { const z = z0 + (z1 - z0) * k; o.f.tube([x1 + 0.005, y0 + 0.15, z], [x1 + 0.005, y1 - 0.12, z], 0.018, 0.018, 'metal', 6); o.g.box(x1 - 0.02, y0 + 1.05, z - 0.03, x1 + 0.03, y0 + 1.13, z + 0.1, 'metal', '', true); } else { const x = x0 + (x1 - x0) * k; o.f.tube([x, y0 + 0.15, z1 + 0.005], [x, y1 - 0.12, z1 + 0.005], 0.018, 0.018, 'metal', 6); o.g.box(x - 0.03, y0 + 1.05, z1 - 0.02, x + 0.1, y0 + 1.13, z1 + 0.03, 'metal', '', true); } }
  }
  container_red(o) { this.container(o, 'container_red'); } container_blue(o) { this.container(o, 'container_blue'); } container_green(o) { this.container(o, 'container_green'); }

  // cars come as body box + cabin box ('glass_dark'); the body box draws the whole car
  car(o, mat) {
    if (mat === 'car_blue') { this.scan('covered_car', o.cx, 0, o.cz, o.X ? o.d : o.w, 1.55, o.L, o.X ? 1 : 0); return; }
    const f = o.f, W = 0.86; f.at(o.cx, 0, o.cz, o.X ? Math.PI / 2 : 0);
    // body: side profile (z forward = +), cabin narrower on top
    f.prism([[-2.16, .42], [-2.1, .26], [2.08, .24], [2.18, .4], [2.17, .62], [2.05, .78], [1.0, .93], [-1.55, .98], [-2.08, .94], [-2.19, .7]], -W, W, 'x', mat);
    const A = [[1.05, .92], [.35, 1.42], [-.95, 1.46], [-1.75, .97]], w0 = W - .04, w1 = W - .2, y = (q, i) => i === 0 || i === 3 ? w0 : w1, P = (s) => A.map((q, i) => [s * y(q, i), q[1], -q[0]]), l = P(-1), r = P(1), n = (a, b, c) => { const u = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)), v = new THREE.Vector3(...c).sub(new THREE.Vector3(...a)); return u.cross(v).normalize().toArray(); }, Q = (p, m) => f.quad(p, n(p[0], p[1], p[2]), [[0, 0], [1, 0], [1, 1], [0, 1]], m);
    Q([r[0], r[3], r[2], r[1]].reverse(), 'glass_dark'); Q([l[0], l[3], l[2], l[1]], 'glass_dark'); Q([l[0], l[1], r[1], r[0]].reverse(), 'glass_dark'); Q([l[2], l[3], r[3], r[2]].reverse(), 'glass_dark'); Q([l[1], l[2], r[2], r[1]].reverse(), mat);
    for (const s of [-1, 1]) { const q = s < 0 ? l : r, bar = (a, b, k) => f.tube(a, b, k, k, mat, 6, false); bar(q[0], q[1], .03); bar(q[2], q[3], .035); bar(q[1], q[2], .028); const mx = (t) => [(q[1][0] * t + q[2][0] * (1 - t)), 1.44, q[1][2] * t + q[2][2] * (1 - t)]; bar(mx(.5), [s * w0, .95, .3], .03); f.box(s > 0 ? W - .02 : -W - .14, .93, -.75, s > 0 ? W + .14 : -W + .02, 1.05, -.62, mat, '', true); }
    for (const z of [-1.32, 1.35]) for (const s of [-1, 1]) { f.tube([s * (W - .2), .33, z], [s * (W + .025), .33, z], .335, .335, 'tyre', 20); f.tube([s * (W + .02), .33, z], [s * (W + .034), .33, z], .22, .2, 'metal', 14); }
    for (const s of [-1, 1]) { f.box(s * .6 - .17, .56, -2.2, s * .6 + .17, .68, -2.05, 'white', '', true); f.box(s * .62 - .16, .7, 2.05, s * .62 + .16, .82, 2.2, 'car_red', '', true); }
    f.box(-.55, .4, -2.21, .55, .53, -2.1, 'black', '', true); f.box(-W - .01, .24, -2.0, W + .01, .31, 2.0, 'black', '', true); f.world();
  }
  car_blue(o) { this.car(o, 'car_blue'); } car_red(o) { this.car(o, 'car_red'); } car_white(o) { this.car(o, 'car_white'); }
  glass_dark() {}
  truck(o) {
    const f = o.f, g = o.g;
    if (o.h > 2) {                                                     // cab
      const D = o.d / 2; f.at(o.cx, 0, o.cz, 0); f.prism([[-.8, .55], [.78, .55], [.8, 1.35], [.45, 2.25], [-.8, 2.3]], -D + .04, D - .04, 'z', 'truck'); f.quad([[.815, 1.42, .82], [.815, 1.42, -.82], [.5, 2.14, -.74], [.5, 2.14, .74]], [.93, .37, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], 'glass_dark');
      for (const s of [-1, 1]) { f.quad(s > 0 ? [[-.45, 1.4, D - .03], [.5, 1.4, D - .03], [.25, 2.1, D - .03], [-.45, 2.1, D - .03]] : [[.5, 1.4, -D + .03], [-.45, 1.4, -D + .03], [-.45, 2.1, -D + .03], [.25, 2.1, -D + .03]], [0, 0, s], [[0, 0], [1, 0], [1, 1], [0, 1]], 'glass_dark'); f.tube([.05, .48, s * (D - .3)], [.05, .48, s * (D + .0)], .48, .48, 'tyre', 18); f.tube([.05, .48, s * D], [.05, .48, s * (D + .02)], .28, .24, 'metal', 12); f.box(.76, .72, s * .7 - .14, .83, .92, s * .7 + .14, 'white', '', true); }
      f.box(-.78, .35, -D + .1, .86, .56, D - .1, 'black', '', true); f.world(); return;
    }
    g.box(o.x0, .82, o.z0, o.x1, .98, o.z1, 'metal_dark', '', true); g.box(o.x0 + .02, .98, o.z0 + .03, o.x1 - .02, o.y1, o.z0 + .1, 'truck', '', true); g.box(o.x0 + .02, .98, o.z1 - .1, o.x1 - .02, o.y1, o.z1 - .03, 'truck', '', true); g.box(o.x0, .98, o.z0 + .1, o.x0 + .08, o.y1, o.z1 - .1, 'truck', '', true);
    for (const x of [o.x0 + .75, o.x0 + 1.85]) for (const s of [o.z0 + .02, o.z1 - .32]) f.tube([x, .48, s], [x, .48, s + .3], .48, .48, 'tyre', 18);
    g.box(o.x0 + .2, .5, o.cz - .4, o.x1, .82, o.cz + .4, 'black', '', true); for (let i = 0; i < 3; i++) this.scan(i === 1 ? 'wooden_crate_02' : 'old_military_crate', o.x0 + .75 + i * 1.2, .98, o.cz, 1.05, .6, 1.5, 0);
  }
  barrel(o) { const n = Math.round(o.w / .5), m = Math.round(o.d / .5); for (let i = 0; i < Math.max(1, n); i++) for (let k = 0; k < Math.max(1, m); k++) this.scan(hash(o.cx + i, o.cz + k) > .5 ? 'Barrel_01' : 'barrel_03', o.x0 + (i + .5) * o.w / Math.max(1, n), 0, o.z0 + (k + .5) * o.d / Math.max(1, m), 0, o.h * .86, 0, 0, hash(o.cx + i, o.cz - k, 3) * 6); }
  rock(o) { const id = o.r < .5 ? 'namaqualand_boulder_04' : 'rock_07'; this.scan(id, o.cx, -.12, o.cz, o.w * 1.12, o.h * 1.12 + .12, o.d * 1.12, (o.r * 40 | 0) % 4); const a = o.r * 6; this.scan('namaqualand_boulder_05', o.cx + Math.cos(a) * o.w * .55, -.08, o.cz + Math.sin(a) * o.d * .55, .9, .35, .7, 0, a); }
  concrete(o) { if (o.h > 1.3 || o.h < .6) return false; const n = Math.max(1, Math.round(o.L / 3)); for (let i = 0; i < n; i++) { const t = (i + .5) / n; this.scan(o.r > .5 ? 'concrete_road_barrier' : 'concrete_road_barrier_02', o.X ? o.x0 + o.w * t : o.cx, 0, o.X ? o.cz : o.z0 + o.d * t, o.X ? o.w / n : o.w, o.h, o.X ? o.d : o.d / n, o.X ? 0 : 1); } }
  desk(o, m = 'desk') {
    const n = Math.max(1, Math.round(o.L / 2.2)), g = o.g;
    if (m === 'desk' && o.L < 3.2) { for (let i = 0; i < n; i++) this.scan('metal_office_desk', o.X ? o.x0 + o.w * (i + .5) / n : o.cx, 0, o.X ? o.cz : o.z0 + o.d * (i + .5) / n, o.X ? o.w / n : o.w, o.h, o.X ? o.d : o.d / n, o.X ? 0 : 1); }
    else { g.cham(o.x0, o.h - .05, o.z0, o.x1, o.h, o.z1, .008, 'desk_dark'); const t = .45; if (o.X) { g.box(o.x0 + .08, 0, o.z0 + .1, o.x0 + .08 + t, o.h - .05, o.z1 - .1, 'desk_dark', 'y', true); g.box(o.x1 - .08 - t, 0, o.z0 + .1, o.x1 - .08, o.h - .05, o.z1 - .1, 'desk_dark', 'y', true); g.box(o.x0 + .5, .1, o.cz - .03, o.x1 - .5, o.h - .05, o.cz + .03, 'desk_dark', 'xX', true); } else { g.box(o.x0 + .1, 0, o.z0 + .08, o.x1 - .1, o.h - .05, o.z0 + .08 + t, 'desk_dark', 'y', true); g.box(o.x0 + .1, 0, o.z1 - .08 - t, o.x1 - .1, o.h - .05, o.z1 - .08, 'desk_dark', 'y', true); g.box(o.cx - .03, .1, o.z0 + .5, o.cx + .03, o.h - .05, o.z1 - .5, 'desk_dark', 'zZ', true); } }
    for (let i = 0; i < n; i++) {                                       // monitor, keyboard, papers
      const x = o.X ? o.x0 + o.w * (i + .5) / n : o.cx, z = o.X ? o.cz : o.z0 + o.d * (i + .5) / n, f = o.f; f.at(x, o.h, z, (o.X ? 0 : Math.PI / 2) + (hash(x, z) - .5) * .4);
      f.box(-.31, .13, .16, .31, .5, .2, 'black', '', true); f.box(-.295, .145, .155, .295, .485, .161, hash(x, z, 5) > .45 ? 'glow_blue' : 'glass_dark', 'xXyYz', true); f.box(-.025, 0, .18, .025, .2, .21, 'metal_dark', '', true); f.box(-.13, 0, .1, .13, .012, .28, 'metal_dark', '', true); f.box(-.22, 0, -.22, .22, .02, -.08, 'black', '', true); f.box(.3, 0, -.25, .5, .018, .02, 'white', '', true); f.world();
    }
  }
  desk_dark(o) { this.desk(o, 'desk_dark'); }
  partition(o) { const { g, x0, x1, z0, z1, y0, y1 } = o, t = .035; g.box(x0 + t, y0 + .06, z0 + .012, x1 - t, y1 - t, z1 - .012, 'partition', '', true); g.box(x0, y1 - t, z0, x1, y1, z1, 'metal', '', true); g.box(x0, y0, z0, x0 + t, y1 - t, z1, 'metal', '', true); g.box(x1 - t, y0, z0, x1, y1 - t, z1, 'metal', '', true); }
  sofa(o) { this.scan('sofa_02', o.cx, 0, o.cz, o.w, o.h * 1.08, o.d, o.r > .5 ? 0 : 2); }
  planter(o) {
    const { g, x0, x1, z0, z1 } = o, h = Math.min(o.h, .62), t = .07; g.cham(x0, 0, z0, x1, h, z1, .02, 'planter'); g.box(x0 + t, h - .01, z0 + t, x1 - t, h + .012, z1 - t, 'mud', 'Y', true);
    const n = Math.max(1, Math.round(o.L / .8)); for (let i = 0; i < n; i++) this.scan('potted_plant_02', o.X ? x0 + o.w * (i + .5) / n : o.cx, h - .22, o.X ? o.cz : z0 + o.d * (i + .5) / n, 0, o.h - h + .5, 0, 0, i * 2.1 + o.r);
  }
  // crane legs with warning stripes; hull and sheds are drawn by port.js
  crane(o) { const g = o.g, e = .03; g.box(o.x0 + e, 0, o.z0 + e, o.x1 - e, o.y1, o.z1 - e, 'crane', 'yY'); g.box(o.x0, 0, o.z0, o.x1, .5, o.z1, 'metal_dark', 'Y'); for (let y = .5; y < 1.9; y += .5) g.box(o.x0 + .01, y, o.z0 + .01, o.x1 - .01, y + .25, o.z1 - .01, 'black', '', true); for (const [x, z] of [[o.x0, o.z0], [o.x1 - .1, o.z0], [o.x0, o.z1 - .1], [o.x1 - .1, o.z1 - .1]]) g.box(x, 2, z, x + .1, o.y1, z + .1, 'crane', 'yY'); }
  metal_dark(o) { if (o.h < 1) { o.f.tube([o.cx, 0, o.cz], [o.cx, .42, o.cz], .15, .13, 'metal_dark', 12, false); o.f.tube([o.cx, .42, o.cz], [o.cx, o.h, o.cz], .24, .24, 'metal_dark', 14); return; }   // bollard
    if (o.h < 3 || o.w > .3) return false; o.f.tube([o.cx, 0, o.cz], [o.cx, .35, o.cz], .13, .12, 'metal_dark', 12); o.f.tube([o.cx, .35, o.cz], [o.cx, o.h, o.cz], .075, .05, 'metal_dark', 10, false); }
  // racking / shelving filled with goods
  metal(o) {
    if (o.h < 1.5) return false; const n = Math.max(1, Math.round(o.L / 1.5)), g = o.g, { X } = o, B = (a, y, c, A, Y, C, m) => X ? g.box(a, y, c, A, Y, C, m, '', true) : g.box(c, y, a, C, Y, A, m, '', true), a0 = X ? o.x0 : o.z0, c0 = X ? o.z0 : o.x0, c1 = X ? o.z1 : o.x1, sh = [.12, .82, 1.5];
    for (let i = 0; i <= n; i++) { const a = a0 + (o.L - .05) * i / n; B(a, 0, c0, a + .05, o.h, c0 + .05, 'metal'); B(a, 0, c1 - .05, a + .05, o.h, c1, 'metal'); }
    for (const y of [...sh, o.h - .05]) { B(a0, y - .05, c0, a0 + o.L, y, c0 + .04, 'container_red'); B(a0, y - .05, c1 - .04, a0 + o.L, y, c1, 'container_red'); B(a0 + .02, y - .02, c0 + .04, a0 + o.L - .02, y, c1 - .04, 'metal_dark'); }
    for (let i = 0; i < n; i++) sh.forEach((y, j) => { const top = (sh[j + 1] ?? o.h - .05) - y - .06, W = o.L / n; let a = a0 + i * W + .08; const end = a + W - .12; for (let k = 0; a < end - .25; k++) { const r = hash(a * 7, c0 * 3, j * 9 + k), l = Math.min(end - a, .34 + r * .45), h = top * (.62 + r * .38), m = ['wood', 'crate', 'container_blue', 'planter', 'metal_dark'][r * 5 | 0]; if (r > .2 && r < .75) this.scan('cardboard_box_01', X ? a + l / 2 : (c0 + c1) / 2, y, X ? (c0 + c1) / 2 : a + l / 2, X ? l : (c1 - c0) * .84, h, X ? (c1 - c0) * .84 : l, 0); else B(a, y, c0 + .08, a + l, y + h, c1 - .08, m); a += l + .03; } });
  }
  rack(o) {
    const { g, X, x0, x1, z0, z1, h } = o, n = Math.max(1, Math.round(o.L / .75)); g.box(x0 + .03, .04, z0 + .03, x1 - .03, h - .02, z1 - .03, 'black', '', true);
    for (let i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n; for (const s of [0, 1]) {
      const fr = (a, y, A, Y, e, m, no = '') => { const k = no && (X ? 'xX' : 'zZ') + no; if (X) { const q = x0 + o.w * t0, W = o.w / n; s ? g.box(q + a * W, y, z1 - .03, q + A * W, Y, z1 - .03 + e, m, 'Z' + k, true) : g.box(q + a * W, y, z0 + .03 - e, q + A * W, Y, z0 + .03, m, 'z' + k, true); } else { const q = z0 + o.d * t0, W = o.d / n; s ? g.box(x1 - .03, y, q + a * W, x1 - .03 + e, Y, q + A * W, m, 'X' + k, true) : g.box(x0 + .03 - e, y, q + a * W, x0 + .03, Y, q + A * W, m, 'x' + k, true); } };      // no: also without the sides and these faces
      fr(0, 0, .06, h, .03, 'rack'); fr(.94, 0, 1, h, .03, 'rack'); fr(.06, 0, .94, .1, .03, 'rack'); fr(.06, h - .08, .94, h, .03, 'rack');
      for (let y = .13, k = 0; y < h - .2; k++) { const r = hash(o.cx * 3 + i, o.cz + s * 7, k), u = r > .7 ? .178 : .089; fr(.08, y, .92, y + u - .008, .012 + r * .012, r > .4 ? 'metal_dark' : 'rack', 'Y'); if (r > .15) for (let q = 0; q < 1 + (r * 4 | 0); q++) fr(.12 + q * .035, y + .03, .135 + q * .035, y + .042, .027, r * 10 % 1 > .3 ? 'glow_green' : 'glow_blue', 'yY'); y += u; } } void t1; }
  }
  counter(o) {
    const { g, x0, x1, z0, z1, h } = o; g.box(x0 + .03, .08, z0 + .02, x1 - .02, h - .05, z1 - .02, 'desk', '', true); g.box(x0 + .08, 0, z0 + .06, x1, .08, z1 - .06, 'black', 'yY', true); g.cham(x0, h - .05, z0, x1, h, z1, .01, 'counter');
    const n = Math.round(o.L / .7); for (let i = 0; i <= n; i++) { if (o.X) g.box(x0 + o.w * i / n - .004, .1, z0 + .012, x0 + o.w * i / n + .004, h - .06, z0 + .022, 'black', 'z', true); else g.box(x0 + .022, .1, z0 + o.d * i / n - .004, x0 + .032, h - .06, z0 + o.d * i / n + .004, 'black', 'x', true); }
  }
  table(o) { return true; }        // arena tables are drawn by the renderer
  wood(o) {
    if (o.h > 1.6) {                                                   // cabinet / bookshelf
      const { g, X, x0, x1, z0, z1, h } = o, n = Math.max(1, Math.round(o.L / 1)), m = 'desk_dark'; g.box(x0 + .02, 0, z0 + .02, x1 - .02, h - .03, z1 - .02, m, '', true); g.cham(x0, h - .04, z0, x1, h, z1, .008, m);
      for (let i = 0; i <= n; i++) { const t = i / n; if (X) { g.box(x0 + (o.w - .05) * t, 0, z0, x0 + (o.w - .05) * t + .05, h - .04, z1, m, 'y', true); } else g.box(x0, 0, z0 + (o.d - .05) * t, x1, h - .04, z0 + (o.d - .05) * t + .05, m, 'y', true); }
      for (let j = 0; j < 5; j++) { const y = .06 + j * (h - .1) / 5; if (X) g.box(x0, y, z0, x1, y + .03, z1, m, '', true); else g.box(x0, y, z0, x1, y + .03, z1, m, '', true); for (let q = .08; q < o.L - .12;) { /* books show their backs and tops only: there are thousands of them */ const r = hash(q * 9, o.cx, j), l = .025 + r * .04, H = .2 + r * .1, c = ['car_blue', 'container_red', 'container_green', 'white', 'sandstone', 'black'][r * 6 | 0]; if (r > .12) { if (X) { g.box(x0 + q, y + .03, z0 + .005, x0 + q + l, y + .03 + H, z0 + .02, c, 'zxXY', true); g.box(x0 + q, y + .03, z1 - .02, x0 + q + l, y + .03 + H, z1 - .005, c, 'ZxXY', true); } else { g.box(x0 + .005, y + .03, z0 + q, x0 + .02, y + .03 + H, z0 + q + l, c, 'xzZY', true); g.box(x1 - .02, y + .03, z0 + q, x1 - .005, y + .03 + H, z0 + q + l, c, 'XzZY', true); } } q += l + .003; } }
      return;
    }
    if (o.h < 1.15 && this.office) { const { g, x0, x1, z0, z1, h } = o; g.cham(x0, h - .045, z0, x1, h, z1, .008, 'counter'); g.box(x0 + .12, h - .1, z0 + .12, x1 - .12, h - .045, z1 - .12, 'metal_dark', '', true); for (const [a, b] of [[x0 + .1, z0 + .1], [x1 - .16, z0 + .1], [x0 + .1, z1 - .16], [x1 - .16, z1 - .16]]) g.box(a, 0, b, a + .06, h - .045, b + .06, 'metal_dark', '', true); return; }
    const n = Math.max(1, Math.round(o.L / 1.3)), m = Math.max(1, Math.round(o.h / .55)); for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) this.scan(hash(o.cx + i, o.cz, j) > .45 ? 'wooden_crate_02' : 'old_military_crate', o.X ? o.x0 + o.w * (i + .5) / n : o.cx, o.y0 + o.h * j / m, o.X ? o.cz : o.z0 + o.d * (i + .5) / n, (o.X ? o.w / n : o.w) - .02, o.h / m, (o.X ? o.d : o.d / n) - .02, o.X ? 0 : 1);
  }
  stone(o) {                                                           // well / fountain
    const f = o.f, R = o.w / 2; f.at(o.cx, 0, o.cz, 0); f.tube([0, 0, 0], [0, o.h - .1, 0], R * .98, R * .94, 'sandstone', 20, false); f.tube([0, o.h - .1, 0], [0, o.h, 0], R, R, 'stone', 20); f.tube([0, o.h, 0], [0, o.h + .004, 0], R * .8, R * .8, 'black', 20); f.world(); for (const s of [-1, 1]) o.g.box(o.cx + s * R * .85 - .06, o.h, o.cz - .06, o.cx + s * R * .85 + .06, o.h + 1.1, o.cz + .06, 'wood', '', true); o.f.tube([o.cx - R, o.h + 1.05, o.cz], [o.cx + R, o.h + 1.05, o.cz], .05, .05, 'wood', 8);
  }
  palm(o) { const f = o.f; let a = [o.cx, 0, o.cz]; const n = 7; for (let i = 1; i <= n; i++) { const t = i / n, b = [o.cx + Math.sin(t * 1.6) * .12, o.y1 * t, o.cz + Math.sin(t * 1.1) * .08]; f.shade = .8 + (i % 2) * .15; f.tube(a, b, .23 - t * .05, .19 - t * .06, 'palm', 10, false); a = b; } f.shade = 1; }
}
