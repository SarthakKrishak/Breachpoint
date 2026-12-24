// Offline light baker: traces sky light, lamps and coloured bounces through the map's boxes and stores a
// 3D irradiance volume (0.5 m cells).  node tools/bake.mjs [map…] [--fine] → client/assets/light/<map>.bin
// File: u32 json length, json header, then two RGBA8 volumes:
//   A = sqrt(mean radiance / scale) rgb + sky visibility, B = dominant light direction * strength (xyz)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, workerData } from 'node:worker_threads';
import { MAPS, MAP_LIST } from '../shared/maps.js';
import { World } from '../shared/physics.js';
import { LOOK, SURF, albedoOf, lin } from '../client/js/gfx/surfaces.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fine = process.argv.includes('--fine');      // more rays for the final bake
if (isMainThread) {
  const args = process.argv.slice(2).filter((a) => a[0] !== '-'), list = args.length ? args : MAP_LIST;
  for (const id of list) new Worker(fileURLToPath(import.meta.url), { workerData: id, argv: process.argv.slice(2) }).on('error', (e) => { console.error(id, e); process.exitCode = 1; });
} else if (workerData.id) trace(workerData); else bake(workerData);

// ray tracing part, run for one slab of the volume (several slabs run in parallel)
function trace(job) { bake(job.id, job); process.exit(0); }

