/* The Checking of Isaac — constraint-first browser shell for the local TSA generation engine. */
'use strict';

(function () {
  const $ = id => document.getElementById(id);
  const MAX_FLOOR = 12;
  const ALT_FIRST = 2;
  const ALT_LAST = 11;

  const CHARACTERS = [
    { id: 0, name: 'Isaac' }, { id: 1, name: 'Magdalene' }, { id: 2, name: 'Cain' }, { id: 3, name: 'Judas' },
    { id: 4, name: '???' }, { id: 5, name: 'Eve' }, { id: 6, name: 'Samson' }, { id: 7, name: 'Azazel' },
    { id: 8, name: 'Lazarus' }, { id: 9, name: 'Eden' }, { id: 10, name: 'The Lost' }, { id: 13, name: 'Lilith' },
    { id: 14, name: 'Keeper' }, { id: 15, name: 'Apollyon' }, { id: 16, name: 'The Forgotten' },
    { id: 18, name: 'Bethany' }, { id: 19, name: 'Jacob & Esau' },
    { id: 22, name: 'Tainted Magdalene' }, { id: 23, name: 'Tainted Cain' }, { id: 24, name: 'Tainted Judas' },
    { id: 25, name: 'Tainted ???' }, { id: 26, name: 'Tainted Eve' }, { id: 27, name: 'Tainted Samson' },
    { id: 28, name: 'Tainted Azazel' }, { id: 29, name: 'Tainted Lazarus' }, { id: 30, name: 'Tainted Eden' },
    { id: 32, name: 'Tainted Lilith' }, { id: 33, name: 'Tainted Keeper' }, { id: 34, name: 'Tainted Apollyon' },
    { id: 35, name: 'Tainted Forgotten' }, { id: 36, name: 'Tainted Bethany' }, { id: 37, name: 'Tainted Jacob' },
  ];

  const ROOM_TYPES = {
    1: { key: 'default', name: 'Room', short: '·' },
    2: { key: 'shop', name: 'Shop', short: '$' },
    3: { key: 'error', name: 'I AM ERROR', short: 'E' },
    4: { key: 'treasure', name: 'Treasure Room', short: 'T' },
    5: { key: 'boss', name: 'Boss Room', short: 'B' },
    6: { key: 'miniboss', name: 'Mini-Boss Room', short: 'M' },
    7: { key: 'secret', name: 'Secret Room', short: '?', hidden: true },
    8: { key: 'supersecret', name: 'Super Secret Room', short: 'S?', hidden: true },
    9: { key: 'arcade', name: 'Arcade', short: 'A' },
    10: { key: 'curse', name: 'Curse Room', short: 'C' },
    11: { key: 'challenge', name: 'Challenge Room', short: '!' },
    12: { key: 'library', name: 'Library', short: 'L' },
    13: { key: 'sacrifice', name: 'Sacrifice Room', short: '†' },
    14: { key: 'devil', name: 'Devil Room', short: 'D' },
    15: { key: 'angel', name: 'Angel Room', short: 'H' },
    16: { key: 'dungeon', name: 'Crawlspace', short: '↧' },
    17: { key: 'bossrush', name: 'Boss Rush', short: 'BR' },
    18: { key: 'isaacs', name: 'Bedroom', short: 'Bed' },
    19: { key: 'barren', name: 'Barren Room', short: 'Ba' },
    20: { key: 'chestroom', name: 'Vault', short: 'V' },
    21: { key: 'dice', name: 'Dice Room', short: 'D6' },
    22: { key: 'blackmarket', name: 'Black Market', short: 'BM' },
    24: { key: 'planetarium', name: 'Planetarium', short: 'P' },
    29: { key: 'ultrasecret', name: 'Ultra Secret Room', short: 'U?', hidden: true },
  };
  const SPECIAL_ROOMS = [5, 4, 24, 2, 12, 10, 13, 21, 9, 20, 11, 6, 18, 19, 7, 8, 29];
  const CURSES = [
    [1, 'Darkness'], [2, 'Labyrinth'], [4, 'Lost'], [8, 'Unknown'], [32, 'Maze'], [64, 'Blind'], [128, 'Giant'],
  ];
  const DEAL_POOL = { 3: 'devil', 4: 'angel' };

  const data = {};
  const state = {
    route: Array.from({ length: MAX_FLOOR }, () => 'main'),
    selectedRoom: null,
    result: null,
    timer: 0,
    save: null,
    skippedTreasure: new Set(),
    enteredTreasure: new Set(),
    lastSeed: 0,
  };

  function h(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  function clampInt(v, lo, hi) {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo;
  }
  function pct(x) { return `${(Math.max(0, Math.min(1, x)) * 100).toFixed(1).replace(/\.0$/, '')}%`; }
  function hex(n) { return '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0'); }
  function roomType(type) { return ROOM_TYPES[type] || ROOM_TYPES[1]; }
  function itemName(id) {
    if (!id) return 'No collectible';
    return (data.itemsData.names && data.itemsData.names[id]) || `Collectible ${id}`;
  }
  function bossName(id) {
    if (id < 0) return 'Double Trouble';
    return (data.bosses && data.bosses[id] && data.bosses[id].name) || `Boss ${id}`;
  }
  function poolName(id) {
    return (data.itemsData.poolNames && data.itemsData.poolNames[id]) || (id >= 0 ? `pool ${id}` : 'fixed');
  }
  function curseNames(mask) {
    return CURSES.filter(([bit]) => mask & bit).map(([, name]) => name);
  }

  async function loadData() {
    const files = {
      rooms: 'data/tsa-rooms.json',
      itemsData: 'data/tsa-items-data.json',
      pickups: 'data/tsa-pickups-data.json',
      eden: 'data/tsa-eden-data.json',
      bosses: 'data/tsa-bosses.json',
    };
    const entries = await Promise.all(Object.entries(files).map(async ([key, path]) => {
      const res = await fetch(path);
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
      return [key, await res.json()];
    }));
    for (const [key, value] of entries) data[key] = value;
  }

  function initControls() {
    const character = $('character');
    for (const c of CHARACTERS) {
      const opt = h('option', '', c.name);
      opt.value = String(c.id);
      character.appendChild(opt);
    }
    renderRouteGrid();
    document.querySelectorAll('[data-route-preset]').forEach(button => {
      button.addEventListener('click', () => {
        const preset = button.dataset.routePreset;
        state.route = Array.from({ length: MAX_FLOOR }, (_, i) => preset === 'alt' && i + 1 >= ALT_FIRST && i + 1 <= ALT_LAST ? 'alt' : 'main');
        renderRouteGrid();
        schedule();
      });
    });
    $('controls').addEventListener('input', schedule);
    $('controls').addEventListener('change', schedule);
    $('save-file').addEventListener('click', pickSaveFile);
  }

  function parseSave(buf) {
    const magicText = 'ISAACNGSAVE';
    const header = 0x14;
    const chunkAch = 1;
    const chunkCounters = 2;
    const view = new DataView(buf);
    const magic = new TextDecoder().decode(new Uint8Array(buf, 0, magicText.length));
    if (magic !== magicText) throw new Error('not an Isaac save file');
    let p = header;
    const out = { ach: null, counters: [] };
    while (p + 12 <= buf.byteLength) {
      const type = view.getUint32(p, true);
      const size = view.getUint32(p + 4, true);
      const count = view.getUint32(p + 8, true);
      if (type === chunkAch) out.ach = new Uint8Array(buf.slice(p + 12, p + 12 + count));
      if (type === chunkCounters) for (let i = 0; i < count; i++) out.counters.push(view.getUint32(p + 12 + i * 4, true));
      if (type > chunkCounters) break;
      p += 12 + size;
    }
    if (!out.ach) throw new Error('no achievements in the file');
    return out;
  }

  function pickSaveFile() {
    const input = h('input');
    input.type = 'file';
    input.accept = '.dat';
    input.hidden = true;
    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.remove();
      if (!file) return;
      try {
        state.save = parseSave(await file.arrayBuffer());
        const option = $('unlocks').querySelector('option[value="save"]');
        option.disabled = false;
        $('unlocks').value = 'save';
        $('save-status').textContent = `${file.name}: achievements and counters loaded locally.`;
        update();
      } catch (err) {
        $('save-status').textContent = 'This is not a readable Repentance+ persistent save file.';
      }
    });
    document.body.appendChild(input);
    input.click();
  }

  function renderRouteGrid() {
    const grid = clear($('route-grid'));
    for (let n = 1; n <= MAX_FLOOR; n++) {
      const locked = n < ALT_FIRST || n > ALT_LAST;
      const lane = state.route[n - 1];
      const b = h('button', `route-cell ${lane} ${locked ? 'locked' : ''}`);
      b.type = 'button';
      b.disabled = locked;
      b.title = locked ? `Floor ${n} is fixed in this route model` : `Toggle floor ${n} between main and alternate`;
      const label = h('strong', '', String(n));
      const laneText = h('span', '', locked && n === MAX_FLOOR ? 'Void' : lane === 'alt' ? 'ALT' : 'MAIN');
      b.append(label, laneText);
      if (!locked) {
        b.addEventListener('click', () => {
          state.route[n - 1] = state.route[n - 1] === 'alt' ? 'main' : 'alt';
          renderRouteGrid();
          schedule();
        });
      }
      grid.appendChild(b);
    }
    document.querySelectorAll('[data-route-preset]').forEach(button => {
      const preset = button.dataset.routePreset;
      const isActive = state.route.every((lane, i) => {
        const n = i + 1;
        const expected = preset === 'alt' && n >= ALT_FIRST && n <= ALT_LAST ? 'alt' : 'main';
        return lane === expected;
      });
      button.classList.toggle('active', isActive);
    });
  }

  function schedule() {
    clearTimeout(state.timer);
    state.timer = setTimeout(update, 80);
  }

  function parsePickups() {
    const raw = $('pickups').value.trim();
    if (!raw) return { list: [], error: null };
    const list = [];
    const seen = new Set();
    for (const part of raw.split(/[\s,;]+/).filter(Boolean)) {
      const match = part.match(/^(\d{1,3})@(\d{1,2})$/);
      if (!match) return { list, error: `Unrecognised pickup constraint “${part}”. Use itemId@floor.` };
      const item = +match[1];
      const floor = +match[2];
      if (!data.itemsData.names[item]) return { list, error: `Collectible ${item} is not in the Repentance+ item table.` };
      if (floor < 1 || floor > MAX_FLOOR) return { list, error: `Pickup floor ${floor} is outside 1–${MAX_FLOOR}.` };
      if (!seen.has(item)) {
        seen.add(item);
        list.push({ item, floor });
      }
    }
    list.sort((a, b) => a.floor - b.floor);
    return { list: list.slice(0, TSA.analysis.MAX_PICKUPS), error: null };
  }

  function readConstraints() {
    const normalized = TSA.rng.normalizeSeed($('seed').value || '');
    const seed = TSA.rng.stringToSeed(normalized);
    const pickups = parsePickups();
    const character = clampInt($('character').value, 0, 40);
    return {
      seedText: normalized,
      seed,
      character,
      hard: $('hard').value === 'true',
      unlocks: $('unlocks').value,
      keys: clampInt($('keys').value, 0, 99),
      coins: clampInt($('coins').value, 0, 999),
      fullHealth: $('fullHealth').checked,
      lowHealth: $('lowHealth').checked,
      enterTreasureRooms: $('enterTreasureRooms').checked,
      devilVisited: $('devilVisited').checked,
      bookPickedUp: $('bookPickedUp').checked,
      noCurses: $('noCurses').checked,
      edensBlessing: $('edensBlessing').checked,
      cainBirthright: $('cainBirthright').checked,
      enterPlanetariums: $('enterPlanetariums').checked,
      luck: Number($('luck').value) || 0,
      pickups: pickups.list,
      pickupError: pickups.error,
    };
  }

  function settingsFor(c) {
    const plain = {
      hard: c.hard,
      unlocks: c.unlocks,
      character: c.character,
      keys: c.keys,
      coins: c.coins,
      fullHealth: c.fullHealth,
      lowHealth: c.lowHealth,
      enterTreasureRooms: c.enterTreasureRooms,
      devilVisited: c.devilVisited,
      bookPickedUp: c.bookPickedUp,
      noCurses: c.noCurses,
      luck: c.luck,
      edensBlessing: c.edensBlessing,
      pickups: c.pickups,
    };
    if (c.unlocks === 'save' && state.save) {
      plain.ach = Array.from(state.save.ach);
      plain.counters = state.save.counters;
    }
    return Object.assign(TSA.analysis.settingsFrom(plain), {
      cainBirthright: c.cainBirthright,
      enterPlanetariums: c.enterPlanetariums,
      skippedTreasure: state.skippedTreasure,
      enteredTreasure: state.enteredTreasure,
    });
  }

  function clearResults(label) {
    state.result = null;
    $('run-title').textContent = label;
    $('run-subtitle').textContent = 'Generation withheld until the invalid constraint is corrected.';
    clear($('floor-nav'));
    clear($('eden-panel'));
    $('eden-panel').hidden = true;
    clear($('floors'));
  }

  function update() {
    const c = readConstraints();
    renderLedger(c);
    if (!c.seed) {
      clearResults('Invalid seed');
      showNotice('Enter a valid eight-character Isaac seed. The checksum character is validated by the game encoding.');
      return;
    }
    if (c.pickupError) {
      clearResults('Invalid pickup constraint');
      showNotice(c.pickupError);
      return;
    }
    hideNotice();
    if (c.seed !== state.lastSeed) {
      state.skippedTreasure.clear();
      state.enteredTreasure.clear();
      state.lastSeed = c.seed;
    }
    try {
      const route = state.route.slice();
      const result = TSA.analysis.analyze(c.seed, {
        rooms: data.rooms,
        items: data.itemsData,
        eden: data.eden,
        pickups: data.pickups,
      }, settingsFor(c), route, {
        deals: true,
        drops: false,
        planetariums: true,
        rerolls: 0,
      });
      result.route = route;
      state.result = result;
      render(c, result);
    } catch (err) {
      console.error(err);
      clearResults('Generation failed');
      showNotice(`Generation failed closed: ${err.message}`);
    }
  }

  function showNotice(text) {
    const n = $('notice');
    n.textContent = text;
    n.hidden = false;
  }
  function hideNotice() { $('notice').hidden = true; }

  function renderLedger(c) {
    const rows = [
      ['exact', `seed ${c.seedText || 'invalid'}`],
      ['exact', `${characterName(c.character)}, ${c.hard ? 'Hard' : 'Normal'}, ${c.unlocks === 'all' ? 'all unlocks' : 'fresh unlocks'}`],
      ['exact', `route ${state.route.map(x => x === 'alt' ? 'A' : 'M').join('')}`],
      ['dependent', `${c.coins} coins, ${c.keys} keys, luck ${c.luck}`],
      ['dependent', `${c.fullHealth ? 'full health' : 'not full health'}${c.lowHealth ? ', low health' : ''}`],
      ['dependent', `${c.enterTreasureRooms ? 'enter' : 'skip'} treasure rooms, ${c.enterPlanetariums ? 'enter' : 'skip'} planetariums`],
      ['dependent', `${c.devilVisited ? 'devil visited' : 'no devil visit'}, ${c.bookPickedUp ? 'book touched' : 'no book touch'}`],
      ['dependent', c.pickups.length ? `${c.pickups.length} pickup constraint${c.pickups.length === 1 ? '' : 's'}` : 'no extra pickups'],
      ['branch', 'devil and angel contents are separate branches'],
    ];
    const ul = clear($('constraint-ledger'));
    for (const [kind, text] of rows) {
      const li = h('li');
      li.append(h('strong', '', kind), h('span', '', text));
      ul.appendChild(li);
    }
    $('ledger-count').textContent = `${rows.filter(r => r[0] === 'exact').length} fixed`;
  }

  function characterName(id) {
    return (CHARACTERS.find(c => c.id === id) || CHARACTERS[0]).name;
  }

  function render(c, result) {
    const seedText = TSA.rng.seedToString(c.seed);
    $('run-title').textContent = seedText;
    const xlCount = result.floors.filter(f => f.xl).length;
    $('run-subtitle').textContent = `${characterName(c.character)} · ${c.hard ? 'Hard' : 'Normal'} · ${result.floors.length} generated floors${xlCount ? ` · ${xlCount} XL` : ''}`;
    renderFloorNav(result);
    renderEden(c, result);
    const list = clear($('floors'));
    for (const floor of result.floors) list.appendChild(renderFloor(floor));
  }

  function renderFloorNav(result) {
    const nav = clear($('floor-nav'));
    for (const f of result.floors) {
      const a = h('a', '', `${f.n} · ${shortFloorName(f.name)}`);
      a.href = `#floor-${f.n}`;
      nav.appendChild(a);
    }
  }
  function shortFloorName(name) { return name.replace('Burning ', 'B. ').replace('Flooded ', 'F. ').replace('Scarred ', 'S. '); }

  function renderEden(c, result) {
    const panel = $('eden-panel');
    clear(panel);
    const isEden = c.character === TSA.analysis.CHAR.EDEN || c.character === TSA.analysis.CHAR.TAINTED_EDEN;
    if (!isEden || !result.eden) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    panel.appendChild(h('h3', '', `${characterName(c.character)} opening constraint`));
    const kit = h('div', 'eden-kit');
    const parts = [
      ['active', itemName(result.eden.active)],
      ['passive', itemName(result.eden.passive)],
      ['hearts', `${result.eden.hearts.red} red / ${result.eden.hearts.soul} soul`],
      ['pickups', `${result.eden.coins}¢ · ${result.eden.keys} keys · ${result.eden.bombs} bombs`],
    ];
    for (const [label, value] of parts) {
      const row = h('span', 'badge exact', `${label}: ${value}`);
      kit.appendChild(row);
    }
    panel.appendChild(kit);
  }

  function renderFloor(f) {
    const card = h('article', `floor-card ${f.xl ? 'xl' : ''}`);
    card.id = `floor-${f.n}`;
    const head = h('header', 'floor-head');
    const titleWrap = h('div', 'floor-title');
    titleWrap.append(h('span', 'floor-number', `FLOOR ${f.n}`), h('h3', '', f.name));
    if (f.xl) titleWrap.appendChild(h('span', 'badge exact', 'XL constraint'));
    head.appendChild(titleWrap);
    const meta = h('div', 'floor-meta');
    meta.appendChild(h('span', 'badge neutral', `${f.rooms.length} rooms`));
    meta.appendChild(h('span', 'badge neutral', `${f.attempts} attempt${f.attempts === 1 ? '' : 's'}`));
    meta.appendChild(h('span', 'badge neutral', hex(f.stageSeed)));
    for (const curse of curseNames(f.curse)) meta.appendChild(h('span', 'badge dependent', `curse: ${curse}`));
    head.appendChild(meta);
    card.appendChild(head);

    const body = h('div', 'floor-body');
    const mapZone = h('div', 'map-zone');
    mapZone.appendChild(renderMap(f));
    mapZone.appendChild(renderLegend(f));
    const note = h('div', 'map-note', 'Start is outlined. Secret rooms are dashed. Large rooms occupy every shown cell.');
    mapZone.appendChild(note);
    body.appendChild(mapZone);

    const details = h('div', 'detail-zone');
    details.appendChild(renderConstraintCallout(f));
    details.appendChild(renderScan(f));
    const grid = h('div', 'detail-grid');
    grid.appendChild(renderBossCard(f));
    grid.appendChild(renderTreasureCard(f));
    grid.appendChild(renderDealCard(f, 'devil'));
    grid.appendChild(renderDealCard(f, 'angel'));
    grid.appendChild(renderOtherItemsCard(f));
    grid.appendChild(renderShopCard(f));
    details.appendChild(grid);
    body.appendChild(details);
    card.appendChild(body);
    return card;
  }

  function renderMap(f) {
    const frame = h('div', 'map-frame');
    frame.setAttribute('role', 'img');
    frame.setAttribute('aria-label', `${f.name} room map`);
    const cells = new Map();
    const startRoom = f.rooms.find(r => occupies(r, 6, 6)) || f.rooms.find(r => r.distance === 0);
    for (const room of f.rooms) {
      for (const [x, y] of TSA.geo.cells(room.x, room.y, room.shape)) {
        cells.set(y * 13 + x, room);
      }
    }
    for (let i = 0; i < 169; i++) {
      const room = cells.get(i);
      if (!room) {
        frame.appendChild(h('div', 'map-cell empty'));
        continue;
      }
      const rt = roomType(room.type);
      const isStart = startRoom && room.id === startRoom.id;
      const cell = h('button', `map-cell rt-${rt.key} ${isStart ? 'start' : ''} ${room.skipped ? 'skipped' : ''}`, isStart ? 'S' : rt.short);
      cell.type = 'button';
      cell.title = `${rt.name} · room ${room.id} · variant ${room.variant}`;
      cell.setAttribute('aria-label', `${rt.name} at grid ${i}${isStart ? ', starting room' : ''}`);
      if (rt.hidden) cell.classList.add('hidden-room');
      cell.addEventListener('click', () => {
        if (room.type === 4) {
          const key = TSA.run.treasureKey(f.n, f.lane, room.index);
          const baseline = $('enterTreasureRooms').checked;
          const currentlyEntered = state.enteredTreasure.has(key) || (!state.skippedTreasure.has(key) && baseline);
          const nextEntered = !currentlyEntered;
          state.skippedTreasure.delete(key);
          state.enteredTreasure.delete(key);
          if (nextEntered !== baseline) (nextEntered ? state.enteredTreasure : state.skippedTreasure).add(key);
          update();
          return;
        }
        frame.querySelectorAll('.selected').forEach(x => x.classList.remove('selected'));
        for (const r of f.rooms) if (r.id === room.id) {
          for (const [x, y] of TSA.geo.cells(r.x, r.y, r.shape)) {
            const idx = y * 13 + x;
            if (frame.children[idx]) frame.children[idx].classList.add('selected');
          }
        }
        state.selectedRoom = { floor: f.n, room: room.id };
      });
      frame.appendChild(cell);
    }
    return frame;
  }

  function occupies(room, x, y) {
    return TSA.geo.cells(room.x, room.y, room.shape).some(([cx, cy]) => cx === x && cy === y);
  }

  function renderLegend(f) {
    const legend = h('div', 'map-legend');
    const present = new Set(f.rooms.map(r => r.type));
    for (const type of SPECIAL_ROOMS.filter(t => present.has(t))) {
      const rt = roomType(type);
      const item = h('span', 'legend-item');
      const sw = h('span', `legend-swatch rt-${rt.key}`);
      item.append(sw, h('span', '', rt.name));
      legend.appendChild(item);
    }
    return legend;
  }

  function renderConstraintCallout(f) {
    const callout = h('div', 'constraint-callout');
    const bits = [];
    if (f.n === 1) bits.push('Floor 1 is fixed by the start constraints before play can diverge.');
    else bits.push('This floor is exact only while the route and floor-start assumptions remain true.');
    if (f.xl) bits.push('Curse of the Labyrinth merges this floor with the next route slot.');
    if (f.deals && !f.deals.possible) bits.push('No deal door can open behind this boss; both contents are still shown as reference branches.');
    else bits.push('Devil and angel contents are alternatives, not simultaneous loot.');
    callout.textContent = bits.join(' ');
    return callout;
  }

  function renderScan(f) {
    const box = h('div', 'room-scan');
    for (const type of SPECIAL_ROOMS) {
      const count = f.rooms.filter(r => r.type === type).length;
      if (!count) continue;
      box.appendChild(h('span', `room-chip ${type !== 1 ? 'special' : ''}`, `${roomType(type).name}${count > 1 ? ` ×${count}` : ''}`));
    }
    return box;
  }

  function detailCard(title, badgeText, wide) {
    const card = h('section', `detail-card ${wide ? 'wide' : ''}`);
    const head = h('h4');
    head.append(h('span', '', title));
    if (badgeText) head.appendChild(h('span', 'badge neutral', badgeText));
    card.appendChild(head);
    return card;
  }

  function renderBossCard(f) {
    const card = detailCard('Boss constraint', 'seeded');
    const list = h('div', 'item-list');
    const bossId = f.boss && f.boss.id < 0 && f.rooms.find(r => r.type === 5) ? f.rooms.find(r => r.type === 5).subtype : f.boss.id;
    list.appendChild(itemRow(bossName(bossId), f.boss.doubleTrouble ? 'double trouble' : `id ${bossId}`));
    if (f.extraBosses && f.extraBosses.length) {
      for (const b of f.extraBosses) list.appendChild(itemRow(bossName(b.id), 'extra boss'));
    }
    const rewards = f.rewards && f.rewards.length ? f.rewards : (f.reward ? [f.reward] : []);
    for (const reward of rewards) {
      if (!reward || !reward.item) continue;
      const bossLabel = reward.bossId !== undefined && rewards.length > 1 ? ` · ${bossName(reward.bossId)}` : '';
      list.appendChild(itemRow(itemName(reward.item), `reward · ${poolName(reward.pool)}${bossLabel}`));
      for (const option of reward.options || []) {
        list.appendChild(itemRow(itemName(option.item), `There's Options · ${poolName(option.pool)}`));
      }
      if (reward.extra) {
        list.appendChild(itemRow(reward.extra.item ? itemName(reward.extra.item) : `Trinket ${reward.extra.trinket}`, 'boss extra drop'));
      }
    }
    if (!rewards.some(r => r && r.item)) {
      list.appendChild(h('div', 'empty-state', 'No boss item reward on this floor.'));
    }
    card.appendChild(list);
    return card;
  }

  function supplyName(p) {
    if (p.variant === 10) return ['Pickup', 'Red heart', 'Half red heart', 'Soul heart', 'Eternal heart', 'Double red heart'][p.subtype] || `Heart ${p.subtype}`;
    if (p.variant === 20) return ['Pickup', 'Penny', 'Nickel', 'Dime'][p.subtype] || `Coin ${p.subtype}`;
    if (p.variant === 30) return p.subtype === 2 ? 'Key ring' : 'Key';
    if (p.variant === 40) return p.subtype === 4 ? 'Double bomb' : 'Bomb';
    if (p.variant === 69) return 'Grab bag';
    if (p.variant === 70) return 'Pill';
    if (p.variant === 90) return 'Battery';
    if (p.variant === 300) return p.subtype ? `Card/rune ${p.subtype}` : 'Card/rune';
    if (p.variant === 350) return 'Trinket';
    return `Pickup ${p.variant}/${p.subtype}`;
  }

  function itemRows(pickups, opts = {}) {
    const list = h('div', 'item-list');
    const items = (pickups || []).filter(p => p && (p.item || opts.includeSupplies));
    if (!items.length) {
      list.appendChild(h('div', 'empty-state', opts.empty || 'No collectible pedestal.'));
      return list;
    }
    for (const p of items) {
      const meta = [];
      if (p.pool >= 0) meta.push(poolName(p.pool));
      if (p.price > 0) meta.push(`${p.price}¢`);
      if (p.price < 0) meta.push(`${-p.price} heart${p.price === -1 ? '' : 's'}`);
      if (p.sale) meta.push('sale');
      list.appendChild(itemRow(p.item ? itemName(p.item) : supplyName(p), meta.join(' · ') || 'seeded'));
    }
    return list;
  }

  function itemRow(name, meta) {
    const row = h('div', 'item-row');
    row.append(h('span', 'item-name', name), h('span', 'item-meta', meta || ''));
    return row;
  }

  function renderTreasureCard(f) {
    const treasures = (f.items || []).filter(g => g.type === 4);
    const card = detailCard('Treasure rooms', `${treasures.length} room${treasures.length === 1 ? '' : 's'}`);
    if (!treasures.length) {
      card.appendChild(h('div', 'empty-state', 'No treasure room generated under these constraints.'));
      return card;
    }
    for (const group of treasures) {
      const wrap = h('div', 'item-list');
      const label = [`room ${group.room}`];
      if (group.choice) label.push('choice');
      if (group.moreOptions) label.push('More Options');
      if (group.skipped) label.push('skipped branch');
      wrap.appendChild(h('div', 'item-sub', label.join(' · ')));
      wrap.appendChild(itemRows(group.pickups, { empty: 'Nothing spawns while this room is skipped.' }));
      card.appendChild(wrap);
    }
    return card;
  }

  function renderDealCard(f, which) {
    const isDevil = which === 'devil';
    const card = detailCard(isDevil ? 'Devil deal branch' : 'Angel deal branch', 'alternative');
    const deal = f.deals && f.deals[which];
    if (!deal) {
      card.appendChild(h('div', 'empty-state', 'No deal room is defined for this floor.'));
      return card;
    }
    if (f.deals.doorChances) {
      const chances = h('div', 'chance-table');
      const rows = [
        ['no red-heart damage', f.deals.doorChances.clean],
        ['hit before boss', f.deals.doorChances.floorHit],
        ['hit in boss fight', f.deals.doorChances.bossHit],
      ];
      for (const [label, value] of rows) {
        const row = h('div', 'chance-row');
        row.append(h('span', '', label), h('strong', '', pct(value || 0)));
        chances.appendChild(row);
      }
      card.appendChild(chances);
    } else {
      card.appendChild(h('div', 'empty-state', 'Door cannot open on this floor.'));
    }
    card.appendChild(itemRows(deal.pickups, { empty: `The ${which} layout contains no item pedestal.` }));
    if (isDevil && deal.krampus && deal.krampus.possible) {
      card.appendChild(h('div', 'item-sub', `Krampus roll ${deal.krampus.roll}; active only under the run's deal history.`));
    }
    return card;
  }

  function renderOtherItemsCard(f) {
    const groups = (f.items || []).filter(g => g.type !== 4 && g.type !== 2);
    const card = detailCard('Other item rooms', 'pool order', true);
    if (!groups.length) {
      card.appendChild(h('div', 'empty-state', 'No planetarium, secret, curse, library, challenge, or other collectible room generated.'));
      return card;
    }
    for (const group of groups) {
      const wrap = h('div', 'item-list');
      wrap.appendChild(h('div', 'item-sub', `${roomType(group.type).name} · room ${group.room}`));
      wrap.appendChild(itemRows(group.pickups));
      card.appendChild(wrap);
    }
    return card;
  }

  function renderShopCard(f) {
    const groups = (f.items || []).filter(g => g.type === 2);
    const card = detailCard('Shop inventory', 'prices included');
    if (!groups.length) {
      card.appendChild(h('div', 'empty-state', 'No shop generated under these constraints.'));
      return card;
    }
    for (const group of groups) {
      const wrap = h('div', 'item-list');
      wrap.appendChild(h('div', 'item-sub', `Shop · room ${group.room}`));
      wrap.appendChild(itemRows(group.pickups, { includeSupplies: true, empty: 'No shop wares.' }));
      card.appendChild(wrap);
    }
    return card;
  }

  async function start() {
    initControls();
    try {
      await loadData();
      update();
    } catch (err) {
      console.error(err);
      $('run-title').textContent = 'Data failed to load';
      $('run-subtitle').textContent = err.message;
      showNotice('The local room/item data could not be loaded. Serve the directory over HTTP rather than opening index.html as a file.');
    }
  }

  document.addEventListener('DOMContentLoaded', start);
})();
