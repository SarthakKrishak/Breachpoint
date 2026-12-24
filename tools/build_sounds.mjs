// Masters every recorded sound of the game into client/assets/sounds/*.ogg. Only needed when the mix changes; the results are part of the project.
//   npm i --no-save audio-decode wasm-media-encoders
//   node tools/build_sounds.mjs --out=client/assets/sounds [--guns=<Prepared SFX Library>] [--steps=<folder with fant/ and hael/>] [--old=<congusbongus steps>] [--voice=<Kokoro wavs>] [--music]
// Sources and licences: client/assets/CREDITS.md
import fs from 'node:fs';
import path from 'node:path';
import decode from 'audio-decode';
import { createOggEncoder } from 'wasm-media-encoders';

const SR = 48000, arg = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('='))), OUT = arg.out, F = Float32Array, dB = (d) => 10 ** (d / 20);
let seed = 7; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };

// ───────── tools
function biquad(x, type, f, q = 0.707, gain = 0) {
  const w = 2 * Math.PI * Math.min(f, SR * 0.45) / SR, c = Math.cos(w), s = Math.sin(w), a = s / (2 * q), A = 10 ** (gain / 40), z = 2 * Math.sqrt(A) * a; let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') { b1 = 1 - c; b0 = b2 = b1 / 2; a0 = 1 + a; a1 = -2 * c; a2 = 1 - a; } else if (type === 'hp') { b1 = -(1 + c); b0 = b2 = -b1 / 2; a0 = 1 + a; a1 = -2 * c; a2 = 1 - a; }
  else if (type === 'bell') { b0 = 1 + a * A; b1 = a1 = -2 * c; b2 = 1 - a * A; a0 = 1 + a / A; a2 = 1 - a / A; } else { const k = type === 'low' ? 1 : -1; b0 = A * (A + 1 - k * (A - 1) * c + z); b1 = k * 2 * A * (A - 1 - k * (A + 1) * c); b2 = A * (A + 1 - k * (A - 1) * c - z); a0 = A + 1 + k * (A - 1) * c + z; a1 = -k * 2 * (A - 1 + k * (A + 1) * c); a2 = A + 1 + k * (A - 1) * c - z; }
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0; const y = new F(x.length); for (let i = 0; i < x.length; i++) { const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; } return y;
}
const each = (st, fn) => st.map(fn), peak = (st) => { let m = 0; for (const x of st) for (const v of x) m = Math.max(m, Math.abs(v)); return m; }, gain = (st, g) => each(st, (x) => x.map((v) => v * g)), norm = (st, p = 0.89) => gain(st, p / (peak(st) || 1));
const mix = (len, ...parts) => [0, 1].map((c) => { const y = new F(Math.floor(len * SR)); for (const [st, g, at = 0] of parts) { const x = st[c] || st[0], o = Math.floor(at * SR); for (let i = Math.max(0, -o); i < x.length && i + o < y.length; i++) y[i + o] += x[i] * g; } return y; });
const soft = (st, d) => each(st, (x) => x.map((v) => Math.tanh(v * d) / Math.tanh(d))), fade = (st, s) => { const n = Math.floor(s * SR); for (const x of st) for (let i = 0; i < n && i < x.length; i++) x[x.length - 1 - i] *= i / n; return st; };
const speed = (st, k) => each(st, (x) => { const y = new F(Math.floor((x.length - 3) / k)); for (let i = 0; i < y.length; i++) { const p = i * k, j = Math.max(1, p | 0), t = p - j, a = x[j - 1], b = x[j], c = x[j + 1], d = x[j + 2]; y[i] = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))); } return y; });
const rms = (st, a, b) => { let s = 0, n = 0; for (const x of st) for (let i = Math.floor(a * SR); i < Math.min(x.length, b * SR); i++) { s += x[i] * x[i]; n++; } return 10 * Math.log10(s / Math.max(1, n) + 1e-12); };
const noise = (s) => { const y = new F(Math.floor(s * SR)); for (let i = 0; i < y.length; i++) y[i] = rnd() * 2 - 1; return y; };
// Moves the loudness curve of a recording towards a drawn one: points are [seconds, dB]. Only the level changes, the texture stays the recording's own.
function shape(st, pts, amount = 0.8, up = 16) {
  const n = st[0].length, W = Math.floor(0.006 * SR), H = Math.floor(0.002 * SR), g = []; let ref = -99; const lv = []; for (let i = 0; i < n; i += H) { const l = rms(st, Math.max(0, i - W) / SR, (i + W) / SR); lv.push(l); if (i < 0.02 * SR) ref = Math.max(ref, l); }
  const want = (t) => { for (let i = 1; i < pts.length; i++) if (t < pts[i][0]) { const [a, x] = pts[i - 1], [b, y] = pts[i]; return x + (y - x) * (t - a) / (b - a); } return pts[pts.length - 1][1]; };
  let s = 0; lv.forEach((l, i) => { const d = Math.max(-40, Math.min(up, (want(i * H / SR) - (l - ref)) * amount)); s += (d - s) * (d < s ? 0.5 : 0.22); g.push(dB(s)); });
  return each(st, (x) => x.map((v, i) => { const p = i / H, j = Math.min(g.length - 2, p | 0); return v * (g[j] + (g[j + 1] - g[j]) * (p - j)); }));
}
function verb(st, len, wet, lp = 5000, pre = 0.012) {                    // convolution with decaying noise, by blocks of taps (fast enough offline)
  const ir = [0, 1].map(() => { const n = noise(len); for (let i = 0; i < n.length; i++) n[i] *= Math.exp(-6.9 * i / n.length); return biquad(biquad(n, 'lp', lp), 'hp', 180); }), N = st[0].length + ir[0].length; let P = 1; while (P < N) P *= 2;
  const fft = (re, im, inv) => { for (let i = 1, j = 0; i < P; i++) { let b = P >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } } for (let L = 2; L <= P; L <<= 1) { const a = (inv ? 2 : -2) * Math.PI / L, wr = Math.cos(a), wi = Math.sin(a), h = L >> 1; for (let i = 0; i < P; i += L) { let r = 1, m = 0; for (let k = i; k < i + h; k++) { const x = re[k + h] * r - im[k + h] * m, y = re[k + h] * m + im[k + h] * r; re[k + h] = re[k] - x; im[k + h] = im[k] - y; re[k] += x; im[k] += y; const t = r * wr - m * wi; m = r * wi + m * wr; r = t; } } } };
  const w = [0, 1].map((c) => { const a = new Float64Array(P), b = new Float64Array(P), d = new Float64Array(P), e = new Float64Array(P); a.set(st[c] || st[0]); d.set(ir[c]); fft(a, b); fft(d, e); for (let i = 0; i < P; i++) { const r = a[i] * d[i] - b[i] * e[i]; b[i] = a[i] * e[i] + b[i] * d[i]; a[i] = r; } fft(a, b, true); return F.from(a.subarray(0, N), (v) => v / P); });
  return mix(N / SR, [st, 1], [gain(w, 1 / peak(w) * peak(st)), wet, pre]);
}
const wavCache = new Map();
function wav(f) {                                                        // 16/24/32 bit PCM or float; 96 kHz is halved with a proper low-pass
  if (wavCache.has(f)) return wavCache.get(f); const b = fs.readFileSync(f); let p = 12, m, d; while (p < b.length - 8) { const id = b.toString('ascii', p, p + 4), n = b.readUInt32LE(p + 4); if (id === 'fmt ') m = { f: b.readUInt16LE(p + 8), ch: b.readUInt16LE(p + 10), sr: b.readUInt32LE(p + 12), by: b.readUInt16LE(p + 22) / 8 }; if (id === 'data') { d = b.subarray(p + 8, p + 8 + n); break; } p += 8 + n + (n & 1); }
  const N = Math.floor(d.length / m.by / m.ch); let st = Array.from({ length: m.ch }, (_, c) => { const y = new F(N); for (let i = 0; i < N; i++) { const o = (i * m.ch + c) * m.by; y[i] = m.by === 3 ? d.readIntLE(o, 3) / 8388608 : m.by === 2 ? d.readInt16LE(o) / 32768 : m.f === 3 ? d.readFloatLE(o) : d.readInt32LE(o) / 2147483648; } return y; });
  if (m.sr === 2 * SR) { const T = 31, h = Array.from({ length: 2 * T + 1 }, (_, i) => { const k = i - T; return (k ? Math.sin(Math.PI * k * 0.46) / (Math.PI * k) : 0.46) * (0.54 + 0.46 * Math.cos(Math.PI * k / T)); }); st = each(st, (x) => { const y = new F(x.length >> 1); for (let i = 0; i < y.length; i++) { let s = 0; for (let k = -T; k <= T; k++) s += (x[2 * i + k] || 0) * h[k + T]; y[i] = s; } return y; }); } else if (m.sr !== SR) st = speed(st, m.sr / SR);
  wavCache.set(f, st); return st;
}
const load = async (f) => { if (/wav$/i.test(f)) return wav(f); const r = await decode(fs.readFileSync(f)), ch = r.channelData || Array.from({ length: r.numberOfChannels }, (_, i) => r.getChannelData(i)); return r.sampleRate === SR ? ch.map((c) => F.from(c)) : speed(ch, r.sampleRate / SR); };
const cut = (st, t, len) => { let i = Math.floor((t - 0.03) * SR), m = 0; for (let k = i; k < i + 0.07 * SR; k++) m = Math.max(m, Math.abs(st[0][k])); while (Math.abs(st[0][i]) < m * 0.12) i++; i -= 24; return each(st, (x) => { const y = x.slice(i, i + Math.floor(len * SR)); for (let k = 0; k < 24; k++) y[k] *= k / 24; return y; }); };
const enc = await createOggEncoder(); let total = 0;
function save(name, st, q = 4) { const f = path.join(OUT, name + '.ogg'); fs.mkdirSync(path.dirname(f), { recursive: true }); enc.configure({ channels: st.length, sampleRate: SR, vbrQuality: q }); const a = Buffer.from(enc.encode(st)), b = Buffer.from(enc.finalize()), o = Buffer.concat([a, b]); fs.writeFileSync(f, o); total += o.length; }
const report = (n, st) => console.log(n.padEnd(14), 'peak', peak(st).toFixed(2), '| dB at 0-10 10-50 50-100 100-200 200-400 400-800 ms:', [[0, .01], [.01, .05], [.05, .1], [.1, .2], [.2, .4], [.4, .8]].map(([a, b]) => rms(st, a, b).toFixed(0)).join(' '), '| bands', [[30, 120], [120, 400], [400, 1500], [1500, 5000], [5000, 14000]].map(([a, b]) => rms(each(st, (x) => biquad(biquad(x, 'hp', a), 'lp', b)), 0, 0.15).toFixed(0)).join(' '));