async function bake(id, job = null) {
  const t0 = Date.now(), map = MAPS[id], look = LOOK[id], office = map.theme === 'office';
  const world = new World({ ...map, boxes: [...map.boxes, ...map.softWalls].filter((b) => !(b.mat === 'metal_dark' && b.max[0] - b.min[0] < 0.3 && b.max[1] > 3)), softWalls: [] });
  const [x0, z0, x1, z1] = map.bounds, C = 0.5, H = office ? 3.5 : 8;
  const nx = (x1 - x0) / C, ny = H / C, nz = (z1 - z0) / C, N = nx * ny * nz;
  // sky
  const W = 256, Hh = 128, rg = fs.readFileSync(`${ROOT}/client/assets/sky/${look.sky}.rgbe`);
  const px = new Float32Array(W * Hh * 3); let best = -1, sun = [0, 1, 0];
  const dirOf = (u, v) => { const a = (u - 0.5 - look.rot) * Math.PI * 2, t = v * Math.PI; return [Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a)]; };
  for (let i = 0; i < W * Hh; i++) { const f = 2 ** (rg[i * 4 + 3] - 136); let l = 0; for (let c = 0; c < 3; c++) { px[i * 3 + c] = rg[i * 4 + c] * f; l += px[i * 3 + c]; } if (i < W * Hh / 2 && l > best) { best = l; sun = dirOf((i % W + 0.5) / W, (Math.floor(i / W) + 0.5) / Hh); } }
  const skyAt = (x, y, z, o) => {
    let u = Math.atan2(z, x) / (Math.PI * 2) + 0.5 + look.rot; u -= Math.floor(u);
    const i = (Math.min(Hh - 1, Math.acos(Math.max(-1, Math.min(1, y))) / Math.PI * Hh | 0) * W + Math.min(W - 1, u * W | 0)) * 3;
    for (let c = 0; c < 3; c++) o[c] = Math.min(px[i + c], 3) * look.skyMul;      // the sun disc is handled separately
  };
  // lamps
  const hex = (h) => [lin(h >> 16 & 255), lin(h >> 8 & 255), lin(h & 255)];
  const lamps = office ? map.decor.filter((d) => d.type === 'ceilLight').map((d) => ({ x: d.x, y: d.y - 0.08, z: d.z, c: hex(0xf2f5ff), i: look.lamp, r: 11, cos: true }))
    : map.lights.map((l) => ({ x: l.x, y: l.y - 0.1, z: l.z, c: hex(l.color), i: look.lamp * l.intensity, r: 22, cos: true }));
  // inside solids?
  const solid = new Uint8Array(N), cx = (i) => x0 + (i + 0.5) * C, cy = (j) => (j + 0.5) * C, cz = (k) => z0 + (k + 0.5) * C;
  const id3 = (i, j, k) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = cx(i), y = cy(j), z = cz(k);
    solid[id3(i, j, k)] = world.query(x - .02, y - .02, z - .02, x + .02, y + .02, z + .02, () => true) ? 1 : 0;
  }
  // directions (Fibonacci sphere)
  const R = fine ? (N > 4e5 ? 96 : 128) : 56, dirs = [];                 // big maps: fewer rays, or the hit tables need half a gigabyte
  for (let i = 0; i < R; i++) { const y = 1 - 2 * (i + 0.5) / R, r = Math.sqrt(1 - y * y), a = i * 2.399963; dirs.push([r * Math.cos(a), y, r * Math.sin(a)]); }
  const mats = [...new Set(world.boxes.map((b) => b.mat))], mi = new Map(mats.map((m, i) => [m, i + 1])), alb = [albedoOf(look.floor), ...mats.map((m) => albedoOf(SURF[m] ? m : 'concrete'))];
  const cellAt = (x, y, z) => id3(Math.max(0, Math.min(nx - 1, (x - x0) / C | 0)), Math.max(0, Math.min(ny - 1, y / C | 0)), Math.max(0, Math.min(nz - 1, (z - z0) / C | 0)));
  const sh = (T, n, k) => new T(job ? job.mem[k] : new SharedArrayBuffer(n * T.BYTES_PER_ELEMENT)), s = [0, 0, 0];
  const base = sh(Float32Array, N * 6, 0), sky = sh(Float32Array, N, 1), sunV = sh(Uint8Array, N, 2), hitC = sh(Int32Array, N * R, 3), hitM = sh(Uint8Array, N * R, 4), hitN = sh(Uint8Array, N * R, 5);
  if (!job) {
    hitC.fill(-1);
    const parts = office ? 1 : Math.max(1, Math.min(4, (os.availableParallelism() - 1) >> 1)), mem = [base, sky, sunV, hitC, hitM, hitN].map((a) => a.buffer);
    await Promise.all(Array.from({ length: parts }, (_, p) => new Promise((res, rej) => new Worker(fileURLToPath(import.meta.url), { workerData: { id, p, parts, mem }, argv: process.argv.slice(2) }).on('exit', res).on('error', rej))));
  }
  for (let q = 0; job && q < N; q++) {
    if (Math.floor(q / (nx * ny)) % job.parts !== job.p) continue;
    if (solid[q]) continue;
    const i = q % nx, j = Math.floor(q / nx) % ny, k = Math.floor(q / (nx * ny)), x = cx(i), y = cy(j), z = cz(k), o = q * 6;
    if (look.sunMul) sunV[q] = world.raycast(x, y, z, sun[0], sun[1], sun[2], 80) ? 0 : 1;
    let vis = 0;
    for (let d = 0; d < R; d++) {
      const [dx, dy, dz] = dirs[d], h = world.raycast(x, y, z, dx, dy, dz, 70);
      if (h) {
        const win = office && h.y > 0.8 && h.y < 2.7 && (h.x < x0 + .02 || h.x > x1 - .02 || h.z < z0 + .02 || h.z > z1 - .02);
        if (!win) { hitC[q * R + d] = cellAt(h.x + h.nx * .3, h.y + h.ny * .3, h.z + h.nz * .3); hitM[q * R + d] = h.box ? mi.get(h.box.mat) : 0; hitN[q * R + d] = h.nx ? (h.nx > 0 ? 0 : 1) : h.ny ? (h.ny > 0 ? 2 : 3) : h.nz > 0 ? 4 : 5; continue; }
      }
      skyAt(dx, dy, dz, s); vis++;
      const l = (s[0] + s[1] + s[2]) / 3;
      for (let c = 0; c < 3; c++) base[o + c] += s[c] / R;
      base[o + 3] += l * dx / R; base[o + 4] += l * dy / R; base[o + 5] += l * dz / R;
    }
    sky[q] = Math.min(1, vis / R * 2);
    for (const L of lamps) {
      const dx = L.x - x, dy = L.y - y, dz = L.z - z, d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2);
      if (d > L.r || dy < (office ? -0.5 : 0.05)) continue;
      if (world.raycast(x, y, z, dx / d, dy / d, dz / d, d - 0.25)) continue;
      const e = L.i / (4 * Math.PI) / Math.max(0.35, d2) * (L.cos ? Math.min(1, dy / d * 1.25 + (office ? 0.12 : 0.04)) : 1) * Math.max(0, 1 - (d / L.r) ** 4), l = (L.c[0] + L.c[1] + L.c[2]) / 3 * e;
      for (let c = 0; c < 3; c++) base[o + c] += L.c[c] * e;
      base[o + 3] += l * dx / d; base[o + 4] += l * dy / d; base[o + 5] += l * dz / d;
    }
  }
  if (job) return;
  // bounces
  const NV = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  let vol = Float32Array.from(base);
  const sunE = look.sun.map((v) => v * look.sunMul / Math.PI);
  for (let b = 0; b < 3; b++) {
    const nv = Float32Array.from(base);
    for (let q = 0; q < N; q++) {
      if (solid[q]) continue;
      const o = q * 6;
      for (let d = 0; d < R; d++) {
        const h = hitC[q * R + d]; if (h < 0) continue;
        const a = alb[hitM[q * R + d]], n = NV[hitN[q * R + d]], ho = h * 6;
        const dn = Math.max(0, n[0] * vol[ho + 3] + n[1] * vol[ho + 4] + n[2] * vol[ho + 5]) * 2, sv = sunV[h] * Math.max(0, n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]);
        let l = 0;
        for (let c = 0; c < 3; c++) { const r = a[c] * (vol[ho + c] + dn + sunE[c] * sv) / R; nv[o + c] += r; l += r / 3; }
        nv[o + 3] += l * dirs[d][0]; nv[o + 4] += l * dirs[d][1]; nv[o + 5] += l * dirs[d][2];
      }
    }
    vol = nv;
  }
  // fill solid cells from open neighbours so interpolation never picks up black
  for (let pass = 0; pass < 3; pass++) {
    const done = Uint8Array.from(solid);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const q = id3(i, j, k); if (!solid[q]) continue;
      const a = [0, 0, 0, 0, 0, 0]; let w = 0, sk = 0;
      for (const [u, v, t] of NV) { const I = i + u, J = j + v, K = k + t; if (I < 0 || J < 0 || K < 0 || I >= nx || J >= ny || K >= nz) continue; const r = id3(I, J, K); if (solid[r]) continue; w++; sk += sky[r]; for (let c = 0; c < 6; c++) a[c] += vol[r * 6 + c]; }
      if (w) { for (let c = 0; c < 6; c++) vol[q * 6 + c] = a[c] / w; sky[q] = sk / w; done[q] = 0; }
    }
    solid.set(done);
  }
  const lum = []; for (let q = 0; q < N; q += 7) lum.push(Math.max(vol[q * 6], vol[q * 6 + 1], vol[q * 6 + 2]));
  lum.sort((a, b) => a - b);
  const scale = lum[Math.floor(lum.length * 0.995)] * 1.3 || 1, A = Buffer.alloc(N * 4), B = Buffer.alloc(N * 4);
  for (let q = 0; q < N; q++) {
    const l = Math.max(1e-6, (vol[q * 6] + vol[q * 6 + 1] + vol[q * 6 + 2]) / 3);
    for (let c = 0; c < 3; c++) {
      A[q * 4 + c] = Math.round(255 * Math.sqrt(Math.min(1, vol[q * 6 + c] / scale)));
      B[q * 4 + c] = Math.round(127.5 + 127.5 * Math.max(-1, Math.min(1, vol[q * 6 + 3 + c] / l)));
    }
    A[q * 4 + 3] = Math.round(255 * sky[q]); B[q * 4 + 3] = 255;
  }
  let js = JSON.stringify({ n: [nx, ny, nz], min: [x0, 0, z0], cell: C, scale, sun: sun.map((v) => +v.toFixed(4)) }); while (js.length % 4) js += ' ';
  const len = Buffer.alloc(4); len.writeUInt32LE(js.length);
  fs.mkdirSync(`${ROOT}/client/assets/light`, { recursive: true });
  fs.writeFileSync(`${ROOT}/client/assets/light/${id}.bin`, Buffer.concat([len, Buffer.from(js), A, B]));
  console.log(id, `${nx}x${ny}x${nz}`, 'scale', scale.toFixed(3), 'median', lum[lum.length >> 1].toFixed(4), 'sun', sun.map((v) => v.toFixed(2)).join(), ((Date.now() - t0) / 1000).toFixed(1) + 's');
}
