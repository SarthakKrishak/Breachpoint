// Map definitions. Everything is axis-aligned boxes so physics is cheap and identical on client & server.
// Coordinates: x/z ground plane, y up, metres.
//  - boxes:      solid, indestructible geometry
//  - softWalls:  destructible walls / barricades, split into panels at runtime
//  - decor:      visual-only items (lamps, windows, palm leaves...)
//  - lights:     point lights (renderer)

function builder(def) {
  const m = {
    ...def,
    boxes: [],
    softWalls: [],
    decor: [],
    lights: [],
  };
  const mn = Math.min, mx = Math.max;
  m.win = (at, barricade = false, w = 1.5) => ({ at, w, h: 2.1, sill: 1.05, barricade });

  m.box = (x0, z0, x1, z1, y0, y1, mat, extra = {}) => {
    m.boxes.push({ min: [mn(x0, x1), y0, mn(z0, z1)], max: [mx(x0, x1), y1, mx(z0, z1)], mat, ...extra });
  };

  m.soft = (x0, z0, x1, z1, y0, y1, mat, kind, axis) => {
    m.softWalls.push({ min: [mn(x0, x1), y0, mn(z0, z1)], max: [mx(x0, x1), y1, mx(z0, z1)], mat, kind, axis });
  };

  // wall from (x0,z0) to (x1,z1) — must be axis aligned.
  // opts: h, t, y0, mat, soft (bool), softMat, doors: [{at, w, h, barricade, sill}] (sill > 0 makes a window)
  m.wall = (x0, z0, x1, z1, o = {}) => {
    const h = o.h ?? 3.5, t = o.t ?? 0.3, y0 = o.y0 ?? 0;
    const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
    const a0 = alongX ? mn(x0, x1) : mn(z0, z1);
    const a1 = alongX ? mx(x0, x1) : mx(z0, z1);
    const c = alongX ? z0 : x0;
    const mat = o.mat ?? 'concrete';
    const soft = !!o.soft;
    const softMat = o.softMat ?? 'drywall';
    const piece = (s, e, py0, py1, kind) => {
      if (e - s < 0.05 || py1 - py0 < 0.05) return;
      if (kind === 'barricade') {
        const bt = 0.1;
        if (alongX) m.soft(s, c - bt / 2, e, c + bt / 2, py0, py1, 'wood', 'barricade', 'x');
        else m.soft(c - bt / 2, s, c + bt / 2, e, py0, py1, 'wood', 'barricade', 'z');
        return;
      }
      if (soft) {
        if (alongX) m.soft(s, c - t / 2, e, c + t / 2, py0, py1, softMat, 'soft', 'x');
        else m.soft(c - t / 2, s, c + t / 2, e, py0, py1, softMat, 'soft', 'z');
      } else {
        if (alongX) m.box(s, c - t / 2, e, c + t / 2, py0, py1, mat);
        else m.box(c - t / 2, s, c + t / 2, e, py0, py1, mat);
      }
    };
    const doors = (o.doors ?? []).slice().sort((a, b) => a.at - b.at);
    let cur = a0;
    for (const d of doors) {
      const w = d.w ?? 1.5, dh = d.h ?? 2.4;
      const s = d.at - w / 2, e = d.at + w / 2;
      piece(cur, s, y0, y0 + h, 'wall');
      piece(s, e, y0 + dh, y0 + h, 'wall');              // lintel
      if (d.sill) piece(s, e, y0, y0 + d.sill, 'wall');
      if (d.barricade) piece(s, e, y0 + (d.sill || 0), y0 + dh, 'barricade');
      cur = e;
    }
    piece(cur, a1, y0, y0 + h, 'wall');
  };

  m.decorAdd = (type, p) => m.decor.push({ type, ...p });
  m.light = (x, y, z, color, intensity = 1, distance = 18) => m.lights.push({ x, y, z, color, intensity, distance });

  m.perimeter = (h, mat) => {
    const [x0, z0, x1, z1] = m.bounds;
    m.box(x0 - 1, z0 - 1, x1 + 1, z0, 0, h, mat);
    m.box(x0 - 1, z1, x1 + 1, z1 + 1, 0, h, mat);
    m.box(x0 - 1, z0, x0, z1, 0, h, mat);
    m.box(x1, z0, x1 + 1, z1, 0, h, mat);
  };

  m.car = (x, z, alongX, mat) => {
    const L = 4.4, W = 1.8;
    if (alongX) {
      m.box(x - L / 2, z - W / 2, x + L / 2, z + W / 2, 0, 1.05, mat);
      m.box(x - 1.1, z - W / 2 + 0.1, x + 1.0, z + W / 2 - 0.1, 1.05, 1.55, 'glass_dark');
    } else {
      m.box(x - W / 2, z - L / 2, x + W / 2, z + L / 2, 0, 1.05, mat);
      m.box(x - W / 2 + 0.1, z - 1.1, x + W / 2 - 0.1, z + 1.0, 1.05, 1.55, 'glass_dark');
    }
  };

  m.lamp = (x, z, color = 0xffb36b, h = 5) => {
    m.box(x - 0.08, z - 0.08, x + 0.08, z + 0.08, 0, h, 'metal_dark');
    m.decorAdd('lampHead', { x, y: h, z, color });
    m.light(x, h - 0.2, z, color, 1.6, 16);
  };

  m.hang = (x, z, y, color, intensity) => { m.decorAdd('hangLight', { x, y, z }); m.light(x, y - 0.3, z, color, intensity, 14); };
  m.palm = (x, z, h) => { m.box(x - 0.2, z - 0.2, x + 0.2, z + 0.2, 0, h, 'palm'); m.decorAdd('palm', { x, y: h, z }); };
  m.finish = () => {
    delete m.hang; delete m.palm;
    delete m.win; delete m.box; delete m.soft; delete m.wall; delete m.decorAdd; delete m.light;
    delete m.perimeter; delete m.car; delete m.lamp; delete m.finish;
    return m;
  };
  return m;
}

