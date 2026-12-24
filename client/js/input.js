// Keyboard, mouse and pointer lock. The game asks for actions ("reload"), never for keys, so every key, mouse button and
// the wheel can be rebound.
export const BINDS = {
  fire: ['Fire', 'Mouse0'], aim: ['Aim down sight', 'Mouse2'], swap: ['Next weapon', 'WheelDown'], prev: ['Previous weapon', 'WheelUp'],
  forward: ['Move forward', 'KeyW'], back: ['Move back', 'KeyS'], left: ['Move left', 'KeyA'], right: ['Move right', 'KeyD'],
  jump: ['Jump / vault', 'Space'], crouch: ['Crouch', 'KeyC'], prone: ['Prone', 'KeyZ'], walk: ['Walk quietly', 'ShiftLeft'],
  leanL: ['Lean (peek) left', 'KeyQ'], leanR: ['Lean (peek) right', 'KeyE'], reload: ['Reload', 'KeyR'], use: ['Use (plant, defuse, reinforce, take)', 'KeyF'],
  gadget: ['Breach charge', 'KeyG'], melee: ['Quick strike', 'KeyV'], primary: ['Primary weapon', 'Digit1'], secondary: ['Sidearm', 'Digit2'],
  knife: ['Knife', 'Digit3'], frag: ['Frag grenade', 'Digit4'], flash: ['Flashbang', 'Digit5'], smoke: ['Smoke grenade', 'Digit6'], burn: ['Fire grenade', 'Digit7'], mode: ['Fire mode', 'KeyX'], loadout: ['Buy menu and sights', 'KeyB'], score: ['Scoreboard', 'Tab'],
};
export const keyName = (c) => ({ Space: 'Space', ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift', ControlLeft: 'L-Ctrl', ControlRight: 'R-Ctrl', AltLeft: 'L-Alt', Tab: 'Tab', CapsLock: 'Caps', Backquote: '`', Enter: 'Enter', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Mouse0: 'Left mouse', Mouse2: 'Right mouse', Mouse1: 'Middle mouse', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5', WheelUp: 'Wheel up', WheelDown: 'Wheel down' }[c] || c.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num '));
export const BIND_GROUPS = [
  ['Movement', ['forward', 'back', 'left', 'right', 'jump', 'crouch', 'prone', 'walk', 'leanL', 'leanR']],
  ['Combat', ['fire', 'aim', 'reload', 'mode', 'melee', 'primary', 'secondary', 'knife', 'swap', 'prev']],
  ['Equipment and match', ['use', 'gadget', 'frag', 'flash', 'smoke', 'burn', 'loadout', 'score']],
];

export class Input {
  constructor(canvas, settings) {
    this.canvas = canvas; this.settings = settings; this.held = new Set(); this.dx = this.dy = 0; this.pressed = false; this.handlers = {}; this.enabled = false; this.capture = null;
    this.rebuild();
    const press = (code, e) => { const a = this.map.get(code); if (a) this.held.add(a); if (a === 'fire') { this.pressed = true; this.emit('click'); } if (a === 'aim') this.emit('aim'); this.emit('key', a || null, code); void e; };
    const release = (code) => { const a = this.map.get(code); if (a) { this.held.delete(a); this.emit('up', a); } }, take = (code) => { const f = this.capture; this.capture = null; f(code); };
    document.addEventListener('keydown', (e) => {
      if (this.capture) { e.preventDefault(); take(e.code === 'Escape' ? null : e.code); return; }
      if (!this.enabled || (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName))) return;
      // during a match no key may reach the browser (Ctrl+S, F5, Space-scroll …); Ctrl+W needs the Keyboard Lock API, see main.js
      if (e.code !== 'F11' && e.code !== 'F12') e.preventDefault();
      if (!e.repeat) press(e.code, e);
    });
    document.addEventListener('keyup', (e) => release(e.code));
    window.addEventListener('blur', () => { if (!window.__bpNoLock) this.clear(); });
    document.addEventListener('mousedown', (e) => {
      if (this.capture) { e.preventDefault(); this.swallow = performance.now(); take('Mouse' + e.button); return; }
      if (!this.enabled || !this.locked) return;
      if (e.button) e.preventDefault(); press('Mouse' + e.button, e);
    });
    // without preventDefault the side buttons would go back a page
    document.addEventListener('mouseup', (e) => { if (e.button > 2 && (this.enabled || this.swallow)) e.preventDefault(); release('Mouse' + e.button); if (this.swallow) setTimeout(() => { this.swallow = 0; }, 60); });
    // the press that chose a new button must not also click whatever is under the pointer
    for (const ev of ['click', 'auxclick']) document.addEventListener(ev, (e) => { if (performance.now() - (this.swallow || -9999) < 600) { this.swallow = 0; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    document.addEventListener('contextmenu', (e) => { if (this.enabled || performance.now() - (this.swallow || -9999) < 600) e.preventDefault(); });
    document.addEventListener('mousemove', (e) => { if (!this.locked || Math.abs(e.movementX) > 600 || Math.abs(e.movementY) > 600) return; this.dx += e.movementX; this.dy += e.movementY; });      // some browsers report rare huge jumps
    document.addEventListener('wheel', (e) => {
      if (!e.deltaY) return; const code = e.deltaY < 0 ? 'WheelUp' : 'WheelDown'; if (this.capture) { take(code); return; } if (!this.enabled || !this.locked) return;
      if (this.map.get(code)) { press(code, e); clearTimeout(this.wheelT); this.wheelT = setTimeout(() => { release('WheelUp'); release('WheelDown'); }, 60); } else this.emit('key', 'swap', code);
    }, { passive: true });
    document.addEventListener('pointerlockchange', () => { if (!this.locked) this.clear(); this.emit('lock', this.locked); });
  }
  rebuild() { this.map = new Map([['ControlLeft', 'crouch']]); for (const k in BINDS) this.map.set((this.settings.binds || {})[k] || BINDS[k][1], k); }
  code(a) { return (this.settings.binds || {})[a] || BINDS[a][1]; }
  clear() { this.held.clear(); this.pressed = false; }
  get locked() { return document.pointerLockElement === this.canvas || !!window.__bpNoLock; }

  // Chrome refuses to lock again for about a second after Esc, so a refused request is tried again while still wanted
  async lock() {
    this.want = true;
    for (let i = 0; i < 6 && this.want && !this.locked; i++) {
      try { await this.canvas.requestPointerLock({ unadjustedMovement: true }); } catch (e) { if (e && e.name === 'NotSupportedError') { try { await this.canvas.requestPointerLock(); } catch { /* retried */ } } }
      if (this.locked) return true; await new Promise((r) => setTimeout(r, 300));
    }
    if (this.want && !this.locked) this.emit('lockfail'); return this.locked;
  }
  unlock() { this.want = false; if (document.pointerLockElement) document.exitPointerLock(); }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
  off() { this.handlers = {}; }
  emit(ev, a, b) { for (const fn of this.handlers[ev] || []) fn(a, b); }
  down(a) { return this.held.has(a); }
}
