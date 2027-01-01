'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.join(__dirname, '..');
const rng = require(path.join(root, 'engine/tsa-rng.js'));
for (const mod of ['geometry', 'generator', 'roomconfig', 'bosspool', 'floor', 'run', 'eden', 'items', 'spawn', 'layouts', 'awards', 'greed', 'guide', 'reroll', 'deals', 'analysis']) {
  require(path.join(root, `engine/tsa-${mod}.js`));
}
const analysis = require(path.join(root, 'engine/tsa-analysis.js'));

const data = {
  layouts: require(path.join(root, 'data/tsa-layouts.json')),
  rooms: require(path.join(root, 'data/tsa-rooms.json')),
  items: require(path.join(root, 'data/tsa-items-data.json')),
  eden: require(path.join(root, 'data/tsa-eden-data.json')),
  pickups: require(path.join(root, 'data/tsa-pickups-data.json')),
};

function analyze(seedText, plain = {}, routeLane = 'main') {
  const settings = analysis.settingsFrom(Object.assign({ character: 0, hard: false, unlocks: 'all' }, plain));
  const route = Array.from({ length: 12 }, (_, i) => routeLane === 'alt' && i + 1 >= 2 && i + 1 <= 11 ? 'alt' : 'main');
  return analysis.analyze(rng.stringToSeed(seedText), data, settings, route, { deals: true, rerolls: 0, drops: true });
}

test('seed strings round-trip through the game encoding', () => {
  const seed = rng.stringToSeed('3JY16FLR');
  assert.equal(seed, 3318088168);
  assert.equal(rng.seedToString(seed), '3JY1 6FLR');
  assert.equal(rng.stringToSeed(rng.seedToString(seed)), seed);
  assert.equal(rng.stringToSeed('not a seed'), 0);
});

test('known main-route seed produces exact regression fixtures', () => {
  const result = analyze('3JY16FLR');
  assert.equal(result.floors.length, 12);
  const first = result.floors[0];
  assert.equal(first.name, 'Cellar I');
  assert.equal(first.rooms.length, 14);
  assert.equal(first.boss.id, 13);
  assert.equal(first.reward.item, 547);
  const treasure = first.items.find(x => x.type === 4);
  assert.equal(treasure.pickups[0].item, 448);
  assert.deepEqual(first.deals.devil.pickups.filter(p => p.item).map(p => p.item), [216, 506]);
  assert.deepEqual(first.deals.angel.pickups.filter(p => p.item).map(p => p.item), [78]);
  const start = first.rooms.find(r => r.distance === 0);
  assert.equal(start.x, 6);
  assert.equal(start.y, 6);
});

test('every generated floor exposes map, treasure, boss and deal branches', () => {
  const result = analyze('3JY16FLR');
  assert.equal(result.floors.length, 12);
  for (const floor of result.floors) {
    assert.ok(floor.rooms.length >= 5, `${floor.name} has rooms`);
    assert.ok(floor.rooms.some(r => r.type === 5), `${floor.name} has a boss room`);
    assert.ok(floor.boss && Number.isFinite(floor.boss.id), `${floor.name} has a boss identity`);
    assert.ok(floor.deals && floor.deals.devil && floor.deals.angel, `${floor.name} has deal branches`);
    assert.ok(floor.rooms.some(r => r.distance === 0), `${floor.name} has a start room`);
  }
});

test('difficulty and route constraints materially affect generation', () => {
  const normal = analyze('3JY16FLR');
  const hard = analyze('3JY16FLR', { hard: true });
  const alt = analyze('3JY16FLR', {}, 'alt');
  assert.notDeepEqual(
    normal.floors.map(f => [f.name, f.rooms.length, f.boss.id]),
    hard.floors.map(f => [f.name, f.rooms.length, f.boss.id]),
  );
  assert.equal(alt.floors[1].name.includes('Downpour') || alt.floors[1].name.includes('Dross'), true);
  assert.equal(alt.floors[9].name, 'Cathedral');
});

test('pickup constraints are carried as deterministic run state', () => {
  const settings = analysis.settingsFrom({
    character: 0,
    hard: false,
    unlocks: 'all',
    pickups: [{ item: 599, floor: 2 }, { item: 414, floor: 1 }],
  });
  assert.deepEqual(settings.pickups, [{ item: 599, floor: 2 }, { item: 414, floor: 1 }]);
});

test('fresh Basement I matches the J460 WASM game log for 34F4 QZ2Q', () => {
  const floor = analyze('34F4QZ2Q', { unlocks: 'none' }).floors[0];
  assert.equal(floor.name, 'Basement I');
  assert.equal(floor.stageSeed, 3817950138);
  assert.deepEqual(floor.topology, { placed: 9, loops: 5, large: [8] });
  const start = floor.rooms.find(room => room.index === 84);
  assert.deepEqual([start.type, start.variant, start.seeds.spawn], [1, 2, 2887922273]);
});

test('Lazarus Hard Caves II matches the observed 4GBJ YWQZ room footprints and challenge pedestal', () => {
  const floor = analyze('4GBJYWQZ', { character: 8, hard: true, unlocks: 'none' }).floors[3];
  assert.equal(floor.name, 'Caves II');
  assert.equal(floor.stageSeed, 1857487224);
  const footprints = floor.rooms.map(r => [r.index, r.shape]).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(footprints, [
    [47, 1], [59, 9], [71, 1], [84, 1], [85, 1], [86, 1], [87, 1], [88, 1], [89, 1],
    [97, 1], [99, 1], [112, 1], [113, 1], [125, 1], [127, 1], [133, 1], [134, 6],
    [136, 1], [137, 12], [139, 1], [147, 12], [151, 1], [159, 1], [163, 1], [164, 1],
  ]);
  const challenge = floor.rooms.find(r => r.index === 89);
  assert.deepEqual([challenge.type, challenge.variant, challenge.subtype], [11, 20, 1]);
  const group = floor.items.find(g => g.room === challenge.id);
  assert.deepEqual(group.pickups.map(p => p.item), [438]);
});

test('4GBJ YWQZ shop stock and Greed encounters match six J460 floor visits', () => {
  const { floors } = analyze('4GBJYWQZ', { character: 8, hard: true, unlocks: 'none' });
  // Entered each shop and secret room as Lazarus with no purchases or donations.
  // Compare supply categories here. J460 subtype captures are checked below.
  const shops = floors.slice(0, 6).map(f => {
    const shop = f.items.find(group => group.type === 2);
    return shop.pickups.map(p => [p.variant, p.item || 0, p.price]);
  });
  assert.deepEqual(shops, [
    [[70, 0, 5], [100, 21, 15]],
    [[10, 0, 3], [100, 604, 10]],
    [[10, 0, 5], [100, 203, 15]],
    [],
    [[100, 248, 15], [90, 0, 5]],
    [[100, 64, 15], [300, 0, 5]],
  ]);
  const encounters = floors.slice(0, 6).flatMap(f => f.items.filter(group => group.encounter).map(group => {
    const room = f.rooms.find(r => r.id === group.room);
    return [f.stage, room.index, room.type, group.encounter, room.greedLayout.variant];
  }));
  assert.deepEqual(encounters, [[4, 164, 2, 'Greed', 2043], [5, 109, 7, 'Super Greed', 2140]]);
});