// ───────── guns. Each shot joins two microphones: `body` stands a few metres away and has the weight, `snap` is at the gun and has the crack and the action.
const G = {
  pistol:  { snap: ['Walther PPQ/X_31P', [1.09, 5.24]], body: ['CD/H_16P', [0.61, 4.12]], pb: 1.04, k: 0.72, low: 0, len: 0.9, lv: 0.8 },
  smg:     { snap: ['Carl Gustav M45/G_20P', [0.35, 2.26, 5.27]], body: ['CD/H_16P', [0.61, 4.12]], pb: 1.12, k: 0.62, low: 0, len: 0.8, lv: 0.76 },
  rifle:   { snap: ['AR-15/D_32P', [0.71, 5.65]], body: ['AR-15/D_24P', [0.55, 3.91]], pb: 1, k: 0.92, low: 1.5, len: 1.1, lv: 0.9 },
  lmg:     { snap: ['AK-47/C_28P', [0.61, 3.26, 6.02, 9.16]], body: ['SKS/U_19P', [2.61, 8.02, 12.79]], pb: 0.92, k: 1, low: 1.5, len: 1.1, lv: 0.92 },
  dmr:     { snap: ['SKS/U_14P', [3.58, 6.76, 10.21, 13.29]], body: ['SKS/U_19P', [2.61, 8.02, 12.79]], pb: 1, k: 1.25, low: 1.5, len: 1.4, lv: 0.95 },
  shotgun: { snap: ['Nova/O_21P', [0.43, 3.47]], body: ['Nova/O_17P', [0.69, 3.71]], pb: 0.96, k: 1.4, low: 1.5, len: 1.5, lv: 1 },
  ak:       { snap: ['AK-47/C_34P', [0.74, 5.17, 13.56]], body: ['AK-47/C_31P', [4.41]], pb: 0.97, k: 1, low: 2, len: 1.15, lv: 0.93 },
  bullpup:  { snap: ['AR-15/D_32P', [0.70, 5.64]], body: ['Savage 10 .300 Blackout/T_17P', [0.86, 4.25]], pb: 1.1, k: 0.8, low: 1, len: 1, lv: 0.88 },
  pdw:      { snap: ['PPSh/P_30P', [0.97, 4.38, 8.24]], body: ['PPSh/P_16P', [0.29, 5.25, 9.04]], pb: 1.16, k: 0.55, low: 0, len: 0.75, lv: 0.72 },
  autosg:   { snap: ['Mossberg/N_26P', [0.78, 4.57, 7.94]], body: ['Mossberg/N_30P', [1.69, 4.96]], pb: 1.02, k: 1.15, low: 1.5, len: 1.3, lv: 0.98 },
  heavy:    { snap: ['1911/A_34P', [1.54, 6.65]], body: ['1911/A_42P', [0.94, 5.00]], pb: 0.97, k: 0.85, low: 1.5, len: 1, lv: 0.86 },
  revolver: { snap: ['Smith & Wesson 642/V_22P', [0.67, 5.50]], body: ['Smith & Wesson 642/V_27P', [0.80, 6.21]], pb: 0.84, k: 1.15, low: 2, len: 1.3, lv: 0.95 },
  sniper:  { snap: ['Tikka/W_24P', [0.76, 5.38]], body: ['Tikka/W_29P', [0.58, 5.67]], pb: 0.95, k: 1.9, low: 1.5, len: 2.1, lv: 1 },
};
if (arg.guns) for (const [id, g] of Object.entries(G)) {
  if (arg.only && !arg.only.split(',').includes(id)) continue;
  const src = (k) => wav(path.join(arg.guns, g[k][0] + '.wav'));
  for (let v = 0; v < 3; v++) {
    const s = cut(src('snap'), g.snap[1][v % g.snap[1].length], g.len), b = speed(cut(src('body'), g.body[1][v % g.body[1].length], g.len * 1.2), g.pb * (1 + (v - 1) * 0.012)); let m = mix(g.len, [b, 1], [s, 0.75]);
    m = each(m, (x) => biquad(biquad(biquad(biquad(x, 'hp', 42), 'low', 150, 0.8, g.low), 'bell', 380, 0.9, -1.5), 'high', 1500, 0.7, 6)); const K = g.k;
    m = shape(m, [[0, 0], [0.008, 0], [0.03 * K, -4], [0.07 * K, -9], [0.12 * K, -16], [0.2 * K, -23], [0.38 * K, -30], [0.7 * K, -39], [1.2 * K, -52], [2, -70]], 0.85, 18);
    const lo = each(m, (x) => biquad(biquad(x, 'lp', 170), 'hp', 45)); m = mix(g.len, [m, 1], [soft(norm(lo, 1), 2.2), 0.13 * peak(m)]);      // the weight, made of its own low end
    for (const d of [3.6, 2.6, 1.8]) m = soft(norm(m, 1), d);                      // three gentle stages: dense like a mixed gunshot instead of one thin spike
    m = each(m, (x) => biquad(biquad(x, 'lp', 14000), 'hp', 48)); m = each(m, (x) => x.map((v, i) => v * dB(-11 * Math.min(1, Math.max(0, i / SR - 0.055 * K) / (0.16 * K))))); m = fade(norm(m, 0.93 * g.lv), g.len * 0.35);      // and a quick, clean end
    report(id + v, m); save(`guns/${id}${v}`, m, 4.5);
  }
  let f = speed(cut(src('body'), g.body[1][0], 2), 0.94); f = each(f, (x) => biquad(biquad(biquad(x, 'lp', 2300), 'lp', 4200), 'hp', 70)); f = shape(f, [[0, 0], [0.05, -4], [0.15, -9], [0.4, -17], [0.9, -30], [1.6, -46]], 0.7, 14); const mono = f[0].map((x, i) => (x + f[1][i]) / 2);      // the same gun from across the map
  save(`guns/${id}_far`, fade(norm(soft(norm([mono], 1), 1.5), 0.8), 0.6), 3);
}
// ───────── explosions: slowed-down gunshots stacked on a pressure wave
if (arg.guns && !arg.only) for (const [name, len, k, deep] of [['device', 5, 1, 1], ['frag', 2.4, 2.1, 0.7]]) {
  const a = cut(wav(path.join(arg.guns, 'Tikka/W_29P.wav')), 5.67, 2.6), b = cut(wav(path.join(arg.guns, 'Nova/O_17P.wav')), 0.69, 2.4), c = cut(wav(path.join(arg.guns, 'Mosin Nagant/M_26P.wav')), 6.1, 2.6), low = new F(Math.floor(len * SR)); let p = 0; for (let i = 0; i < low.length; i++) { const t = i / SR * k; p += 2 * Math.PI * (26 + 70 * Math.exp(-t / 0.12)) / SR; low[i] = Math.sin(p) * Math.exp(-t / 0.55) * Math.min(1, t * 400); }
  const roll = [0, 1].map(() => { const n = biquad(noise(len), 'lp', 240); for (let i = 0; i < n.length; i++) { const t = i / SR * k; n[i] *= Math.exp(-t / 1.1) * Math.min(1, t * 9); } return n; });
  let m = mix(len, [speed(a, 0.36 * k ** 0.4), 1], [speed(b, 0.5 * k ** 0.3), 0.9], [speed(c, 0.27 * k ** 0.4), 0.9, 0.012], [b, 0.6], [[low], 0.9 * deep], [norm(roll, 1), 0.5 * deep]); m = shape(m, [[0, 0], [0.08 / k, 0], [0.3 / k, -5], [0.8 / k, -12], [1.8 / k, -22], [3.5 / k, -38], [5 / k, -56]], 0.7, 12);
  m = each(norm(soft(norm(m, 1), 2.6), 0.95), (x) => biquad(biquad(biquad(x, 'high', 700, 0.7, 4), 'lp', 9500), 'hp', 30)); m = norm(m, 0.93); report(name, m); save('guns/' + name, fade(m, len * 0.3), 4);
}

