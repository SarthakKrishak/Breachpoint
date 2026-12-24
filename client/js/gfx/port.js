// Scenery of the container port: ship, gantry cranes, warehouse fronts and the stacks beyond the walls.
const COL = ['container_red', 'container_blue', 'container_green', 'shed'];

// the four outer walls. b = box, inner side faces the map; bx(u0, y0, u1, y1, d0, d1, mat, skip): u along the wall, d = metres into the map
export function edgeWall(b, bounds, geoAt) {
  const [x0, z0, x1, z1] = bounds, [a, , c] = b.min, [A, Y, C] = b.max, X = A - a > C - c, I = X ? (c < z0 ? C : c) : (a < x0 ? A : a), into = X ? (c < z0 ? 1 : -1) : (a < x0 ? 1 : -1), s = X ? x0 : z0, e = X ? x1 : z1;
  const bx = (u0, y0, u1, y1, d0, d1, m, sk = '') => { const p = I + into * d0, q = I + into * d1, lo = Math.min(p, q), hi = Math.max(p, q), g = X ? geoAt((u0 + u1) / 2, I).w : geoAt(I, (u0 + u1) / 2).w; X ? g.box(u0, y0, lo, u1, y1, hi, m, sk) : g.box(lo, y0, u0, hi, y1, u1, m, sk); };
  const cut = (n, f) => { for (let i = 0; i < n; i++) f(s + (e - s) * i / n, s + (e - s) * (i + 1) / n, i); };
  if (b.mat === 'hull') {                                               // ship: red below, dark above, white line, plate seams, fenders
    cut(4, (u, v) => { bx(u, 0, v, 1.7, -1, 0, 'hull', 'Y'); bx(u, 1.7, v, Y, -1, 0, 'hull_dark', 'Y'); bx(u, 6.9, v, 7.05, 0, 0.012, 'white'); bx(u, 1.66, v, 1.74, 0, 0.03, 'white'); bx(u, Y - 0.3, v, Y + 0.1, -0.2, 0.08, 'metal_dark'); bx(u, Y + 1.05, v, Y + 1.1, -0.1, -0.05, 'white'); });
    cut(14, (u) => { bx(u - 0.02, 0.1, u + 0.02, Y - 0.3, 0, 0.015, 'hull_dark', 'yY'); bx(u - 0.03, Y, u + 0.03, Y + 1.1, -0.1, -0.05, 'white'); });
    for (const [z, z2] of [[-26, -31], [-4, -14], [8, 17], [28, 31.5]]) { const f = geoAt(x1 - 0.5, z).f; f.tube([x1 - 0.75, 0.52, z + 0.25], [x1 + 0.02, Y - 1.4, z2], 0.035, 0.035, 'crate', 6, false); f.tube([x1 - 0.01, Y - 1.4, z2], [x1 - 0.05, Y - 1.4, z2], 0.24, 0.24, 'black', 12); }   // ropes
    return;
  }
  cut(4, (u, v) => bx(u, 0, v, Y, -1, 0, b.mat, 'Y'));
  if (b.mat === 'shed') {                                               // neighbouring warehouse: plinth, gutter, roller doors, high windows
    bx(s, 0, e, 0.5, 0, 0.05, 'concrete'); bx(s, Y - 0.35, e, Y + 0.05, -0.2, 0.16, 'metal_dark');
    cut(5, (u, v) => { const m = (u + v) / 2; bx(m - 2.2, 0.02, m + 2.2, 4.3, 0, 0.055, 'metal'); for (let y = 0.15; y < 4.1; y += 0.32) bx(m - 2.1, y, m + 2.1, y + 0.05, 0.055, 0.075, 'metal_dark'); for (const k of [-1, 1]) bx(m + k * 2.3 - 0.12, 0, m + k * 2.3 + 0.12, 4.5, 0, 0.12, 'crane'); bx(m - 2.42, 4.3, m + 2.42, 4.55, 0, 0.14, 'metal_dark'); for (const k of [-4.6, 3.6]) if (u + 6.4 + k > u) { bx(m + k - 0.4, 5.4, m + k + 1.4, 6.5, 0, 0.05, 'glass_dark'); } bx(u + 0.1, 0.5, u + 0.2, Y - 0.35, 0, 0.1, 'metal'); });
    return;
  }
  bx(s, 0, e, 0.35, 0, 0.06, 'concrete'); bx(s, Y - 0.06, e, Y + 0.12, -0.35, 0.08, 'concrete');         // concrete wall with posts and wires
  cut(12, (u) => { bx(Math.max(s, u - 0.25), 0, u + 0.25, Y, 0, 0.12, 'concrete', 'Y'); bx(u - 0.03, Y + 0.1, u + 0.03, Y + 1, -0.15, -0.09, 'metal_dark'); });
  for (const y of [0.35, 0.6, 0.85]) bx(s, Y + 0.1 + y, e, Y + 0.115 + y, -0.13, -0.115, 'metal');
}

