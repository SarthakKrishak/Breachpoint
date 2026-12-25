// Visitor numbers and heatmaps of the menu with Microsoft Clarity (https://clarity.microsoft.com). Only loaded when the server has a CLARITY_ID.
// It sees the menu and nothing else. During a match it is stopped: the display changes every frame, and following that would cost frame time.
// In rooms it is stopped too, because they show the names of other people.
let S = null, cfg = null, need = false, on = false, open = false;
const call = (...a) => window.clarity(...a), ok = () => S.usage && (S.usageAsked || !need);

// Clarity's tag asks to start at once. This keeps its settings and lets `settle` decide.
function stub(...a) {
  stub.q ||= []; if (a[0] !== 'start') { stub.q.push(a); return; }
  if (cfg) { if (stub.q.some((x) => x[0] === 'start')) stub.q.push(a); else stub.q.unshift(a); return; }
  cfg = a[1]; need = cfg.track === false; cfg.drop = [...(cfg.drop || []), 'room']; stub.q.push(a); queueMicrotask(() => { stub.q = stub.q.filter((x) => x !== a); settle(); S.ready(); });      // track is off where the law wants a yes first
}
function settle() {
  if (!cfg) return; const want = open && ok(); if (want === on) return; on = want;
  if (on) { cfg.track = true; call('start', cfg); call('consentv2', { ad_Storage: 'denied', analytics_Storage: 'granted' }); } else call('stop');
}

// s: { usage, usageAsked } are live settings, ready() is called once Clarity has answered (never with an ad blocker)
export function init(id, s) {
  S = s; window.clarity = stub; const t = document.createElement('script'); t.async = true; t.src = 'https://www.clarity.ms/tag/' + id; document.head.append(t);
}
// another screen: a new page for Clarity when the address changes. see: whether it may be recorded
export function screen(see, to) { if (to && on) { on = false; call('stop'); } if (to) history.replaceState(null, '', to); open = see; settle(); }
export function tell(name, tags = {}) { if (!cfg || !ok()) return; for (const [k, v] of Object.entries(tags)) if (v !== undefined) call('set', k, String(v)); call('event', name); }
// after the answer to the question, or a change in the settings. No means: stop, and forget what was stored
export function changed() {
  settle(); if (S.usage) return;
  const h = location.hostname.split('.'); for (const c of ['_clck', '_clsk']) for (let i = -1; i < h.length - 1; i++) document.cookie = `${c}=; max-age=0; path=/${i < 0 ? '' : '; domain=' + h.slice(i).join('.')}`;
}