// J460 reference runs used a fresh Isaac save. The Greedier fixture enables
// only achievement 341 to expose the mode in the character menu.
test('Normal and Hard use the port’s locked boss and enemy replacements', () => {
  const normal = analyze('892W KQEH', { unlocks: 'none' }).floors[0];
  const hard = analyze('7T7H FYYQ', { unlocks: 'none', hard: true }).floors[0];
  assert.deepEqual([normal.boss.id, hard.boss.id], [1, 13]);
  const positions = (floor, index) => floor.rooms.find(r => r.index === index)
    .contents.enemies.map(e => [e.name, e.x, e.y]);
  assert.deepEqual(positions(normal, 71), [
    ['Fatty', 2, 1], ['Horf', 0, 2], ['Fatty', 4, 2],
    ['Horf', 0, 4], ['Fatty', 4, 4], ['Fatty', 2, 5],
  ]);
  assert.deepEqual(positions(hard, 83), [['Fly', 6, 2], ['Fly', 6, 4]]);
  assert.deepEqual(positions(hard, 109).map(p => p[1]), [4, 6, 8, 17, 19, 21]);
  assert.equal(normal.items.find(g => g.type === 2).pickups[1].name, 'X - Wheel of Fortune');
});

function stock(floors) {
  return floors.slice(0, 6).map(floor => floor.items.find(g => g.type === 2)
    .pickups.map(p => p.item || [p.variant, p.subtype]));
}

test('Greed matches the seven J460 maps and all shop slots after buying four items', () => {
  const { floors } = analyze('ZZ0A ZAVN', { greed: true, unlocks: 'none', purchases: { 1: [2, 2, 2, 2] } });
  assert.deepEqual(floors.map(f => f.rooms.map(r => r.variant)), [
    [1011, 7, 7, 6, 22, 4, 24], [2002, 3, 0, 7, 1, 11, 4], [3000, 14, 2, 7, 14, 11, 16],
    [4008, 15, 4, 6, 16, 0, 20], [5001, 6, 7, 11, 17, 11, 15], [6006, 20, 23, 25, 4], [0, 5, 1000],
  ]);
  assert.deepEqual(floors.map(f => f.rooms.at(-1).index), [86, 82, 69, 86, 69, 85, 45]);
  assert.deepEqual(floors[0].waves.slice(0, 6).map(w => w.variant), [45, 13, 13, 90, 91, 67]);
  assert.equal(floors[0].waves.length, 11);
  assert.deepEqual(floors[0].items.filter(g => g.type === 4).map(g => g.pickups[0].item), [255, 269]);
  const shop = floors[0].items.find(g => g.type === 2);
  assert.deepEqual(shop.bought.map(p => p.item), [451, 251, 137, 147]);
  assert.equal(shop.stock[2].item, 483);
  assert.deepEqual(stock(floors), [
    [[30, 1], [10, 1], 451, 12, [300, 20], 578],
    [[30, 1], [10, 1], 487, 730, 200, 566],
    [[30, 1], [10, 1], 478, 346, 604, [90, 1]],
    [[30, 1], [10, 1], 380, 143, [300, 14], 247],
    [[30, 1], [10, 1], 624, 219, [350, 109], [30, 1]],
    [[30, 1], [10, 1], 285, 456, [90, 1], 116],
  ]);
});

test('Greedier previews are isolated from purchases, subsequent shops and one another', () => {
  const settings = { greedier: true, unlocks: 'none' };
  const { floors } = analyze('BNY0 GH09', settings, 'alt');
  const shop = floors[0].items.find(g => g.type === 2);
  assert.equal(floors.length, 7);
  assert.equal(floors[0].waves.length, 12);
  assert.equal(floors[0].waves.at(-1).optional, true);
  assert.equal(shop.stock[1].price, 2);
  assert.deepEqual(shop.preview(3, 3).map(p => p.item), [354, 218, 198]);
  shop.preview(2, 20);
  assert.deepEqual(shop.preview(3, 3).map(p => p.item), [354, 218, 198]);
  assert.equal(shop.stock[3].item, 345);
  const actual = analyze('BNY0 GH09', { ...settings, purchases: { 1: [3, 3, 3] } });
  assert.deepEqual(stock(actual.floors), [
    [[30, 1], [10, 1], 75, 345, [40, 1], [40, 1]],
    [[30, 1], [10, 1], 478, 195, [40, 1], [40, 1]],
    [[30, 1], [10, 1], 604, 624, [350, 94], 248],
    [[30, 1], [10, 1], 199, 51, 473, [10, 3]],
    [[30, 1], [10, 1], 208, 16, [40, 1], [10, 1]],
    [[30, 1], [10, 1], 380, 438, 76, 487],
  ]);
});

test('all-unlocked Burning Basement has the observed pill colours, effects and restocks', () => {
  const { floors } = analyze('C1CK KWDX', { greed: true });
  assert.equal(floors[0].name, 'Burning Basement');
  const shop = floors[0].items.find(g => g.type === 2);
  assert.deepEqual(shop.stock.slice(4).map(p => [p.subtype, p.effect]), [[11, 36], [5, 7]]);
  assert.deepEqual(shop.preview(4, 5).map(p => p.subtype), [7, 13, 13, 13, 3]);
});

test('J460 fresh Isaac pill key and loose pills on B911 XYWA', () => {
  const { floors } = analyze('B911 XYWA', { unlocks: 'none', coins: 0 });
  const { pills, rows } = floors[2].drops;
  assert.deepEqual(pills.slice(1).map(p => p.effect),
    [2, 18, 11, 6, 34, 3, 21, 25, 8, 0, 12, 14, 1].map(id => data.layouts.pills[id][0]));
  const entry = rows.find(row => floors[2].rooms[row.room]?.index === 60 && row.source === 'On entry');
  assert.deepEqual(entry.pickups.map(p => p.subtype), [3, 9, 2, 2, 7]);
  assert.equal(pills[3].effect, 'Range Down');
  assert.equal(analyze('B911 XYWA', { unlocks: 'none', character: 2 }).floors[0].drops.pills[3].effect, 'Range Up');
  assert.equal(floors.some(f => f.drops.rows.some(row => row.source === 'Starting pill')), false);
});

test('clear rewards use combat rooms, the award seed and the shared trinket sequence', () => {
  const { floors } = analyze('B911 XYWA', { unlocks: 'none', coins: 0 });
  const clear = (floor, index) => floor.drops.rows.find(row =>
    row.source === 'Clear' && floor.rooms[row.room].index === index)?.pickups;
  assert.equal(clear(floors[0], 81), undefined);
  assert.deepEqual(clear(floors[0], 82), []);
  assert.equal(clear(floors[0], 69)[0].initSeed, 985608504);
  const [pill] = clear(floors[5], 85);
  assert.deepEqual([pill.variant, pill.subtype, pill.effect], [70, 11, 12]);
  const [trinket] = clear(floors[5], 50);
  assert.deepEqual([trinket.variant, trinket.subtype, trinket.name], [350, 82, 'Golden Horse Shoe']);
  assert.equal(clear(floors[2], 58)[0].variant, 50);
  const chests = floors[4].drops.rows.find(row => floors[4].rooms[row.room]?.index === 83).pickups;
  assert.deepEqual(chests.map(p => [p.variant, p.initSeed]), [[60, 2258388720], [60, 1706740159]]);
  assert.equal(chests[0].contents[0].name, 'XV - The Devil');
  assert.equal(chests[1].contents[0].item, 732);
});

