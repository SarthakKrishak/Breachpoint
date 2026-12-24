// Weapon finishes. Purely for looks. Some are there from the start, the others come with an arena (see ranks.js). A skin is stored per weapon,
// and the server only passes on those that a player's arena really includes.
//   base, second, third: colours. metal, rough: how the coloured parts reflect light. pattern: 0 plain, 1 camouflage, 2 stripes, 3 hexagons,
//   4 digital squares, 5 marble, 6 topographic lines, 7 fade from back to front, 8 cracked glaze. scale: size of the pattern
import { WEAPONS } from './constants.js';

const S = (id, name, arena, base, second, third, pattern, o = {}) => ({ id, name, arena, base, second, third, pattern, scale: o.s ?? 1, metal: o.m ?? 0.15, rough: o.r ?? 0.6, glow: o.g ?? 0 });
export const SKINS = [
  S('sand', 'Dust road', 0, 0xb79a6b, 0x9a7d50, 0x6f5a3b, 1),
  S('pine', 'Pine shade', 0, 0x55603a, 0x39452b, 0x7d7a4f, 1),
  S('frost', 'First frost', 0, 0xd5dbdf, 0xa9b4bc, 0x7f8b95, 4),
  S('hazard', 'Keep clear', 1, 0xe0a800, 0x1a1a1a, 0x1a1a1a, 2, { r: 0.5 }),
  S('brickred', 'Kiln', 2, 0x9c3b26, 0x6d2618, 0xc9684c, 3, { r: 0.55 }),
  S('contour', 'Contour', 3, 0x2f3b44, 0xd9d2bf, 0x2f3b44, 6, { r: 0.5 }),
  S('tide', 'Night tide', 4, 0x0f3f55, 0x1f8a9a, 0x07202e, 5, { m: 0.45, r: 0.34 }),
  S('ember', 'Ember fade', 5, 0x1b1413, 0xe0561a, 0xffc14a, 7, { m: 0.35, r: 0.36 }),
  S('vaulted', 'Vault door', 6, 0xb8862c, 0x7d5514, 0xe8c56a, 3, { m: 0.9, r: 0.3, s: 0.8 }),
  S('fracture', 'Fracture', 7, 0x14161a, 0x33e0c4, 0x14161a, 8, { m: 0.4, r: 0.3, g: 0.55 }),
];
export const SKIN = Object.fromEntries(SKINS.map((s) => [s.id, s]));

// { weapon: skin } with everything unknown, or not yet unlocked, left out
export function cleanSkins(list, arena = 0) {
  const out = {}; if (list && typeof list === 'object') for (const w of Object.keys(WEAPONS)) { const s = Object.hasOwn(list, w) && typeof list[w] === 'string' && Object.hasOwn(SKIN, list[w]) ? SKIN[list[w]] : null; if (s && s.arena <= (arena ?? 0)) out[w] = s.id; }
  return out;
}
