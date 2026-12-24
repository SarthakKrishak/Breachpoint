// Compact wire format for snapshots: player objects become positional arrays (≈45% smaller JSON).
const PF = ['id', 'x', 'y', 'z', 'yaw', 'pitch', 'c', 'pn', 'l', 'hp', 'al', 't', 'sl', 'w', 'p0', 'm', 'r', 'rl', 'ads', 'sp', 'cr', 'act', 'ap', 'rf', 'br', 'pr', 'fg', 'fl', 'p1', 'ck'];

export function encodeSnap(s) {
  return {
    t: 'S', k: s.tick, tm: s.time, ph: s.phase, pt: s.pt, rd: s.round, sc: s.score, sd: s.sides,
    dv: s.dev, ch: s.ch, nd: s.nd, ev: s.ev,
    p: s.ps.map((p) => PF.map((k) => p[k])),
  };
}

export function decodeSnap(m) {
  return {
    t: 's', tick: m.k, time: m.tm, phase: m.ph, pt: m.pt, round: m.rd, score: m.sc, sides: m.sd,
    dev: m.dv, ch: m.ch, nd: m.nd || [], ev: m.ev || [],
    ps: m.p.map((a) => { const o = {}; for (let i = 0; i < PF.length; i++) o[PF[i]] = a[i]; return o; }),
  };
}
