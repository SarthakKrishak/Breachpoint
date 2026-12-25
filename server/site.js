// What search engines, AI assistants and link previews read: the head of the start page, four plain pages about the game, and the
// files crawlers ask for. Most AI crawlers do not run scripts, and Google may have no WebGL, so everything here is finished HTML.
// Numbers and names come from the game's own data, so these pages cannot disagree with it.
import { WEAPONS, NADES, OPTICS, PRIMARIES, SIDEARMS, TIMING, BOT_LEVELS, SIDES } from '../shared/constants.js';
import { MAPS } from '../shared/maps.js'; import { PRICES, VEST, KIT_TIME } from '../shared/economy.js'; import { ARENAS } from '../shared/ranks.js'; import { BINDS, BIND_GROUPS, keyName } from '../client/js/input.js';

const maps = Object.values(MAPS), guns = Object.values(WEAPONS).filter((w) => w.cal), UPDATED = '2026-12-25';      // change the date with the texts
const NAME = 'Breachpoint', TAGLINE = 'Free tactical FPS in your browser';
const ABOUT = `Breachpoint is a free tactical first-person shooter that runs in your web browser. Two teams of up to five fight round by round over two sites, with one life each, on maps whose walls you can break. There is nothing to download and no account to create.`;
export const INDEXNOW = '7c1f0b52e9d84a3fb6a05d27c3e8914a';      // proves to Bing and others that a notice comes from this site. Public by design.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const list = (a) => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`, low = (s) => s.toLowerCase().replace(/\bpdw\b/, 'PDW'), cap = (s) => s[0].toUpperCase() + s.slice(1);

const QA = [
  ['Is Breachpoint free?', 'Yes. The whole game is free, there is nothing to buy in it, and it shows no ads. The money in a match is only for that match.'],
  ['Do I need to download or install anything?', 'No. Open the website and press Go. It works in a current desktop browser with WebGL 2, such as Chrome, Edge or Firefox. You do not need an account either.'],
  ['Can I play with friends?', `Yes. Choose Play with friends, create a room and send the link or the five-letter code. Rooms work for 1v1, 2v2, 3v3 and 5v5. Empty places can stay empty or be filled with bots, and your friends can be anywhere.`],
  ['Can I play alone?', `Yes. The bots can be ${list(Object.keys(BOT_LEVELS))}. They hold angles, lean around corners, throw smoke, trade kills and change their plan. Training puts you alone on a map with targets that stand still, walk or shoot back.`],
  ['Is it like Counter-Strike or Rainbow Six Siege?', 'It borrows from both kinds of game. Buying weapons each round, planting a device and learning spray patterns will feel familiar if you know Counter-Strike. Breaking walls, reinforcing them and leaning around corners will if you know Rainbow Six Siege. Breachpoint is an independent project and has no connection to either.'],
  ['Does it run on a laptop without a graphics card?', 'It is made to. Choose the quality Low for integrated graphics. The game can also lower its resolution by itself to hold the frame rate.'],
  ['Can I play on a phone or tablet?', 'No. You need a keyboard and a mouse.'],
  ['Is there a ranking?', `Yes. Ranked matches and private rooms with real players on both teams move you through eight arenas: ${list(ARENAS.map((a) => a.name))}. Each has its own badge and unlocks weapon finishes.`],
];

