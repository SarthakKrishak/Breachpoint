// AABB world: static boxes + destructible panels, uniform grid broadphase, collision and raycasts.
import { PANEL, PLAYER } from './constants.js';

const EPS = 1e-4;

export class World {
  constructor(map, opts = {}) {
    this.map = map;
    this.extraBoxes = opts.extraBoxes || [];
    this.boxes = [];     // all boxes, static + panels
    this.walls = [];     // destructible walls
    this.panels = [];    // panel boxes (subset of boxes), indexed by panel id
    const [bx0, bz0, bx1, bz1] = map.bounds;
    this.bounds = map.bounds;
    this.cs = 2;
    this.gx0 = bx0 - 2; this.gz0 = bz0 - 2;
    this.gw = Math.ceil((bx1 - bx0 + 4) / this.cs);
    this.gh = Math.ceil((bz1 - bz0 + 4) / this.cs);
    this.cells = Array.from({ length: this.gw * this.gh }, () => []);
    this.stamp = 1;

    for (const b of [...map.boxes, ...this.extraBoxes]) {
      this._add({ min: b.min.slice(), max: b.max.slice(), mat: b.mat, kind: 'solid', alive: true });
    }
    map.softWalls.forEach((w, wi) => {
      const wall = { id: wi, kind: w.kind, mat: w.mat, axis: w.axis, min: w.min, max: w.max, panels: [], reinforced: false };
      const ai = w.axis === 'x' ? 0 : 2;
      const L = w.max[ai] - w.min[ai];
      const Hh = w.max[1] - w.min[1];
      const nL = Math.max(1, Math.round(L / PANEL.size));
      const nH = Math.max(1, Math.round(Hh / PANEL.size));
      for (let j = 0; j < nH; j++) {
        for (let i = 0; i < nL; i++) {
          const min = w.min.slice(), max = w.max.slice();
          min[ai] = w.min[ai] + (L * i) / nL; max[ai] = w.min[ai] + (L * (i + 1)) / nL;
          min[1] = w.min[1] + (Hh * j) / nH; max[1] = w.min[1] + (Hh * (j + 1)) / nH;
          const hp = w.kind === 'barricade' ? PANEL.barricadeHp : PANEL.softHp;
          const p = this._add({ min, max, mat: w.mat, kind: w.kind, alive: true, hp, maxHp: hp, wallId: wi, pid: this.panels.length, ix: i, iy: j });
          this.panels.push(p);
          wall.panels.push(p);
        }
      }
      this.walls.push(wall);
    });
  }

