# BREACHPOINT

A tactical FPS that runs in the browser: short rounds, one life each, buy rounds, walls you can shoot through, breach or reinforce, smoke and fire, and guns with real optics. Four maps: Nightfall, Dune Outpost, Highrise and Breakwater. There is no install for players and no build step.

## Run

```bash
npm install
npm start          # http://localhost:3000   (PORT=8080 npm start for another port)
```

## Play with friends

1. Play → Play with friends → **Create room**. Pick 1v1 to 5v5, map and mode, and add CPUs to empty places if you like. Only the host sees these settings.
2. Press **Copy invite link** and send it, or tell your friends the five-letter code. They only need a desktop browser.
3. Choose teams, then the host presses **Start match**. It waits until everybody has loaded.

Rooms are online: friends can be anywhere. When you play on your own computer, creating a room opens a free Cloudflare quick tunnel and puts its address in the invite link. No account is needed, only the tool itself, once: `winget install --id Cloudflare.cloudflared`. The address changes each time, and it closes ten minutes after the last room or when the server stops. Until then anyone with it can open the game. Your computer must stay on during the match.

To run the game permanently, put it on a server near the players. Invite links use the address the players opened, and no tunnel is needed.

### Website and game server apart (free, the website is always awake)

A free server sleeps when nobody plays, and a visitor would have to wait for it or see an error page. So the website lies somewhere else as plain files, and only online matches use the server. Menu, bots and training always work. The server wakes when somebody looks at the online options, opens an invite link or searches for a match; the game shows that it is starting and offers a match against bots meanwhile. It lets go of the server two minutes after the last online match or room, because every open connection keeps a free server awake and uses up its hours.

- **Website: Cloudflare Pages.** Build `npm run site`, output folder `dist`, environment `NODE_VERSION=24` and, if used, `CLARITY_ID`, `GOOGLE_VERIFY` and `BING_VERIFY` (see below). `tools/build_site.mjs` writes the files and their headers.
- **Game server: Render** (below). Its address is `server` in `package.json`, the address of the website is `homepage`; the server accepts players from there.
- **Both have to be made from the same code.** They compare a version made from it, and a page with another one is asked to reload before it can play online. So deploy both together.

The game server can still show the whole website itself, as it does with `npm start`. `node tools/statictest.mjs` tests the split, with a sleeping server.

### Render (free)

New web service from this repository: region Singapore, build `npm ci --omit=dev`, start `npm start`, instance type Free, environment `NODE_VERSION=24`, health check path `/health`. It sleeps after 15 minutes without players and needs about a minute to wake. A new visitor downloads about 13 MB once for the first map, and a match sends each player about 4 KB per second, which counts towards the monthly bandwidth. The install step also compresses all files, so the small server does not have to.

A player who refreshes or drops out gets the same seat back; a bot covers it meanwhile. Friends can also join a running match. `node tools/partytest.js` tests all of this against a running server.


- **Play against bots** runs entirely in the browser.
- **Play online** uses the Node server for matchmaking (1v1 to 5v5) and authoritative matches. Seats that stay empty for 15 seconds are filled with bots.

Restart the server after changing anything in `shared/` or `server/`.

## Controls

Every key, mouse button and the wheel can be changed under Controls, in the menu or from the pause screen.

| | | | |
|---|---|---|---|
| WASD | Move | F | Plant, defuse, reinforce, take a weapon |
| Shift | Walk quietly | G | Breach charge |
| C / Z | Crouch / prone | 3 | Knife (you run faster with it) |
| 1 / 2 | Main weapon / sidearm | 4 / 5 / 6 / 7 | Frag / flashbang / smoke / fire |
| Q / E | Lean (hold, or press once: see Controls) | V | Quick strike |
| Left / right mouse | Fire / aim | X | Fire mode |
| R | Reload | B | Buy menu, or loadout without money (freeze time only) |

## Bots

Easy bots mostly run at you. The higher the level, the more they work as a team: they lean round corners, throw smoke, flashbangs and grenades that land where they should, wait for each other, split over two entrances or fake one site and go to the other. Defenders hold angles and gather before they retake. All numbers are in `BOT_LEVELS` (`shared/constants.js`), the plans in `shared/tactics.js`.

## Money

In Breach, each round starts with 15 seconds to buy (`shared/economy.js` holds all prices and rewards). A room or a bot match can also be played without money; then everybody picks a loadout freely. Showdown has no money.

## Finishes

Weapon finishes are chosen in the loadout and only change the look. Some are free, the others belong to the arenas. Online, the server checks which ones a player may use and shows them to everybody.

## Arenas (ranks)

Ranked matches, and private rooms with real players on both teams, move a player through eight arenas from Drywall to Breachpoint. The server has no database: it signs each player's record and the browser keeps it. So points belong to one browser, and clearing its data starts over.

Matches against the same people count in full five times a day, then five times for half, then not at all.

On a hosted server, set the environment variable `RANK_SECRET` to a long random text and never change it: with another key, all records start at zero. On your own computer the key is made once and saved in `.rank-secret`, which git ignores.

## Test