// ───────── footsteps: a boot. Heel and sole on the surface, a low thud, and a little cloth and gear moving with it. Even files are left feet, odd ones right.
if (arg.steps && arg.old) {
  const fant = (n) => load(path.join(arg.steps, `fant/Fantozzi-footsteps/flac/Fantozzi-${n}.flac`)), hael = (n) => load(path.join(arg.steps, `hael/footsteps/${n}.ogg`)), old = (s, i) => load(path.join(arg.old, s, i + '.ogg')), one = (st) => { let i = 0; const m = peak(st); while (Math.abs(st[0][i]) < m * 0.06) i++; return norm([st[0].slice(Math.max(0, i - 60))], 1); }, eq = (st, ...f) => each(st, (x) => f.reduce((y, a) => biquad(y, ...a), x));
  const S = {
    concrete: { of: (i) => fant(`Stone${'LR'[i % 2]}${1 + (i >> 1) % 3}`), eq: [['hp', 130], ['bell', 900, 0.8, 2], ['lp', 5200]], thud: 0.6, add: ['concrete', 0.35], T: 1 },
    tile: { of: (i) => fant(`Stone${'RL'[i % 2]}${1 + ((i >> 1) + 1) % 3}`), eq: [['hp', 240], ['bell', 2300, 1, 4], ['lp', 8000]], thud: 0.35, add: ['tile', 0.45], T: 0.85 },
    gravel: { of: (i) => fant(`Sand${'LR'[i % 2]}${1 + (i >> 1) % 3}`), eq: [['hp', 150], ['lp', 8500]], thud: 0.4, add: ['gravel', 0.7], T: 1.25 },
    grass: { of: (i) => fant(`Sand${'LR'[i % 2]}${1 + (i >> 1) % 3}`), eq: [['hp', 200], ['lp', 3800]], thud: 0.4, add: ['grass', 0.35], T: 1.15 },
    metal: { of: (i) => fant(`Stone${'LR'[i % 2]}${1 + (i >> 1) % 3}`), eq: [['hp', 260], ['lp', 6000]], thud: 0.4, add: ['metal', 0.9], T: 1.3 },
    wood: { of: (i) => fant(`Stone${'LR'[i % 2]}${1 + (i >> 1) % 3}`), eq: [['hp', 110], ['bell', 260, 1.2, 6], ['lp', 3000]], thud: 0.85, add: ['wood', 0.5], T: 1.05 },
    carpet: { of: (i) => fant(`Stone${'LR'[i % 2]}${1 + (i >> 1) % 3}`), eq: [['hp', 90], ['lp', 750]], thud: 0.9, add: ['grass', 0.15], T: 0.8 },
  };
  for (const [name, s] of Object.entries(S)) for (let i = 0; i < 8; i++) {
    const a = eq(one(await s.of(i)), ...s.eq), o = eq(one(await old(s.add[0], 1 + i % 7)), ['hp', name === 'metal' ? 200 : 90]), c = eq(one(await hael(i % 2 ? `step_lth${[1, 2, 33, 4][i >> 1]}` : `step_cloth${1 + (i >> 1)}`)), ['hp', 300]), th = new F(Math.floor(0.16 * SR)); let p = 0; const f0 = 88 + rnd() * 14; for (let k = 0; k < th.length; k++) { const t = k / SR; p += 2 * Math.PI * (52 + f0 * Math.exp(-t / 0.018)) / SR; th[k] = Math.sin(p) * Math.exp(-t / 0.036) * Math.min(1, t * 500); }
    let m = mix(0.42, [norm(a, 1), 1], [[th], s.thud], [norm(o, 1), s.add[1], 0.004], [norm(c, 1), 0.16, 0.05 + rnd() * 0.03]).slice(0, 1); m = shape(m, [[0, 0], [0.03, -1], [0.07 * s.T, -8], [0.13 * s.T, -13], [0.2 * s.T, -22], [0.32 * s.T, -40], [0.5, -60]], 0.65, 8); m = soft(norm(m, 1), 1.3);
    const lv = rms(m, 0, 0.12); m = fade(gain(m, Math.min(dB(-17 - lv), 0.95 / peak(m))), 0.12); if (!i) report(name, m); save(`steps/${name}${i}`, m, 3);
  }
}

