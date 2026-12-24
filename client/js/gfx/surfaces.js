// Surface table shared by the renderer and the offline light baker (tools/bake.mjs).
// tex: texture set in /assets/tex, tint: sRGB hex multiplied with it, tile: metres per repeat,
// metal, rough: roughness multiplier, n: normal strength, grid: painted joint spacing (m), glow: emission.
const S = (tex, tint, tile, o = {}) => ({ tex, tint, tile, metal: 0, rough: 1, n: 1, grid: 0, glow: 0, ...o });
export const SURF = {
  concrete: S('concrete', 0xc9c7c2, 2.5), concrete_wall: S('drywall', 0xd9d8d4, 2.5), stucco: S('concrete', 0xe6e0d4, 3),
  brick: S('brick', 0xffffff, 1.7, { n: 1.3 }), brick_dark: S('brick_old', 0xb9b2ae, 2.2, { n: 1.3 }),
  roof: S('container', 0x8d949b, 2.4, { metal: 0.5, rough: 0.9 }), roof_sand: S('plaster', 0xe2c69c, 3),
  asphalt: S('asphalt', 0xd8dce4, 3.5, { n: 1.2 }), floor: S('concrete_floor', 0xd6d2cc, 3.2, { rough: 0.8 }),
  sand: S('sand', 0xe2ecff, 3.2, { n: 1.1, gain: 1.75 }), carpet: S('carpet', 0x8b98ac, 1.8), laminate: S('laminate', 0xe8dccb, 2.2, { rough: 0.8 }),
  ceiling: S('drywall', 0xeeeeea, 2, { grid: 0.6 }), crate: S('planks_clean', 0xe2c08c, 1.3), wood: S('planks', 0xe8d0b0, 1.4),
  table: S('walnut', 0xffffff, 1.2), metal: S('painted', 0x9aa2ab, 1.4, { metal: 0.6 }), metal_dark: S('painted', 0x4a4e54, 1.4, { metal: 0.6 }),
  container_red: S('container', 0xb8402c, 2.4, { metal: 0.2, n: 1.4 }), container_blue: S('container', 0x3a6ea6, 2.4, { metal: 0.2, n: 1.4 }), container_green: S('container', 0x4f8a58, 2.4, { metal: 0.2, n: 1.4 }),
  car_blue: S('painted', 0x24457a, 3, { metal: 0.3, rough: 0.4, n: 0.2 }), car_red: S('painted', 0x8c2019, 3, { metal: 0.3, rough: 0.4, n: 0.2 }), car_white: S('painted', 0xe8eaec, 3, { metal: 0.1, rough: 0.4, n: 0.2 }),
  glass_dark: S('painted', 0x10161c, 3, { metal: 0.4, rough: 0.12, n: 0 }), tyre: S('painted', 0x1d1d1e, 1, { rough: 1.6, n: 0.5 }),
  sandstone: S('sandstone', 0xf4e2c6, 2.4, { n: 0.8 }), sandstone_dark: S('sandstone', 0xcfb08a, 3, { n: 1 }), mud: S('mud', 0xf2eee6, 2.4, { n: 1.1, gain: 1.35 }), plaster: S('plaster', 0xf4f0ea, 2.6, { n: 0.45, gain: 1.15 }),
  stone: S('sandstone', 0xc9bfae, 1.6), rock: S('sandstone', 0xb39878, 2), palm: S('planks', 0xd8c09c, 0.7, { gain: 1.7 }), barrel: S('rust', 0x9aa87a, 1.2, { metal: 0.4 }), truck: S('painted', 0x77734f, 2, { metal: 0.3, rough: 0.9 }),
  drywall: S('drywall', 0xf2efe8, 2), plywood: S('osb', 0xffffff, 1.5), core: S('osb', 0xb9a98f, 0.8), reinforced: S('painted', 0x9aa3ab, 1.2, { metal: 0.15, rough: 0.75, n: 0.7 }),
  desk: S('oak', 0xffffff, 1.4), desk_dark: S('walnut', 0xb8a498, 1.4), partition: S('carpet', 0xaab9cc, 0.8), sofa: S('carpet', 0x6a5a80, 0.8),
  rack: S('painted', 0x23262b, 1.4, { metal: 0.6, rough: 0.8 }), counter: S('drywall', 0xf4f4f2, 2, { rough: 0.35, n: 0.3 }), planter: S('concrete', 0x70757c, 1.2),
  wood_barricade: S('planks', 0xffdcb0, 1.1, { n: 1.3 }), black: S('painted', 0x161718, 1, { rough: 1.2 }), white: S('drywall', 0xffffff, 2),
  glow_warm: S('drywall', 0xffd9a0, 2, { glow: 14 }), glow_cool: S('drywall', 0xe9f1ff, 2, { glow: 7 }), glow_red: S('drywall', 0xff2814, 2, { glow: 6 }), glow_green: S('drywall', 0x35ff7a, 2, { glow: 4 }), glow_blue: S('drywall', 0x3fa0ff, 2, { glow: 5 }),
  glow_win: S('drywall', 0xffc27a, 2, { glow: 1.1 }), facade: S('concrete', 0x5a6070, 6), leaf: S('planks', 0x9dba62, 0.5, { n: 0.5, gain: 2.2 }), paint: S('concrete', 0xe8e4d8, 2, { rough: 0.8 }),
  dock: S('concrete_floor', 0xc3c7c9, 3.6, { n: 1.1 }), shed: S('container', 0xb4bec2, 2.4, { metal: 0.25, n: 1.1 }), hull: S('painted', 0x8a3128, 3, { metal: 0.15, rough: 0.95, n: 0.8 }), hull_dark: S('painted', 0x35506b, 3, { metal: 0.15, rough: 0.8, n: 0.8 }), crane: S('painted', 0xe0a51f, 1.6, { metal: 0.2, rough: 0.9, n: 0.8 }),
};
export const SURF_ID = Object.fromEntries(Object.keys(SURF).map((k, i) => [k, i]));
// average linear albedo of each texture set (used for light bounces)
const AVG = { asphalt: .09, brick: .16, brick_old: .13, concrete: .36, concrete_floor: .22, sand: .28, sandstone: .42, mud: .3, plaster: .42, drywall: .55, carpet: .3, osb: .42, planks: .17, planks_clean: .24, oak: .4, walnut: .08, container: .4, painted: .4, rust: .35, laminate: .42 };
export const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export const tintOf = (k) => { const t = SURF[k].tint; return [lin(t >> 16 & 255), lin(t >> 8 & 255), lin(t & 255)]; };
export const albedoOf = (k) => { const s = SURF[k] || SURF.concrete, a = AVG[s.tex] || .3; return tintOf(SURF[k] ? k : 'concrete').map((v) => Math.min(0.85, v * a * (s.gain || 1))); };

