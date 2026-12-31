// Shared tuning constants — used by both client and server.

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;


export const PLAYER = {
  radius: 0.32,
  height: 1.8,
  crouchHeight: 1.2,
  proneHeight: 0.55,
  eyeOffset: 0.17,         // eye is this far below the top of the body
  runSpeed: 4.6,
  walkSpeed: 2.2,
  crouchSpeed: 2.0,
  proneSpeed: 0.9,
  adsSpeedMult: 0.7,
  backSpeedMult: 0.84,     // straight backwards. Sideways is as fast as forwards, in between it is somewhere in between
  accel: 14,
  counter: 26,             // braking when you press the opposite direction (counter-strafing)
  landSlow: 0.3,           // seconds of slower movement after a jump, so hopping never beats running
  airAccel: 2.5,
  gravity: 20,
  jumpVel: 6.2,
  stepHeight: 0.52,
  leanDist: 0.45,
  maxHp: 100,
  vaultMin: 0.55,          // ledges between these heights (above the feet) can be vaulted with jump
  vaultMax: 1.45,
  vaultSpeed: 3.4,
};

export const PHASE = {
  WARMUP: 'warmup',
  PREP: 'prep',
  ACTION: 'action',
  ROUND_END: 'roundEnd',
  MATCH_END: 'matchEnd',
};
// Nobody can move, shoot or be hurt outside a running round; the loadout can only be changed during freeze time.
export const isFrozen = (phase) => phase !== PHASE.ACTION && phase !== PHASE.ROUND_END;

export const MODES = {
  normal: { id: 'normal', name: 'Breach', desc: 'Plant or stop the device, reinforce and break walls.' },
  arena: { id: 'arena', name: 'Showdown', desc: 'Team elimination. Spawn opposite, grab a weapon off the table and fight.' },
  training: { id: 'training', name: 'Training', desc: 'Practice alone against targets that keep coming.' },
};
// The two teams. Internally the sides are 'atk' and 'def'.
export const SIDES = {
  atk: { name: 'Cinderjacks', one: 'Cinderjack', job: 'Plant the device' },
  def: { name: 'Gatewards', one: 'Gateward', job: 'Hold the sites' },
};

export const TIMING = {
  warmup: 5,           // the line-up is on screen
  prep: 10,            // freeze time: everybody holds their spawn, looks around and picks a loadout
  shop: 15,            // the same with money: time to buy
  pick: 10,            // the same in arena, with the weapon table
  roundEnd: 5,
  plantTime: 4,
  defuseTime: 6,
  deviceTimer: 40,
  reinforceTime: 2,
  breachFuse: 2.5,
};

export const LIMITS = {
  reinforcePerPlayer: 2,
  breachPerPlayer: 1,
  nades: { frag: 1, flash: 1, smoke: 1, fire: 1 },      // where they are free
};