  _add(b) {
    b.id = this.boxes.length;
    b._s = 0; b.x0 = b.min[0]; b.y0 = b.min[1]; b.z0 = b.min[2]; b.x1 = b.max[0]; b.y1 = b.max[1]; b.z1 = b.max[2];      // same numbers, quicker to reach
    this.boxes.push(b);
    const c0 = this._cx(b.min[0]), c1 = this._cx(b.max[0]);
    const r0 = this._cz(b.min[2]), r1 = this._cz(b.max[2]);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) this.cells[r * this.gw + c].push(b);
    return b;
  }

  _cx(x) { return Math.min(this.gw - 1, Math.max(0, Math.floor((x - this.gx0) / this.cs))); }
  _cz(z) { return Math.min(this.gh - 1, Math.max(0, Math.floor((z - this.gz0) / this.cs))); }

  // Reset all destructibles to the start-of-round state.
  resetWalls() {
    for (const w of this.walls) {
      w.reinforced = false;
      for (const p of w.panels) { p.alive = true; p.hp = p.maxHp; }
    }
  }

  // Call cb for every alive box overlapping the given AABB.
  query(minx, miny, minz, maxx, maxy, maxz, cb) {
    const s = ++this.stamp;
    const c0 = this._cx(minx), c1 = this._cx(maxx), r0 = this._cz(minz), r1 = this._cz(maxz);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const cell = this.cells[r * this.gw + c];
        for (let i = 0; i < cell.length; i++) {
          const b = cell[i];
          if (b.y0 >= maxy || b.y1 <= miny || b.x1 <= minx || b.x0 >= maxx || b.z1 <= minz || b.z0 >= maxz || b._s === s || !b.alive) continue;
          b._s = s;
          if (cb(b) === true) return true;
        }
      }
    }
    return false;
  }

  overlapsBody(x, y, z, r, h) {
    return this.query(x - r, y, z - r, x + r, y + h, z + r, () => true);
  }

  // Move a body {x,y,z,vx,vy,vz,onGround,height} by (dx,dy,dz) with collision + step-up.
  moveBody(s, dx, dy, dz) {
    const r = PLAYER.radius;
    const h = s.height;
    const hit = this._hits || (this._hits = []);
    const collect = () => {
      hit.length = 0;
      this.query(s.x - r, s.y, s.z - r, s.x + r, s.y + h, s.z + r, (b) => { hit.push(b); });
      return hit;
    };
    // horizontal axes
    for (let axis = 0; axis < 2; axis++) {
      const d = axis === 0 ? dx : dz;
      if (d === 0) continue;
      if (axis === 0) s.x += d; else s.z += d;
      collect();
      for (const b of hit) {
        // re-check overlap with current position
        if (b.max[0] <= s.x - r || b.min[0] >= s.x + r || b.max[2] <= s.z - r || b.min[2] >= s.z + r ||
            b.max[1] <= s.y || b.min[1] >= s.y + h) continue;
        const stepUp = b.max[1] - s.y;
        if (s.onGround && stepUp > 0 && stepUp <= PLAYER.stepHeight && !this.overlapsBody(s.x, b.max[1] + EPS, s.z, r, h)) {
          s.y = b.max[1] + EPS;
          continue;
        }
        if (axis === 0) {
          s.x = d > 0 ? b.min[0] - r - EPS : b.max[0] + r + EPS;
          s.vx = 0;
        } else {
          s.z = d > 0 ? b.min[2] - r - EPS : b.max[2] + r + EPS;
          s.vz = 0;
        }
      }
    }
    // vertical
    s.y += dy;
    s.onGround = false;
    collect();
    for (const b of hit) {
      if (b.max[0] <= s.x - r || b.min[0] >= s.x + r || b.max[2] <= s.z - r || b.min[2] >= s.z + r ||
          b.max[1] <= s.y || b.min[1] >= s.y + h) continue;
      if (dy <= 0) { s.y = b.max[1]; s.onGround = true; s.vy = 0; }
      else { s.y = b.min[1] - h - EPS; s.vy = 0; }
    }
    if (s.y <= 0) { s.y = 0; s.onGround = true; if (s.vy < 0) s.vy = 0; }
    // probe ground slightly below (for standing still on boxes)
    if (!s.onGround && dy <= 0) {
      if (this.query(s.x - r, s.y - 0.02, s.z - r, s.x + r, s.y, s.z + r, () => true)) s.onGround = true;
    }
    const [bx0, bz0, bx1, bz1] = this.bounds;
    s.x = Math.max(bx0 + r, Math.min(bx1 - r, s.x));
    s.z = Math.max(bz0 + r, Math.min(bz1 - r, s.z));
  }

  // Ray vs world. Returns {t, box, nx, ny, nz, x, y, z} or null. ground plane y=0 included.
  // ignore: optional Set of boxes to skip.
  raycast(ox, oy, oz, dx, dy, dz, maxT, ignore = null) {
    let bestT = maxT, best = null, bnx = 0, bny = 0, bnz = 0;
    if (dy < -1e-6) {
      const tg = -oy / dy;
      if (tg >= 0 && tg < bestT) { bestT = tg; best = 'ground'; bnx = 0; bny = 1; bnz = 0; }
    }
    const s = ++this.stamp;
    const cs = this.cs;
    let cx = Math.floor((ox - this.gx0) / cs), cz = Math.floor((oz - this.gz0) / cs);
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const tDX = Math.abs(dx) > 1e-9 ? cs / Math.abs(dx) : Infinity;
    const tDZ = Math.abs(dz) > 1e-9 ? cs / Math.abs(dz) : Infinity;
    let tMX = Math.abs(dx) > 1e-9 ? ((cx + (dx > 0 ? 1 : 0)) * cs + this.gx0 - ox) / dx : Infinity;
    let tMZ = Math.abs(dz) > 1e-9 ? ((cz + (dz > 0 ? 1 : 0)) * cs + this.gz0 - oz) / dz : Infinity;
    let tEnter = 0;
    for (let iter = 0; iter < 512; iter++) {
      if (cx >= 0 && cz >= 0 && cx < this.gw && cz < this.gh) {
        const cell = this.cells[cz * this.gw + cx];
        for (let i = 0; i < cell.length; i++) {
          const b = cell[i];
          if (b._s === s || !b.alive) continue;
          b._s = s;
          if (ignore && ignore.has(b)) continue;
          // slab test
          let tmin = 0, tmax = bestT, n = -1, ns = 0;
          let ok = true;
          for (let a = 0; a < 3; a++) {
            const o = a === 0 ? ox : a === 1 ? oy : oz;
            const d = a === 0 ? dx : a === 1 ? dy : dz;
            if (Math.abs(d) < 1e-9) {
              if (o < b.min[a] || o > b.max[a]) { ok = false; break; }
            } else {
              let t1 = (b.min[a] - o) / d, t2 = (b.max[a] - o) / d;
              let sgn = -1;
              if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; sgn = 1; }
              if (t1 > tmin) { tmin = t1; n = a; ns = sgn; }
              if (t2 < tmax) tmax = t2;
              if (tmin > tmax) { ok = false; break; }
            }
          }
          if (!ok) continue;
          if (tmin < bestT) {
            bestT = tmin; best = b;
            bnx = n === 0 ? ns : 0; bny = n === 1 ? ns : 0; bnz = n === 2 ? ns : 0;
          }
        }
      }
      const tExit = Math.min(tMX, tMZ);
      if (bestT <= tExit || tExit > maxT) break;
      tEnter = tExit;
      if (tMX < tMZ) { cx += stepX; tMX += tDX; } else { cz += stepZ; tMZ += tDZ; }
      if ((cx < -1 || cz < -1 || cx > this.gw || cz > this.gh)) break;
    }
    if (!best) return null;
    return {
      t: bestT, box: best === 'ground' ? null : best, ground: best === 'ground',
      nx: bnx, ny: bny, nz: bnz,
      x: ox + dx * bestT, y: oy + dy * bestT, z: oz + dz * bestT,
    };
  }

  // Distance along the ray at which it leaves box b (t of the far slab).
  exitT(b, ox, oy, oz, dx, dy, dz) {
    let t = Infinity;
    if (Math.abs(dx) > 1e-9) t = Math.min(t, Math.max((b.min[0] - ox) / dx, (b.max[0] - ox) / dx));
    if (Math.abs(dy) > 1e-9) t = Math.min(t, Math.max((b.min[1] - oy) / dy, (b.max[1] - oy) / dy));
    if (Math.abs(dz) > 1e-9) t = Math.min(t, Math.max((b.min[2] - oz) / dz, (b.max[2] - oz) / dz));
    return t;
  }

  // Line of sight between two points (true if clear).
  los(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const L = Math.hypot(dx, dy, dz);
    if (L < 1e-6) return true;
    const h = this.raycast(ax, ay, az, dx / L, dy / L, dz / L, L);
    return !h || h.t >= L - 0.05;
  }
}

