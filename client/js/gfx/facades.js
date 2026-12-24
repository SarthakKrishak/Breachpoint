// Fronts of the closed buildings (map.decor 'block') and the lift doors of the office. The collision box stays a plain
// box, so everything below head height sticks out a few centimetres only; signs, awnings and beams hang higher up.
const hash = (a, b, c = 0) => { const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return s - Math.floor(s); };

export function facade(d, theme, bounds, geoAt) {
  const [X0, Z0, X1, Z1] = bounds, { x, z, x1, z1, h } = d;
  for (const [axis, at, out, a, b] of [['x', z, -1, x, x1], ['x', z1, 1, x, x1], ['z', x, -1, z, z1], ['z', x1, 1, z, z1]]) {
    if (axis === 'x' ? at <= Z0 || at >= Z1 : at <= X0 || at >= X1) continue;                     // stands against the edge of the map
    // u along the front, y up, d metres out of the wall
    const B = (u0, y0, u1, y1, d0, d1, m, sk = '') => { const p = at + out * d0, q = at + out * d1, lo = Math.min(p, q), hi = Math.max(p, q), cu = (u0 + u1) / 2, g = axis === 'x' ? geoAt(cu, at + out * 0.01).w : geoAt(at + out * 0.01, cu).w; axis === 'x' ? g.box(u0, y0, lo, u1, y1, hi, m, sk) : g.box(lo, y0, u0, hi, y1, u1, m, sk); };
    const L = b - a, n = Math.max(1, Math.round(L / 3.7)), w = L / n, r = (i, k = 0) => hash(at + out * 3 + i * 1.7, a + k * 5.3, h);
    (theme === 'night' ? night : theme === 'desert' ? desert : port)({ B, a, b, L, n, w, h, r, mat: d.mat, side: axis + out });
  }
}

// a window with frame, bars and sill. lit: somebody is at home
function pane(B, u, y, w, h, frame, glass, sill, bars = 1) {
  B(u - w / 2, y, u + w / 2, y + h, 0, 0.02, glass); B(u - w / 2 - 0.09, y - 0.02, u - w / 2, y + h + 0.09, 0, 0.07, frame); B(u + w / 2, y - 0.02, u + w / 2 + 0.09, y + h + 0.09, 0, 0.07, frame); B(u - w / 2, y + h, u + w / 2, y + h + 0.09, 0, 0.07, frame);
  for (let i = 1; i <= bars; i++) { const x = u - w / 2 + w * i / (bars + 1); B(x - 0.025, y, x + 0.025, y + h, 0.02, 0.05, frame); } B(u - w / 2, y + h * 0.52, u + w / 2, y + h * 0.52 + 0.05, 0.02, 0.05, frame); if (sill) B(u - w / 2 - 0.16, y - 0.12, u + w / 2 + 0.16, y - 0.02, 0, 0.13, sill);
}
function roller(B, u, w, h, m, post) { B(u - w / 2, 0, u + w / 2, h, 0, 0.03, m); for (let y = 0.12; y < h - 0.1; y += 0.3) B(u - w / 2 + 0.06, y, u + w / 2 - 0.06, y + 0.045, 0.03, 0.05, 'metal_dark', 'Y'); for (const s of [-1, 1]) B(u + s * (w / 2 + 0.07) - 0.07, 0, u + s * (w / 2 + 0.07) + 0.07, h + 0.05, 0, 0.09, post); B(u - w / 2 - 0.14, h, u + w / 2 + 0.14, h + 0.3, 0, 0.13, 'metal_dark'); }
function door(B, u, m, frame, step = 'concrete') { B(u - 0.48, 0.06, u + 0.48, 2.12, 0, 0.035, m); B(u - 0.6, 0, u - 0.48, 2.24, 0, 0.08, frame); B(u + 0.48, 0, u + 0.6, 2.24, 0, 0.08, frame); B(u - 0.48, 2.12, u + 0.48, 2.24, 0, 0.08, frame); B(u - 0.62, 0, u + 0.62, 0.06, 0, 0.12, step); B(u + 0.3, 1, u + 0.42, 1.05, 0.035, 0.09, 'metal'); }

