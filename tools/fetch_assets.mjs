// Downloads CC0 assets from Poly Haven and converts them to small web formats (WebP / raw RGBE).
//   node tools/fetch_assets.mjs <cache-dir>
// Output: client/assets/tex/*.webp, client/assets/sky/*, and glTF props in <cache>/gltf (then run tools/pack_props.mjs <cache-dir>)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'client/assets');
const CACHE = path.resolve(process.argv[2] || path.join(ROOT, '.asset-cache'));
const HEAD = { headers: { 'User-Agent': 'asset-fetch/1.0' } };

// our name → [asset id, size, desaturate?]
export const TEX = {
  asphalt: ['asphalt_02', 1024], brick: ['red_brick_03', 512], brick_old: ['brick_wall_001', 512],
  concrete: ['concrete_wall_007', 512], concrete_floor: ['concrete_floor_02', 1024], sand: ['gravelly_sand', 1024],
  sandstone: ['sandstone_blocks_04', 512], mud: ['clay_plaster', 512], plaster: ['patterned_clay_plaster', 512],
  drywall: ['plastered_wall', 512], carpet: ['dirty_carpet', 512, true], osb: ['oriented_strand_board', 512],
  planks: ['old_planks_02', 512], planks_clean: ['wood_planks', 512], oak: ['oak_veneer_01', 512], walnut: ['wood_table_001', 512],
  container: ['container_side', 512, true], painted: ['green_metal_rust', 512, true], rust: ['rusty_metal_02', 512],
  laminate: ['laminate_floor_02', 512],
};
const PROPS = ['Barrel_01', 'barrel_03', 'concrete_road_barrier', 'concrete_road_barrier_02', 'covered_car', 'metal_office_desk',
  'namaqualand_boulder_04', 'namaqualand_boulder_05', 'rock_07', 'sofa_02', 
  'wooden_crate_02', 'old_military_crate', 'potted_plant_02', 'potted_plant_01', 'cardboard_box_01', 'hanging_industrial_lamp',
  'ammo_box', 'service_pistol'];
const SKIES = { day: 'kloofendal_48d_partly_cloudy_puresky', night: 'kloppenheim_02_puresky', city: 'shanghai_bund', room: 'small_empty_room_3' };

async function get(url, file) {
  const f = path.join(CACHE, file);
  if (fs.existsSync(f) && fs.statSync(f).size > 0) return f;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, HEAD);
      if (!r.ok) throw new Error(r.status + ' ' + url);
      fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
      return f;
    } catch (e) { if (i > 2) throw e; }
  }
}
const files = async (id) => JSON.parse(fs.readFileSync(await get(`https://api.polyhaven.com/files/${id}`, `api/${id}.json`), 'utf8'));
async function pool(items, n, fn) { const q = [...items]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); }

// ───────── download
await pool(Object.values(TEX), 6, async ([id]) => {
  const f = await files(id);
  await Promise.all([['Diffuse', 'diff'], ['nor_gl', 'nor'], ['Rough', 'rough']].map(([k, n]) => get(f[k]['1k'].jpg.url, `tex/${id}_${n}.jpg`)));
});
await pool(PROPS, 5, async (id) => {
  const g = (await files(id)).gltf['1k'].gltf;
  await get(g.url, `props/${id}/${id}.gltf`);
  await Promise.all(Object.entries(g.include).map(([p, v]) => get(v.url, `props/${id}/${p}`)));
});
await pool(Object.values(SKIES), 4, async (id) => {
  const f = await files(id);
  await Promise.all([get(f.hdri['1k'].hdr.url, `sky/${id}.hdr`), get(f.tonemapped.url, `sky/${id}.jpg`)]);
});
console.log('downloaded');

// ───────── convert in a headless browser (canvas → WebP)
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const f = u.startsWith('/c/') ? path.join(CACHE, u.slice(3)) : null;
  if (u === '/') { res.setHeader('content-type', 'text/html'); res.end('<p>x'); return; }
  if (!f || !path.normalize(f).startsWith(CACHE) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.end(fs.readFileSync(f));
}).listen(0);
await new Promise((r) => srv.on('listening', r));
const page = await launch({ width: 400, height: 300 });
await page.goto(`http://localhost:${srv.address().port}/`);
await page.eval(`
  window.img = async (u) => createImageBitmap(await (await fetch('/c/' + u)).blob());
  window.draw = (b, w, h) => { const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, w, h); return [c, x]; };
  window.enc = async (c, q) => { const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: q })).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
  return 1`);
const save = (f, b64) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(b64, 'base64')); };