// v0: muzzle velocity (m/s). drag: velocity lost per metre (fraction). pen: penetration power (see MAT_PEN).
// ads: seconds to aim down sights. optics: R6-style optic choices (first = default).
// chamber: closed-bolt guns keep a round chambered, so a tactical reload gives mag + 1.
// reload = tactical (round chambered), reloadEmpty = bolt has to be released / racked as well.
// recoil: vertical kick per shot (rad), recoilYaw: horizontal drift, recover: share of the kick that settles back.
// headMult 4.2 => every bullet weapon except shotgun pellets kills with a headshot (R6 style)
// like: the gun whose handling (reload, spray, sounds of the action) a weapon follows
export const WEAPONS = {
  rifle: {
    id: 'rifle', name: 'AR-7', cls: 'ASSAULT RIFLE', cal: '5.56×45', slot: 0, auto: true, modes: ['auto', 'semi'],
    damage: 34, rpm: 720, mag: 30, reserve: 120, chamber: true, reload: 2.2, reloadEmpty: 2.8, v0: 880, drag: 0.0011, pen: 1.0,
    hipSpread: 0.032, adsSpread: 0.0012, moveSpread: 0.034, bloomPerShot: 0.0018, bloomMax: 0.011,
    recoil: 0.0125, recoilYaw: 0.0052, recover: 0.55, range: 45, falloff: 0.35, headMult: 4.2,
    speedMult: 1.0, ads: 0.28, pellets: 1, optics: ['holo','reddot','reflex','x15','x20','x25'],
  },
  smg: {
    id: 'smg', name: 'VX-9', cls: 'SUBMACHINE GUN', cal: '9×19', slot: 0, auto: true, modes: ['auto', 'semi'],
    damage: 25, rpm: 900, mag: 32, reserve: 128, chamber: true, reload: 1.9, reloadEmpty: 2.4, v0: 400, drag: 0.0022, pen: 0.5,
    hipSpread: 0.024, adsSpread: 0.003, moveSpread: 0.011, bloomPerShot: 0.0016, bloomMax: 0.012,
    recoil: 0.0085, recoilYaw: 0.0058, recover: 0.6, range: 22, falloff: 0.45, headMult: 4.2,
    speedMult: 1.07, ads: 0.22, pellets: 1, optics: ['reddot','holo','reflex','x15'],
  },
  ak: {
    id: 'ak', name: 'KR-47', cls: 'ASSAULT RIFLE', cal: '7.62×39', slot: 0, auto: true, modes: ['auto', 'semi'], like: 'rifle',
    damage: 41, rpm: 600, mag: 30, reserve: 90, chamber: true, reload: 2.4, reloadEmpty: 3.1, v0: 715, drag: 0.0013, pen: 1.25,
    hipSpread: 0.036, adsSpread: 0.0016, moveSpread: 0.038, bloomPerShot: 0.002, bloomMax: 0.013,
    recoil: 0.0165, recoilYaw: 0.0066, recover: 0.5, range: 40, falloff: 0.3, headMult: 4.2,
    speedMult: 0.97, ads: 0.31, pellets: 1, optics: ['iron', 'reddot', 'holo', 'x15', 'x20'],
  },
  bullpup: {
    id: 'bullpup', name: 'FB-5', cls: 'BULLPUP RIFLE', cal: '5.56×45', slot: 0, auto: true, modes: ['auto', 'semi'], like: 'rifle',
    damage: 30, rpm: 840, mag: 30, reserve: 120, chamber: true, reload: 2.6, reloadEmpty: 3.2, v0: 900, drag: 0.0011, pen: 0.95,
    hipSpread: 0.028, adsSpread: 0.0014, moveSpread: 0.027, bloomPerShot: 0.0017, bloomMax: 0.011,
    recoil: 0.0116, recoilYaw: 0.0048, recover: 0.58, range: 40, falloff: 0.35, headMult: 4.2,
    speedMult: 1.02, ads: 0.25, pellets: 1, optics: ['reflex', 'reddot', 'holo', 'x15', 'x20', 'x25'],
  },
  pdw: {
    id: 'pdw', name: 'PD-7', cls: 'PERSONAL DEFENCE WEAPON', cal: '4.6×30', slot: 0, auto: true, modes: ['auto', 'semi'], like: 'smg',
    damage: 22, rpm: 1000, mag: 40, reserve: 160, chamber: true, reload: 1.8, reloadEmpty: 2.3, v0: 620, drag: 0.0026, pen: 0.62,
    hipSpread: 0.021, adsSpread: 0.0034, moveSpread: 0.009, bloomPerShot: 0.0015, bloomMax: 0.012,
    recoil: 0.0072, recoilYaw: 0.005, recover: 0.6, range: 18, falloff: 0.45, headMult: 4.2,
    speedMult: 1.09, ads: 0.2, pellets: 1, optics: ['reflex', 'reddot', 'holo'],
  },
  autosg: {
    id: 'autosg', name: 'SB-12', cls: 'AUTO SHOTGUN', cal: '12 GA', slot: 0, auto: false, like: 'smg',
    damage: 14, rpm: 210, mag: 8, reserve: 32, chamber: true, reload: 2.7, reloadEmpty: 3.3, v0: 400, drag: 0.006, pen: 0.3,
    hipSpread: 0.06, adsSpread: 0.044, moveSpread: 0.008, bloomPerShot: 0.004, bloomMax: 0.016,
    recoil: 0.042, recoilYaw: 0.011, recover: 0.7, range: 9, falloff: 0.74, headMult: 1.5,
    speedMult: 0.94, ads: 0.3, pellets: 9, optics: ['reddot', 'holo', 'reflex'],
  },
  shotgun: {
    id: 'shotgun', name: 'BR-12', cls: 'PUMP SHOTGUN', cal: '12 GA', slot: 0, auto: false, action: 'pump',
    damage: 17, rpm: 72, mag: 7, reserve: 28, chamber: true, reload: 0.55, shell: 0.5, v0: 400, drag: 0.006, pen: 0.3,
    hipSpread: 0.052, adsSpread: 0.036, moveSpread: 0.008, bloomPerShot: 0, bloomMax: 0,
    recoil: 0.055, recoilYaw: 0.012, recover: 0.75, range: 11, falloff: 0.72, headMult: 1.5,
    speedMult: 0.97, ads: 0.28, pellets: 9, optics: ['iron','reddot','holo'],
  },
  dmr: {
    id: 'dmr', name: 'DMR-4', cls: 'MARKSMAN RIFLE', cal: '7.62×51', slot: 0, auto: false,
    damage: 64, rpm: 280, mag: 20, reserve: 60, chamber: true, reload: 2.6, reloadEmpty: 3.2, v0: 840, drag: 0.0008, pen: 1.5,
    hipSpread: 0.055, adsSpread: 0.0005, moveSpread: 0.046, bloomPerShot: 0.0025, bloomMax: 0.012,
    recoil: 0.028, recoilYaw: 0.007, recover: 0.65, range: 80, falloff: 0.15, headMult: 4.2,
    speedMult: 0.92, ads: 0.38, pellets: 1, optics: ['x30','x20','x15'],
  },
  lmg: {
    id: 'lmg', name: 'HL-60', cls: 'LIGHT MACHINE GUN', cal: '7.62×51', slot: 0, auto: true,
    damage: 38, rpm: 640, mag: 80, reserve: 160, reload: 4.6, reloadEmpty: 5.4, v0: 820, drag: 0.0009, pen: 1.35,
    hipSpread: 0.044, adsSpread: 0.0022, moveSpread: 0.042, bloomPerShot: 0.0016, bloomMax: 0.015,
    recoil: 0.0115, recoilYaw: 0.0075, recover: 0.5, range: 45, falloff: 0.35, headMult: 4.2,
    speedMult: 0.87, ads: 0.46, pellets: 1, optics: ['holo','reddot','x20','x25'],
  },
  sniper: {
    id: 'sniper', name: 'BX-90', cls: 'BOLT-ACTION SNIPER', cal: '.338', slot: 0, auto: false, action: 'bolt',
    damage: 105, rpm: 44, mag: 5, reserve: 20, chamber: true, reload: 3.0, reloadEmpty: 3.9, v0: 915, drag: 0.0005, pen: 2.6,
    hipSpread: 0.08, adsSpread: 0.0, moveSpread: 0.075, bloomPerShot: 0, bloomMax: 0,
    recoil: 0.07, recoilYaw: 0.012, recover: 0.8, range: 120, falloff: 0.1, headMult: 4.2,
    speedMult: 0.85, ads: 0.48, pellets: 1, optics: ['x50','x30'],
  },
  pistol: {
    id: 'pistol', name: 'P-11', cls: 'PISTOL', cal: '9×19', slot: 1, auto: false,
    damage: 32, rpm: 420, mag: 13, reserve: 52, chamber: true, reload: 1.5, reloadEmpty: 1.9, v0: 365, drag: 0.0024, pen: 0.42,
    hipSpread: 0.02, adsSpread: 0.003, moveSpread: 0.011, bloomPerShot: 0.004, bloomMax: 0.016,
    recoil: 0.02, recoilYaw: 0.005, recover: 0.7, range: 25, falloff: 0.4, headMult: 4.2,
    speedMult: 1.1, ads: 0.18, pellets: 1, optics: ['iron'],
  },
  heavy: {
    id: 'heavy', name: 'HC-45', cls: 'HEAVY PISTOL', cal: '.45', slot: 1, auto: false, like: 'pistol',
    damage: 46, rpm: 300, mag: 8, reserve: 40, chamber: true, reload: 1.6, reloadEmpty: 2.0, v0: 260, drag: 0.0022, pen: 0.45,
    hipSpread: 0.022, adsSpread: 0.0032, moveSpread: 0.012, bloomPerShot: 0.005, bloomMax: 0.018,
    recoil: 0.03, recoilYaw: 0.007, recover: 0.7, range: 20, falloff: 0.4, headMult: 4.2,
    speedMult: 1.08, ads: 0.2, pellets: 1, optics: ['iron'],
  },
  revolver: {
    id: 'revolver', name: 'RM-44', cls: 'REVOLVER', cal: '.44', slot: 1, auto: false, like: 'pistol',
    damage: 66, rpm: 150, mag: 6, reserve: 30, reload: 2.8, reloadEmpty: 2.8, v0: 430, drag: 0.0018, pen: 0.95,
    hipSpread: 0.026, adsSpread: 0.002, moveSpread: 0.016, bloomPerShot: 0.008, bloomMax: 0.02,
    recoil: 0.055, recoilYaw: 0.01, recover: 0.72, range: 32, falloff: 0.35, headMult: 4.2,
    speedMult: 1.06, ads: 0.24, pellets: 1, optics: ['iron'],
  },
};
// Things held in the hands instead of a gun. Slots 2 to 5 are the grenades, 6 is the knife; the device appears while planting.
const item = (id, name, slot) => ({ id, name, slot, item: true, cls: 'EQUIPMENT', speedMult: 1.06, ads: 0.3, rpm: 60, recover: 0.5, recoil: 0, recoilYaw: 0, mag: 0, hipSpread: 0.012, adsSpread: 0.012, moveSpread: 0, bloomPerShot: 0, bloomMax: 0, optics: ['iron'] });
export const ITEMS = { frag: item('frag', 'Frag grenade', 2), flash: item('flash', 'Flashbang', 3), smoke: item('smoke', 'Smoke grenade', 4), fire: item('fire', 'Fire grenade', 5), device: item('device', 'Device', -1), knife: { ...item('knife', 'Knife', 6), cls: 'KNIFE', speedMult: 1.3 } };
export const NADE_SLOTS = { 2: 'frag', 3: 'flash', 4: 'smoke', 5: 'fire' }, NADE_IDS = Object.values(NADE_SLOTS), KNIFE = 6, SLOTS = 7, WHEEL = [0, 1, KNIFE, 2, 3, 4, 5];      // WHEEL: the order the mouse wheel goes through
export const held = (id) => WEAPONS[id] || ITEMS[id] || WEAPONS.pistol;

