// Private room screen. The server owns the room; this shows what it says and sends requests.
import { MAPS, MAP_LIST } from '/shared/maps.js';
import { MODES, SIDES } from '/shared/constants.js';
import { badge, arenaName } from './badge.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const MODE = { normal: MODES.normal.name, arena: MODES.arena.name };
const FIELDS = [
  ['gameMode', 'Mode', [['normal', MODE.normal], ['arena', MODE.arena]]],
  ['size', 'Teams', [1, 2, 3, 4, 5].map((n) => [n, `${n}v${n}`])],
  ['mapId', 'Map', [['any', 'Random'], ...MAP_LIST.map((m) => [m, MAPS[m].name])]],
  ['roundsToWin', 'Rounds to win', [3, 5, 7].map((n) => [n, n])],
  ['money', 'Weapons', [[true, 'Buy with money'], [false, 'Free choice']]],
  ['roundTime', 'Round length', [[90, '1:30'], [120, '2:00'], [180, '3:00']]],
  ['botLevel', 'CPU difficulty', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard'], ['elite', 'Elite']]],
];

// Identifies this tab, so a refresh gives you your place back.
function tabKey() {
  try {
    let k = sessionStorage.getItem('bp_key');
    if (!k) sessionStorage.setItem('bp_key', k = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join(''));
    return k;
  } catch { return ''; }
}

export class Room {
  // on = { change(), closed(why), note(text), connect() → promise }
  constructor({ ws, settings, on }) {
    Object.assign(this, { ws, settings, on, p: null, wanted: null, key: tabKey() });
    ws.onRoom = (m) => this.message(m);
    $('rm-opts').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) this.ask('set', { opts: { [b.dataset.k]: JSON.parse(b.dataset.v) } });
    });
    $('rm-teams').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.kick) this.ask('kick', { id: b.dataset.kick }); else if (b.dataset.cpu) this.ask('cpu', { team: +b.dataset.cpu }); else if (b.dataset.nocpu) this.ask('nocpu', { id: b.dataset.nocpu }); else if (b.dataset.team) this.ask('team', { team: +b.dataset.team });
    });
    $('rm-links').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if ('retry' in b.dataset) this.ask('online'); else if (b.dataset.url) this.copy(b); });
    $('rm-swap').addEventListener('click', () => this.ask('swap'));
    $('rm-fill').addEventListener('click', () => this.ask('cpu', { team: -1 })); $('rm-clear').addEventListener('click', () => this.ask('nocpu'));
    $('rm-name').addEventListener('input', (e) => { settings.name = e.target.value.trim() || settings.name; clearTimeout(this.nameT); this.nameT = setTimeout(() => this.ask('name', { name: settings.name }), 400); });
  }

  get me() { return this.p?.members.find((m) => m.id === this.p.you) || null; }
  get host() { return !!this.p && this.p.you === this.p.host; }
  ask(a, more) { this.ws.send({ t: 'party', a, ...more }); }
  create(opts) { this.ask('create', { name: this.settings.name, key: this.key, opts }); }
  join(code) { this.wanted = code; this.ask('join', { code, name: this.settings.name, key: this.key }); }
  leave() { this.ask('leave'); this.forget(); }
  forget() { this.p = this.wanted = null; this.shown = ''; this.address(null); }
  address(code) { const u = new URL(location.href); if (code) u.searchParams.set('room', code); else u.searchParams.delete('room'); if (u.href !== location.href) history.replaceState(null, '', u); }

  message(m) {
    if (m.t === 'partyNote') return this.on.note(m.text);
    if (m.t === 'partyGone') { this.forget(); return this.on.closed(m.why); }
    const first = !this.p;
    this.p = m; this.wanted = m.code; this.address(m.code); this.draw(); this.on.change(first);
  }

  // The invite link, and what to say while there is none.
  invite() {
    const { web, state } = this.p.links, q = `/?room=${this.p.code}`, url = web ? web + q : state ? '' : location.origin + q;
    if (url) return { url, hint: 'Send this link to your friends. It works from anywhere.' };
    if (state === 'missing') return { url, hint: 'Online rooms need the free tool cloudflared on this computer. Install it with: winget install --id Cloudflare.cloudflared', retry: true };
    if (state === 'failed') return { url, hint: 'The online link could not be made. Check your internet connection.', retry: true };
    return { url, hint: 'Making your online link. This takes a few seconds.' };
  }

  async copy(b) {
    let ok = true;
    try { await navigator.clipboard.writeText(b.dataset.url); } catch {      // the clipboard API is missing on plain http addresses
      const t = document.createElement('textarea'); t.value = b.dataset.url; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; } t.remove();
    }
    const label = b.textContent; b.textContent = ok ? 'Copied' : b.dataset.url; setTimeout(() => { if (b.isConnected) b.textContent = label; }, ok ? 1400 : 9000);
  }

  summary() { const o = this.p.opts; return `${o.size}v${o.size} ${MODE[o.gameMode]}, ${o.mapId === 'any' ? 'random map' : MAPS[o.mapId].name}`; }
  // Why the host cannot start yet, or an empty string.
  blocked() {
    const { members, cpus } = this.p, here = (t) => members.some((m) => m.on && m.team === t) || cpus.some((c) => c.team === t);
    return here(0) && here(1) ? '' : 'Both teams need somebody. Invite a friend or add a CPU.';
  }

  draw() {
    const { p, host } = this, o = p.opts, locked = !host || p.running, html = (id, h) => { const el = $(id); if (el._h !== h) { el._h = h; el.innerHTML = h; } };
    $('rm-code').textContent = p.code; $('screen-room').classList.toggle('host', host);
    if (document.activeElement !== $('rm-name')) $('rm-name').value = this.settings.name;
    const inv = this.invite(); $('rm-hint').textContent = inv.hint;
    html('rm-links', inv.url ? `<button class="btn" data-url="${esc(inv.url)}" title="${esc(inv.url)}">Copy invite link</button>` : inv.retry ? '<button class="btn" data-retry>Try again</button>' : '<button class="btn" disabled>Getting link…</button>');
    // the settings belong to the host; everybody else sees the teams and what will be played
    html('rm-opts', !host ? '' : FIELDS.filter(([k]) => (k !== 'botLevel' || p.cpus.length) && (k !== 'money' || o.gameMode === 'normal')).map(([k, l, vs]) => `<div class="field"><label>${l}</label><div class="seg${vs.length > 4 && k === 'mapId' ? ' wrap' : ''}">${vs.map(([v, t]) => `<button data-k="${k}" data-v='${JSON.stringify(v)}' class="${o[k] === v ? 'on' : ''}" aria-pressed="${o[k] === v}"${locked ? ' disabled' : ''}>${t}</button>`).join('')}</div></div>`).join(''));
    const arena = o.gameMode === 'arena', side = (t) => {
      const list = p.members.filter((m) => m.team === t), cpus = p.cpus.filter((c) => c.team === t), q = t ? 'def' : 'atk', rows = list.map((m) => `<li class="${m.id === p.you ? 'me' : ''} ${m.on ? '' : 'off'}">${badge(m.ar)}<div><b>${esc(m.name)}</b>${arenaName(m.ar)}</div>${m.id === p.host ? '<small>Host</small>' : ''}<span>${!m.on ? 'Reconnecting' : m.playing ? 'In match' : m.ping ? `${m.ping} ms` : ''}</span>${host && m.id !== p.you ? `<button data-kick="${m.id}" title="Remove ${esc(m.name)}" aria-label="Remove ${esc(m.name)}">×</button>` : ''}</li>`);
      for (const c of cpus) rows.push(`<li class="cpu"><img src="/assets/ui/face_${q}.webp" alt=""><div><b>${esc(c.name)}</b><em>CPU, ${o.botLevel}</em></div><span></span>${host && !p.running ? `<button data-nocpu="${c.id}" title="Remove this CPU" aria-label="Remove CPU ${esc(c.name)}">×</button>` : ''}</li>`);
      for (let i = list.length + cpus.length; i < o.size; i++) { const first = i === list.length + cpus.length, join = this.me?.team !== t && first; rows.push(p.running || (!join && !host) ? '<li class="free"><span>Empty</span></li>' : `<li class="free">${join ? `<button data-team="${t}">Join this team</button>` : ''}${host ? `<button data-cpu="${t}">Add CPU</button>` : ''}</li>`); }
      return `<div class="rteam ${q}"><h3>${arena ? (t ? 'Bravo team' : 'Alpha team') : SIDES[q].name}${arena ? '' : `<small>${t ? 'hold the sites first' : 'bring the device first'}</small>`}</h3><ul>${rows.join('')}</ul></div>`;
    };
    html('rm-teams', side(0) + side(1));
    const no = p.running ? '' : this.blocked(), go = $('rm-go'); $('rm-host').classList.toggle('hidden', !host || p.running); $('rm-clear').disabled = !p.cpus.length; $('rm-fill').disabled = p.members.length + p.cpus.length >= o.size * 2;
    go.textContent = p.running ? 'Join match' : 'Start match'; go.classList.toggle('hidden', !p.running && !host); go.disabled = !p.running && !!no;
    $('rm-sum').textContent = p.running ? 'A match is being played' : host ? no || this.summary() : `${this.summary()}. Waiting for the host to start.`;
  }
}
