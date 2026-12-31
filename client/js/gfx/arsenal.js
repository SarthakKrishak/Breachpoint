// More weapons, the grenades and the device, built with the same small set of shapes as guns.js. Every builder gets the group to fill,
// the info record (see buildGun) and the kit of shape helpers. Barrel along -Z, origin at the trigger, x to the right.
import * as THREE from 'three';

const silver = { c: 0x74787c, m: 1, r: 0.34, k: 2, p: 1 }, walnut = { c: 0x6e3c1e, m: 0, r: 0.44, k: 2, p: 1 }, can = { c: 0x5d6358, m: 0.1, r: 0.62, k: 0 }, brick = { c: 0x7c2418, m: 0.1, r: 0.55, k: 0 }, yellow = { c: 0xd8b32a, m: 0, r: 0.6, k: 0 }, blue = { c: 0x3f7fc0, m: 0, r: 0.55, k: 0 }, putty = { c: 0xb9b196, m: 0, r: 0.85, k: 1 }, tape = { c: 0x191a1c, m: 0, r: 0.55, k: 0 }, led = { c: 0x24ff5c, m: 0, r: 0.5, k: 3 }, wireR = { c: 0xb3211b, m: 0, r: 0.5, k: 0 }, wireY = { c: 0xd9ae24, m: 0, r: 0.5, k: 0 }, wireB = { c: 0x2a5fa8, m: 0, r: 0.5, k: 0 }, pcb = { c: 0x1c5a3a, m: 0.1, r: 0.55, k: 0 }, white = { c: 0xd8d8d2, m: 0, r: 0.6, k: 0 };
const group = (g, U, name) => { const q = new THREE.Group(); q.name = name; g.add(q); U[name] = q; return q; };
const mesh = (g, geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
const tube = (g, pts, r, mat, low) => mesh(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), low ? 6 : 18, r, low ? 4 : 7), mat);
const port = (K, g, U, x, y, z, len = 0.055) => { if (K.low) return; K.B(g, 0.003, 0.018, len + 0.005, x, y, z, K.MAT.rubber, 0.001); const b = group(g, U, 'bolt'); K.B(b, 0.004, 0.014, len, x + 0.0004, y, z, K.MAT.bright, 0.001); return b; };

// smoke and fire grenades: a pressed can with a painted band, vents in the lid, fuse, lever and ring
function canister(g, U, K, body, band, r, h, ribs) {
  const { MAT, low } = K, n = low ? 9 : 28, y0 = -0.006, top = y0 + h / 2; U.item = true; const cyl = (R, H, y, mat, seg = n, T = R) => mesh(g, new THREE.CylinderGeometry(T, R, H, seg), mat, 0, y);
  cyl(r, h, y0, body); cyl(r + 0.0012, 0.004, y0 - h / 2 + 0.003, body); cyl(r + 0.0012, 0.004, top - 0.003, body); cyl(r + 0.0005, h * 0.17, y0 + h * 0.18, band); if (!low) { for (let k = 0; k < ribs; k++) { const t = mesh(g, new THREE.TorusGeometry(r, 0.0011, 5, 36), body, 0, y0 - h * 0.1 - k * 0.0085); t.rotation.x = Math.PI / 2; } for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + 0.4; mesh(g, new THREE.CylinderGeometry(0.0026, 0.0026, 0.0012, 10), MAT.tube, Math.cos(a) * r * 0.66, top + 0.0004, Math.sin(a) * r * 0.66); } cyl(r * 0.99, 0.0016, y0 + h * 0.02, white); }
  cyl(0.0105, 0.012, top + 0.005, MAT.steel, low ? 8 : 16); cyl(0.0085, 0.011, top + 0.015, MAT.alu, low ? 8 : 14); const y = top + 0.0215, e = r + 0.0065;
  const lever = group(g, U, 'lever'); K.P(lever, [[0.006, y], [-0.014, y], [-e + 0.004, y - 0.0095], [-e, y - 0.034], [-e, y - 0.09], [-e + 0.0022, y - 0.09], [-e + 0.0022, y - 0.034], [-e + 0.006, y - 0.0115], [-0.0132, y - 0.0035], [0.006, y - 0.0035]], 0.011, MAT.steel, { bevel: 0.0006 });
  const p = group(g, U, 'pin'); if (!low) { const q = mesh(p, new THREE.TorusGeometry(0.0118, 0.00125, 8, 28), MAT.bright, -0.0245, y - 0.009); q.rotation.y = 0.5; const s = mesh(p, new THREE.CylinderGeometry(0.0012, 0.0012, 0.028, 8), MAT.bright, -0.001, y - 0.0075); s.rotation.z = Math.PI / 2; }
  U.pinY = y - 0.0085; U.left = [-0.16, -0.12, 0.05]; U.right = [0, 0, 0]; U.muzzle = -0.05; return null;
}

