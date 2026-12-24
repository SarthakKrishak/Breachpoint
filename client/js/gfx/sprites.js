// Small canvas-made textures: decal atlas, reticles, painted letters, name tags.
import * as THREE from 'three';

const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const cache = new Map(), cached = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k); };
const rng = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
const tex = (c, o = {}) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return Object.assign(t, o); };

// 4×2 cells: masonry hole, drywall hole, wood hole, metal hole, blood, scorch, glass, spare
export const DECALS = { stone: 0, drywall: 1, wood: 2, metal: 3, blood: 4, scorch: 5, sand: 6 };
export function decalAtlas() {
  return cached('decals', () => {
    const S = 256, [c, x] = canvas(S * 4, S * 2);
    const blob = (r, a, b, R, n, col) => { x.fillStyle = col; x.beginPath(); for (let i = 0; i <= n; i++) { const t = i / n * Math.PI * 2, q = R * (a + r() * b); x.lineTo(Math.cos(t) * q, Math.sin(t) * q); } x.fill(); };
    const cell = (k, f) => { x.save(); x.beginPath(); x.rect((k % 4) * S, (k >> 2) * S, S, S); x.clip(); x.translate((k % 4 + 0.5) * S, ((k >> 2) + 0.5) * S); f(rng(77 + k * 31)); x.restore(); };
    const glow = (R, stops) => { const g = x.createRadialGradient(0, 0, 0, 0, 0, R); stops.forEach(([p, s]) => g.addColorStop(p, s)); x.fillStyle = g; x.fillRect(-S / 2, -S / 2, S, S); };
    const crack = (r, n, a, b, col, w) => { x.strokeStyle = col; for (let i = 0; i < n; i++) { let t = r() * 6.3, q = a; x.lineWidth = w * (0.5 + r()); x.beginPath(); x.moveTo(Math.cos(t) * q, Math.sin(t) * q); while (q < b * (0.6 + r() * 0.5)) { q += 9; t += (r() - 0.5) * 0.35; x.lineTo(Math.cos(t) * q, Math.sin(t) * q); } x.stroke(); } };
    cell(0, (r) => { glow(118, [[0, 'rgba(60,56,50,.5)'], [0.5, 'rgba(90,86,78,.25)'], [1, 'rgba(90,86,78,0)']]); blob(r, 0.75, 0.3, 66, 18, 'rgba(176,170,158,.9)'); blob(r, 0.7, 0.4, 42, 14, 'rgba(120,113,102,1)'); blob(r, 0.8, 0.25, 21, 12, '#0b0a09'); crack(r, 5, 50, 105, 'rgba(40,36,32,.55)', 2); });
    cell(1, (r) => { glow(95, [[0, 'rgba(120,118,112,.45)'], [1, 'rgba(120,118,112,0)']]); blob(r, 0.7, 0.45, 50, 22, 'rgba(246,243,236,.95)'); blob(r, 0.75, 0.35, 34, 16, 'rgba(176,160,136,1)'); blob(r, 0.8, 0.3, 24, 12, '#0a0908'); crack(r, 6, 40, 90, 'rgba(110,105,96,.5)', 1.6); });
    cell(2, (r) => { x.scale(0.7, 1.35); blob(r, 0.55, 0.6, 46, 26, 'rgba(222,186,132,.95)'); x.scale(1.4, 0.75); blob(r, 0.8, 0.3, 24, 12, '#0c0805'); x.strokeStyle = 'rgba(70,44,22,.6)'; for (let i = 0; i < 9; i++) { x.lineWidth = 1 + r() * 2; const X = (r() - 0.5) * 40; x.beginPath(); x.moveTo(X, -20 - r() * 70); x.lineTo(X + (r() - 0.5) * 6, 20 + r() * 70); x.stroke(); } });
    cell(3, (r) => { glow(72, [[0, 'rgba(20,20,22,.9)'], [0.55, 'rgba(40,40,42,.5)'], [1, 'rgba(40,40,42,0)']]); blob(r, 0.92, 0.14, 40, 20, 'rgba(206,208,212,1)'); blob(r, 0.92, 0.12, 30, 16, 'rgba(120,122,126,1)'); blob(r, 0.92, 0.1, 21, 14, '#070708'); });
    cell(4, (r) => { for (let i = 0; i < 46; i++) { const t = r() * 6.3, q = r() ** 1.6 * 112, R = 26 * (1 - q / 130) * (0.35 + r()); x.save(); x.translate(Math.cos(t) * q, Math.sin(t) * q); x.rotate(t); x.scale(1 + r() * 1.1, 1); blob(r, 0.85, 0.25, Math.max(1.6, R), 10, `rgba(${70 + r() * 28 | 0},5,6,.88)`); x.restore(); } });
    cell(5, (r) => { glow(128, [[0, 'rgba(8,7,6,.95)'], [0.45, 'rgba(14,12,10,.8)'], [0.8, 'rgba(22,18,15,.3)'], [1, 'rgba(22,18,15,0)']]); crack(r, 40, 40, 118, 'rgba(8,7,6,.35)', 9); });
    cell(6, (r) => { glow(90, [[0, 'rgba(40,28,16,.85)'], [0.35, 'rgba(70,52,32,.5)'], [1, 'rgba(90,70,44,0)']]); blob(r, 0.7, 0.5, 22, 14, 'rgba(26,18,10,.9)'); });
    cell(7, () => glow(120, [[0, 'rgba(0,0,0,.62)'], [0.5, 'rgba(0,0,0,.36)'], [1, 'rgba(0,0,0,0)']]));   // soft contact shadow
    return tex(c);
  });
}