// ───────────────────────────────────────── NIGHTFALL — urban warehouse at night
function nightfall() {
  const m = builder({
    id: 'nightfall',
    name: 'Nightfall',
    desc: 'Urban warehouse block under moonlight. Tight alleys, breachable walls.',
    bounds: [-36, -32, 36, 32],
    theme: 'night',
    ground: 'asphalt',
    spawns: {
      atk: [[-12, -27], [-6, -28], [0, -27], [6, -28], [12, -27]],
      def: [[0, 18], [-3, 15], [3, 15], [-3, 20], [3, 20]],
    },
    // arena mode: weapon tables near each spawn (face = side players stand on, along z)
    arena: { atk: { x: 0, z: -24.5, face: -1 }, def: { x: 0, z: 21.25, face: -1 } },
    sites: {
      A: { min: [-16, -4], max: [-8, 6] },
      B: { min: [8, 10], max: [16, 20] },
    },
  });
  m.perimeter(7, 'brick_dark');
  const H = 4.2, T = 0.4;
  // warehouse shell
  m.box(-18.3, -6.3, 18.3, 22.3, H, H + 0.3, 'roof');
  m.wall(-18, -6, 4, -6, { h: H, t: T, mat: 'brick', doors: [m.win(-15.4, true), { at: -12, w: 1.6, barricade: true }, m.win(-3.8), { at: 0, w: 2.4, barricade: true }] });
  m.wall(4, -6, 9, -6, { h: H, t: T, soft: true, softMat: 'plywood' });
  m.wall(9, -6, 18, -6, { h: H, t: T, mat: 'brick', doors: [{ at: 12, w: 1.6, barricade: true }, m.win(15.6, true)] });
  m.wall(-18, 22, 18, 22, { h: H, t: T, mat: 'brick', doors: [{ at: -10, w: 1.6, barricade: true }, { at: 10, w: 1.6, barricade: true }] });
  m.wall(-18, -6, -18, -2, { h: H, t: T, mat: 'brick' });
  m.wall(-18, -2, -18, 3, { h: H, t: T, soft: true, softMat: 'plywood' });
  m.wall(-18, 3, -18, 22, { h: H, t: T, mat: 'brick', doors: [{ at: 12, w: 1.6, barricade: true }, m.win(18.6, true)] });
  m.wall(18, -6, 18, 14, { h: H, t: T, mat: 'brick', doors: [m.win(-3), { at: 2, w: 1.6, barricade: true }, m.win(11, true)] });
  m.wall(18, 14, 18, 19, { h: H, t: T, soft: true, softMat: 'plywood' });
  m.wall(18, 19, 18, 22, { h: H, t: T, mat: 'brick' });
  // interior drywall
  const S = { h: H, t: 0.2, soft: true };
  m.wall(-6, -6, -6, 8, { ...S, doors: [{ at: 3, w: 1.4 }] });
  m.wall(-18, 8, -6, 8, { ...S, doors: [{ at: -12, w: 1.4 }] });
  m.wall(6, 8, 18, 8, { ...S, doors: [{ at: 13, w: 1.4 }] });
  m.wall(6, 8, 6, 22, { ...S, doors: [{ at: 11, w: 1.4 }] });
  m.wall(-6, 12, 6, 12, { ...S, doors: [{ at: 0, w: 1.6 }] });
  m.wall(-6, 12, -6, 22, { ...S, doors: [{ at: 17, w: 1.4 }] });
  // warehouse floor cover
  m.box(-2, -2, 0, 0, 0, 1.2, 'crate');
  m.box(2, 2, 4.4, 3.2, 0, 2.4, 'crate');
  m.box(10, -3, 12, -1, 0, 1.2, 'crate');
  m.box(-4, 4, -2.6, 5.4, 0, 1.2, 'crate');
  m.box(13, 3, 15.4, 4.2, 0, 2.4, 'container_blue');
  // site A
  m.box(-15, -4, -13.6, -2.6, 0, 1.2, 'crate');
  m.box(-10, 1, -8, 2.2, 0, 2.0, 'crate');
  m.box(-17.5, 4, -16.5, 7.5, 0, 2.2, 'metal');
  // site B
  m.box(10, 15, 12, 16.4, 0, 1.2, 'crate');
  m.box(14, 18, 16, 19, 0, 1.0, 'crate');
  m.box(8, 20.6, 14, 21.6, 0, 2.2, 'metal');
  // storage NW
  m.box(-16, 11, -10, 12, 0, 2.2, 'metal');
  m.box(-16, 16, -10, 17, 0, 2.2, 'metal');
  // office
  m.box(-5.6, 20.6, -3, 21.7, 0, 0.8, 'desk');
  m.box(3.6, 12.9, 5.7, 14.0, 0, 0.8, 'desk');
  // street
  m.car(-24, -21, true, 'car_blue');
  m.car(-8, -20.5, true, 'car_red');
  m.car(22, -22, true, 'car_white');
  m.car(30, 6, false, 'car_red');
  m.box(-32, -14, -26, -11.6, 0, 2.6, 'container_red');
  m.box(26, -6, 32, -3.6, 0, 2.6, 'container_blue');
  m.box(-30, 2, -27.6, 8, 0, 2.6, 'container_green');
  m.box(24, 24, 30, 26.4, 0, 2.6, 'container_red');
  m.box(-26, 25, -20, 27.4, 0, 2.6, 'container_blue');
  m.box(-8, -14, -5, -13.4, 0, 1.0, 'concrete');
  m.box(5, -14, 8, -13.4, 0, 1.0, 'concrete');
  m.box(-1.5, -19, 1.5, -18.4, 0, 1.0, 'concrete');
  m.box(-25, -6, -23.8, -2, 0, 1.0, 'concrete');
  m.box(23.8, 12, 25, 16, 0, 1.0, 'concrete');
  m.lamp(-14, -11); m.lamp(14, -11); m.lamp(-25, 12); m.lamp(25, 2); m.lamp(0, 28); m.lamp(-6, -25, 0x9fc4ff); m.lamp(29, -14); m.lamp(-31, -5, 0x9fc4ff); m.lamp(17, 27); m.lamp(-29, 20, 0xffb36b);
  // interior hanging lights
  for (const [x, z, c, i] of [[-12, 1, 0xfff0d0, 1.3], [12, 15, 0xfff0d0, 1.3], [2, -2.5, 0xffd9a0, 1.1], [12, -3.2, 0xffd9a0, 1], [0, 6.5, 0xffd9a0, 1], [12, 5.6, 0xffd9a0, 0.9], [0, 17, 0xfff0d0, 0.9], [-13, 13.9, 0xffd9a0, 1], [-10, 19.6, 0xffd9a0, 0.8]]) m.hang(x, z, 3.9, c, i);
  return m.finish();
}

