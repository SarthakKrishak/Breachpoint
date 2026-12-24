// Arenas: eight walls, each harder to get through than the last. Points are only won and lost in online matches, and only the
// server changes them. Colours are used for the badge, the name and the line-up card.
export const ARENAS = [
  { id: 'drywall', name: 'Drywall', at: 0, color: '#d9d2c3', dark: '#7d776a' },
  { id: 'timber', name: 'Timber', at: 100, color: '#d39a55', dark: '#6e4519' },
  { id: 'brick', name: 'Brick', at: 250, color: '#e0694c', dark: '#74281a' },
  { id: 'concrete', name: 'Concrete', at: 450, color: '#9fb6c4', dark: '#465965' },
  { id: 'steel', name: 'Steel', at: 700, color: '#58b7f0', dark: '#1c4f78' },
  { id: 'titanium', name: 'Titanium', at: 1000, color: '#a58bff', dark: '#43309a' },
  { id: 'vault', name: 'Vault', at: 1400, color: '#ffc23d', dark: '#8a5a04' },
  { id: 'breachpoint', name: 'Breachpoint', at: 1900, color: '#ff4f6d', dark: '#8a0f2e' },
];
export const arenaOf = (pts) => { let i = 0; while (i < ARENAS.length - 1 && pts >= ARENAS[i + 1].at) i++; return i; };

// Points for one finished match. bots: nobody but bots on the other side. diff: average points of the opponents minus your own.
// again: how often the same people have already met today. After a few matches they count for half, later for nothing.
export function matchPoints({ win, draw = false, k = 0, d = 0, bots = false, diff = 0, left = false, again = 0 }) {
  if (left) return bots ? -10 : -25;
  const play = Math.max(-6, Math.min(8, Math.round((k - d) / 2))), tilt = Math.max(-8, Math.min(8, Math.round(diff / 50)));
  const p = draw ? Math.max(-5, Math.min(5, play + tilt)) : win ? Math.max(12, 28 + play + tilt) : Math.min(-6, -18 + play + tilt);
  return again >= 10 ? 0 : bots || again >= 5 ? Math.round(p / 2) : p;
}
