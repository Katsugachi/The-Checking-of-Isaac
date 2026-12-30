# The Finding of Isaac (Formerly Checking of Isaac)

Choose Normal, Hard, Greed or Greedier. Select a room by its map position or in the room list to see initial spawns. Clicking a treasure room on the map toggles its visit. Load a local save under Constraints for partial unlocks.

Greed forecasts visit the free treasure room, locked treasure room and shop. Replenishments previews repeated purchases from a single slot. Use Buy and Undo to model mixed orders. Each purchase advances the shared shop stream and updates later floors.

Difficulty & walkthrough is closed by default. The scale runs from 1 (free win) through 2 (easy), 3 (moderate), 4 (high), 5 (hard) and 6 (very hard). A 6 requires exceptionally weak items and high pressure for the character, with no strong early upgrade or identified game break. The estimate uses item quality and timing, selected synergies, boss matchups, room density and character constraints. Advice assumes you can afford suggested purchases.

Predictions depend on unlocks, room visits and purchase order. Rerolls, changing floors, champion rolls, moving enemies, price modifiers, transformations and extra drops can change live results. The model covers the listed characters and standard runs. Challenge, Daily, Tainted Isaac and Tainted Lost have additional rules.

Script to save your .dat from the WASM port
```javascript
// Paste this whole script into the browser console while the Isaac WASM page is open.
// It downloads the exact raw bytes of persistentgamedata1.dat from the port's IndexedDB.
// For another file, change SLOT (1-3) or KIND ('persistentgamedata' or 'gamestate') here:
(async () => {
  const SLOT = 1;
  const KIND = 'persistentgamedata';

  const DB_NAME = 'isaac-saves';
  const STORE = 'files';

  const basename = (path) => String(path || '').replace(/\\/g, '/').split('/').filter(Boolean).pop() || '';
  const asBytes = (value) => {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return new Uint8Array(value);
  };
  const openDb = () => new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const readAll = (db) => new Promise((resolve, reject) => {
    if (!db.objectStoreNames.contains(STORE)) {
      reject(new Error(`IndexedDB database "${DB_NAME}" has no "${STORE}" object store.`));
      return;
    }
    const out = [];
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) { resolve(out); return; }
      out.push({ key: String(cursor.key), src: cursor.value && cursor.value.src || '', bytes: cursor.value && cursor.value.bytes });
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });

  if (!window.indexedDB) throw new Error('IndexedDB is unavailable in this browser.');
  if (indexedDB.databases) {
    const databases = await indexedDB.databases();
    if (!databases.some((db) => db.name === DB_NAME)) throw new Error(`No "${DB_NAME}" IndexedDB database exists on this origin.`);
  }

  const db = await openDb();
  try {
    const rows = await readAll(db);
    const wanted = new RegExp(`^(rep_)?${KIND}${SLOT}\\.dat$`, 'i');
    const candidates = rows
      .filter((row) => row.bytes && wanted.test(basename(row.src || row.key)))
      .sort((a, b) => basename(a.src || a.key).localeCompare(basename(b.src || b.key)));

    if (!candidates.length) {
      const available = rows
        .map((row) => basename(row.src || row.key))
        .filter((name) => /^(rep_)?(persistentgamedata|gamestate)\d\.dat$/i.test(name));
      throw new Error(
        `No ${KIND}${SLOT}.dat save was found.` +
        (available.length ? ` Available save files: ${[...new Set(available)].join(', ')}` : ' No Isaac .dat files are stored yet.')
      );
    }

    const record = candidates[0];
    const bytes = asBytes(record.bytes);
    const storedName = basename(record.src || record.key);
    const filename = storedName || `${KIND}${SLOT}.dat`;

    const magic = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(16, bytes.length)));
    if (KIND === 'persistentgamedata' && !magic.startsWith('ISAACNGSAVE')) {
      console.warn('This entry does not have the expected ISAACNGSAVE header; exporting it unchanged anyway.');
    }

    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);

    console.log(`Exported ${filename} (${bytes.length} bytes) unchanged.`);
    if (candidates.length > 1) console.warn(`Multiple matching entries existed; exported ${filename}.`);
  } finally {
    db.close();
  }
})();

```

