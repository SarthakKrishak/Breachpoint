// A picture of a gun with a finish for the loadout page, made by the game's own renderer in the light of the map that is loaded behind the menu.
import * as THREE from 'three';
import { gunMat, propMat, setJoints, skinMat } from './core.js';
import { gunMesh } from './guns.js';

export function gunPicture(r, id, optic, skin, W = 1000, H = 400) {
  const s = new THREE.Scene(), at = r.map?.spawns?.atk?.[0]; if (!at) return null; let m;
  if (id === 'pistol' && r.vm.p11) {                                    // the scanned pistol belongs to the view model: its parts, with ordinary materials
    r.vm.set('pistol', 0, optic, skin); const own = r.vm.gun.userData; r.vm.gun.userData = {}; m = r.vm.gun.clone(); r.vm.gun.userData = own; const parts = r.vm.p11.parts, slide = parts.find((p) => p.name === 'slide'), u = r.vm.pm[parts.indexOf(slide)].uniforms, sk = propMat({ d: u.tD.value, n: u.tN.value, a: u.tA.value }, { ao: 1, skin });
    m.traverse((n) => { if (!n.isMesh) return; const i = r.vm.pm.indexOf(n.material); n.material = i >= 0 ? parts[i].mat : n.material === r.vm.ps?.[skin] ? sk : gunMat; });
  } else { m = gunMesh(id, optic); setJoints(m.userData.joints, true); const k = skinMat(skin, false); m.traverse((n) => { if (n.isMesh) n.material = k; }); }
  m.traverse((n) => { n.layers.set(0); n.visible = true; n.frustumCulled = false; }); m.position.set(0, 0, 0); m.rotation.set(0, 0, 0); s.add(m); s.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(m), ct = box.getCenter(new THREE.Vector3()), p = new THREE.Group();
  p.position.set(at.x ?? at[0], 1.7, at.z ?? at[1]); p.rotation.set(0.1, Math.PI / 2 + 0.32, 0); s.add(p); p.add(m); m.position.copy(ct).negate(); s.updateMatrixWorld(true);
  box.makeEmpty(); const v = new THREE.Vector3(); m.traverse((n) => { if (!n.isMesh) return; const a = n.geometry.attributes.position; for (let i = 0; i < a.count; i++) box.expandByPoint(v.fromBufferAttribute(a, i).applyMatrix4(n.matrixWorld)); });
  const w = box.max.x - box.min.x, h = box.max.y - box.min.y, half = Math.max(w / 2, h / 2 * W / H) * 1.04, cam = new THREE.OrthographicCamera(-half, half, half * H / W, -half * H / W, 0.1, 10); cam.position.set((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, p.position.z + 3); cam.updateMatrixWorld(true);
  const gl = r.gl, rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }), buf = new Uint16Array(W * H * 4); gl.setRenderTarget(rt); gl.setClearColor(0, 0); gl.clear(); gl.render(s, cam); gl.readRenderTargetPixels(rt, 0, 0, W, H, buf); gl.setRenderTarget(null); rt.dispose();
  // every map has different light, so the picture is brought to the same brightness and to white light
  const V = r.vol, cell = (a, i) => Math.max(0, Math.min(V.n[i] - 1, Math.floor((a - V.min[i]) / V.cell))), L = ((cell(p.position.z, 2) * V.n[1] + cell(1.7, 1)) * V.n[0] + cell(p.position.x, 0)) * 4, w3 = [0, 1, 2].map((i) => (V.data[L + i] / 255) ** 2 + 1e-4), wm = (w3[0] + w3[1] + w3[2]) / 3, B = w3.map((x) => Math.max(0.6, Math.min(2.2, wm / x)));
  const F = THREE.DataUtils.fromHalfFloat; let sum = 0, n = 0; for (let i = 0; i < buf.length; i += 64) if (F(buf[i + 3]) > 0.9) { sum += Math.log(1e-3 + F(buf[i]) * 0.3 + F(buf[i + 1]) * 0.6 + F(buf[i + 2]) * 0.1); n++; } if (!n) return null; const e = Math.min(9, 0.11 / Math.exp(sum / n));
  const c = document.createElement('canvas'); c.width = W; c.height = H; const q = c.getContext('2d'), im = q.createImageData(W, H), d = im.data, tm = (x, i) => { x *= e * B[i]; x = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14); return Math.max(0, Math.min(1, x)) ** (1 / 2.2) * 255; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = ((H - 1 - y) * W + x) * 4, a = Math.min(1, F(buf[o + 3])); if (a <= 0) continue; const t = (y * W + x) * 4; d[t] = tm(F(buf[o]) / a, 0); d[t + 1] = tm(F(buf[o + 1]) / a, 1); d[t + 2] = tm(F(buf[o + 2]) / a, 2); d[t + 3] = a * 255; } q.putImageData(im, 0, 0); return c.toDataURL('image/webp', 0.9);
}