const about = () => `<h1>What is Breachpoint?</h1>
<p class="lead">${ABOUT}</p>
<img class="wide" src="/assets/share.jpg" width="1200" height="630" alt="Breachpoint: an operator with a rifle in the warehouse district Nightfall">
<dl class="facts"><div><dt>Genre</dt><dd>Tactical first-person shooter</dd></div><div><dt>Platform</dt><dd>Web browser on a computer</dd></div><div><dt>Price</dt><dd>Free</dd></div><div><dt>Players</dt><dd>1 to 10, online or against bots</dd></div><div><dt>Maps</dt><dd><a href="/maps">${list(maps.map((m) => m.name))}</a></dd></div><div><dt>Weapons</dt><dd><a href="/weapons">${guns.length} guns, a knife and four grenades</a></dd></div></dl>
<h2>What makes it different</h2>
<ul><li><b>Walls are part of the fight.</b> Shoot a line of sight through drywall, open a doorway with a breach charge, or reinforce a wall so nobody gets through.</li>
<li><b>Every round costs money.</b> You buy weapons, armour and grenades from what you earned, so a lost round can be the time to save.</li>
<li><b>Guns behave like guns.</b> Bullets lose speed and damage with distance, pass through thin wood and plaster, and every automatic gun has its own spray pattern to learn.</li>
<li><b>Bots play with a plan.</b> They split up, fake an attack, watch corners and come back together to retake a site.</li>
<li><b>It starts in the browser.</b> No launcher, no install, no account. A link is enough to bring a friend into your room.</li></ul>
<h2>Ways to play</h2>
<ul><li><b>Breach</b> is the main mode. The ${SIDES.atk.name} plant a device at site A or B, the ${SIDES.def.name} stop them, and the teams swap sides at half time.</li>
<li><b>Showdown</b> is short and direct: both teams grab a weapon from a table and fight until one is left.</li>
<li><b>Ranked</b> finds other players and fills empty seats with bots. <b>Rooms</b> are for you and your friends. <b>Practice</b> and <b>Training</b> need nobody else.</li></ul>
<p>The rules, the keys and some advice are on <a href="/how-to-play">How to play</a>.</p>
<h2>Questions</h2>${QA.map(([q, a]) => `\n<h3>${q}</h3><p>${a}</p>`).join('')}
<h2>Other games with this name</h2>
<p>Several games are called Breachpoint, among them titles on Steam, Roblox and itch.io. This page is about the browser game at {HOST}. It has nothing to do with the others.</p>`;

const mapPage = () => `<h1>Breachpoint maps</h1>
<p class="lead">Breachpoint has ${maps.length} maps: ${list(maps.map((m) => m.name))}. Each has two sites, several ways into both of them, and walls you can break. Every map works in Breach and in Showdown, from 1v1 to 5v5.</p>${maps.map((m) => { const [a, b, c, d] = m.bounds; return `
<section id="${m.id}"><h2>${m.name}</h2><img class="wide" src="/assets/ui/${m.id}.webp" width="1920" height="1080" loading="lazy" alt="${esc(`The Breachpoint map ${m.name}`)}"><p>${esc(m.desc)}</p><p class="dim">${c - a} × ${d - b} metres, sites A and B, ${m.softWalls.length} breakable walls and barricades.</p></section>`; }).join('')}`;

