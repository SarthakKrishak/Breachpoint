// Renderer: owns the scene, cameras and frame loop pieces. See gfx/ for the parts.
import * as THREE from 'three';
import { G, LIGHT_GLSL, worldU, loadSurfaces, loadEnv, loadVolume, applyLook, lightAt, bitmap, setMacro, setRelief, gunMat } from './gfx/core.js';
import { LOOK } from './gfx/surfaces.js';
import { buildMap, mapSurfaces, skyMesh } from './gfx/scene.js';
import { Walls } from './gfx/walls.js';
import { Fx } from './gfx/fx.js';
import { DECALS, labelSprite } from './gfx/sprites.js';
import { Pipeline } from './gfx/pipeline.js';
import { Viewmodel } from './gfx/viewmodel.js';
import { Clouds, noise3 } from './gfx/clouds.js';
import { Operator, loadSoldier } from './gfx/soldier.js';
import { loadHands } from './gfx/hands.js';
import { WEAPONS, ITEMS, NADE_IDS, opticFor } from '/shared/constants.js';
import { MAT, addBox, addCyl, mergeModel, gunMesh, worldMesh } from './gfx/guns.js';
import { ARC } from './arc.js';
import { SKINS } from '/shared/skins.js';
import { Display, mmss } from './gfx/display.js';

const QUALITY = {
  low: { px: 0.8, min: 0.45, aa: 0, tex: 256, aniso: 2, shadow: 2048, dyn: 512, bloom: false, macro: false, relief: false, fx: 0.6, scope: 448, sharp: 0.45, near: 7 },
  medium: { px: 1, min: 0.5, aa: 2, tex: 512, aniso: 2, shadow: 2048, dyn: 1024, bloom: true, macro: true, fx: 0.85, scope: 640, sharp: 0.3, near: 10 },
  high: { px: 1.5, min: 0.65, aa: 4, tex: 1024, aniso: 8, shadow: 4096, dyn: 1024, bloom: true, macro: true, fx: 1, scope: 896, sharp: 0.2, near: 18 },
};
const ownProp = (im) => { im.geometry.boundingSphere || im.geometry.computeBoundingSphere(); const lo = im.userData.lo || null; for (const m of [im, lo]) m?.instanceMatrix.setUsage(THREE.DynamicDrawUsage); const all = im.instanceMatrix.array.slice(), order = () => Array.from({ length: im.count }, (_, i) => i); return { im, lo, all, now: order(), nowLo: order(), balls: Array.from({ length: im.count }, (_, i) => im.geometry.boundingSphere.clone().applyMatrix4(new THREE.Matrix4().fromArray(all, i * 16))) }; };
const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m4 = new THREE.Matrix4(), N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const DUST = { drywall: 0xe6e2d8, plaster: 0xe0c49c, plywood: 0xb08a58, wood: 0x8a6238, sand: 0xc9a878, mud: 0xb8925f, sandstone: 0xd4b088, sandstone_dark: 0xb89468, brick: 0x9a6a58, brick_dark: 0x7a5a4c, concrete: 0xa8a49c, concrete_wall: 0xc8c4bc, asphalt: 0x6a6a6a, dock: 0x9c9c98, carpet: 0x5a6472, crate: 0xb08a58 };
const METAL = /metal|container|car|truck|rack|barrel|roof$|reinforced|glass|counter|shed|hull|crane/, WOOD = /wood|crate|desk|table|palm|plywood/;
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

