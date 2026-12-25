// Grid navigation for bots: 0.5m cells, A* with breakable-wall costs.
import { PLAYER } from './constants.js';

const FREE = 0, BLOCKED = 1, BREAKABLE = 2;

// binary heap in flat arrays, so a search allocates nothing
class Heap {
  constructor(n) { this.items = new Int32Array(n); this.prio = new Float32Array(n); this.size = 0; }
  push(item, p) {
    if (this.size === this.items.length) { const a = new Int32Array(this.size * 2), b = new Float32Array(this.size * 2); a.set(this.items); b.set(this.prio); this.items = a; this.prio = b; }
    const it = this.items, pr = this.prio;
    let i = this.size++;
    while (i > 0) {
      const par = (i - 1) >> 1;
      if (pr[par] <= p) break;
      it[i] = it[par]; pr[i] = pr[par];
      i = par;
    }
    it[i] = item; pr[i] = p;
  }
  pop() {
    const it = this.items, pr = this.prio, top = it[0], n = --this.size, li = it[n], lp = pr[n];
    let i = 0;
    for (;;) {
      let m = i * 2 + 1;
      if (m >= n) break;
      if (m + 1 < n && pr[m + 1] < pr[m]) m++;
      if (pr[m] >= lp) break;
      it[i] = it[m]; pr[i] = pr[m];
      i = m;
    }
    it[i] = li; pr[i] = lp;
    return top;
  }
  clear() { this.size = 0; }
}

let warm = false;
const GRIDS = new Map();      // map → its cells with all walls intact, looked at once and then shared by every match on it

export class NavGrid {
  constructor(world, cell = 0.5) {
    this.world = world;
    this.cs = cell;
    const [x0, z0, x1, z1] = world.bounds;
    this.x0 = x0; this.z0 = z0;
    this.w = Math.ceil((x1 - x0) / cell);
    this.h = Math.ceil((z1 - z0) / cell);
    const n = this.w * this.h;
    this.state = new Uint8Array(n);
    this.g = new Float32Array(n);
    this.parent = new Int32Array(n);
    this.seen = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.gen = 1;
    this.heap = new Heap(4096);
    this.dirty = new Set(); this.pristine = null;
    this.rebuild();
    // let the JIT compile the search while the match loads, not during the first round
    if (!warm) {
      warm = true;
      for (let i = 0; i < 40; i++) { const u = (i * 0.381966) % 1, v = (i * 0.7548777) % 1; const a = this.nearestFree(x0 + u * (x1 - x0), z0 + v * (z1 - z0)), b = this.nearestFree(x1 - v * (x1 - x0), z1 - u * (z1 - z0)); if (a && b) this.findPath(a[0], a[1], b[0], b[1]); }
    }
  }

  // called with all walls intact, so after the first time the result is simply copied
  rebuild() {
    this.dirty.clear();
    const { map, extraBoxes } = this.world, key = map?.id && `${map.id} ${extraBoxes.length} ${this.cs}`; this.pristine ||= GRIDS.get(key); if (this.pristine) { this.state.set(this.pristine); return; }
    for (let r = 0; r < this.h; r++) for (let c = 0; c < this.w; c++) this._eval(c, r);
    this.pristine = this.state.slice(); if (key) GRIDS.set(key, this.pristine);
  }

  // changed cells are looked at once, however many panels next to them broke in the same step
  flush() {
    if (!this.dirty.size) return;
    for (const i of this.dirty) this._eval(i % this.w, (i / this.w) | 0);
    this.dirty.clear();
  }

  _eval(c, r) {
    const cs = this.cs;
    const cx = this.x0 + (c + 0.5) * cs, cz = this.z0 + (r + 0.5) * cs;
    const rad = PLAYER.radius - 0.04;
    let st = FREE;
    this.world.query(cx - rad, PLAYER.stepHeight + 0.01, cz - rad, cx + rad, 1.75, cz + rad, (b) => {
      if (b.kind === 'solid' || (b.wallId !== undefined && this.world.walls[b.wallId].reinforced)) { st = BLOCKED; return true; }
      st = BREAKABLE;
      return false;
    });
    this.state[r * this.w + c] = st;
  }

