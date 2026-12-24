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

  // everything after m.off(dx, dz) is moved by that much, until m.off()
  let ox = 0, oz = 0; m.off = (dx = 0, dz = 0) => { ox = dx; oz = dz; };
  m.box = (x0, z0, x1, z1, y0, y1, mat, extra = {}) => {
    x0 += ox; x1 += ox; z0 += oz; z1 += oz;
    m.boxes.push({ min: [mn(x0, x1), y0, mn(z0, z1)], max: [mx(x0, x1), y1, mx(z0, z1)], mat, ...extra });
  };

  // a closed building: a solid box, drawn with windows, doors and a cornice
  m.block = (x0, z0, x1, z1, h, mat) => { m.box(x0, z0, x1, z1, 0, h, mat, { block: true }); m.decorAdd('block', { x: x0, z: z0, x1: x1 + ox, z1: z1 + oz, h, mat }); };

  m.soft = (x0, z0, x1, z1, y0, y1, mat, kind, axis) => {
    x0 += ox; x1 += ox; z0 += oz; z1 += oz;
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

  m.decorAdd = (type, p) => m.decor.push({ type, ...p, x: (p.x || 0) + ox, z: (p.z || 0) + oz });
  m.light = (x, y, z, color, intensity = 1, distance = 18) => m.lights.push({ x: x + ox, y, z: z + oz, color, intensity, distance });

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
    delete m.hang; delete m.palm; delete m.off; delete m.block;
    delete m.win; delete m.box; delete m.soft; delete m.wall; delete m.decorAdd; delete m.light;
    delete m.perimeter; delete m.car; delete m.lamp; delete m.finish;
    return m;
  };
  return m;
}

