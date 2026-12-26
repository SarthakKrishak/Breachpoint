// Compresses the files for the browser ahead of time (npm runs it after an install). A small hosted server would need a long time for it
// while the first player waits. If it fails, the server compresses on demand, so an install never fails because of it.
import { fileURLToPath } from 'node:url'; import { Files } from '../server/files.js';
if (process.env.CF_PAGES) process.exit(0);      // Cloudflare compresses by itself, see build_site.mjs
try { const t = Date.now(), [n, a, b] = await new Files(fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '')).pack(); console.log(`packed ${n} files: ${(a / 1e6).toFixed(1)} MB → ${(b / 1e6).toFixed(1)} MB in ${((Date.now() - t) / 1000).toFixed(1)} s`); } catch (e) { console.warn('packing skipped:', e.message); }
