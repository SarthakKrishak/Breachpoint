// Arena badges. Each one shows the wall it is named after, in two tones of the arena's colour.
import { ARENAS, arenaOf } from '/shared/ranks.js';

// c light tone, d dark tone, drawn on a 48 × 48 crest
const FACE = [
  () => `<path fill="C" d="M11 14h26v20H11z"/><path stroke="D" stroke-width="1.6" fill="none" d="M24 14v20M29 14l-2 5 3 3-3 5 2 7"/><circle cx="14.500" cy="17.500" r="1" fill="D"/><circle cx="33.500" cy="30.500" r="1" fill="D"/>`,
  () => `<path fill="C" d="M11 13h26v5.600H11zm0 7.200h26v5.600H11zm0 7.200h26V33H11z"/><path stroke="D" stroke-width="1.300" fill="none" d="M14 15.800h9m4 0h6M16 23h5m5 0h9M14 30.200h12m4 0h4"/>`,
  () => `<path fill="C" d="M11 12.500h12v5.200H11zm14 0h12v5.200H25zM11 19.500h5.500v5.200H11zm7.500 0h11v5.200h-11zm13 0H37v5.200h-5.500zM11 26.500h12v5.200H11zm14 0h12v5.200H25zM16 33.500h16v3.200H16z"/>`,
  () => `<path fill="C" d="M11 13h26v22H11z"/><path stroke="D" stroke-width="1.500" fill="none" d="M11 24h26M24 13v22"/><g fill="D"><circle cx="17.500" cy="18.500" r="1.700"/><circle cx="30.500" cy="18.500" r="1.700"/><circle cx="17.500" cy="29.500" r="1.700"/><circle cx="30.500" cy="29.500" r="1.700"/></g>`,
  () => `<path fill="C" d="M13.500 11h21L38 14.500v19L34.500 37h-21L10 33.500v-19z"/><path fill="D" d="M15 16h18v2.600H15zm0 6.700h18v2.600H15zm0 6.700h18V32H15z"/><g fill="D"><circle cx="13" cy="14" r="1.100"/><circle cx="35" cy="14" r="1.100"/><circle cx="13" cy="34" r="1.100"/><circle cx="35" cy="34" r="1.100"/></g>`,
  () => `<path fill="C" d="M24 9 37 18v12L24 39 11 30V18z"/><path fill="D" d="M24 9v12l-13-3zm0 30V27l13 3zM11 30l7-6-7-6zm26-12-7 6 7 6z" opacity=".55"/><path fill="#fff" opacity=".75" d="m24 19 5.500 5-5.500 5-5.500-5z"/>`,
  () => `<circle cx="24" cy="24" r="13.500" fill="C"/><circle cx="24" cy="24" r="9.500" fill="D"/><g stroke="C" stroke-width="2.600" stroke-linecap="round"><path d="M24 15.500v17M16.600 19.800l14.800 8.400M16.600 28.200l14.800-8.400"/></g><circle cx="24" cy="24" r="3.600" fill="#fff"/><g fill="D"><circle cx="24" cy="12.400" r="1"/><circle cx="24" cy="35.600" r="1"/><circle cx="12.400" cy="24" r="1"/><circle cx="35.600" cy="24" r="1"/></g>`,
  () => `<path fill="C" d="m24 7 3.400 9.200 8.900-4.300-4.300 8.900L41 24l-9 3.200 4.300 8.900-8.900-4.300L24 41l-3.400-9.200-8.900 4.300 4.300-8.900L7 24l9-3.200-4.300-8.900 8.900 4.300z"/><path fill="D" d="m24 15.500 2.600 5.900 5.900 2.600-5.900 2.600-2.600 5.900-2.600-5.900-5.900-2.600 5.900-2.600z"/><circle cx="24" cy="24" r="2.300" fill="#fff"/>`,
];
const CREST = 'M24 1.500 43.500 12.500v23L24 46.500 4.500 35.500v-23z';
export const badge = (i, cls = '') => { const a = ARENAS[i]; if (!a) return ''; return `<svg class="abadge ${cls}" viewBox="0 0 48 48" role="img" aria-label="${a.name} arena"><title>${a.name}</title><path d="${CREST}" fill="${a.dark}"/><path d="${CREST}" fill="none" stroke="${a.color}" stroke-width="2.600"/>${FACE[i]().replace(/"C"/g, `"${a.color}"`).replace(/"D"/g, `"${a.dark}"`)}</svg>`; };
export const arenaName = (i) => (ARENAS[i] ? `<span class="aname" style="color:${ARENAS[i].color}">${ARENAS[i].name}</span>` : '');
// where these points stand: { i, a, next, f: how much of the way to the next arena }
export const standing = (pts) => { const i = arenaOf(pts), a = ARENAS[i], next = ARENAS[i + 1] || null; return { i, a, next, f: next ? (pts - a.at) / (next.at - a.at) : 1 }; };