  // re-evaluate cells around a changed box
  updateBox(b) {
    const pad = PLAYER.radius + this.cs;
    const c0 = Math.max(0, Math.floor((b.min[0] - pad - this.x0) / this.cs));
    const c1 = Math.min(this.w - 1, Math.floor((b.max[0] + pad - this.x0) / this.cs));
    const r0 = Math.max(0, Math.floor((b.min[2] - pad - this.z0) / this.cs));
    const r1 = Math.min(this.h - 1, Math.floor((b.max[2] + pad - this.z0) / this.cs));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) this.dirty.add(r * this.w + c);
  }

  cellOf(x, z) {
    const c = Math.min(this.w - 1, Math.max(0, Math.floor((x - this.x0) / this.cs)));
    const r = Math.min(this.h - 1, Math.max(0, Math.floor((z - this.z0) / this.cs)));
    return [c, r];
  }

  center(c, r) { return [this.x0 + (c + 0.5) * this.cs, this.z0 + (r + 0.5) * this.cs]; }

  isFree(x, z) { const [c, r] = this.cellOf(x, z); return this.state[r * this.w + c] === FREE; }

  nearestFree(x, z, maxR = 12) {
    const [c0, r0] = this.cellOf(x, z);
    if (this.state[r0 * this.w + c0] === FREE) return this.center(c0, r0);
    for (let rad = 1; rad <= maxR; rad++) {
      let best = null, bd = Infinity;
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.abs(dr) !== rad && Math.abs(dc) !== rad) continue;
          const c = c0 + dc, r = r0 + dr;
          if (c < 0 || r < 0 || c >= this.w || r >= this.h) continue;
          if (this.state[r * this.w + c] !== FREE) continue;
          const d = dc * dc + dr * dr;
          if (d < bd) { bd = d; best = [c, r]; }
        }
      }
      if (best) return this.center(best[0], best[1]);
    }
    return null;
  }

  // Returns array of [x,z] waypoints or null. cost: how much dearer each cell is than normal (used to find a second and third way round)
  findPath(sx, sz, tx, tz, maxIter = 120000, cost = null) {
    const w = this.w, h = this.h, st = this.state;
    let [sc, sr] = this.cellOf(sx, sz);
    let [tc, tr] = this.cellOf(tx, tz);
    if (st[tr * w + tc] === BLOCKED) {
      const nf = this.nearestFree(tx, tz);
      if (!nf) return null;
      [tc, tr] = this.cellOf(nf[0], nf[1]);
    }
    const start = sr * w + sc, goal = tr * w + tc;
    const gen = ++this.gen;
    const g = this.g, parent = this.parent, seen = this.seen, closed = this.closed;
    const heap = this.heap; heap.clear();
    g[start] = 0; parent[start] = -1; seen[start] = gen;
    const hfn = (i) => {
      const c = i % w, r = (i / w) | 0;
      const dx = Math.abs(c - tc), dr = Math.abs(r - tr);
      return ((dx + dr) + (1.4142 - 2) * Math.min(dx, dr)) * 1.12;      // a little greedy: looks at far fewer cells, paths stay within a few percent
    };
    heap.push(start, hfn(start));
    let iter = 0, found = false;
    while (heap.size && iter++ < maxIter) {
      const cur = heap.pop();
      if (closed[cur] === gen) continue;
      closed[cur] = gen;
      if (cur === goal) { found = true; break; }
      const c = cur % w, r = (cur / w) | 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nc = c + dc, nr = r + dr;
          if (nc < 0 || nr < 0 || nc >= w || nr >= h) continue;
          const ni = nr * w + nc;
          const s = st[ni];
          if (s === BLOCKED && ni !== start) continue;
          if (dr && dc) {
            // no corner cutting
            if (st[r * w + nc] !== FREE || st[nr * w + c] !== FREE) continue;
          }
          const step = (dr && dc ? 1.4142 : 1) * (s === BREAKABLE ? 8 : 1) * (cost ? cost[ni] : 1);
          const ng = g[cur] + step;
          if (seen[ni] !== gen || ng < g[ni]) {
            seen[ni] = gen; g[ni] = ng; parent[ni] = cur;
            heap.push(ni, ng + hfn(ni));
          }
        }
      }
    }
    if (!found) return null;
    const path = [];
    for (let i = goal; i !== -1; i = parent[i]) {
      path.push(this.center(i % w, (i / w) | 0));
      if (path.length > 5000) break;
    }
    path.reverse();
    return path;
  }

  // straight-line walkability on the grid (for path smoothing)
  walkable(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.ceil(d / (this.cs * 0.5));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const [c, r] = this.cellOf(x, z);
      if (this.state[r * this.w + c] !== FREE) return false;
      // check sideways clearance
    }
    return true;
  }

  isBreakableAt(x, z) { const [c, r] = this.cellOf(x, z); return this.state[r * this.w + c] === BREAKABLE; }
}
