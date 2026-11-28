# Independent WebAssembly observations

Tested the pinned front-end loader from `Katsugachi/tboistable29` at
`5fb84d6d39b450b642fc24e1138351f4e545a68e` without modifying that repository.
Loader Git blob `cda4007dfedbc010e90d313efaea51a2b73f0cac`, SHA-256
`2dbe0985bd01f3278143648be9fa18a25fb07aacb6a257434d6d3a281712ba50`.
Actual running game log: Binding of Isaac: Repentance+ v1.9.7.17.J460.
Headless Chrome for Testing 151.0.7922.34 using JSPI and SwiftShader WebGL2;
fresh browser local save profile, no gameplay mods, native Normal Isaac.
The pristine loader's HTML was served to an isolated browser origin and its
pinned CDN chunks were requested by the loader itself.

Entered a real run through native controls. Seed was chosen by the actual
game, not a sample in the predictor or source port. A read-only console Lua
query serializes the generated floor's room descriptor list using the native
public Lua APIs. It does not call an item pool, reseed, spawn, move, or write
game state. Native game logs certify the engine RNG Start Seed and first floor
Level::Init and native memory confirms the physical starting room index.
The accompanying held-out JSON preserves descriptor values without translating
room IDs, stage types, or shape. GridIndex can differ from SafeGridIndex (e.g.
L shape); those columns are intentionally not interchanged.

These data support only covered map fields for the observed floor. They do
not establish item draw, actual door graph, all-floor route, later floors,
or general exactness without independent predictor reruns.

## Held-out first floors

| Actual game-selected seed | Native stage/type | Native stage seed | Starting grid index | Native room descriptors |
|---|---:|---:|---:|---:|
| `EK1K GQEK` | 1/0 | 149416761 | 84 | 13 |
| `VXP1 D831` | 1/0 | 999874100 | 84 | 14 |
| `ARA4 90MW` | 1/0 | 2879286078 | 84 | 12 |
| `ZA27 VMBX` | 1/0 | 4017215739 | 84 | 12 |
| `Y0Q3 M6Z1` | 1/0 | 3459981773 | 84 | 11 |

Total: five distinct seeds, 62 generated room descriptors. The first seed came from New Run; the remaining four from the native restart command, each verified against a fresh distinct start seed in the native log.

## Comparison result: 5 of 5 first floors matched

The on-demand runner independently applied all five codes across two
isolated instrumented Chromium sessions (one seed plus four). All 62
native descriptors matched, with zero differences across the checked
stage and room fields. See [independent reruns](../tests/fixtures/held-out-native-reruns.json)
and [comparison receipt](../tests/fixtures/held-out-comparison.json).
This does not establish correctness for undiscovered items, other floors,
hypothetical deals, or a natural route.

## Reproduce

Run the optional native runner with the five seeds in a browser session
separate from the one used to collect these reference descriptors:

```sh
node scripts/run-first-floor.mjs /path/to/port/index.html \
  'EK1K GQEK,VXP1 D831,ARA4 90MW,ZA27 VMBX,Y0Q3 M6Z1' batch.json
node scripts/compare-held-out.mjs tests/fixtures/held-out-native-layouts.json batch.json
```

The comparator requires one result per distinct reference seed and checks the
stage, stage type, stage seed, start grid index, every descriptor ID, grid and
safe grid index, variant, native room type and shape, spawn seed, and award seed.
It does not verify items, unsampled doors, other floors, or traversal.

## Corpse II / Mother stage smoke

This was an assisted encounter smoke, not a seed-predictor parity test, a
complete natural Mother route, or a boss defeat.

* Seed remained `Y0Q3 M6Z1`.
* Native console `stage 8c` returned `Changed stage.` and native log
  reported `Level::Init m_Stage 8, m_StageType 4 Seed 2442809833`, loaded
  Corpse room configuration set 33, and created playable starting room 84.
* The floor's actual generated boss descriptor had `GridIndex=92`,
  `SafeGridIndex=92`, `Type=5`, `Variant=6000`, `Shape=1`,
  `SpawnSeed=1561594206`. A native Lua debug command entered that room;
  the game logged `Room 5.6000(Mother)` and the same spawn seed.
* With repositioning assistance, ordinary left movement (`A`) walked Isaac
  into the generated entrance pit. The actual game performed transition type
  22 into special room index -10 and logged `Room 5.1(Mother)`, spawn seed
  2322191961, then spawned real Mother entity type 912 variant 0 at (320, 160).
* No alternate-path unlock, key-piece collection, floor-by-floor traversal,
  or Mother defeat is verified by this smoke.

The console then closed, the transition settled, and native Up-arrow attack input was dispatched while the player remained live in the arena.

See the [native smoke receipt](../tests/fixtures/mother-smoke.json).

## Workbench coverage

Local browser QA used the real seed `4RN9 PM6N` capture to render the
imported Basement I map and the actual loopback endpoint to generate the
first floor of `YSQA NNGD` from the WASM game. The tests also cover a
mismatched recording, unsupported contexts, narrow screens, off-grid
rooms, and stale in-flight results. Unit tests do not substitute for the
independent native comparisons above. The optional Lua 5.3 harness
(`lua5.3 tests/observer-callbacks.lua`) checks how observer callbacks
handle floor transitions and restarts without launching the game.