const price = (w) => PRIMARIES.includes(w.id) || SIDEARMS.includes(w.id) ? (PRICES[w.id] ? '$' + PRICES[w.id].toLocaleString('en-US') : 'Free') : 'Showdown and training only';
const table = (L) => `<div class="scroll"><table><thead><tr><th></th><th>Weapon</th><th>Damage</th><th>Rounds per minute</th><th>Magazine</th><th>Price</th><th>Sights</th></tr></thead><tbody>${L.map((w) => `
<tr id="${w.id}"><td><img src="/assets/ui/${w.id}.webp" width="120" height="47" loading="lazy" alt="${w.name}"></td><th scope="row">${w.name}<small>${cap(low(w.cls))}, ${w.cal}</small></th><td>${w.damage}${w.pellets > 1 ? ` × ${w.pellets}` : ''}</td><td>${w.rpm}</td><td>${w.mag}</td><td>${price(w)}</td><td>${list(w.optics.map((o) => OPTICS[o].name))}</td></tr>`).join('')}</tbody></table></div>`;
const weapons = () => `<h1>Breachpoint weapons</h1>
<p class="lead">Breachpoint has ${guns.length} guns, a knife and four grenades. You start with the ${WEAPONS.pistol.name} and buy the rest with the money you earn in the match. Damage is for one hit to the body at close range${guns.some((w) => w.pellets > 1) ? ', and shotguns fire several pellets at once' : ''}. Hits to the head do far more.</p>
<h2>Rifles, submachine guns and shotguns</h2>${table(guns.filter((w) => w.slot === 0).sort((a, b) => PRICES[a.id] - PRICES[b.id]))}
<h2>Sidearms</h2>${table(guns.filter((w) => w.slot === 1))}
<h2>Knife</h2><p>Everybody carries one. You run faster with it in hand, a slash is quick, a stab is stronger, and a stab in the back kills.</p>
<h2>Grenades</h2><ul>
<li><b>Frag grenade</b> ($${PRICES.frag}): goes off ${NADES.frag.fuse} seconds after the pin is out, hurts everybody within ${NADES.frag.radius} metres and opens walls.</li>
<li><b>Flashbang</b> ($${PRICES.flash}): blinds everybody who looks at it, for up to ${NADES.flash.blind} seconds.</li>
<li><b>Smoke grenade</b> ($${PRICES.smoke}): hides everything in and behind it, from bots as well. It flows around corners.</li>
<li><b>Fire grenade</b> ($${PRICES.fire}): burns where it lands and keeps people out. Smoke puts it out.</li></ul>
<h2>Equipment</h2><ul><li><b>Body armour</b> ($${PRICES.vest}): takes ${Math.round((1 - VEST.keep) * 100)} percent off hits to the body, but does not protect the head.</li><li><b>Defuse kit</b> ($${PRICES.kit}): cuts defusing from ${TIMING.defuseTime} to ${KIT_TIME} seconds.</li></ul>`;

// The rules are written once, in the game's own guide. Key names are filled in with the defaults.
const rules = (index) => {
  const text = /<div class="guide">([^]*?)<div><h3>Keys<\/h3>/.exec(index)?.[1] || ''; if (!text) throw new Error('the guide was not found in index.html');
  return text.replace(/<kbd data-key="(\w+)"><\/kbd>/g, (m, k) => `<kbd>${esc(keyName(BINDS[k][1]))}</kbd>`).replace(/<(\/?)h3>/g, '<$1h2>').replace(/<\/?div>/g, '').trim();
};
const howTo = (index) => `<h1>How to play Breachpoint</h1>
<p class="lead">Breachpoint is played in short rounds with one life each. One team attacks two sites, the other defends them. This page explains the rules, the money, the walls and the keys.</p>
${rules(index)}
<h2>Keys</h2><p>You can change every key and mouse button under Controls.</p>${BIND_GROUPS.map(([t, L]) => `<h3>${t}</h3><dl class="keys">${L.map((k) => `<div><dt>${esc(BINDS[k][0])}</dt><dd><kbd>${esc(keyName(BINDS[k][1]))}</kbd></dd></div>`).join('')}</dl>`).join('')}`;

const PAGES = {
  '/about': ['About', 'What is Breachpoint? The free browser FPS explained', 'Breachpoint is a free tactical shooter for the browser: breakable walls, buy rounds, 1v1 to 5v5 with friends or bots, no download and no account.', about],
  '/how-to-play': ['How to play', 'How to play Breachpoint: rules, money, walls and controls', 'The rules of Breachpoint: planting and defusing, money, breaking and reinforcing walls, grenades, recoil, leaning and all default keys.', howTo],
  '/maps': ['Maps', `Breachpoint maps: ${list(maps.map((m) => m.name))}`, `The ${maps.length} maps of the free browser shooter Breachpoint with pictures, sizes and breakable walls: ${list(maps.map((m) => m.name))}.`, mapPage],
  '/weapons': ['Weapons', `Breachpoint weapons: all ${guns.length} guns with damage and price`, `Every weapon in the free browser shooter Breachpoint: damage, rate of fire, magazine, price and sights of all ${guns.length} guns, plus knife and grenades.`, weapons],
};