// ───────────────────────────────────────── NIGHTFALL — warehouse district at night
function nightfall() {
  const m = builder({
    id: 'nightfall',
    name: 'Nightfall',
    desc: 'A warehouse district under moonlight. Winding alleys, a garage, a loading yard and plenty of walls to breach.',
    bounds: [-52, -46, 52, 46],
    theme: 'night',
    ground: 'asphalt',
    spawns: {
      atk: [[-8, -41.5], [-4, -42.5], [0, -41], [4, -42.5], [8, -41.5]],
      def: [[-8, 41.5], [-4, 42.5], [0, 41], [4, 42.5], [8, 41.5]],
    },
    // Showdown: weapon tables near each spawn (face = side players stand on, along z)
    arena: { atk: { x: 0, z: -38.2, face: -1 }, def: { x: 0, z: 39.2, face: 1 } },
    sites: {
      A: { min: [-44, 2], max: [-35, 11] },
      B: { min: [32, 9], max: [42, 18] },
    },
  });
  m.perimeter(7, 'brick_dark');
  // the closed buildings that make streets out of the open ground
  m.block(-15, -35, 15, -27, 7, 'brick'); m.block(-40, -35, -22, -22, 8, 'brick_dark'); m.block(20, -35, 38, -24, 6.5, 'brick');
  m.block(-38, -14, -28, -7, 6, 'brick'); m.block(28, -14, 38, -6, 7, 'brick_dark'); m.block(-3, -22, 5, -14.2, 5, 'concrete_wall');
  m.block(-20, 28, 20, 36, 7, 'brick'); m.block(-46, 26, -29, 38, 7.5, 'brick_dark'); m.block(29, 28, 46, 38, 6.5, 'brick');
  // both teams start in a yard with gates to the sides
  const Y = { h: 4.6, t: 0.5, mat: 'brick_dark' };
  m.wall(-15, -46, -15, -35, { ...Y, doors: [{ at: -39, w: 3, h: 4.6 }] }); m.wall(15, -46, 15, -35, { ...Y, doors: [{ at: -43.6, w: 3, h: 4.6 }] });
  m.wall(-15, 36, -15, 46, { ...Y, doors: [{ at: 43.6, w: 3, h: 4.6 }] }); m.wall(15, 36, 15, 46, { ...Y, doors: [{ at: 38.6, w: 3, h: 4.6 }] });
  // ── the warehouse in the middle
  const H = 4.2, T = 0.4, S = { h: H, t: 0.2, soft: true };
  m.off(0, -8);
  m.box(-18.3, -6.3, 18.3, 22.3, H, H + 0.3, 'roof');
  m.wall(-18, -6, 6, -6, { h: H, t: T, mat: 'brick', doors: [m.win(-15.4, true), { at: -12, w: 1.6, barricade: true }, { at: -6.6, w: 2.4, barricade: true }] });
  m.wall(6, -6, 11, -6, { h: H, t: T, soft: true, softMat: 'plywood' });
  m.wall(11, -6, 18, -6, { h: H, t: T, mat: 'brick', doors: [{ at: 13, w: 1.6, barricade: true }, m.win(16, true)] });
  m.wall(-18, 22, 18, 22, { h: H, t: T, mat: 'brick', doors: [{ at: -10, w: 1.6, barricade: true }, { at: 10, w: 1.6, barricade: true }] });
  m.wall(-18, -6, -18, -2, { h: H, t: T, mat: 'brick' });
  m.wall(-18, -2, -18, 3, { h: H, t: T, soft: true, softMat: 'plywood' });
  m.wall(-18, 3, -18, 22, { h: H, t: T, mat: 'brick', doors: [{ at: 12, w: 1.6, barricade: true }, m.win(18.6, true)] });
  m.wall(18, -6, 18, 14, { h: H, t: T, mat: 'brick', doors: [m.win(-3), { at: 2, w: 1.6, barricade: true }, m.win(11, true)] });
  m.wall(18, 14, 18, 19, { h: H, t: T, soft: true, softMat: 'plywood' });
  m.wall(18, 19, 18, 22, { h: H, t: T, mat: 'brick' });
  m.wall(-6, -6, -6, 8, { ...S, doors: [{ at: 3, w: 1.4 }] });
  m.wall(-18, 8, -6, 8, { ...S, doors: [{ at: -12, w: 1.4 }] });
  m.wall(6, 8, 18, 8, { ...S, doors: [{ at: 13, w: 1.4 }] });
  m.wall(6, 8, 6, 22, { ...S, doors: [{ at: 11, w: 1.4 }] });
  m.wall(-6, 12, 6, 12, { ...S, doors: [{ at: 0, w: 1.6 }] });
  m.wall(-6, 12, -6, 22, { ...S, doors: [{ at: 17, w: 1.4 }] });
  m.box(-2, -2, 0, 0, 0, 1.2, 'crate'); m.box(2, 2, 4.4, 3.2, 0, 2.4, 'crate'); m.box(10, -3, 12, -1, 0, 1.2, 'crate'); m.box(-4, 4, -2.6, 5.4, 0, 1.2, 'crate'); m.box(13, 3, 15.4, 4.2, 0, 2.4, 'container_blue');
  m.box(-15, -4, -13.6, -2.6, 0, 1.2, 'crate'); m.box(-10, 1, -8, 2.2, 0, 2.0, 'crate'); m.box(-17.5, 4, -16.5, 7.5, 0, 2.2, 'metal');
  m.box(10, 15, 12, 16.4, 0, 1.2, 'crate'); m.box(14, 18, 16, 19, 0, 1.0, 'crate'); m.box(8, 20.6, 8.9, 21.6, 0, 2.2, 'metal'); m.box(11.4, 20.6, 16, 21.6, 0, 2.2, 'metal');
  m.box(-16, 11, -10, 12, 0, 2.2, 'metal'); m.box(-16, 16, -11, 17, 0, 2.2, 'metal'); m.box(-5.6, 20.6, -3, 21.7, 0, 0.8, 'desk'); m.box(3.6, 12.9, 5.7, 14.0, 0, 0.8, 'desk');
  for (const [x, z, c, i] of [[-12, 1, 0xfff0d0, 1.3], [12, 15, 0xfff0d0, 1.3], [2, -2.5, 0xffd9a0, 1.1], [12, -3.2, 0xffd9a0, 1], [0, 6.5, 0xffd9a0, 1], [12, 5.6, 0xffd9a0, 0.9], [0, 17, 0xfff0d0, 0.9], [-13, 13.9, 0xffd9a0, 1], [-10, 19.6, 0xffd9a0, 0.8]]) m.hang(x, z, 3.9, c, i);
  m.off();
  // ── site A: the garage in the west
  const G = { h: 4.4, t: 0.4, mat: 'brick' }, P = { h: 4.4, t: 0.4, soft: true, softMat: 'plywood' }, I = { h: 4.4, t: 0.2, soft: true };
  m.box(-46.3, -2.3, -27.7, 20.3, 4.4, 4.7, 'roof');
  m.wall(-46, -2, -28, -2, { ...G, doors: [{ at: -41, w: 3, h: 3 }, m.win(-33, true)] });
  m.wall(-28, -2, -28, 8, { ...G, doors: [{ at: 3, w: 1.8, barricade: true }] }); m.wall(-28, 8, -28, 12.8, P); m.wall(-28, 12.8, -28, 20, { ...G, doors: [m.win(17)] });
  m.wall(-46, 20, -28, 20, { ...G, doors: [m.win(-41, true), { at: -32.6, w: 1.6, barricade: true }] });
  m.wall(-46, -2, -46, 20, { ...G, doors: [m.win(4, true), { at: 15.4, w: 1.6, barricade: true }] });
  m.wall(-36, 13, -28, 13, { ...I, doors: [{ at: -30.4, w: 1.4 }] }); m.wall(-36, 13, -36, 20, { ...I, doors: [{ at: 17.6, w: 1.4 }] });
  m.car(-31.4, 7.4, false, 'car_white'); m.box(-45.6, 5.4, -44.4, 8.6, 0, 2.2, 'metal'); m.box(-40.4, 5.6, -38.8, 7.2, 0, 1.2, 'crate'); m.box(-37.4, 1.2, -36, 2.6, 0, 1.2, 'crate'); m.box(-41.6, 12.4, -38, 13.4, 0, 2.2, 'metal');
  m.box(-45.6, 17.6, -43, 19.6, 0, 1.1, 'crate'); m.box(-35.6, 15.8, -33, 17, 0, 0.8, 'desk'); m.box(-29.8, 18.6, -28.4, 19.6, 0, 2.2, 'metal'); m.box(-34.6, -1.6, -31.2, -0.6, 0, 1, 'wood');
  for (const [x, z, c, i] of [[-40, 3, 0xfff0d0, 1.3], [-32, 1.4, 0xffd9a0, 1], [-38.8, 10, 0xfff0d0, 1.2], [-41, 17, 0xffd9a0, 1], [-32, 16.8, 0xfff0d0, 0.9]]) m.hang(x, z, 4.1, c, i);
  // ── site B: the loading yard in the east, half of it under a canopy
  const B = { h: 3.2, t: 0.4, mat: 'brick' }, F = { h: 3.2, t: 0.3, soft: true, softMat: 'plywood' };
  m.wall(28, 2, 46, 2, { ...B, doors: [{ at: 33.6, w: 3.2, h: 3.2 }] }); m.wall(28, 2, 28, 12, { ...B, doors: [{ at: 7.6, w: 2, h: 3.2 }] }); m.wall(28, 12, 28, 17, F); m.wall(28, 17, 28, 22, B);
  m.wall(28, 22, 46, 22, { ...B, doors: [{ at: 40.6, w: 3, h: 3.2 }] }); m.wall(46, 2, 46, 22, { ...B, doors: [{ at: 16, w: 2, h: 3.2 }] });
  m.box(36, 9.8, 46.3, 22.3, 4.2, 4.5, 'roof'); for (const [x, z] of [[36.2, 10], [36.2, 16], [36.2, 21.4], [41, 10]]) m.box(x, z, x + 0.3, z + 0.3, 0, 4.2, 'metal_dark');
  m.box(30.2, 15.4, 32.6, 21.4, 0, 2.6, 'container_blue'); m.box(39, 4, 45, 6.4, 0, 2.6, 'container_red'); m.box(39, 4, 45, 6.4, 2.6, 5.2, 'container_green'); m.box(36, 12.6, 38.4, 13.8, 0, 1.2, 'crate'); m.box(42.8, 11.6, 44, 14, 0, 2.2, 'crate'); m.box(33.4, 8, 34.8, 9.4, 0, 1.2, 'crate'); m.box(40.4, 17.6, 43, 18.8, 0, 1.1, 'wood'); m.box(29, 3, 30.2, 4.2, 0, 1.1, 'barrel'); m.box(37.4, 19.6, 38.6, 21.2, 0, 1.2, 'crate');
  m.hang(40.4, 13, 3.9, 0xfff0d0, 1.4); m.hang(40.4, 19, 3.9, 0xffd9a0, 1.1);
  // ── streets: what stands in them keeps every view short
  m.box(-13, -27, -10.6, -21, 0, 2.6, 'container_red'); m.box(8.4, -20.2, 10.8, -14.2, 0, 2.6, 'container_green'); m.car(-24, -18, true, 'car_blue'); m.car(9, -24.5, true, 'car_red'); m.car(22, -19, false, 'car_white'); m.box(-19, -22, -16, -21.4, 0, 1, 'concrete'); m.box(16, -22.6, 19, -22, 0, 1, 'concrete'); m.box(30, -19, 33, -18.4, 0, 1, 'concrete'); m.box(-34, -19, -31, -18.4, 0, 1, 'concrete');
  m.box(-23.2, -4, -20.8, 2, 0, 2.6, 'container_blue'); m.box(-21.9, -31, -19.5, -25, 0, 2.6, 'container_green'); m.box(-26.6, 5.4, -25.4, 6.6, 0, 1.2, 'crate'); m.box(18.3, -4.4, 20.7, 1.6, 0, 2.6, 'container_red'); m.box(23.2, 4, 25.6, 10, 0, 2.6, 'container_green'); m.box(25.4, -4, 26.6, -1.4, 0, 1.2, 'crate'); m.box(-26, -11.6, -23, -11, 0, 1, 'concrete'); m.box(22.6, -10.6, 25.6, -10, 0, 1, 'concrete');
  m.box(-47, -26, -44.6, -20, 0, 2.6, 'container_green'); m.car(-49.6, -12, false, 'car_red'); m.box(-43.4, -9.4, -40.4, -8.8, 0, 1, 'concrete'); m.car(-31, -40, true, 'car_white'); m.box(-46, -43, -43.6, -41.8, 0, 1.2, 'crate');
  m.box(-52, 4, -48.6, 6.4, 0, 2.6, 'container_red'); m.box(-49.4, 11.4, -46.2, 11.9, 0, 2.8, 'brick_dark'); m.box(-51.6, 20.8, -50, 22.4, 0, 1.2, 'crate');
  m.box(43.4, -28, 45.8, -22, 0, 2.6, 'container_blue'); m.car(48.6, -15, false, 'car_blue'); m.box(40.6, -9, 43.6, -8.4, 0, 1, 'concrete'); m.car(30, -40.4, true, 'car_blue'); m.box(48.6, 5, 52, 7.4, 0, 2.6, 'container_green'); m.box(46.2, 11.6, 49.6, 12.1, 0, 2.8, 'brick_dark'); m.box(50, 23, 51.6, 24.6, 0, 1.2, 'crate');
  m.box(-8, 17.4, -2, 19.8, 0, 2.6, 'container_blue'); m.box(4.4, 23.6, 10.4, 26, 0, 2.6, 'container_red'); m.car(-15.4, 24.4, true, 'car_blue'); m.box(15, 18, 18, 18.6, 0, 1, 'concrete'); m.box(-24.6, 21.4, -23.4, 24, 0, 1.2, 'crate'); m.box(23, 20.6, 24.2, 23, 0, 1.2, 'crate'); m.box(-37, 22.6, -34, 23.2, 0, 1, 'concrete'); m.box(35, 24.8, 38, 25.4, 0, 1, 'concrete');
  m.box(-28.9, 28, -26.5, 34, 0, 2.6, 'container_green'); m.box(-22.5, 34, -20.1, 40, 0, 2.6, 'container_red'); m.box(20.1, 29, 22.5, 35, 0, 2.6, 'container_blue'); m.box(26.4, 34.4, 28.8, 40.4, 0, 2.6, 'container_green'); m.box(-28.4, 20.4, -26, 23.4, 0, 2.8, 'brick_dark'); m.box(-20.6, 22.6, -18.2, 27.9, 0, 2.6, 'container_blue'); m.box(25.6, 24.6, 28, 28, 0, 2.8, 'brick_dark'); m.box(18.4, 19, 20.8, 24.4, 0, 2.6, 'container_red'); m.box(-24.4, -46, -22, -40.4, 0, 2.6, 'container_blue'); m.box(-37, -40.9, -34.6, -35, 0, 2.6, 'container_red'); m.box(22, -40.9, 24.4, -35, 0, 2.6, 'container_green'); m.box(17.5, -34, 19.9, -28, 0, 2.6, 'container_red'); m.box(36, -46, 38.4, -40.4, 0, 2.6, 'container_blue'); m.box(-43, 40.4, -40.6, 46, 0, 2.6, 'container_red'); m.box(41.6, 38, 44, 43, 0, 2.6, 'container_blue'); m.car(-33, 42, true, 'car_red'); m.car(34, 41.6, true, 'car_white'); m.box(-49.6, 32, -48.4, 34.6, 0, 1.2, 'crate'); m.box(48.4, 33, 49.6, 35.6, 0, 1.2, 'crate');
  m.box(-13.8, -45.4, -11.4, -44.2, 0, 1.2, 'crate'); m.box(11.6, 44, 14, 45.2, 0, 1.2, 'crate');
  for (const [x, z, c] of [[-6, -36, 0x9fc4ff], [6, -45, 0], [-19, -30.5, 0], [17.6, -30, 0], [-30, -45.4, 0], [30, -45.4, 0x9fc4ff], [-44, -34, 0], [42, -36, 0], [-7.6, -20, 0], [8, -16, 0], [-26, -21.4, 0], [26, -23.4, 0], [-42, -18, 0x9fc4ff], [41, -18, 0], [-24, -8, 0], [23.6, -4, 0], [-48.6, -5, 0], [48.6, -4, 0], [-24.6, 14.4, 0], [24.6, 12, 0x9fc4ff], [-48, 24.6, 0], [48, 25.6, 0], [0, 26.8, 0], [-14, 17, 0x9fc4ff], [14, 26.8, 0], [-27.4, 39.4, 0], [27.4, 39.4, 0], [-6, 45, 0], [6, 36.8, 0x9fc4ff], [30, 12.6, 0], [-48, 41, 0], [48, 41, 0x9fc4ff]]) m.lamp(x, z, c || 0xffb36b);
  return m.finish();
}

