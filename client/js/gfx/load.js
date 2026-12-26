// fetch that tries three times before giving up, so one dropped request does not stop a match from loading.
// A host that does not compress models and light gets them compressed already (tools/build_site.mjs); 1f 8b is how gzip begins.
const unpack = (b) => { const h = new Uint8Array(b, 0, Math.min(2, b.byteLength)); return h[0] === 0x1f && h[1] === 0x8b ? new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : b; };
export async function get(url) {
  for (let i = 1; ; i++) {
    try { const r = await fetch(url); if (!r.ok) throw Object.assign(new Error(`${url}: ${r.status}`), { fatal: r.status === 404 }); return await unpack(await r.arrayBuffer()); }
    catch (e) { if (i === 3 || e.fatal) throw e; await new Promise((r) => setTimeout(r, 350 * i)); }
  }
}
