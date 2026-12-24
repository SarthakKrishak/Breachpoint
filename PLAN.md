# BREACHPOINT — Browser Tactical FPS (plan)

A quick-to-play, browser-only tactical shooter. Rounds are short like CS. The tactics are R6-style: walls you can destroy, reinforcing, leaning and breach charges.

## 1. Player flow

```
Home ──► PLAY ──┬─► VS BOTS ──► setup (map, team size, bot level, round time, rounds, side) ──► match
                └─► ONLINE  ──► matchmaking queue (1v1 / 2v2 / 3v3 / 5v5) ──► match
                                 (empty seats are filled with bots after a short wait)
match ──► rounds (prep ► action ► round end) ──► halftime side swap ──► match end screen ──► Home
```

## 2. Core gameplay (CS + R6 mix)

| Area | Decision |
|---|---|
| Teams | **Cinderjacks** (bring the device) vs **Gatewards** (hold the sites). Sides swap at halftime. In the code: `atk` and `def`. |
| Round | **Freeze time** (10s): nobody can move; look around and pick a loadout (in Showdown, a weapon from the table). **Action phase**: the round time you choose (1:00–3:00). |
| Objective | Cinderjacks plant the **Device** at site A or B (hold F, 4s). After planting, it goes off in 40s; the blast is lethal within about 10 m in the open and opens soft walls close by. Gatewards defuse it (hold F, 6s). Teams can also win by eliminating the other team. Gatewards win if time runs out before a plant. |
| Destruction (R6) | Soft walls and barricades are grids of panels. Bullets go through them, take some damage, and break panels to make holes. Melee (V) breaks panels fast. |
| Reinforce (R6) | Gatewards hold F on a soft wall to make it a metal wall that can't be destroyed (2 per player per round). |
| Breach charge (R6) | Cinderjacks place a charge with G (1 per round). It blows a hole in soft walls after 2s and hurts players nearby. |
| Lean (R6) | Q / E peeks your camera and hitbox to the side. |
| Gunplay (CS) | Hitscan with spread and recoil. Headshots multiply damage. ADS on right click. One life per round, then you spectate. |
| Loadout | You pick a primary (rifle / SMG / shotgun / marksman) plus a pistol at the start of each round. There's no money system. |

## 3. Maps (all built in code: no external assets)

1. **Nightfall**: an urban block at night. Moonlight, street lamps, fog, alleys and a 2-site warehouse.
2. **Dune Outpost**: a desert compound in hard sunlight with long shadows, sand, a courtyard and 2 sites.
3. **Highrise**: a dense office floor. Tight rooms with lots of drywall to destroy, fluorescent lights and 2 sites.

Each map is data: boxes (solid / soft / barricade), spawns, sites, lights and a theme. All collision uses AABBs, so the server can run physics cheaply.

## 4. Architecture

```
client (browser, Three.js)         server (Node, ws)
 ├ UI / menus / HUD                 ├ static file server
 ├ renderer (scene from map data)   ├ matchmaking queues
 ├ input, audio (WebAudio synth)    └ rooms ─► Sim (authoritative, 60Hz)
 ├ prediction (own movement)
 └ Connection ─┬ LocalConnection ─► Sim in browser (VS BOTS, works offline)
               └ WsConnection ────► server room (ONLINE)

shared/ (runs on both sides)
 ├ constants (weapons, tuning)  ├ maps     ├ physics (AABB collide + raycast)
 ├ nav (grid + A*)              ├ bot AI   └ sim (match/round/damage/objective)
```

- **One simulation, two hosts.** Bot matches run the same `Sim` inside the browser. Online matches run it on the server. Bots work online as well, which is how matchmaking fills empty seats.
- **Netcode (MVP):** the client predicts its own movement and the server checks it with a speed limit. Shooting is handled on the server, which rewinds other players to the tick the shooter was seeing (lag compensation). The server sends snapshots at 20Hz and the client interpolates other players about 100ms behind.
- **Bots:** they plan on a nav grid (0.5m cells, A*), check what they can see 10× per second, and hear gunshots. Difficulty sets reaction time, aim error, turn speed and how aggressive they are (Easy / Normal / Hard / Elite).

## 5. Milestones

1. ✅ Plan
2. ✅ Shared core: maps, physics, weapons, sim, bots. Test with headless bot-vs-bot matches in Node.
3. ✅ Client: menus, renderer, input, prediction, HUD, audio, effects.
4. ✅ VS BOTS mode end to end.
5. ✅ Server: matchmaking and rooms. ONLINE mode end to end.
6. ✅ Polish (first pass): minimap, killfeed, scoreboard, spectating, settings (sensitivity, FOV, volume).

