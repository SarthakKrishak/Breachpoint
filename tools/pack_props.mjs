// Packs the glTF props fetched by fetch_assets.mjs: merges meshes by material, decimates them to a
// game-friendly triangle budget and quantises vertices.  node tools/pack_props.mjs <cache-dir>
// File: u32 json length, json { parts:[{name, tex, alpha, nv, ni, po, ps, uo, us, off}] }, then vertex/index data.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(path.resolve(process.argv[2]), 'gltf');
const OUT = path.join(ROOT, 'client/assets/props');
// id: { n: triangle budget, pick: node filter, parts: split into named parts }
const P = {
  Barrel_01: { n: 900 }, barrel_03: { n: 900 }, concrete_road_barrier: { n: 700 }, concrete_road_barrier_02: { n: 700 },
  covered_car: { n: 4200 }, metal_office_desk: { n: 1800 },
  namaqualand_boulder_04: { n: 1400 }, namaqualand_boulder_05: { n: 1200 }, rock_07: { n: 1200 }, sofa_02: { n: 1500 },
  wooden_crate_02: { n: 1200 }, old_military_crate: { n: 1800, pick: /_a$/ },
  potted_plant_02: { n: 5200 }, cardboard_box_01: { n: 500 }, hanging_industrial_lamp: { n: 1400 },
  ammo_box: { n: 900 },
  service_pistol: { n: 7000, pick: /(_b|magazine_loaded)$/, parts: { slide: /slide/, mag: /magazine/, trigger: /trigger/, hammer: /hammer/, frame: /pistol_b$/ } },
};
const TYPE = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
await MeshoptSimplifier.ready;