function night({ B, a, b, n, w, h, r, mat }) {
  const c = 'concrete'; B(a - 0.05, 0, b + 0.05, 0.45, 0, 0.05, c); B(a - 0.1, h - 0.35, b + 0.1, h + 0.12, -0.3, 0.12, c); B(a - 0.04, 2.95, b + 0.04, 3.12, 0, 0.06, c);
  if (mat === 'concrete_wall') {                                        // transformer house: vents and a warning sign
    for (let i = 0; i < n; i++) { const u = a + (i + 0.5) * w; if (r(i) > 0.5) { B(u - 0.8, 0.5, u + 0.8, 2.1, 0, 0.05, 'metal'); for (let y = 0.6; y < 2; y += 0.14) B(u - 0.72, y, u + 0.72, y + 0.07, 0.05, 0.08, 'metal_dark'); } else { door(B, u, 'metal', 'metal_dark'); B(u - 0.2, 1.3, u + 0.2, 1.66, 0.035, 0.045, 'crane'); B(u - 0.05, 1.36, u + 0.05, 1.6, 0.045, 0.05, 'black'); } } return;
  }
  const lit = (i, k) => r(i, k) > 0.78 ? 'glow_win' : 'glass_dark';
  for (let i = 0; i < n; i++) { const u = a + (i + 0.5) * w, k = r(i);
    if (k < 0.24) roller(B, u, Math.min(2.9, w - 0.7), 2.6, 'metal', 'metal_dark');
    else if (k < 0.44) { door(B, u, r(i, 4) > 0.5 ? 'container_red' : 'container_green', 'metal_dark'); B(u - 0.14, 2.46, u + 0.14, 2.62, 0, 0.2, 'metal_dark'); B(u - 0.1, 2.42, u + 0.1, 2.46, 0.04, 0.18, 'glow_warm'); }
    else if (k < 0.72) { pane(B, u, 1.15, 1.5, 1.2, 'metal_dark', lit(i, 1), c, 2); if (k > 0.6) for (let q = -0.6; q <= 0.61; q += 0.2) B(u + q - 0.012, 1.17, u + q + 0.012, 2.33, 0.07, 0.09, 'metal_dark'); }
    else if (k < 0.8) { B(u - 0.55, 1.5, u + 0.55, 2.2, 0, 0.08, 'metal'); for (let y = 1.56; y < 2.16; y += 0.12) B(u - 0.5, y, u + 0.5, y + 0.05, 0.08, 0.1, 'metal_dark'); }
    for (let y = 3.6; y + 1.7 < h; y += 2.5) { pane(B, u, y, 1.15, 1.35, 'concrete', lit(i, y), c, 1); if (r(i, y + 3) > 0.84) { B(u - 0.42, y - 0.75, u + 0.42, y - 0.15, 0, 0.36, 'metal'); B(u - 0.3, y - 0.66, u + 0.3, y - 0.24, 0.36, 0.38, 'metal_dark'); } }
    if (i && r(i, 7) > 0.6) { const p = a + i * w; B(p - 0.05, 0.1, p + 0.05, h - 0.35, 0, 0.1, 'metal_dark', 'yY'); for (const y of [1.2, 3.4, 5]) if (y < h - 0.4) B(p - 0.09, y, p + 0.09, y + 0.06, 0, 0.12, 'metal'); }
  }
}
function desert({ B, a, b, L, n, w, h, r, mat }) {
  const trim = mat === 'plaster' ? 'mud' : 'sandstone'; B(a - 0.05, 0, b + 0.05, 0.4, 0, 0.05, mat === 'plaster' ? 'sandstone_dark' : trim); B(a - 0.08, h - 0.02, b + 0.08, h + 0.16, -0.25, 0.09, trim); B(a, h - 0.62, b, h - 0.52, 0, 0.04, trim);
  for (let u = a + 0.55; u < b - 0.3; u += 1.15) B(u - 0.07, h - 0.95, u + 0.07, h - 0.81, 0, 0.36, 'wood');            // roof beams
  for (let i = 0; i < n; i++) { const u = a + (i + 0.5) * w, k = r(i), col = ['car_blue', 'container_green', 'wood', 'container_blue'][r(i, 2) * 4 | 0];
    if (k < 0.3) { door(B, u, col === 'container_green' ? 'planter' : col === 'container_blue' ? 'car_blue' : col, 'wood', 'sandstone'); for (const y of [0.45, 1.1, 1.75]) B(u - 0.46, y, u + 0.46, y + 0.07, 0.035, 0.055, 'metal_dark'); }
    else if (k < 0.66) { const y = 1.35, H = 1.05, W = 0.8; B(u - W / 2, y, u + W / 2, y + H, 0, 0.015, 'black'); for (const s of [-1, 1]) { const c0 = s < 0 ? u - W / 2 - 0.42 : u + W / 2 + 0.02, open = r(i, 5 + s) > 0.35; if (open) B(c0, y, c0 + 0.4, y + H, 0, 0.045, col); else B(s < 0 ? u - W / 2 : u, y, s < 0 ? u : u + W / 2, y + H, 0.015, 0.05, col); } B(u - W / 2 - 0.08, y - 0.1, u + W / 2 + 0.08, y, 0, 0.12, trim); B(u - W / 2 - 0.06, y + H, u + W / 2 + 0.06, y + H + 0.12, 0, 0.06, 'wood'); }
    else if (k < 0.8) { const W = Math.min(2.6, w - 0.4), cloth = ['container_red', 'white', 'container_blue'][r(i, 3) * 3 | 0]; B(u - W / 2, 0.1, u + W / 2, 2.3, 0, 0.03, 'wood'); for (let q = u - W / 2; q <= u + W / 2 + 0.01; q += W / 4) B(q - 0.04, 0.05, q + 0.04, 2.36, 0.03, 0.06, 'metal_dark'); for (let q = 0, S = W / 6; q < 6; q++) { const m = q % 2 ? 'white' : cloth, p = u - W / 2 + q * S; for (let j = 0; j < 4; j++) B(p, 2.8 - j * 0.09, p + S, 2.83 - j * 0.09, j * 0.31, (j + 1) * 0.31 + 0.01, m); for (let j = 1; j < 4; j++) B(p, 2.8 - j * 0.09, p + S, 2.9 - j * 0.09, j * 0.31, j * 0.31 + 0.012, m); B(p, 2.26, p + S, 2.56, 1.23, 1.25, m); } for (const s of [-1, 1]) B(u + s * W / 2 - 0.02, 2.44, u + s * W / 2 + 0.02, 2.5, 0, 1.24, 'metal_dark'); }   // shop with an awning
    if (h > 5 && r(i, 6) > 0.35) { const y = 3.2; B(u - 0.32, y, u + 0.32, y + 0.8, 0, 0.015, 'black'); B(u - 0.4, y - 0.1, u + 0.4, y, 0, 0.1, trim); for (const q of [-0.16, 0, 0.16]) B(u + q - 0.02, y, u + q + 0.02, y + 0.8, 0.015, 0.05, 'wood'); }
  } void L;
}
function port({ B, a, b, n, w, h, r }) {
  B(a - 0.04, 0, b + 0.04, 0.5, 0, 0.05, 'concrete'); B(a - 0.12, h - 0.3, b + 0.12, h + 0.08, -0.25, 0.15, 'metal_dark');
  for (let i = 0; i < n; i++) { const u = a + (i + 0.5) * w, k = r(i); B(a + i * w - 0.06, 0.5, a + i * w + 0.06, h - 0.3, 0, 0.09, 'metal');
    if (k < 0.34) roller(B, u, Math.min(3, w - 0.6), Math.min(3, h - 0.8), 'metal', 'crane');
    else if (k < 0.52) { door(B, u, 'container_blue', 'metal_dark'); B(u - 0.35, 2.5, u + 0.35, 2.72, 0, 0.04, 'glow_green'); }
    else if (k < 0.64) { B(u - 0.6, 1.2, u + 0.6, 1.9, 0, 0.04, 'white'); B(u - 0.52, 1.72, u + 0.52, 1.82, 0.04, 0.05, 'container_red'); for (const y of [1.3, 1.42, 1.54]) B(u - 0.5, y, u + 0.3, y + 0.045, 0.04, 0.05, 'black'); }
    for (const s of [-0.28, 0.28]) pane(B, u + s * w * 0.8, h - 1.7, 0.95, 0.85, 'metal_dark', 'glass_dark', null, 1);
  }
}

