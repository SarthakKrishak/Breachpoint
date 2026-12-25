// Tells Bing and the other search engines of IndexNow (https://www.indexnow.org) that the pages are new or changed. Run it after a deployment.
// Bing passes it on to the others. Google does not take part: it reads the sitemap.      node tools/indexnow.mjs
import { Site, INDEXNOW } from '../server/site.js'; import { readFileSync } from 'node:fs';
const site = new Site({ home: JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).homepage }), key = `${site.home}/${INDEXNOW}.txt`, live = await fetch(key).then((r) => r.text(), () => '');
if (live.trim() !== INDEXNOW) { console.log(`${key} is not online yet. Deploy first.`); process.exit(1); }
const r = await fetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify({ host: site.host, key: INDEXNOW, keyLocation: key, urlList: site.list() }) });
console.log(r.status, r.status === 200 || r.status === 202 ? `accepted: ${site.list().join(' ')}` : await r.text()); process.exit(r.ok ? 0 : 1);
