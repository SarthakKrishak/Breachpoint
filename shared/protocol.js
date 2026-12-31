// The match on the wire. The server sends one small binary message per simulation step and team: only what changed since the one before,
// and nothing about the other team's health, ammunition or equipment, so there is nothing to read out of the browser's memory.
//
//   0      u8   1 = snapshot
//   1      u8   flags: 1 full (nothing before it is needed), 2 a JSON part follows at the end
//   2      u32  tick
//   6      u16  time left in the phase, 1/100 s
//   8      u8   number of players
//   9      u8   grenades in the air, then for each: u16 id, u8 kind, 3 × i16 position
//   …      for every player, in the order of the id list: a mask of the groups that follow (see quantize), then their numbers
//   …      JSON: whatever changed of the slow things (phase, score, player list, device, smoke and fire, skins) and the events of this step
import { DT, WEAPONS, ITEMS } from './constants.js';

const IDS = [...Object.keys(WEAPONS), ...Object.keys(ITEMS)], INDEX = new Map(IDS.map((id, i) => [id, i + 1])), ACTS = [null, 'plant', 'defuse', 'reinforce'];
const POS = 500, YAW = 65536 / (Math.PI * 2), PITCH = 20000, OWN = 32 | 128;      // positions in steps of 2 mm. OWN: groups only for the own team
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), byte = (v) => clamp(Math.round(v), 0, 255), short = (v) => clamp(Math.round(v), -32768, 32767);
const W = 28;                                                               // numbers kept per player, grouped as they are sent

// A player as whole numbers. Groups: 1 place [0,1]  2 height [2]  4 aim [3,4]  8 body [5…8]  16 state [9,10]  64 hands [22…24]
// Own team only: 32 health and ammunition [11…13]  128 equipment and money [14…21]
function quantize(p, a, o) {
  a[o] = short(p.x * POS); a[o + 1] = short(p.z * POS); a[o + 2] = short(p.y * POS); a[o + 3] = Math.round(p.yaw * YAW) & 0xffff; a[o + 4] = short(p.pitch * PITCH);
  a[o + 5] = byte(p.c * 100); a[o + 6] = byte(p.pn * 100); a[o + 7] = byte(p.l * 100 + 100); a[o + 8] = byte(p.sp * 20);
  a[o + 9] = (p.al ? 1 : 0) | (p.t ? 2 : 0) | (p.sl & 3) << 2 | (p.rl ? 16 : 0) | (p.ads ? 32 : 0) | (p.cr ? 64 : 0) | (p.sl & 4) << 5; a[o + 10] = INDEX.get(p.w) || 0;
  a[o + 11] = byte(p.hp); a[o + 12] = byte(p.m); a[o + 13] = byte(p.r); a[o + 14] = INDEX.get(p.p0) || 0; a[o + 15] = INDEX.get(p.p1) || 0; a[o + 16] = (p.rf & 3) | (p.br & 3) << 2 | (p.fg & 3) << 4 | (p.fl & 3) << 6; a[o + 17] = INDEX.get(p.pr) || 0;
  a[o + 18] = (p.sm & 3) | (p.fi & 3) << 2 | (p.kt ? 16 : 0); a[o + 19] = byte(p.vs); a[o + 20] = p.mo & 255; a[o + 21] = p.mo >> 8 & 255;
  a[o + 22] = Math.max(0, ACTS.indexOf(p.act)); a[o + 23] = byte(p.ap * 250); a[o + 24] = byte(p.ck * 50);
}
const GROUPS = [[1, 0, 2], [2, 2, 3], [4, 3, 5], [8, 5, 9], [16, 9, 11], [32, 11, 14], [128, 14, 22], [64, 22, 25]];

