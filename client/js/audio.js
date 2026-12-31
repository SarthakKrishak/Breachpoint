// Positional audio. Guns, explosions, footsteps, announcer and music are recordings mastered by tools/build_sounds.mjs; small mechanical
// sounds are synthesised. Sound travels at 343 m/s, walls muffle it, and a room or street reverb follows where the listener stands.
import { beats } from './reload.js';
import { WEAPONS } from '/shared/constants.js';

const R = Math.random, C0 = 343, GUNS = Object.keys(WEAPONS), SURF = ['concrete', 'tile', 'gravel', 'grass', 'metal', 'wood', 'carpet'], TAKES = 3, FEET = 8;
const VOICE = ['atk', 'def', 'alpha', 'bravo', 'draw', 'plant', 'defuse', 'victory', 'defeat', 'last', 'swap', 'ten', 'arena'], MUSIC = ['win', 'lose', 'round', 'go', 'victory', 'defeat'];
const level = (v) => v * v * 0.6;                                       // the slider follows hearing: half way sounds half as loud

export class Audio {
  constructor(settings) { this.settings = settings; this.ctx = null; this.L = [0, 0, 0]; this.blocked = null; this.last = {}; this.voices = 0; this.foot = 0; this.spare = []; }
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; const c = this.ctx = new AC({ latencyHint: 'interactive' }), G = (v) => { const g = c.createGain(); g.gain.value = v; return g; };
      this.master = G(level(this.settings.volume)); this.say_ = G(1); this.mus = G(1); this.say_.connect(this.master); this.mus.connect(this.master); this.setVolume(); this.deaf = c.createBiquadFilter(); this.deaf.type = 'lowpass'; this.deaf.frequency.value = 20000; this.deaf.Q.value = 0.3; const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.12; this.bus = G(1); this.bus.connect(this.deaf); this.deaf.connect(this.master); this.master.connect(comp); comp.connect(c.destination);
      const n = c.sampleRate * 2, nb = this.nb = c.createBuffer(1, n, c.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < n; i++) d[i] = R() * 2 - 1;
      const verb = (len, pow, early) => { const N = Math.floor(c.sampleRate * len), b = c.createBuffer(2, N, c.sampleRate); for (let k = 0; k < 2; k++) { const ch = b.getChannelData(k); let lp = 0; for (let i = 0; i < N; i++) { const t = i / N; lp += (R() * 2 - 1 - lp) * (0.85 - 0.6 * t); ch[i] = lp * Math.pow(1 - t, pow) * (i < early * c.sampleRate ? 0.25 : 1); } } const v = c.createConvolver(); v.buffer = b; return v; };
      this.room = verb(0.7, 3.4, 0.006); this.street = verb(1.9, 3, 0.03); this.send = G(1); this.roomG = G(0); this.streetG = G(0.3); this.send.connect(this.room); this.send.connect(this.street); this.room.connect(this.roomG); this.street.connect(this.streetG); this.roomG.connect(this.bus); this.streetG.connect(this.bus);
      const a = c.createBufferSource(); a.buffer = nb; a.loop = true; this.ambF = c.createBiquadFilter(); this.ambF.type = 'lowpass'; this.ambF.frequency.value = 300; this.ambG = G(0); for (const k of ['HRTF', 'equalpower', 'own']) for (let i = 0; i < 10; i++) { const P = (this.pools ||= { own: [], HRTF: [], equalpower: [] })[k], q = this.make(k); q.until = -1; P.push(q); } a.connect(this.ambF); this.ambF.connect(this.ambG); this.ambG.connect(this.master); a.start();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume(); this.loadSamples();
  }
  // Behind the loading screen: the first tone of a kind makes the browser work out its wave table (30 ms and more), and a 3D panner takes most
  // of a millisecond to make. Both are ready before play, and the stock of panners is filled up again by one a frame.
  prime() { if (!this.ctx) return; if (!this.primed) { this.primed = true; for (const t of ['sine', 'triangle', 'square']) this.ctx.createOscillator().type = t; } for (let i = 0; i < 10; i++) this.stock(); }
  stock() { if (this.settings.hrtf !== false && this.spare.length < 10) this.spare.push(this.bare('HRTF')); }
  ok() { return this.ctx && this.ctx.state === 'running'; }
  setVolume() { if (!this.master) return; const s = this.settings; this.master.gain.value = level(s.volume); this.say_.gain.value = level(s.voice) * 1.5; this.mus.gain.value = level(s.music) * 1.9; }
  setAmbience(theme) { this.theme = theme; if (this.ctx) this.ambG.gain.setTargetAtTime(theme ? (theme === 'office' ? 0.018 : 0.03) : 0, this.ctx.currentTime, 0.6); }
  setIndoor(on) { if (!this.ctx || this.indoor === on) return; this.indoor = on; const t = this.ctx.currentTime; this.roomG.gain.setTargetAtTime(on ? 0.42 : 0.06, t, 0.25); this.streetG.gain.setTargetAtTime(on ? 0.07 : 0.32, t, 0.25); this.ambF.frequency.setTargetAtTime(on ? 130 : this.theme === 'desert' ? 620 : this.theme === 'port' ? 480 : 340, t, 0.4); }
  listen(x, y, z, yaw) {
    this.L[0] = x; this.L[1] = y; this.L[2] = z; this.yaw = yaw; if (!this.ctx) return; this.stock(); const l = this.ctx.listener, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (l.positionX) { l.positionX.value = x; l.positionY.value = y; l.positionZ.value = z; l.forwardX.value = fx; l.forwardY.value = 0; l.forwardZ.value = fz; } else { l.setPosition(x, y, z); l.setOrientation(fx, 0, fz, 0, 1, 0); }
  }
  // blast or flashbang nearby: everything goes dull, ears ring
  deafen(s) {
    if (!this.ctx) return; const t = this.ctx.currentTime, f = this.deaf.frequency; f.cancelScheduledValues(t); if (!s) { f.setValueAtTime(20000, t); return; } f.setValueAtTime(420, t); f.setValueAtTime(420, t + s * 0.45); f.exponentialRampToValueAtTime(20000, t + s * 1.5);
    for (const q of [4150, 5230]) { const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.frequency.value = q; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.035 * Math.min(1, s / 1.5), t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + s * 1.4); o.connect(g); g.connect(this.master); o.onended = () => g.disconnect(); o.start(t); o.stop(t + s * 1.4); }
  }

  // ───────── building blocks
  dist(p) { return Math.hypot(p[0] - this.L[0], p[1] - this.L[1], p[2] - this.L[2]); }
  // Chains of nodes are built once and reused, but never while something still plays through them: moving one would move that sound too.
  // Every sound pushes 'until' to its own end (see busy). When all are taken, the one that ends first gives way.
  chain(k) {
    const P = (this.pools ||= { own: [], HRTF: [], equalpower: [] })[k], now = this.ctx.currentTime; let q = null; for (const x of P) { if (x.until < now) { q = x; break; } if (!q || x.until < q.until) q = x; }
    if (!q || (q.until >= now && P.length < 26)) P.push(q = this.make(k)); q.until = now + 0.1; return q;
  }
  busy(o, end) { if (o.q && end + 0.08 > o.q.until) o.q.until = end + 0.08; }
  bare(k) { const p = this.ctx.createPanner(); p.panningModel = k; p.distanceModel = 'inverse'; p.rolloffFactor = 1.15; return p; }
  panner(k, q) { const p = (k === 'HRTF' && this.spare.pop()) || this.bare(k); q.lp.connect(p); p.connect(q.st); return p; }
  make(k) {
    const c = this.ctx, g = c.createGain(), s = c.createGain(); s.connect(this.send); if (k === 'own') { g.connect(this.bus); g.connect(s); return { g, s }; }
    const lp = c.createBiquadFilter(), st = c.createStereoPanner(), q = { g, s, lp, st }; lp.type = 'lowpass'; lp.Q.value = 0.2; g.channelCount = 1; g.channelCountMode = 'explicit';      // a stereo recording would lean to one side
    g.connect(lp); st.connect(this.bus); st.connect(s); q.p = this.panner(k, q); return q;
  }
  // returns { in: node to play into, t: start time }; pos null = the player's own sound
  out(pos, gain = 1, ref = 4, verb = 0.5) {
    let t = this.ctx.currentTime; if (!pos) { const q = this.chain('own'); q.g.gain.value = gain; q.s.gain.value = verb * 0.7; return { in: q.g, t, q }; }
    const d = this.dist(pos), k = this.settings.hrtf !== false ? 'HRTF' : 'equalpower', q = this.chain(k), wall = this.blocked && d > 1.2 && this.blocked(pos); t += d / C0;
    // A used 3D panner glides from its old direction to the new one over the first 45 ms, exactly the part the ear locates a shot by. A new one starts in the right place.
    if (k === 'HRTF') { q.p.disconnect(); q.lp.disconnect(); q.p = this.panner(k, q); } const p = q.p; p.refDistance = ref;
    // which side (1 = right) and how far behind: a little extra balance makes the side clear on any speakers, and the head dulls what is behind it
    const dx = pos[0] - this.L[0], dz = pos[2] - this.L[2], h = Math.hypot(dx, dz), y = this.yaw || 0, right = h > 0.3 ? (dx * Math.cos(y) - dz * Math.sin(y)) / h : 0, back = h > 0.3 ? Math.max(0, (dx * Math.sin(y) + dz * Math.cos(y)) / h) : 0; q.st.pan.value = k === 'HRTF' ? right * 0.32 : 0; if (p.positionX) { p.positionX.value = pos[0]; p.positionY.value = pos[1]; p.positionZ.value = pos[2]; } else p.setPosition(...pos);
    q.lp.frequency.value = Math.max(800, (wall ? 3400 : 21000) / (1 + d / 45) * (1 - 0.62 * back)); q.g.gain.value = gain * (wall ? 0.62 : 1) * (1 - 0.12 * back); q.s.gain.value = verb; q.until = t + 0.1; return { in: q.g, t, q };
  }
  noise(o, at, dur, freq, q = 1, type = 'bandpass', gain = 1, attack = 0.002, to = 0) { this.busy(o, o.t + at + dur); const c = this.ctx, t = o.t + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.nb; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, t); if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f); f.connect(g); g.connect(o.in); s.onended = () => g.disconnect(); s.start(t, R() * 1.5); s.stop(t + dur + 0.02); }
  tone(o, at, dur, f0, f1, type = 'sine', gain = 0.5, attack = 0.003) { this.busy(o, o.t + at + dur); const c = this.ctx, t = o.t + at, s = c.createOscillator(), g = c.createGain(); s.type = type; s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(Math.max(5, f1), t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(g); g.connect(o.in); s.onended = () => g.disconnect(); s.start(t); s.stop(t + dur + 0.02); }
  gate(k, ms) { const n = performance.now(); if (n - (this.last[k] || 0) < ms) return false; this.last[k] = n; return true; }
  play(buf, o, rate = 1, at = 0) { if (!buf) return; this.busy(o, o.t + at + buf.duration / rate); const s = this.ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate; s.connect(o.in); this.voices++; s.onended = () => this.voices--; s.start(o.t + at); }

  // ───────── recordings
  loadSamples() {
    if (this.S || !this.ctx) return this.ready; const S = this.S = {}, get = async (n) => { try { const r = await fetch(`/assets/sounds/${n}.ogg`); if (r.ok) S[n] = await this.ctx.decodeAudioData(await r.arrayBuffer()); } catch { /* the game plays on without this sound */ } };
    const num = (d, list, n) => list.flatMap((k) => Array.from({ length: n }, (_, i) => `${d}/${k}${i}`)); return this.ready = Promise.all([...num('guns', GUNS, TAKES), ...GUNS.map((g) => `guns/${g}_far`), 'guns/device', 'guns/frag', ...num('steps', SURF, FEET), ...VOICE.map((v) => 'voice/' + v), ...MUSIC.map((m) => 'music/' + m)].map(get));
  }
  gun(id, pos) {
    if (!this.ok() || this.voices > 40) return; this.turn = ((this.turn || 0) + 1 + Math.floor(R() * (TAKES - 1))) % TAKES; const near = this.S[`guns/${id}${this.turn}`], far = this.S[`guns/${id}_far`], rate = 0.985 + R() * 0.03; if (!near) return;
    if (!pos) {                                                         // own gun. In automatic fire every shot takes over from the one before, so the echoes don't pile up
      const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), g = c.createGain(), v = c.createGain(), old = this.shot; if (old) { old.g.gain.setTargetAtTime(0, t, 0.03); old.s.stop(t + 0.2); }
      s.buffer = near; s.playbackRate.value = rate; g.gain.value = 0.5; v.gain.value = this.indoor ? 0.32 : 0.16; s.connect(g); g.connect(this.bus); s.connect(v); v.connect(this.send); s.start(t); const e = this.shot = { s, g }; s.onended = () => { g.disconnect(); v.disconnect(); if (this.shot === e) this.shot = null; }; return;
    }
    const d = this.dist(pos), k = Math.max(0, Math.min(1, (d - 14) / 30)); if (k < 1) this.play(near, this.out(pos, 0.95 * (1 - k * 0.75), 7, 0.4), rate); if (k > 0 && far) this.play(far, this.out(pos, 1.15 * k, 11, 0.3), rate);
    if (id === 'shotgun') this.pump(pos, 0.24); else if (id === 'sniper') this.bolt(pos, 0.32);
  }
  // supersonic crack / subsonic hiss of a bullet going past, before the shot itself is heard
  crack(pos, at, fast) { if (!this.ok() || !this.gate('crack', 28)) return; const o = this.out(pos, 0.34, 1.6, 0.15); o.t = this.ctx.currentTime + Math.min(0.2, at); if (fast) { this.noise(o, 0, 0.035, 4200, 0.5, 'highpass', 1.1, 0.0006); this.noise(o, 0.01, 0.12, 2600, 1.2, 'bandpass', 0.35, 0.002, 900); } else this.noise(o, 0, 0.16, 3200, 2.2, 'bandpass', 0.5, 0.04, 1100); }
  step(pos, surf = 'concrete', gain = 0.6) { if (!this.ok()) return; const k = SURF.includes(surf) ? surf : 'concrete'; this.foot ^= 1; this.play(this.S[`steps/${k}${Math.floor(R() * FEET / 2) * 2 + this.foot}`], this.out(pos, gain * (pos ? 1.1 : 0.45), 3, pos ? 0.35 : 0.12), 0.96 + R() * 0.08); }
  land(pos, surf, air = 0.4) { if (!this.ok()) return; const g = Math.min(1, 0.4 + air * 0.6); this.step(pos, surf, g); this.step(pos, surf, g * 0.8); const o = this.out(pos, g * 0.5, 3, 0.2); this.tone(o, 0, 0.14, 95, 45, 'sine', 0.8); this.noise(o, 0.02, 0.16, 800, 0.6, 'lowpass', 0.3, 0.02); }
  fall(pos, surf) { if (!this.ok()) return; const o = this.out(pos, 0.8, 3, 0.4); this.noise(o, 0.1, 0.25, 420, 0.6, 'lowpass', 0.6, 0.05); this.tone(o, 0.42, 0.16, 100, 45, 'sine', 0.9); this.noise(o, 0.42, 0.14, 700, 0.6, 'lowpass', 0.8); this.noise(o, 0.55, 0.05, 2600, 3, 'bandpass', 0.35); this.noise(o, 0.62, 0.04, 1900, 3, 'bandpass', 0.25); void surf; }

  // ───────── weapon handling
  click(pos, f = 2400, g = 0.45) { if (!this.ok()) return; const o = this.out(pos, g, 1.6, 0.15); this.noise(o, 0, 0.022, f, 3.5, 'bandpass', 1, 0.0008); this.noise(o, 0.012, 0.03, f * 0.55, 2.5, 'bandpass', 0.5); }
  clicks(pos, list, g = 0.5) { if (!this.ok()) return; const o = this.out(pos, g, 1.8, 0.2); for (const [at, f, a = 1, d = 0.035] of list) { this.noise(o, at, d, f, 2.6, 'bandpass', a, 0.001); if (d > 0.03) this.tone(o, at, d * 1.2, f * 0.16, f * 0.1, 'triangle', a * 0.3); this.tone(o, at, 0.05, f * 1.31, f * 1.29, 'sine', a * 0.1, 0.001); this.tone(o, at, 0.034, f * 2.17, f * 2.14, 'sine', a * 0.06, 0.001); } }
  pump(pos, at = 0.2) { this.clicks(pos, [[at, 1500, 0.8, 0.09], [at + 0.08, 2800, 0.7, 0.03], [at + 0.2, 1300, 0.9, 0.09], [at + 0.27, 3200, 0.8, 0.03]], pos ? 0.55 : 0.5); }
  bolt(pos, at = 0.3) { this.clicks(pos, [[at, 3000, 0.7, 0.025], [at + 0.1, 1700, 0.7, 0.08], [at + 0.18, 2500, 0.8, 0.03], [at + 0.42, 1500, 0.8, 0.09], [at + 0.52, 3200, 0.9, 0.03]], 0.5); }
  shell(pos) { this.clicks(pos, [[0, 1400, 0.9, 0.05], [0.04, 2900, 0.6, 0.02]], 0.5); }
  reload(pos, id, d, empty) {
    if (id === 'shotgun') return; const B = beats(id, empty), like = WEAPONS[id].like || id; if (id === 'revolver') { const L = [[d * B.out - 0.05, 1900, 0.8, 0.03]]; for (let i = 0; i < 6; i++) L.push([d * (B.out + 0.08) + i * 0.021 + R() * 0.02, 3200 + R() * 1400, 0.35, 0.03]); L.push([d * B.inn, 1300, 0.9, 0.05], [d * B.inn + 0.05, 2500, 0.7, 0.03], [d * B.tap, 1500, 1.1, 0.045], [d * B.tap + 0.02, 2700, 0.8, 0.025]); this.clicks(pos, L, 0.55); return; } const heavy = id === 'lmg' ? 0.72 : id === 'ak' || id === 'autosg' ? 0.84 : like === 'pistol' ? (id === 'heavy' ? 1.1 : 1.25) : 1, at = (k) => d * k, L = [[at(B.out) - 0.03, 2300 * heavy, 0.6, 0.02], [at(B.out) + 0.01, 1000 * heavy, 0.8, 0.07], [at(B.inn) - 0.09, 1500 * heavy, 0.45, 0.03], [at(B.inn), 850 * heavy, 1.1, 0.07], [at(B.inn) + 0.022, 2500 * heavy, 0.9, 0.025]];
    if (B.tap) L.push([at(B.tap), 620 * heavy, 0.8, 0.05]); if (B.rack && id !== 'sniper') L.push(...(id === 'rifle' || id === 'dmr' || like === 'pistol' ? [] : [[at(B.rack) - 0.09, 1500 * heavy, 0.7, 0.07]]), [at(B.rack), 1900 * heavy, 1.1, 0.05], [at(B.rack) + 0.018, 3100 * heavy, 0.9, 0.025]); if (id === 'lmg') L.push([at(B.inn) - 0.35, 700, 0.6, 0.1]);
    this.clicks(pos, L, 0.55); if (B.rack && id === 'sniper') this.bolt(pos, at(B.rack) + 0.12); if (this.ok()) { const o = this.out(pos, 0.2, 1.5, 0); this.noise(o, d * 0.03, 0.25, 900, 0.5, 'lowpass', 1, 0.08); this.noise(o, at(B.inn) - d * 0.2, 0.3, 1100, 0.5, 'lowpass', 0.8, 0.1); if (empty && !pos && id !== 'lmg' && id !== 'sniper') { this.noise(o, at(B.out) + 0.62, 0.05, 1300, 1.6, 'bandpass', 1.4, 0.001); this.noise(o, at(B.out) + 0.74, 0.04, 1700, 1.6, 'bandpass', 0.7, 0.001); } }      // the empty magazine lands
  }
  draw() { if (!this.ok()) return; const o = this.out(null, 0.3, 1, 0.1); this.noise(o, 0, 0.2, 1000, 0.6, 'lowpass', 0.8, 0.06); this.noise(o, 0.16, 0.03, 2300, 3, 'bandpass', 0.8); this.noise(o, 0.26, 0.025, 1500, 3, 'bandpass', 0.7); }
  ads(on) { if (!this.ok()) return; const o = this.out(null, on ? 0.13 : 0.09, 1, 0); this.noise(o, 0, 0.14, on ? 1000 : 750, 0.5, 'lowpass', 1, 0.04); }
  // kind: 0 the gun, 1 a slash with the knife, 2 a stab
  swing(pos, kind = 0) { if (!this.ok()) return; const o = this.out(pos, kind ? 0.42 : 0.5, 2.5, 0.15), v = 0.92 + Math.random() * 0.16; if (kind === 1) { this.noise(o, 0.03, 0.15, 1100 * v, 1.6, 'bandpass', 0.8, 0.05, 3000 * v); this.noise(o, 0.06, 0.09, 5200, 3, 'bandpass', 0.18, 0.03, 7000); } else if (kind === 2) { this.noise(o, 0, 0.2, 350, 0.8, 'lowpass', 0.5, 0.1); this.noise(o, 0.2, 0.16, 800 * v, 1.3, 'bandpass', 0.95, 0.05, 2200 * v); } else this.noise(o, 0, 0.22, 500, 1.2, 'bandpass', 0.8, 0.08, 1400); }
  blade() { if (!this.ok()) return; const o = this.out(null, 0.26, 1, 0.12); this.noise(o, 0, 0.12, 900, 0.7, 'lowpass', 0.6, 0.04); this.noise(o, 0.07, 0.16, 4200, 4, 'bandpass', 0.7, 0.05, 6800); this.tone(o, 0.2, 0.32, 3450, 3400, 'sine', 0.07); this.tone(o, 0.2, 0.22, 5230, 5180, 'sine', 0.045); }      // out of the sheath
  pin(pos) { this.clicks(pos, [[0, 4200, 0.8, 0.02], [0.05, 5200, 0.6, 0.05]], 0.5); }      // the pin comes out: the fuse is running
  lob(pos) { if (!this.ok()) return; this.clicks(pos, [[0.02, 3600, 0.6, 0.03], [0.07, 2500, 0.3, 0.03]], 0.4); this.noise(this.out(pos, 0.45, 2.5, 0.1), 0, 0.24, 420, 1, 'bandpass', 0.8, 0.09, 1300); }      // the lever flies off as it leaves the hand
  key(pos, n = 0) { if (!this.ok()) return; const o = this.out(pos, 0.3, 2.4, 0.15); this.noise(o, 0, 0.018, 2600, 2.5, 'bandpass', 0.9, 0.0008); this.tone(o, 0.012, 0.075, 1180 + n * 95, 1180 + n * 95, 'square', 0.16); }      // a key on the device

  // ───────── the world being hit
  impact(pos, mat = 'concrete') {
    if (!this.ok() || !this.gate('imp', 18) || this.dist(pos) > 60) return; const o = this.out(pos, 0.75, 3, 0.3), v = 0.8 + R() * 0.4;
    if (/metal|container|car|truck|rack|barrel|reinforced|counter/.test(mat)) { this.noise(o, 0, 0.03, 3600 * v, 1, 'highpass', 0.8, 0.0008); this.tone(o, 0, 0.22, 1150 * v, 1080 * v, 'triangle', 0.5); this.tone(o, 0, 0.3, 2730 * v, 2650 * v, 'sine', 0.25); if (R() < 0.3) this.tone(o, 0.03, 0.4, 3600 * v, 1300, 'sine', 0.12); }
    else if (/glass/.test(mat)) { this.noise(o, 0, 0.25, 5200, 2, 'highpass', 0.7); for (let i = 0; i < 4; i++) this.tone(o, 0.02 + R() * 0.18, 0.08, 3000 + R() * 3500, 2800, 'sine', 0.2); }
    else if (/wood|crate|desk|table|plywood|palm/.test(mat)) { this.tone(o, 0, 0.09, 330 * v, 170, 'triangle', 0.9); this.noise(o, 0, 0.06, 1500 * v, 1, 'bandpass', 0.8, 0.001); }
    else if (/drywall|plaster|carpet|sand|mud/.test(mat)) { this.noise(o, 0, 0.1, 620 * v, 0.6, 'lowpass', 1.1, 0.001); this.noise(o, 0.03, 0.22, 2400, 0.6, 'bandpass', 0.16, 0.02); }
    else { this.noise(o, 0, 0.05, 2300 * v, 0.7, 'bandpass', 1, 0.0008); this.tone(o, 0, 0.05, 420 * v, 190, 'triangle', 0.5); this.noise(o, 0.05, 0.2, 3400, 0.8, 'bandpass', 0.14, 0.02); if (R() < 0.12) this.tone(o, 0.02, 0.45, 2900 * v, 900, 'sine', 0.13); }
  }
  flesh(pos) { if (!this.ok() || !this.gate('flesh', 25)) return; const o = this.out(pos, 0.7, 2.5, 0.15); this.noise(o, 0, 0.07, 520, 0.8, 'lowpass', 1.2, 0.001); this.tone(o, 0, 0.07, 170, 80, 'sine', 0.8); }
  debris(pos, mat, n) { if (!this.ok() || !this.gate('deb', 45)) return; const w = /wood/.test(mat), o = this.out(pos, Math.min(1, 0.35 + n * 0.05), 3.5, 0.3); this.noise(o, 0, w ? 0.12 : 0.2, w ? 1300 : 800, 0.7, w ? 'bandpass' : 'lowpass', 1, 0.002); for (let i = 0; i < Math.min(5, 1 + n / 3); i++) this.noise(o, 0.12 + R() * 0.45, 0.04, 900 + R() * 2200, 1.6, 'bandpass', 0.25 + R() * 0.25); }
  smash(pos) { if (!this.ok()) return; const o = this.out(pos, 0.95, 4, 0.5); this.tone(o, 0, 0.16, 140, 60, 'triangle', 0.9); this.noise(o, 0, 0.18, 1200, 0.6, 'bandpass', 1); for (let i = 0; i < 4; i++) this.noise(o, 0.1 + R() * 0.35, 0.05, 700 + R() * 1800, 1.4, 'bandpass', 0.4); }
  clank(pos) { if (!this.ok()) return; const o = this.out(pos, 0.7, 4, 0.5); this.noise(o, 0, 0.03, 3000, 1, 'highpass', 0.6, 0.001); [[410, 0.5, 0.5], [983, 0.45, 0.35], [1710, 0.3, 0.2]].forEach(([f, d, g]) => this.tone(o, 0, d, f, f * 0.98, 'triangle', g)); }
  clink(pos) { if (!this.ok() || !this.gate('clink', 60)) return; const o = this.out(pos, 0.55, 2.5, 0.35), v = 0.9 + R() * 0.2; this.noise(o, 0, 0.02, 3800, 1, 'highpass', 0.5, 0.0008); this.tone(o, 0, 0.12, 2150 * v, 2100 * v, 'triangle', 0.4); this.tone(o, 0, 0.07, 820 * v, 700, 'triangle', 0.5); }
  boom(pos, big = 1) { if (!this.ok()) return; const o = this.out(pos, 0.8 * Math.min(1.5, 0.6 + big * 0.5), 9 * big + 4, 0.6); this.play(this.S['guns/frag'], o, 1.15 - 0.15 * Math.min(2, big) + R() * 0.05); for (let i = 0; i < 8; i++) this.noise(o, 0.3 + R() * 1.1, 0.05, 600 + R() * 2200, 1.5, 'bandpass', 0.12 + R() * 0.12); }
  // the device: heard everywhere, duller and later with distance
  detonation(pos) { if (!this.ok()) return; const b = this.S['guns/device']; if (!b) return this.boom(pos, 2); const c = this.ctx, d = this.dist(pos), t = c.currentTime + d / C0, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; f.type = 'lowpass'; f.frequency.value = Math.max(900, 20000 / (1 + d / 9)); g.gain.value = 0.95 / (1 + d / 38); s.connect(f); f.connect(g); g.connect(this.master); s.onended = () => g.disconnect(); s.start(t); }
  bang(pos) { if (!this.ok()) return; const o = this.out(pos, 1.6, 10, 1); this.noise(o, 0, 0.05, 3200, 0.4, 'highpass', 1.6, 0.0005); this.noise(o, 0, 0.35, 1500, 0.4, 'lowpass', 1.4, 0.001, 200); this.tone(o, 0, 0.18, 190, 50, 'sine', 1.2); }
  // smoke grenade: a dull pop, then the can empties itself with a hiss
  smokePop(pos) { if (!this.ok()) return; const o = this.out(pos, 0.8, 5, 0.5); this.noise(o, 0, 0.09, 900, 0.7, 'lowpass', 1.3, 0.001, 260); this.tone(o, 0, 0.1, 170, 70, 'sine', 0.8); const h = this.out(pos, 0.5, 3, 0.25); this.noise(h, 0.03, 1.9, 5200, 0.5, 'bandpass', 0.55, 0.05, 3400); this.noise(h, 0.03, 1.4, 1700, 0.8, 'bandpass', 0.3, 0.08, 900); }
  // the fuel catches: glass-less thump, a wave of fire, then crackling for as long as it burns
  ignite(pos) { if (!this.ok()) return; const o = this.out(pos, 1.1, 6, 0.6); this.noise(o, 0, 0.12, 1500, 0.6, 'lowpass', 1.1, 0.001, 300); this.tone(o, 0, 0.3, 120, 42, 'sine', 1); this.noise(o, 0.02, 0.95, 620, 0.5, 'lowpass', 1.5, 0.16, 180); this.noise(o, 0.05, 0.6, 1900, 0.5, 'bandpass', 0.4, 0.2, 700); }
  fizzle(pos) { if (!this.ok()) return; const o = this.out(pos, 0.6, 3, 0.4); this.noise(o, 0, 0.7, 3800, 0.5, 'highpass', 0.6, 0.02); }
  burn(pos, k = 1) { if (!this.ok() || this.dist(pos) > 34) return; const o = this.out(pos, 0.62 * k, 3.5, 0.3); this.noise(o, 0, 1.15, 380, 0.5, 'lowpass', 0.75, 0.45, 300); for (let i = 0; i < 5; i++) this.noise(o, R() * 0.8, 0.012 + R() * 0.02, 1500 + R() * 3800, 2, 'bandpass', 0.35 + R() * 0.7, 0.0008); }
  // buying: a zip of webbing and a click. No money: a short dull tone
  buy(back) { if (!this.ok()) return; const o = this.out(null, 0.32, 1, 0); this.noise(o, 0, 0.09, back ? 1500 : 900, 1.2, 'bandpass', 0.7, 0.02, back ? 800 : 2100); this.noise(o, 0.09, 0.022, 2700, 2.5, 'bandpass', 1, 0.0008); this.tone(o, 0.095, 0.05, 520, 330, 'triangle', 0.4); }
  deny() { if (!this.ok()) return; const o = this.out(null, 0.2, 1, 0); this.tone(o, 0, 0.12, 190, 165, 'triangle', 0.9); }
  beep(pos, f = 1800) { if (!this.ok()) return; const o = this.out(pos, 0.45, 4, 0.4); this.tone(o, 0, 0.07, f, f, 'square', 0.35); }

  // ───────── player feedback, menus
  hit(head) { if (!this.ok()) return; const o = this.out(null, 0.32, 1, 0); if (head) { this.tone(o, 0, 0.16, 2050, 1980, 'triangle', 0.8); this.tone(o, 0, 0.22, 3080, 3000, 'sine', 0.4); } this.noise(o, 0, 0.03, 3300, 2, 'bandpass', 0.9, 0.0008); }
  kill(head) { if (!this.ok()) return; const o = this.out(null, 0.32, 1, 0); this.tone(o, 0.05, 0.12, 620, 600, 'triangle', 0.8); this.tone(o, 0.12, 0.26, head ? 1240 : 930, head ? 1240 : 930, 'triangle', 0.7); }
  hurt() { if (!this.ok() || !this.gate('hurt', 50)) return; const o = this.out(null, 0.55, 1, 0); this.noise(o, 0, 0.14, 380, 0.8, 'lowpass', 1.2); this.tone(o, 0, 0.14, 130, 60, 'sine', 0.8); }
  // announcer and music: one voice line and one cue at a time
  cue(name, bus, slot, at = 0, g = 1) { const b = this.ok() && this.S[name]; if (!b) return; const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(), q = c.createGain(), old = this.last[slot]; if (old) { old.q.gain.setTargetAtTime(0, t, 0.06); try { old.s.stop(t + 0.4); } catch { /* already over */ } } s.buffer = b; q.gain.value = g; s.connect(q); q.connect(bus); s.start(t); const e = this.last[slot] = { s, q, name }; s.onended = () => { q.disconnect(); if (this.last[slot] === e) this.last[slot] = null; }; }
  say(k, at = 0) { this.cue('voice/' + k, this.say_, 'voice', at); }
  music(k, at = 0) { this.cue('music/' + k, this.mus, 'music', at); }
  roundEnd(line, won, before) { if (before) this.say(before); this.music(won ? 'win' : 'lose', before ? 1.5 : 0); if (before) setTimeout(() => this.say(line), 1900); else this.say(line, 0.35); }
  matchEnd(won) { this.music(won ? 'victory' : 'defeat'); this.say(won ? 'victory' : 'defeat', 0.5); }
  ui(k = 'click') { if (!this.ok()) return; if (k === 'round' || k === 'go') return this.music(k); if (k === 'over' && !this.gate('over', 40)) return; const o = this.out(null, k === 'over' ? 0.05 : 0.16, 1, 0); this.noise(o, 0, 0.018, k === 'over' ? 3400 : 1900, 2.2, 'bandpass', 1, 0.001); if (k !== 'over') this.tone(o, 0, 0.035, 420, 260, 'sine', 0.5); }
}