for (const [id, o] of Object.entries(P)) {
  const dir = path.join(SRC, id), g = JSON.parse(fs.readFileSync(path.join(dir, 'model.gltf'), 'utf8'));
  const bufs = g.buffers.map((b) => fs.readFileSync(path.join(dir, b.uri)));
  const acc = (i) => {
    const a = g.accessors[i], v = g.bufferViews[a.bufferView], T = TYPE[a.componentType], n = NC[a.type], out = new Float64Array(a.count * n);
    const b = bufs[v.buffer], st = v.byteStride || n * T.BYTES_PER_ELEMENT, base = (v.byteOffset || 0) + (a.byteOffset || 0);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), rd = { 5121: 'getUint8', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32', 5122: 'getInt16', 5120: 'getInt8' }[a.componentType];
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = dv[rd](base + k * st + c * T.BYTES_PER_ELEMENT, true);
    return out;
  };
  const texOf = (t) => (t ? g.images[g.textures[t.index].source ?? g.textures[t.index].extensions?.EXT_texture_webp?.source].uri : null);
  const parts = new Map();
  const mats = g.nodes.map(() => null);
  const world = (i) => {
    if (mats[i]) return mats[i];
    const n = g.nodes[i], m = new THREE.Matrix4();
    if (n.matrix) m.fromArray(n.matrix); else m.compose(new THREE.Vector3(...(n.translation || [0, 0, 0])), new THREE.Quaternion(...(n.rotation || [0, 0, 0, 1])), new THREE.Vector3(...(n.scale || [1, 1, 1])));
    const pa = g.nodes.findIndex((q) => q.children?.includes(i));
    return (mats[i] = pa >= 0 ? world(pa).clone().multiply(m) : m);
  };
  g.nodes.forEach((n, i) => {
    if (n.mesh === undefined || (o.pick && !o.pick.test(n.name))) return;
    for (const pr of g.meshes[n.mesh].primitives) {
      const pname = o.parts ? Object.entries(o.parts).find(([, r]) => r.test(n.name))[0] : 'main';
      const key = pname + '|' + pr.material;
      if (!parts.has(key)) parts.set(key, { name: pname, mat: g.materials[pr.material], pos: [], nor: [], uv: [], idx: [] });
      const q = parts.get(key), base = q.pos.length / 3, P0 = acc(pr.attributes.POSITION), N0 = acc(pr.attributes.NORMAL), U0 = pr.attributes.TEXCOORD_0 !== undefined ? acc(pr.attributes.TEXCOORD_0) : null, I0 = acc(pr.indices);
      const M = world(i), NM = new THREE.Matrix3().getNormalMatrix(M), v = new THREE.Vector3();
      for (let k = 0; k < P0.length / 3; k++) {
        v.fromArray(P0, k * 3).applyMatrix4(M); q.pos.push(v.x, v.y, v.z);
        v.fromArray(N0, k * 3).applyMatrix3(NM).normalize(); q.nor.push(v.x, v.y, v.z);
        q.uv.push(U0 ? U0[k * 2] : 0, U0 ? U0[k * 2 + 1] : 0);
      }
      for (const k of I0) q.idx.push(base + k);
    }
  });
  const total = [...parts.values()].reduce((a, q) => a + q.idx.length / 3, 0);
  const meta = { parts: [] }, chunks = []; let off = 0, tris = 0;
  const dst = path.join(OUT, id); fs.mkdirSync(dst, { recursive: true });
  const used = new Set();
  for (const q of parts.values()) {
    let geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(q.nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv, 2));
    geo.setIndex(q.idx); geo = mergeVertices(geo, 1e-5);
    let idx = new Uint32Array(geo.index.array);
    const want = Math.min(idx.length, Math.floor(o.n * (idx.length / 3) / total) * 3);
    if (want < idx.length) {
      // uv/normal-aware simplification first, then a sloppier pass if the budget is still not met
      const at = new Float32Array(geo.attributes.position.count * 5);
      for (let k = 0; k < geo.attributes.position.count; k++) at.set([geo.attributes.normal.getX(k), geo.attributes.normal.getY(k), geo.attributes.normal.getZ(k), geo.attributes.uv.getX(k), geo.attributes.uv.getY(k)], k * 5);
      let [r] = MeshoptSimplifier.simplifyWithAttributes(idx, geo.attributes.position.array, 3, at, 5, [0.2, 0.2, 0.2, 1, 1], null, want, 0.08, []);
      if (r.length > want * 1.4) [r] = MeshoptSimplifier.simplify(idx, geo.attributes.position.array, 3, want, 0.5, ['Permissive']);
      idx = r;
    }
    // compact vertices
    const map = new Map(), P1 = [], N1 = [], U1 = [], I1 = [];
    for (const k of idx) {
      if (!map.has(k)) { map.set(k, map.size); for (let c = 0; c < 3; c++) { P1.push(geo.attributes.position.array[k * 3 + c]); N1.push(geo.attributes.normal.array[k * 3 + c]); } U1.push(geo.attributes.uv.array[k * 2], geo.attributes.uv.array[k * 2 + 1]); }
      I1.push(map.get(k));
    }
    const nv = map.size; tris += I1.length / 3;
    const range = (a, n) => { const lo = Array(n).fill(1e9), hi = Array(n).fill(-1e9); a.forEach((v, i) => { lo[i % n] = Math.min(lo[i % n], v); hi[i % n] = Math.max(hi[i % n], v); }); return [lo, hi.map((h, i) => Math.max(1e-6, h - lo[i]))]; };
    const [po, ps] = range(P1, 3), [uo, us] = range(U1, 2);
    const bp = new Uint16Array(P1.map((v, i) => Math.round((v - po[i % 3]) / ps[i % 3] * 65535))), bu = new Uint16Array(U1.map((v, i) => Math.round((v - uo[i % 2]) / us[i % 2] * 65535)));
    const bn = new Int8Array(N1.map((v) => Math.round(v * 127))), bi = new Uint16Array(I1);
    if (nv > 65535) throw new Error(id + ' too many vertices');
    const m = q.mat, pbr = m.pbrMetallicRoughness || {}, tex = { d: texOf(pbr.baseColorTexture), n: texOf(m.normalTexture), a: texOf(pbr.metallicRoughnessTexture) };
    Object.values(tex).forEach((t) => t && used.add(t));
    meta.parts.push({ name: q.name, tex, alpha: m.alphaMode === 'MASK', nv, ni: bi.length, po, ps, uo, us, off });
    for (const b of [bp, bu, bn, bi]) { const u = Buffer.from(b.buffer, b.byteOffset, b.byteLength), pad = (4 - (u.length % 4)) % 4; chunks.push(u, Buffer.alloc(pad)); off += u.length + pad; }
  }
  let js = JSON.stringify(meta); while (js.length % 4) js += ' ';
  const len = Buffer.alloc(4); len.writeUInt32LE(js.length);
  fs.writeFileSync(path.join(dst, 'model.bin'), Buffer.concat([len, Buffer.from(js), ...chunks]));
  for (const t of used) fs.copyFileSync(path.join(dir, t), path.join(dst, t));
  console.log(id.padEnd(28), total, '→', tris, 'tris', (fs.statSync(path.join(dst, 'model.bin')).size / 1024).toFixed(0) + 'KB', meta.parts.map((p) => p.name).join(','));
}