// ───────────────────────────────────────── DUNE OUTPOST — desert town
function dune() {
  const m = builder({
    id: 'dune',
    name: 'Dune Outpost',
    desc: 'A sun-bleached desert town around a walled compound. Temple ruins in the west, a market hall in the east.',
    bounds: [-54, -48, 54, 48],
    theme: 'desert',
    ground: 'sand',
    spawns: {
      atk: [[-8, -43], [-4, -44.5], [0, -43], [4, -44.5], [8, -43]],
      def: [[-8, 43], [-4, 44.5], [0, 43], [4, 44.5], [8, 43]],
    },
    arena: { atk: { x: 0, z: -40.6, face: -1 }, def: { x: 0, z: 40.8, face: 1 } },
    sites: {
      A: { min: [-46, 7], max: [-36, 18] },
      B: { min: [33, 9.5], max: [45, 18] },
    },
  });
  m.perimeter(7, 'sandstone_dark');
  // houses nobody can enter: they turn the open ground into streets
  m.block(-16, -38, 16, -30, 5.4, 'mud'); m.block(-42, -40, -24, -27, 6, 'plaster'); m.block(22, -40, 40, -29, 5.2, 'mud');
  m.block(-46, -22, -33, -6, 5.4, 'plaster'); m.block(33, -22, 45, -8, 6, 'sandstone');
  m.block(-18, 30, 18, 38, 5.4, 'mud'); m.block(-44, 30, -26, 41, 5.6, 'plaster'); m.block(26, 28, 42, 40, 5.2, 'mud');
  const Y = { h: 4.4, t: 0.6, mat: 'mud' };
  m.wall(-16, -48, -16, -38, { ...Y, doors: [{ at: -45.4, w: 3, h: 4.4 }] }); m.wall(16, -48, 16, -38, { ...Y, doors: [{ at: -40.6, w: 3, h: 4.4 }] });
  m.wall(-14, 38, -14, 48, { ...Y, doors: [{ at: 40.6, w: 3, h: 4.4 }] }); m.wall(14, 38, 14, 48, { ...Y, doors: [{ at: 45.2, w: 3, h: 4.4 }] });
  // ── the compound in the middle: a courtyard between two houses
  m.off(0, -8);
  const CW = { h: 3, t: 0.5, mat: 'mud' };
  m.wall(-24, -10, 24, -10, { ...CW, doors: [{ at: 0, w: 4, h: 3 }, { at: -16, w: 2, h: 3 }, { at: 16, w: 2, h: 3 }] });
  m.wall(-24, -10, -24, 26, { ...CW, doors: [{ at: 10, w: 2.6, h: 3 }] });
  m.wall(24, -10, 24, 26, { ...CW, doors: [{ at: 1, w: 2.6, h: 3 }] });
  m.wall(-24, 26, 24, 26, { ...CW, doors: [{ at: -11, w: 3, h: 3 }, { at: 13, w: 2.4, h: 3 }] });
  const H = 3.6, T = 0.4, B = { h: H, t: T, mat: 'sandstone' }, P = { h: H, t: T, soft: true, softMat: 'plaster' };
  m.box(-20.2, -0.2, -5.8, 16.2, H, H + 0.3, 'roof_sand');
  m.wall(-20, 0, -18, 0, B); m.wall(-18, 0, -14, 0, P); m.wall(-14, 0, -6, 0, { ...B, doors: [{ at: -10, w: 1.6, barricade: true }, m.win(-7.6, false, 1.2)] });
  m.wall(-6, 0, -6, 3, B); m.wall(-6, 3, -6, 7, P); m.wall(-6, 7, -6, 16, { ...B, doors: [{ at: 11, w: 1.6, barricade: true }, m.win(14, true)] });
  m.wall(-20, 16, -6, 16, { ...B, doors: [{ at: -16, w: 1.4, barricade: true }] }); m.wall(-20, 0, -20, 16, { ...B, doors: [m.win(4), { at: 10, w: 1.5, barricade: true }] });
  m.wall(-13, 0, -13, 16, { h: H, t: 0.25, soft: true, softMat: 'plaster', doors: [{ at: 4, w: 1.4 }, { at: 13, w: 1.4 }] });
  m.box(-18, 6, -16.6, 7.4, 0, 1.1, 'crate'); m.box(-17, 12, -15.2, 12.8, 0, 1.0, 'wood'); m.box(-11, 12, -8, 13, 0, 1.0, 'wood'); m.box(-9, 3, -7.4, 4.6, 0, 1.3, 'crate');
  m.box(5.8, 3.8, 20.2, 20.2, H, H + 0.3, 'roof_sand');
  m.wall(6, 4, 6, 7, B); m.wall(6, 7, 6, 11, P); m.wall(6, 11, 6, 20, { ...B, doors: [{ at: 15, w: 1.6, barricade: true }] });
  m.wall(6, 4, 20, 4, { ...B, doors: [m.win(9), { at: 15, w: 1.6, barricade: true }] }); m.wall(6, 20, 20, 20, { ...B, doors: [{ at: 10, w: 1.4, barricade: true }, m.win(15.5, true)] });
  m.wall(20, 4, 20, 12, { ...B, doors: [{ at: 9, w: 1.5, barricade: true }] }); m.wall(20, 12, 20, 16, P); m.wall(20, 16, 20, 20, B);
  m.wall(6, 12, 20, 12, { h: H, t: 0.25, soft: true, softMat: 'plaster', doors: [{ at: 10, w: 1.4 }, { at: 17, w: 1.4 }] });
  m.box(12, 15, 14, 16.2, 0, 1.1, 'crate'); m.box(16.5, 17.5, 18.5, 19.4, 0, 1.0, 'wood'); m.box(8, 6, 10, 7.2, 0, 1.2, 'crate'); m.box(12.4, 7.4, 16, 8.4, 0, 2.0, 'wood');
  m.box(-1, 6, 1, 8, 0, 0.9, 'stone'); m.box(-4, -4, -2, -3, 0, 1.1, 'wood'); m.box(2, -6, 4.5, -5, 0, 1.1, 'wood'); m.box(-2, 11, 2, 11.4, 0, 1.0, 'mud'); m.box(-3.4, 17.4, 0.6, 18, 0, 2.4, 'mud');
  for (const [x, z, h] of [[-3, 14.4, 5], [3, 1.2, 4.5], [-22.4, -5, 5.2], [22.3, 23, 4.8]]) m.palm(x, z, h);
  for (const [x, z, i] of [[-16.6, 9, 1], [-9.6, 7.6, 1], [13, 9.4, 1.1], [13, 14.2, 1.1]]) m.hang(x, z, 3.3, 0xffe2be, i);
  m.box(-16, -6.6, -12.4, -5.6, 0, 1.0, 'wood'); m.box(-11.4, -8, -10, -6.6, 0, 1.2, 'crate'); m.box(11, -3, 14.4, -2, 0, 1.0, 'wood'); m.box(9, 22.6, 10.4, 24, 0, 1.2, 'crate'); m.box(-8, 21, -7.6, 25, 0, 1.4, 'mud'); m.box(-22, 20, -20, 22, 0, 1.4, 'crate'); m.box(20, -8, 22, -6.5, 0, 1.4, 'crate');
  m.off();
  // ── site A: the ruins of a temple. A low platform with columns, broken walls around it.
  const R = { h: 3.2, t: 0.8, mat: 'sandstone' };
  m.wall(-47, 1, -39.6, 1, R); m.wall(-35.4, 1, -30, 1, R); m.wall(-30, 1, -30, 7, R); m.wall(-30, 11, -30, 15.6, { h: 3.2, t: 0.5, soft: true, softMat: 'plaster' }); m.wall(-30, 15.6, -30, 24, R); m.wall(-47, 24, -41, 24, R); m.wall(-37, 24, -30, 24, R); m.wall(-49, 13, -49, 21, { ...R, h: 2.6 });
  m.box(-46, 7, -36, 18, 0, 0.3, 'sandstone');
  for (const [x, z, h] of [[-45.6, 7.4, 4.2], [-41.4, 7.4, 4.2], [-37.2, 7.4, 2.6], [-45.6, 16.8, 3], [-41.4, 16.8, 4.2], [-37.2, 16.8, 4.2], [-45.6, 12, 4.2], [-37.2, 12.2, 4.2]]) m.box(x, z, x + 0.9, z + 0.9, 0.3, h, 'sandstone');
  m.box(-42.2, 11.6, -39.8, 13, 0.3, 1.35, 'sandstone_dark'); m.box(-34.6, 11, -33.6, 14.4, 0, 1, 'sandstone'); m.box(-34.4, 19.4, -31, 20.4, 0, 1.1, 'sandstone'); m.box(-46.6, 3.4, -43, 4.4, 0, 1, 'sandstone'); m.box(-33.6, 3.6, -32, 5.2, 0, 1.4, 'crate'); m.box(-41, 20.6, -39.8, 21.8, 0, 1.2, 'crate');
  // ── site B: the market hall
  const Q = { h: 3.8, t: 0.4, mat: 'sandstone' }, Z = { h: 3.8, t: 0.4, soft: true, softMat: 'plaster' };
  m.box(29.8, 1.8, 48.2, 20.2, 3.8, 4.1, 'roof_sand');
  m.wall(30, 2, 48, 2, { ...Q, doors: [{ at: 34.6, w: 1.8, barricade: true }, m.win(43, true)] }); m.wall(30, 2, 30, 7, Q); m.wall(30, 7, 30, 11, Z); m.wall(30, 11, 30, 20, { ...Q, doors: [{ at: 15.4, w: 1.6, barricade: true }] });
  m.wall(30, 20, 48, 20, { ...Q, doors: [m.win(34.6, true), { at: 41.4, w: 1.8, barricade: true }] }); m.wall(48, 2, 48, 20, { ...Q, doors: [{ at: 6, w: 1.6, barricade: true }, m.win(14)] });
  m.wall(39.4, 2, 39.4, 8, { h: 3.8, t: 0.25, soft: true, softMat: 'plaster', doors: [{ at: 5, w: 1.4 }] }); m.wall(39.4, 8, 48, 8, { h: 3.8, t: 0.25, soft: true, softMat: 'plaster', doors: [{ at: 45, w: 1.4 }] });
  m.box(35.6, 11.6, 37.8, 12.8, 0, 1.1, 'wood'); m.box(42, 14, 43.4, 15.4, 0, 1.2, 'crate'); m.box(31, 17.6, 33.6, 18.8, 0, 1, 'wood'); m.box(46.4, 10.4, 47.6, 12.8, 0, 2, 'wood'); m.box(31, 3, 32.2, 5.4, 0, 1.2, 'crate'); m.box(42, 3, 44.4, 4, 0, 1, 'wood'); m.box(38, 17.6, 39.4, 19, 0, 1.2, 'crate');
  for (const [x, z, i] of [[34.6, 6, 1], [43.6, 5, 1], [36, 14.4, 1.2], [43.6, 11.6, 1.1], [42, 17.4, 1]]) m.hang(x, z, 3.5, 0xffe2be, i);
  // ── streets
  m.box(-54, -26, -49.6, -21.6, 0, 2.7, 'rock'); m.box(-50.4, -3.4, -46.2, -2.8, 0, 2.8, 'mud'); m.box(-54, 27, -50, 27.6, 0, 2.8, 'mud'); m.box(-48.4, -40, -46.4, -36, 0, 1.6, 'rock'); m.box(-53.4, -12, -51, -9, 0, 1.4, 'rock');
  m.box(49.4, -24, 54, -20, 0, 2.7, 'rock'); m.box(45.2, -4, 50, -3.4, 0, 2.8, 'mud'); m.box(50, 10, 54, 10.6, 0, 2.8, 'mud'); m.box(48.2, 16.4, 51, 17, 0, 2.8, 'mud'); m.box(44, -41, 47, -38.6, 0, 1.6, 'rock'); m.box(51, -11, 53, -8, 0, 1.4, 'rock');
  m.box(-8, -24.2, -4, -22.2, 0, 1.6, 'truck'); m.box(-4, -24.2, -2.4, -22.2, 0, 2.3, 'truck'); m.box(-15, -29.6, -14.4, -23.4, 0, 2.6, 'mud'); m.box(12.4, -24.6, 13, -18.4, 0, 2.6, 'mud'); m.box(-22, -23.6, -19, -21, 0, 1.6, 'rock'); m.box(5.6, -28.6, 8.2, -27.2, 0, 1.2, 'wood'); m.box(18, -26.6, 21, -26, 0, 1, 'mud'); m.box(26, -26, 27, -25, 0, 1.1, 'barrel'); m.box(27.2, -26, 28.2, -25, 0, 1.1, 'barrel'); m.box(-31, -24.6, -28, -24, 0, 1, 'mud');
  m.box(-32.6, -13, -28.4, -12.4, 0, 2.6, 'mud'); m.box(-27.6, -4, -24.4, -3.4, 0, 2.6, 'mud'); m.box(-28.6, 7.4, -27.2, 10.6, 0, 1.2, 'crate'); m.box(28.6, -15, 32.6, -14.4, 0, 2.6, 'mud'); m.box(24.4, -2.4, 27.6, -1.8, 0, 2.6, 'mud'); m.box(26, 6, 27.2, 8.6, 0, 1.2, 'crate');
  m.box(-2, 21.6, -1.4, 29.8, 0, 2.6, 'mud'); m.box(-13.6, 24.6, -11, 27, 0, 1.6, 'rock'); m.box(6, 22.4, 8.6, 23.6, 0, 1, 'wood'); m.box(19.4, 24, 20.8, 25.4, 0, 1.2, 'crate'); m.box(-24.6, 22, -21.6, 22.6, 0, 1, 'mud'); m.box(-23.4, 32.6, -20.8, 35.6, 0, 1.6, 'rock'); m.box(21, 33, 23.6, 35.4, 0, 1.8, 'rock'); m.box(-36, 26.8, -33, 27.4, 0, 1, 'mud'); m.box(33, 23.6, 36, 24.2, 0, 1, 'mud'); m.box(44, 25, 47, 27.6, 0, 1.6, 'rock');
  m.box(-24.6, 42.6, -24, 48, 0, 2.8, 'mud'); m.box(-34, 41, -33.4, 45, 0, 2.8, 'mud'); m.box(23.4, 40, 24, 44.4, 0, 2.8, 'mud'); m.box(33, 43, 33.6, 48, 0, 2.8, 'mud'); m.box(-46, 24.4, -45.4, 28.4, 0, 2.8, 'mud'); m.box(-30, 26.2, -29.4, 30, 0, 2.8, 'mud'); m.box(25.4, 20.8, 26, 28, 0, 2.8, 'mud'); m.box(-24, -44, -23.4, -38, 0, 2.8, 'mud'); m.box(-34, -48, -33.4, -43, 0, 2.8, 'mud'); m.box(24, -48, 24.6, -43.4, 0, 2.8, 'mud'); m.box(34.6, -44.4, 35.2, -40, 0, 2.8, 'mud'); m.box(40, -8, 40.6, -3, 0, 2.8, 'mud'); m.box(-41, -6, -40.4, -2, 0, 2.8, 'mud'); m.box(-20, 19, -19.4, 23, 0, 2.8, 'mud'); m.box(36, -29, 36.6, -25, 0, 2.8, 'mud'); m.box(-37, -27, -36.4, -24, 0, 2.8, 'mud'); m.box(-48, 38, -45.6, 40.6, 0, 1.6, 'rock'); m.box(46, 38, 49, 40, 0, 1.6, 'rock'); m.box(-30, -45, -27, -44, 0, 1, 'mud'); m.box(29, -46, 32, -45, 0, 1, 'mud'); m.box(-14.6, -39.8, -12.6, -38.4, 0, 1.2, 'wood'); m.box(10.4, 38.6, 13, 40, 0, 1.2, 'crate');
  for (const [x, z, h] of [[-26, -42.6, 5.4], [25.5, -42.8, 5], [-50, -31, 5.6], [48, -30, 4.6], [5, 26.4, 5.1], [-32, -2.6, 5.2], [30.6, -4.4, 5], [-51.6, 5, 5.4], [51.6, 23, 5], [-19.6, 27.6, 4.8], [23.4, 21, 5.2], [-48.6, 44, 5], [12, -46, 5], [-11.6, 46, 4.8]]) m.palm(x, z, h);
  return m.finish();
}

