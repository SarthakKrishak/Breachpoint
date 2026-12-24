# Third-party assets

## Gun sounds — The Free Firearm Sound Library (CC0 / public domain)
Recorded by Ben Jaszczak, Brian Nelson, Kevin Heras and Matthew Nanney.
https://opengameart.org/content/the-free-firearm-sound-library
Mixed and mastered with `tools/build_sounds.mjs` (close and distant microphone of each gun):
AR-15 → AR-7, Carl Gustav M45 → VX-9, Benelli Nova → BR-12, SKS → DMR-4, AK-47 and SKS → HL-60, Tikka T3 → BX-90, Walther PPQ → P-11, AK-47 → KR-47, AR-15 and Savage 10 → FB-5, PPSh → PD-7, Mossberg → SB-12, 1911 → HC-45, Smith & Wesson 642 → RM-44. The library's `CD` folder adds body to the P-11 and VX-9. Explosions are built from the Tikka, Nova and Mosin Nagant recordings.

## Footsteps
Layered from three sets, kept in `tools/sources/`:
- Fantozzi's Footsteps (CC0), https://opengameart.org/content/fantozzis-footsteps-grasssand-stone
- "Footsteps Leather, Cloth, Armor" by HaelDB (CC0 / OGA-BY 3.0), https://opengameart.org/content/footsteps-leather-cloth-armor
- "Footsteps on different surfaces" by congusbongus (CC-BY 3.0), changed: mixed with the others
https://opengameart.org/content/footsteps-on-different-surfaces
Derived from freesound.org recordings by swuing (concrete, grass, wood; CC-BY 3.0), Ali_6868 (gravel; CC0),
Eelke (metal; CC-BY 3.0) and ceberation (tile; CC-BY 3.0). https://creativecommons.org/licenses/by/3.0/

## Operator model — "Soldier.glb" (three.js examples, originally a Mixamo character)
https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf
Mixamo content: usable in projects, not for standalone redistribution/resale.

## Surfaces, skies and props: Poly Haven (CC0)
https://polyhaven.com. Fetched and converted with `tools/fetch_assets.mjs` and `tools/pack_props.mjs`.

- Surfaces: asphalt_02, red_brick_03, brick_wall_001, concrete_wall_007, concrete_floor_02, gravelly_sand, sandstone_blocks_04, clay_plaster, patterned_clay_plaster, plastered_wall, dirty_carpet, oriented_strand_board, old_planks_02, wood_planks, oak_veneer_01, wood_table_001, container_side, green_metal_rust, rusty_metal_02, laminate_floor_02
- Skies: kloofendal_48d_partly_cloudy_puresky, kloppenheim_02_puresky, shanghai_bund, small_empty_room_3
- Props: one folder per model in `client/assets/props/`, named after its Poly Haven id (the P-11 pistol is `service_pistol`)

## Announcer
Generated for this game with the Kokoro-82M speech model (Apache 2.0, https://huggingface.co/hexgrad/Kokoro-82M), voice `am_fenrir`, then processed. The music cues are written in `tools/build_sounds.mjs`.

## Font: Saira (SIL Open Font License 1.1)
https://github.com/Omnibus-Type/Saira. Variable font file from the npm package `@fontsource-variable/saira` 5.3.1; licence in `client/assets/fonts/saira-LICENSE.txt`.
