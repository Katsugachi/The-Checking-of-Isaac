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
  function roomType(type, subtype) {
    if (type === 11 && subtype === 1) return { ...ROOM_TYPES[11], name: 'Boss Challenge Room' };
    return ROOM_TYPES[type] || ROOM_TYPES[1];
  }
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
      minimapIcons: 'assets/ui/minimap-icons.json',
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
        $('save-file').textContent = file.name;
        update();
      } catch (err) {
        showNotice('This is not a readable Repentance+ persistent save file.');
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
    if (!c.seed) {
      clearResults(c.seedText ? 'Invalid seed' : '');
      if (c.seedText) showNotice('Enter a valid eight-character Isaac seed. The checksum character is validated by the game encoding.');
      else hideNotice();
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
      if (state.focusTreasure) {
        const key = state.focusTreasure;
        state.focusTreasure = null;
        const focused = document.querySelector(`[data-treasure-key="${key}"]`);
        if (focused) focused.focus();
      }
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
      ['dependent', 'Greed assumes secret rooms and shops are entered, with no donations, donation machine explosions, or shopkeeper kills'],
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
    $('run-subtitle').textContent = `${characterName(c.character)} · ${c.hard ? 'Hard' : 'Normal'} · ${c.unlocks === 'all' ? 'all unlocks' : c.unlocks === 'save' ? 'save unlocks' : 'fresh unlocks'}${xlCount ? ` · ${xlCount} XL` : ''}`;
    renderFloorNav(result);
    renderEden(c, result);
    const list = clear($('floors'));
    for (const floor of result.floors) list.appendChild(renderFloor(floor));
  }

  function characterName(id) {
    return (CHARACTERS.find(c => c.id === id) || CHARACTERS[0]).name;
  }

  function renderFloorNav(result) {
    const nav = clear($('floor-nav'));
    for (const f of result.floors) {
      const b = h('button', '', shortFloorName(f.name));
      b.type = 'button';
      b.addEventListener('click', () => {
        document.querySelectorAll('.floor-card.current').forEach(x => x.classList.remove('current'));
        nav.querySelectorAll('button').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
        const card = document.getElementById(`floor-${f.n}`);
        if (card) {
          card.classList.add('current');
          card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
      nav.appendChild(b);
    }
  }
  function shortFloorName(name) { return name.replace('Burning ', 'B.').replace('Flooded ', 'F.').replace('Scarred ', 'S.').replace(' II', '2').replace(' I', '1'); }

  function renderEden(c, result) {
    const panel = $('eden-panel');
    clear(panel);
    const isEden = c.character === TSA.analysis.CHAR.EDEN || c.character === TSA.analysis.CHAR.TAINTED_EDEN;
    if (!isEden || !result.eden) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    panel.appendChild(itemVisual({ item: result.eden.active }, 'active'));
    panel.appendChild(itemVisual({ item: result.eden.passive }, 'passive'));
    panel.appendChild(h('span', 'muted', `${result.eden.hearts.red} red / ${result.eden.hearts.soul} soul · ${result.eden.coins}¢ · ${result.eden.keys} keys · ${result.eden.bombs} bombs`));
  }

  function renderFloor(f) {
    const card = h('article', 'floor-card');
    card.id = `floor-${f.n}`;
    const heading = h('header', 'floor-heading');
    heading.appendChild(h('h2', '', f.name));
    const bits = [`${f.rooms.length} rooms`];
    if (f.xl) bits.push('XL');
    for (const curse of curseNames(f.curse)) bits.push(curse);
    heading.appendChild(h('span', '', bits.join(' · ')));
    card.appendChild(heading);

    const mapWrap = h('div', 'map-wrap');
    mapWrap.appendChild(renderMap(f));
    card.appendChild(mapWrap);

    const details = h('div', 'floor-details');
    details.appendChild(renderBossBlock(f));
    details.appendChild(renderTreasureBlock(f));
    details.appendChild(renderDealBlock(f, 'devil'));
    details.appendChild(renderDealBlock(f, 'angel'));
    details.appendChild(renderShopBlock(f));
    details.appendChild(renderOtherBlock(f));
    card.appendChild(details);
    return card;
  }

  const ICON_BY_ROOM = {
    2: 'IconShop', 4: 'IconTreasureRoom', 5: 'IconBoss', 6: 'IconMiniboss',
    7: 'IconSecretRoom', 8: 'IconSuperSecretRoom', 9: 'IconArcade', 10: 'IconCurseRoom',
    11: 'IconAmbushRoom', 12: 'IconLibrary', 13: 'IconSacrificeRoom', 18: 'IconIsaacsRoom',
    19: 'IconBarrenRoom', 20: 'IconChestRoom', 21: 'IconDiceRoom', 24: 'IconPlanetarium',
    29: 'IconUltraSecretRoom',
  };

  function roomTileFrame(shape, state) {
    const small = shape <= 3;
    const vertical = shape === 4 || shape === 5;
    const horizontal = shape === 6 || shape === 7;
    const large = shape >= 8;
    let x;
    let y;
    if (small) {
      x = 108 + (shape - 1) * 18;
      y = state === 'current' ? 112 : state === 'visited' ? 48 : 176;
    } else if (vertical) {
      x = 108 + (shape - 4) * 18;
      y = state === 'current' ? 64 : state === 'visited' ? 0 : 128;
    } else if (horizontal) {
      x = 108 + (shape - 6) * 36;
      y = state === 'current' ? 96 : state === 'visited' ? 32 : 160;
    } else if (large) {
      const row = shape <= 10 ? 0 : 1;
      x = (shape <= 10 ? 144 + (shape - 8) * 36 : 180 + (shape - 11) * 36);
      y = (state === 'current' ? 64 : state === 'visited' ? 0 : 128) + row * 32;
    } else {
      x = 108;
      y = 176;
    }
    return [x, y, TSA.geo.DIMENSIONS[shape][0] * 36, TSA.geo.DIMENSIONS[shape][1] * 32];
  }

  function renderMap(f) {
    const grid = h('div', 'map-grid');
    grid.setAttribute('role', 'img');
    grid.setAttribute('aria-label', `${f.name} room map`);
    const cells = new Map();
    const startRoom = f.rooms.find(r => occupies(r, 6, 6)) || f.rooms.find(r => r.distance === 0);
    for (const room of f.rooms) {
      for (const [x, y] of TSA.geo.cells(room.x, room.y, room.shape)) cells.set(y * 13 + x, room);
    }
    for (let i = 0; i < 169; i++) {
      const room = cells.get(i);
      if (!room) {
        grid.appendChild(h('div', 'map-cell empty'));
        continue;
      }
      const x = i % 13;
      const y = Math.floor(i / 13);
      const rt = roomType(room.type, room.subtype);
      const isStart = startRoom && room.id === startRoom.id;
      const cell = h('div', `map-cell ${isStart ? 'start' : ''} ${rt.hidden ? 'secret' : ''} ${room.skipped ? 'skipped' : ''}`);
      cell.title = `${rt.name}${isStart ? ' · start' : ''}`;
      const tileX = room.x + (room.shape === TSA.geo.SHAPE.LTL ? 1 : 0);
      if (tileX === x && room.y === y) {
        const frame = roomTileFrame(room.shape, isStart ? 'current' : 'unvisited');
        const tile = h('div', 'map-tile');
        tile.style.left = `${(room.x - tileX) * 36}px`;
        tile.style.width = `${frame[2]}px`;
        tile.style.height = `${frame[3]}px`;
        tile.style.backgroundPosition = `-${frame[0] * 2}px -${frame[1] * 2}px`;
        const iconName = room.type === 11 && room.subtype === 1 ? 'IconBossAmbushRoom' : ICON_BY_ROOM[room.type];
        if (data.minimapIcons[iconName]) {
          const crop = data.minimapIcons[iconName];
          const icon = h('div', 'map-icon');
          const bx = crop[4] === undefined ? 0 : crop[4];
          const by = crop[5] === undefined ? 0 : crop[5];
          const bw = crop[6] === undefined ? crop[2] : crop[6] - crop[4];
          const bh = crop[7] === undefined ? crop[3] : crop[7] - crop[5];
          const dx = (32 - bw * 2) / 2 - bx * 2;
          const dy = (32 - bh * 2) / 2 - by * 2;
          icon.style.backgroundPosition = `${-crop[0] * 2 + dx}px ${-crop[1] * 2 + dy}px`;
          tile.appendChild(icon);
        }
        cell.appendChild(tile);
      }
      if (room.type === 4) {
        const key = TSA.run.treasureKey(f.n, f.lane, room.index);
        cell.dataset.treasureKey = key;
        cell.classList.add('clickable');
        cell.tabIndex = 0;
        cell.setAttribute('role', 'button');
        cell.addEventListener('keydown', ev => {
          if (ev.key !== 'Enter' && ev.key !== ' ') return;
          ev.preventDefault();
          state.focusTreasure = key;
          cell.click();
        });
        cell.addEventListener('click', () => {
          const baseline = $('enterTreasureRooms').checked;
          const currentlyEntered = state.enteredTreasure.has(key) || (!state.skippedTreasure.has(key) && baseline);
          const nextEntered = !currentlyEntered;
          state.skippedTreasure.delete(key);
          state.enteredTreasure.delete(key);
          if (nextEntered !== baseline) (nextEntered ? state.enteredTreasure : state.skippedTreasure).add(key);
          update();
        });
      }
      grid.appendChild(cell);
    }
    return grid;
  }

  function occupies(room, x, y) {
    return TSA.geo.cells(room.x, room.y, room.shape).some(([cx, cy]) => cx === x && cy === y);
  }

  function block(title, note) {
    const section = h('section', 'result-block');
    section.appendChild(h('h3', '', title));
    if (note) section.appendChild(h('div', 'muted', note));
    return section;
  }

  function itemVisual(p, meta) {
    const row = h('div', 'item-row');
    if (p.item) {
      const img = h('img', 'item-icon');
      img.src = `assets/items/${p.item}.png`;
      img.alt = itemName(p.item);
      img.loading = 'lazy';
      img.onerror = () => img.classList.add('missing');
      row.appendChild(img);
    }
    const label = h('span', '', p.item ? itemName(p.item) : supplyName(p));
    if (meta) label.title = meta;
    row.appendChild(label);
    if (meta) row.appendChild(h('small', '', meta));
    return row;
  }

  function supplyName(p) {
    if (p.variant === 10) return ['Pickup', 'Red heart', 'Half red heart', 'Soul heart', 'Eternal heart', 'Double red heart'][p.subtype] || `Heart ${p.subtype}`;
    if (p.variant === 20) return ['Pickup', 'Penny', 'Nickel', 'Dime'][p.subtype] || `Coin ${p.subtype}`;
    if (p.variant === 30) return p.subtype === 2 ? 'Key ring' : 'Key';
    if (p.variant === 40) return ({ 1: 'Bomb', 2: 'Double bomb', 3: 'Troll bomb', 4: 'Golden bomb', 5: 'Mega troll bomb' })[p.subtype] || `Bomb ${p.subtype}`;
    if (p.variant === 69) return 'Grab bag';
    if (p.variant === 70) return 'Pill';
    if (p.variant === 90) return 'Battery';
    if (p.variant === 300) return p.subtype ? `Card/rune ${p.subtype}` : 'Card/rune';
    if (p.variant === 350) return 'Trinket';
    return `Pickup ${p.variant}/${p.subtype}`;
  }

  function pickupMeta(p) {
    const meta = [];
    if (p.price > 0) meta.push(`${p.price}¢`);
    if (p.price < 0) meta.push(`${-p.price}♥`);
    if (p.sale) meta.push('sale');
    return meta.join(' ');
  }

  function itemRows(pickups, opts = {}) {
    const list = h('div', 'item-list');
    const items = (pickups || []).filter(p => p && (p.item || opts.includeSupplies));
    if (!items.length) {
      list.appendChild(h('div', 'muted', opts.empty || 'None'));
      return list;
    }
    for (const p of items) list.appendChild(itemVisual(p, pickupMeta(p)));
    return list;
  }

  function renderBossBlock(f) {
    const box = block('Boss');
    const bossId = f.boss && f.boss.id < 0 && f.rooms.find(r => r.type === 5) ? f.rooms.find(r => r.type === 5).subtype : f.boss.id;
    const ul = h('ul', 'compact-list');
    ul.appendChild(h('li', '', `${f.boss && f.boss.doubleTrouble ? 'Double Trouble · ' : ''}${bossName(bossId)}`));
    for (const b of f.extraBosses || []) ul.appendChild(h('li', '', bossName(b.id)));
    box.appendChild(ul);
    const rewards = f.rewards && f.rewards.length ? f.rewards : (f.reward ? [f.reward] : []);
    const list = h('div', 'item-list');
    for (const reward of rewards) {
      if (reward && reward.item) list.appendChild(itemVisual({ item: reward.item }, rewards.length > 1 && reward.bossId !== undefined ? bossName(reward.bossId) : ''));
      for (const option of (reward && reward.options) || []) list.appendChild(itemVisual({ item: option.item }, 'options'));
      if (reward && reward.extra) {
        if (reward.extra.item) list.appendChild(itemVisual({ item: reward.extra.item }, 'extra'));
        else {
          const row = h('div', 'item-row');
          row.append(h('span', '', `Trinket ${reward.extra.trinket}`), h('small', '', 'extra'));
          list.appendChild(row);
        }
      }
    }
    if (list.children.length) box.appendChild(list);
    return box;
  }

  function renderTreasureBlock(f) {
    const treasures = (f.items || []).filter(g => g.type === 4);
    const box = block('Treasure');
    if (!treasures.length) {
      box.appendChild(h('div', 'muted', 'None'));
      return box;
    }
    for (const group of treasures) {
      const notes = [];
      if (group.choice) notes.push('choose one');
      if (group.moreOptions) notes.push('More Options');
      if (group.skipped) notes.push('skipped branch');
      if (notes.length) box.appendChild(h('div', 'muted', notes.join(' · ')));
      box.appendChild(itemRows(group.pickups, { empty: 'None' }));
    }
    return box;
  }

  function renderDealBlock(f, which) {
    const isDevil = which === 'devil';
    const deal = f.deals && f.deals[which];
    let note = '';
    if (f.deals && !f.deals.possible) note = 'no door · reference';
    else if (f.deals && f.deals.doorChances) note = isDevil ? `${pct(f.deals.doorChances.clean || 0)} door` : 'same door';
    const box = block(isDevil ? 'Devil' : 'Angel', note);
    if (!deal) {
      box.appendChild(h('div', 'muted', 'None'));
      return box;
    }
    box.appendChild(itemRows(deal.pickups, { empty: 'None' }));
    return box;
  }

  function renderShopBlock(f) {
    const groups = (f.items || []).filter(g => g.type === 2);
    const box = block('Shop');
    if (!groups.length) {
      box.appendChild(h('div', 'muted', 'None'));
      return box;
    }
    for (const group of groups) {
      if (group.encounter) box.appendChild(h('div', '', group.encounter));
      else box.appendChild(itemRows(group.pickups, { includeSupplies: true, empty: 'None' }));
    }
    return box;
  }

  function renderOtherBlock(f) {
    const groups = (f.items || []).filter(g => g.type !== 4 && g.type !== 2);
    const box = block('Other');
    if (!groups.length) {
      box.appendChild(h('div', 'muted', 'None'));
      return box;
    }
    for (const group of groups) {
      box.appendChild(h('div', 'muted', roomType(group.type, f.rooms.find(room => room.id === group.room)?.subtype).name));
      if (group.encounter) box.appendChild(h('div', '', group.encounter));
      else box.appendChild(itemRows(group.pickups));
    }
    return box;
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