// Hit zones (multiplies damage; heads use the weapon's headMult)
export const ZONES = { head: 1, chest: 1.0, stomach: 1.15, leg: 0.72 };

// Penetration cost per metre of material. A bullet passes through when pen > cost × thickness.
// What a body takes out of a bullet, and one with a vest in the way. A rifle round goes on behind it, a pistol round or a pellet does not.
export const BODY_PEN = 0.6, VEST_PEN = 0.9;
export const MAT_PEN = {
  drywall: 1.2, plaster: 1.6, plywood: 1.8, wood: 2.2, crate: 0.62, partition: 1.2, desk: 0.5, desk_dark: 0.5, table: 1.6, sofa: 0.7,
  counter: 1.5, rack: 0.95, metal: 1.4, metal_dark: 3.5, glass_dark: 0.5, barrel: 1.3, planter: 5, palm: 3.2, ceiling: 1.2,
  shed: 2, car_blue: 0.75, car_red: 0.75, car_white: 0.75, truck: 1.0, container_red: 0.95, container_blue: 0.95, container_green: 0.95,
};
export const PEN_DEFAULT = 14;       // brick, concrete, stone, sandstone, earth …

// Seeded bullet spread so the shooter's client can draw exactly the tracer the server simulates.
export function spreadOffset(seq, pellet, spread) {
  let h = Math.imul((seq + 1) * 73856093 ^ (pellet + 1) * 19349663, 0x5bd1e995);
  h ^= h >>> 15; h = Math.imul(h, 0x27d4eb2d); h ^= h >>> 13;
  const a = (h >>> 0) / 4294967296;
  h = Math.imul(h ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 16;
  const m = spread * Math.sqrt((h >>> 0) / 4294967296);
  return [Math.cos(a * Math.PI * 2) * m, Math.sin(a * Math.PI * 2) * m];
}

// Total spread (radians) for a shot. st: {ads 0..1, speed, air, crouch, prone, bloom, walk}
export function shotSpread(def, st) {
  const ads = st.ads || 0;
  let s = def.hipSpread + (def.adsSpread - def.hipSpread) * ads;
  const mv = Math.min(1, Math.max(0, (st.speed - 1.5) / 2.2));      // accurate below about a third of running speed: stop, then shoot
  s += def.moveSpread * mv * (st.walk || st.crouch > 0.5 ? 0.6 : 1) * (1 - ads * 0.45);
  if (st.air) s += 0.07;
  if (st.prone > 0.5) s *= 0.55; else if (st.crouch > 0.5) s *= 0.78;
  return s + (st.bloom || 0) * (1 - ads * 0.5);
}

// R6-style optics. mag = magnification (whole view zooms by focal length, like Siege).
export const OPTICS = {
  iron:   { id: 'iron',   name: 'Iron sights',   mag: 1.08, kind: 'iron' },
  reddot: { id: 'reddot', name: 'Red dot',  mag: 1.12, kind: 'reddot', reticle: 'dot' },
  holo:   { id: 'holo',   name: 'Holographic',     mag: 1.12, kind: 'holo',   reticle: 'holo' },
  reflex: { id: 'reflex', name: 'Reflex',   mag: 1.12, kind: 'reflex', reticle: 'reflex' },
  x15:    { id: 'x15',    name: 'Compact prism',    mag: 1.5,  kind: 'prism',  reticle: 'dotring' },
  x20:    { id: 'x20',    name: 'Prism scope',    mag: 2.0,  kind: 'prism',  reticle: 'cross' },
  x25:    { id: 'x25',    name: 'Combat scope',    mag: 2.5,  kind: 'acog',   reticle: 'chevron' },
  x30:    { id: 'x30',    name: 'Marksman scope',    mag: 3.0,  kind: 'acog',   reticle: 'dmr' },
  x50:    { id: 'x50',    name: 'Sniper scope',    mag: 5.0,  kind: 'sniper', reticle: 'sniper' },
};
export function opticFor(weaponId, prefs = {}) {
  const w = WEAPONS[weaponId] || WEAPONS.pistol;
  const want = prefs[weaponId];
  return OPTICS[w.optics.includes(want) ? want : w.optics[0]];
}

export const PRIMARIES = ['rifle', 'ak', 'bullpup', 'smg', 'pdw', 'shotgun', 'autosg', 'dmr', 'lmg', 'sniper'];
export const SIDEARMS = ['pistol', 'heavy', 'revolver'];
export const ARENA_WEAPONS = ['rifle', 'ak', 'bullpup', 'smg', 'pdw', 'shotgun', 'autosg', 'dmr', 'lmg', 'sniper'];

// Spray patterns: the sideways kick of every shot in a magazine, always the same, so they can be learned.
// Each climbs almost straight at first and then swings left and right.
const SPRAY = {
  rifle: [0, 0.1, 0.15, 0.1, -0.15, -0.3, -0.45, -0.6, -0.7, -0.5, -0.1, 0.4, 0.8, 1, 1, 0.8, 0.5, 0.1, -0.4, -0.9, -1.1, -1, -0.7, -0.2, 0.4, 0.9, 1, 0.6, 0.1, -0.3],
  ak: [0, 0.05, 0.15, 0.3, 0.45, 0.5, 0.3, 0, -0.4, -0.8, -1.1, -1.2, -1, -0.6, -0.1, 0.5, 1, 1.2, 1.1, 0.7, 0.2, -0.3, -0.8, -1.1, -1, -0.5, 0.1, 0.7, 1, 0.8],
  bullpup: [0, -0.1, -0.15, 0, 0.2, 0.4, 0.55, 0.5, 0.2, -0.2, -0.6, -0.9, -0.9, -0.6, -0.1, 0.4, 0.8, 0.9, 0.6, 0.1, -0.4, -0.8, -0.9, -0.5, 0, 0.5, 0.8, 0.6, 0.1, -0.4],
  pdw: [0, 0.15, 0.3, 0.2, -0.1, -0.4, -0.6, -0.5, -0.1, 0.4, 0.8, 0.9, 0.5, 0, -0.5, -0.9, -0.9, -0.4, 0.2, 0.7, 1, 0.7, 0.1, -0.5],
  smg: [0, -0.1, -0.2, 0.2, 0.4, 0.6, 0.6, 0.3, -0.2, -0.6, -0.9, -0.9, -0.5, 0, 0.5, 0.9, 1, 0.7, 0.2, -0.4, -0.8, -1, -0.7, -0.2, 0.3, 0.8, 1, 0.6, 0, -0.5, -0.8, -0.4],
  lmg: [0, 0.2, 0.3, 0.5, 0.5, 0.2, -0.2, -0.6, -0.9, -1, -0.8, -0.3, 0.3, 0.8, 1.1, 1, 0.6, 0, -0.6, -1, -1.1, -0.7, 0, 0.7],
};
export function recoilKick(def, shotIdx) {
  const v = def.recoil * (shotIdx < 1 ? 1.35 : shotIdx < 4 ? 1.2 : shotIdx < 9 ? 1 : shotIdx < 14 ? 0.6 : 0.4), s = SPRAY[def.id];
  return [v, def.recoilYaw * (s ? s[shotIdx % s.length] * 1.35 : Math.sin(shotIdx * 1.9 + def.id.length) * 0.6)];
}

export const PANEL = {
  size: 0.25,
  softHp: 28,
  barricadeHp: 14,
  meleeDamage: 120,
  bulletPanelMult: 0.9,
};

export const BREACH = {
  radius: 1.35,
  playerRadius: 4.0,
  playerDamage: 140,
};

// planted device: lethal within about 10 m in the open, hurts up to its full radius
export const DEVICE = { radius: 20, damage: 500, wallRadius: 5 };

// fuse: seconds from pulling the pin (holding fire) to the bang, in the hand or in the air
export const NADES = {
  frag:  { id: 'frag',  name: 'FRAG',  fuse: 4, radius: 7.5, damage: 150, wall: 1.5 },
  flash: { id: 'flash', name: 'FLASH', fuse: 2.8, radius: 16, blind: 3.2 },
  smoke: { id: 'smoke', name: 'SMOKE', fuse: 2.6 },                 // pours out once it has come to rest
  fire:  { id: 'fire',  name: 'FIRE',  fuse: 3.2 },                 // breaks where it lands, or in the hand when held too long
  throwSpeed: 15, cooldown: 0.5, size: 0.06, gravity: 12, windup: 0.2, equip: 0.45,
};

// No level may do what a person's eyes and hands cannot: the gun moves only after the reaction, sights come up before the first shot, and
// the first shots go to the body. tools/bottest.js measures it.
export const BOT_LEVELS = {
  // react: seconds from noticing somebody until the hands move. see: how quickly a figure is noticed (1 = average person). turn: rad/s
  // aimErr: how far off the sights settle (rad). track: seconds behind a target that changes direction. head: how often the aim moves up to the head
  // peek: leans round corners and fights from cover. util: plans and throws grenades. team: waits for the others, goes in together. rush: rounds in which everybody just runs in
  easy:   { name: 'Easy',   react: 0.5,  see: 0.6, aimErr: 0.066, track: 0.22, turn: 3.6, head: 0.05, strafe: 0.2, spreadMult: 1.5,  burst: 0.25, peek: 0.12, util: 0, team: 0.2, rush: 0.4 },
  normal: { name: 'Normal', react: 0.42, see: 1,   aimErr: 0.04,  track: 0.17, turn: 5,   head: 0.12, strafe: 0.55, spreadMult: 1.2, burst: 0.35, peek: 0.5, util: 0.5, team: 0.6, rush: 0.2 },
  hard:   { name: 'Hard',   react: 0.35, see: 1.4, aimErr: 0.027, track: 0.14, turn: 6.8, head: 0.2,  strafe: 0.75, spreadMult: 1.05, burst: 0.42, peek: 0.82, util: 0.85, team: 0.9, rush: 0.1 },
  elite:  { name: 'Elite',  react: 0.31, see: 1.8, aimErr: 0.018, track: 0.115, turn: 8.5, head: 0.3,  strafe: 0.9, spreadMult: 1,    burst: 0.5, peek: 0.97, util: 1, team: 1, rush: 0.06 },
};

// strike: a quick blow with the gun in the hands. slash and stab: the knife. every: seconds between two, arc: where the blow looks for somebody
export const MELEE = {
  strike: { k: 0, range: 1.7, damage: 55, back: 200, every: 0.65, arc: [0] },
  slash: { k: 1, range: 1.75, damage: 40, back: 90, every: 0.5, arc: [0, -0.15, 0.15, -0.3, 0.3] },
  stab: { k: 2, range: 1.65, damage: 70, back: 200, every: 1, arc: [0, -0.08, 0.08] },
};

export const BOT_NAMES = [
  'Viper', 'Ghost', 'Ridge', 'Falcon', 'Nomad', 'Ember', 'Sable', 'Hex', 'Bolt', 'Onyx',
  'Kestrel', 'Drift', 'Talon', 'Jinx', 'Brick', 'Cipher', 'Moth', 'Raven', 'Vandal', 'Static',
];