## 6. Later (after MVP)

Operators with unique gadgets, drones / cameras, hatches and vertical play, a ranked ladder with accounts, custom private lobbies with a code, mobile controls, and anti-cheat hardening.

## Controls

WASD move · Mouse aim · LMB fire · RMB aim down sights · R reload · Shift walk (quiet) · Ctrl/C crouch · Space jump · Q/E lean · 1/2 weapons · F interact (plant / defuse / reinforce) · G breach charge · V melee · B loadout (during prep) · Tab scoreboard · Esc menu

## v0.2 changes

- **Controls:** matches go fullscreen and use the Keyboard Lock API, so Ctrl+W, Ctrl+T and similar shortcuts can't close the tab. Every other browser shortcut is swallowed during a match. A "Leave site?" guard is the fallback in browsers without keyboard lock. Hold Esc to leave fullscreen. Both are toggled by one setting.
- **Modes:** **Normal** (attack/defend) and **Arena** (team elimination). In Arena, teams spawn behind opposite weapon tables and get a 12s pick phase confined to their spawn: look at a gun and press F to take it. Rounds go to the last team standing. On time-out, the team with more operators alive wins, then the team with more health. Arena works vs bots and online (separate queues).
- **R6 mechanics:**
  - lean (Q/E) tilts the camera ~15° and works while aiming
  - prone (Z)
  - recoil follows a per-weapon pattern with a strong first-shot kick
  - sensitivity scales with zoom
  - the crosshair hides while aiming
  - two new weapons: HL-60 LMG and BX-90 sniper
- **Sights:** real optics on every gun:
  - holographic and red-dot reticles seen through the glass
  - iron sights on the pistol and shotgun
  - ACOG (2.5x) and sniper (6x) scopes render a magnified picture-in-picture view in the lens, like R6
- **Graphics:**
  - procedural PBR materials (albedo, normal and roughness maps) with world-space UVs
  - image-based lighting: a physical sky on Dune, a night sky on Nightfall, a room environment on Highrise
  - GTAO ambient occlusion, bloom, SMAA/FXAA and ACES tone mapping
  - detailed operator models and first-person arms
  - door frames, tumbling debris, dust puffs, bullet-hole decals, shell casings, muzzle flashes, dust motes
  - panels are 4x finer (0.25m) with damage tint
  - convolution reverb indoors and ambient sound
- **Performance:** meshes are merged per bone and material, and decals are instanced. A full 5v5 renders at about 6/16/11ms per frame (Low/Medium/High) on an integrated AMD GPU. Shaders compile behind the loading screen.

## v0.3 changes

