// Frame pipeline: HDR multisampled scene → small bloom chain → one composite pass to the screen.
// The scene is drawn into a sub-rectangle of a fixed buffer, so the resolution can follow the GPU load
// from frame to frame without reallocating anything.
import * as THREE from 'three';

const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const pass = (fs, uniforms) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: 'varying vec2 vUv;\n' + fs, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, depthBuffer: false, resolveDepthBuffer: false, generateMipmaps: false, ...o });      // nobody reads the depth, and resolving it is slow on Windows

export class Pipeline {
  constructor(gl) {
    this.gl = gl; this.scale = 1; this.auto = true; this.target = 60; this.goal = 0; this.hz = 60; this.lite = 0; this.short = 0; this.mean = 0; this.n = 0; this.w = this.h = 1; this.samples = 4; this.bloom = true;
    this.tri = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)).setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2))); this.tri.frustumCulled = false;
    this.qs = new THREE.Scene(); this.qs.add(this.tri); this.qs.matrixWorldAutoUpdate = false; this.cam = new THREE.Camera();
    this.down = pass(`uniform sampler2D tex; uniform vec2 px, sc, mx; uniform float th; void main() { vec2 u = vUv * sc; vec3 s = vec3(0.); float W = 0.; for (int i = 0; i < 4; i++) { vec2 o = vec2(i & 1, i >> 1) * 2. - 1.; vec3 c = min(texture(tex, min(u + o * px, mx)).rgb, vec3(24.)); float w = 1. / (1. + max(c.r, max(c.g, c.b)) * .25); s += c * w; W += w; } gl_FragColor = vec4(s / W, 1.); }`, { tex: { value: null }, px: { value: new THREE.Vector2() }, sc: { value: new THREE.Vector2(1, 1) }, mx: { value: new THREE.Vector2(1, 1) }, th: { value: 0 } });
    this.blur = pass(`uniform sampler2D tex; uniform vec2 px; void main() { vec3 s = texture(tex, vUv).rgb * .227; s += (texture(tex, vUv + px * 1.385).rgb + texture(tex, vUv - px * 1.385).rgb) * .316; s += (texture(tex, vUv + px * 3.231).rgb + texture(tex, vUv - px * 3.231).rgb) * .0703; gl_FragColor = vec4(s, 1.); }`, { tex: { value: null }, px: { value: new THREE.Vector2() } });
    this.u = { tex: { value: null }, b0: { value: null }, b1: { value: null }, b2: { value: null }, sc: { value: new THREE.Vector2(1, 1) }, mx: { value: new THREE.Vector2(1, 1) }, px: { value: new THREE.Vector2() }, asp: { value: 1 }, exposure: { value: 1 }, bloom: { value: 0.06 }, sharp: { value: 0.35 }, scope: { value: new THREE.Vector4() }, hurt: { value: 0 }, flash: { value: 0 }, dead: { value: 0 }, seed: { value: 0 }, grade: { value: new THREE.Vector3(1, 1, 1) } };
    this.comp = pass(`uniform sampler2D tex, b0, b1, b2; uniform vec2 sc, mx, px; uniform float asp, exposure, bloom, sharp, hurt, flash, dead, seed; uniform vec4 scope; uniform vec3 grade;
vec3 S(vec2 u) { return texture(tex, clamp(u * sc, px * .5, mx)).rgb; }
vec3 aces(vec3 v) { v = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * v; vec3 a = v * (v + .0245786) - .000090537, b = v * (.983729 * v + .432951) + .238081; return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * (a / b), 0., 1.); }
void main() {
  vec2 o = px / sc; vec3 c = S(vUv), l = b1v(vUv);
  if (sharp > 0.) { vec3 n = S(vUv + vec2(0., o.y)), s = S(vUv - vec2(0., o.y)), e = S(vUv + vec2(o.x, 0.)), w = S(vUv - vec2(o.x, 0.)); vec3 lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w))); c = clamp(c + (c - (n + s + e + w) * .25) * sharp, lo, hi); }
  if (scope.w > 0.) { vec2 d = (vUv - scope.xy) * vec2(asp, 1.) * 2.; float r = length(d), k = smoothstep(scope.z * 1.12, scope.z * 1.6, r) * scope.w; c = mix(c, texture(b0, vUv).rgb, min(1., k * 1.6)) * (1. - k * .45); }
  c += l * bloom; c *= exposure * grade; c = aces(c);
  vec2 q = vUv - .5; float v = dot(q, q); c *= 1. - v * .42;
  float g = dot(c, vec3(.3, .59, .11)); c = mix(c, vec3(g) * vec3(.9, .95, 1.), dead * .8);
  c = mix(c, vec3(.42, .0, .0), hurt * smoothstep(.08, .5, v) * .85); c = mix(c, vec3(1.), flash);
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
  gl_FragColor = vec4(c + (fract(sin(dot(gl_FragCoord.xy + seed, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 200., 1.);
}`.replace('void main', 'vec3 b1v(vec2 u) { return texture(b0, u).rgb * .5 + texture(b1, u).rgb * .3 + texture(b2, u).rgb * .3; }\nvoid main'), this.u);
    const c = gl.getContext(); this.ext = c.getExtension('EXT_disjoint_timer_query_webgl2'); this.q = []; this.gpu = 0; this.work = 0; this.hold = 0; this.skip = 0; this.full = 0;
  }

  setup(w, h, o) {                                                     // called on resize / quality change only
    this.asked = [w, h, o]; Object.assign(this, o); if (this.lite) this.samples = 0; if (this.lite > 1) { this.bloom = false; this.u.bloom.value = 0; } w = Math.max(2, Math.round(w * this.max)); h = Math.max(2, Math.round(h * this.max));
    if (this.hdr && this.w === w && this.h === h && this.hdr.samples === this.samples) return;
    this.w = w; this.h = h; for (const t of [this.hdr, ...(this.b || []), ...(this.t || [])]) t?.dispose();
    this.hdr = rt(w, h, { depthBuffer: true, samples: this.samples }); this.b = [4, 8, 16].map((d) => rt(Math.ceil(w / d), Math.ceil(h / d))); this.t = this.b.map((r) => rt(r.width, r.height));
    this.u.tex.value = this.hdr.texture; this.b.forEach((r, i) => { this.u['b' + i].value = r.texture; }); this.u.px.value.set(1 / w, 1 / h); this.u.asp.value = w / h; this.scale = Math.min(1, this.scale);
  }
  draw(mat, target) { this.tri.material = mat; this.gl.setRenderTarget(target); this.gl.render(this.qs, this.cam); }

  begin() {
    const c = this.gl.getContext(), e = this.ext;
    if (e && this.q.length < 4) { this.cur = c.createQuery(); this.cur.scale = this.scale; c.beginQuery(e.TIME_ELAPSED_EXT, this.cur); }
  }
  end() { if (this.cur) { this.gl.getContext().endQuery(this.ext.TIME_ELAPSED_EXT); this.q.push(this.cur); this.cur = null; } }

  // Pick the resolution for the next frame. Every measurement is turned into "cost at full resolution", so a
  // heavier view lowers the resolution within a frame or two, and it climbs back slowly.
  adapt(frameMs) {
    const c = this.gl.getContext(), take = (ms, sc) => { this.gpu = ms; const f = ms / (0.25 + 0.75 * sc * sc); if (f > 400) return; this.full = !this.full ? f : this.full + (f - this.full) * (f > this.full ? 0.5 : 0.05); this.mean = this.mean ? this.mean + (f - this.mean) * 0.02 : f; };
    while (this.q.length) { const q = this.q[0]; if (!c.getQueryParameter(q, c.QUERY_RESULT_AVAILABLE)) break; if (!c.getParameter(this.ext.GPU_DISJOINT_EXT) && !this.skip) take(c.getQueryParameter(q, c.QUERY_RESULT) / 1e6, q.scale); c.deleteQuery(q); this.q.shift(); } if (this.skip) this.skip--;
    if (!this.auto) { this.scale = 1; return; } if (!this.ext) return this.watch(frameMs); if (!this.full) return;
    if (this.n++ % 30 === 0) this.pace(); const s = this.fits(this.target, this.full), v = Math.max(this.min, Math.min(1, s));
    if (s < this.min * 0.97) { if (++this.short > 90 && this.lite < 2) { this.lite++; this.short = 0; this.setup(...this.asked); this.skip = 6; this.full = this.mean = 0; return; } } else if (this.short) this.short--;      // too slow even at the lowest resolution: do without smooth edges, then without glow
    if (v < this.scale - 0.015) this.scale = v; else if (v > this.scale + 0.03 && --this.hold < 0) { this.scale = Math.min(v, this.scale + 0.02); this.hold = 8; }
  }
  // Firefox and Safari do not say how long the graphics chip worked, only when the next picture came, and that is never sooner than the display's
  // rhythm. So look at half a second at a time: too many late pictures lower the resolution, a clean stretch raises it a little. A step up that
  // did not work is taken back, and the next try waits twice as long.
  watch(ms) {
    const W = this.win ||= { n: 0, t: 0, late: 0, good: 0, wait: 2, up: 0 }, beat = 1000 / Math.min(this.target, this.hz); if (this.skip) { this.skip--; return; }
    W.n++; W.t += ms; if (ms > beat * 1.35) W.late++; if (W.t < 500 || W.n < 12) return; const bad = W.late / W.n, cpu = this.work > beat * 0.8; W.n = W.t = W.late = 0;
    if (bad > 0.12) {
      W.good = 0; if (W.up) { this.scale = W.up; W.up = 0; W.wait = Math.min(40, W.wait * 2); return; }
      const low = cpu ? Math.max(this.min, 0.7) : this.min, rates = [this.hz, this.hz / 2, this.hz / 3].filter((r) => r > 58), next = !this.goal && rates.find((r) => r < this.target - 1);      // the processor is what is late: a coarser picture would not help much
      if (this.scale < 0.82 && next) { this.target = next; this.short = 0; return; } if (this.scale > low + 0.01) { this.scale = Math.max(low, this.scale * (bad > 0.5 ? 0.84 : 0.93)); return; }
      if (!cpu && ++this.short > 3 && this.lite < 2) { this.lite++; this.short = 0; this.setup(...this.asked); this.skip = 6; }
    } else if (bad < 0.04) { this.short = 0; if (W.up && W.good > 2) { W.up = 0; W.wait = Math.max(2, W.wait / 2); } if (++W.good >= W.wait && this.scale < 1) { W.up = this.scale; W.good = 0; this.scale = Math.min(1, this.scale + 0.04); } }
  }
  // the resolution at which a picture of this cost is ready in time for so many a second
  fits(rate, cost) { return Math.sqrt(Math.max(0, (1000 / rate * 0.74 / cost - 0.25) / 0.75)); }
  // How many pictures a second to aim for: the player's choice, or as many as the display shows. If the graphics chip cannot do that in a
  // sharp picture, every second (or third) refresh, because an even rhythm looks smoother than a higher rate that stumbles.
  pace() {
    if (this.goal) { this.target = this.goal; return; } const L = [this.hz, this.hz / 2, this.hz / 3].filter((r, i) => !i || r > 58); this.target = (this.mean && L.find((r) => this.fits(r, this.mean) > (r > this.target ? 0.92 : 0.8))) || (this.mean ? L[L.length - 1] : this.hz);
  }
  region() { const w = Math.round(this.w * this.scale / 8) * 8 || 8, h = Math.max(8, Math.round(this.h * Math.min(1, w / this.w))), W = Math.min(this.w, w), H = Math.min(this.h, h); this.hdr.viewport.set(0, 0, W, H); this.u.sc.value.set(W / this.w, H / this.h); this.u.mx.value.set((W - 0.5) / this.w, (H - 0.5) / this.h); return this.hdr; }

  finish() {
    if (this.bloom || this.u.scope.value.w > 0) {
      const d = this.down.uniforms, b = this.blur.uniforms;
      for (let i = 0; i < (this.bloom ? 3 : 1); i++) {
        const src = i ? this.b[i - 1] : this.hdr; d.tex.value = src.texture; d.px.value.set(1 / src.width, 1 / src.height); if (i) { d.sc.value.set(1, 1); d.mx.value.set(1, 1); } else { d.sc.value.copy(this.u.sc.value); d.mx.value.copy(this.u.mx.value); }
        this.draw(this.down, this.b[i]); b.tex.value = this.b[i].texture; b.px.value.set(1 / this.b[i].width, 0); this.draw(this.blur, this.t[i]); b.tex.value = this.t[i].texture; b.px.value.set(0, 1 / this.b[i].height); this.draw(this.blur, this.b[i]);
      }
    }
    this.u.seed.value = Math.random() * 100; this.draw(this.comp, null);
  }
}
