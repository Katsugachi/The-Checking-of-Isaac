# The Checking of Isaac

Static seed analyzer for The Binding of Isaac: Repentance+ v1.9.7.17.J460. Serve this directory over HTTP or GitHub Pages. Run the regression suite with `node --test tests/*.test.js`.

Choose Normal, Hard, Greed or Greedier. Select a room by its map position or in the room list to see initial spawns. Clicking a treasure room on the map toggles its visit. Load a local save under Constraints for partial unlocks.

Greed forecasts visit the free treasure room, locked treasure room and shop. Replenishments previews repeated purchases from a single slot. Use Buy and Undo to model mixed orders. Each purchase advances the shared shop stream and updates later floors.

Difficulty & walkthrough is closed by default. The scale runs from 1 (free win) through 2 (easy), 3 (moderate), 4 (high), 5 (hard) and 6 (very hard). A 6 requires exceptionally weak items and high pressure for the character, with no strong early upgrade or identified game break. The estimate uses item quality and timing, selected synergies, boss matchups, room density and character constraints. Advice assumes you can afford suggested purchases.

Predictions depend on unlocks, room visits and purchase order. Rerolls, changing floors, champion rolls, moving enemies, price modifiers, transformations and extra drops can change live results. The model covers the listed characters and standard runs. Challenge, Daily, Tainted Isaac and Tainted Lost have additional rules.
