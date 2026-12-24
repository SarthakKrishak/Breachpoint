// Floor areas with their own surface: [x0, z0, x1, z1, surface]. The scene paints them, the game picks footstep sounds from them.
const dash = (a, b, step, z, len, m = 'paint') => { const o = []; for (let x = a; x <= b; x += step) o.push([x, z, x + len, z + 0.15, m]); return o; };
export const FLOORS = {
  nightfall: [[-18, -14, 18, 14, 'floor'], [-46, -2, -28, 20, 'floor'], [28, 2, 46, 22, 'floor'], ...dash(-46, -26, 5, -19.6, 2.4), ...dash(8, 42, 5, -20.2, 2.4), ...dash(-46, 42, 5, 24.8, 2.4), ...dash(-46, -20, 5, -38.2, 2.4), ...dash(18, 44, 5, -38.2, 2.4), ...[0, 1, 2, 3, 4, 5].map((i) => [-26.6, -21.4 + i * 2.6, -23.4, -21.28 + i * 2.6, 'paint']), ...[0, 1, 2, 3, 4, 5, 6].map((i) => [-2.4 + i * 0.75, -26.4, -2 + i * 0.75, -22.6, 'paint'])],
  dune: [[-20, -8, -6, 8, 'stone'], [6, -4, 20, 12, 'stone'], [-3.4, -17.6, 3.4, 17.6, 'sandstone_dark'], [30, 2, 48, 20, 'stone'], [-49, 1.4, -30.4, 23.6, 'sandstone_dark']],
  highrise: [[-13, -34, 13, -11, 'laminate'], [-13, 11, 13, 26, 'laminate'], [-10, 26, 10, 34, 'laminate'], [-13, -11, 13, 11, 'laminate'], [13, -34, 28, -20, 'laminate'], [13, -20, 29, -8, 'floor'], [20, 1, 42, 17, 'floor'], [-42, -11, -25, 3, 'laminate'], [-42, 18, -26, 34, 'laminate']],
  breakwater: [[-54, -26, 46, -13.4, 'asphalt'], [-54, 20.4, 46, 26.8, 'asphalt'], [-44, -5, -22, 19, 'floor'], [-12, -12, 12, 12, 'floor'], [46.5, -46, 46.7, 46, 'crane'], [47.78, -46, 47.92, 46, 'metal'], [52.78, -46, 52.92, 46, 'metal'], ...dash(-52, 42, 6, -22.4, 2.6), ...dash(-52, 42, 6, 24.4, 2.6), ...[0, 1, 2, 3, 4].map((i) => [-41 + i * 0.9, -8.6, -40.5 + i * 0.9, -5.6, 'crane'])],
};
const STEP = { sand: 'gravel', carpet: 'carpet', laminate: 'tile' };
export function floorAt(map, x, z) { let s = map.ground; for (const f of FLOORS[map.id] || []) if (x > f[0] && x < f[2] && z > f[1] && z < f[3]) s = f[4]; return STEP[s] || 'concrete'; }
