// When things happen during a reload, as fractions of its length. The animation and the sounds both follow this.
//   out: old magazine leaves   inn: new one locks in   tap: palm checks it is seated   rack: bolt, slide or handle
import { WEAPONS } from '/shared/constants.js';
const T = { out: 0.21, inn: 0.62, tap: 0.71, rack: 0 }, BEATS = {
  rifle: [T, { out: 0.1, inn: 0.52, tap: 0, rack: 0.72 }], smg: [T, { out: 0.1, inn: 0.5, tap: 0, rack: 0.74 }], dmr: [T, { out: 0.1, inn: 0.52, tap: 0, rack: 0.73 }],
  lmg: [{ ...T, out: 0.22, inn: 0.64, tap: 0.74 }, { out: 0.2, inn: 0.55, tap: 0.62, rack: 0.79 }], sniper: [T, { out: 0.17, inn: 0.5, tap: 0, rack: 0.66 }], pistol: [{ ...T, out: 0.16, inn: 0.6, tap: 0 }, { out: 0.08, inn: 0.52, tap: 0, rack: 0.76 }],
  revolver: [{ out: 0.14, inn: 0.6, tap: 0.77, rack: 0 }, { out: 0.14, inn: 0.6, tap: 0.77, rack: 0 }],
};
export const beats = (id, empty) => (BEATS[id] || BEATS[WEAPONS[id]?.like] || BEATS.rifle)[empty ? 1 : 0];
export const falls = (id, empty) => !!empty && id !== 'lmg' && id !== 'sniper' && id !== 'revolver';          // an empty magazine is dropped, a half-full one is kept