export class Site {
  // home: the public address, always the same one, so that copies under other addresses do not compete with it
  constructor({ home, google = '', bing = '' }) {
    this.home = home.replace(/\/+$/, ''); this.host = new URL(this.home).host;
    const tag = (name, v) => /^[\w-]{10,120}$/.test(v) ? `<meta name="${name}" content="${v}">\n` : ''; this.proof = tag('google-site-verification', google) + tag('msvalidate.01', bing);
  }

  head(path, title, about, data) {
    const url = this.home + path, img = this.home + '/assets/share.jpg';
    return `<title>${esc(title)}</title>\n<meta name="description" content="${esc(about)}">\n<link rel="canonical" href="${url}">\n<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">\n${path === '/' ? this.proof : ''}`
      + `<meta property="og:type" content="website">\n<meta property="og:site_name" content="${NAME}">\n<meta property="og:title" content="${esc(title)}">\n<meta property="og:description" content="${esc(about)}">\n<meta property="og:url" content="${url}">\n<meta property="og:image" content="${img}">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta property="og:image:alt" content="Breachpoint, a free tactical FPS in the browser">\n<meta name="twitter:card" content="summary_large_image">\n`
      + `<link rel="icon" href="/assets/icon-96.png" sizes="96x96" type="image/png">\n<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="/assets/icon-180.png">\n<link rel="manifest" href="/site.webmanifest">\n<script type="application/ld+json">${json({ '@context': 'https://schema.org', '@graph': data })}</script>`;
  }

