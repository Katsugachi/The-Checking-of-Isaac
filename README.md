# The Checking of Isaac

Private, unofficial Binding of Isaac seed workbench for a pinned Repentance+ WebAssembly port. It validates the run code, presents the run constraints beside the map, and displays what the actual engine reported. The starting room is highlighted; room dimensions, observed doors, and sampled treasure, Devil, Angel, shop and other item sources stay separate.

**Status: not a full seed predictor.** It does not forecast an entire unseen run, choose a route for the player, or fill unobserved pedestals from a synthetic RNG. The same seed is not enough to predict both hypothetical deal outcomes or later pool draws without fixing and independently validating the relevant run state and actions.

## Run locally

Requires Node 22 or later. No application dependencies, accounts or remote data upload.

```sh
npm test
npm start
```

Open <http://127.0.0.1:4173>. Enter a canonical seed, character, difficulty and the relevant route, save profile and actions. Attach a matching observation JSON. Invalid checksums and mismatched contexts fail closed. Without native evidence, the result remains unavailable instead of drawing a plausible-looking map.

## Capture from the pinned port

You need your own authorized copy of the portable browser loader at [tboistable29 commit 5fb84d6](https://github.com/Katsugachi/tboistable29/blob/5fb84d6d39b450b642fc24e1138351f4e545a68e/index.html). The capture modifier will refuse a different loader SHA-256. This repository does not include the game binary, resource packs or native assets located in those packs.

```sh
mkdir -p port-local
node scripts/prepare-port.mjs /path/to/port/index.html port-mod/main.lua port-local/index.html
python3 -m http.server 8125 --bind 127.0.0.1 --directory port-local
```

Use a clean Chromium profile with WebAssembly JSPI enabled. Open <http://127.0.0.1:8125>. The port may download its original runtime/resource chunks. Its original port files and repository are not modified. Use a disposable in-game save and no gameplay-changing mods. Start the actual game under the selected run conditions. Observe the floors and rooms of interest, then press **Alt+Shift+E** in the game tab to download the native event log. If the key chord is reserved in your browser, `window.isaacCheckCapture.records()` in that tab's JavaScript console returns the same event records as an array.

Create a local JSON context file with the same seed, character, difficulty, route, save label and action sequence. Labels for the route, unlock profile and ordered actions are operator annotations, not independently verified save data. Example shape:

```json
{
  "seed": "T1MM AY48",
  "character": "Isaac",
  "difficulty": "normal",
  "route": "unspecified",
  "unlockProfile": "local-test-slot-1",
  "actions": [],
  "method": "instrumented"
}
```

```sh
node scripts/import-observation.mjs isaac-native-capture.log context.json \
  tboistable29:cda4007dfedbc010e90d313efaea51a2b73f0cac observation.json
```

Attach `observation.json` in the workbench. A displayed floor is one the engine visited. Door links are limited to sampled rooms. An empty sample is not evidence that a pedestal could never appear. Debug transitions, if used, are not the natural route or a validation of ordinary RNG progression.

See [generation constraints](docs/generation-constraints.md) for the factors that must match, why deal and item claims are conditional, and the independent acceptance procedure for Mother.

## Optional on-demand first-floor generator

This mode starts the actual local WASM game in an isolated browser, enters the requested seed through the native console and verifies that a new matching run started. It supports **Isaac, Normal, a disposable fresh save, first floor only**. It does not read your save, take a route, enter treasure rooms or simulate deals.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
ISAAC_PINNED_LOADER=/path/to/port/index.html npm start
```

Use **Generate first-floor map** in the local workbench. First launch can take several minutes and download hundreds of MB of the port's original chunks. The result lists the room descriptors and the sampled start-room doors. It does not show future floors or unobserved item contents. You can also run it without the web UI:

```sh
node scripts/run-first-floor.mjs /path/to/port/index.html 'T1MM AY48' observation.json
```

Set `ISAAC_CHROMIUM_PATH` if using an existing recent Chromium executable instead of Playwright's installed browser. The service binds to `127.0.0.1` and rejects generation requests from other origins; do not publish the instrumented loader or expose the local service to the network.
