// fetch that tries three times before giving up, so one dropped request does not stop a match from loading
export async function get(url) {
  for (let i = 1; ; i++) {
    try { const r = await fetch(url); if (!r.ok) throw Object.assign(new Error(`${url}: ${r.status}`), { fatal: r.status === 404 }); return await r.arrayBuffer(); }
    catch (e) { if (i === 3 || e.fatal) throw e; await new Promise((r) => setTimeout(r, 350 * i)); }
  }
}
