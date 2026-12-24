// Money in Breach. Everybody starts a half with a pistol and a little money, earns more by winning, by kills and with the device, and buys
// during freeze time. Who survives a round keeps everything, who dies starts over. Both the simulation and the buy menu use these numbers.
import { WEAPONS, SIDEARMS, NADE_IDS } from './constants.js';

export const PRICES = {
  pistol: 0, heavy: 500, revolver: 700, shotgun: 1100, smg: 1300, pdw: 1600, autosg: 2000, bullpup: 2300, ak: 2700, rifle: 2900, dmr: 3300, lmg: 3900, sniper: 4700,
  flash: 200, frag: 300, smoke: 300, fire: 450, vest: 650, kit: 400,
};
export const MONEY = { start: 800, short: 2400, max: 16000, win: 3250, winDevice: 3500, loss: [1900, 2400, 2900, 3400], plant: 300, defuse: 300, plantLost: 800 };
// In a match of two or three rounds there is hardly time to save, so it starts with more.
export const startMoney = (roundsToWin) => (roundsToWin < 4 ? MONEY.short : MONEY.start);
export const CARRY = { frag: 1, flash: 2, smoke: 1, fire: 1 };
export const GEAR = { vest: { id: 'vest', name: 'Body armour', note: 'Takes a third off hits to the body' }, kit: { id: 'kit', name: 'Defuse kit', note: 'Defuses in half the time' } };
export const VEST = { full: 100, keep: 0.66, wear: 0.5 };      // keep: share of the damage that gets through. wear: armour lost per point of damage
export const KIT_TIME = 3;
// what the kill with this weapon is worth
export const bounty = (w) => (w === 'melee' || w === 'knife' ? 1500 : w === 'sniper' ? 100 : w === 'shotgun' || w === 'autosg' ? 900 : w === 'smg' || w === 'pdw' ? 600 : 300);

// equipment: { w0, w1: weapon ids or null, bag: { frag, … }, vest: 0 … 100, kit }
export const bare = () => ({ w0: null, w1: 'pistol', bag: { frag: 0, flash: 0, smoke: 0, fire: 0 }, vest: 0, kit: false });
const copy = (e) => ({ ...e, bag: { ...e.bag } });
// what it costs to get from what somebody had when the freeze time began to what they have now
export function spent(had, has) {
  let c = 0; if (has.w0 && has.w0 !== had.w0) c += PRICES[has.w0]; if (has.w1 !== had.w1) c += PRICES[has.w1]; for (const k of NADE_IDS) c += Math.max(0, has.bag[k] - had.bag[k]) * PRICES[k];
  if (has.vest > had.vest) c += PRICES.vest; if (has.kit && !had.kit) c += PRICES.kit; return c;
}
// Buying (or with back = true returning) one thing. → the new equipment, or null when that is not possible. Only what was bought in this freeze time can go back.
export function trade(had, has, what, back, side) {
  const n = copy(has), w = Object.hasOwn(WEAPONS, what) ? WEAPONS[what] : null;
  if (w) { const k = w.slot ? 'w1' : 'w0'; if (back ? has[k] !== what || had[k] === what : has[k] === what) return null; n[k] = back ? had[k] : what; if (!w.slot !== !SIDEARMS.includes(what)) return null; return n; }
  if (NADE_IDS.includes(what)) { const v = has.bag[what] + (back ? -1 : 1); if (v > CARRY[what] || v < had.bag[what]) return null; n.bag[what] = v; return n; }
  if (what === 'vest') { if (back ? has.vest <= had.vest : has.vest >= VEST.full) return null; n.vest = back ? had.vest : VEST.full; return n; }
  if (what === 'kit' && side === 'def') { if (back ? !has.kit || had.kit : has.kit) return null; n.kit = !back; return n; }
  return null;
}
