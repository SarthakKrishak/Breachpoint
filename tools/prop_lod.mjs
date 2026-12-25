// Adds a light version (about a quarter of the triangles, same points) to every packed prop. The game draws it from some distance on.
//   node tools/prop_lod.mjs          run it after tools/pack_props.mjs; running it twice does no harm
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { MeshoptSimplifier as S } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
const DIR = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'client/assets/props'), pad4 = (n) => n + (4 - (n % 4)) % 4; await S.ready;
for (const id of fs.readdirSync(DIR)) {
  const file = path.join(DIR, id, 'model.bin'); if (!fs.existsSync(file) || id === 'service_pistol') continue;      // the pistol is only seen in the hand
  const b = fs.readFileSync(file), n = b.readUInt32LE(0), h = JSON.parse(b.subarray(4, 4 + n).toString()), data = 4 + n; let end = 0; const extra = [], note = [];
  for (const p of h.parts) end = Math.max(end, p.off + pad4(p.nv * 6) + pad4(p.nv * 4) + pad4(p.nv * 3) + pad4(p.ni * 2));
  const body = Buffer.from(b.subarray(data, data + end)); let off = end;
  for (const p of h.parts) {
    delete p.lo; if (p.ni < 1200) { note.push(p.ni / 3); continue; }
    let o = p.off; const q = new Uint16Array(body.buffer.slice(body.byteOffset + o, body.byteOffset + o + p.nv * 6)); o += pad4(p.nv * 6); const uv = new Uint16Array(body.buffer.slice(body.byteOffset + o, body.byteOffset + o + p.nv * 4)); o += pad4(p.nv * 4); const nr = new Int8Array(body.buffer.slice(body.byteOffset + o, body.byteOffset + o + p.nv * 3)); o += pad4(p.nv * 3); const ix = new Uint16Array(body.buffer.slice(body.byteOffset + o, body.byteOffset + o + p.ni * 2));
    const P = Float32Array.from(q, (v, i) => p.po[i % 3] + v / 65535 * p.ps[i % 3]), A = new Float32Array(p.nv * 5); for (let i = 0; i < p.nv; i++) A.set([nr[i * 3] / 127, nr[i * 3 + 1] / 127, nr[i * 3 + 2] / 127, p.uo[0] + uv[i * 2] / 65535 * p.us[0], p.uo[1] + uv[i * 2 + 1] / 65535 * p.us[1]], i * 5);
    const want = Math.round(p.ni / 3 * (p.alpha ? 0.34 : 0.26)) * 3, I = Uint32Array.from(ix); let [r, err] = S.simplifyWithAttributes(I, P, 3, A, 5, [0.1, 0.1, 0.1, 0.5, 0.5], null, want, 0.12, []); if (r.length > want * 1.3) [r, err] = S.simplify(I, P, 3, want, 0.12, ['Permissive']);
    if (r.length > p.ni * 0.6) { note.push(`${p.ni / 3} (kept)`); continue; }
    const u = Buffer.from(Uint16Array.from(r).buffer); p.lo = { off, ni: r.length }; extra.push(u, Buffer.alloc(pad4(u.length) - u.length)); off += pad4(u.length); note.push(`${p.ni / 3} → ${r.length / 3} (off by ${(err * 100).toFixed(1)} %)`);
  }
  let js = JSON.stringify(h); while (js.length % 4) js += ' '; const len = Buffer.alloc(4); len.writeUInt32LE(js.length); fs.writeFileSync(file, Buffer.concat([len, Buffer.from(js), body, ...extra])); console.log(id.padEnd(28), note.join(', '));
}