```bash
npm test                                    # bot matches on every map, rules, money, arena points, spawns that cannot see each other, bot tactics, movement checks, network format, malformed traffic, how well bots shoot
node tools/peektest.mjs http://localhost:3000/   # leaning in Chrome, press once and hold, server must be running
node tools/simtest.js elite arena           # another bot level or mode
node tools/nettest.js 4 2v2                 # online test, server must be running
node tools/perf.mjs dune medium --vsync=1   # frame times of a real 5v5 in Chrome, server must be running. --cpu=4: slower processor, --timer=0: like Firefox and Safari
node tools/shots.mjs out "dune-.*"          # screenshots of fixed viewpoints
```

## Visitor numbers and heatmaps

[Microsoft Clarity](https://clarity.microsoft.com) is free and shows how many people visit, from where, which screens they use, heatmaps of their clicks, recordings of visits, and events such as "Match started" with map, mode, bot level and frame rate. To switch it on:

1. Sign in at clarity.microsoft.com and create a project for the website.
2. Copy the project number (Settings, Overview, or the end of the address: `clarity.microsoft.com/projects/view/<number>`).
3. Set the environment variable `CLARITY_ID` to it where the website is made (Cloudflare Pages, and the game server if people open that directly). It is not a secret.

Without `CLARITY_ID` nothing of it is loaded. It only sees the menu and the plain pages (`client/js/usage.js`, `page.js`): it is stopped during matches, so it costs no frame time, and in rooms, because they show other people's names. Visitors are told about it and can switch it off. Clarity's rules say that it should not be used on websites made for people under 18. `node tools/usagetest.mjs` tests all of this.

## Search engines and AI assistants

`server/site.js` makes everything they read, as finished HTML that needs no script: the head of the start page (title, description, share picture, structured data), the pages `/about`, `/how-to-play`, `/maps` and `/weapons`, and `robots.txt`, `sitemap.xml`, `llms.txt` and the web manifest. Names, numbers and rules come from the game's own data and guide. All crawlers are welcome, including those that collect training data for AI models; to change that, edit the list in `robots.txt` there. The public address is `homepage` in `package.json`.

- **Google:** add the site at [Search Console](https://search.google.com/search-console), then submit `sitemap.xml` there. To prove that it is yours with a meta tag, set `GOOGLE_VERIFY` in the same place as `CLARITY_ID` to the value of its `content`.
- **Bing** (also used by other search engines and assistants): the same at [Webmaster Tools](https://www.bing.com/webmasters) with `BING_VERIFY`. `node tools/indexnow.mjs` reports new or changed pages after a deployment.
- After changing the texts, set the date `UPDATED` in `server/site.js`. `node tools/sitetest.js` checks every page, link and file, `node tools/site_images.mjs` makes the share picture and the icons again.

## Security

- The server runs the match. Movement is checked for speed, walls, height and time in the air, shots for rate, ammunition and spread, and the connection time that decides how far back a shot may reach is measured by the server.
- Nobody receives an opponent's health, ammunition or loadout. Positions of all players are sent, because hiding them behind walls would make people pop into view on slow connections. So a manipulated browser could still show opponents through walls.
- Only pages of this server and of the game's own address (`homepage` in `package.json`) may open a connection. Connections, messages, rooms and wrong room codes are limited, by the address of the connection, not by one the browser claims. Limits: `MAX_MATCHES` (24), `MAX_SOCKETS` (300).
- The page may only run its own scripts (and Clarity's, if `CLARITY_ID` is set) and cannot be put in a frame.

## Layout

```
shared/   simulation, used by both the browser and the server
  constants.js  weapons, tuning, bot levels      maps.js      the four maps, as data
  sim.js        rounds, combat, objectives       physics.js   boxes, breakable panels, raycasts
  movement.js   movement and lean                bot.js nav.js  bots and pathfinding
  tactics.js    what bots know about a map, and the plan of each side
  protocol.js   binary match updates             arena.js     Showdown spawns and weapon tables
  nade.js       grenade flight                   ranks.js     the eight arenas and their points
  zones.js      where smoke and fire spread      economy.js   prices and rewards
  skins.js      weapon finishes
server/index.js  matchmaking, 60 Hz match rooms, limits    server/files.js  files, versions, compression
client/
  js/main.js    menus, settings, queue           js/game.js   prediction, interpolation, events
  js/hud.js     HUD, radar, scoreboard           js/input.js  key bindings, pointer lock
  js/room.js    private room screen
  js/audio.js   positional sound, announcer      js/net.js    local and online connections
  js/reload.js  reload timing shared by animation and sound
  js/usage.js   visitor numbers and heatmaps of the menu, js/page.js the same for the plain pages
  js/render.js  scene, operators, shadows        js/gfx/      materials, props, guns, effects, frame pipeline
tools/    tests, light baker, asset preparation, screenshots
```

## After changing a map

Lighting is baked. When walls, lamps or materials in `shared/maps.js` change:

```bash
node tools/bake.mjs dune --fine       # writes client/assets/light/dune.bin
node tools/study.mjs                  # what bots know about the maps, writes shared/intel/ (npm test fails if it is out of date)
node tools/ui_images.mjs maps         # refreshes the menu pictures (server must be running)
```

Guns, footsteps, announcer and music are mastered by `tools/build_sounds.mjs`; its header explains how to run it.

Third-party assets and their licences are listed in `client/assets/CREDITS.md`. `PLAN.md` holds the design and the change history.