// ───────────────────────────────────────── HIGHRISE — office floor
function highrise() {
  const m = builder({
    id: 'highrise',
    name: 'Highrise',
    desc: 'A whole office floor high above the city at night. A ring around the lift shafts, two wings, and drywall you can open yourself.',
    bounds: [-42, -34, 42, 34],
    theme: 'office',
    ground: 'carpet',
    spawns: {
      atk: [[-4, -32], [-2, -30], [0, -32], [2, -30], [4, -32]],
      def: [[-4, 32], [-2, 30], [0, 32], [2, 30], [4, 32]],
    },
    arena: { atk: { x: 0, z: -33.3, face: 1 }, def: { x: 0, z: 33.3, face: -1 } },
    sites: {
      A: { min: [-36, 6], max: [-24, 16] },
      B: { min: [24, 4], max: [37, 15] },
    },
  });
  const H = 3.4;
  m.perimeter(H + 0.2, 'concrete_wall');
  m.box(-43, -35, 43, 35, H, H + 0.2, 'ceiling');
  const S = { h: H, t: 0.2, soft: true }, K = { h: H, t: 0.3, mat: 'concrete_wall' }, d = (at, w = 1.4) => ({ at, w }), b = (at, w = 1.6) => ({ at, w, barricade: true });
  // ── the core: two blocks of lift shafts, a lobby between them, a ring corridor around them
  m.box(-10, -8, 10, -2, 0, H, 'concrete_wall'); m.box(-10, 2, 10, 8, 0, H, 'concrete_wall');
  for (const x of [-7.4, -4.2, 4.2, 7.4]) for (const s of [-1, 1]) m.decorAdd('lift', { x, z: s * 2, face: -s });
  m.wall(0, -2, 0, 2, { ...S, doors: [b(0.7)] });
  m.wall(-13, -11, 13, -11, { ...K, doors: [d(-9.6, 1.6), d(6.4, 1.6)] });
  m.wall(-13, 11, 13, 11, { ...K, doors: [d(-5, 1.6), d(10.6, 1.6)] });
  m.wall(-13, -11, -13, -4, { ...K, doors: [d(-6.6)] }); m.wall(-13, -4, -13, 3, S); m.wall(-13, 3, -13, 11, { ...K, doors: [d(8.4)] });
  m.wall(13, -11, 13, -3, { ...K, doors: [d(-8.6)] }); m.wall(13, -3, 13, 4, S); m.wall(13, 4, 13, 11, { ...K, doors: [d(6.2)] });
  m.box(-12.6, -1.4, -11.8, 1.4, 0, 1, 'planter'); m.box(11.8, -3.4, 12.6, -0.6, 0, 1, 'planter'); m.box(-3.4, -10.6, -0.6, -9.8, 0, 1, 'planter'); m.box(1, 9.8, 3.8, 10.6, 0, 1, 'planter');
  m.box(-6, -0.5, -4.6, 0.5, 0, 1, 'planter'); m.box(4.6, -0.5, 6, 0.5, 0, 1, 'planter');
  // ── south: the attackers' lobby and the reception
  m.wall(-10, -26, 10, -26, { ...K, doors: [b(3)] }); m.wall(-10, -34, -10, -26, { ...K, doors: [b(-29.4)] }); m.wall(10, -34, 10, -26, { ...K, doors: [b(-30.6)] });
  m.wall(-13, -26, -10, -26, K); m.wall(10, -26, 13, -26, K);
  m.wall(-13, -26, -13, -11, { ...K, doors: [d(-15.4)] }); m.wall(13, -26, 13, -11, { ...K, doors: [d(-22.6)] });
  m.box(-3, -20.4, 7, -20, 0, H, 'wood'); m.box(-2, -18.4, 3.6, -17, 0, 1, 'counter'); m.box(-11, -24.6, -8.4, -23.6, 0, 0.8, 'sofa'); m.box(-11, -21, -8.4, -20, 0, 0.8, 'sofa'); m.box(9, -15, 11.6, -14, 0, 0.8, 'sofa'); m.box(-8.4, -14.6, -7, -13.4, 0, 1, 'planter'); m.box(9.4, -20, 10.8, -18.6, 0, 1, 'planter');
  // ── north: the defenders' lobby and the cafeteria
  m.wall(-10, 26, 10, 26, { ...K, doors: [d(-3, 1.6)] }); m.wall(-10, 26, -10, 34, { ...K, doors: [d(30.4)] }); m.wall(10, 26, 10, 34, { ...K, doors: [d(29.4)] });
  m.wall(-13, 26, -10, 26, K); m.wall(10, 26, 13, 26, K);
  m.wall(-13, 11, -13, 26, { ...K, doors: [d(21.6)] }); m.wall(13, 11, 13, 26, { ...K, doors: [d(15.6)] });
  m.box(-6, 20, 3, 20.4, 0, H, 'wood'); m.box(6, 23, 12.6, 24.2, 0, 1, 'counter'); for (const [x, z] of [[-10.6, 16.6], [-4.6, 15.4], [2, 16.8], [7.6, 18.6], [-10.8, 23]]) m.box(x, z, x + 2.2, z + 1.3, 0, 0.8, 'wood'); m.box(6.6, 13, 8, 14.2, 0, 1, 'planter');
  // ── west wing, from the south: open office, meeting rooms, lounge, site A, board room
  m.wall(-42, -22, -13, -22, { ...S, doors: [d(-38.4), d(-20, 1.6)] });
  m.wall(-28, -22, -28, -11, { ...S, doors: [d(-13.4)] });
  m.wall(-42, -11, -30, -11, { ...K, doors: [d(-34.6, 1.6)] }); m.wall(-30, -11, -22, -11, S); m.wall(-22, -11, -13, -11, { ...K, doors: [d(-17.4, 1.6)] });
  m.wall(-25, -11, -25, 3, { ...S, doors: [d(-1)] });
  m.wall(-42, 3, -34, 3, { ...K, doors: [d(-39, 1.6)] }); m.wall(-34, 3, -27, 3, S); m.wall(-27, 3, -13, 3, { ...K, doors: [d(-22.6, 1.6)] });
  m.wall(-19.6, 3, -19.6, 18, { ...S, doors: [d(13.6, 1.6)] });
  m.wall(-42, 18, -36, 18, K); m.wall(-36, 18, -29, 18, { ...S, doors: [d(-31.6, 1.6)] }); m.wall(-29, 18, -13, 18, { ...K, doors: [d(-16.2, 1.6)] });
  m.wall(-26, 18, -26, 34, { ...S, doors: [d(30.6)] });
  for (const [x, z] of [[-39, -31.4], [-33, -31.4], [-27, -31.4], [-21, -31.4], [-36, -26.6], [-30, -26.6], [-24, -26.6], [-17.6, -26.4]]) { m.box(x, z, x + 3, z + 1.4, 0, 0.8, 'desk'); m.box(x, z + 1.4, x + 3, z + 1.5, 0, 1.4, 'partition'); }
  m.box(-37.6, -18, -32, -15.6, 0, 0.8, 'desk_dark'); m.box(-41.6, -20, -41, -14, 0, 2.2, 'wood'); m.box(-26, -19.6, -22, -18.6, 0, 2.2, 'metal'); m.box(-19, -17.6, -15, -16.6, 0, 2.2, 'metal'); m.box(-23.6, -14.6, -21.8, -13.4, 0, 1.2, 'crate');
  m.box(-40, -7.4, -37.4, -6.4, 0, 0.8, 'sofa'); m.box(-34.4, -5.6, -31.8, -4.6, 0, 0.8, 'sofa'); m.box(-40, -2, -37.4, -1, 0, 0.8, 'sofa'); m.box(-31.4, -0.6, -28, 0.6, 0, 2.2, 'wood'); m.box(-36.6, -9.8, -35, -8.8, 0, 1, 'planter'); m.box(-21.6, -6.6, -18.6, -5.2, 0, 0.8, 'desk'); m.box(-17.4, -1.6, -16, 1.6, 0, 1, 'counter');
  m.box(-32, 10, -27.6, 11.6, 0, 0.8, 'desk_dark'); m.box(-41.6, 6, -41, 14, 0, 2.2, 'wood'); m.box(-36.6, 13.6, -35.2, 15.8, 0, 1, 'planter'); m.box(-25.6, 5, -23, 6, 0, 0.8, 'sofa'); m.box(-24.4, 14.6, -23.4, 17.4, 0, 2.2, 'wood'); m.box(-37.6, 6.4, -36, 8, 0, 1.2, 'crate'); m.box(-17.4, 9.4, -15, 10.6, 0, 1.1, 'counter');
  m.box(-37.6, 23.4, -31, 26.4, 0, 0.8, 'desk_dark'); m.box(-41, 31.6, -36, 32.6, 0, 1, 'counter'); m.box(-29.4, 20.6, -28, 22, 0, 1, 'planter'); for (const [x, z] of [[-23, 21], [-18, 21], [-23, 25.6], [-18, 25.6], [-20.6, 30.4]]) { m.box(x, z, x + 3, z + 1.4, 0, 0.8, 'desk'); m.box(x, z + 1.4, x + 3, z + 1.5, 0, 1.4, 'partition'); }
  // ── east wing, from the south: kitchen, archive and print room, call centre, site B with the servers, open office
  m.wall(13, -20, 42, -20, { ...S, doors: [d(19), d(37.6, 1.6)] });
  m.wall(28, -34, 28, -20, { ...K, doors: [d(-31.6, 1.6), d(-23)] });
  m.wall(29, -20, 29, -8, { ...S, doors: [d(-17.4)] });
  m.wall(13, -8, 25, -8, { ...K, doors: [d(21.4, 1.6)] }); m.wall(25, -8, 33, -8, S); m.wall(33, -8, 42, -8, { ...K, doors: [d(35, 1.6)] });
  m.wall(20, 1, 27, 1, { ...K, doors: [d(23.4, 1.6)] }); m.wall(27, 1, 33, 1, S); m.wall(33, 1, 42, 1, { ...K, doors: [d(39.4, 1.6)] });
  m.wall(20, 1, 20, 8, { ...S, doors: [d(4.6, 1.6)] }); m.wall(20, 8, 20, 17, K);
  m.wall(20, 17, 30, 17, { ...S, doors: [d(26, 1.6)] }); m.wall(30, 17, 42, 17, { ...K, doors: [d(40, 1.6)] });
  m.wall(13, 21, 27, 21, { ...S, doors: [d(17)] }); m.wall(27, 21, 27, 34, { ...S, doors: [d(24.6)] });
  m.box(20, -33.4, 27.4, -32.6, 0, 1, 'counter'); m.box(27, -30, 27.6, -24.4, 0, 1, 'counter'); for (const [x, z] of [[15, -29.6], [20, -28.4], [16, -24.6], [22, -24]]) m.box(x, z, x + 2.4, z + 1.4, 0, 0.8, 'wood');
  m.box(31, -29.6, 37.4, -27, 0, 0.8, 'desk_dark'); m.box(41, -31, 41.6, -24, 0, 2.2, 'wood'); m.box(33, -22.6, 34.4, -21.4, 0, 1, 'planter');
  for (const z of [-17, -13.6]) m.box(16, z, 25.6, z + 0.8, 0, 2.2, 'metal'); m.box(32, -16.6, 35, -15.2, 0, 0.8, 'desk'); m.box(37, -12.6, 40, -11.2, 0, 0.8, 'desk'); m.box(41, -18, 41.6, -14, 0, 2.2, 'wood'); m.box(30, -11.6, 31.4, -10.2, 0, 1.2, 'crate');
  for (const [x, z] of [[17, -4.6], [23.4, -5.4], [28.6, -3.4], [34.4, -5.4]]) { m.box(x, z, x + 3, z + 1.4, 0, 0.8, 'desk'); m.box(x, z + 1.4, x + 3, z + 1.5, 0, 1.4, 'partition'); }
  for (const x of [23, 27, 38.4]) m.box(x, 5, x + 1, 10.6, 0, 2.2, 'rack'); m.box(30.6, 8.2, 35.6, 9.2, 0, 2.2, 'rack'); m.box(24, 14, 29, 15, 0, 2.2, 'rack'); m.box(33.4, 13, 34.8, 14.4, 0, 1.2, 'crate'); m.box(32.4, 4.6, 33.8, 6, 0, 1.2, 'crate');
  m.box(15.6, 10.6, 17, 13.4, 0, 1, 'planter'); m.box(15, 18, 18, 19.2, 0, 0.8, 'desk');
  for (const [x, z] of [[30, 24.6], [35.4, 24.6], [30, 29.8], [35.4, 29.8], [16, 25.4], [21.6, 25.4], [16, 30.4]]) { m.box(x, z, x + 3, z + 1.4, 0, 0.8, 'desk'); m.box(x, z + 1.4, x + 3, z + 1.5, 0, 1.4, 'partition'); } m.box(36, 19.4, 37.6, 20.6, 0, 1, 'planter');
  for (const [x, z] of [[-34, -28.4], [-22.6, -28.4], [-34.4, -13.6], [-33.4, -3], [-20, -9], [-30, 4.6], [-22.4, 9.4], [-33.4, 29.4], [-20, 23.6], [-7, -15.6], [6.6, -15.6], [-7.4, 22.6], [5, 21.6], [20, -26], [33.6, -24.6], [35, -18.4], [26, -1.6], [36.6, -1.4], [36, 11.6], [24, 12.4], [34, 22.4], [33.6, 28.2], [20, 29]]) m.box(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0, H, 'concrete_wall');
  // windows (visual) + ceiling lights
  m.decorAdd('windows', {});
  for (let x = -38.5; x <= 39; x += 7) for (let z = -31; z <= 31.5; z += 6.2) if (Math.abs(x) > 10 || Math.abs(z) < 1 || Math.abs(z) > 9) m.decorAdd('ceilLight', { x, y: H - 0.01, z });
  return m.finish();
}

