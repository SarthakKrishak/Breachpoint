// Arena mode helpers: weapon tables placed at each spawn, and which weapon a player is looking at.
import { ARENA_WEAPONS } from './constants.js';

export const TABLE = { length: 3.8, depth: 0.9, height: 0.9 };

// Solid boxes for the tables (added to the world only in arena mode).
export function tableBoxes(map) {
  if (!map.arena) return [];
  return ['atk', 'def'].map((side) => {
    const t = map.arena[side];
    return {
      min: [t.x - TABLE.length / 2, 0, t.z - TABLE.depth / 2],
      max: [t.x + TABLE.length / 2, TABLE.height, t.z + TABLE.depth / 2],
      mat: 'table', side,
    };
  });
}

// One slot per weapon on each table.
export function tableSlots(map) {
  if (!map.arena) return [];
  const out = [];
  for (const side of ['atk', 'def']) {
    const t = map.arena[side];
    const n = ARENA_WEAPONS.length;
    const step = (TABLE.length - 0.5) / n;
    ARENA_WEAPONS.forEach((w, i) => {
      // order weapons left→right from the player's point of view
      const k = t.face < 0 ? i : n - 1 - i;
      out.push({
        side, weapon: w,
        x: t.x - TABLE.length / 2 + 0.25 + step * (k + 0.5),
        y: TABLE.height + 0.05,
        z: t.z,
        face: t.face,
      });
    });
  }
  return out;
}

// Nobody can walk before the round starts, so during that time the whole table is within reach from every spawn point.
export const PICK_RANGE = 7;

// Arena spawn points: a line behind the table, facing it.
export function arenaSpawn(map, side, i) {
  const t = map.arena[side];
  const row = Math.floor(i / 5), col = i % 5;
  return [t.x + (col - 2) * 1.3 + (row ? 0.65 : 0), t.z + t.face * (2.2 + row * 1.2)];
}

// The weapon of one side's table that is closest to the middle of the view. Returns its slot or null.
export function lookSlot(slots, side, ox, oy, oz, dx, dy, dz, range = 2.9) {
  let best = null, ba = Infinity;
  for (const s of slots) {
    if (s.side !== side) continue;
    const x = s.x - ox, y = s.y + 0.05 - oy, z = s.z - oz, d = Math.hypot(x, y, z), along = x * dx + y * dy + z * dz;
    if (d > range || along <= 0) continue;
    const off = Math.sqrt(Math.max(0, d * d - along * along));
    if (off < 0.34 && off / d < ba) { ba = off / d; best = s; }
  }
  return best;
}