export class Renderer {
  constructor(canvas, settings) {
    this.settings = settings; this.canvas = canvas;
    const gl = this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    gl.setPixelRatio(1); gl.toneMapping = THREE.NoToneMapping; gl.outputColorSpace = THREE.LinearSRGBColorSpace; gl.shadowMap.enabled = false; gl.info.autoReset = false; gl.debug.checkShaderErrors = /dev\.html|debug/.test(location.href);
    this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false; this.camera = new THREE.PerspectiveCamera(65, 1, 0.05, 900); this.camera.rotation.order = 'YXZ'; this.camera.layers.enable(1); this.scopeCam = new THREE.PerspectiveCamera(10, 1, 0.12, 900);
    this.pipe = new Pipeline(gl); this.vm = new Viewmodel(this.scene); this.fx = new Fx(this.scene, 1); this.clouds = new Clouds(this.fx); G.uNoise.value = noise3(); this.players = new Map(); this.charges = new Map(); this.props = []; this.nades = new Map(); this.expo = 1; this.shake = 0; this.quake = 0; this.zoom = 1; this.ads = 0; this.hurtAmt = 0; this.flashAmt = 0; this.deadAmt = 0; this.depth = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 3 }); this.sunCam = new THREE.OrthographicCamera(); this.dynCam = new THREE.OrthographicCamera(-16, 16, 16, -16, 1, 120); this.sunCam.layers.set(2); this.depthS = this.depth.clone(); this.pool = []; this.frustum = new THREE.Frustum(); this.ball = new THREE.Sphere(new THREE.Vector3(), 2.2);
    this.applyQuality(); window.addEventListener('resize', () => this.resize()); loadSoldier().catch(() => {}); loadHands().catch(() => {});
  }
  // the graphics chip the browser chose. A page cannot choose it, but it can tell the player
  chip() {
    const g = this.gl.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'), s = String((e && g.getParameter(e.UNMASKED_RENDERER_WEBGL)) || ''), name = (s.match(/^ANGLE \([^,]*, (?:ANGLE Metal Renderer: )?(.*?)(?: \(0x\w+\))?(?: Direct3D.*|, .*)?\)?$/)?.[1] || s).replace(/\((R|TM)\)/gi, '').trim();
    return { name, none: /swiftshader|basic render|llvmpipe|software/i.test(s), small: /\b(hd|uhd|iris)\b.*graphics|\b(hd|uhd) graphics|radeon (rx )?(vega )?(\d+ )?graphics|radeon vega \d+\b(?!.*(56|64))/i.test(name) };
  }
  get Q() { return QUALITY[this.settings.quality] || QUALITY.medium; }

  applyQuality() {
    const q = this.Q; setMacro(q.macro); setRelief(q.relief !== false); this.pipe.goal = this.settings.targetFps || 0; this.pipe.target = this.pipe.goal || this.pipe.hz; this.pipe.lite = this.pipe.short = this.pipe.mean = 0; this.pipe.win = null; this.pipe.auto = this.settings.dynRes !== false; this.pipe.min = q.min; this.pipe.full = 0; this.pipe.scale = 0.8; this.pipe.u.sharp.value = q.sharp; if (!q.bloom) this.pipe.u.bloom.value = 0; else this.pipe.u.bloom.value = 0.07;
    this.shTex?.dispose(); this.dyTex?.dispose(); const mk = (n) => { const d = new THREE.DepthTexture(n, n, THREE.UnsignedIntType); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; const t = new THREE.WebGLRenderTarget(n, n, { depthTexture: d, generateMipmaps: false, format: THREE.RedFormat }); this.gl.setRenderTarget(t); this.gl.clear(); return t; };
    this.shTex = mk(q.shadow); this.dyTex = mk(q.dyn); G.uShadowMap.value = this.shTex.depthTexture; G.uShadowDyn.value = this.dyTex.depthTexture; G.uShadowPx.value = 1 / q.shadow; this.shDirty = true; this.dynClear = true;
    this.scopeRT?.dispose(); this.scopeRT = new THREE.WebGLRenderTarget(q.scope, q.scope, { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, samples: q.aa ? 4 : 0, resolveDepthBuffer: false, generateMipmaps: false }); this.vm.lens.material.uniforms.tex.value = this.scopeRT.texture;
    this.resize(); const map = this.coming || this.map; if (map && this.texSize !== q.tex) { this.texSize = q.tex; loadSurfaces(mapSurfaces(map), q.tex, q.aniso); }
  }
  resize() { const w = Math.max(16, window.innerWidth), h = Math.max(16, window.innerHeight), q = this.Q, d = Math.min(window.devicePixelRatio || 1, 2); this.gl.setSize(Math.round(w * Math.min(d, Math.max(1, q.px))), Math.round(h * Math.min(d, Math.max(1, q.px))), false); this.pipe.setup(w, h, { max: Math.min(d, q.px), samples: q.aa, bloom: q.bloom }); this.redraw = true; this.aspect = w / h; this.camera.aspect = w / h; this.vm.resize(w / h); }

  // horizontal field of view (as on a 16:9 screen) → vertical
  baseTan() { return Math.tan((this.settings.hfov || 100) * Math.PI / 360) * 9 / 16; }

  // ───────── map
  async loadMap(map, world, mode = 'normal', progress = () => {}) {
    const tok = this.tok = (this.tok || 0) + 1, q = this.Q; this.ready = false; this.coming = map; this.unload(); const look = LOOK[map.id]; progress(0.05); this.texSize = q.tex;
    const [vol, env, sky] = await Promise.all([loadVolume(map.id), loadEnv(look.env || look.sky), bitmap(`/assets/sky/${look.sky}.webp`), loadSurfaces(mapSurfaces(map), q.tex, q.aniso), loadSoldier(), loadHands()]);
    if (tok !== this.tok) return false; progress(0.55); this.map = map; this.world = world; this.mode = mode; this.look = look; this.vol = vol; applyLook(map.id, vol, env);
    const st = new THREE.Texture(sky); st.colorSpace = THREE.SRGBColorSpace; st.flipY = false; st.generateMipmaps = false; st.minFilter = THREE.LinearFilter; st.wrapS = THREE.RepeatWrapping; st.needsUpdate = true; this.sky = skyMesh(st, look); this.skyTex = st;
    const { group, labels } = await buildMap(map, world, mode); if (tok !== this.tok) { this.drop(group); return false; } this.group = group; this.labels = labels; this.props = []; group.traverse((o) => { if (o.isInstancedMesh && !o.userData.far) this.props.push(ownProp(o)); }); group.add(this.sky); this.scene.add(group); this.walls = new Walls(world, group); progress(0.8); await frame();
    this.fitSun(); this.clouds.map(map, world); this.fx.clear(); this.shDirty = true; this.dynClear = true; this.vm.root.visible = false; await this.warm(); progress(1); this.ready = tok === this.tok; return this.ready;
  }
  drop(g) { g.traverse((o) => { if (o.isInstancedMesh) o.dispose(); if (o.geometry && !o.userData.shared) o.geometry.dispose(); if (o.isSprite) { o.material.map.dispose(); o.material.dispose(); } }); }
  unload() {
    if (this.group) { this.scene.remove(this.group); this.drop(this.group); this.skyTex.dispose(); this.sky.material.dispose(); this.group = null; this.walls = null; this.props = []; }
    for (const [, p] of this.players) this.dropPlayer(p); this.players.clear(); this.clearRoundFx();
  }
  dropPlayer(p) { this.scene.remove(p.op.root); if (!this.pool.includes(p.op)) this.pool.push(p.op); this.dropTag(p); }
  dropTag(p) { if (!p.tag) return; this.scene.remove(p.tag); p.tag.material.map.dispose(); p.tag.material.dispose(); p.tag = null; }
  // compile everything and touch every texture before the loading screen goes away
  async warm() {
    const ids = [...Object.keys(WEAPONS), ...Object.keys(ITEMS)], list = []; for (const t of [0, 1]) for (let i = 0; i < 5; i++) { const o = this.pool[i + t * 5] ||= new Operator(); o.setTint(t); o.root.visible = true; o.lx = null; o.update({ x: i, y: 0, z: t * 2, yaw: 0, w: ids[(i + t * 5) % ids.length], al: 1, sk: i === 1 ? SKINS[0].id : null }, 0.016); this.scene.add(o.root); list.push(o); } for (const id of ids) this.vm.set(id, 0, opticFor(id, this.settings.optics).id); this.vm.root.visible = true; this.setDevice({ s: 'planted', x: 0, y: 0, z: 0, left: 40 }); this.syncNades(NADE_IDS.map((_, i) => [-1 - i, i, 0, 1, 0])); this.setArc(new Float32Array(30), 10); this.vm.win.visible = this.vm.lens.visible = true; this.fx.sparks(0, 1, 0, 1, 1); this.fx.chunk(0, 1, 0, 0, 0, 0, 0.1, 0.1, 0.1, 1, 1, 1); this.fx.tracer(_v.set(0, 1, 0), [0, 0, 1], 5, 500); this.fx.decal(0, -5, 0, 0, 1, 0, 0, 0.1); this.fx.update(0.001);
    const all = [], draw = async () => { this.scene.updateMatrixWorld(true); this.scene.traverse((o) => { if (o.frustumCulled) { all.push(o); o.frustumCulled = false; } }); try { await this.gl.compileAsync(this.scene, this.camera); } catch { /* drawn anyway */ } this.frame(true); };
    const own = [['pistol', opticFor('pistol', this.settings.optics).id, null], ['pistol', opticFor('pistol', this.settings.optics).id, SKINS[0].id], ['rifle', 'x20', SKINS[0].id]]; for (const [w, o, s] of own) { this.vm.set(w, 0, o, s); await draw(); } this.vm.set('rifle', 0, 'x20'); this.vm.set('dmr', 1, 'x30');      // the scanned pistol and guns with a finish have materials of their own
    this.scene.updateMatrixWorld(true); this.scene.traverse((o) => { if (o.frustumCulled) { all.push(o); o.frustumCulled = false; } });
    try { await this.gl.compileAsync(this.scene, this.camera); } catch { /* drawn anyway */ } this.shDirty = this.dynClear = true; this.shadows(true); this.scope(0.2); this.frame(true); for (const o of all) o.frustumCulled = true; this.scope(0.2); this.vm.root.visible = false; for (const o of list) this.scene.remove(o.root); this.setDevice(null); this.syncNades([]); this.setArc(null); this.fx.clear(); this.vm.key = ''; this.pipe.skip = 6; this.pipe.scale = this.pipe.full ? this.pipe.scale : 0.8; await frame();
  }
  fitSun() {
    const [x0, z0, x1, z1] = this.map.bounds, d = G.uSunDir.value, c = this.sunCam; this.hasSun = this.look.sunMul > 0; G.uShadowPx.value = this.hasSun ? 1 / this.Q.shadow : 0; if (!this.hasSun) return;
    c.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2).addScaledVector(d, 90); c.up.set(0, 1, 0); c.lookAt((x0 + x1) / 2, 0, (z0 + z1) / 2); c.updateMatrixWorld(true); const b = new THREE.Box3(); for (const x of [x0 - 1.2, x1 + 1.2]) for (const z of [z0 - 1.2, z1 + 1.2]) for (const y of [0, 8]) b.expandByPoint(_v.set(x, y, z).applyMatrix4(c.matrixWorldInverse)); c.left = b.min.x; c.right = b.max.x; c.bottom = b.min.y; c.top = b.max.y; c.near = -b.max.z - 6; c.far = -b.min.z + 1; c.updateProjectionMatrix(); G.uShadowMat.value.copy(BIAS).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
  }
  shadows(warm = false) {
    if (!this.hasSun) return; const gl = this.gl, s = this.scene, now = performance.now();
    s.overrideMaterial = this.depth;
    if (this.shDirty || (this.walls?.changed && now - (this.shAt || 0) > 150)) { this.shDirty = false; if (this.walls) this.walls.changed = false; this.shAt = now; this.cull(null); gl.setRenderTarget(this.shTex); gl.render(s, this.sunCam); }
    if (!warm && (this.dynT ^= 1)) { s.overrideMaterial = null; return; }                    // moving shadows are refreshed every other frame
    let any = warm; for (const p of this.players.values()) any ||= p.op.root.visible; if (any || this.dynClear) { this.dynClear = any; if (this.group) this.group.visible = false; const c = this.dynCam, d = G.uSunDir.value, k = this.camera.position; c.position.set(Math.round(k.x), 0, Math.round(k.z)).addScaledVector(d, 60); c.lookAt(Math.round(k.x), 0, Math.round(k.z)); c.updateMatrixWorld(true); G.uShadowDynMat.value.copy(BIAS).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse); gl.setRenderTarget(this.dyTex); c.layers.set(3); s.overrideMaterial = this.depthS; gl.render(s, c); gl.autoClear = false; c.layers.set(4); s.overrideMaterial = this.depth; gl.render(s, c); gl.autoClear = true; if (this.group) this.group.visible = true; }      // nothing of the map moves, so it is not even looked at
    s.overrideMaterial = null;
  }

  // ───────── operators
  syncPlayers(list, hideId, roster, myTeam, dt, sides) {
    const cam = this.camera.position; this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert(); this.frustum.setFromProjectionMatrix(_m4.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)); this.seen ||= new Set(); this.seen.clear();
    for (const s of list) {
      this.seen.add(s.id); let p = this.players.get(s.id); if (!p) { p = { op: this.pool.pop() || new Operator(), tag: null }; p.op.lx = null; p.op.dead = 0; this.scene.add(p.op.root); this.players.set(s.id, p); }
      const o = p.op; o.setTint(sides[s.t] === 'atk' ? 0 : 1); const alive = s.id !== hideId && (s.al || o.dead < 12); this.ball.center.set(s.x, s.y + 0.9, s.z); const show = alive && (this.frustum.intersectsSphere(this.ball) || (this.hasSun && (s.x - cam.x) ** 2 + (s.z - cam.z) ** 2 < 330)); o.root.visible = show; if (show) o.update(s, dt); else if (alive && !s.al) o.dead += dt; else { o.lx = null; if (s.al) o.dead = 0; }
      const mate = s.t === myTeam && s.al && show; if (mate && p.names !== roster) { p.names = roster; const n = (roster.find((x) => x.id === s.id)?.name || '').replace(' [BOT]', ''); if (p.name !== n) { p.name = n; this.dropTag(p); p.tag = labelSprite(n, '#8fe0ff', 0.13); this.scene.add(p.tag); } } if (p.tag) { p.tag.visible = mate; if (mate) { const d = Math.hypot(s.x - cam.x, s.z - cam.z), k = Math.max(0.6, Math.min(2.4, d * 0.09)); p.tag.position.set(s.x, s.y + 2.02 - (s.c || 0) * 0.5 - (s.pn || 0) * 0.9 + k * 0.06, s.z); p.tag.scale.set(k * 0.69, k * 0.13, 1); p.tag.material.opacity = d < 2 ? 0.25 : 0.85; p.tag.updateMatrixWorld(); } }
    }
    for (const [id, p] of this.players) if (!this.seen.has(id)) { this.dropPlayer(p); this.players.delete(id); }
  }
  muzzleOf(id) { const p = this.players.get(id); return p && p.op.root.visible ? p.op.muzzle : null; }

  // ───────── effects
  muzzleFlash(p, big = 1, own = false) { const f = this.fx, k = own ? 0.55 : 1; f.part(2, p.x, p.y, p.z, 0, 0, 0, 0.32 * big * k, 0.22 * big * k, 0.045, 0, 0, 13, 7.5, 3, 1); f.part(3, p.x, p.y, p.z, 0, 0, 0, 0.7 * big * k, 0.5 * big * k, 0.05, 0, 0, 3, 1.5, 0.5, 1); if (Math.random() < 0.55) f.smoke(p.x, p.y, p.z, 0xb8b4ac, 0.35 * big * k, 0.7, 0.16, (Math.random() - 0.5) * 0.4, 0.35, (Math.random() - 0.5) * 0.4); f.light(p.x, p.y + 0.05, p.z, 5 * big, 2.9 * big, 1.2 * big, 0.055); }
  magazine(p, floor, small) { this.fx.chunk(p[0], p[1], p[2], (Math.random() - 0.5) * 0.5, -0.4, (Math.random() - 0.5) * 0.5, small ? 0.018 : 0.025, small ? 0.03 : 0.062, small ? 0.105 : 0.165, 0.05, 0.05, 0.052, 0, floor, 14); }
  casing(p, yaw, shell) { const r = [Math.cos(yaw), -Math.sin(yaw)], s = 1.6 + Math.random() * 0.8; this.fx.chunk(p.x, p.y, p.z, r[0] * s + (Math.random() - 0.5) * 0.4, 1.2 + Math.random() * 0.7, r[1] * s + (Math.random() - 0.5) * 0.4, shell ? 0.011 : 0.005, shell ? 0.011 : 0.005, shell ? 0.036 : 0.021, shell ? 0.4 : 0.72, shell ? 0.03 : 0.48, shell ? 0.02 : 0.13, shell ? 0 : 1, 0, 8); }
  // kind: 1 flesh, 2 world, 3 panel, 4/5 exit side
  impact(x, y, z, n, kind, pid = -1, mat = null) {
    const f = this.fx, [nx, ny, nz] = N6[n] || N6[2], C = this.camera.position, far = (x - C.x) ** 2 + (y - C.y) ** 2 + (z - C.z) ** 2 > 2500;
    if (kind === 1) { for (let i = 0; i < 3; i++) f.smoke(x, y, z, 0x7a0c0c, 0.3 + Math.random() * 0.2, 0.35, 0.55, (Math.random() - 0.5) * 1.2, 0.3, (Math.random() - 0.5) * 1.2, 4); f.chips(x, y, z, 5, 2, 0x5a0606, 0.018); return; }
    if (!mat) mat = pid >= 0 ? (this.world.walls[this.world.panels[pid].wallId].reinforced ? 'reinforced' : this.world.panels[pid].mat) : this.matAt(x - nx * 0.02, y - ny * 0.02, z - nz * 0.02);
    this.lastMat = mat; const metal = METAL.test(mat), wood = !metal && WOOD.test(mat), soft = /drywall|plaster/.test(mat), sand = mat === 'sand', col = DUST[mat] || 0xa09a90; f.decal(x, y, z, nx, ny, nz, metal ? DECALS.metal : wood ? DECALS.wood : soft ? DECALS.drywall : sand ? DECALS.sand : DECALS.stone, (metal ? 0.055 : wood ? 0.085 : soft ? 0.1 : sand ? 0.16 : 0.12) * (0.85 + Math.random() * 0.4) * (kind > 3 ? 1.5 : 1), pid); if (far && Math.random() < 0.5) return;
    if (metal) { f.sparks(x, y, z, 9, 5, 0.22, nx, ny, nz); f.light(x + nx * 0.1, y + ny * 0.1, z + nz * 0.1, 0.5, 0.3, 0.1, 0.05); } else { f.chips(x, y, z, wood ? 5 : 6, 2.6, col, wood ? 0.03 : 0.022, nx, ny, nz); for (let i = 0; i < (soft || sand ? 3 : 2); i++) { const v = 0.8 + Math.random() * 1.6; f.smoke(x + nx * 0.06, y + ny * 0.06, z + nz * 0.06, col, (soft || sand ? 0.7 : 0.45) * (0.7 + Math.random() * 0.6), 0.7 + Math.random() * 0.7, soft ? 0.5 : 0.36, nx * v + (Math.random() - 0.5) * 0.4, ny * v + 0.25, nz * v + (Math.random() - 0.5) * 0.4, 3.2); } if (!wood && !soft && !sand && Math.random() < 0.35) f.sparks(x, y, z, 3, 4, 0.12, nx, ny, nz); }
  }
  matAt(x, y, z) { if (y <= 0.005) return this.map.ground; let m = null; this.world.query(x - 0.03, y - 0.03, z - 0.03, x + 0.03, y + 0.03, z + 0.03, (b) => { m = b.mat; return true; }); return m || 'concrete'; }
  blood(x, y, z, dx, dy, dz) { const h = this.world.raycast(x, y, z, dx, dy - 0.15, dz, 2.6); if (h) this.fx.decal(h.x, h.y, h.z, h.nx, h.ny, h.nz, DECALS.blood, 0.5 + Math.random() * 0.5, h.box && h.box.pid !== undefined ? h.box.pid : -1); }
  explosion(x, y, z, big = 1) {
    const f = this.fx, R = Math.random; f.light(x, y + 0.4, z, 90 * big, 48 * big, 18 * big, 0.28); f.part(3, x, y, z, 0, 0, 0, 9 * big, 5 * big, 0.14, 0, 0, 14, 8, 4, 1); for (let i = 0; i < 12; i++) f.part(4, x, y + 0.1, z, (R() - 0.5) * 9 * big, R() * 5 * big, (R() - 0.5) * 9 * big, 0.7 * big, 2.4 * big, 0.24 + R() * 0.2, -1, 5, 1, 1, 1, 1);
    for (let i = 0; i < 16; i++) f.smoke(x + (R() - 0.5) * big, y + R() * 0.8, z + (R() - 0.5) * big, i % 3 ? 0x5a554e : 0x8a8276, (2 + R() * 2) * big, 1.8 + R() * 2.4, 0.5, (R() - 0.5) * 7 * big, R() * 2.2, (R() - 0.5) * 7 * big, 2.6, R() * 0.08); f.sparks(x, y, z, 60 * big, 13 * big, 0.6, 0, 0.35, 0); f.chips(x, y + 0.1, z, 26 * big, 7 * big, DUST[this.matAt(x, 0, z)] || 0x6a655c, 0.06, 0, 0.7, 0);
    const g = this.world.raycast(x, y + 0.3, z, 0, -1, 0, 1.6); if (g) f.decal(g.x, g.y, g.z, 0, 1, 0, DECALS.scorch, 2.6 * big); const d = this.camera.position.distanceTo(_v.set(x, y, z)); this.shake = Math.min(1.4, this.shake + Math.max(0, 1.3 * big - d / (13 * big)));
  }
  // The planted device going off: flash, fireball, shock wave along the ground, falling debris, then a column of smoke over burning remains.
  detonation(x, y, z) {
    const f = this.fx, R = Math.random, C = (r) => { const a = R() * 6.283, d = Math.sqrt(R()) * r; return [Math.cos(a) * d, Math.sin(a) * d]; }, dust = DUST[this.matAt(x, 0, z)] || 0x8a8276; f.light(x, y + 1.6, z, 420, 220, 80, 1.1); f.part(3, x, y + 1.6, z, 0, 0, 0, 44, 26, 0.24, 0, 0, 16, 10, 5.5, 1); f.part(3, x, y + 1.6, z, 0, 0.6, 0, 15, 9, 1.1, 0, 0, 3.4, 1.5, 0.45, 1); f.part(5, x, y + 0.12, z, 0, 0, 0, 1, 46, 0.55, 0, 0, 3, 2.2, 1.5, 1);
    for (let i = 0; i < 26; i++) { const [a, b] = C(1), s = 9 + R() * 7; f.part(4, x + a, y + 0.5 + R(), z + b, a * s, 2 + R() * 13, b * s, 2.2, 6.4 + R() * 3, 0.65 + R() * 1.05, -2, 2.9, 1, 1, 1, 1, R() * 0.08); }
    for (const [t, k] of [[0.19, 1.6], [0.36, 1.3], [0.62, 1]]) { const [a, b] = C(3); for (let i = 0; i < 5; i++) f.part(4, x + a, y + 0.6, z + b, (R() - 0.5) * 7, 2 + R() * 4, (R() - 0.5) * 7, 0.6 * k, 2.6 * k, 0.35 + R() * 0.3, -1, 4, 1, 1, 1, 1, t + R() * 0.05); }
    for (let i = 0; i < 34; i++) { const a = i / 34 * 6.283 + R() * 0.2, s = 15 + R() * 12; f.smoke(x + Math.cos(a), y + 0.35, z + Math.sin(a), dust, 3 + R() * 2, 1.5 + R() * 1.6, 0.42, Math.cos(a) * s, 0.5 + R(), Math.sin(a) * s, 2.9, 0.03); }
    for (let i = 0; i < 24; i++) { const [a, b] = C(1.6); f.smoke(x + a, y + 1 + R() * 1.5, z + b, i % 3 ? 0x2e2a26 : 0x4a443c, 6 + R() * 5, 4 + R() * 4.5, 0.72, a * 1.2, 2.5 + R() * 6, b * 1.2, 0.5, 0.1 + i * 0.03); }
    for (let i = 0; i < 44; i++) { const [a, b] = C(2.3); f.part(4, x + a, y + 0.15, z + b, 0, 1 + R() * 1.4, 0, 0.35, 0.8 + R() * 0.7, 0.45 + R() * 0.5, -0.8, 1, 1, 1, 1, 1, 0.8 + R() * 5.5); }
    f.sparks(x, y + 0.6, z, 130, 24, 1.3, 0, 0.35, 0); for (let i = 0; i < 40; i++) { const [a, b] = C(3); f.part(1, x + a, y + 1, z + b, a * 1.4, 2 + R() * 3, b * 1.4, 0.012, 0.004, 2 + R() * 2.5, -0.3, 0.5, 8, 3, 0.7, 1, 0.3 + R()); }
    f.chips(x, y + 0.3, z, 46, 15, dust, 0.11, 0, 0.8, 0); f.chips(x, y + 0.5, z, 26, 18, 0x2a2826, 0.09, 0, 0.9, 0); f.decal(x, y + 0.004, z, 0, 1, 0, DECALS.scorch, 7); f.decal(x, y + 0.006, z, 0, 1, 0, DECALS.scorch, 3.6);
    const d = this.camera.position.distanceTo(_v.set(x, y, z)); this.shake = Math.min(2.4, this.shake + Math.max(0, 2.6 - d / 16)); this.quake = Math.max(0, 0.9 - d / 60);
  }
  flashbang(x, y, z) { const f = this.fx; f.light(x, y + 0.2, z, 220, 220, 230, 0.16); f.part(3, x, y, z, 0, 0, 0, 7, 5, 0.12, 0, 0, 40, 40, 42, 1); f.sparks(x, y, z, 40, 9, 0.4, 0, 0.2, 0, 1.6); for (let i = 0; i < 6; i++) f.smoke(x, y + 0.1, z, 0xd8d8d8, 1.4, 1.6, 0.4, (Math.random() - 0.5) * 3, 0.6, (Math.random() - 0.5) * 3, 2.5); }
  tracer(from, dir, dist, v0, k = 1) { this.fx.tracer(from, dir, dist, v0, k); }

  // ───────── destructibles
  breakPanels(ids, fx = true) {
    this.dropSet ||= new Set(); this.dropSet.clear(); let n = 0; for (const id of ids) { const p = this.world.panels[id]; if (!p) continue; this.dropSet.add(id); this.walls.touch(p.wallId); if (!fx || n > 26) continue; n++; const x = (p.min[0] + p.max[0]) / 2, y = (p.min[1] + p.max[1]) / 2, z = (p.min[2] + p.max[2]) / 2, col = DUST[p.mat] || 0xd8d4c8, w = /wood/.test(p.mat); this.fx.chips(x, y, z, w ? 3 : 5, 2.2, col, w ? 0.12 : 0.085); if (n % 2) this.fx.smoke(x, y, z, col, 0.9 + Math.random() * 0.6, 1 + Math.random(), 0.42, (Math.random() - 0.5) * 1.2, 0.2, (Math.random() - 0.5) * 1.2, 2); }
    this.fx.dropDecals(this.dropSet);
  }
  reinforce(w) { this.walls.touch(w.id); this.fx.dropDecals(new Set(w.panels.map((p) => p.pid))); this.fx.sparks((w.min[0] + w.max[0]) / 2, 1.4, (w.min[2] + w.max[2]) / 2, 30, 3, 0.5); }
  resetWalls() { this.walls?.all(); }

  // ───────── gadgets
  addCharge(c) { if (this.charges.has(c.id)) return; const g = new THREE.Group(); addBox(g, 0.36, 0.24, 0.05, 0, 0, 0, MAT.od, 0.012); addBox(g, 0.3, 0.035, 0.058, 0, -0.04, 0, MAT.rubber, 0.004); addCyl(g, 0.012, 0.1, 0.05, 0.05, 0.03, MAT.steel, 10); addBox(g, 0.09, 0.05, 0.03, 0.1, 0.06, 0.035, MAT.polymer, 0.006); mergeModel(g, gunMat); const l = new THREE.Group(); addBox(l, 0.02, 0.02, 0.01, 0.1, 0.065, 0.054, MAT.red, 0); mergeModel(l, gunMat); g.add(l); g.userData.led = l; g.position.set(c.x, c.y, c.z); g.lookAt(c.x + c.nx, c.y, c.z + c.nz); this.scene.add(g); this.charges.set(c.id, g); }
  removeCharge(id) { const g = this.charges.get(id); if (g) { this.scene.remove(g); g.traverse((o) => o.geometry?.dispose()); this.charges.delete(id); } }
  // the device on the ground: lies on its back with the top away from whoever set it down, the display counting
  setDevice(d) {
    if (!d || d.s === 'exploded') { if (this.dev) this.dev.visible = false; return; }
    if (!this.dev) {
      const g = this.dev = new THREE.Group(), b = worldMesh('device'); b.rotation.x = -Math.PI / 2; b.position.y = 0.033; g.scale.setScalar(1.3); g.add(b); const [x, y, z, w, h] = gunMesh('device', null).userData.screen; this.disp = new Display(); const f = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.ShaderMaterial({ uniforms: { ...G, tex: { value: this.disp.tex } }, toneMapped: false, vertexShader: 'varying vec3 P; varying vec2 q; void main() { q = uv; vec4 w = modelMatrix * vec4(position, 1.); P = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: `${LIGHT_GLSL} varying vec3 P; varying vec2 q; uniform sampler2D tex; void main() { gl_FragColor = vec4(fogged(texture(tex, q).rgb, distance(P, cameraPosition), P), 1.); }` })); f.position.set(x, y, z + 0.0004); b.add(f);
      const l = [MAT.red, { c: 0x20ff50, m: 0, r: 0.5, k: 3 }].map((m) => { const q = new THREE.Group(); addBox(q, 0.0075, 0.0075, 0.007, 0.0425, 0.0565, 0.025, m, 0); mergeModel(q, gunMat); b.add(q); return q; }); b.getObjectByName('led').visible = false; g.userData.l = l; g.traverse((o) => { if (o.isMesh) { o.layers.enable(4); o.frustumCulled = false; } }); this.scene.add(g);
    }
    const t = performance.now() / 1000, on = d.s === 'planted' && Math.sin(t * Math.PI * (d.left < 10 ? 8 : 2.5)) > 0; this.dev.visible = true; this.dev.position.set(d.x, d.y, d.z); this.dev.rotation.y = d.yw || 0; this.dev.userData.l[0].visible = on; this.dev.userData.l[1].visible = d.s === 'defused'; this.disp.set(d.s === 'defused' ? 'SAFE' : mmss(d.left), d.s === 'defused' ? '#4dff7c' : '#ff5a36'); this.dev.updateMatrixWorld(true);
  }
  // smoke and fire: [[id, kind, x, y, z, from, until], …] and the simulation step that is on the screen
  syncZones(list, tick, dt) { this.clouds.sync(list, tick, dt, this.camera.position); }
  // the can bursts: a first puff in the moment before the cloud has grown, or the fuel splashing out
  smokePop(x, y, z) { const f = this.fx, R = Math.random; for (let i = 0; i < 9; i++) f.smoke(x, y + 0.15, z, 0xd4d6d6, 1.6 + R(), 0.9 + R() * 0.7, 0.55, (R() - 0.5) * 5, 0.6 + R(), (R() - 0.5) * 5, 3); f.sparks(x, y + 0.1, z, 10, 3, 0.2, 0, 0.6, 0); }
  ignite(x, y, z, ok) { const f = this.fx, R = Math.random; if (!ok) { for (let i = 0; i < 6; i++) f.smoke(x, y + 0.1, z, 0x55514c, 0.8, 1.1, 0.4, (R() - 0.5) * 2, 0.8, (R() - 0.5) * 2, 3); return; } f.light(x, y + 0.6, z, 34, 15, 4, 0.3); f.part(3, x, y + 0.3, z, 0, 0, 0, 5, 3, 0.2, 0, 0, 9, 4, 1, 1); for (let i = 0; i < 16; i++) { const a = R() * 6.283, s = 2 + R() * 6; f.part(4, x, y + 0.2, z, Math.cos(a) * s, 1 + R() * 2.4, Math.sin(a) * s, 0.4, 1.3 + R(), 0.3 + R() * 0.3, 2, 4, 1, 1, 1, 1); } f.sparks(x, y + 0.2, z, 36, 7, 0.6, 0, 0.5, 0); }
  syncNades(list) {                                                     // [[id, type, x, y, z], …]
    this.nseen ||= new Set(); this.nseen.clear(); for (const [id, type, x, y, z] of list) { this.nseen.add(id); let g = this.nades.get(id); if (!g) { g = worldMesh(NADE_IDS[type]); for (const k of ['pin', 'lever']) g.getObjectByName(k).visible = false; this.scene.add(g); this.nades.set(id, g); g.position.set(x, y, z); } const m = _v.set(x, y, z).distanceTo(g.position); g.rotation.x += m * 9; g.rotation.y += m * 4; g.position.set(x, y, z); g.updateMatrixWorld(true); }
    for (const [id, g] of this.nades) if (!this.nseen.has(id)) { this.scene.remove(g); this.nades.delete(id); }
  }
  // Where a held grenade would fly: a line that fades in from the hand, and a ring where it ends up. pts: flat [x, y, z, …]; null hides it.
  setArc(pts, n = 0, warn = 0) {
    if (!pts) { if (this.arc) this.arc.visible = false; return; }
    if (!this.arc) {
      // a ribbon that always faces the camera, two vertices per point
      const g = this.arc = new THREE.Group(), q = new THREE.BufferGeometry(), c = new Float32Array(ARC * 8), ix = []; q.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC * 6), 3)); for (let i = 0; i < ARC * 2; i++) { c[i * 4] = c[i * 4 + 1] = c[i * 4 + 2] = 1; c[i * 4 + 3] = Math.min(1, (i >> 1) / 7) * 0.85; } q.setAttribute('color', new THREE.BufferAttribute(c, 4)); for (let i = 0; i < ARC - 1; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); q.setIndex(ix);
      const line = new THREE.Mesh(q, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide })), ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.28, 40), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); ring.rotation.x = -Math.PI / 2; for (const o of [line, ring]) { o.frustumCulled = false; o.renderOrder = 20; g.add(o); } this.scene.add(g);
    }
    const [line, ring] = this.arc.children, p = line.geometry.attributes.position, P = p.array, C = this.camera.position; let lx = 1, ly = 0, lz = 0;
    for (let i = 0; i < n; i++) { const a = i * 3, b = Math.min(n - 1, i + 1) * 3, d = Math.max(0, i - 1) * 3, tx = pts[b] - pts[d], ty = pts[b + 1] - pts[d + 1], tz = pts[b + 2] - pts[d + 2], vx = pts[a] - C.x, vy = pts[a + 1] - C.y, vz = pts[a + 2] - C.z; let sx = ty * vz - tz * vy, sy = tz * vx - tx * vz, sz = tx * vy - ty * vx; const l = Math.hypot(sx, sy, sz); if (l > 1e-5) { lx = sx / l; ly = sy / l; lz = sz / l; } const h = 0.0036 * Math.max(1, Math.hypot(vx, vy, vz)), k = i * 6; P[k] = pts[a] + lx * h; P[k + 1] = pts[a + 1] + ly * h; P[k + 2] = pts[a + 2] + lz * h; P[k + 3] = pts[a] - lx * h; P[k + 4] = pts[a + 1] - ly * h; P[k + 5] = pts[a + 2] - lz * h; }
    p.needsUpdate = true; line.geometry.setDrawRange(0, Math.max(0, n - 1) * 6); const e = (n - 1) * 3; ring.position.set(pts[e], pts[e + 1] - 0.04, pts[e + 2]); ring.scale.setScalar(Math.max(1, Math.hypot(pts[e] - C.x, pts[e + 2] - C.z) / 9)); for (const o of [line, ring]) o.material.color.setRGB(1, 1 - 0.75 * warn, 1 - 0.85 * warn); this.arc.visible = true; this.arc.updateMatrixWorld(true);
  }
  highlightSlot(s) { for (const t of this.labels || []) { const on = !!s && t.slot.side === s.side && t.slot.weapon === s.weapon, h = on ? 0.13 : 0.075; t.l.material.opacity = on ? 1 : 0.5; t.l.scale.set(h * 5.33, h, 1); t.l.updateMatrixWorld(); } }
  clearRoundFx() { this.clouds.clear(); this.fx.clear(); for (const id of [...this.charges.keys()]) this.removeCharge(id); this.syncNades([]); this.setDevice(null); this.setArc(null); this.dynClear = true; }

  // ───────── frame. view: { x, y, z, yaw, pitch, roll }
  setView(x, y, z, yaw, pitch, roll = 0) { this.camera.position.set(x, y, z); this.camera.rotation.set(pitch, yaw, roll); }
  update(dt, st) {
    this.fx.update(dt); this.walls?.update(); const base = this.baseTan(), U = this.vm.U; let z = 1; if (st) { st.tan = base / (this._z || 1); this.vm.update(dt, st); const a = this.ads = this.vm.root.visible ? this.vm.s.ads : 0; if (U) { z = 1 + ((U.magnified ? 1.12 : U.optic.mag) - 1) * a; this.zoom = 1 + (U.optic.mag - 1) * a; } } else { this.vm.root.visible = false; this.ads = 0; this.zoom = 1; this.vm.scope.k = 0; }
    this._z = z; const c = this.camera; c.fov = Math.atan(base / z) * 360 / Math.PI; c.updateProjectionMatrix(); this.shake *= Math.exp(-4.2 * dt); this.quake = (this.quake || 0) * Math.exp(-1.5 * dt); const blink = Math.sin(performance.now() / 1000 * 12.6) > 0; for (const g of this.charges.values()) { g.userData.led.visible = blink; g.updateMatrixWorld(true); }
    // eyes adapt to the light around them
    if (this.vol) { const p = c.position, here = lightAt(this.vol, p.x, p.y, p.z), l = here + lightAt(this.vol, p.x - Math.sin(c.rotation.y) * 3, 1.6, p.z - Math.cos(c.rotation.y) * 3), ref = this.look.ref || (this.look.ref = 2 * this.meanLight()), t = Math.max(0.8, Math.min(1.9, Math.pow(ref / Math.max(1e-3, l), 0.38))); this.expo += (t - this.expo) * Math.min(1, dt * (t < this.expo ? 2.6 : 1.3)); const near = here / (1.5 * ref), dim = near > 1 ? near ** -0.85 : 1; worldU.uVmDim.value += (dim - worldU.uVmDim.value) * Math.min(1, dt * 8); this.pipe.u.exposure.value = this.look.exposure * this.expo * (this.settings.brightness || 1); }
  }
  meanLight() { const [a, b, c, d] = this.map.bounds; let s = 0, n = 0; for (let x = a + 2; x < c; x += 3) for (let z = b + 2; z < d; z += 3) { s += Math.log(1e-3 + lightAt(this.vol, x, 1.6, z)); n++; } return Math.exp(s / n); }
  scope(k) {
    const s = this.vm.scope, c = this.scopeCam, m = this.camera, T = s.R * 1.25 * this.baseTan() / s.mag; c.position.copy(m.position); c.quaternion.copy(m.quaternion); c.fov = Math.atan(T) * 360 / Math.PI; c.aspect = 1; c.updateProjectionMatrix(); c.updateMatrixWorld(true); this.cull(c); this.gl.setRenderTarget(this.scopeRT); this.gl.render(this.scene, c); void k;
  }
  // Furniture and props outside the view are not sent to the graphics chip, and those far away in a light version. no camera: all of them in full
  cull(cam) {
    let far = Infinity, x = 0, y = 0, z = 0; if (cam) { this.frustum.setFromProjectionMatrix(_m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); ({ x, y, z } = cam.position); far = (this.Q.near * 0.67 / Math.tan(cam.fov * Math.PI / 360)) ** 2; }      // through a scope things are closer
    for (const p of this.props) {
      let n = 0, f = 0, moved = false, movedLo = false; const im = p.im, lo = p.lo, all = p.all;
      for (let i = 0; i < p.balls.length; i++) {
        const b = p.balls[i]; if (cam && !this.frustum.intersectsSphere(b)) continue; const c = b.center;
        if (lo && (c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2 > far) { if (p.nowLo[f] !== i) { p.nowLo[f] = i; movedLo = true; const to = lo.instanceMatrix.array; for (let k = 0; k < 16; k++) to[f * 16 + k] = all[i * 16 + k]; } f++; }
        else { if (p.now[n] !== i) { p.now[n] = i; moved = true; const to = im.instanceMatrix.array; for (let k = 0; k < 16; k++) to[n * 16 + k] = all[i * 16 + k]; } n++; }
      }
      im.count = n; if (moved) im.instanceMatrix.needsUpdate = true; if (lo) { lo.count = f; if (movedLo) lo.instanceMatrix.needsUpdate = true; }
    }
  }
  frame(all = false) { this.cull(all ? null : this.camera); this.gl.setRenderTarget(this.pipe.region()); this.gl.render(this.scene, this.camera); this.pipe.finish(); }
  render(ms = 16) {
    if (!this.group) return; this.redraw = false; const c = this.camera, sh = this.shake + (this.quake || 0), rx = c.rotation.z, t = performance.now() / 1000; if (sh > 0.004) { c.rotation.z += Math.sin(t * 41) * sh * 0.022; c.position.x += Math.sin(t * 53) * sh * 0.018; c.position.y += Math.sin(t * 47 + 1) * sh * 0.018; }
    c.updateMatrixWorld(true); this.vm.place(c); for (const p of this.players.values()) if (p.op.root.visible) p.op.root.updateMatrixWorld(true); this.gl.info.reset(); const u = this.pipe.u, s = this.vm.scope; u.hurt.value = this.hurtAmt; u.flash.value = this.flashAmt; u.dead.value = this.deadAmt; u.scope.value.set(0.5 + s.cx * 0.5 / this.aspect * 1, 0.5 + s.cy * 0.5, s.r || 1, s.k);
    this.pipe.adapt(ms); this.pipe.begin(); this.shadows(); if (s.k > 0) this.scope(s.k); this.frame(); this.pipe.end(); c.rotation.z = rx;
  }
}
export { worldU };