// ───────────────────────────────────────── BREAKWATER — container port
function breakwater() {
  const m = builder({
    id: 'breakwater',
    name: 'Breakwater',
    desc: 'A container port beside a moored ship. Alleys between the stacks, a customs house in the middle, close fights in the warehouse.',
    bounds: [-54, -46, 54, 46],
    theme: 'port',
    ground: 'dock',
    spawns: {
      atk: [[-8, -42], [-4, -43], [0, -42], [4, -43], [8, -42]],
      def: [[-8, 42], [-4, 43], [0, 42], [4, 43], [8, 42]],
    },
    arena: { atk: { x: 0, z: -39.4, face: -1 }, def: { x: 0, z: 39.4, face: 1 } },
    sites: {
      A: { min: [-42, 5], max: [-33, 15] },
      B: { min: [28, 6], max: [38, 15] },
    },
  });
  // north and south: concrete walls. West: the next warehouse. East: the side of the ship.
  m.box(-55, -47, 55, -46, 0, 4.6, 'concrete_wall');
  m.box(-55, 46, 55, 47, 0, 4.6, 'concrete_wall');
  m.box(-55, -46, -54, 46, 0, 8, 'shed');
  m.box(54, -46, 55, 46, 0, 9, 'hull');
  const C = (x, z, alongX, c, y = 0) => m.box(x, z, x + (alongX ? 6 : 2.4), z + (alongX ? 2.4 : 6), y, y + 2.6, 'container_' + c), two = (x, z, alongX, c, e) => { C(x, z, alongX, c); C(x, z, alongX, e, 2.6); };
  // ── both teams start behind sheds. The attackers also have an alley with a bend in the middle.
  const Y = { h: 4.6, t: 0.4, mat: 'concrete_wall' };
  m.block(-18, -36, -5, -28, 6, 'shed'); m.block(-1, -36, 17, -28, 6.6, 'shed'); two(-6.4, -25.6, true, 'red', 'blue');
  m.wall(-18, -46, -18, -36, { ...Y, doors: [{ at: -38.6, w: 3, h: 4.6 }] }); m.wall(17, -46, 17, -36, { ...Y, doors: [{ at: -43.6, w: 3, h: 4.6 }] });
  m.block(-17, 27, 18, 36, 6.4, 'shed');
  m.wall(-17, 36, -17, 46, { ...Y, doors: [{ at: 43.4, w: 3, h: 4.6 }] }); m.wall(18, 36, 18, 46, { ...Y, doors: [{ at: 38.6, w: 3, h: 4.6 }] });
  // ── site A: the warehouse in the west. A big hall, an office and a store on the road side
  const H = 4.6, W = { h: H, t: 0.4, mat: 'shed' }, P = { h: H, t: 0.4, soft: true, softMat: 'plywood' }, S = { h: H, t: 0.2, soft: true };
  m.off(-14, 3);
  m.box(-30.3, -8.3, -7.7, 16.3, H, H + 0.3, 'roof');
  m.wall(-30, -8, -20, -8, { ...W, doors: [{ at: -25, w: 3.2, h: 3 }] }); m.wall(-20, -8, -15, -8, P); m.wall(-15, -8, -8, -8, { ...W, doors: [{ at: -12, w: 1.6, barricade: true }, m.win(-9.6)] });
  m.wall(-30, -8, -30, 1, { ...W, doors: [{ at: -4, w: 1.6, barricade: true }] }); m.wall(-30, 1, -30, 6, P); m.wall(-30, 6, -30, 16, { ...W, doors: [m.win(8, true), { at: 13, w: 1.6, barricade: true }] });
  m.wall(-30, 16, -8, 16, { ...W, doors: [{ at: -24, w: 1.6, barricade: true }, m.win(-19), { at: -12, w: 1.6, barricade: true }] });
  m.wall(-8, -8, -8, 2, { ...W, doors: [{ at: -5, w: 1.6, barricade: true }, m.win(-1, true)] }); m.wall(-8, 2, -8, 6, P); m.wall(-8, 6, -8, 16, { ...W, doors: [{ at: 9, w: 1.6, barricade: true }, m.win(13)] });
  m.wall(-16, -8, -16, 16, { ...S, doors: [{ at: -4.5, w: 1.4 }, { at: 7, w: 1.6 }, { at: 13.6, w: 1.4 }] }); m.wall(-16, 3, -8, 3, { ...S, doors: [{ at: -12, w: 1.4 }] }); m.wall(-30, -1, -16, -1, { ...S, doors: [{ at: -27.6, w: 1.4 }, { at: -19.4, w: 1.6 }] });
  m.box(-25.4, 5.6, -21.4, 6.6, 0, 2.2, 'metal'); m.box(-27.6, 10.4, -25.2, 11.6, 0, 2.4, 'crate'); m.box(-20.6, 9.8, -19.4, 12.2, 0, 1.2, 'crate'); m.box(-23, 13.6, -21.8, 14.8, 0, 1.2, 'crate'); m.box(-29.6, 2, -28.4, 4.4, 0, 1.2, 'crate'); m.box(-22.4, -5.6, -20, -4.4, 0, 1.2, 'crate'); m.box(-29.6, -7.4, -28.6, -5.6, 0, 2.2, 'metal');
  m.box(-14.4, -1.4, -12, 0, 0, 0.8, 'desk'); m.box(-10, -7.4, -8.4, -6.2, 0, 1.1, 'wood'); m.box(-14.6, 9.6, -10.6, 10.6, 0, 2.2, 'metal'); m.box(-15.4, 4.2, -14.2, 5.4, 0, 1.2, 'crate'); m.box(-10, 14.2, -8.6, 15.4, 0, 1.2, 'crate');
  for (const [x, z, i] of [[-25.5, 7.5, 1.3], [-19.2, 3, 1.1], [-23, -4.6, 1.2], [-12, -3, 1], [-12, 7, 1], [-12, 13, 0.8], [-19.6, 12.6, 1]]) m.hang(x, z, 4.3, 0xfff0d8, i);
  m.off();
  // ── the customs house in the middle: four rooms around a hall
  const G = { h: 3.2, t: 0.3, mat: 'concrete_wall' }, D = { h: 3.2, t: 0.2, soft: true }, L = { h: 3.2, t: 0.3, soft: true, softMat: 'plywood' };
  m.box(-12.3, -12.3, 12.3, 12.3, 3.2, 3.5, 'roof');
  m.wall(-12, -12, -4, -12, { ...G, doors: [{ at: -8.4, w: 1.6, barricade: true }] }); m.wall(-4, -12, 2, -12, L); m.wall(2, -12, 12, -12, { ...G, doors: [m.win(5, true, 2), { at: 9.4, w: 1.6, barricade: true }] });
  m.wall(-12, 12, 12, 12, { ...G, doors: [m.win(-8.6, true, 2), { at: -3, w: 1.6, barricade: true }, { at: 7.6, w: 1.6, barricade: true }] });
  m.wall(-12, -12, -12, -2, { ...G, doors: [m.win(-8.4, true)] }); m.wall(-12, -2, -12, 3, L); m.wall(-12, 3, -12, 12, { ...G, doors: [{ at: 6.4, w: 1.6, barricade: true }] });
  m.wall(12, -12, 12, 0, { ...G, doors: [{ at: -4.6, w: 1.6, barricade: true }] }); m.wall(12, 0, 12, 5, L); m.wall(12, 5, 12, 12, { ...G, doors: [m.win(9)] });
  m.wall(-12, -4, 1, -4, { ...D, doors: [{ at: -5.6, w: 1.4 }] }); m.wall(1, -12, 1, -4, { ...D, doors: [{ at: -6, w: 1.4 }] }); m.wall(-4, 3, 12, 3, { ...D, doors: [{ at: 0, w: 1.4 }, { at: 9.6, w: 1.4 }] }); m.wall(-4, 3, -4, 12, { ...D, doors: [{ at: 9.4, w: 1.4 }] });
  m.box(-10.6, -10.4, -8.2, -9, 0, 0.8, 'desk'); m.box(-4.6, -9.6, -2.2, -8.2, 0, 0.8, 'desk'); m.box(5, -8.4, 7.4, -7, 0, 0.8, 'desk'); m.box(10.6, -11, 11.6, -8.4, 0, 2.2, 'metal'); m.box(-9.4, -1.2, -6.6, 0, 0, 1.1, 'wood'); m.box(-1.4, -1.6, 1.8, -0.4, 0, 2.2, 'metal'); m.box(6, -0.8, 7.4, 0.6, 0, 1.2, 'crate'); m.box(-10.8, 9.4, -8.6, 10.6, 0, 1.1, 'crate'); m.box(3, 7, 5.6, 8.2, 0, 1.1, 'wood'); m.box(-2.6, 5, -1.4, 7.4, 0, 2.2, 'metal');
  for (const [x, z, i] of [[-6, -8.4, 1], [6.6, -9.4, 1], [-4.6, -0.8, 1], [7.4, -2, 1], [-8.4, 7, 1], [4, 5.6, 1]]) m.hang(x, z, 3.1, 0xfff0d8, i);
  // ── site B: the container yard in the east, plywood fences close the gaps
  const F = { h: 2.6, t: 0.2, soft: true, softMat: 'plywood' };
  m.off(13, 3);
  two(9, -9, true, 'red', 'blue'); C(15.1, -9, true, 'blue'); two(24.6, -9, true, 'green', 'red'); m.wall(21.1, -7.8, 24.6, -7.8, { ...F, doors: [{ at: 22.8, w: 1.6, barricade: true }] });
  C(9, -6.5, false, 'green'); two(9, 2.6, false, 'blue', 'green'); C(9, 11.6, false, 'red'); m.wall(10.2, 8.6, 10.2, 11.6, F);
  C(28.2, -6.5, false, 'red'); two(28.2, 2.6, false, 'green', 'blue'); C(28.2, 11.6, false, 'blue'); m.wall(29.4, -0.5, 29.4, 2.6, { ...F, doors: [{ at: 1, w: 1.6, barricade: true }] });
  C(11.5, 15.2, true, 'green'); two(22.1, 15.2, true, 'red', 'green'); m.wall(17.5, 16.4, 22.1, 16.4, { ...F, doors: [{ at: 19.6, w: 1.6, barricade: true }] });
  C(16.6, -2.8, true, 'red'); m.box(13, 4.4, 14.4, 5.8, 0, 1.2, 'crate'); m.box(21.4, 6.6, 23.8, 7.8, 0, 2.4, 'crate'); m.box(16.6, 10.2, 17.8, 12.6, 0, 1.2, 'crate'); m.box(25.6, 12.6, 26.6, 13.6, 0, 1.1, 'barrel'); m.box(26, -5.6, 27.2, -4.4, 0, 1.2, 'crate'); m.box(13.4, -4, 14.6, -2.8, 0, 1.2, 'crate');
  m.off();
  // ── quay: the legs of two gantry cranes, bollards, a few things left behind
  m.off(16, 0);
  for (const [z, a] of [[-19, 31.4], [-11, 31.4], [14, 31.4], [22, 31.4], [-19, 36.4], [-11, 36.4], [14, 36.4], [22, 36.4]]) m.box(a, z, a + 0.9, z + 0.9, 0, 13, 'crane');
  m.decorAdd('crane', { x0: 31.85, x1: 36.85, z0: -18.55, z1: -10.55, y: 13 }); m.decorAdd('crane', { x0: 31.85, x1: 36.85, z0: 14.45, z1: 22.45, y: 13 });
  for (const z of [-26, -4, 8, 28]) m.box(37, z, 37.5, z + 0.5, 0, 0.6, 'metal_dark');
  C(31.6, -3, true, 'green'); two(30.8, 7.6, true, 'red', 'blue'); C(31.8, -25.6, true, 'blue'); m.box(33.6, 28, 36.6, 28.6, 0, 1, 'concrete'); m.box(33.6, -36, 36.6, -35.4, 0, 1, 'concrete');
  m.off();
  // ── stacks and sheds that make streets out of the open ground
  m.block(-45, -36, -27, -26, 7, 'shed'); two(-44.6, -25.4, true, 'red', 'green'); two(-38, -25.4, true, 'blue', 'red'); C(-31.4, -25.4, true, 'green');
  two(26, -36, false, 'red', 'blue'); two(28.6, -36, false, 'green', 'red'); two(31.2, -36, false, 'blue', 'green'); two(26, -29.4, false, 'blue', 'red'); two(28.6, -29.4, false, 'red', 'green'); two(31.2, -29.4, false, 'green', 'blue'); C(33.8, -33, false, 'red'); two(34, -20, true, 'blue', 'green'); C(27, -17.6, true, 'red');
  m.block(-44, 27, -27, 37, 6.4, 'shed'); two(28, 27.6, true, 'red', 'blue'); two(34.6, 27.6, true, 'green', 'red'); two(28, 30.2, true, 'blue', 'green'); two(34.6, 30.2, true, 'red', 'blue'); two(28, 32.8, true, 'green', 'red'); C(34.6, 32.8, true, 'blue');
  // west street
  two(-54, -20.6, true, 'blue', 'red'); C(-50, -10, false, 'green'); two(-51.8, 7.6, true, 'red', 'green'); C(-49, 21.6, true, 'blue'); m.box(-53.4, 1, -51.6, 2.6, 0, 1.2, 'crate'); m.box(-53, 31, -51.8, 33.4, 0, 1.2, 'crate'); m.car(-50.4, -33, false, 'car_white');
  // road between the sheds and the middle
  C(-24, -20, false, 'red'); m.box(-14, -19, -11, -18.4, 0, 1, 'concrete'); m.box(2, -18, 5, -17.4, 0, 1, 'concrete'); two(12.6, -23.6, false, 'green', 'blue'); m.car(20.6, -15.6, true, 'car_blue'); m.box(-40, -13, -37.4, -11.8, 0, 1.2, 'crate'); m.box(6.4, -24.8, 7.6, -23.6, 0, 1.1, 'barrel');
  m.block(-4.6, -19.6, 1.6, -14.3, 3.2, 'concrete_wall'); C(-34, -15.6, true, 'blue'); two(-46.6, -17.6, false, 'green', 'red'); two(27.4, -13.4, true, 'green', 'blue'); two(-14.6, -26.4, false, 'red', 'green'); two(42.4, -15.4, false, 'red', 'blue'); two(-26.4, -44, false, 'green', 'red'); two(-38.6, -40.4, true, 'red', 'blue'); two(22, -42, false, 'red', 'blue'); two(33.6, -44.6, true, 'green', 'red');
  // the two lanes beside the customs house
  two(-20.6, -13.4, false, 'blue', 'green'); m.box(-16.6, 1.4, -14.2, 2.6, 0, 1.2, 'crate'); C(-18.4, 9.4, false, 'red'); m.box(14, 9.4, 17, 10, 0, 1, 'concrete'); two(17.4, -4, false, 'red', 'blue'); m.box(14.4, 3.6, 15.6, 6, 0, 1.2, 'crate');
  // defenders' road
  C(-13.6, 16.6, true, 'green'); two(-1.8, 19, true, 'blue', 'red'); m.box(8.6, 15.4, 12.6, 17.4, 0, 1.6, 'truck'); m.box(12.6, 15.4, 14.2, 17.4, 0, 2.3, 'truck'); m.box(-24.6, 22.6, -21.6, 23.2, 0, 1, 'concrete'); m.car(-36.4, 23, true, 'car_white'); two(20.8, 21.6, false, 'blue', 'green'); m.box(38, 23.6, 41, 24.2, 0, 1, 'concrete'); m.box(-19, 38, -17.8, 39, 0, 1.2, 'crate');
  C(-25.4, 28.6, false, 'red'); C(-25, 40.6, true, 'blue'); m.car(24.6, 41.6, true, 'car_red'); C(20.4, 30, false, 'green'); C(42.4, 36, false, 'red'); two(44.8, 25, true, 'red', 'green'); m.box(-38, 41, -35, 41.6, 0, 1, 'concrete'); m.box(26.4, -39, 29.4, -38.4, 0, 1, 'concrete'); two(44, -40.6, false, 'red', 'green'); two(-21.6, 17, false, 'blue', 'red'); two(-30.4, 20.9, false, 'red', 'green'); two(29.6, 21, false, 'green', 'blue'); two(-32, 40, false, 'green', 'blue'); two(33, 37.6, false, 'blue', 'red'); two(23.5, 22.6, true, 'red', 'blue'); m.car(-47, -42.6, true, 'car_blue'); two(-23.6, -34, false, 'red', 'blue'); two(19.6, -33, false, 'blue', 'green');
  m.box(-13.6, -45.4, -11.2, -44.2, 0, 1.2, 'crate'); m.box(13, 44, 15.4, 45.2, 0, 1.2, 'crate');
  return m.finish();
}

export const MAPS = {
  nightfall: nightfall(),
  dune: dune(),
  highrise: highrise(),
  breakwater: breakwater(),
};

export const MAP_LIST = ['nightfall', 'dune', 'highrise', 'breakwater'];
