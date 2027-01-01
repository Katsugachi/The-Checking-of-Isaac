/* The Checking of Isaac browser shell for the local TSA generation engine. */
'use strict';

(function () {
  const $ = id => document.getElementById(id);
  const MAX_FLOOR = 12;
  const ALT_FIRST = 2;
  const ALT_LAST = 11;
  const SAVE_KEY = 'checking-of-isaac.save.v1';

  const CHARACTERS = [
    { id: 0, name: 'Isaac' }, { id: 1, name: 'Magdalene' }, { id: 2, name: 'Cain' }, { id: 3, name: 'Judas' },
    { id: 4, name: '???' }, { id: 5, name: 'Eve' }, { id: 6, name: 'Samson' }, { id: 7, name: 'Azazel' },
    { id: 8, name: 'Lazarus' }, { id: 9, name: 'Eden' }, { id: 10, name: 'The Lost' }, { id: 13, name: 'Lilith' },
    { id: 14, name: 'Keeper' }, { id: 15, name: 'Apollyon' }, { id: 16, name: 'The Forgotten' },
    { id: 18, name: 'Bethany' }, { id: 19, name: 'Jacob & Esau' },
    { id: 21, name: 'Tainted Isaac' }, { id: 22, name: 'Tainted Magdalene' }, { id: 23, name: 'Tainted Cain' }, { id: 24, name: 'Tainted Judas' },
    { id: 25, name: 'Tainted ???' }, { id: 26, name: 'Tainted Eve' }, { id: 27, name: 'Tainted Samson' },
    { id: 28, name: 'Tainted Azazel' }, { id: 29, name: 'Tainted Lazarus' }, { id: 30, name: 'Tainted Eden' },
    { id: 31, name: 'Tainted Lost' }, { id: 32, name: 'Tainted Lilith' }, { id: 33, name: 'Tainted Keeper' }, { id: 34, name: 'Tainted Apollyon' },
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
    23: { key: 'exit', name: 'Exit' },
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
    purchases: {},
    actions: {},
    shopSlot: {},
    greedViews: {},
    dealVisits: {},
    floorResources: {},
    mode: null,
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
    return CURSES.filter(([bit]) => mask & bit).map(([bit, name]) =>
      bit === 1 ? 'Curse of Darkness' : 'Curse of the ' + name);
  }

  async function loadData() {
    const files = {
      layouts: 'data/tsa-layouts.json',
      rooms: 'data/tsa-rooms.json',
      itemsData: 'data/tsa-items-data.json',
      pickups: 'data/tsa-pickups-data.json',
      eden: 'data/tsa-eden-data.json',
      bosses: 'data/tsa-bosses.json',
      minimapIcons: 'assets/ui/minimap-icons.json',
      frames: 'assets/ui/room-art.json',
    };
    const sheet = new Image();
    sheet.src = 'assets/ui/room-art.webp';
    const requests = Object.entries(files).map(async ([key, path]) => {
      const res = await fetch(path);
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
      return [key, await res.json()];
    });
    const [entries] = await Promise.all([Promise.all(requests), sheet.decode()]);
    for (const [key, value] of entries) data[key] = value;
    data.art = { frames: data.frames, sheet };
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
    // Text fields already update on input. Their late change event would re-render
    // under the next click and close the panel that was just opened.
    $('controls').addEventListener('change', event => {
      if (!event.target.matches('input:not([type="checkbox"])')) schedule();
    });
    $('save-file').addEventListener('click', () => $('save-input').click());
    $('save-input').addEventListener('change', importSave);
    setSave(null);
    $('forget-save').addEventListener('click', () => {
      try {
        localStorage.removeItem(SAVE_KEY);
      } catch {
        $('save-status').textContent = 'Browser storage unavailable. Could not remove the saved unlocks.';
        return;
      }
      setSave(null);
      update();
    });
    try {
      const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (saved && typeof saved.name === 'string' && Array.isArray(saved.ach) && saved.ach.length &&
          saved.ach.every(Number.isInteger) && Array.isArray(saved.counters) && saved.counters.every(Number.isInteger)) {
        setSave(saved);
      }
    } catch {
      $('save-status').textContent = 'Could not restore saved unlocks.';
    }
  }

  function setSave(save) {
    state.save = save;
    const unlocks = $('unlocks');
    unlocks.querySelector('option[value="save"]').disabled = !save;
    if (save) unlocks.value = 'save';
    else if (unlocks.value === 'save') unlocks.value = 'none';
    $('save-file').textContent = save ? save.name : 'Load save';
    $('forget-save').hidden = !save;
    $('save-status').textContent = save ? 'Unlocks saved on this device.' : 'Load your slot’s persistentgamedata .dat or save ZIP.';
  }

  async function importSave() {
    const input = $('save-input');
    const file = input.files[0];
    if (!file) return;
    const status = $('save-status');
    $('save-file').disabled = true;
    $('forget-save').disabled = true;
    status.textContent = 'Reading save…';
    try {
      const bytes = await file.arrayBuffer();
      const progress = await TSA.save.parse(bytes);
      setSave({ name: file.name, ...progress });
    } catch (err) {
      status.textContent = err instanceof DOMException
        ? 'The browser could not read this file. Try choosing a local copy.'
        : err.message;
      return;
    } finally {
      input.value = '';
      $('save-file').disabled = false;
      $('forget-save').disabled = false;
    }
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(state.save));
    } catch {
      status.textContent = 'Loaded for this visit only. Could not save unlocks on this device.';
    }
    update();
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
    for (const part of raw.split(/[\s,;]+/).filter(Boolean)) {
      const match = part.match(/^(\d{1,3})@(\d{1,2})$/);
      if (!match) return { list, error: `Unrecognised pickup constraint “${part}”. Use itemId@floor.` };
      const item = +match[1];
      const floor = +match[2];
      if (!data.itemsData.names[item]) return { list, error: `Collectible ${item} is not in the Repentance+ item table.` };
      if (floor < 1 || floor > MAX_FLOOR) return { list, error: `Pickup floor ${floor} must be between 1 and ${MAX_FLOOR}.` };
      list.push({ item, floor });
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
      hard: $('hard').value === 'true' || $('hard').value === 'greedier',
      greed: $('hard').value.startsWith('greed'),
      greedier: $('hard').value === 'greedier',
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
      greed: c.greed,
      greedier: c.greedier,
      purchases: state.purchases,
      actions: state.actions,
      dealVisits: state.dealVisits,
      floorResources: state.floorResources,
      unlocks: c.unlocks,
      character: c.character,
      keys: c.keys,
      coins: c.coins,
      fullHealth: c.fullHealth,
      lowHealth: c.lowHealth,
      enterTreasureRooms: c.enterTreasureRooms,
      devilVisited: c.devilVisited,
      dealRoute: state.dealRoute,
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
    $('guide').open = false;
    $('guide').hidden = true;
    clear($('guide-body'));
    $('run-title').textContent = label;
    $('run-subtitle').textContent = label ? 'Generation withheld until the invalid constraint is corrected.' : 'Enter a seed to see its floors.';
    clear($('floor-nav'));
    clear($('curses'));
    clear($('eden-panel'));
    $('eden-panel').hidden = true;
    clear($('floors'));
  }

  function update() {
    const c = readConstraints();
    document.querySelector('.route-switch').hidden = c.greed;
    $('route-grid').hidden = c.greed;
    if (c.seed !== state.lastSeed || state.mode !== $('hard').value || state.character !== c.character) {
      $('guide').open = false;
      state.purchases = {};
      state.actions = {};
      state.character = c.character;
      state.dealVisits = {};
      state.floorResources = {};
      state.shopSlot = {};
      state.greedViews = {};
      state.mode = $('hard').value;
    }
    if (!data.art) return;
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
        layouts: data.layouts,
        rooms: data.rooms,
        items: data.itemsData,
        eden: data.eden,
        pickups: data.pickups,
      }, settingsFor(c), route, {
        deals: true,
        drops: true,
        planetariums: !c.greed,
        rerolls: [0, 10].includes(c.character) ? 1 : 0,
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
      ['exact', `${characterName(c.character)}, ${$('hard').selectedOptions[0].textContent}, ${c.unlocks === 'all' ? 'all unlocks' : 'fresh unlocks'}`],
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
    $('run-subtitle').textContent = `${characterName(c.character)} · ${$('hard').selectedOptions[0].textContent} · ${c.unlocks === 'all' ? 'all unlocks' : c.unlocks === 'save' ? 'save unlocks' : 'fresh unlocks'}${xlCount ? ` · ${xlCount} XL` : ''}`;
    renderGuide(c, result);
    const curses = result.floors.flatMap(f => curseNames(f.curse).map(name => f.name + ' (' + name + ')'));
    $('curses').textContent = curses.join(' · ');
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
      if (f.curse) b.title = curseNames(f.curse).join(', ');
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
  function shortFloorName(name) { return name.replace('Burning ', 'B.').replace('Flooded ', 'F.').replace('Scarred ', 'S.').replace(' II', ' 2').replace(' I', ' 1'); }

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

  function renderGuide(c, result) {
    const panel = $('guide');
    panel.hidden = false;
    const previousLoot = $('floor-loot');
    const body = clear($('guide-body'));
    const guide = TSA.guide.evaluate(result, settingsFor(c), {
      items: data.itemsData, layouts: data.layouts, rooms: data.rooms, eden: data.eden,
    }, bossName);
    body.appendChild(h('strong', '', guide.score + '/' + TSA.guide.maxScore + ' · ' + guide.label));
    if (guide.devilPlan || guide.angelPlan) {
      const picker = h('div', 'segmented');
      picker.setAttribute('role', 'group');
      picker.setAttribute('aria-label', 'Deal route to follow');
      // Show "Best" when the saved choice has no route on this seed.
      const picked = guide[state.dealRoute + 'Plan'] ? state.dealRoute : '';
      for (const [value, text] of [['', 'Best'], ['angel', 'Angel'], ['devil', 'Devil']]) {
        const button = h('button', picked === value ? 'active' : '', text);
        button.type = 'button';
        button.setAttribute('aria-pressed', String(picked === value));
        button.disabled = !!value && !guide[value + 'Plan'];
        button.onclick = () => {
          state.dealRoute = value;
          update();
          document.querySelector('.segmented button.active')?.focus({ preventScroll: true });
        };
        picker.appendChild(button);
      }
      body.appendChild(picker);
      for (const plan of [guide.angelPlan, guide.devilPlan]) {
        if (!plan) continue;
        const card = h('p', 'deal-plan' + (plan === guide.dealPlan ? ' chosen' : ''), plan.opening);
        body.appendChild(card);
      }
    }
    body.appendChild(h('p', 'muted', 'Estimate assuming the purchases and room visits below. 1 is a free win. 6 is reserved for very hard runs with exceptionally weak items.'));
    if (c.greed) body.appendChild(h('p', 'muted', 'Checks current stock and up to 10 refills per slot for money loops and D20 setups. Record purchases with Buy to recalculate later offers.'));
    for (const reason of guide.reasons) body.appendChild(h('p', '', reason));
    if (result.floors.length) body.appendChild(renderLoot(result.floors, panel.open ? previousLoot : null));
    const steps = h('dl', 'steps');
    for (const step of guide.steps) {
      if (!step.advice.length && !step.inventory) continue;
      const actions = h('dd');
      for (const tip of step.advice) actions.appendChild(h('p', '', tip));
      if (step.inventory) actions.appendChild(h('p', 'muted', slotLabel(step.inventory)));
      steps.append(h('dt', '', step.name), actions);
    }
    body.appendChild(steps);
    // Summary and loot sit beside the floor steps on wide screens.
    const overview = h('div');
    while (body.firstChild !== steps) overview.appendChild(body.firstChild);
    body.prepend(overview);
  }

  function lootName(p, pills) {
    if (p.item) return itemName(p.item);
    if (p.variant === 70) {
      const pill = TSA.eden.describePill(p.subtype);
      const effect = pill.gold ? 'Random effect per use' : pills[pill.color].effect;
      return (pill.horse ? 'Horse pill' : 'Pill') + ' · ' + pill.name + ' → ' + effect;
    }
    if (p.variant === 350) return 'Trinket · ' + p.name;
    if (p.contents) return supplyName(p) + ' → ' + lootList(p.contents, pills);
    return supplyName(p);
  }

  function lootList(pickups, pills) {
    const counts = new Map();
    for (const p of pickups) {
      const name = lootName(p, pills);
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    return Array.from(counts, ([name, count]) => count === 1 ? name : count + ' × ' + name).join(', ');
  }

  function renderLoot(floors, previous) {
    const details = h('details');
    details.id = 'floor-loot';
    details.open = !!previous?.open;
    const select = h('select');
    select.setAttribute('aria-label', 'Loot floor');
    for (const floor of floors) select.add(new Option(floor.name, floor.n));
    const last = previous?.querySelector('select').value;
    if (floors.some(f => String(f.n) === last)) select.value = last;
    const content = h('div', 'loot-content');
    const list = h('dl', 'steps');
    const key = h('ul', 'compact-list');
    const legend = h('div');
    legend.append(h('h3', '', 'Pill colours'), key);
    content.append(list, legend);
    function showFloor() {
      const floor = floors[select.selectedIndex];
      const { pills, rows } = floor.drops;
      clear(list);
      clear(key);
      for (const pill of pills.slice(1)) {
        const line = h('li');
        line.append(h('span', 'muted', pill.color + ' · '), pill.effect);
        key.appendChild(line);
      }
      for (const row of rows) {
        const room = floor.rooms[row.room];
        const label = h('dt', '', room ? roomTitle(floor, room) : row.source);
        if (room) label.appendChild(h('span', 'muted', row.source));
        const rewards = h('dd');
        if (!row.pickups.length) rewards.textContent = 'No drop';
        for (const p of row.pickups) {
          const location = p.x != null && row.pickups.length > 1 ? '(' + p.x + ', ' + p.y + ') · ' : '';
          rewards.appendChild(h('div', '', location + lootName(p, pills)));
        }
        list.append(label, rewards);
      }
      if (!rows.length) list.append(h('dt', '', 'No predicted pickups'));
    }
    select.addEventListener('change', showFloor);
    showFloor();
    details.append(h('summary', '', 'Pills, room drops & chest contents'), select,
      h('p', 'muted', 'Assumes the luck in Constraints and opening chests in the order shown. Room order, skipped chests and item effects can change drops. Pill effects can change at low health.'),
      content);
    return details;
  }

  function roomTitle(f, room) {
    let title = roomType(room.type, room.subtype).name;
    if (room.index === 84 && room.type === 1) title = f.waves?.length ? 'Arena' : 'Start';
    if (f.greed && room.type === 4) title = room.index === 98 ? 'Free treasure' : 'Locked treasure';
    if (f.greed && room.type === 8) title = 'Secret Room';
    return TSA.guide.roomLabel(room) + ' · ' + title;
  }

  function drawLayout(panel, floor, room, wave) {
    const mobs = wave ? wave.contents.enemies : room.contents.enemies;
    const stock = floor.items.find(g => g.room === room.id)?.stock;
    const pickups = room.contents.pickups.concat(wave?.contents.pickups || []).filter(p => !(stock?.[p.slot] || p).gone);
    const isHazard = p => p.variant === 40 && [3, 5].includes(p.subtype);
    const groups = [...new Set(mobs.map(e => e.name))];
    const canvas = h('canvas', 'layout');
    canvas.setAttribute('aria-label', 'Spawn positions in ' + TSA.guide.roomLabel(room));
    TSA.roomArt.draw(canvas, data.art, floor, room, wave);
    clear(panel).appendChild(canvas);
    const legend = h('div', 'legend');
    for (const name of groups) {
      const points = mobs.filter(e => e.name === name);
      const label = h('span', 'enemy-label', name + (points.length > 1 ? ' ×' + points.length : ''));
      const icon = h('canvas');
      TSA.roomArt.icon(icon, data.art, points[0]);
      label.prepend(icon);
      label.title = points.map(p => '(' + p.x + ', ' + p.y + ')').join(' ');
      legend.appendChild(label);
    }
    if (!groups.length) legend.appendChild(h('span', 'muted', 'No enemy spawns'));
    const hazards = pickups.filter(isHazard);
    if (hazards.length) legend.appendChild(h('strong', '', 'Troll bombs ×' + hazards.length));
    const safe = pickups.length - hazards.length;
    if (safe) legend.appendChild(h('span', '', 'Pickups ×' + safe));
    panel.appendChild(legend);
  }

  function roomInspector(f) {
    const box = h('section', 'inspector');
    const choice = h('select');
    choice.setAttribute('aria-label', f.name + ' room layout');
    const waveSelect = h('select');
    waveSelect.setAttribute('aria-label', f.name + ' wave');
    const panel = h('div', 'room-view');
    const rooms = f.rooms.filter(room => room.contents);
    for (const room of rooms) {
      const opt = h('option', '', roomTitle(f, room));
      opt.value = room.id;
      choice.appendChild(opt);
    }
    for (const wave of f.waves || []) {
      const prefix = wave.optional ? 'Deal wave' : wave.boss ? 'Boss wave' : 'Wave';
      const opt = h('option', '', prefix + ' ' + wave.number);
      opt.value = wave.number - 1;
      waveSelect.appendChild(opt);
    }
    const view = f.greed && state.greedViews[f.n];
    if (view && waveSelect.options[view.wave]) waveSelect.value = view.wave;
    const display = id => {
      const room = rooms.find(r => r.id === id);
      if (!room) return;
      choice.value = id;
      if (f.greed) state.greedViews[f.n] = { room: id, wave: waveSelect.value };
      waveSelect.hidden = !f.waves?.length || room.index !== 84;
      const wave = waveSelect.hidden ? null : f.waves[Number(waveSelect.value)];
      drawLayout(panel, f, room, wave);
      for (const cell of box.closest('article')?.querySelectorAll('[data-room]') || []) {
        cell.classList.toggle('selected', Number(cell.dataset.room) === id);
      }
    };
    choice.onchange = waveSelect.onchange = () => display(Number(choice.value));
    const initial = (view && rooms.find(r => r.id === view.room)) ||
      (f.waves?.length ? rooms[0] : rooms.find(r => r.type === 1 && r.contents.enemies.length)) ||
      rooms.find(r => r.type === 5) || rooms[0];
    const bar = h('div', 'inspector-bar');
    bar.append(choice, waveSelect);
    box.append(bar, panel);
    return { box, display, initial };
  }

  function slotLabel(bag) {
    return 'Passive slots ' + bag.slots.length + '/' + bag.capacity + ' · ' + (bag.slots.map(itemName).join(', ') || 'Empty');
  }

  function swapSelector(bag) {
    const choice = h('select');
    choice.setAttribute('aria-label', 'Passive to replace');
    if (bag.slots.length >= bag.capacity) {
      for (const item of bag.slots) choice.add(new Option('Replace ' + itemName(item), item));
    }
    choice.hidden = !choice.length;
    return choice;
  }

  function refreshPanel(f, panel) {
    const offset = panel.getBoundingClientRect().top;
    update();
    const next = document.querySelector('#floor-' + f.n + ' .' + panel.className);
    if (!next) return;
    next.open = true;
    next.querySelector('select')?.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      if (!next.isConnected) return;
      const header = document.querySelector('.topbar');
      const top = getComputedStyle(header).position === 'sticky' ? header.getBoundingClientRect().bottom : 0;
      const controls = next.querySelector('.stock-controls').getBoundingClientRect();
      const panelTop = next.getBoundingClientRect().top;
      const bottom = window.innerHeight - (controls.bottom - panelTop) - 8;
      window.scrollBy(0, panelTop - Math.max(top + 8, Math.min(offset, bottom)));
    });
  }

  function restocks(f, group) {
    const details = h('details', 'restocks');
    details.appendChild(h('summary', '', 'Replenishments'));
    const tools = h('div', 'stock-controls');
    const choice = h('select');
    choice.setAttribute('aria-label', f.name + ' shop slot');
    const replace = swapSelector(f.plan.shop);
    for (const p of group.stock) {
      if (p.gone) continue;
      const opt = h('option', '', (p.slot + 1) + ' · ' + (p.item ? itemName(p.item) : supplyName(p)));
      opt.value = p.slot;
      choice.appendChild(opt);
      (p.cycle || []).forEach((item, i) => choice.add(new Option(
        (p.slot + 1) + ' · ' + itemName(item) + ' (alternate ' + (i + 1) + ')', p.slot + ':' + (i + 1))));
    }
    choice.value = state.shopSlot[f.n] ?? 2;
    if (!choice.value) choice.selectedIndex = 0;
    function selection() {
      const [slot, face] = choice.value.split(':').map(Number);
      return { slot, face: face || 0, replace: Number(replace.value) };
    }
    function changeOrder(action) {
      const order = state.purchases[f.n] ||= [];
      state.shopSlot[f.n] = choice.value;
      if (action === 'undo') order.pop();
      else order.push({ ...selection(), spin: action === 'spin' });
      refreshPanel(f, details);
    }
    const buy = h('button', '', 'Buy');
    buy.onclick = () => changeOrder('buy');
    const spin = h('button', '', 'Spindown shop');
    spin.onclick = () => changeOrder('spin');
    const forecast = h('p', 'muted');
    const undo = h('button', '', 'Undo');
    undo.disabled = !state.purchases[f.n]?.length;
    undo.onclick = () => changeOrder('undo');
    tools.append(choice, replace, buy, spin, undo);
    details.append(tools, forecast);
    if (group.history.length) {
      const order = group.history.map(p => (p.spin ? 'Spindown ' : '') + (p.slot + 1) +
        (p.face ? ' (alternate ' + p.face + ')' : '')).join(' → ');
      details.appendChild(h('div', 'muted', 'Shop actions · ' + order));
    }
    details.appendChild(h('p', 'muted', 'Next drops if you keep buying this slot. Buy updates all later stock.'));
    const list = h('ol');
    const more = h('button', '', 'Show 10 more');
    const show = count => {
      clear(list);
      const { slot, face } = selection();
      const p = group.stock[slot];
      const item = face ? p.cycle[face - 1] : p.item;
      spin.disabled = !TSA.reroll.canReroll(item || 0);
      const offer = f.plan.offers.find(o => o.type === 2 && o.p.slot === slot);
      const spins = offer?.faces[face]?.spins || [];
      forecast.textContent = spins.length ? 'Spindown · ' + spins.map(id => id ? itemName(id) : 'Empty').join(' → ') : '';
      replace.hidden = !replace.length || !TSA.inventory.occupiesSlot(data.itemsData.items, item);
      for (const p of group.preview(selection(), count)) {
        const li = h('li');
        appendPedestal(li, p);
        list.appendChild(li);
      }
    };
    choice.onchange = replace.onchange = () => show(10);
    more.onclick = () => show(list.children.length + 10);
    details.ontoggle = () => { if (details.open && !list.children.length) show(10); };
    details.append(list, more);
    return details;
  }

  function renderPlan(f) {
    const plan = f.plan;
    const details = h('details', 'inventory');
    details.appendChild(h('summary', '', 'Inventory & dice'));
    const actions = state.actions[f.n] || [];
    function apply(action) {
      state.actions[f.n] = action ? actions.concat(action) : actions.slice(0, -1);
      refreshPanel(f, details);
    }
    if (Number.isFinite(plan.capacity)) details.appendChild(h('p', '', slotLabel(plan)));
    const other = plan.entries.filter(p => !Number.isFinite(plan.capacity) || !plan.slots.includes(p.item));
    if (other.length) details.appendChild(itemRows(other));
    if (!plan.entries.length && !Number.isFinite(plan.capacity)) details.appendChild(h('p', 'muted', 'No recorded items.'));
    const tools = h('div', 'stock-controls');
    const choice = h('select');
    choice.setAttribute('aria-label', f.name + ' pedestal face');
    const options = [];
    for (const offer of plan.offers) {
      if (!offer.available) continue;
      const room = f.rooms.find(r => r.id === offer.room);
      const label = room ? roomTitle(f, room) : roomType(offer.type).name;
      for (const face of offer.faces) {
        const at = offer.faces.length > 1 ? ' · face ' + (face.face + 1) : '';
        choice.add(new Option(label + at + ' · ' + itemName(face.item), options.length));
        options.push({ ...face, key: offer.key, d6: offer.d6 });
      }
    }
    const replace = swapSelector(plan);
    const take = h('button', '', 'Take');
    const spin = h('button', '', 'Spindown room');
    const roll = h('button', 'filled', 'Roll D6');
    const hasD6 = state.character === 0 || plan.entries.some(p => p.item === 105);
    const forecast = h('p', 'd6-forecast');
    const undo = h('button', '', 'Undo');
    undo.disabled = !actions.length;
    undo.onclick = () => apply(null);
    const preview = h('p', 'muted');
    if (options.length) {
      const selected = () => options[choice.selectedIndex];
      const record = spin => {
        const { key, item, face } = selected();
        apply({ key, item, face, spin, replace: Number(replace.value) });
      };
      take.onclick = () => record(false);
      roll.onclick = () => {
        const { key, item, face } = selected();
        apply({ key, item, face, d6: true });
      };
      spin.onclick = () => record(true);
      choice.onchange = () => {
        const { item, spins } = selected();
        take.disabled = !TSA.inventory.canTake(state.character, data.itemsData.items, item);
        spin.disabled = !spins.length;
        replace.hidden = !replace.length || !TSA.inventory.occupiesSlot(data.itemsData.items, item);
        preview.textContent = spins.length ? 'Spindown · ' + spins.map(id => id ? itemName(id) : 'Empty').join(' → ')
          : 'This pedestal cannot be rerolled.';
        const rolls = hasD6 ? selected().d6(selected().face) : [];
        roll.disabled = !rolls.length;
        forecast.textContent = rolls.length ? 'D6 rolls in order: ' + rolls.map(id => id ? itemName(id) : 'Empty').join(' → ') : '';
      };
      choice.onchange();
      tools.append(choice, replace, take);
      if (hasD6) tools.append(roll);
      tools.append(spin);
    }
    tools.appendChild(undo);
    details.append(tools, forecast, preview);
    details.appendChild(h('p', 'muted', 'Simulate with the required charges and costs. Each pedestal gives one item. A D6 roll rerolls every pedestal left in the room and updates later floors. Spindown uses the selected face and the first face on other stands in the room.'));
    if (f.greed) details.appendChild(h('p', 'muted', 'Record shop actions in Replenishments. They run before these picks. Select a deal visit to include its items.'));
    const showRolls = rolls => rolls.map(p => itemName(p.from) + ' → ' + itemName(p.item)).join(' · ');
    if (plan.rolls.length) details.appendChild(h('p', '', 'D4 used · ' + showRolls(plan.rolls)));
    if (plan.preview.length) {
      const d4 = h('button', '', 'Use D4');
      d4.onclick = () => apply({ d4: true });
      details.append(h('p', '', 'Next D4 · ' + showRolls(plan.preview)), d4);
    }
    const drops = h('ul', 'compact-list');
    for (const { room, pickup, x, y, variant } of plan.drops) {
      drops.appendChild(h('li', '', roomTitle(f, room) + ' (' + x + ', ' + y + ') · ' +
        (pickup.subtype ? supplyName(pickup) : TSA.reroll.dropName(pickup.variant) || 'Pickup') +
        ' → ' + TSA.reroll.dropName(variant)));
    }
    if (drops.children.length) {
      details.append(h('p', '', 'D20 · Base drops for loose pickups on entry'), drops,
        h('p', 'muted', 'Special variants, modifiers, wave coins and later drops can change the outcome.'));
    }
    return details;
  }

  function entryResources(f) {
    const controls = h('div', 'entry-resources', 'On entry ');
    const entry = state.floorResources[f.n] || {};
    function resource(key, label, bands) {
      const select = h('select');
      select.setAttribute('aria-label', f.name + ' ' + label + ' on entry');
      select.add(new Option($(key).value + ' ' + label + ' (default)', ''));
      for (const [value, text] of bands) select.add(new Option(text, value));
      select.value = entry[key] ?? '';
      select.onchange = () => {
        if (select.value === '') delete entry[key];
        else entry[key] = Number(select.value);
        state.floorResources[f.n] = entry;
        update();
      };
      controls.appendChild(select);
    }
    resource('coins', 'coins', [[0, '0–4¢'], [5, '5–19¢'], [20, '20¢ or more']]);
    resource('keys', 'keys', [[0, '0–1 keys'], [2, '2 or more keys']]);
    return controls;
  }

  function renderFloor(f) {
    const card = h('article', 'floor-card');
    card.id = `floor-${f.n}`;
    const heading = h('header', 'floor-heading');
    heading.appendChild(h('h2', '', f.name));
    const bits = [`${f.rooms.length} rooms`];
    if (f.xl) bits.push('XL');
    if (f.curse) heading.appendChild(h('span', '', curseNames(f.curse).join(', ')));
    if (!f.greed && f.n > 1 && f.stage !== 9) heading.appendChild(entryResources(f));
    heading.appendChild(h('span', '', bits.join(' · ')));
    card.appendChild(heading);

    const mapWrap = h('div', 'map-wrap');
    const inspector = roomInspector(f);
    mapWrap.appendChild(renderMap(f, inspector.display));
    card.append(mapWrap, inspector.box);
    inspector.display(inspector.initial?.id);

    const details = h('div', 'floor-details');
    if (f.waves?.length) {
      const bosses = block('Boss waves');
      for (const wave of f.waves.filter(w => w.boss)) {
        const names = [...new Set(wave.contents.enemies.map(e => e.name))];
        bosses.appendChild(h('div', '', wave.number + ' · ' + names.join(' + ') + (wave.optional ? ' (optional)' : '')));
      }
      details.appendChild(bosses);
    } else if (f.greed) {
      const boss = block('Boss');
      boss.appendChild(h('div', '', f.greedier ? 'Ultra Greed → Ultra Greedier' : 'Ultra Greed'));
      details.appendChild(boss);
    } else {
      details.appendChild(renderBossBlock(f));
    }
    if (!f.greed || f.n <= 5) details.appendChild(renderTreasureBlock(f));
    if (f.deals && (f.greed || f.deals.possible)) {
      const label = h('label', '', f.greed ? 'After wave ' + f.waves.length + ' ' : 'After boss ');
      const visit = h('select');
      const picked = state.actions[f.n]?.some(a => /^(devil|angel):/.test(a.key));
      const automatic = picked ? 'Use recorded picks' : 'No visit';
      const devil = f.deals.devil?.krampus?.active ? ['krampus', 'Fought Krampus'] : ['devil', 'Enter Devil'];
      for (const [value, text] of [['', f.greed ? 'Skip deal' : automatic], devil, ['angel', 'Enter Angel']]) {
        visit.add(new Option(text, value));
      }
      const selected = state.dealVisits[f.n];
      if (selected && f.deals.visit) visit.value = f.deals.visit === 'devil' ? devil[0] : 'angel';
      visit.setAttribute('aria-label', f.name + ' deal visit');
      visit.title = 'Entering removes offers from later pools. A Devil visit can also change later bosses and drops.';
      visit.addEventListener('change', () => {
        state.dealVisits[f.n] = visit.value;
        update();
      });
      label.appendChild(visit);
      details.appendChild(label);
    }
    if (f.deals) details.append(renderDealBlock(f, 'devil'), renderDealBlock(f, 'angel'));
    if (!f.greed || f.n <= 6) details.appendChild(renderShopBlock(f));
    if (!f.greed || f.items.some(g => g.type !== 2 && g.type !== 4)) details.appendChild(renderOtherBlock(f));
    card.append(details, renderPlan(f));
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

  function renderMap(f, selectRoom) {
    const grid = h('div', 'map-grid');
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', `${f.name} room map`);
    const cells = new Map();
    const startRoom = f.rooms.find(r => occupies(r, 6, 6)) || f.rooms.find(r => r.distance === 0);
    for (const room of f.rooms) {
      for (const [x, y] of TSA.geo.cells(room.x, room.y, room.shape)) cells.set(y * 13 + x, room);
    }
    const xs = Array.from(cells.keys(), i => i % 13);
    const ys = Array.from(cells.keys(), i => Math.floor(i / 13));
    const left = Math.min(...xs);
    const right = Math.max(...xs);
    grid.style.gridTemplateColumns = 'repeat(' + (right - left + 1) + ', 36px)';
    for (let i = Math.min(...ys) * 13; i < (Math.max(...ys) + 1) * 13; i++) {
      if (i % 13 < left || i % 13 > right) continue;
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
      cell.dataset.room = room.id;
      cell.title = roomTitle(f, room);
      cell.classList.add('clickable');
      cell.setAttribute('role', 'button');
      cell.setAttribute('aria-label', cell.title);
      cell.tabIndex = 0;
      cell.addEventListener('keydown', ev => {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        ev.preventDefault();
        cell.click();
      });
      const tileX = room.x + (room.shape === TSA.geo.SHAPE.LTL ? 1 : 0);
      if (tileX !== x || room.y !== y) cell.tabIndex = -1;
      else {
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
        cell.title += ' · toggle visit';
        cell.setAttribute('aria-label', cell.title);
        cell.addEventListener('click', () => {
          state.focusTreasure = key;
          const baseline = $('enterTreasureRooms').checked;
          const currentlyEntered = state.enteredTreasure.has(key) || (!state.skippedTreasure.has(key) && baseline);
          const nextEntered = !currentlyEntered;
          state.skippedTreasure.delete(key);
          state.enteredTreasure.delete(key);
          if (nextEntered !== baseline) (nextEntered ? state.enteredTreasure : state.skippedTreasure).add(key);
          update();
        });
      } else {
        cell.addEventListener('click', () => selectRoom(room.id));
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
    if (p.name) return p.name;
    if (p.variant === 10) return ['Heart', 'Red heart', 'Half red heart', 'Soul heart', 'Eternal heart', 'Double red heart',
      'Black heart', 'Golden heart', 'Half soul heart', 'Scared heart', 'Blended heart', 'Bone heart', 'Rotten heart'][p.subtype] || 'Heart';
    if (p.variant === 20) return ['Coin', 'Penny', 'Nickel', 'Dime', 'Double penny', 'Lucky penny', 'Sticky nickel', 'Golden penny'][p.subtype] || 'Coin';
    if (p.variant === 30) return ['Key', 'Key', 'Golden key', 'Key ring', 'Charged key'][p.subtype] || 'Key';
    if (p.variant === 40) return ['Bomb', 'Bomb', 'Double bomb', 'Troll bomb', 'Golden bomb', 'Mega troll bomb', 'Golden troll bomb'][p.subtype] || 'Bomb';
    if (p.variant >= 50 && p.variant <= 58) return ['Chest', 'Stone chest', 'Spiked chest', 'Eternal chest',
      'Mimic chest', 'Old chest', 'Wooden chest', 'Mega chest', 'Haunted chest'][p.variant - 50];
    if (p.variant === 60) return 'Golden chest';
    if (p.variant === 360) return 'Red chest';
    if (p.variant === 69) return 'Grab bag';
    if (p.variant === 70) return 'Pill';
    if (p.variant === 90) return ['Battery', 'Battery', 'Micro battery', 'Mega battery', 'Golden battery'][p.subtype] || 'Battery';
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

  function appendPedestal(list, p, meta = pickupMeta(p)) {
    const row = itemVisual(p, meta);
    if (p.cycle?.length) {
      const stand = h('div', 'pedestal');
      stand.appendChild(row);
      for (const item of p.cycle) {
        const alternate = itemVisual({ item });
        alternate.prepend(h('small', '', 'or'));
        stand.appendChild(alternate);
      }
      list.appendChild(stand);
    } else list.appendChild(row);
    return row;
  }

  function itemRows(pickups, opts = {}) {
    const list = h('div', 'item-list');
    const items = (pickups || []).filter(p => p && !p.gone && (p.item || opts.includeSupplies));
    if (!items.length) {
      list.appendChild(h('div', 'muted', opts.empty || 'None'));
      return list;
    }
    for (const p of items) appendPedestal(list, p);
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
      if (reward?.item) appendPedestal(list, reward, rewards.length > 1 && reward.bossId !== undefined ? bossName(reward.bossId) : '');
      for (const option of reward?.options || []) appendPedestal(list, option, 'options');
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
      if (f.greed) notes.push(f.rooms[group.room].index === 98 ? 'free' : 'locked');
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
    if (f.greed) {
      note = f.deals.visit === which ? 'entered' : 'preview';
      if (isDevil) note += ' · base costs';
    }
    else if (f.deals && !f.deals.possible) note = 'no door · reference';
    else if (f.deals && f.deals.doorChances) note = isDevil ? `${pct(f.deals.doorChances.clean || 0)} door` : 'same door';
    const box = block(isDevil ? 'Devil' : 'Angel', note);
    if (!deal) {
      box.appendChild(h('div', 'muted', 'None'));
      return box;
    }
    box.appendChild(itemRows(deal.pickups, { empty: deal.krampus?.active ? 'Krampus' : 'None' }));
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
      else if (group.stock) {
        box.classList.add('greed-stock');
        const stock = h('div', 'stock-list');
        for (const p of group.stock) {
          if (p.gone) continue;
          const row = appendPedestal(stock, p);
          row.prepend(h('span', 'muted', p.slot + 1));
        }
        box.append(stock, restocks(f, group));
      } else box.appendChild(itemRows(group.pickups, { includeSupplies: true, empty: 'None' }));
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