// lift: steel doors in a frame, floor display, call button. face: +1 opens to +z
export function lift(d, geoAt) {
  const g = geoAt(d.x, d.z).w, f = d.face, B = (x0, y0, x1, y1, d0, d1, m) => { const p = d.z + f * d0, q = d.z + f * d1; g.box(d.x + x0, y0, Math.min(p, q), d.x + x1, y1, Math.max(p, q), m); };
  B(-0.92, 0, -0.72, 2.42, 0, 0.07, 'metal_dark'); B(0.72, 0, 0.92, 2.42, 0, 0.07, 'metal_dark'); B(-0.72, 2.22, 0.72, 2.42, 0, 0.07, 'metal_dark'); B(-0.72, 0.01, -0.008, 2.22, 0, 0.03, 'metal'); B(0.008, 0.01, 0.72, 2.22, 0, 0.03, 'metal'); B(-0.72, 0, 0.72, 0.012, 0, 0.16, 'metal_dark');
  B(-0.24, 2.52, 0.24, 2.7, 0, 0.03, 'black'); B(-0.05, 2.56, 0.05, 2.66, 0.03, 0.035, hash(d.x, d.z) > 0.5 ? 'glow_red' : 'glow_green'); B(1.1, 1.05, 1.24, 1.32, 0, 0.02, 'metal'); B(1.145, 1.16, 1.195, 1.21, 0.02, 0.028, 'glow_warm');
}