// ───────── announcer: generated speech, brought forward like a voice over a radio net in a hall
if (arg.voice) for (const k of ['atk', 'def', 'alpha', 'bravo', 'draw', 'plant', 'defuse', 'victory', 'defeat', 'last', 'swap', 'ten', 'arena']) {
  if (arg.only && !arg.only.split(',').includes(k)) continue;
  let m = speed(await load(path.join(arg.voice, `am_fenrir_${k}.wav`)), 0.965).slice(0, 1); let a = 0, b = m[0].length; while (Math.abs(m[0][a]) < 0.015) a++; while (Math.abs(m[0][b - 1]) < 0.01) b--; m = [m[0].slice(Math.max(0, a - 300), b + 1500)];
  m = each(m, (x) => biquad(biquad(biquad(biquad(x, 'hp', 150), 'low', 220, 0.8, 3), 'bell', 2900, 0.9, 5), 'lp', 8200)); let e = 0; m = norm(m, 1); m = each(m, (x) => x.map((v) => { const q = Math.abs(v); e += (q - e) * (q > e ? 0.02 : 0.0006); return v * Math.min(4, 0.5 / Math.max(0.06, e)) ** 0.55; })); m = soft(norm(m, 1), 1.7); m = verb(m, 0.9, 0.17, 4200, 0.02);
  m = fade(gain(m, Math.min(dB(-17 - rms(m, 0, b / SR - a / SR)), 0.93 / peak(m))), 0.3); console.log(k.padEnd(8), (m[0].length / SR).toFixed(2) + 's', 'level', rms(m, 0.05, 0.9).toFixed(1), 'peak', peak(m).toFixed(2)); save('voice/' + k, m, 4);
}

