// Smoke clouds and burning ground. Both spread from the place where the grenade lies through open space only, so walls and closed doors stop
// them. The simulation and every screen work out the same cells from the same walls, so what hides somebody is what you see.
export const SMOKE = { cell: 0.8, levels: 5, count: 225, life: 16, grow: 1.2, fade: 2.5, block: 1 };      // block: metres of smoke nobody can see through
export const FIRE = { cell: 0.6, count: 58, life: 7, grow: 0.9, damage: 8, every: 12, reach: 0.55 };        // damage each `every` steps to whoever stands within reach

// Cells in the order the smoke reaches them, with the way it had to go (metres).
export function smokeCells(world, bounds, x, y, z) {
  const S = SMOKE.cell, [x0, z0, x1, z1] = bounds, nx = Math.ceil((x1 - x0) / S), nz = Math.ceil((z1 - z0) / S), ny = SMOKE.levels, at = (i, j, k) => (k * ny + j) * nx + i, C = (i, j, k) => [x0 + (i + 0.5) * S, (j + 0.5) * S, z0 + (k + 0.5) * S];
  const i0 = Math.max(0, Math.min(nx - 1, Math.floor((x - x0) / S))), k0 = Math.max(0, Math.min(nz - 1, Math.floor((z - z0) / S))), j0 = Math.max(0, Math.min(ny - 1, Math.floor(y / S)));
  const cost = new Map(), done = new Set(), open = [], cells = [], ways = []; let lo = [i0, j0, k0], hi = [i0, j0, k0];
  const free = (p) => !world.query(p[0] - 0.12, p[1] - 0.12, p[2] - 0.12, p[0] + 0.12, p[1] + 0.12, p[2] + 0.12, () => true);
  const add = (i, j, k, w) => { const n = at(i, j, k); if (done.has(n) || w >= (cost.get(n) ?? 1e9)) return; cost.set(n, w); open.push([w, i, j, k, n]); };
  // the grenade may lie in a corner, so the first cells are those around it that it can reach
  for (let k = k0 - 1; k <= k0 + 1; k++) for (let j = j0; j <= Math.min(ny - 1, j0 + 1); j++) for (let i = i0 - 1; i <= i0 + 1; i++) { if (i < 0 || k < 0 || i >= nx || k >= nz) continue; const p = C(i, j, k); if (free(p) && world.los(x, y + 0.12, z, p[0], p[1], p[2])) add(i, j, k, Math.hypot(p[0] - x, p[1] - y, p[2] - z)); }
  while (open.length && cells.length < SMOKE.count) {
    let b = 0; for (let n = 1; n < open.length; n++) if (open[n][0] < open[b][0]) b = n;
    const [w, i, j, k, n] = open[b]; open[b] = open[open.length - 1]; open.pop(); if (done.has(n)) continue; done.add(n); cells.push(n); ways.push(w);
    [i, j, k].forEach((v, a) => { lo[a] = Math.min(lo[a], v); hi[a] = Math.max(hi[a], v); }); const p = C(i, j, k);
    for (let e = 0; e < 6; e++) {
      const I = i + (e === 0) - (e === 1), J = j + (e === 2) - (e === 3), K = k + (e === 4) - (e === 5); if (I < 0 || J < 0 || K < 0 || I >= nx || J >= ny || K >= nz || done.has(at(I, J, K))) continue;
      const q = C(I, J, K), far = Math.hypot(q[0] - x, (q[1] - y) * 1.45, q[2] - z), W = Math.max(w + 0.12, far + Math.max(0, w - Math.hypot(p[0] - x, (p[1] - y) * 1.45, p[2] - z)));      // round in the open, longer around corners
      if (W < (cost.get(at(I, J, K)) ?? 1e9) && world.los(p[0], p[1], p[2], q[0], q[1], q[2]) && free(q)) add(I, J, K, W);
    }
  }
  return { nx, ny, nz, cells, ways, R: ways[ways.length - 1] || 0, way: new Map(cells.map((c, n) => [c, ways[n]])), min: [x0 + lo[0] * S, lo[1] * S, z0 + lo[2] * S], max: [x0 + (hi[0] + 1) * S, (hi[1] + 1) * S, z0 + (hi[2] + 1) * S] };
}
// how far the cloud has come after t seconds
export const smokeFront = (z, t) => { const k = Math.min(1, t / SMOKE.grow); return (z.R + 0.4) * (1 - (1 - k) * (1 - k)); };

// Places on the floor that burn: [x, y, z, way]
export function fireCells(world, x, y, z) {
  const S = FIRE.cell, down = (a, h, c, l = 1.6) => { const g = world.raycast(a, h, c, 0, -1, 0, l); return g ? g.y : null; }, f = down(x, y + 0.25, z, 3); if (f === null) return [];
  const done = new Set(['0,0']), open = [[0, 0, 0, f]], out = [];
  while (open.length && out.length < FIRE.count) {
    let b = 0; for (let n = 1; n < open.length; n++) if (open[n][0] < open[b][0]) b = n;
    const [w, i, k, h] = open[b]; open.splice(b, 1); out.push([x + i * S, h, z + k * S, w]);
    for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const I = i + u, K = k + v, key = I + ',' + K; if (done.has(key)) continue; const X = x + I * S, Z = z + K * S; if (!world.los(x + i * S, h + 0.35, z + k * S, X, h + 0.35, Z)) continue; const g = down(X, h + 0.35, Z); if (g === null || Math.abs(g - h) > 0.4) continue; done.add(key); open.push([Math.max(w + 0.1, Math.hypot(I * S, K * S)), I, K, g]); }
  }
  return out;
}