// Reticles are square, centred on the point of impact. Magnified ones span the whole lens.
export function reticleTexture(name) {
  return cached('ret_' + name, () => {
    const S = 1024, m = S / 2, [c, x] = canvas(S), RED = '#ff2d1c', K = 'rgba(4,4,5,.96)';
    const line = (a, b, p, q, w, col = K) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.moveTo(a, b); x.lineTo(p, q); x.stroke(); };
    const dot = (a, b, r, col = K) => { x.fillStyle = col; x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); }, ring = (r, w, col, s = 0, e = 7) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.arc(m, m, r, s, e); x.stroke(); };
    const glow = (f) => { x.save(); x.shadowColor = 'rgba(255,40,20,.85)'; x.shadowBlur = 16; f(); x.restore(); };
    if (name === 'holo') glow(() => { ring(330, 24, RED); dot(m, m, 26, RED); for (const a of [0, 1, 2, 3]) { const t = a * Math.PI / 2; line(m + Math.cos(t) * 330, m + Math.sin(t) * 330, m + Math.cos(t) * 420, m + Math.sin(t) * 420, 24, RED); } });
    else if (name === 'dot') { const g = x.createRadialGradient(m, m, 0, m, m, 260); g.addColorStop(0, '#fff0ea'); g.addColorStop(0.35, '#ff4a34'); g.addColorStop(0.6, 'rgba(255,40,24,.75)'); g.addColorStop(1, 'rgba(255,20,10,0)'); x.fillStyle = g; x.fillRect(0, 0, S, S); }
    else if (name === 'reflex') glow(() => { x.fillStyle = RED; x.beginPath(); x.moveTo(m, m); for (const [a, b] of [[-190, 190], [-128, 190], [0, 66], [128, 190], [190, 190]]) x.lineTo(m + a, m + b); x.closePath(); x.fill(); });
    else if (name === 'dotring') glow(() => { dot(m, m, 11, RED); for (let k = 0; k < 4; k++) ring(150, 7, RED, k * Math.PI / 2 + 0.3, (k + 1) * Math.PI / 2 - 0.3); });
    else if (name === 'cross') { line(0, m, m - 70, m, 5); line(m + 70, m, S, m, 5); line(m, m + 70, m, S, 5); line(m - 70, m, m - 16, m, 2.4); line(m + 16, m, m + 70, m, 2.4); line(m, m + 16, m, m + 70, 2.4); glow(() => dot(m, m, 8, RED)); }
    else if (name === 'chevron') { line(m, m + 58, m, S - 90, 4); for (let k = 1; k <= 5; k++) line(m - 58 + k * 8, m + 58 + k * 62, m + 58 - k * 8, m + 58 + k * 62, 4); line(60, m, m - 210, m, 4); line(m + 210, m, S - 60, m, 4); glow(() => { x.fillStyle = RED; x.beginPath(); x.moveTo(m, m); for (const [a, b] of [[-36, 58], [-22, 58], [0, 24], [22, 58], [36, 58]]) x.lineTo(m + a, m + b); x.closePath(); x.fill(); }); }
    else if (name === 'dmr') { line(0, m, 250, m, 15); line(S - 250, m, S, m, 15); line(m, S - 250, m, S, 15); line(250, m, m - 20, m, 3); line(m + 20, m, S - 250, m, 3); line(m, m + 20, m, S - 250, 3); line(m, 120, m, m - 20, 3); for (let k = 1; k <= 4; k++) { const o = k * 44, w = k % 2 ? 9 : 16; line(m - w, m + o, m + w, m + o, 3); line(m + o, m - w, m + o, m + w, 3); line(m - o, m - w, m - o, m + w, 3); } glow(() => dot(m, m, 7, RED)); }
    else { line(0, m, 210, m, 13); line(S - 210, m, S, m, 13); line(m, S - 210, m, S, 13); line(210, m, m - 9, m, 2); line(m + 9, m, S - 210, m, 2); line(m, 90, m, m - 9, 2); line(m, m + 9, m, S - 210, 2); for (let k = -7; k <= 7; k++) if (k) { const w = k % 2 ? 7 : 13; line(m + k * 40, m - w, m + k * 40, m + w, 2.4); line(m - w, m + k * 40, m + w, m + k * 40, 2.4); } glow(() => dot(m, m, 4, RED)); }
    return tex(c, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  });
}

export function letterTexture(ch) {
  return cached('letter_' + ch, () => {
    const [c, x] = canvas(512), r = rng(5 + ch.charCodeAt(0)); x.strokeStyle = x.fillStyle = '#ffb45c'; x.lineWidth = 22; x.beginPath(); x.arc(256, 256, 222, 0, 7); x.stroke();
    x.font = '800 340px Bahnschrift, Segoe UI, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(ch, 256, 278); x.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 900; i++) { x.globalAlpha = r() * 0.8; x.beginPath(); x.arc(r() * 512, r() * 512, 1 + r() * 5, 0, 7); x.fill(); } return tex(c);
  });
}

export function labelSprite(text, color, h = 0.16, box = false) {
  const [c, x] = canvas(512, 96); x.font = '600 52px Bahnschrift, Segoe UI, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  if (box) { const w = x.measureText(text).width + 40; x.fillStyle = 'rgba(8,10,14,.6)'; x.fillRect(256 - w / 2, 10, w, 76); }
  x.lineWidth = 9; x.strokeStyle = 'rgba(0,0,0,.6)'; x.lineJoin = 'round'; if (!box) x.strokeText(text, 256, 50); x.fillStyle = color; x.fillText(text, 256, 50);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex(c), transparent: true, depthWrite: false, depthTest: box, toneMapped: false })); s.scale.set(h * 512 / 96, h, 1); s.renderOrder = 20; return s;
}