// ───────────────────────────────────────── DUNE OUTPOST — desert compound
function dune() {
  const m = builder({
    id: 'dune',
    name: 'Dune Outpost',
    desc: 'Sun-bleached desert compound. Long sightlines outside, close fights within.',
    bounds: [-40, -36, 40, 34],
    theme: 'desert',
    ground: 'sand',
    spawns: {
      atk: [[-12, -30], [-6, -31], [0, -30], [6, -31], [12, -30]],
      def: [[0, 21], [-3, 22], [3, 22], [-2, 19], [2, 19]],
    },
    arena: { atk: { x: 0, z: -27.6, face: -1 }, def: { x: 0, z: 24.2, face: -1 } },
    sites: {
      A: { min: [-19, 1], max: [-14, 15] },
      B: { min: [7, 13], max: [19, 19] },
    },
  });
  m.perimeter(7, 'sandstone_dark');
  // compound wall
  const CW = { h: 2.8, t: 0.5, mat: 'mud' };
  m.wall(-24, -10, 24, -10, { ...CW, doors: [{ at: 0, w: 4, h: 2.8 }, { at: -16, w: 2, h: 2.8 }, { at: 16, w: 2, h: 2.8 }] });
  m.wall(-24, -10, -24, 26, { ...CW, doors: [{ at: 8, w: 2.4, h: 2.8 }] });
  m.wall(24, -10, 24, 26, { ...CW, doors: [{ at: 0, w: 2.4, h: 2.8 }] });
  m.wall(-24, 26, 24, 26, { ...CW, doors: [{ at: 0, w: 3, h: 2.8 }] });
  const H = 3.6, T = 0.4, B = { h: H, t: T, mat: 'sandstone' }, P = { h: H, t: T, soft: true, softMat: 'plaster' };
  // west building — site A
  m.box(-20.2, -0.2, -5.8, 16.2, H, H + 0.3, 'roof_sand');
  m.wall(-20, 0, -18, 0, B);
  m.wall(-18, 0, -14, 0, P);
  m.wall(-14, 0, -6, 0, { ...B, doors: [{ at: -10, w: 1.6, barricade: true }, m.win(-7.6, false, 1.2)] });
  m.wall(-6, 0, -6, 3, B);
  m.wall(-6, 3, -6, 7, P);
  m.wall(-6, 7, -6, 16, { ...B, doors: [{ at: 11, w: 1.6, barricade: true }, m.win(14, true)] });
  m.wall(-20, 16, -6, 16, { ...B, doors: [{ at: -16, w: 1.4, barricade: true }] });
  m.wall(-20, 0, -20, 16, { ...B, doors: [m.win(4), m.win(12, true)] });
  m.wall(-13, 0, -13, 16, { h: H, t: 0.25, soft: true, softMat: 'plaster', doors: [{ at: 4, w: 1.4 }, { at: 13, w: 1.4 }] });
  m.box(-18, 6, -16.6, 7.4, 0, 1.1, 'crate');
  m.box(-17, 11, -15.2, 11.8, 0, 1.0, 'wood');
  m.box(-11, 12, -8, 13, 0, 1.0, 'wood');
  m.box(-9, 3, -7.4, 4.6, 0, 1.3, 'crate');
  // east building — site B
  m.box(5.8, 3.8, 20.2, 20.2, H, H + 0.3, 'roof_sand');
  m.wall(6, 4, 6, 7, B);
  m.wall(6, 7, 6, 11, P);
  m.wall(6, 11, 6, 20, { ...B, doors: [{ at: 15, w: 1.6, barricade: true }] });
  m.wall(6, 4, 20, 4, { ...B, doors: [m.win(9), { at: 15, w: 1.6, barricade: true }] });
  m.wall(6, 20, 20, 20, { ...B, doors: [{ at: 10, w: 1.4, barricade: true }, m.win(15.5, true)] });
  m.wall(20, 4, 20, 12, { ...B, doors: [m.win(9)] });
  m.wall(20, 12, 20, 16, P);
  m.wall(20, 16, 20, 20, B);
  m.wall(6, 12, 20, 12, { h: H, t: 0.25, soft: true, softMat: 'plaster', doors: [{ at: 10, w: 1.4 }, { at: 17, w: 1.4 }] });
  m.box(12, 15, 14, 16.2, 0, 1.1, 'crate');
  m.box(16.5, 17.5, 18.5, 19.4, 0, 1.0, 'wood');
  m.box(8, 6, 10, 7.2, 0, 1.2, 'crate');
  m.box(15, 7, 18.5, 8, 0, 2.0, 'wood');
  // courtyard
  m.box(-1, 6, 1, 8, 0, 0.9, 'stone');
  m.box(-4, -4, -2, -3, 0, 1.1, 'wood');
  m.box(2, -6, 4.5, -5, 0, 1.1, 'wood');
  m.box(-2, 11, 2, 11.4, 0, 1.0, 'mud');
  for (const [x, z, h] of [[-3, 16.2, 5], [3, 1.2, 4.5], [-22.4, -5, 5.2], [22.3, 23, 4.8], [-26.5, -22, 5.4], [25.5, -13, 5], [-33, 10, 5.6], [27.5, 3, 4.6], [5, 24.4, 5.1]]) m.palm(x, z, h);
  for (const [x, z, i] of [[-16.6, 9, 1], [-9.6, 7.6, 1], [13, 8.4, 1.1], [13, 14.2, 1.1]]) m.hang(x, z, 3.3, 0xffe2be, i);
  // market corner and ruins
  m.box(-16, -6.6, -12.4, -5.6, 0, 1.0, 'wood');
  m.box(-11.4, -8, -10, -6.6, 0, 1.2, 'crate');
  m.box(11, -3, 14.4, -2, 0, 1.0, 'wood');
  m.box(9, 23, 10.4, 24.4, 0, 1.2, 'crate');
  m.box(-12, 19, -11.6, 23, 0, 1.4, 'mud');
  m.box(24.5, -28, 25, -22.5, 0, 2.2, 'mud');
  m.box(-30, 27.4, -24, 27.8, 0, 1.6, 'mud');
  m.box(30.5, -8, 31, -2, 0, 1.6, 'mud');
  m.box(-22, 20, -20, 22, 0, 1.4, 'crate');
  m.box(20, -8, 22, -6.5, 0, 1.4, 'crate');
  // outside
  m.box(-12, -20, -9, -17, 0, 1.6, 'rock');
  m.box(8, -22, 11, -19.5, 0, 1.3, 'rock');
  m.box(-30, -16, -22, -15.5, 0, 2.2, 'mud');
  m.box(18, -16, 19, -15, 0, 1.1, 'barrel');
  m.box(19.2, -16, 20.2, -15, 0, 1.1, 'barrel');
  m.box(-4, -24, 0, -22, 0, 1.6, 'truck');
  m.box(0, -24, 1.6, -22, 0, 2.3, 'truck');
  m.box(-34, 0, -30, 4, 0, 2, 'rock');
  m.box(30, 8, 34, 12, 0, 2.2, 'rock');
  m.box(-32, 18, -29, 22, 0, 1.4, 'rock');
  m.box(28, -24, 33, -21, 0, 1.8, 'rock');
  m.box(-20, -26, -17, -25, 0, 1.0, 'mud');
  m.box(15, -27, 18, -26.4, 0, 1.0, 'mud');
  m.box(30, 24, 34, 28, 0, 2.6, 'rock');
  return m.finish();
}

