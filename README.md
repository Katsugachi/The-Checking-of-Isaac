# The Checking of Isaac

A private, static, browser-local Binding of Isaac: Repentance+ seed predictor.

The predictor is constraint-first: it does not pretend that a seed alone determines a whole run. It separates exact inputs (seed, character, difficulty, unlocks, route) from run-dependent assumptions (health, coins, keys, treasure/planetarium entry, pickups, deal history), then shows branching Devil/Angel content separately.

## What it shows

- Exact floor maps for the generated route, including large and irregular rooms
- Starting room highlighted on every floor
- Bosses, curses, boss rewards, room counts, generation attempts and stage seeds
- Treasure-room collectibles for every floor
- Devil-deal and Angel-deal contents as separate branches, with door-chance cases where applicable
- Shop inventory and other collectible-bearing rooms such as Planetariums, Secret Rooms and Curse Rooms
- Eden/Tainted Eden opening items and stats
- Per-floor route controls, save-file unlock loading, pickup constraints, and per-room treasure enter/skip overrides

## Exactness boundary

Supported target: Repentance+ v1.9.7.17 data.

Covered: ordinary Normal/Hard run generation for the characters offered in the UI. Exact partial unlocks can be loaded locally from `rep+persistentgamedata*.dat`; no file leaves the browser.

Not currently modelled: Challenge, Daily and Greed modes; Tainted Isaac and Tainted Lost pedestal/pool rules. Later floors remain conditional on how the run is played. The interface marks those constraints instead of hiding them.

## Run locally

```bash
python3 -m http.server 8737
```

Open `http://127.0.0.1:8737/`.

The app is static and GitHub Pages-ready: `index.html`, `styles.css`, `app.js`, `engine/`, `data/`, and `assets/` only. There is no build step.

## Test

```bash
node --test tests/*.test.js
```

## Architecture

- `app.js` — constraint UI, route model, map rendering, save parsing, exactness presentation
- `engine/tsa-*.js` — local deterministic generation, item-pool, deal, reward and RNG modules
- `data/tsa-*.json` — compact room/item/boss data derived from Repentance+ v1.9.7.17 resources
- `assets/` — extracted game item and minimap sprites used by the local UI
- `tests/` — deterministic smoke and regression tests

Everything runs client-side. There are no network calls beyond the static files in this repository.

## Attribution and data notice

Generation research and implementation draw on the MIT-licensed [isaac-offline-map-generator](https://github.com/zdd14990/isaac-offline-map-generator) reconstruction by zdd and the public reverse-engineering reference implementation behind EXchive's Isaac Seed Analyser. See `NOTICE`.

The Binding of Isaac, its item names, room data, and related game content belong to their respective rights holders. This is an unofficial fan/research tool and is not affiliated with Edmund McMillen, Nicalis, or the game's publishers.