for (const [name, [id, size, grey]] of Object.entries(TEX)) {
  // albedo.rgb + roughness in alpha (stored as 0.5 + r/2 so premultiplied canvases keep precision)
  const [a, n] = await page.eval(`
    const s = ${size}, [ca, xa] = draw(await img('tex/${id}_diff.jpg'), s, s), [, xr] = draw(await img('tex/${id}_rough.jpg'), s, s), [cn] = draw(await img('tex/${id}_nor.jpg'), s, s);
    const d = xa.getImageData(0, 0, s, s), r = xr.getImageData(0, 0, s, s).data;
    let m = 0; if (${!!grey}) { for (let i = 0; i < d.data.length; i += 4) { const l = d.data[i] * .3 + d.data[i+1] * .59 + d.data[i+2] * .11; m += l; } m /= s * s; }
    for (let i = 0; i < d.data.length; i += 4) {
      if (m) { const l = Math.min(255, (d.data[i] * .3 + d.data[i+1] * .59 + d.data[i+2] * .11) * 170 / m); d.data[i] = d.data[i+1] = d.data[i+2] = l; }
      d.data[i+3] = 128 + (r[i] >> 1);
    }
    const c = new OffscreenCanvas(s, s); c.getContext('2d').putImageData(d, 0, 0);
    return [await enc(c, 0.82), await enc(cn, 0.86)]`);
  save(`${OUT}/tex/${name}.webp`, a); save(`${OUT}/tex/${name}_n.webp`, n);
}
for (const id of PROPS) {
  const src = path.join(CACHE, 'props', id);
  const g = JSON.parse(fs.readFileSync(path.join(src, id + '.gltf'), 'utf8'));
  const dst = path.join(CACHE, 'gltf', id);      // packed later by pack_props.mjs
  fs.mkdirSync(dst, { recursive: true });
  for (const b of g.buffers) { fs.copyFileSync(path.join(src, decodeURIComponent(b.uri)), path.join(dst, path.basename(b.uri))); b.uri = path.basename(b.uri); }
  for (const im of g.images || []) {
    const base = path.basename(im.uri).replace(/\.\w+$/, '');
    const s = /pistol/.test(id) ? 1024 : 512;
    save(`${dst}/${base}.webp`, await page.eval(`const b = await img('props/${id}/${im.uri}'); const [c] = draw(b, ${s}, ${s}); return enc(c, 0.84)`));
    im.uri = base + '.webp'; im.mimeType = 'image/webp';
  }
  fs.writeFileSync(path.join(dst, 'model.gltf'), JSON.stringify(g));
  console.log(id, 'tris', g.meshes.map((m) => m.name + ':' + m.primitives.reduce((a, p) => a + g.accessors[p.indices].count / 3, 0)).join(' '));
}
for (const [name, id] of Object.entries(SKIES)) {
  if (name !== 'room') save(`${OUT}/sky/${name}.webp`, await page.eval(`const b = await img('sky/${id}.jpg'); const [c] = draw(b, ${name === 'night' ? '2048, 1024' : '4096, 2048'}); return enc(c, 0.82)`));
  fs.mkdirSync(`${OUT}/sky`, { recursive: true });
  fs.writeFileSync(`${OUT}/sky/${name}.rgbe`, shrinkHDR(fs.readFileSync(path.join(CACHE, 'sky', id + '.hdr')), 256, 128));
}
await page.close(); srv.close();

// Radiance .hdr → box-filtered w×h raw RGBE bytes
function shrinkHDR(buf, w, h) {
  let p = buf.indexOf('\n\n') + 2;
  const e = buf.indexOf('\n', p), [, H, , W] = buf.toString('latin1', p, e).split(' ').map((v) => +v || v);
  p = e + 1;
  const px = new Float32Array(W * H * 3), line = new Uint8Array(W * 4);
  for (let y = 0; y < H; y++) {
    p += 4;
    for (let c = 0; c < 4; c++) for (let x = 0; x < W;) {
      let n = buf[p++];
      if (n > 128) { n -= 128; const v = buf[p++]; while (n--) line[c * W + x++] = v; } else while (n--) line[c * W + x++] = buf[p++];
    }
    for (let x = 0; x < W; x++) { const f = 2 ** (line[3 * W + x] - 136); for (let c = 0; c < 3; c++) px[(y * W + x) * 3 + c] = line[c * W + x] * f; }
  }
  const out = Buffer.alloc(w * h * 4), bx = W / w, by = H / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = [0, 0, 0];
    for (let j = 0; j < by; j++) for (let i = 0; i < bx; i++) for (let c = 0; c < 3; c++) s[c] += Math.min(40, px[(((y * by + j) | 0) * W + ((x * bx + i) | 0)) * 3 + c]);
    const v = s.map((t) => t / (bx * by)), m = Math.max(...v, 1e-6), ex = Math.ceil(Math.log2(m) + 1e-6), k = 256 / 2 ** ex, o = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) out[o + c] = Math.min(255, v[c] * k);
    out[o + 3] = ex + 128;
  }
  return out;
}