// ───────────────────────────────────────── HIGHRISE — office floor
function highrise() {
  const m = builder({
    id: 'highrise',
    name: 'Highrise',
    desc: 'Corporate office floor high above the city at night. Drywall everywhere, so make your own doors.',
    bounds: [-28, -22, 28, 22],
    theme: 'office',
    ground: 'carpet',
    spawns: {
      atk: [[-4, -20], [-2, -18], [0, -20], [2, -18], [4, -20]],
      def: [[-4, 20], [-2, 18], [0, 20], [2, 18], [4, 20]],
    },
    arena: { atk: { x: 0, z: -21.4, face: 1 }, def: { x: 0, z: 21.4, face: -1 } },
    sites: {
      A: { min: [-27, 9], max: [-15, 21] },
      B: { min: [15, 7], max: [27, 21] },
    },
  });
  const H = 3.4;
  m.perimeter(H + 0.2, 'concrete_wall');
  m.box(-29, -23, 29, 23, H, H + 0.2, 'ceiling');
  const S = { h: H, t: 0.2, soft: true };
  // corridors
  m.wall(-28, -1.5, -1.5, -1.5, { ...S, doors: [{ at: -20, w: 1.4 }, { at: -8, w: 1.4 }] });
  m.wall(1.5, -1.5, 28, -1.5, { ...S, doors: [{ at: 8, w: 1.4 }, { at: 20, w: 1.4 }] });
  m.wall(-28, 1.5, -1.5, 1.5, { ...S, doors: [{ at: -22, w: 1.4 }, { at: -10, w: 1.4 }] });
  m.wall(1.5, 1.5, 28, 1.5, { ...S, doors: [{ at: 10, w: 1.4 }, { at: 22, w: 1.4 }] });
  m.wall(-1.5, -16, -1.5, -1.5, { ...S, doors: [{ at: -9, w: 1.4 }] });
  m.wall(1.5, -16, 1.5, -1.5, { ...S, doors: [{ at: -6, w: 1.4 }] });
  m.wall(-1.5, 1.5, -1.5, 16, { ...S, doors: [{ at: 8, w: 1.4 }] });
  m.wall(1.5, 1.5, 1.5, 16, { ...S, doors: [{ at: 12, w: 1.4 }] });
  // south lobby (attackers)
  m.wall(-6, -16, -1.5, -16, S);
  m.wall(1.5, -16, 6, -16, S);
  m.wall(-6, -22, -6, -16, { h: H, t: 0.3, mat: 'concrete_wall', doors: [{ at: -19, w: 1.6, barricade: true }] });
  m.wall(6, -22, 6, -16, { h: H, t: 0.3, mat: 'concrete_wall', doors: [{ at: -19, w: 1.6, barricade: true }] });
  // north lobby (defenders)
  m.wall(-6, 16, -1.5, 16, S);
  m.wall(1.5, 16, 6, 16, S);
  m.wall(-6, 16, -6, 22, { ...S, doors: [{ at: 19, w: 1.4 }] });
  m.wall(6, 16, 6, 22, { ...S, doors: [{ at: 19, w: 1.4 }] });
  // SW: meeting room + open office
  m.wall(-28, -14, -20, -14, { ...S, doors: [{ at: -24, w: 1.4 }] });
  m.wall(-20, -22, -20, -14, { ...S, doors: [{ at: -17, w: 1.4 }] });
  m.box(-26, -20, -22, -17, 0, 0.8, 'desk_dark');
  for (const [x, z] of [[-16, -19.5], [-11, -19.5], [-16, -12], [-11, -12], [-16, -6], [-11, -6], [-26, -10], [-26, -5]]) {
    m.box(x, z, x + 3, z + 1.4, 0, 0.8, 'desk');
    m.box(x, z + 1.4, x + 3, z + 1.5, 0, 1.4, 'partition');
  }
  // NW: site A executive office
  m.wall(-28, 8, -14, 8, { ...S, doors: [{ at: -18, w: 1.4 }] });
  m.wall(-14, 8, -14, 22, { ...S, doors: [{ at: 15, w: 1.4 }] });
  m.wall(-20, 1.5, -20, 8, { ...S, doors: [{ at: 5, w: 1.4 }] });
  m.wall(-14, 16, -6, 16, { ...S, doors: [{ at: -10, w: 1.4 }] });
  m.box(-24, 14, -19, 15.5, 0, 0.8, 'desk_dark');
  m.box(-27.6, 10, -27, 18, 0, 2.2, 'wood');
  m.box(-18, 19.5, -15, 21, 0, 0.8, 'sofa');
  m.box(-12, 5, -8, 6.4, 0, 0.9, 'desk');
  m.box(-26, 3, -23, 4.4, 0, 0.8, 'desk');
  // NE: site B server room
  m.wall(14, 6, 28, 6, { ...S, doors: [{ at: 20, w: 1.4 }] });
  m.wall(14, 6, 14, 22, { ...S, doors: [{ at: 12, w: 1.4 }, { at: 18, w: 1.4 }] });
  m.wall(6, 16, 14, 16, { ...S, doors: [{ at: 10, w: 1.4 }] });
  for (const x of [17, 21, 25]) m.box(x, 9, x + 1, 15, 0, 2.2, 'rack');
  m.box(17, 17.5, 22, 18.5, 0, 2.2, 'rack');
  m.box(8, 4, 11, 5.4, 0, 0.8, 'desk');
  m.box(8, 10, 11, 11.4, 0, 0.8, 'desk');
  m.box(4, 7, 5.4, 9, 0, 1.2, 'crate');
  // SE: kitchen
  m.wall(16, -10, 28, -10, { ...S, doors: [{ at: 22, w: 1.4 }] });
  m.wall(16, -22, 16, -10, { ...S, doors: [{ at: -15, w: 1.4 }] });
  m.box(25, -21.5, 27.6, -13, 0, 1.0, 'counter');
  m.box(19, -18, 21.5, -16.5, 0, 0.8, 'wood');
  for (const [x, z] of [[8, -19.5], [8, -12], [8, -6], [3.5, -12]]) {
    m.box(x, z, x + 3, z + 1.4, 0, 0.8, 'desk');
    m.box(x, z + 1.4, x + 3, z + 1.5, 0, 1.4, 'partition');
  }
  m.box(20, -7, 23, -5.6, 0, 0.8, 'desk');
  // corridor cover
  m.box(-14, -0.9, -12.8, 0.9, 0, 1.0, 'planter');
  m.box(12.8, -0.9, 14, 0.9, 0, 1.0, 'planter');
  m.box(-0.6, 6, 0.6, 7.2, 0, 1.0, 'planter');
  // windows (visual) + ceiling lights
  m.decorAdd('windows', {});
  for (let x = -24; x <= 24; x += 8) for (let z = -18; z <= 18; z += 6) m.decorAdd('ceilLight', { x, y: H - 0.01, z });
  m.light(-20, 3, 15, 0xf4f7ff, 1.2, 18);
  m.light(20, 3, 14, 0x9fd0ff, 1.3, 18);
  m.light(0, 3, -19, 0xf4f7ff, 1.0, 14);
  m.light(0, 3, 0, 0xf4f7ff, 1.0, 16);
  m.light(-14, 3, -10, 0xf4f7ff, 1.0, 16);
  m.light(14, 3, -10, 0xf4f7ff, 1.0, 16);
  m.light(-10, 3, 8, 0xf4f7ff, 0.8, 14);
  m.light(9, 3, 9, 0xf4f7ff, 0.8, 14);
  return m.finish();
}