// One per match, on the server. next(snapshot) once per step, then message(team) for everybody who has the step before, or
// message(team, events) for somebody who does not: events are the ones that person has missed.
export class SnapWriter {
  constructor() { this.now = this.was = null; this.ids = null; this.slow = {}; this.cache = [null, null]; this.v = new DataView(this.buf = new ArrayBuffer(4096)); this.utf = new TextEncoder(); }
  next(s) {
    const n = s.ps.length, id = s.ps.map((p) => p.id), ids = id.join(' '), same = this.now && this.ids === ids, spare = this.was; this.ids = ids; this.s = s; this.cache[0] = this.cache[1] = null;
    this.was = same ? this.now : null; this.now = same && spare ? spare : new Int32Array(n * W);      // another list of players: everybody gets a full message
    for (let i = 0; i < n; i++) quantize(s.ps[i], this.now, i * W);
    const all = this.all = { ph: s.phase, rd: s.round, sc: s.score, sd: s.sides, id, dv: s.dev && { ...s.dev, left: undefined }, zn: s.zn, sk: s.sk }; let d = null;
    for (const k in all) { if (k === 'sk' && this.sk === s.sk) continue; const t = JSON.stringify(all[k]); if (this.slow[k] !== t) { this.slow[k] = t; (d ||= {})[k] = all[k]; } } this.sk = s.sk;      // finishes are never changed in place, and writing them out is most of the work here
    if (s.ev.length) (d ||= {}).ev = s.ev; this.diff = d;
  }
  message(team, missed = null) {
    if (missed || !this.was) return this.write(team, true, { ...this.all, ev: missed ? [...missed, ...this.s.ev] : this.s.ev });
    return this.cache[team] ||= this.write(team, false, this.diff);
  }
  write(team, full, meta) {
    const { v, s, now, was } = this; let o = 0; v.setUint8(0, 1); v.setUint8(1, (full ? 1 : 0) | (meta ? 2 : 0)); v.setUint32(2, s.tick); v.setUint16(6, clamp(Math.round(s.pt * 100), 0, 65535)); v.setUint8(8, s.ps.length); o = 9;
    const nd = s.nd.length > 40 ? s.nd.slice(0, 40) : s.nd; v.setUint8(o++, nd.length); for (const [id, kind, x, y, z] of nd) { v.setUint16(o, id & 0xffff); v.setUint8(o + 2, kind); v.setInt16(o + 3, short(x * POS)); v.setInt16(o + 5, short(y * POS)); v.setInt16(o + 7, short(z * POS)); o += 9; }
    for (let i = 0; i < s.ps.length; i++) {
      const b = i * W, at = o++; let mask = 0; const own = s.ps[i].t === team;
      for (const [bit, from, to] of GROUPS) {
        if (bit & OWN && !own) continue; if (!full) { let d = false; for (let k = b + from; k < b + to; k++) if (now[k] !== was[k]) { d = true; break; } if (!d) continue; }
        mask |= bit; if (bit > 4) for (let k = b + from; k < b + to; k++) v.setUint8(o++, now[k]); else for (let k = b + from; k < b + to; k++) { if (k === b + 3) v.setUint16(o, now[k]); else v.setInt16(o, now[k]); o += 2; }
      }
      v.setUint8(at, mask);
    }
    const head = new Uint8Array(this.buf, 0, o); if (!meta) return head.slice();
    const text = this.utf.encode(JSON.stringify(meta)), out = new Uint8Array(o + text.length); out.set(head); out.set(text, o); return out;
  }
}