test('J460 golden chest drops with Guppy’s Tail, stacked bombs and nested chests', () => {
  const seed = rng.stringToSeed('B911 XYWA');
  const settings = analysis.settingsFrom({ unlocks: 'none' });
  const supply = TSA.layouts.supplies(seed, data, settings);
  const pools = TSA.items.createPools(seed, data.items, settings);
  const context = { floor: { stage: 1 }, room: { type: 1 }, pools, supply };
  const open = initSeed => TSA.awards.pickup({ initSeed, variant: 60, subtype: 1 }, context).contents;
  const types = drops => drops.map(p => [p.variant, p.subtype]);
  assert.deepEqual(types(open(1274786423)), [[40, 2], [40, 1], [40, 1], [10, 2], [40, 1]]);
  assert.equal(open(3851307938)[0].item, 732);
  assert.deepEqual(types(open(1776712207)), [[350, 82]]);
  const [nested] = open(1494554077);
  assert.equal(nested.variant, 60);
  assert.deepEqual(types(nested.contents), [[20, 2], [20, 1], [10, 2], [40, 1]]);
  supply.held.add(134);
  const [award] = TSA.awards.clearRewards(191746917, context);
  assert.deepEqual([award.variant, award.initSeed], [60, 2835105708]);
  assert.deepEqual(types(award.contents), [[10, 4], [20, 1], [40, 1], [20, 1], [20, 1]]);
});

test('Contract from Below duplicates the rolled subtype and can suppress a normal award', () => {
  const settings = analysis.settingsFrom({ unlocks: 'none' });
  const supply = TSA.layouts.supplies(1583, data, settings);
  const rewards = seed => TSA.awards.clearRewards(seed, { supply });
  assert.equal(rewards(3584056373)[0].variant, 30);
  supply.held.add(241);
  assert.deepEqual(rewards(3584056373), []);
  assert.deepEqual(rewards(3893507514).map(p => [p.variant, p.subtype, p.initSeed]),
    [[300, 48, 2064036614], [300, 48, 3294109163]]);
  // J460 converts each card to a pill with its own spawn seed.
  supply.held.add(252);
  assert.deepEqual(rewards(3893507514).map(p => [p.variant, p.subtype]), [[70, 8], [70, 7]]);
});

test('Greed guide uses the actual shop trinket after an earlier chest trinket', () => {
  const { floors } = analyze('B911 XXCS', { greed: true, character: 23 });
  const stock = floors[2].items.find(g => g.stock).stock[4];
  assert.equal(stock.name, 'Burnt Penny');
  const slot = floors[2].drops.rows.find(row => row.source === 'Slot 5');
  assert.equal(slot.pickups[0], stock);
});

test('Tainted Cain breaking Crack Jacks does not consume the next trinket', () => {
  const { floors } = analyze('B911 XHQT', { greed: true, character: 23, purchases: { 2: [3] } });
  assert.equal(floors[1].items.find(g => g.stock).bought[0].item, 354);
  const slot = floors[2].drops.rows.find(row => row.source === 'Slot 6');
  assert.equal(slot.pickups[0].name, 'Lil Larva');
});

test('Greed pill locations follow live shop purchases and exclude standard room awards', () => {
  for (const greedier of [false, true]) {
    const first = purchases => analyze('C1CK KWDX', { greed: true, greedier, purchases }).floors[0];
    const before = first({});
    assert.equal(before.drops.rows.some(row => row.source === 'Clear'), false);
    const slot = f => f.drops.rows.find(row => row.source === 'Slot 5')?.pickups[0];
    assert.equal(slot(before).subtype, 11);
    assert.equal(before.drops.pills[11].effect, 'Power Pill!');
    assert.equal(slot(first({ 1: [4] })).subtype, 7);
  }
});

test('guide is deterministic and explains a repeatable Greed economy and an early synergy', () => {
  const settings = { greed: true, pickups: [{ item: 286, floor: 1 }, { item: 210, floor: 1 }, { item: 170, floor: 1 }] };
  const run = analyze('ZZ0A ZAVN', settings);
  const shop = run.floors[0].items.find(g => g.type === 2);
  shop.stock = [{ variant: 300, subtype: 24 }, { variant: 90, price: 5 }];
  const evaluate = () => TSA.guide.evaluate(run, settings, data, String);
  const guide = evaluate();
  assert.deepEqual(guide, evaluate());
  assert.equal(guide.score, 1);
  assert.match(guide.reasons.join(' '), /Blank Card, 2 of Diamonds/);
  assert.match(guide.reasons.join(' '), /Gnawed Leaf/);
  assert.match(guide.steps[0].advice.join(' '), /wall at .*secret room/);
});

test('Sacred Orb filters the preview, live replenishment and later stock', () => {
  const initial = analyze('BSSM QGCT', { greed: true });
  const shop = initial.floors[0].items.find(g => g.type === 2);
  assert.equal(shop.stock[2].item, 691);
  const future = shop.preview(2, 6);
  const actual = analyze('BSSM QGCT', { greed: true, purchases: { 1: [2] } });
  assert.equal(actual.floors[0].items.find(g => g.type === 2).stock[2].item, future[0].item);
  const later = actual.floors.slice(1, 6).flatMap(f => f.items.find(g => g.type === 2).stock);
  for (const p of future.concat(later).filter(p => p.item)) assert.ok(data.items.items[p.item][2] >= 2);
});

test('coincident Greed and main-route treasure positions have independent visit keys', () => {
  for (const index of [85, 98]) {
    assert.notEqual(TSA.run.treasureKey(2, 'greed', index), TSA.run.treasureKey(2, 'main', index));
  }
});

test('a pickup on a skipped XL half enters the guide at the next playable floor', () => {
  const settings = { hard: true, pickups: [{ item: 170, floor: 1 }, { item: 210, floor: 4 }] };
  const run = analyze('B906 SM1H', settings);
  assert.equal(run.floors.find(f => f.n === 3).xl, true);
  const guide = TSA.guide.evaluate(run, settings, data, String);
  const after = guide.steps.find(step => step.name === run.floors.find(f => f.n === 5).name);
  assert.match(after.advice.join(' '), /Gnawed Leaf/);
});

test('room art covers named spawns and seeded shop machines', () => {
  const frames = require('../assets/ui/room-art.json');
  for (const key of Object.keys(data.layouts.names)) {
    const type = Number(key.split('.')[0]);
    if (type === 969 || type === 970) continue; // invisible room triggers
    assert.ok(frames[key], key);
  }
  const shop = analyze('892WKQEH', { unlocks: 'none' }).floors[0].rooms.find(r => r.type === 2);
  const machine = shop.contents.obstacles.find(p => p.type === 6);
  assert.deepEqual([machine.x, machine.y, machine.variant], [3, 0, 8]);
  assert.ok(frames['6.8']);
});