// ship-to-shore crane standing on the four legs that are part of the map (x0…x1, z0…z1, legs end at y)
export function crane(d, geoAt) {
  const { x0, x1, z0, z1, y } = d, zm = (z0 + z1) / 2, T = 24.5, f = geoAt((x0 + x1) / 2, zm).f, g = geoAt((x0 + x1) / 2, zm).w, m = 'crane', L = 0.42;
  for (const x of [x0, x1]) { for (const z of [z0, z1]) g.box(x - L, y, z - L, x + L, T, z + L, m, 'yY'); for (const [q, h] of [[y - 0.5, 1], [T, 1.2]]) g.box(x - L, q, z0 + L, x + L, q + h, z1 - L, m); f.tube([x, y + 0.6, z0], [x, T - 0.4, zm], 0.16, 0.16, m, 8, false); f.tube([x, y + 0.6, z1], [x, T - 0.4, zm], 0.16, 0.16, m, 8, false); }
  for (const z of [z0, z1]) for (const [q, h] of [[y - 0.5, 1], [T, 1.2]]) g.box(x0 - L, q, z - L, x1 + L, q + h, z + L, m);
  const b0 = x0 - 12, b1 = x1 + 34, B = T + 1.2, P = [x0 + 1, T + 12, zm];
  for (const z of [zm - 1.7, zm + 1.7]) { g.box(b0, B, z - 0.35, b1, B + 1.3, z + 0.35, m); for (const q of [x0, x1]) f.tube([q, B, z], [P[0], P[1], z], 0.24, 0.2, m, 8, false); for (const q of [b1 - 3, x1 + 16, b0 + 1]) f.tube([q, B + 1.3, z], [P[0], P[1], z], 0.07, 0.07, 'metal_dark', 6, false); }
  for (let x = b0; x <= b1; x += 4.6) g.box(x - 0.1, B + 0.4, zm - 1.7, x + 0.1, B + 0.9, zm + 1.7, m);
  g.box(P[0] - 0.3, P[1] - 0.3, zm - 2, P[0] + 0.3, P[1] + 0.3, zm + 2, m); g.box(b0 + 2, B + 1.3, zm - 2.2, b0 + 8, B + 4.1, zm + 2.2, 'white'); g.box(b0 + 1.9, B + 4.1, zm - 2.3, b0 + 8.1, B + 4.3, zm + 2.3, 'metal_dark');
  const h = x1 + 13; g.box(h - 1.4, B - 0.5, zm - 2, h + 1.4, B, zm + 2, 'metal_dark'); g.box(h - 4.4, B - 2.8, zm - 1, h - 2.4, B - 0.2, zm + 1, 'white'); g.box(h - 4.45, B - 2.2, zm - 0.9, h - 4.38, B - 1, zm + 0.9, 'glass_dark');   // trolley, driver's cabin
  for (const a of [-1, 1]) for (const c of [-2.2, 2.2]) f.tube([h + a, B - 0.4, zm + c * 0.6], [h + a, 19.2, zm + c], 0.03, 0.03, 'black', 5, false);
  g.box(h - 1.2, 18.9, zm - 3, h + 1.2, 19.2, zm + 3, m); g.box(h - 1.2, 16.2, zm - 3, h + 1.2, 18.85, zm + 3, d.z0 < 0 ? 'container_red' : 'container_blue', '', true);
}