// One per connection, in the browser. read(ArrayBuffer) → the same object Sim.snapshot() gives, or null while a full message is still missing.
export class SnapReader {
  constructor() { this.a = null; this.m = {}; this.utf = new TextDecoder(); }
  read(buf) {
    const v = new DataView(buf), f = v.getUint8(1), full = f & 1, tick = v.getUint32(2), pt = v.getUint16(6) / 100, nd = []; let o = 10; if (v.getUint8(0) !== 1 || (!full && !this.a)) return null;
    for (let i = v.getUint8(9); i > 0; i--) { nd.push([v.getUint16(o), v.getUint8(o + 2), v.getInt16(o + 3) / POS, v.getInt16(o + 5) / POS, v.getInt16(o + 7) / POS]); o += 9; }
    if (full) this.a = Array.from({ length: v.getUint8(8) }, () => new Int32Array(W).fill(-1));
    const A = this.a;
    for (const a of A) {
      const mask = v.getUint8(o++);
      for (const [bit, x, y] of GROUPS) { if (!(mask & bit)) continue; if (bit > 4) for (let k = x; k < y; k++) a[k] = v.getUint8(o++); else for (let k = x; k < y; k++) { a[k] = k === 3 ? v.getUint16(o) : v.getInt16(o); o += 2; } }
    }
    let ev = []; if (f & 2) { const d = JSON.parse(this.utf.decode(new Uint8Array(buf, o))); if (d.ev) ev = d.ev; Object.assign(this.m, d); this.m.ev = null; }
    const m = this.m, dv = m.dv, ps = A.map((a, i) => {
      const al = a[9] & 1, own = a[11] >= 0;
      return {
        id: m.id[i], x: a[0] / POS, y: a[2] / POS, z: a[1] / POS, yaw: a[3] > 32767 ? (a[3] - 65536) / YAW : a[3] / YAW, pitch: a[4] / PITCH, c: a[5] / 100, pn: a[6] / 100, l: (a[7] - 100) / 100, sp: a[8] / 20,
        al, t: a[9] >> 1 & 1, sl: a[9] >> 2 & 3 | a[9] >> 5 & 4, rl: a[9] >> 4 & 1, ads: a[9] >> 5 & 1, cr: a[9] >> 6 & 1, w: IDS[a[10] - 1] || 'pistol',
        hp: own ? a[11] : al ? 100 : 0, m: own ? a[12] : 0, r: own ? a[13] : 0, p0: own ? IDS[a[14] - 1] || null : null, p1: own ? IDS[a[15] - 1] || null : null, rf: own ? a[16] & 3 : 0, br: own ? a[16] >> 2 & 3 : 0, fg: own ? a[16] >> 4 & 3 : 0, fl: own ? a[16] >> 6 & 3 : 0, pr: own ? IDS[a[17] - 1] || null : null,
        sm: own ? a[18] & 3 : 0, fi: own ? a[18] >> 2 & 3 : 0, kt: own ? a[18] >> 4 & 1 : 0, vs: own ? a[19] : 0, mo: own ? a[20] | a[21] << 8 : 0,
        act: ACTS[a[22]] || null, ap: a[23] / 250, ck: a[24] / 50,
      };
    });
    return { t: 's', tick, time: tick * DT, phase: m.ph, pt, round: m.rd, score: m.sc, sides: m.sd, dev: dv ? { ...dv, left: Math.max(0, (dv.at - tick) * DT) } : null, zn: m.zn || [], sk: m.sk || {}, nd, ps, ev };
  }
}

// What a person does, as the server expects it: rounded, and without everything that has its usual value.
const r3 = (v) => Math.round(v * 1000) / 1000, r5 = (v) => Math.round(v * 1e5) / 1e5;
export class InputWriter {
  constructor() { this.was = {}; this.text = ''; this.at = 0; }
  // → the text to send, or null if nothing has changed for a moment
  message(i, now) {
    const w = this.was, m = { t: 'in', yaw: r5(i.yaw), pitch: r5(i.pitch) }; for (const k of ['walk', 'ads', 'reload', 'interact']) if (i[k]) m[k] = 1; if (i.lean) m.lean = r3(i.lean);
    for (const k of ['slot', 'tp', 'gadgetSeq', 'meleeSeq', 'stabSeq', 'cookSeq', 'throwSeq', 'loadout', 'sidearm']) if (i[k] !== w[k]) m[k] = w[k] = i[k];
    if (m.meleeSeq || m.stabSeq) m.mv = i.view | 0; if (m.tp !== undefined) w.pos = ''; if (i.pos) { const pos = i.pos.map(r3), h = r3(i.h), k = pos + ',' + h; if (k !== w.pos) { w.pos = k; m.pos = pos; if (h !== 1.8) m.h = h; } }
    if (i.shots?.length) m.shots = i.shots.map(([n, y, p, t]) => [n, r5(y), r5(p), t]);
    const text = JSON.stringify(m); if (text === this.text && now - this.at < 0.1) return null; this.text = text; this.at = now; return text;
  }
}