// ───────────────────────────────────────── BREAKWATER — container port
function breakwater() {
  const m = builder({
    id: 'breakwater',
    name: 'Breakwater',
    desc: 'Container port beside a moored ship. Long lanes between the stacks, close fights in the warehouse.',
    bounds: [-38, -32, 38, 32],
    theme: 'port',
    ground: 'dock',
    spawns: {
      atk: [[-8, -29], [-4, -30], [0, -29], [4, -30], [8, -29]],
      def: [[0, 24], [-3, 25.5], [3, 25.5], [-2, 22.5], [2, 22.5]],
    },
    arena: { atk: { x: 0, z: -26.4, face: -1 }, def: { x: 0, z: 28.4, face: -1 } },
    sites: {
      A: { min: [-28, 2], max: [-19, 12] },
      B: { min: [15, 3], max: [25, 12] },
    },
  });
  // north and south: concrete walls. West: the next warehouse. East: the side of the ship.
  m.box(-39, -33, 39, -32, 0, 4.6, 'concrete_wall');
  m.box(-39, 32, 39, 33, 0, 4.6, 'concrete_wall');
  m.box(-39, -32, -38, 32, 0, 8, 'shed');
  m.box(38, -32, 39, 32, 0, 9, 'hull');
  const C = (x, z, alongX, c, y = 0) => m.box(x, z, x + (alongX ? 6 : 2.4), z + (alongX ? 2.4 : 6), y, y + 2.6, 'container_' + c);
  // warehouse: site A in the big hall, an office and a store on the road side
  const H = 4.6, W = { h: H, t: 0.4, mat: 'shed' }, P = { h: H, t: 0.4, soft: true, softMat: 'plywood' }, S = { h: H, t: 0.2, soft: true };
  m.box(-30.3, -8.3, -7.7, 16.3, H, H + 0.3, 'roof');
  m.wall(-30, -8, -20, -8, { ...W, doors: [{ at: -25, w: 3.2, h: 3 }] });
  m.wall(-20, -8, -15, -8, P);
  m.wall(-15, -8, -8, -8, { ...W, doors: [{ at: -12, w: 1.6, barricade: true }, m.win(-9.6)] });
  m.wall(-30, -8, -30, 1, { ...W, doors: [{ at: -4, w: 1.6, barricade: true }] });
  m.wall(-30, 1, -30, 6, P);
  m.wall(-30, 6, -30, 16, { ...W, doors: [m.win(8, true), { at: 13, w: 1.6, barricade: true }] });
  m.wall(-30, 16, -8, 16, { ...W, doors: [{ at: -24, w: 1.6, barricade: true }, m.win(-19), { at: -12, w: 1.6, barricade: true }] });
  m.wall(-8, -8, -8, 2, { ...W, doors: [{ at: -5, w: 1.6, barricade: true }, m.win(-1, true)] });
  m.wall(-8, 2, -8, 6, P);
  m.wall(-8, 6, -8, 16, { ...W, doors: [{ at: 9, w: 1.6, barricade: true }, m.win(13)] });
  m.wall(-16, -8, -16, 16, { ...S, doors: [{ at: -4.5, w: 1.4 }, { at: 7, w: 1.6 }, { at: 13.6, w: 1.4 }] });
  m.wall(-16, 3, -8, 3, { ...S, doors: [{ at: -12, w: 1.4 }] });
  m.wall(-30, -1, -16, -1, { ...S, doors: [{ at: -27.6, w: 1.4 }, { at: -19.4, w: 1.6 }] });
  m.box(-25.4, 5.6, -21.4, 6.6, 0, 2.2, 'metal');
  m.box(-27.6, 10.4, -25.2, 11.6, 0, 2.4, 'crate');
  m.box(-20.6, 9.8, -19.4, 12.2, 0, 1.2, 'crate');
  m.box(-23, 13.6, -21.8, 14.8, 0, 1.2, 'crate');
  m.box(-29.6, 2, -28.4, 4.4, 0, 1.2, 'crate');
  m.box(-22.4, -5.6, -20, -4.4, 0, 1.2, 'crate');
  m.box(-29.6, -7.4, -28.6, -5.6, 0, 2.2, 'metal');
  m.box(-14.4, -1.4, -12, 0, 0, 0.8, 'desk');
  m.box(-10, -7.4, -8.4, -6.2, 0, 1.1, 'wood');
  m.box(-14.6, 9.6, -10.6, 10.6, 0, 2.2, 'metal');
  m.box(-15.4, 4.2, -14.2, 5.4, 0, 1.2, 'crate');
  m.box(-10, 14.2, -8.6, 15.4, 0, 1.2, 'crate');
  // gatehouse between the two sites
  const G = { h: 3, t: 0.3, mat: 'concrete_wall' }, D = { h: 3, t: 0.3, soft: true };
  m.box(-4.2, -3.7, 2.2, 3.7, 3, 3.25, 'roof');
  m.wall(-4, -3.5, 2, -3.5, { ...G, doors: [m.win(-1, true, 2)] });
  m.wall(-4, 3.5, 2, 3.5, { ...G, doors: [m.win(-1, false, 2)] });
  m.wall(-4, -3.5, -4, 3.5, { ...D, doors: [{ at: -1.6, w: 1.4 }] });
  m.wall(2, -3.5, 2, 3.5, { ...D, doors: [{ at: 1.6, w: 1.4 }] });
  m.box(-1.8, -0.6, 0.4, 0.6, 0, 0.8, 'desk');
  // container yard: site B in the middle, plywood fences close the gaps
  const F = { h: 2.6, t: 0.2, soft: true, softMat: 'plywood' };
  C(9, -9, true, 'red'); C(9, -9, true, 'blue', 2.6); C(15.1, -9, true, 'blue'); C(24.6, -9, true, 'green'); C(24.6, -9, true, 'red', 2.6);
  m.wall(21.1, -7.8, 24.6, -7.8, { ...F, doors: [{ at: 22.8, w: 1.6, barricade: true }] });
  C(9, -6.5, false, 'green'); C(9, 2.6, false, 'blue'); C(9, 2.6, false, 'green', 2.6); C(9, 11.6, false, 'red');
  m.wall(10.2, 8.6, 10.2, 11.6, F);
  C(28.2, -6.5, false, 'red'); C(28.2, 2.6, false, 'green'); C(28.2, 2.6, false, 'blue', 2.6); C(28.2, 11.6, false, 'blue');
  m.wall(29.4, -0.5, 29.4, 2.6, { ...F, doors: [{ at: 1, w: 1.6, barricade: true }] });
  C(11.5, 15.2, true, 'green'); C(22.1, 15.2, true, 'red'); C(22.1, 15.2, true, 'green', 2.6);
  m.wall(17.5, 16.4, 22.1, 16.4, { ...F, doors: [{ at: 19.6, w: 1.6, barricade: true }] });
  C(16.6, -2.8, true, 'red');
  m.box(13, 4.4, 14.4, 5.8, 0, 1.2, 'crate');
  m.box(21.4, 6.6, 23.8, 7.8, 0, 2.4, 'crate');
  m.box(16.6, 10.2, 17.8, 12.6, 0, 1.2, 'crate');
  m.box(25.6, 12.6, 26.6, 13.6, 0, 1.1, 'barrel');
  m.box(26, -5.6, 27.2, -4.4, 0, 1.2, 'crate');
  m.box(13.4, -4, 14.6, -2.8, 0, 1.2, 'crate');
  // quay: the legs of two gantry cranes, bollards
  for (const [z, a] of [[-19, 31.4], [-11, 31.4], [14, 31.4], [22, 31.4], [-19, 36.4], [-11, 36.4], [14, 36.4], [22, 36.4]]) m.box(a, z, a + 0.9, z + 0.9, 0, 13, 'crane');
  m.decorAdd('crane', { x0: 31.85, x1: 36.85, z0: -18.55, z1: -10.55, y: 13 });
  m.decorAdd('crane', { x0: 31.85, x1: 36.85, z0: 14.45, z1: 22.45, y: 13 });
  for (const z of [-26, -4, 8, 28]) m.box(37, z, 37.5, z + 0.5, 0, 0.6, 'metal_dark');
  m.box(33.4, 2, 35.8, 3.2, 0, 1.2, 'crate');
  m.box(32.6, -25.6, 35.6, -25, 0, 1, 'concrete');
  // road and yards
  m.box(-6.4, -14.6, -3.4, -14, 0, 1, 'concrete');
  m.box(2.2, -14.6, 5.2, -14, 0, 1, 'concrete');
  m.box(-1.5, -20.6, 1.5, -20, 0, 1, 'concrete');
  m.box(-3.6, 10.4, 0.4, 12.4, 0, 1.6, 'truck');
  m.box(0.4, 10.4, 2, 12.4, 0, 2.3, 'truck');
  m.box(4.4, 5, 5, 8, 0, 1, 'concrete');
  m.box(-6.4, 18.6, -3.4, 19.2, 0, 1, 'concrete');
  m.box(3.4, 18.6, 6.4, 19.2, 0, 1, 'concrete');
  C(-26, -21, true, 'blue'); C(-26, -21, true, 'red', 2.6); C(-17.4, -24, false, 'green'); C(11.6, -22, true, 'red'); C(20.4, -25, false, 'blue'); C(20.4, -25, false, 'blue', 2.6);
  C(-37.4, 1, false, 'green'); C(-37.4, 1, false, 'green', 2.6);
  m.box(-33.8, -13.4, -32.6, -11, 0, 1.2, 'crate');
  m.box(-36.4, -6, -35.2, -4.8, 0, 1.2, 'crate');
  m.box(-32.4, 18.8, -31.2, 21.2, 0, 1.2, 'crate');
  m.car(-32, -27, true, 'car_white');
  m.car(26, 26.6, true, 'car_blue');
  C(-21, 21.6, true, 'blue'); C(-13, 26, true, 'red'); C(9.4, 21.4, true, 'green'); C(9.4, 21.4, true, 'red', 2.6); C(17.6, 25.6, false, 'blue');
  m.box(27.6, 20.6, 28.8, 21.8, 0, 1.2, 'crate');
  m.box(27.4, -15.4, 28.4, -14.4, 0, 1.1, 'barrel');
  for (const [x, z, i] of [[-25.5, 7.5, 1.3], [-19.2, 3, 1.1], [-23, -4.6, 1.2], [-12, -3, 1], [-12, 7, 1], [-12, 13, 0.8], [-19.6, 12.6, 1]]) m.hang(x, z, 4.3, 0xfff0d8, i);
  m.hang(-1, 0, 2.9, 0xfff0d8, 0.7);
  return m.finish();
}

export const MAPS = {
  nightfall: nightfall(),
  dune: dune(),
  highrise: highrise(),
  breakwater: breakwater(),
};

export const MAP_LIST = ['nightfall', 'dune', 'highrise', 'breakwater'];