export const EXTRA = {
  // 7.62 rifle: pressed steel receiver, wooden furniture, curved magazine
  ak(g, U, K) {
    const { B, C, P, T, MAT, pin, disc, seam, low } = K, cover = { c: 0x3b3e43, m: 0.85, r: 0.34, k: 0, p: 1 };
    P(g, [[0.104, -0.016], [0.104, 0.046], [0.096, 0.056], [-0.17, 0.056], [-0.176, 0.048], [-0.176, -0.01], [-0.13, -0.018], [0.09, -0.018]], 0.044, MAT.gunmetal, { bevel: 0.0014 });
    T(g, [[0.102, 0.026, 0.046, 0.066, 0.011, 0.002], [0.094, 0.036, 0.046, 0.076, 0.016, 0.002], [0.08, 0.0395, 0.046, 0.0815, 0.0185, 0.002], [-0.112, 0.0395, 0.046, 0.0815, 0.0185, 0.002]], cover);
    if (!low) { for (let k = 0; k < 6; k++) T(g, [[0.069 - k * 0.028, 0.0394, 0.052, 0.0814, 0.0185, 0.002], [0.0665 - k * 0.028, 0.0404, 0.052, 0.0822, 0.0189, 0.002], [0.0635 - k * 0.028, 0.0404, 0.052, 0.0822, 0.0189, 0.002], [0.061 - k * 0.028, 0.0394, 0.052, 0.0814, 0.0185, 0.002]], cover); for (const s of [-1, 1]) B(g, 0.0026, 0.0045, 0.27, s * 0.0222, 0.0535, -0.036, MAT.gunmetal, 0.0012); B(g, 0.009, 0.006, 0.012, 0, 0.0615, 0.106, MAT.steel, 0.002); }
    T(g, [[-0.112, 0.036, 0.05, 0.0835, 0.012, 0.003], [-0.158, 0.036, 0.05, 0.0835, 0.012, 0.003], [-0.172, 0.036, 0.05, 0.074, 0.012, 0.003]], MAT.gunmetal);
    const b = port(K, g, U, 0.0218, 0.049, -0.055, 0.075); if (b) { B(b, 0.024, 0.0075, 0.009, 0.033, 0.05, -0.088, MAT.steel, 0.003); B(b, 0.008, 0.014, 0.008, 0.046, 0.054, -0.086, MAT.steel, 0.003); }
    if (!low) { const l = B(g, 0.0035, 0.009, 0.115, 0.0238, 0.029, -0.008, MAT.steel, 0.001, 0.05); void l; disc(g, 0.0245, 0.024, 0.05, 0.0085, 0.004, MAT.steel); for (const [y, z] of [[0.002, 0.045], [0.004, -0.018], [0.012, 0.09], [-0.004, -0.15], [0.03, -0.158]]) pin(g, y, z, 0.022, 0.0034); seam(g, 0.0445, -0.009, 0.1, -0.13, 0.001); }
    K.mark(g, 'KR-47', 0.022, 0.037, -0.105, 0.009); K.mark(g, '1974 K 4127', 0.022, 0.0285, -0.105, 0.0056); K.triggerGroup(g, 0, -0.018); K.grip(g, 0.038, -0.018, walnut, 0.102);
    T(g, [[-0.172, 0.046, 0.0, 0.049, 0.01, 0.018], [-0.2, 0.053, -0.0045, 0.0495, 0.012, 0.022], [-0.24, 0.0555, -0.0055, 0.0495, 0.013, 0.023], [-0.34, 0.053, -0.002, 0.0495, 0.012, 0.022], [-0.393, 0.0465, 0.004, 0.0485, 0.011, 0.018]], walnut); T(g, [[-0.182, 0.033, 0.054, 0.086, 0.015, 0.004], [-0.2, 0.0375, 0.052, 0.0895, 0.018, 0.004], [-0.34, 0.0365, 0.052, 0.0885, 0.0175, 0.004], [-0.363, 0.032, 0.054, 0.086, 0.015, 0.004]], walnut);
    if (!low) { for (const s of [-1, 1]) B(g, 0.004, 0.006, 0.13, s * 0.0262, 0.036, -0.28, MAT.rubber, 0.002); B(g, 0.055, 0.05, 0.007, 0, 0.0235, -0.396, MAT.steel, 0.002); B(g, 0.041, 0.034, 0.006, 0, 0.0695, -0.366, MAT.steel, 0.002); }
    C(g, 0.0088, 0.12, 0, 0.069, -0.42, MAT.steel, 14); C(g, 0.0088, 0.32, 0, 0.034, -0.54, MAT.steel, 14); P(g, [[-0.44, 0.022], [-0.44, 0.07], [-0.456, 0.081], [-0.48, 0.074], [-0.486, 0.022]], 0.02, MAT.gunmetal, { bevel: 0.003 });
    C(g, 0.0026, 0.27, 0, 0.018, -0.53, MAT.bright, 6); P(g, [[-0.61, 0.024], [-0.61, 0.05], [-0.618, 0.078], [-0.634, 0.078], [-0.64, 0.05], [-0.64, 0.024]], 0.019, MAT.gunmetal, { bevel: 0.003 });
    for (const s of [-1, 1]) B(g, 0.0034, 0.025, 0.014, s * 0.0102, 0.09, -0.626, MAT.gunmetal, 0.002);
    const mb = C(g, 0.0128, 0.045, 0, 0.034, -0.685, MAT.steel, 14); mb.rotation.x += 0; B(g, 0.016, 0.011, 0.012, 0, 0.042, -0.698, MAT.rubber, 0.002);
    T(g, [[0.1, 0.034, -0.013, 0.045, 0.01, 0.01], [0.128, 0.032, -0.013, 0.0425, 0.014, 0.012], [0.165, 0.0335, -0.02, 0.0405, 0.0155, 0.014], [0.25, 0.0375, -0.054, 0.0345, 0.0175, 0.016], [0.341, 0.041, -0.091, 0.028, 0.018, 0.016]], walnut); B(g, 0.041, 0.121, 0.008, 0, -0.03, 0.344, MAT.steel, 0.003, 0.04);
    const mag = group(g, U, 'mag'); mag.position.set(0, -0.012, -0.092); P(mag, [[-0.035, 0], [0.033, 0], [0.035, -0.045], [0.022, -0.105], [-0.008, -0.168], [-0.02, -0.182], [-0.078, -0.15], [-0.05, -0.098], [-0.037, -0.045]], 0.026, MAT.steel, { bevel: 0.003 });
    if (!low) { for (const s of [-1, 1]) for (const [y, z, r] of [[-0.05, 0.004, 0.13], [-0.09, -0.008, 0.3], [-0.13, -0.026, 0.45]]) B(mag, 0.002, 0.005, 0.052, s * 0.0133, y, z, MAT.gunmetal, 0.001, -r); }
    B(mag, 0.029, 0.007, 0.072, 0, -0.17, -0.046, MAT.gunmetal, 0.002, 0.48);
    U.magAt = [0, -0.15, -0.115]; U.muzzle = -0.72; U.left = [0, 0.0, -0.26]; U.right = [0, -0.072, 0.075]; U.eject = [0.028, 0.052, -0.05];
    if (U.optic.kind === 'iron') return K.iron(-0.626, 0.084, -0.15, 0.084, 0.0145);
    K.rail(g, 0.082, -0.1, 0.085); return K.mountOptic(K.opticGroup(g, U), U.optic, 0.091, -0.02);
  },

  // short overall, long barrel: the action sits behind the trigger
  bullpup(g, U, K) {
    const { B, C, P, T, MAT, pin, disc, seam, vseam, low } = K;
    P(g, [[0.352, -0.066], [0.366, -0.05], [0.366, 0.05], [0.35, 0.066], [-0.17, 0.066], [-0.2, 0.052], [-0.2, -0.004], [-0.17, -0.016], [0.108, -0.016], [0.122, -0.034], [0.226, -0.034], [0.25, -0.062]], 0.05, MAT.od, { bevel: 0.006, round: 0.015 });
    B(g, 0.052, 0.122, 0.013, 0, -0.003, 0.371, MAT.rubber, 0.004); T(g, [[0.29, 0.03, 0.058, 0.074, 0.012, 0.002], [0.265, 0.039, 0.058, 0.084, 0.017, 0.002], [0.125, 0.039, 0.058, 0.084, 0.017, 0.002], [0.1, 0.03, 0.058, 0.073, 0.012, 0.002]], MAT.polymer);
    port(K, g, U, 0.0256, 0.034, 0.15, 0.05); if (!low) { P(g, [[0.2, 0.022], [0.196, 0.047], [0.182, 0.05], [0.18, 0.022]], 0.008, MAT.polymer, { x: 0.028, bevel: 0.002 }); seam(g, 0.0504, 0.006, 0.1, -0.19); vseam(g, 0.0504, 0.092, -0.012, 0.062); for (const [y, z] of [[-0.004, 0.1], [0.05, 0.075], [0.05, 0.3], [-0.05, 0.3], [0.0, -0.15]]) pin(g, y, z, 0.025, 0.0036); for (const s of [-1, 1]) { disc(g, s * 0.0262, 0.006, 0.03, 0.0062, 0.004, MAT.steel); for (let k = 0; k < 4; k++) B(g, 0.002, 0.004, 0.075, s * 0.0254, -0.022 + k * 0.013, 0.305, MAT.rubber, 0.001); } B(g, 0.014, 0.01, 0.02, -0.032, 0.047, -0.135, MAT.steel, 0.003); B(g, 0.004, 0.007, 0.12, -0.0248, 0.047, -0.1, MAT.rubber, 0.001); }
    K.triggerGroup(g, 0, -0.016); K.grip(g, 0.036, -0.014, MAT.polymer, 0.104);
    T(g, [[-0.198, 0.052, -0.002, 0.066, 0.018, 0.018], [-0.212, 0.056, -0.005, 0.068, 0.02, 0.022], [-0.314, 0.054, -0.003, 0.067, 0.02, 0.022], [-0.33, 0.046, 0.004, 0.062, 0.018, 0.018]], MAT.polymer); if (!low) for (let k = 0; k < 3; k++) for (const s of [-1, 1]) B(g, 0.0016, 0.011, 0.023, s * 0.0273, 0.034, -0.232 - k * 0.034, MAT.tube, 0.0008); P(g, [[-0.215, 0.0], [-0.27, 0.0], [-0.252, -0.03], [-0.232, -0.03]], 0.03, MAT.polymer, { bevel: 0.005 });
    K.rail(g, 0.07, -0.31, 0.09); C(g, 0.0102, 0.13, 0, 0.032, -0.385, MAT.steel, 14); K.muzzleBrake(g, 0.032, -0.458, 0.0145, 0.055);
    const mag = group(g, U, 'mag'); mag.position.set(0, -0.03, 0.172); mag.add(K.stanag(0.95));
    U.magAt = [0, -0.16, 0.17]; U.muzzle = -0.49; U.left = [0, 0.0, -0.17]; U.right = [0, -0.07, 0.073]; U.eject = [0.03, 0.036, 0.15];
    return K.mountOptic(K.opticGroup(g, U), U.optic, 0.079, -0.045);
  },

  // pocket-sized automatic: the magazine runs through the grip
  pdw(g, U, K) {
    const { B, C, P, MAT, pin, disc, seam, low } = K;
    P(g, [[0.105, -0.004], [0.105, 0.056], [0.09, 0.068], [-0.172, 0.068], [-0.19, 0.054], [-0.19, 0.004], [-0.172, -0.008], [0.1, -0.008]], 0.044, MAT.polymer, { bevel: 0.005, round: 0.013 });
    P(g, [[0.018, -0.006], [0.064, -0.006], [0.076, -0.108], [0.034, -0.112]], 0.034, MAT.polymer, { bevel: 0.006, round: 0.012 }); if (!low) for (let k = 0; k < 6; k++) B(g, 0.0355, 0.0026, 0.03, 0, -0.03 - k * 0.012, 0.047 + k * 0.0014, MAT.rubber, 0.001, -0.1);
    K.triggerGroup(g, -0.012, -0.006); port(K, g, U, 0.0228, 0.044, -0.045, 0.045);
    if (!low) { seam(g, 0.0446, 0.014, 0.1, -0.186); for (const [y, z] of [[0.004, 0.085], [0.004, -0.12], [0.05, 0.085]]) pin(g, y, z, 0.022, 0.0032); for (const s of [-1, 1]) { disc(g, s * 0.0236, 0.006, 0.032, 0.006, 0.0035, MAT.steel); for (let k = 0; k < 3; k++) B(g, 0.002, 0.018, 0.012, s * 0.0224, 0.034, -0.115 - k * 0.02, MAT.rubber, 0.002); } K.V(g, [[-0.006, 0.094], [0.006, 0.094], [0.007, 0.105], [0.0165, 0.108], [0.0175, 0.1135], [0.0155, 0.117], [-0.0155, 0.117], [-0.0175, 0.1135], [-0.0165, 0.108], [-0.007, 0.105]], 0.0605, 0.0066, MAT.gunmetal); for (let k = 0; k < 4; k++) for (const s of [-1, 1]) B(g, 0.0074, 0.0012, 0.0012, s * 0.0118, 0.0672, 0.1085 + k * 0.0024, MAT.rubber, 0); K.mark(g, 'PD-7', 0.022, 0.03, -0.02, 0.0072); }
    P(g, [[-0.118, -0.006], [-0.176, -0.006], [-0.168, -0.022], [-0.126, -0.022]], 0.028, MAT.polymer, { bevel: 0.004 }); C(g, 0.0088, 0.05, 0, 0.036, -0.212, MAT.steel, 12); K.muzzleBrake(g, 0.036, -0.25, 0.0125, 0.04);
    for (const s of [-1, 1]) C(g, 0.0048, 0.17, s * 0.0145, 0.05, 0.185, MAT.gunmetal, 8); P(g, [[0.268, 0.062], [0.282, 0.062], [0.286, -0.046], [0.272, -0.046]], 0.036, MAT.rubber, { bevel: 0.004 });
    const mag = group(g, U, 'mag'); mag.position.set(0, -0.09, 0.052); P(mag, [[-0.018, 0.06], [0.012, 0.06], [0.032, -0.09], [0.0, -0.094]], 0.022, MAT.steel, { bevel: 0.002 }); B(mag, 0.027, 0.011, 0.042, 0, -0.095, 0.017, MAT.polymer, 0.003, -0.12);
    K.rail(g, 0.068, -0.17, 0.07); U.magAt = [0, -0.17, 0.062]; U.muzzle = -0.275; U.left = [0, 0.0, -0.13]; U.right = [0, -0.062, 0.062]; U.eject = [0.028, 0.046, -0.045];
    return K.mountOptic(K.opticGroup(g, U), U.optic, 0.077, -0.06);
  },

  // magazine-fed shotgun
  autosg(g, U, K) {
    const { B, C, P, T, MAT, pin, disc, seam, low } = K;
    T(g, [[0.094, 0.046, -0.012, 0.068, 0.016, 0.006], [0.074, 0.0535, -0.014, 0.0755, 0.019, 0.006], [-0.194, 0.0535, -0.014, 0.0755, 0.019, 0.006]], MAT.gunmetal);
    const b = port(K, g, U, 0.0272, 0.046, -0.06, 0.082); if (b) B(b, 0.022, 0.009, 0.01, 0.036, 0.046, -0.094, MAT.steel, 0.003);
    if (!low) { seam(g, 0.0545, 0.018, 0.086, -0.19); for (const [y, z] of [[0.0, 0.07], [0.0, -0.03], [0.006, -0.17], [0.06, 0.06]]) pin(g, y, z, 0.027, 0.0038); for (const s of [-1, 1]) disc(g, s * 0.0285, 0.004, 0.035, 0.007, 0.004, MAT.steel); }
    K.triggerGroup(g, 0, -0.014); K.grip(g, 0.038, -0.014, MAT.polymer, 0.11);
    T(g, [[-0.192, 0.056, 0.0, 0.0755, 0.02, 0.02], [-0.21, 0.0615, -0.004, 0.077, 0.022, 0.025], [-0.43, 0.0595, -0.002, 0.0765, 0.022, 0.024], [-0.452, 0.052, 0.005, 0.073, 0.02, 0.02]], MAT.tan); if (!low) for (let k = 0; k < 4; k++) for (const s of [-1, 1]) { B(g, 0.0016, 0.012, 0.035, s * 0.0302, 0.04, -0.24 - k * 0.054, MAT.tube, 0.0008); if (k < 3) B(g, 0.0024, 0.0038, 0.17, s * 0.0296, 0.0215 - k * 0.0066, -0.32, MAT.tan, 0.001); } C(g, 0.0135, 0.22, 0, 0.046, -0.55, MAT.steel, 18); C(g, 0.0095, 0.1, 0, 0.014, -0.48, MAT.gunmetal, 12); B(g, 0.03, 0.05, 0.018, 0, 0.034, -0.47, MAT.gunmetal, 0.004);
    C(g, 0.0175, 0.05, 0, 0.046, -0.665, MAT.gunmetal, 18); if (!low) for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; B(g, 0.005, 0.005, 0.02, Math.cos(a) * 0.0165, 0.046 + Math.sin(a) * 0.0165, -0.678, MAT.rubber, 0.001); }
    C(g, 0.0165, 0.12, 0, 0.044, 0.15, MAT.alu, 16); P(g, [[0.155, 0.07], [0.31, 0.068], [0.326, 0.054], [0.326, -0.06], [0.306, -0.07], [0.22, -0.012], [0.155, 0.018]], 0.044, MAT.tan, { bevel: 0.006, round: 0.016 }); B(g, 0.046, 0.13, 0.014, 0, -0.002, 0.333, MAT.rubber, 0.005);
    const mag = group(g, U, 'mag'); mag.position.set(0, -0.012, -0.095); P(mag, [[-0.042, 0], [0.04, 0], [0.044, -0.06], [0.036, -0.15], [-0.056, -0.142], [-0.046, -0.06]], 0.037, MAT.polymer, { bevel: 0.004 }); if (!low) for (let k = 0; k < 4; k++) B(mag, 0.039, 0.004, 0.066, 0, -0.04 - k * 0.026, -0.003 - k * 0.002, MAT.polymer, 0.001); B(mag, 0.042, 0.013, 0.1, 0, -0.149, -0.01, MAT.rubber, 0.004, -0.09);
    K.rail(g, 0.074, -0.18, 0.07); U.magAt = [0, -0.15, -0.1]; U.muzzle = -0.69; U.left = [0, 0.0, -0.3]; U.right = [0, -0.07, 0.075]; U.eject = [0.034, 0.048, -0.06];
    return K.mountOptic(K.opticGroup(g, U), U.optic, 0.083, -0.05);
  },

  // .45 pistol: brushed steel, wooden grip panels
  heavy(g, U, K) {
    const { B, C, P, MAT, pin, low } = K; U.isPistol = true;
    P(g, [[0.04, 0.012], [-0.118, 0.012], [-0.118, -0.01], [-0.05, -0.01], [-0.044, -0.006], [0.04, -0.006]], 0.024, silver, { bevel: 0.0025 });
    P(g, [[-0.05, -0.006], [-0.05, -0.034], [0.006, -0.038], [0.02, -0.006]], 0.011, silver, { holes: [[[-0.043, -0.011], [-0.043, -0.029], [0.002, -0.032], [0.012, -0.011]]], bevel: 0.0014 });
    P(g, [[0.002, -0.008], [-0.007, -0.024], [-0.001, -0.027], [0.007, -0.01]], 0.007, MAT.bright, { bevel: 0.001 });
    P(g, [[0.014, -0.006], [0.044, -0.006], [0.073, -0.116], [0.066, -0.126], [0.034, -0.12], [0.012, -0.03]], 0.024, silver, { bevel: 0.004 }); for (const s of [-1, 1]) P(g, [[0.021, -0.016], [0.044, -0.018], [0.068, -0.108], [0.042, -0.112]], 0.007, walnut, { x: s * 0.0145, bevel: 0.0024 });
    P(g, [[0.04, 0.01], [0.058, 0.012], [0.066, 0.004], [0.05, -0.012], [0.042, -0.012]], 0.018, silver, { bevel: 0.002 });
    const slide = group(g, U, 'slide'); P(slide, [[0.044, 0.012], [0.044, 0.038], [0.036, 0.0465], [-0.146, 0.0465], [-0.152, 0.04], [-0.152, 0.012]], 0.0262, silver, { bevel: 0.0024, round: 0.006 }); B(slide, 0.003, 0.012, 0.034, 0.0132, 0.037, -0.045, MAT.rubber, 0.001); C(slide, 0.0066, 0.008, 0, 0.032, -0.1525, MAT.gunmetal, 14); C(slide, 0.0048, 0.0086, 0, 0.0185, -0.1525, MAT.steel, 10);
    if (!low) { for (let k = 0; k < 8; k++) B(slide, 0.0272, 0.021, 0.002, 0, 0.029, 0.036 - k * 0.0052, MAT.gunmetal, 0); for (const [y, z] of [[0.004, -0.032], [0.002, 0.026]]) pin(g, y, z, 0.012, 0.0036); for (const s of [-1, 1]) for (const [y, z] of [[-0.03, 0.036], [-0.098, 0.054]]) { const d = mesh(g, new THREE.CylinderGeometry(0.0034, 0.0034, 0.002, 10), MAT.brass, s * 0.0185, y, z); d.rotation.z = Math.PI / 2; } P(g, [[0.043, 0.02], [0.058, 0.032], [0.064, 0.026], [0.05, 0.012]], 0.006, MAT.gunmetal, { bevel: 0.001 }); B(g, 0.003, 0.006, 0.03, -0.0142, 0.009, 0.02, MAT.gunmetal, 0.001); }
    const mag = group(g, U, 'mag'); mag.position.set(0, -0.12, 0.05); P(mag, [[-0.026, 0.07], [-0.002, 0.072], [0.018, -0.004], [-0.012, -0.004]], 0.016, MAT.steel, { bevel: 0.001 }); B(mag, 0.022, 0.009, 0.042, 0, -0.004, 0.002, MAT.gunmetal, 0.002, -0.22);
    U.magAt = [0, -0.12, 0.05]; U.muzzle = -0.165; U.left = [-0.014, -0.068, 0.036]; U.right = [0, -0.06, 0.037]; U.eject = [0.025, 0.042, -0.045]; return K.iron(-0.14, 0.0465, 0.036, 0.0465, 0.0066);
  },

  // six shots of .44. The cylinder swings out to the left on its crane.
  revolver(g, U, K) {
    const { B, C, P, MAT, pin, rr, low } = K; U.isPistol = true;
    P(g, [[0.034, -0.012], [0.04, 0.03], [0.026, 0.053], [-0.05, 0.053], [-0.05, 0.046], [0.0, 0.046], [0.0, 0.006], [-0.05, 0.006], [-0.05, -0.008], [-0.02, -0.012]], 0.02, silver, { bevel: 0.0026 });
    P(g, [[-0.042, -0.006], [-0.036, -0.034], [0.006, -0.036], [0.02, -0.008]], 0.01, silver, { holes: [[[-0.034, -0.01], [-0.03, -0.028], [0.002, -0.03], [0.011, -0.011]]], bevel: 0.0014 }); P(g, [[-0.004, -0.008], [-0.013, -0.024], [-0.006, -0.027], [0.004, -0.01]], 0.007, MAT.bright, { bevel: 0.001 });
    C(g, 0.0092, 0.165, 0, 0.038, -0.132, silver, 18); P(g, rr(-0.049, 0.01, -0.205, 0.034, 0.005), 0.0155, silver, { bevel: 0.003 }); B(g, 0.0095, 0.009, 0.156, 0, 0.0495, -0.127, silver, 0.0015); if (!low) for (let k = 0; k < 5; k++) B(g, 0.0102, 0.0045, 0.013, 0, 0.049, -0.075 - k * 0.022, MAT.rubber, 0.001); C(g, 0.0058, 0.002, 0, 0.038, -0.2152, MAT.tube, 14);
    P(g, [[0.03, 0.036], [0.036, 0.058], [0.05, 0.064], [0.052, 0.056], [0.044, 0.044], [0.04, 0.03]], 0.0075, MAT.gunmetal, { bevel: 0.0014 });
    P(g, [[0.014, -0.004], [0.04, 0.018], [0.056, -0.012], [0.062, -0.055], [0.078, -0.108], [0.066, -0.122], [0.036, -0.118], [0.026, -0.058], [0.012, -0.03]], 0.031, walnut, { bevel: 0.008 }); if (!low) { for (const [y, z] of [[0.0, 0.004], [0.018, 0.026]]) pin(g, y, z, 0.01, 0.0028); for (const s of [-1, 1]) { const d = mesh(g, new THREE.CylinderGeometry(0.0045, 0.0045, 0.002, 12), MAT.brass, s * 0.0158, -0.03, 0.036); d.rotation.z = Math.PI / 2; } B(g, 0.004, 0.012, 0.014, -0.0118, 0.024, 0.022, MAT.gunmetal, 0.0015); }
    const cyl = group(g, U, 'cyl'); cyl.position.set(-0.008, 0.008, 0); C(cyl, 0.0198, 0.047, 0.008, 0.0185, -0.0255, silver, 24); C(cyl, 0.0052, 0.05, 0.004, 0.004, -0.074, silver, 10); C(cyl, 0.0028, 0.07, 0.008, 0.0185, -0.076, MAT.bright, 8);
    for (let k = 0; k < 6; k++) { const a = (k + 0.5) * Math.PI / 3, x = 0.008 + Math.cos(a) * 0.0128, y = 0.0185 + Math.sin(a) * 0.0128; if (!low) { C(cyl, 0.0057, 0.0012, x, y, -0.0016, MAT.brass, 14); C(cyl, 0.0019, 0.0014, x, y, -0.0012, MAT.bright, 8); C(cyl, 0.0052, 0.001, x, y, -0.0492, MAT.tube, 12); const f = (k + 1) * Math.PI / 3; const q = B(cyl, 0.0075, 0.0028, 0.027, 0.008 + Math.cos(f) * 0.0196, 0.0185 + Math.sin(f) * 0.0196, -0.034, MAT.gunmetal, 0.001); if (q) q.rotation.z = f - Math.PI / 2; } }
    U.magAt = [-0.03, 0.02, 0.02]; U.muzzle = -0.23; U.left = [-0.014, -0.066, 0.036]; U.right = [0, -0.058, 0.04]; U.eject = [-0.03, 0.02, 0.0]; return K.iron(-0.19, 0.0535, 0.012, 0.0535, 0.0066);
  },

  // ───────── equipment. The axis of a grenade is vertical and the origin sits in the palm.
  frag(g, U, K) {
    const { B, C, MAT, low } = K, S = low ? 10 : 26; U.item = true;
    const body = [[0, -0.034], [0.016, -0.032], [0.026, -0.024], [0.032, -0.01], [0.0325, 0.003], [0.029, 0.017], [0.021, 0.028], [0.013, 0.033], [0.011, 0.035], [0, 0.035]].map(([x, y]) => new THREE.Vector2(x, y)); mesh(g, new THREE.LatheGeometry(body, S), MAT.od);
    if (!low) { mesh(g, new THREE.TorusGeometry(0.0322, 0.0011, 6, 36), MAT.rubber, 0, -0.002).rotation.x = Math.PI / 2; mesh(g, new THREE.CylinderGeometry(0.0238, 0.0262, 0.0035, 26), yellow, 0, 0.0238); }
    mesh(g, new THREE.CylinderGeometry(0.0105, 0.0115, 0.013, low ? 8 : 16), MAT.steel, 0, 0.041); mesh(g, new THREE.CylinderGeometry(0.0085, 0.0085, 0.011, low ? 8 : 14), MAT.alu, 0, 0.052);
    const lever = group(g, U, 'lever'); K.P(lever, [[0.006, 0.058], [-0.012, 0.058], [-0.024, 0.05], [-0.0375, 0.024], [-0.0395, -0.004], [-0.034, -0.024], [-0.0318, -0.024], [-0.0368, -0.004], [-0.035, 0.023], [-0.0222, 0.047], [-0.0115, 0.0545], [0.006, 0.0545]], 0.012, MAT.steel, { bevel: 0.0006 });
    const p = group(g, U, 'pin'); if (!low) { const r = mesh(p, new THREE.TorusGeometry(0.0118, 0.00125, 8, 28), MAT.bright, -0.0245, 0.049); r.rotation.y = 0.5; const s = mesh(p, new THREE.CylinderGeometry(0.0012, 0.0012, 0.028, 8), MAT.bright, -0.001, 0.0505); s.rotation.z = Math.PI / 2; } void B; void C;
    U.left = [-0.16, -0.12, 0.05]; U.right = [0, 0, 0]; U.muzzle = -0.05; return null;
  },
  flash(g, U, K) {
    const { MAT, low } = K, n = low ? 8 : 24; U.item = true; const cyl = (r, h, y, mat, seg = n, top = r) => mesh(g, new THREE.CylinderGeometry(top, r, h, seg), mat, 0, y);
    cyl(0.0205, 0.082, -0.006, MAT.gunmetal); cyl(0.0235, 0.011, -0.05, MAT.alu, 6); cyl(0.0235, 0.011, 0.038, MAT.alu, 6); if (!low) { cyl(0.0209, 0.012, 0.0215, blue); for (let r = 0; r < 4; r++) for (let k = 0; k < 6; k++) { const a = (k + (r % 2) / 2) * Math.PI / 3, h = mesh(g, new THREE.CylinderGeometry(0.0038, 0.0038, 0.002, 12), MAT.tube, Math.cos(a) * 0.0202, -0.036 + r * 0.0145, Math.sin(a) * 0.0202); h.rotation.set(0, -a, Math.PI / 2, 'YXZ'); } }
    cyl(0.0105, 0.012, 0.048, MAT.steel, low ? 8 : 16); cyl(0.0085, 0.011, 0.058, MAT.alu, low ? 8 : 14);
    const lever = group(g, U, 'lever'); K.P(lever, [[0.006, 0.0645], [-0.014, 0.0645], [-0.026, 0.055], [-0.029, 0.03], [-0.029, -0.03], [-0.0268, -0.03], [-0.0268, 0.03], [-0.024, 0.053], [-0.0132, 0.061], [0.006, 0.061]], 0.011, MAT.steel, { bevel: 0.0006 });
    const p = group(g, U, 'pin'); if (!low) { const r = mesh(p, new THREE.TorusGeometry(0.0118, 0.00125, 8, 28), MAT.bright, -0.0245, 0.0555); r.rotation.y = 0.5; const s = mesh(p, new THREE.CylinderGeometry(0.0012, 0.0012, 0.028, 8), MAT.bright, -0.001, 0.057); s.rotation.z = Math.PI / 2; }
    U.left = [-0.16, -0.12, 0.05]; U.right = [0, 0, 0]; U.muzzle = -0.05; return null;
  },
  smoke(g, U, K) { return canister(g, U, K, can, white, 0.0245, 0.096, 2); },
  fire(g, U, K) { return canister(g, U, K, brick, yellow, 0.0255, 0.086, 3); },
  // Fixed blade: dark coated flats, ground bevels, a saw-toothed stretch of spine, moulded grip. Blade along +Y, edge to -Z, origin in the palm.
  knife(g, U, K) {
    const { B, C, P, MAT, low } = K, flat = { c: 0x6d7276, m: 0.85, r: 0.4, k: 2 }, ground = { c: 0xd2d6da, m: 1, r: 0.3, k: 2 }, grip = { c: 0x1b1c1c, m: 0, r: 0.78, k: 1 }; U.item = true;
    // cross sections along the blade: [y, spine z, where the bevel starts, edge z, half thickness]
    const S = [[0.05, 0.0135, -0.001, -0.0145, 0.0023], [0.062, 0.0135, -0.001, -0.0165, 0.0023], [0.1, 0.0135, -0.002, -0.0168, 0.0022], [0.14, 0.0132, -0.002, -0.0172, 0.0021], [0.162, 0.0105, -0.003, -0.0165, 0.0019], [0.18, 0.0062, -0.0042, -0.0142, 0.0016], [0.197, 0.0004, -0.0052, -0.0106, 0.0011], [0.209, -0.0042, -0.0056, -0.0076, 0.0005], [0.2145, -0.0062, -0.0062, -0.0063, 0.0001]];
    const sheet = (rows, mat) => { const v = []; for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < rows[i].length; j++) { const a = rows[i][j], b = rows[i][j + 1], c = rows[i + 1][j + 1], d = rows[i + 1][j]; v.push(...a, ...b, ...c, ...a, ...c, ...d); } const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); q.computeVertexNormals(); return mesh(g, q, mat); };
    for (const s of [1, -1]) { const o = (r) => (s > 0 ? r : r.reverse()); sheet(S.map(([y, z0, z1, , t]) => o([[s * t, y, z1], [s * t, y, z0]])), flat); sheet(S.map(([y, , z1, z2, t]) => o([[0, y, z2], [s * t, y, z1]])), ground); }
    sheet(S.map(([y, z0, , , t]) => [[t, y, z0], [-t, y, z0]]), flat);
    if (!low) { for (let k = 0; k < 9; k++) B(g, 0.0047, 0.0026, 0.0034, 0, 0.068 + k * 0.0052, 0.0136, MAT.rubber, 0, 0.5); for (const s of [-1, 1]) B(g, 0.0005, 0.068, 0.0028, s * 0.0023, 0.104, 0.0062, MAT.tube, 0); }      // saw teeth, fuller
    P(g, [[-0.03, 0.043], [-0.032, 0.049], [-0.024, 0.0525], [0.019, 0.0525], [0.0235, 0.05], [0.0225, 0.043]], 0.0125, MAT.gunmetal, { bevel: 0.0022 });                                    // guard
    P(g, [[-0.0125, 0.044], [-0.0155, 0.03], [-0.0118, 0.016], [-0.0158, 0.002], [-0.0122, -0.013], [-0.0162, -0.028], [-0.0135, -0.042], [-0.018, -0.056], [0.0125, -0.056], [0.0148, -0.03], [0.0165, -0.005], [0.0142, 0.022], [0.0118, 0.044]], 0.0235, grip, { bevel: 0.0062 });      // finger grooves
    if (!low) for (let k = 0; k < 7; k++) B(g, 0.0245, 0.0021, 0.021, 0, 0.032 - k * 0.0118, 0.0005, MAT.rubber, 0.001);
    P(g, [[-0.0175, -0.0555], [-0.0165, -0.067], [-0.004, -0.073], [0.0115, -0.067], [0.0125, -0.0555]], 0.0165, MAT.gunmetal, { bevel: 0.003 }); if (!low) { const h = mesh(g, new THREE.TorusGeometry(0.0042, 0.0012, 6, 16), MAT.bright, 0, -0.0655, 0.0045); h.rotation.y = Math.PI / 2; } void C;
    U.left = [-0.16, -0.12, 0.05]; U.right = [0, 0, 0]; U.muzzle = -0.05; return null;
  },
  // Four wrapped charges, a timer board with display and keypad, wiring, battery and aerial. Faces +Z; on the ground it lies on its back.
  device(g, U, K) {
    const { B, MAT, low } = K; U.item = true;
    for (let k = 0; k < 4; k++) B(g, 0.0505, 0.142, 0.036, -0.0795 + k * 0.053, 0, -0.012, putty, 0.006); for (const y of [-0.048, 0.048]) B(g, 0.219, 0.02, 0.0405, 0, y, -0.012, tape, 0.006);
    if (!low) for (const s of [-1, 1]) { B(g, 0.0455, 0.034, 0.0006, s * 0.079, 0.0, 0.0065, white, 0); for (let k = 0; k < 4; k++) B(g, 0.036 - (k % 2) * 0.012, 0.0028, 0.0006, s * 0.079, 0.0105 - k * 0.007, 0.0071, MAT.rubber, 0); }
    B(g, 0.108, 0.116, 0.017, 0, 0.0, 0.0155, MAT.polymer, 0.005); B(g, 0.094, 0.034, 0.003, 0, 0.034, 0.0245, tape, 0.001);                                  // housing, display frame
    if (!low) { for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) B(g, 0.0165, 0.0112, 0.006, -0.0215 + c * 0.0215, 0.0045 - r * 0.0148, 0.0262, r === 3 && c !== 1 ? (c ? wireR : pcb) : MAT.alu, 0.0024); for (const [x, y] of [[-0.048, 0.052], [0.048, 0.052], [-0.048, -0.052], [0.048, -0.052]]) { const s = mesh(g, new THREE.CylinderGeometry(0.003, 0.003, 0.002, 10), MAT.bright, x, y, 0.0245); s.rotation.x = Math.PI / 2; } }
    B(g, 0.05, 0.02, 0.026, 0.083, -0.05, 0.019, MAT.rubber, 0.004); B(g, 0.01, 0.006, 0.02, 0.1, -0.036, 0.02, MAT.brass, 0.001);                          // battery
    B(g, 0.032, 0.05, 0.006, -0.082, 0.028, 0.0125, pcb, 0.001); if (!low) for (let k = 0; k < 5; k++) B(g, 0.007 + (k % 3) * 0.003, 0.006, 0.005, -0.09 + (k % 2) * 0.014, 0.012 + k * 0.008, 0.0175, k % 2 ? MAT.brass : MAT.rubber, 0.001);
    const W = [[[-0.07, 0.05, 0.015], [-0.055, 0.07, 0.034], [-0.03, 0.062, 0.02]], [[-0.094, 0.02, 0.016], [-0.108, -0.02, 0.03], [-0.072, -0.052, 0.026], [-0.05, -0.034, 0.02]], [[0.07, -0.044, 0.026], [0.066, -0.006, 0.036], [0.05, 0.004, 0.02]], [[0.098, -0.042, 0.026], [0.106, 0.02, 0.034], [0.07, 0.06, 0.03], [0.044, 0.056, 0.02]]], M = [wireR, wireB, wireY, wireR]; W.forEach((p, i) => { if (!low || i % 2) tube(g, p, 0.0022, M[i], low); });
    const a = mesh(g, new THREE.CylinderGeometry(0.0016, 0.0022, 0.1, 8), MAT.steel, 0.046, 0.1, 0.012); a.rotation.z = -0.18; mesh(g, new THREE.SphereGeometry(0.0036, 8, 6), MAT.rubber, 0.055, 0.15, 0.012);
    const l = group(g, U, 'led'); B(l, 0.0062, 0.0062, 0.005, 0.0425, 0.0565, 0.0246, led, 0); U.screen = [0, 0.034, 0.0263, 0.086, 0.0264];
    U.left = [-0.075, -0.01, 0.02]; U.right = [0.06, -0.06, 0.03]; U.muzzle = -0.05; return null;
  },
};