// ───────── music cues: low brass and strings over drums, written here
if ('music' in arg) {
  const hz = (n) => 440 * 2 ** ((n - 69) / 12), brass = (notes, len, g, bright = 1, att = 0.03) => [0, 1].map((c) => { const y = new F(Math.floor(len * SR)); for (const n of notes) for (let v = 0; v < 5; v++) { let p = rnd(); const f = hz(n) * (1 + (v - 2) * 0.0024 + (c ? 0.0008 : -0.0008)); for (let i = 0; i < y.length; i++) { const t = i / SR; p += f * (1 + 0.0012 * Math.sin(t * 31 + v)) / SR; y[i] += ((p % 1) * 2 - 1) * Math.min(1, t / att) * Math.exp(-t / (len * 0.42)); } } const a = biquad(y, 'lp', 700 * bright), b = biquad(biquad(y, 'lp', 2600 * bright), 'hp', 500); return a.map((v, i) => (v + b[i] * 0.55 * Math.exp(-i / SR / 0.35)) * g / notes.length / 3); });
  const drum = (g, f = 52, d = 0.4) => { const n = biquad(noise(0.5), 'lp', 900), y = new F(Math.floor(1.2 * SR)); let p = 0; for (let i = 0; i < y.length; i++) { const t = i / SR; p += 2 * Math.PI * (f + 90 * Math.exp(-t / 0.03)) / SR; y[i] = (Math.sin(p) * Math.exp(-t / d) + (n[i] || 0) * Math.exp(-t / 0.05) * 0.8) * g; } return [y]; }, rise = (len, g) => [0, 1].map(() => { const n = biquad(biquad(noise(len), 'hp', 900), 'lp', 5200); return n.map((v, i) => v * g * (i / n.length) ** 3); });
  const cue = (name, len, ...p) => { let m = verb(mix(len, ...p.map(([s, at]) => [s, 1, at])), 1.7, 0.3, 5200, 0.02); m = each(soft(norm(m, 1), 1.5), (x) => biquad(x, 'hp', 34)); m = fade(gain(m, Math.min(dB(-18 - rms(m, 0, 1.5)), 0.9 / peak(m))), 1); console.log(name, (m[0].length / SR).toFixed(1) + 's', 'level', rms(m, 0, 1.5).toFixed(1)); save('music/' + name, m, 3.5); };
  cue('win', 3.2, [drum(1), 0], [brass([38, 45, 50, 53, 57], 0.9, 1), 0], [drum(0.7), 0.42], [brass([41, 48, 53, 57, 60], 0.8, 1.05, 1.1), 0.42], [drum(1), 0.84], [brass([43, 50, 55, 59, 62, 67], 2.3, 1.25, 1.35), 0.84], [brass([31, 38], 2.3, 0.7, 0.8), 0.84]);
  cue('lose', 3.2, [drum(1, 44, 0.6), 0], [brass([38, 45, 50, 53], 1, 1, 0.8, 0.06), 0], [brass([36, 43, 48, 51], 1, 0.95, 0.75, 0.06), 0.55], [drum(0.9, 40, 0.8), 1.1], [brass([34, 41, 46, 49, 53], 2.1, 1.1, 0.7, 0.08), 1.1], [brass([22, 34], 2.1, 0.7, 0.6, 0.08), 1.1]);
  cue('round', 1.8, [rise(0.35, 0.5), 0], [drum(1), 0.35], [brass([38, 45, 50], 1.3, 0.9, 0.8), 0.35], [drum(0.55), 0.62]);
  cue('go', 1.2, [drum(1, 58, 0.25), 0], [brass([50, 57, 62], 0.9, 0.9, 1.4, 0.015), 0]);
  cue('victory', 5, [drum(1), 0], [brass([38, 45, 50, 54, 57], 1.1, 1, 1.1), 0], [drum(0.7), 0.5], [drum(0.7), 0.75], [brass([43, 50, 55, 59, 62], 1.1, 1.05, 1.2), 0.75], [brass([45, 52, 57, 61, 64], 1, 1.1, 1.3), 1.5], [drum(0.8), 1.5], [drum(1), 2.1], [brass([38, 45, 50, 54, 57, 62, 66], 2.9, 1.35, 1.5), 2.1], [brass([26, 38], 2.9, 0.8, 0.8), 2.1]);
  cue('defeat', 4.6, [drum(1, 42, 0.8), 0], [brass([38, 45, 50, 53], 1.5, 1, 0.75, 0.08), 0], [brass([34, 41, 46, 50], 1.5, 1, 0.7, 0.08), 0.95], [brass([33, 40, 45, 49], 1.4, 1, 0.7, 0.08), 1.9], [drum(1, 38, 0.9), 2.7], [brass([26, 38, 45, 50, 53], 1.9, 1.1, 0.6, 0.1), 2.7]);
}
console.log('written', Math.round(total / 1024) + ' KB');
