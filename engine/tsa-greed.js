/* Repentance+ Greed layout and wave streams. The port loads mode 1 room
 * tables (g0, g1, ...), separate from the legacy stage 18–25 layouts. */
(function (root) {
    'use strict';

    const { rng, generator, roomConfig, run, layouts, spawn, items, floor: fl } = root.TSA;
    const { RT } = items;
    const WAVE_SHIFT = 8;
    const TREASURE_STAGES = 5;
    const ARENA_STAGES = 6;
    const SHOP_INDEX = 70;
    const FREE_TREASURE = 98;
    const LOCKED_TREASURE = 85;

    function arenaMap(seed, n) {
        const map = new generator.LevelGenerator(seed);
        map.allowedShapes = 1 << 1;
        function add(index, type, shape = 1) {
            const room = generator.makeRoom(index % 13, Math.floor(index / 13), shape);
            room.type = type;
            map.place(room);
        }
        if (n > ARENA_STAGES) {
            add(84, RT.DEFAULT);
            add(71, RT.BOSS);
            add(45, RT.BOSS, 4);
        } else {
            add(84, RT.DEFAULT, 4);
            add(SHOP_INDEX, RT.SHOP, 6);
            if (n <= TREASURE_STAGES) {
                add(FREE_TREASURE, RT.TREASURE);
                add(LOCKED_TREASURE, RT.TREASURE);
            }
            add(83, RT.CURSE);
            add(110, RT.GREED_EXIT);
            // Place the secret room behind the first free, single-neighbour door
            // in shuffled room order. Its door affects the other layout choices.
            const order = map.rooms.map(room => room.id);
            map.shuffle(order);
            for (const id of order) {
                const cell = map.candidates(id, true).find(c => map.neighborLinks(c.x, c.y) === 1);
                if (cell) {
                    cell.type = RT.SUPERSECRET;
                    map.place(cell);
                    break;
                }
            }
        }
        map.rebuildAllConnections();
        return map.rooms;
    }

    function waves(level, config, stage, data, settings) {
        const difficulties = [1, 1, 1, 5, 5, 5, 10, 10];
        if (settings.greedier) difficulties.push(10);
        const regular = difficulties.length;
        difficulties.push(1, 5, 10);
        return difficulties.map((difficulty, index) => {
            const random = new rng.IsaacRNG(level.next(), WAVE_SHIFT);
            const type = index < regular ? RT.CHALLENGE : RT.BOSS;
            const entry = config.select({ stage, type, seed: random.next(), shape: 4,
                minDifficulty: difficulty, maxDifficulty: difficulty, reduceWeight: false });
            const contents = layouts.resolve(data, { stage, row: entry.index }, random.next(), settings, WAVE_SHIFT);
            return { number: index + 1, variant: entry.variant, boss: type === RT.BOSS,
                optional: index === difficulties.length - 1, contents };
        });
    }

    function floor(r, n, data) {
        const config = new roomConfig.RoomConfig(data);
        const stageSeed = r.slotSeed(n);
        const level = new rng.IsaacRNG(stageSeed, fl.LEVEL_SHIFT);
        level.skip(2);
        const { curse, curseRate } = fl.rollCurse(n, level, r._player({ n }));
        const rooms = arenaMap(level.next(), n);
        const type = n <= 4 ? r.chapterType(n, n - 1) : 0;
        const rcs = [0, 1, 4, 7, 10, 14, 24, 25][n] + type;
        const stage = 'g' + rcs;
        const final = n > ARENA_STAGES;
        const map = { n, stage: n, rcs, stageSeed, curse, curseRate, lane: 'greed', greed: true, greedier: r.s.greedier,
            name: n <= 4 ? run.stageName(2 * n - 1, type, false).replace(/ I$/, '')
                : ['Sheol', 'The Shop', 'Ultra Greed'][n - 5],
            items: [], waves: [], boss: final ? { id: 62 } : null };
        for (const room of rooms) {
            const query = { stage: room.type === RT.DEFAULT || final ? stage : 'g0',
                type: room.type, shape: room.shape, doors: room.doors };
            if (room.type === RT.TREASURE) {
                level.next(); // trinket roll, even without a trinket
                query.subtype = 0;
            }
            if (final) {
                if (room.id === 1) query.maxVariant = 999;
                else query.minVariant = query.maxVariant = room.id === 2 ? 1000 : 0;
            }
            query.seed = final && room.id !== 1 ? stageSeed : level.next();
            const entry = config.select(query);
            room.config = entry;
            room.variant = entry.variant;
            room.subtype = entry.subtype;
        }
        map.rooms = rooms.map(room => {
            room.seeds = fl.descriptorSeeds(level.next());
            const rec = run.roomRecord(room);
            if (rec.type === RT.TREASURE) rec.skipped = r._leftOut(map, rec);
            return rec;
        });
        if (!final) map.waves = waves(level, config, stage, data, r.s);
        r.floors.push(map);
        return map;
    }

    // Each purchase advances the *room* stream, even if the next purchase
    // uses a different slot. Preview branches must not drain the actual pools.
    function refill(pools, supply, room, shop, random, slot) {
        const initSeed = random.next();
        random.next();
        const itemSeed = rng.step(initSeed, spawn.ENTITY_SHIFT);
        const pickup = spawn.shopSlotPickup(pools, room, shop.slots[slot], itemSeed, {});
        pickup.slot = slot;
        pickup.sale = shop.sale === slot;
        pickup.price = spawn.shopPrice(pools, room, pickup, slot, shop.sale, {});
        pickup.itemSeed = itemSeed;
        pickup.initSeed = initSeed;
        if (pickup.variant === spawn.VARIANT.COLLECTIBLE) {
            pickup.item = pickup.subtype;
            const cycles = root.TSA.inventory.cycles(supply.settings.character, id => supply.held.has(id));
            if (cycles) pickup.cycle = spawn.cycleItems(pools, room, initSeed, pickup.item, cycles);
        }
        layouts.resolveSupply(pickup, supply);
        return pickup;
    }

    function buy(pickup, supply, pools, selection) {
        // Tainted Cain breaks purchased pedestals into crafting ingredients.
        // The shop still replenishes the slot, but no collectible is equipped.
        if (pickup.item && !root.TSA.inventory.canTake(supply.settings.character, pools.data.items, pickup.item)) return;
        if (pickup.item) {
            if (supply.inventory) supply.inventory.take(pickup, selection.replace);
            else supply.held.add(pickup.item);
            pools.ctx.sacredOrb = supply.held.has(691);
        }
        if (pickup.item === 354) supply.trinkets.draw(); // Crack Jacks
    }

    // Existing purchase histories use a slot number. Alternate purchases
    // also identify which face to take when the slot is replayed.
    function purchased(stock, selection) {
        const slot = selection.slot ?? selection;
        const p = stock[slot];
        if (!p || !selection.face) return p;
        const item = p.cycle?.[selection.face - 1];
        return item ? { ...p, item, subtype: item, face: selection.face, pool: root.TSA.items.POOL.GREED_SHOP } : p;
    }

    function shopPlan(group, room, pools, supply, order) {
        const random = new rng.IsaacRNG(room.seeds.spawn, spawn.SPAWN_SHIFT);
        const live = group.pickups.slice();
        group.bought = [];
        group.history = [];
        for (const selection of order) {
            const p = purchased(live, selection);
            if (!p || (p.variant === spawn.VARIANT.COLLECTIBLE && !p.item)) continue;
            group.history.push({ slot: p.slot, face: p.face, spin: selection.spin });
            if (selection.spin) {
                if (!p.item) continue;
                const R = root.TSA.reroll;
                const states = live.map(x => x.item ? R.pedestalFrom(x.slot === p.slot ? p : x) : null);
                const cycles = root.TSA.inventory.cycles(supply.settings.character, id => supply.held.has(id));
                R.useDie(pools, states, room, R.DIE.SPINDOWN, { cycles });
                states.forEach((state, i) => {
                    if (state) live[i] = { ...live[i], ...state, subtype: state.item };
                });
                continue;
            }
            group.bought.push(p);
            buy(p, supply, pools, selection);
            live[p.slot] = refill(pools, supply, room, group.shop, random, p.slot);
        }
        group.stock = live;
        const atShop = pools.clone();
        const supplies = layouts.forkSupplies(supply);
        group.preview = (selection, count, before = []) => {
            const copy = atShop.clone();
            const branch = layouts.forkSupplies(supplies);
            const stream = random.clone();
            const stock = live.slice();
            function purchase(choice) {
                const p = purchased(stock, choice);
                buy(p, branch, copy, choice);
                stock[p.slot] = refill(copy, branch, room, group.shop, stream, p.slot);
                return stock[p.slot];
            }
            for (const choice of before) purchase(choice);
            return Array.from({ length: count }, () => purchase(selection));
        };
    }

    function visit(f, pools, data, supply, settings) {
        pools.ctx.stage = f.n;
        const cycles = () => root.TSA.inventory.cycles(settings.character, id => supply.held.has(id));
        f.cycles = cycles();
        // Free (boss pool) room first, then the locked room, then the shop.
        const order = f.rooms.filter(room => room.type !== RT.SHOP).concat(f.rooms.filter(room => room.type === RT.SHOP));
        for (const room of order) {
            const { spawns } = layouts.entries(data, room.stage, room.row);
            const rec = { ...room, spawns, greedSecondTreasure: room.index === FREE_TREASURE };
            const pickups = spawn.roomPickups(room.skipped ? pools.clone() : pools, rec, room.seeds.spawn, { cycles: f.cycles });
            if (!pickups.length) continue;
            f.items.push({ room: room.id, type: room.type, pickups, shop: pickups.shop, skipped: room.skipped });
        }
        layouts.populate(f, data, supply);
        const group = f.items.find(group => group.type === RT.SHOP);
        if (group) {
            const room = f.rooms[group.room];
            shopPlan(group, room, pools, supply, settings.purchases[f.n] || []);
            f.cycles = cycles();
        }
    }

    // The optional wave opens a single deal. Show both possibilities from
    // the same post-shop state. Only a recorded visit consumes the live pool.
    function dealRooms(f, data, pools, visit) {
        const { dealSeeds, DEAL_RNG_SHIFT } = root.TSA.deals;
        const { seeds, after } = dealSeeds(f.stageSeed);
        const seed = rng.step(after, DEAL_RNG_SHIFT);
        const config = new roomConfig.RoomConfig(data);
        function preview(type, branch) {
            const entry = config.select({ stage: 'g0', type, seed, subtype: 0, reduceWeight: false });
            const { spawns } = layouts.entries(data, 'g0', entry.index);
            const pickups = spawn.roomPickups(branch, { type, spawns }, seeds.spawn, { awardSeed: seeds.award, cycles: f.cycles });
            if (type === RT.DEVIL) for (const p of pickups) p.sale = false;
            return { type, variant: entry.variant, stage: 'g0', row: entry.index, seeds, pickups };
        }
        const devilPool = visit === 'devil' ? pools : pools.clone();
        const angelPool = visit === 'angel' ? pools : pools.clone();
        return { possible: true, visit, devil: preview(RT.DEVIL, devilPool), angel: preview(RT.ANGEL, angelPool) };
    }

    root.TSA.greed = { floor, visit, dealRooms };
})(typeof self !== 'undefined' ? self : globalThis);