  // no ratings in here: the game has none, and inventing some would be against the rules of every search engine
  game() {
    return {
      '@type': ['VideoGame', 'WebApplication'], '@id': this.home + '/#game', name: NAME, alternateName: ['BREACHPOINT', 'Breachpoint FPS', 'Breachpoint browser game'], url: this.home + '/', description: ABOUT, image: [this.home + '/assets/share.jpg', ...maps.map((m) => `${this.home}/assets/ui/${m.id}.webp`)],
      genre: ['Tactical shooter', 'First-person shooter'], applicationCategory: 'GameApplication', gamePlatform: 'Web browser', operatingSystem: 'Windows, macOS, Linux, ChromeOS', browserRequirements: 'Needs JavaScript, WebGL 2, a keyboard and a mouse', playMode: ['SinglePlayer', 'MultiPlayer', 'CoOp'], numberOfPlayers: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 10 },
      inLanguage: 'en', isAccessibleForFree: true, offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD', availability: 'https://schema.org/InStock' }, gameLocation: maps.map((m) => ({ '@type': 'Place', name: m.name, description: m.desc })),
    };
  }

  // the start page: `index` holds the mark <!-- site --> where the head goes
  start(index) {
    return index.replace('<!-- site -->', () => this.head('/', `${NAME}: ${TAGLINE.toLowerCase().replace('fps', 'FPS')}`, 'Breachpoint is a free tactical shooter in your browser. Break walls, plant the device and play 1v1 to 5v5 with friends or bots. No download, no account.', [
      { '@type': 'WebSite', '@id': this.home + '/#site', name: NAME, alternateName: ['Breachpoint FPS', this.host], url: this.home + '/', inLanguage: 'en' }, this.game()]));
  }

  // everything else as [address, type, text]. extra: tags and texts for the visitor numbers, if they are switched on
  files(index, extra = { head: '', body: '' }) {
    const links = (at) => Object.entries(PAGES).map(([p, [n]]) => `<a href="${p}"${p === at ? ' aria-current="page"' : ''}>${n}</a>`).join('');
    const out = Object.entries(PAGES).map(([p, [name, title, about, body]]) => [p, 'text/html; charset=utf-8', `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${this.head(p, title, about, [{ '@type': 'WebPage', '@id': this.home + p, url: this.home + p, name: title, description: about, dateModified: UPDATED, inLanguage: 'en', isPartOf: { '@type': 'WebSite', '@id': this.home + '/#site', name: NAME, url: this.home + '/' }, about: this.game() }, { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: NAME, item: this.home + '/' }, { '@type': 'ListItem', position: 2, name }] }])}
<meta name="theme-color" content="#101214">
<link rel="preload" href="/assets/fonts/saira.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/site.css">
${extra.head}</head>
<body>
<header><a class="wordmark" href="/" aria-label="Breachpoint, start page">BREACH<i></i>POINT</a><nav aria-label="Pages">${links(p)}</nav><a class="go" href="/play">Play now</a></header>
<main>
${body(index).replaceAll('{HOST}', this.host)}
<p class="end"><a class="go" href="/play">Play Breachpoint now</a><span>Free, in this browser, without an account.</span></p>
</main>
<footer><nav aria-label="More">${links(p)}<a href="/">Start page</a><a href="/assets/CREDITS.md">Credits</a></nav></footer>
${extra.body}</body>
</html>
`]);
    const urls = this.list();
    // everybody may read everything. One group for all, so a rule can never be missing for one of them.
    out.push(['/robots.txt', 'text/plain; charset=utf-8', `# Search engines and AI assistants are welcome here.\n${['*', 'Googlebot', 'Google-Extended', 'Bingbot', 'OAI-SearchBot', 'ChatGPT-User', 'GPTBot', 'PerplexityBot', 'Perplexity-User', 'Claude-SearchBot', 'Claude-User', 'ClaudeBot', 'Applebot', 'Applebot-Extended', 'DuckAssistBot', 'Amazonbot', 'meta-externalagent', 'MistralAI-User', 'CCBot'].map((b) => `User-agent: ${b}`).join('\n')}\nAllow: /\nDisallow: /stats\nDisallow: /health\n\nSitemap: ${this.home}/sitemap.xml\n`]);
    out.push(['/sitemap.xml', 'application/xml; charset=utf-8', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${u}</loc><lastmod>${UPDATED}</lastmod></url>`).join('\n')}\n</urlset>\n`]);
    out.push(['/llms.txt', 'text/plain; charset=utf-8', `# ${NAME}\n\n> ${ABOUT}\n\nPlay it at ${this.home}/\n\n## Facts\n\n- Price: free, no ads, nothing to buy\n- Platform: desktop web browser with WebGL 2, keyboard and mouse\n- Players: 1v1, 2v2, 3v3 and 5v5, online, with friends in private rooms, or against bots\n- Modes: Breach (plant or defuse a device, with money and buy rounds) and Showdown (team elimination)\n- Maps: ${maps.map((m) => m.name).join(', ')}\n- Weapons: ${guns.map((w) => `${w.name} (${low(w.cls)})`).join(', ')}, a knife and four grenades\n\n## Pages\n\n${Object.entries(PAGES).map(([p, [n, , a]]) => `- [${n}](${this.home}${p}): ${a}`).join('\n')}\n\n## Questions\n\n${QA.map(([q, a]) => `### ${q}\n\n${a}`).join('\n\n')}\n\n## Other games with this name\n\nSeveral games are called Breachpoint, among them titles on Steam, Roblox and itch.io. This is the browser game at ${this.host}. It has nothing to do with the others.\n`]);
    out.push(['/site.webmanifest', 'application/manifest+json', JSON.stringify({ name: NAME, short_name: NAME, description: ABOUT, start_url: '/', scope: '/', display: 'standalone', background_color: '#101214', theme_color: '#101214', categories: ['games'], icons: [192, 512].map((s) => ({ src: `/assets/icon-${s}.png`, sizes: `${s}x${s}`, type: 'image/png' })) })]);
    out.push([`/${INDEXNOW}.txt`, 'text/plain; charset=utf-8', INDEXNOW]);
    return out;
  }

  list() { return ['/', ...Object.keys(PAGES)].map((p) => this.home + p); }
}