test('Downpour 444 joins the fissure to its neighbouring pit tiles', () => {
  require('../room-art.js');
  const frames = require('../assets/ui/room-art.json');
  const room = { stage: 27, row: 444, shape: 1, seeds: { decoration: 1 } };
  room.contents = TSA.layouts.resolve(data.layouts, room, 1, analysis.settingsFrom({ unlocks: 'all' }));
  const tiles = new Map();
  const ctx = {
    save() {}, restore() {}, translate() {}, scale() {}, beginPath() {}, ellipse() {}, fill() {},
    drawImage(sheet, u, v, w, h, x, y) {
      if (w === 26 && h === 26) tiles.set(x + ',' + y, [u, v, w, h]);
    },
  };
  TSA.roomArt.draw({ getContext: () => ctx }, { frames }, { rcs: 27, items: [] }, room);
  assert.deepEqual(tiles.get('260,26'), frames['pit31.15']); // fissure at (10, 1)
  assert.deepEqual(tiles.get('234,26'), frames['pit31.14']); // connected from the left
});

test('solo B911 9626 matches the six J460 Greed shops after machine initialization', () => {
  const expected = [
    [[7, 1, 10], [22, 1, 4], [24, 1, 5]], [[16, 1, 10], [23, 1, 5]], [],
    [[12, 1, 10]], [[9, 1, 10], [23, 1, 7]], [[13, 1, 10]],
  ];
  for (const greedier of [false, true]) {
    const { floors } = analyze('B911 9626', { greed: true, greedier, unlocks: 'none' });
    assert.deepEqual(floors.slice(0, 6).map(f => f.rooms.find(r => r.type === 2).contents.obstacles
      .filter(p => p.type === 6).map(p => [p.x, p.y, p.variant])), expected);
  }
});

test('Greed curse rolls respect difficulty and immunity without advancing the wave stream', () => {
  const greed = analyze('3JY1 6FLR', { greed: true });
  const harder = analyze('3JY1 6FLR', { greedier: true });
  assert.deepEqual(greed.floors.map(f => f.curse), [0, 0, 0, 0, 0, 1, 0]);
  assert.deepEqual(harder.floors.map(f => f.curse), [0, 0, 0, 0, 1, 0, 8]);
  for (const opts of [{ noCurses: true }, { pickups: [{ floor: 4, item: 260 }] }]) {
    const cleared = analyze('3JY1 6FLR', { greedier: true, ...opts });
    assert.ok(cleared.floors.every(f => !f.curse));
    assert.deepEqual(cleared.floors.map(f => f.waves), harder.floors.map(f => f.waves));
    assert.deepEqual(stock(cleared.floors), stock(harder.floors));
  }
});

test('J460 sacrifice rolls distinguish sixth-hit teleports and seventh-hit pedestals', () => {
  const first = seed => analyze(seed, { unlocks: 'none' }).floors[0].sacrifice;
  const teleport = first('B906 ATCJ');
  assert.equal(teleport.angel.variant, 18);
  assert.equal(teleport.angel.seeds.spawn, 522169568);
  assert.deepEqual(teleport.angel.pickups.map(p => p.item), [182]);
  assert.equal(teleport.item, 0);
  const both = first('B906 BRFJ');
  assert.deepEqual(both.angel.pickups.map(p => p.item), [138]);
  assert.equal(both.item, 182);
  assert.equal(first('B906 BYLR').angel, null);
  assert.equal(first('B906 BYLR').item, 0);
});

test('Greed deal previews follow the visited pools and stop before Ultra Greed', () => {
  for (const greedier of [false, true]) {
    const settings = { greed: true, greedier, unlocks: 'none' };
    const skipped = analyze('B911 XYWA', settings);
    const { floors } = analyze('B911 XYWA', { ...settings, dealVisits: Array(7).fill('devil') });
    assert.equal(floors[6].deals, undefined);
    assert.deepEqual(floors.slice(0, 6).map(f => f.deals.devil.variant), [2, 5, 2, 8, 12, 6]);
    assert.deepEqual(floors.slice(0, 6).map(f => f.deals.devil.pickups.map(p => p.item)),
      [[123, 654], [556], [569, 262], [506, 82], [118, 265], [81, 270]]);
    assert.deepEqual(floors[4].deals.devil.pickups.map(p => p.price), [-2, -1]);
    assert.equal(skipped.floors[2].deals.devil.pickups[0].item, 556);
    assert.deepEqual(floors[0].deals.angel.pickups, skipped.floors[0].deals.angel.pickups);
    const angels = analyze('B911 XYWA', { ...settings, dealVisits: Array(7).fill('angel') });
    assert.deepEqual(angels.floors.slice(0, 6).map(f => f.deals.angel.pickups.map(p => p.item)),
      [[390, 124], [601], [415, 72], [573, 142], [197], [146]]);
    if (!greedier) assert.deepEqual(floors.map(f => f.curse), [0, 64, 0, 0, 0, 0, 8]);
  }
});

function walkthrough(seed, plain, count = 4) {
  const settings = analysis.settingsFrom(plain);
  const run = analysis.analyze(rng.stringToSeed(seed), data, settings, Array(count).fill('main'),
    { deals: true, rerolls: [0, 10].includes(plain.character) ? 1 : 0 });
  return TSA.guide.evaluate(run, settings, data, String);
}

test('J460 fresh Isaac saves the first door for Brimstone on Caves I', () => {
  const opts = { character: 0, unlocks: 'none' };
  const guide = walkthrough('B911 XX42', opts, 12);
  assert.match(guide.devilPlan.opening, /Save your 100% door for Brimstone on Caves I.*Basement II \(before boss\)/);
  assert.match(guide.steps[1].advice.join(' '), /before entering the boss room.*36%.*92.39%/);
  assert.match(guide.steps[2].advice.join(' '), /100%.*92.41%.*Brimstone \(2♥ base cost\)/);
  const room = analyze('B911 XX42', opts).floors[2].deals.devil;
  assert.equal(room.variant, 20);
  assert.deepEqual(room.pickups.map(p => [p.item, p.price]), [[503, -1], [431, -1], [118, -2]]);
  assert.ok(guide.devilPlan.targets.every(t => t.n <= 6));
});

