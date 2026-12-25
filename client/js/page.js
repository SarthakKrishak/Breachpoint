// Visitor numbers on the plain pages around the game, with the same question and the same answer as in the menu (see usage.js)
const id = document.querySelector('meta[name="clarity"]')?.content, $ = (q) => document.getElementById(q), read = () => { try { const s = JSON.parse(localStorage.getItem('bp_settings')); return s && typeof s === 'object' && !Array.isArray(s) ? s : {}; } catch { return {}; } };
if (id && !navigator.globalPrivacyControl && navigator.doNotTrack !== '1') {
  let s = read(), usage = null; const answer = (yes) => { s = { ...read(), usage: yes, usageAsked: true }; try { localStorage.setItem('bp_settings', JSON.stringify(s)); } catch { /* private window */ } $('ask').classList.add('hidden'); usage?.changed(); };
  $('ask-yes').addEventListener('click', () => answer(true)); $('ask-no').addEventListener('click', () => answer(false));
  import('./usage.js').then((m) => { usage = m; m.init(id, { get usage() { return s.usage !== false; }, get usageAsked() { return s.usageAsked === true; }, ready: () => $('ask').classList.toggle('hidden', s.usageAsked === true) }); m.screen(true); }).catch(() => { /* blocked by the visitor's browser: fine */ });
}