// Per-map look: sky image, sky rotation (turns), exposure, sun and fog.
export const LOOK = {
  nightfall: { sky: 'night', rot: 0.12, skyMul: 0.5, skyGain: 0.36, sun: [0.62, 0.75, 1.0], sunMul: 1.7, lamp: 95, exposure: 1.9, fog: [0.018, 0.026, 0.045, 0.011], floor: 'asphalt' },
  dune: { sky: 'day', rot: 0.55, skyMul: 1.7, skyGain: 0.6, sun: [1.0, 0.88, 0.7], sunMul: 8.5, lamp: 70, exposure: 0.95, fog: [0.62, 0.68, 0.74, 0.0032], floor: 'sand' },
  highrise: { sky: 'city', rot: 0.0, skyMul: 0.35, skyGain: 2.4, sun: [0, 0, 0], sunMul: 0, lamp: 62, exposure: 1.12, fog: [0.2, 0.2, 0.24, 0.0015], floor: 'carpet', env: 'room' },
  breakwater: { sky: 'day', rot: 0.2, skyMul: 1.6, skyGain: 0.82, sun: [1.0, 0.9, 0.76], sunMul: 7.5, lamp: 150, exposure: 0.98, fog: [0.6, 0.68, 0.75, 0.0032], floor: 'dock' },
};
