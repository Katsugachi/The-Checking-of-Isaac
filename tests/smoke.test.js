'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.join(__dirname, '..');
const rng = require(path.join(root, 'engine/tsa-rng.js'));
for (const mod of ['geometry', 'generator', 'roomconfig', 'bosspool', 'floor', 'run', 'eden', 'items', 'spawn', 'reroll', 'deals', 'analysis']) {
  require(path.join(root, `engine/tsa-${mod}.js`));
}
const analysis = require(path.join(root, 'engine/tsa-analysis.js'));

const data = {
  rooms: require(path.join(root, 'data/tsa-rooms.json')),
  items: require(path.join(root, 'data/tsa-items-data.json')),
  eden: require(path.join(root, 'data/tsa-eden-data.json')),
  pickups: require(path.join(root, 'data/tsa-pickups-data.json')),
};

function analyze(seedText, plain = {}, routeLane = 'main') {
  const settings = analysis.settingsFrom(Object.assign({ character: 0, hard: false, unlocks: 'all' }, plain));
  const route = Array.from({ length: 12 }, (_, i) => routeLane === 'alt' && i + 1 >= 2 && i + 1 <= 11 ? 'alt' : 'main');
  return analysis.analyze(rng.stringToSeed(seedText), data, settings, route, { deals: true, rerolls: 0, drops: false });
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
  // The checker forecasts the supply category for random pills and cards.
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