// everything beyond the walls; nobody gets there, so plain boxes do
export function beyond(far, R, [x0, z0, x1, z1]) {
  const pick = () => COL[R() * COL.length | 0], stack = (x, z, w, d, y, n) => { far.shade = 0.75 + R() * 0.3; for (let i = 0; i < n; i++) far.box(x, y + i * 2.62, z, x + w, y + i * 2.62 + 2.6, z + d, pick(), i ? 'Y' : 'Y', true); far.shade = 1; };
  // the ship: hull going on past the walls, deck cargo, bridge and funnel
  for (const [a, b] of [[z0 - 50, z0 - 1], [z1 + 1, z1 + 44]]) { far.box(x1, 0, a, x1 + 24, 1.7, b, 'hull', 'yY'); far.box(x1, 1.7, a, x1 + 24, 9, b, 'hull_dark', 'Y'); far.box(x1 - 0.02, 6.9, a, x1 + 0.1, 7.05, b, 'white', 'xzZ'); }
  far.box(x1 + 1, 8.6, z0 - 1, x1 + 24, 9, z1 + 1, 'metal_dark');
  for (let z = z0 - 14; z < z1 + 38; z += 6.4) for (let i = 0; i < 6; i++) stack(x1 + 4 + i * 2.9, z, 2.45, 6, 9, 1 + (R() * 4 | 0));
  const bz = z0 - 30; far.box(x1 + 2, 9, bz - 12, x1 + 22, 27, bz, 'white', 'Y'); far.box(x1 - 1, 24, bz - 8, x1 + 25, 27.4, bz + 1.4, 'white'); far.box(x1 - 1.05, 25, bz - 7.6, x1 + 25.05, 26.6, bz + 1.45, 'glass_dark', 'yY'); for (let y = 11; y < 23; y += 3) for (let x = x1 + 3.4; x < x1 + 20; x += 2.6) far.box(x, y, bz, x + 1.1, y + 1.1, bz + 0.06, 'glass_dark', 'Z');
  far.box(x1 + 9, 27, bz - 26, x1 + 15, 34, bz - 18, 'hull'); far.box(x1 + 8.9, 31, bz - 26.1, x1 + 15.1, 32.4, bz - 17.9, 'white'); far.box(x1 + 11.8, 27, bz - 5, x1 + 12.2, 39, bz - 4.6, 'metal_dark');
  // container yards north and south, sheds, silos and light masts
  for (let x = x0 - 24; x < x1 - 12; x += 8.4) for (const [s, z] of [[-1, z0 - 1], [1, z1 + 1]]) for (let k = 0; k < 2; k++) { const n = 1 + (R() * 5 | 0), q = z + s * (6 + k * 9 + R() * 2); stack(x + R(), s < 0 ? q - 2.45 : q, 6, 2.45, 0, n); if (R() > 0.4) stack(x + R(), s < 0 ? q - 5.2 : q + 2.7, 6, 2.45, 0, Math.max(1, n - 1)); }
  for (const [x, z, w, d, h] of [[x0 - 30, z0 - 46, 34, 20, 13], [x0 + 24, z1 + 34, 40, 18, 12], [x0 - 34, z0 - 4, 33, 40, 9.4]]) { far.box(x, 0, z, x + w, h, z + d, 'shed', 'Y'); far.box(x - 0.3, h, z - 0.3, x + w + 0.3, h + 0.5, z + d + 0.3, 'metal_dark', 'Y'); }
  for (let i = 0; i < 4; i++) { const x = x0 - 12, z = z1 - 18 + i * 9; far.tube([x, 0, z], [x, 21, z], 4, 4, 'shed', 20, false); far.tube([x, 21, z], [x, 23.4, z], 4.1, 0.6, 'metal', 20, false); far.tube([x, 7, z], [x, 7.2, z], 4.06, 4.06, 'metal_dark', 20, false); far.tube([x, 14, z], [x, 14.2, z], 4.06, 4.06, 'metal_dark', 20, false); }
  for (const [x, z] of [[x0 + 14, z0 - 5], [x1 - 14, z0 - 6], [x0 + 20, z1 + 5], [x1 - 12, z1 + 5], [x0 - 6, z0 + 14]]) { far.tube([x, 0, z], [x, 24, z], 0.24, 0.12, 'metal', 8, false); far.box(x - 1.3, 23.6, z - 1.3, x + 1.3, 24.1, z + 1.3, 'metal_dark'); for (const s of [-1, 1]) for (const t of [-1, 1]) far.box(x + s * 0.9 - 0.3, 23.3, z + t * 0.9 - 0.3, x + s * 0.9 + 0.3, 23.6, z + t * 0.9 + 0.3, 'white'); }
}
