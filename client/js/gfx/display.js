// The small display on the device: digits drawn on a canvas, only when the text changes.
import * as THREE from 'three';
export class Display {
  constructor() { const c = this.c = document.createElement('canvas'); c.width = 192; c.height = 58; this.q = c.getContext('2d'); this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.generateMipmaps = false; this.tex.minFilter = THREE.LinearFilter; this.set(''); }
  set(text, color = '#ff5a36') {
    const k = text + color; if (this.k === k) return; this.k = k; const q = this.q, W = 192, H = 58; q.fillStyle = '#120504'; q.fillRect(0, 0, W, H); q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = '700 46px "Consolas", "Courier New", monospace';
    const s = text.padStart(6, ' '), n = s.length; for (let i = 0; i < n; i++) { const x = W / 2 + (i - (n - 1) / 2) * 29; q.globalAlpha = 0.1; q.fillStyle = color; q.fillText('8', x, H / 2 + 3); q.globalAlpha = 1; q.shadowColor = color; q.shadowBlur = 7; q.fillText(s[i], x, H / 2 + 3); q.shadowBlur = 0; } this.tex.needsUpdate = true;
  }
}
export const CODE = [4, 1, 8, 6, 2, 9];
export const typed = (p) => Math.min(CODE.length, Math.floor(Math.max(0, p - 0.14) / 0.1));       // digits entered at plant progress p
export const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