// Ray vs sphere → t or -1
export function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const lx = ox - cx, ly = oy - cy, lz = oz - cz;
  const b = lx * dx + ly * dy + lz * dz;
  const c = lx * lx + ly * ly + lz * lz - r * r;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const sq = Math.sqrt(disc);
  let t = -b - sq;
  if (t < 0) t = -b + sq;
  return t >= 0 ? t : -1;
}

// Ray vs AABB → t or -1
export function rayBox(ox, oy, oz, dx, dy, dz, minx, miny, minz, maxx, maxy, maxz) {
  let tmin = 0, tmax = Infinity;
  const o = [ox, oy, oz], d = [dx, dy, dz], mn = [minx, miny, minz], mx = [maxx, maxy, maxz];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < mn[a] || o[a] > mx[a]) return -1;
    } else {
      let t1 = (mn[a] - o[a]) / d[a], t2 = (mx[a] - o[a]) / d[a];
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
  }
  return tmin;
}

export function forward(yaw, pitch) {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

export function rightVec(yaw) {
  return [Math.cos(yaw), 0, -Math.sin(yaw)];
}

export function wrapAngle(a) {
  if (a > Math.PI || a < -Math.PI) a -= Math.PI * 2 * Math.round(a / (Math.PI * 2));
  return a;
}