// inner office walls that cannot be broken: skirting, pictures, here and there a panel of wooden slats. taken(axis, at) = other things hang there
export function officeWall(b, geoAt, taken) {
  const [x, , z] = b.min, [X, Y, Z] = b.max, alongX = X - x > Z - z;
  for (const [at, out] of alongX ? [[z, -1], [Z, 1]] : [[x, -1], [X, 1]]) {
    const a = alongX ? x : z, e = alongX ? X : Z, L = e - a; if (L < 0.8 || taken(alongX, at)) continue;
    const B = (u0, y0, u1, y1, d0, d1, m) => { const p = at + out * d0, q = at + out * d1, lo = Math.min(p, q), hi = Math.max(p, q), g = alongX ? geoAt((u0 + u1) / 2, at).w : geoAt(at, (u0 + u1) / 2).w; alongX ? g.box(u0, y0, lo, u1, y1, hi, m) : g.box(lo, y0, u0, hi, y1, u1, m); };
    B(a, 0, e, 0.1, 0, 0.012, 'metal_dark'); if (L < 2.6) continue;
    const n = Math.max(1, Math.round(L / 4.4)), w = L / n; for (let i = 0; i < n; i++) { const u = a + (i + 0.5) * w, k = hash(u, at, out);
      if (k < 0.2 && w > 2.6) { for (let q = -1.1; q <= 1.11; q += 0.1) B(u + q - 0.03, 0.1, u + q + 0.03, Y - 0.25, 0, 0.022, 'desk'); continue; }
      if (k > 0.74) continue;
      const W = 0.5 + hash(u, at, 3) * 0.35, H = 0.36 + hash(u, at, 4) * 0.12, y = 1.62, C = ['container_red', 'car_blue', 'container_green', 'sandstone', 'planter', 'white', 'crane'], c = (j) => C[hash(u, at, j) * C.length | 0], s = hash(u, at, 9) * 0.8 + 0.6;
      B(u - W - 0.04, y - H - 0.04, u + W + 0.04, y + H + 0.04, 0, 0.018, 'black'); B(u - W, y - H, u + W, y + H, 0.018, 0.022, c(10)); B(u - W, y - H, u - W + W * s, y + H * 0.2, 0.022, 0.025, c(11)); B(u - W * 0.2, y - H * 0.5, u + W * 0.7, y + H * 0.6, 0.025, 0.028, c(12)); B(u - W * 0.7, y - H * 0.1, u + W * 0.1, y + H * 0.35, 0.028, 0.031, c(13)); }
  }
}