- **Lighting:** the desert sun sits high (62° elevation) with a clear, low-haze sky. Bloom only triggers on real HDR highlights (lamps, muzzle flashes, explosions), which stops the whole sky from glowing. Sand is darker.
- **Scopes like Siege** (sight lineup from Ubisoft's Y5S3 optics dev blog):
  - 1.0x Red Dot, Holographic and Reflex, plus 1.5x, 2.0x, 2.5x (ACOG-style) and 3.0x scopes, and a 5.0x sniper scope.
  - Magnified scopes zoom the whole view by focal length (as Siege does). The eyepiece frames a clean picture with an illuminated reticle (chevron + bullet-drop stadia, crosshairs, mil-dots), and everything outside is dark, blurred housing.
  - ADS sensitivity follows the zoom, and there's a separate ADS sensitivity multiplier.
  - Each weapon has its own ADS time.
  - Optics are chosen per weapon in the B menu (prep in Normal, any time in Arena) and saved.
- **Weapons:** rebuilt from extruded side profiles, with:
  - bevelled receivers and hollow trigger guards
  - slotted M-LOK handguards and Picatinny rails
  - curved STANAG / straight magazines
  - muzzle brakes and fluted barrels
  - a bolt-action chassis and a pump shotgun
  - an LMG carry handle and ammo pouch
  - a striker pistol with slide serrations
  - anodised, parkerised and stippled surface detail

  Third-person and table guns use a low-detail version for performance.
- **Sounds:** every gun has its own recipe, pre-rendered once with OfflineAudioContext: crack, body, low thump, environment slap-back, plus mechanical layers (pump, bolt cycle, LMG link rattle, DMR ring). Shots get small random pitch variation, and air absorption muffles distant ones. Reload foley is timed per weapon. Aiming has cloth foley.
- **Netcode** (aimed at the lowest *felt* latency; physical network delay still applies):
  - 60Hz snapshots instead of 20Hz.
  - 60Hz inputs instead of 30Hz.
  - Adaptive interpolation buffer: 1.5× snapshot interval + jitter, about 30ms on a good connection, down from a fixed 100ms.
  - Compact array snapshot encoding.
  - TCP_NODELAY.
  - Measured: 60 snapshots/s at about 19 KB/s per player.
  - Client-side prediction and lag-compensated hit detection were already in place.
- **Next step for internet play:** host the server in a region near your players (latency is mostly distance). Optionally add a WebRTC/UDP transport for lossy connections.

## v0.4 changes

- **Bots in preparation:** bots stand still and don't fire until the round goes live. Nobody can fire or take damage during prep. Arena bots get their table weapon at round start. Verified by `tools/preptest.js` (0 shots, 0 bot moves in prep).
- **Glitches fixed:**
  - A crash when starting a second match: the viewmodel cache key overwrote the viewmodel light.
  - The scope ring jumped with recoil (it's now smoothed and clamped).
  - The gun visibly popped out when scoping in (the eyepiece vignette now fades in before the gun is hidden).
  - Your own tracers streaked across the scope.
  - The scope overlay stayed on screen after leaving a match.
- **Real assets** (downloaded with your approval; see `client/assets/CREDITS.md`):
  - Gun sounds: real recordings from The Free Firearm Sound Library (CC0), near and mid-distance takes per gun. Trimmed with `tools/process_gun_audio.cjs`.
  - Footsteps: real recordings per surface (CC-BY 3.0 / CC0): concrete, gravel (sand), grass, metal, tile, wood, plus muffled carpet and a landing sound.
  - Operators: a rigged, textured soldier (`soldier.glb`) with idle, walk and run animation. Two-bone IK puts the hands on the weapon; crouching uses leg IK; prone, lean and death falls are handled; teams are tinted. First person uses the same model's arms.
- **Gun models:** no free, login-free, licence-clean realistic modern gun models were found (the good free ones on Sketchfab/CGTrader need an account). The guns stay code-built. To use real ones, add `.glb` files (wiring a loader is the next step).

## v1.0 changes

- **Performance:** new renderer with baked light (`tools/bake.mjs`), one shader family, and dynamic resolution driven by GPU timers. Everything a match needs is built and warmed behind the loading screen. Measured on a Ryzen 5 5600H with integrated Radeon graphics, 1920×1080, Medium, 5v5 with bots, vsync on: about 60 fps on all three maps. Four of the last six 12-second runs had no frame over 33 ms (p99 17 to 18 ms); the other two, with little free memory, had 5 and 13 such frames (p99 29 and 34 ms).
- **Simulation:** bots search for one path per step instead of all at once, the search is 3 to 5 times faster, and navigation is no longer rebuilt every round. The slowest step fell from about 35 ms to about 10 ms.
- **Look:** scanned surfaces, props and skies, scenery around the maps, detailed guns, new hands, picture-in-picture scopes, real shadows, eye adaptation.
- **Gunplay:** partial recoil recovery, scope sway and holding breath, frag grenades and flashbangs, fire modes, chambered round on reload, bolt and pump cycles, ballistic bullets.
- **Sound:** speed-of-sound delay, muffling behind walls, optional HRTF for headphones, room and street reverb.
- **Site:** new lobby, armoury, guide and settings, key rebinding, local statistics, and a message when files fail to download.
- **Online:** a position correction has to be confirmed by the client before its positions count again. Tested with two browsers at about 110 ms round trip: no corrections, ammunition in step.
- **Server hardening:** three ways a single bad message could stop the whole server are fixed (unknown queue mode, malformed positions, endless loop on a huge angle), plus a message rate limit. `tools/fuzztest.js` covers them.
- Removed the old renderer's files and assets that nothing used.

## v1.1 changes (from local testing)

- **Freeze time:** nobody on either side can leave their spawn before the round starts, in both modes, and the server enforces it. The arena table can be reached from every spawn point during that time.
- **Aiming:** the sight no longer shakes. The cause was a bug that pulled the gun out of and back into the aim on every frame; bobbing, breathing and the artificial scope sway (and with it holding breath) are gone too.
- **Magazines** of the AR-7, DMR-4 and VX-9 hung 7 to 10 cm beside the gun. They now sit in the magazine well.
- **Reloads:** new choreography per weapon: the empty magazine drops, a half-full one is taken out, the new one is guided in and seated, then bolt catch, handle, slide or bolt. Sounds follow the same timeline (`client/js/reload.js`).
- **Gun sound:** each shot is layered (blast, body, low punch, action, recording) in three variations, with separate indoor and outdoor echo and a distant version. Built in a worker (`client/js/gunsound.js`).
- **CS and Siege mechanics:** fixed spray patterns, accurate only when slow or still, counter-strafing, slowdown when hit and after jumping, audible planting and defusing.
- **Device:** a full explosion with its own sound. It also goes off after the last defender falls. Bots react when somebody defuses.
- **Controls page:** all actions including fire, aim and the wheel, also from the pause screen.

## v1.2 changes (from local testing)

- **Gun sound:** the old shots used only a close microphone, which is a snap without a body. Each shot now joins a close and a distant recording of the gun, three takes per weapon, mastered offline (`tools/build_sounds.mjs`). The synthesised layers and their worker are gone.
- **Footsteps:** boots with heel, scuff, thud and gear, alternating left and right, eight per surface.
- **Volume:** the master curve is lower and follows hearing. Announcer and round music have their own sliders.
- **Announcer:** Attackers win / Defenders win (Alpha / Bravo team in Arena), device planted and defused, ten seconds, match point, switching sides, victory and defeat, with separate music for winning and losing.
- **Loadout:** B works only during freeze time, and the menu closes when the round goes live.
- **Interface:** rebuilt in the style of CS2 with original artwork: top navigation, home with operator, map cards, weapon grid, one settings screen with tabs, buy-menu loadout, turning radar, player cards, kill feed, round result with MVP.
- **Fewer states:** a match is in exactly one of `live, loadout, menu, over`, changed only by `Game.setUi()`. Controls and Settings are one screen, and `isFrozen(phase)` is shared by client and server. Operators come from one pool and are coloured by side, so nothing is created at half time.
- **Smoothness:** a paused bot match no longer renders, moving shadows refresh every other frame, Low and Medium may lower the resolution further in heavy scenes, and all panels are prepared while loading (the first round result used to cost up to 250 ms).

## v1.3 changes: rooms for friends

- **Rooms** (`server/party.js`, `client/js/room.js`): code and invite link, 1v1 to 5v5, team choice, host controls, optional bots, rematch, late joining, same seat after a refresh or drop (`Sim.takeOver`). The match code is the one matchmaking uses.
- **Fair start:** the first round waits up to 25 s for players who are still loading.
- **Even updates:** Windows timers sent some ticks in pairs (p99 31 ms between updates). The server loop now sleeps, then polls, at raised priority: p99 17 to 18 ms. It costs about a fifth of one core, only while a match runs.
- **Shorter view delay:** the interpolation buffer is the measured age of the newest update when a frame is drawn, no longer an estimate from arrival times. Other players are shown 12 to 19 ms behind the server on a local connection (was about 52).
- **Slow connections** skip old positions and keep events, so they catch up at once.
- Known limit: updates use WebSocket (TCP), so a lost packet delays the ones behind it. WebRTC data channels would avoid that.
- **Online by default** (`server/tunnel.js`): the first room made on the host's computer opens a Cloudflare quick tunnel, checks that it answers, and only then shows the link.
- **Small servers:** outside Windows the loop sleeps between ticks and no longer polls. A 2v2 with four people needs about 3% of one core (measured on a laptop with the same loop).

## v1.4 changes: grenades in hand, training, arenas

- **Names:** the sides are Cinderjacks and Gatewards. The modes are Breach (plant the device) and Showdown (weapon table, `arena` in the code), because "arena" now means the rank.
- **Bots:** they start each round at their own pace, notice an enemy only after a time that depends on distance, angle and movement, turn with acceleration, stop before shooting, and pick weapons for the range.
- **Sound direction:** every sound gets its own position from its first moment, with a stronger left and right difference and duller sound from behind.
- **Weapons:** KR-47, FB-5, PD-7, SB-12, and the sidearms HC-45 and RM-44. The sidearm is chosen in the loadout.
- **Grenades** (`shared/nade.js`): slots 3 and 4, also on the wheel. Holding fire pulls the pin and shows the flight, releasing throws. The fuse runs in the hand.
- **Device:** carried in both hands while the code is typed, and it stays on the floor with a running clock.
- **Rooms:** only the host has the settings. CPUs are added one by one or to all empty places, and make room for people.
- **Training:** targets that stand, walk or shoot back, with endless ammunition and accuracy figures.
- **Arenas** (`shared/ranks.js`, `server/ranks.js`): see the README.