test('a low door roll needs boss damage and every intervening floor gets a reminder', () => {
  const guide = walkthrough('B911 XTNJ', { character: 0 }, 8);
  assert.match(guide.devilPlan.opening, /Mom's Knife on Womb I/);
  assert.match(guide.steps[1].advice.join(' '), /during the boss fight.*1%.*16.34%/);
  for (const step of guide.steps.slice(2, 6)) assert.match(step.advice.join(' '), /before entering the boss room/);
});

test('damage advice respects health, forced doors and nonstandard modes', () => {
  for (const extra of [{ lowHealth: true }, { fullHealth: false }, { character: 10 }, { character: 4 },
    { character: 31 }, { character: 23 }, { greed: true }, { greedier: true },
    { pickups: [{ item: 215, floor: 1 }] }, { pickups: [{ item: 499, floor: 1 }] }]) {
    const guide = walkthrough('B911 XX42', { character: 0, unlocks: 'none', ...extra }, 4);
    assert.doesNotMatch(guide.devilPlan?.opening || '', /red-heart hit|Save your 100%/);
    assert.doesNotMatch(guide.steps.flatMap(s => s.advice).join(' '), /take one red-heart hit/);
  }
});

test('a recorded Goat Head stops damage advice on the pickup floor', () => {
  const seed = 'B911 SW7N';
  const opts = { character: 21, actions: { 2: [{ key: 'room14:0', item: 215 }] } };
  const floor = analyze(seed, opts).floors[1];
  assert.equal(floor.plan.taken[0].item, 215);
  assert.ok(floor.deals.doorChances.bossHit >= 1);
  assert.doesNotMatch(walkthrough(seed, opts, 12).steps[1].advice.join(' '), /take one red-heart hit/);
});

test('recording the Krampus fight restores later Devil previews and can be undone', () => {
  const seed = 'B911 XXCS';
  const opts = { character: 21, actions: { 2: [{ key: 'devil:0', item: 519 }] } };
  const floors = dealVisits => analyze(seed, { ...opts, dealVisits }).floors;
  const before = floors({});
  assert.ok(before[4].deals.devil.krampus.active && before[5].deals.devil.krampus.active);
  const after = floors({ 5: 'krampus' });
  assert.equal(after[4].deals.visit, 'devil');
  assert.equal(after[5].deals.devil.krampus.possible, false);
  assert.ok(after[5].plan.offers.some(o => o.source === 'devil' && o.available));
  assert.ok(floors({ 5: '' })[5].deals.devil.krampus.active);
});

test('later Devil recommendations replay purchases and use reduced chances after a door', () => {
  const guide = walkthrough('B911 XXLJ', { character: 0, dealRoute: 'devil' }, 8);
  const { opening, targets } = guide.devilPlan;
  assert.match(opening, /Twisted Pair.*Dark Matter.*Judas' Shadow/);
  assert.deepEqual(targets.map(t => t.n), [3, 4, 5]);
  assert.match(guide.steps[3].advice.join(' '), /33.75%.*12.8%.*Dark Matter/);
  const actions = {};
  for (const t of targets) {
    actions[t.n] = [t.action];
    const floor = analyze('B911 XXLJ', { character: 0, actions }).floors[t.n - 1];
    assert.equal(floor.plan.taken[0].item, t.action.item);
    assert.equal(Math.min(1, floor.deals.doorChances.clean), t.chance);
  }
  const after = walkthrough('B911 XXLJ', { character: 0, actions }, 8);
  assert.ok(!after.devilPlan?.targets.some(t => t.n <= 5));
});

// Minimal synthetic unlock set for the main-path Hard Magdalene comparison.
function magdaleneHard(extra = {}) {
  const ach = Object.fromEntries([4, 5, 10, 33, 34, 57, 78, 86, 87, 88, 342, 343, 344, 345].map(id => [id, 1]));
  return analyze('TMB1 WBZ6', { character: 1, hard: true, unlocks: 'save', ach, counters: { 11: 1 }, ...extra }).floors;
}

test('Hard Magdalene floor-entry coins isolate arcade and ordinary room changes', () => {
  const at = (floor, index) => floor.rooms.find(r => r.index === index);
  const defaults = magdaleneHard();
  assert.equal(at(defaults[3], 61).type, 9);
  assert.equal(at(defaults[5], 75).type, 9);
  const floors = magdaleneHard({ floorResources: { 4: { coins: 0 }, 6: { coins: 4 } } });
  assert.equal(at(floors[3], 61).variant, 490);
  assert.equal(at(floors[3], 73).variant, 71);
  assert.equal(at(floors[5], 75).variant, 54);
  assert.equal(at(floors[5], 111).variant, 464);
  assert.equal(at(floors[7], 73).type, 9);
  assert.deepEqual(floors.slice(0, 8).map(f => f.boss.id), [13, 34, 18, 36, 35, 6, 31, 25]);
  assert.deepEqual(floors.slice(0, 5).map(f => f.reward.item), [195, 438, 165, 707, 644]);
});

test('Hard Magdalene Cellar II Devil entry changes the later boss and reward pool even without buying', () => {
  const visit = magdaleneHard({ dealVisits: { 2: 'devil' } });
  assert.equal(visit[1].plan.taken.length, 0);
  assert.deepEqual(visit.slice(0, 5).map(f => f.boss.id), [13, 34, 18, 23, 35]);
  assert.deepEqual(visit.slice(0, 5).map(f => f.reward.item), [195, 438, 165, 74, 707]);
  const offer = visit[1].plan.offers.find(o => o.source === 'devil');
  const picked = magdaleneHard({ actions: { 2: [{ key: offer.key, item: offer.p.item }] } });
  assert.equal(picked[3].boss.id, 23);
  assert.equal(magdaleneHard({ dealVisits: { 2: 'angel' } })[3].boss.id, 36);
  assert.equal(magdaleneHard({ dealVisits: { 4: 'devil' } })[3].boss.id, 36);
});

test('Mom only offers unlocked photos and either choice consumes both stands', () => {
  const floor = magdaleneHard()[5];
  assert.equal(floor.reward.item, 327);
  assert.deepEqual(floor.reward.options.map(o => o.item), [328]);
  const photos = floor.plan.offers.filter(o => o.type === 5);
  const actions = photos.reverse().map(o => ({ key: o.key, item: o.p.item }));
  const picked = magdaleneHard({ actions: { 6: actions } })[5].plan;
  assert.deepEqual(picked.taken.map(p => p.item), [328]);
  assert.equal(magdaleneHard({ ach: { 78: 1 }, noCurses: true })[5].reward.item, 328);
  assert.equal(magdaleneHard({ ach: {}, noCurses: true })[5].rewards.length, 0);
});

test('J460 photo seeds drive Spindown on both stands', () => {
  const before = magdaleneHard({ character: 21 })[5];
  const photos = before.plan.offers.filter(o => o.type === 5);
  const seeds = [2420613386, 532833074];
  assert.deepEqual(photos.map(o => o.p.itemSeed), seeds);
  const spin = { key: photos[0].key, item: 327, spin: true };
  const after = magdaleneHard({ character: 21, actions: { 6: [spin] } })[5];
  const spun = after.plan.offers.filter(o => o.type === 5);
  assert.deepEqual(spun.map(o => o.p.initSeed), seeds.map(TSA.reroll.morphSeed));
  assert.equal(spun[0].faces.length, 2);
});

test('Tainted Cain can take either quest photo but receives no ordinary pedestal items', () => {
  const character = 23;
  const floors = magdaleneHard({ character });
  const ordinary = floors[0].plan.offers.find(o => o.type === 4);
  for (const photo of floors[5].plan.offers.filter(o => o.type === 5)) {
    const actions = { 1: [{ key: ordinary.key, item: ordinary.p.item }], 6: [{ key: photo.key, item: photo.p.item }] };
    const after = magdaleneHard({ character, actions });
    assert.deepEqual(after[0].plan.taken, []);
    assert.deepEqual(after[5].plan.taken.map(p => p.item), [photo.p.item]);
    assert.ok(after[6].plan.entries.some(p => p.item === photo.p.item));
  }
});

test('the Corpse path has a generated floor nine and no Cathedral photo advice', () => {
  const run = analyze('TMB1 WBZ6', { character: 1, hard: true, noCurses: true }, 'alt');
  assert.equal(run.floors[8].stage, 8);
  assert.equal(run.floors[8].name, 'Corpse II');
  const guide = TSA.guide.evaluate(run, { character: 1, hard: true, noCurses: true }, data, String);
  assert.doesNotMatch(guide.steps.flatMap(s => s.advice).join(' '), /through the Cathedral|through Sheol/);
});

test('Magdalene scores a sixth-hit Sacred Heart only with enough healing', () => {
  const maggy = { character: 1, unlocks: 'all' };
  const seed = 'B906 AQ3F';
  const good = walkthrough(seed, maggy, 12);
  const advice = good.steps[0].advice.join(' ');
  assert.match(advice, /G8.*three hits.*Full Health pill.*Yum Heart after hit four.*Hit six.*Sacred Heart/);
  assert.ok(good.score <= 2);
  for (const opts of [{ lowHealth: true }, { fullHealth: false }, { unlocks: 'none' }]) {
    const conditional = walkthrough(seed, { ...maggy, ...opts }, 12);
    const tips = conditional.steps[0].advice.join(' ');
    if (opts.fullHealth === false) assert.doesNotMatch(tips, /Sacrifice Room/);
    else assert.match(tips, /Wait until/);
    assert.ok(conditional.score > good.score);
  }
  const partial = { character: 1, unlocks: 'save', ach: { 332: 1 } };
  assert.match(walkthrough('B906 ATCJ', partial).steps[0].advice.join(' '), /Hit six.*Sacred Heart/);
  assert.match(walkthrough('B906 BRFJ', partial).steps[0].advice.join(' '), /Hit seven spawns Sacred Heart/);
  assert.doesNotMatch(walkthrough(seed, { ...maggy, hard: true }).steps[0].advice.join(' '), /Hit six/);
  assert.doesNotMatch(walkthrough(seed, { character: 3 }).steps[0].advice.join(' '), /Yum Heart|sacrifice spikes/);
});

test('character techniques depend on the actual pedestal, starting kit and unlocks', () => {
  const text = (seed, character, unlocks = 'all') =>
    walkthrough(seed, { character, unlocks }).steps.flatMap(step => step.advice).join(' ');
  assert.match(text('B906 BX7R', 0), /reroll Isaac's Heart with The D6 for Dr. Fetus/);
  assert.doesNotMatch(text('B906 BX7R', 0, 'none'), /The D6/);
  assert.match(text('B906 BYLR', 10), /Curse Room at G4.*Holy Mantle/);
  assert.doesNotMatch(text('B906 BYLR', 10, 'none'), /Holy Mantle intact/);
  assert.match(text('B906 BYLR', 15), /Void on Lost Soul/);
  assert.match(text('B906 BYLR', 34), /Abyss on Lost Soul/);
  assert.match(text('B906 BYC9', 21), /Lil Portal to cycle to Pyromaniac/);
  assert.doesNotMatch(text('B906 BYC9', 23), /Take Lil Portal|Save .*¢/);
  assert.match(text('B906 BYVR', 19), /one twin per pedestal/);
});

test('the six difficulty labels keep ordinary hard runs at 5 and reserve 6 for weak routes', () => {
  const bosses = require('../data/tsa-bosses.json');
  const cases = [
    ['B91V YQNE', 33, 1, 'Free win'],
    ['B91V 3MN2', 0, 2, 'Easy', { greed: true, hard: false }],
    ['B91V 3LQ2', 5, 3, 'Moderate'],
    ['B91V 3M72', 2, 4, 'High'],
    ['B91V 3M0J', 4, 5, 'Hard'],
    ['B91V 20TC', 31, 5, 'Hard'], // Tech X offsets the fragile start.
    ['B91V 3H0T', 1, 5, 'Hard'], // Planned Twisted Pair offers a recovery.
    ['B91V 218Z', 14, 6, 'Very hard'],
    ['B91V 183J', 2, 6, 'Very hard', { greedier: true }],
  ];
  assert.equal(TSA.guide.maxScore, 6);
  for (const [seed, character, score, label, mode] of cases) {
    const settings = { character, hard: true, unlocks: 'all', ...mode };
    const guide = TSA.guide.evaluate(analyze(seed, settings), settings, data, id => bosses[id]?.name || 'Double Trouble');
    assert.deepEqual([guide.score, guide.label], [score, label], seed);
    if (score === 6) assert.match(guide.reasons.join(' '), /lacks a strong early upgrade/);
  }
});

test('a late D4 cannot erase an early Tech X from the 6/6 check', () => {
  const settings = { character: 31, hard: true, pickups: [{ floor: 1, item: 395 }], actions: { 6: [{ d4: true }] } };
  const run = analyze('B91V 3CQ4', settings);
  assert.equal(run.floors[0].plan.entries[0].item, 395);
  assert.equal(run.floors[5].plan.rolls[0].from, 395);
  const guide = TSA.guide.evaluate(run, settings, data, String);
  assert.equal(guide.score, 5);
  assert.doesNotMatch(guide.reasons.join(' '), /lacks a strong early upgrade/);
});

test('all 34 standard characters have distinct openings and no repeated filler', () => {
  const ids = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 14, 15, 16, 18, 19,
    21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37];
  const openings = new Set();
  for (const character of ids) {
    const guide = walkthrough('B906 BYLR', { character, noCurses: true, hard: true });
    openings.add(guide.steps[0].advice[0]);
    assert.ok(guide.score >= 1 && guide.score <= TSA.guide.maxScore);
    const tips = guide.steps.flatMap(step => step.advice);
    assert.equal(new Set(tips).size, tips.length);
    assert.doesNotMatch(tips.join(' '), /Prepare for |Check Pill|undefined/);
  }
  assert.equal(openings.size, 34);
});

test('curse tips follow the active mode and disappear with immunity', () => {
  const opts = { greed: true, unlocks: 'none', character: 1 };
  const tips = walkthrough('B911 XYWA', opts).steps;
  assert.match(tips[1].advice.join(' '), /Curse of the Blind hides/);
  assert.match(tips[6].advice.join(' '), /Curse of the Unknown hides/);
  assert.doesNotMatch(tips[0].advice.join(' '), /sacrifice spikes/);
  const cleared = walkthrough('B911 XYWA', { ...opts, noCurses: true });
  assert.doesNotMatch(cleared.steps.flatMap(step => step.advice).join(' '), /Curse of the Blind hides/);
});

test('Tainted Isaac gets both pedestal faces in Greed shops, refills and deals', () => {
  for (const greedier of [false, true]) {
    const opts = { character: 21, greed: true, greedier };
    const first = analyze('B911 XYWA', opts).floors[0];
    const shop = first.items.find(g => g.stock);
    const next = shop.preview(2, 1)[0];
    for (const p of [shop.stock[2], next, first.deals.devil.pickups[0], first.deals.angel.pickups[0]]) {
      assert.equal(p.cycle.length, 1);
      assert.ok(p.cycle[0]);
    }
    const bought = analyze('B911 XYWA', { ...opts, purchases: { 1: [2] } });
    assert.deepEqual(bought.floors[0].items.find(g => g.stock).stock[2].cycle, next.cycle);
  }
});

test('a held active does not hide a useful passive in the same shop', () => {
  const settings = { character: 1, greed: true };
  const run = analyze('B911 XYWA', settings);
  const shop = run.floors[0].items.find(g => g.stock);
  shop.stock = [{ item: 105, price: 15 }, { item: 341, price: 7 }];
  const guide = TSA.guide.evaluate(run, settings, data, String);
  assert.match(guide.steps[0].advice.join(' '), /Save 7¢ for Torn Photo/);
});

test('a loose battery cannot power a repeatable Greed shop break', () => {
  const settings = { greed: true, pickups: [{ item: 166, floor: 1 }] };
  const run = analyze('B911 XYWA', settings);
  run.floors.length = 1;
  run.floors[0].items.find(g => g.stock).stock = [];
  run.floors[0].rooms[0].contents.pickups.push({ variant: 90, subtype: 1 });
  const guide = TSA.guide.evaluate(run, settings, data, String);
  assert.doesNotMatch(guide.steps[0].advice.join(' '), /Use D20/);
});

test('the guide finds a money loop across two slots and replays the actual shared refill stream', () => {
  for (const greedier of [false, true]) {
    const settings = { greed: true, greedier };
    const seed = 'B911 YFAL';
    const run = analyze(seed, settings);
    const shop = run.floors[4].items.find(g => g.stock);
    assert.equal(shop.stock[4].name, 'Joker');
    assert.notEqual(shop.preview(4, 4)[3].name, '2 of Diamonds');
    const guide = TSA.guide.evaluate(run, settings, data, String);
    assert.match(guide.reasons.join(' '), /Sheol.*coin loop.*61¢/);
    assert.match(guide.steps[4].advice.join(' '), /slot 3 × 1 for Blank Card, then slot 5 × 5 for 2 of Diamonds.*40¢.*21¢.*slot 6/);
    const purchases = { 5: [2, 4, 4, 4, 4, 4] };
    const replay = analyze(seed, { ...settings, purchases });
    const bought = replay.floors[4].items.find(g => g.stock).bought;
    assert.equal(bought[0].item, 286);
    assert.equal(bought[5].name, '2 of Diamonds');
    assert.equal(bought.reduce((cost, p) => cost + p.price, 0), 40);
    assert.deepEqual(shop.bought, []);
    const after = TSA.guide.evaluate(replay, settings, data, String);
    assert.match(after.reasons.join(' '), /coin loop.*21¢/);
    assert.doesNotMatch(after.steps[4].advice.join(' '), /slot 3 ×/);
  }
});

test('a D Infinity refill with sale-independent recharge cost is a conditional D20 setup', () => {
  const guide = walkthrough('B911 9MWT', { character: 0, greed: true });
  assert.match(guide.reasons.join(' '), /D20.*Profit depends.*35¢/);
  assert.match(guide.steps[3].advice.join(' '), /slot 3 × 2.*Switch D Infinity to D20.*slot 6/);
});

test('buying the alternate Sacred Orb affects Tainted Isaac refill previews and live stock equally', () => {
  const seed = 'B911 98JJ';
  const opts = { greed: true, character: 21 };
  const shop = settings => analyze(seed, settings).floors[3].items.find(g => g.stock);
  const initial = shop(opts);
  const choice = { slot: 2, face: 1 };
  assert.equal(initial.stock[2].cycle[0], 691);
  const forecast = initial.preview(choice, 8);
  assert.ok(forecast.every(p => data.items.items[p.item][2] >= 2));
  const live = shop({ ...opts, purchases: { 4: [choice, choice, choice] } });
  assert.equal(live.bought[0].item, 691);
  assert.deepEqual(live.stock[2], forecast[2]);
  assert.equal(initial.stock[2].item, 139);

  // Here the fifth purchase is the alternate Sacred Orb.
  const seed2 = 'B911 9V3E';
  const secondShop = purchases => analyze(seed2, { ...opts, purchases }).floors[1].items.find(g => g.stock);
  const repeated = secondShop().preview(choice, 6);
  const replay = secondShop({ 2: Array(6).fill(choice) });
  assert.equal(replay.bought[4].item, 691);
  assert.equal(repeated[4].cycle[0], 356);
  assert.deepEqual(repeated[5], replay.stock[2]);
});

test('Greed break search sees D20 on the second shop face', () => {
  const guide = walkthrough('B911 8NWM', { character: 21, greed: true });
  assert.match(guide.steps[0].advice.join(' '), /slot 4 × 1 for D20 .*alternate/);
});

test('Tainted Eden can use a starting D20 with a battery shop', () => {
  const guide = walkthrough('B911 6SS3', { character: 30, greed: true });
  assert.match(guide.steps.flatMap(s => s.advice).join(' '), /Use D20, recharge/);
});

test('Tainted Isaac picks one face, replaces the selected passive and drops its scoring credit', () => {
  const pickups = [1, 2, 3, 4, 5, 6, 7, 8, 238, 723].map(item => ({ item, floor: 1 }));
  const actions = { 1: [
    { key: 'room2:0', face: 1, item: 473, replace: 3 },
    { key: 'room2:0', face: 0, item: 323 },
  ] };
  const settings = { character: 21, pickups, actions };
  const run = analyze('B911 XYWA', settings);
  const plan = run.floors[0].plan;
  assert.deepEqual(plan.slots, [1, 2, 4, 5, 6, 7, 8, 473]);
  assert.deepEqual(plan.taken.map(p => p.dropped), [3]);
  assert.ok([238, 723].every(item => plan.entries.some(p => p.item === item)));
  assert.deepEqual(run.floors[1].plan.slots, plan.slots);
  const guide = TSA.guide.evaluate(run, settings, data, String);
  assert.deepEqual(guide.steps[0].inventory.slots, plan.slots);
  assert.ok(guide.steps.every(s => s.inventory.slots.length <= 8));
  assert.doesNotMatch(guide.reasons.join(' '), /Spoon Bender/);
});

test('Downpour alternate treasure stands are a single choice even with four faces', () => {
  const run = actions => analyze('B911 XYWA', { character: 21, actions }, 'alt').floors[1];
  const floor = run({});
  const treasure = floor.items.find(g => g.type === 4);
  assert.equal(treasure.choice, true);
  const stands = floor.plan.offers.filter(o => o.type === 4);
  assert.equal(stands.length, 2);
  const actions = stands.map(o => ({ key: o.key, item: o.faces[1].item, face: 1 }));
  const after = run({ 2: actions }).plan;
  assert.deepEqual(after.taken.map(p => p.item), [actions[0].item]);
  assert.ok(!after.offers.some(o => o.type === 4 && o.available));
});

test('deal actions require a possible door and commit the room, including untaken items', () => {
  const run = actions => analyze('B911 XYWA', { character: 21, actions }).floors;
  const before = run({});
  assert.ok(!before[0].plan.offers.some(o => o.room === null));
  const after = run({ 2: [{ key: 'devil:0', item: 109 }, { key: 'angel:0', item: 498 }] });
  assert.equal(after[1].deals.visit, 'devil');
  assert.deepEqual(after[1].plan.taken.map(p => p.item), [109]);
  assert.ok(!after[1].plan.offers.some(o => o.type === 15 && o.available));
  assert.equal(before[4].deals.devil.pickups[0].item, 569);
  assert.notEqual(after[4].deals.devil.pickups[0].item, 569);
});

test('Greed Devil advice keeps strong alternate faces until their own stand is taken', () => {
  const settings = { character: 21, greed: true, dealVisits: { 1: 'devil' } };
  const advice = actions => walkthrough('B911 XXLJ', { ...settings, actions: { 1: actions } }).steps[0].advice.join(' ');
  const first = { key: 'devil:1', item: 51 };
  assert.match(advice([first]), /consider Incubus/);
  assert.doesNotMatch(advice([first, { key: 'devil:0', item: 360, face: 1 }]), /consider Incubus/);
});

test('Birthright grants four additional passive slots only to Tainted Isaac', () => {
  const pickups = [619, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(item => ({ item, floor: 1 }));
  const isaac = analyze('B911 XYWA', { character: 21, pickups }).floors[0].plan;
  assert.equal(isaac.capacity, 12);
  assert.equal(isaac.slots.length, 12);
  assert.ok(!isaac.slots.includes(619));
  const other = analyze('B911 XYWA', { character: 24, pickups }).floors[0].plan;
  assert.equal(other.capacity, Infinity);
  assert.equal(other.entries.filter(p => p.item < 619).length, 13);
  const ordinary = analyze('B911 XYWA', { character: 0, pickups }).floors[0].plan;
  assert.equal(ordinary.offers[0].faces.length, 2);
});

test('Glitched Crown gives Tainted Isaac ten shop faces, including on refills', () => {
  const settings = { character: 21, greed: true, pickups: [{ item: 689, floor: 1 }] };
  const shop = opts => analyze('B911 XYWA', opts).floors[0].items.find(g => g.stock);
  const first = shop(settings);
  assert.equal(first.stock[2].cycle.length, 9);
  const choice = { slot: 2, face: 9 };
  const next = first.preview(choice, 1)[0];
  const bought = shop({ ...settings, purchases: { 1: [choice] } });
  assert.equal(bought.bought[0].item, first.stock[2].cycle[8]);
  assert.deepEqual(bought.stock[2], next);
  assert.equal(next.cycle.length, 9);
});

test('J460 D4 reproduces seven passive rolls and leaves the active and Key Piece in place', () => {
  const pickups = [1, 12, 16, 25, 32, 64, 182, 238, 284].map(item => ({ item, floor: 1 }));
  const settings = { unlocks: 'none', pickups };
  const expected = [448, 200, 469, 72, 459, 14, 452];
  const preview = analyze('B911 XYWA', settings).floors[0].plan;
  assert.deepEqual(preview.preview.map(p => p.item), expected);
  const applied = analyze('B911 XYWA', { ...settings, actions: { 1: [{ d4: true }] } });
  assert.deepEqual(applied.floors[0].plan.rolls, preview.preview);
  assert.deepEqual(applied.floors[1].plan.entries.map(p => p.item), [...expected, 238, 284]);
  assert.notDeepEqual(applied.floors[0].plan.preview, preview.preview);
});

test('D20 matches J460 base drops from 32 loose coins and ignores pedestals and opened chests', () => {
  const variants = Array.from({ length: 32 }, (_, i) =>
    TSA.reroll.d20({ variant: 20, subtype: 1, initSeed: (i + 1) * 1234567 }).variant);
  // The 22nd base chest became the special chest variant 51 in the game.
  assert.deepEqual(variants, [40, 40, 40, 30, 40, 70, 20, 20, 10, 40, 300, 70, 300, 20, 10, 30,
    30, 20, 20, 40, 30, 50, 40, 20, 20, 10, 40, 20, 40, 40, 30, 40]);
  for (const variant of [100, 50, 41]) assert.equal(TSA.reroll.d20({ variant, initSeed: 1234567, subtype: 0 }), null);
  assert.ok(analyze('B911 XYWA').floors[0].plan.drops.length);
});

test('Spindown matches J460 fresh unlocks, empty stands, protected items and a visible alternate', () => {
  const pools = TSA.items.createPools(1583, data.items, { unlocked: () => false });
  const stands = [33, 1, 183, 109, 668].map((item, i) => TSA.reroll.pedestalFrom({ item, initSeed: 1234567 * (i + 9) }));
  TSA.reroll.useDie(pools, stands, { type: 1 }, 723);
  assert.deepEqual(stands.map(p => p.item), [31, 0, 182, 108, 668]);
  assert.deepEqual(TSA.reroll.spindownChain(668, 3, pools), []);
  const alt = TSA.reroll.pedestalFrom({ item: 446, initSeed: 11111103 });
  TSA.reroll.useDie(pools, [alt], { type: 1 }, 723, { cycles: 1 });
  assert.equal(alt.item, 445);
  assert.equal(alt.initSeed, 4244455471);
});

test('Tainted Cain purchases replenish the shop without granting D4 targets', () => {
  for (const greedier of [false, true]) {
    const settings = { character: 23, greed: true, greedier };
    const before = analyze('B911 XYWA', settings).floors[0];
    const shop = before.items.find(g => g.stock);
    const after = analyze('B911 XYWA', { ...settings, purchases: { 1: [3] } }).floors;
    assert.deepEqual(after[0].items.find(g => g.stock).stock[3], shop.preview(3, 1)[0]);
    assert.deepEqual(after[0].plan.entries, before.plan.entries);
    assert.deepEqual(after[1].plan.entries, before.plan.entries);
    assert.deepEqual(after[0].plan.preview, []);
  }
});

test('Spindown updates all Greed shop stands without advancing the purchase stream', () => {
  const settings = { character: 21, greed: true };
  const shop = purchases => analyze('B911 XYWA', { ...settings, purchases }).floors[0].items.find(g => g.stock);
  const initial = shop({});
  const spun = shop({ 1: [{ slot: 3, face: 1, spin: true }] });
  assert.equal(spun.stock[3].item, 285);
  assert.notEqual(initial.stock[2].item, spun.stock[2].item);
  assert.equal(spun.stock[3].price, initial.stock[3].price);
  assert.equal(spun.bought.length, 0);
  assert.equal(spun.preview(3, 1)[0].initSeed, initial.preview(3, 1)[0].initSeed);
});

test('a D6 roll matches its forecast on a treasure pedestal', () => {
  const offer = analyze('B911 XXLJ', { character: 0 }).floors[0].plan.offers.find(o => o.available && o.type === 4);
  const [next] = offer.d6(0);
  const action = { key: offer.key, item: offer.faces[0].item, face: 0, d6: true };
  const floor = analyze('B911 XXLJ', { character: 0, actions: { 1: [action] } }).floors[0];
  assert.equal(floor.plan.offers.find(o => o.key === offer.key).p.item, next);
});

test('Angel routes are planned and never steer to Lord of the Pit', () => {
  const guide = walkthrough('B911 XXLJ', { character: 0 }, 8);
  for (const plan of [guide.devilPlan, guide.angelPlan]) {
    assert.ok(!plan?.targets.some(t => t.action.item === 82));
  }
  assert.ok(guide.dealPlan);
  console.log(guide.angelPlan?.opening, '|', guide.devilPlan?.opening, '| chosen', guide.dealPlan.kind);
});

test('a D6 forecast in an unvisited deal room accounts for entering it', () => {
  const offer = analyze('B911 XXLJ', { character: 0 }).floors[2].plan.offers.find(o => o.key === 'devil:0');
  const [next] = offer.d6(0);
  const action = { key: offer.key, item: offer.faces[0].item, face: 0, d6: true };
  const floor = analyze('B911 XXLJ', { character: 0, actions: { 3: [action] } }).floors[2];
  assert.equal(floor.plan.offers.find(o => o.key === offer.key).p.item, next);
});
