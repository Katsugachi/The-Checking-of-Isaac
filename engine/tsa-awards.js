/* J460 room awards and pickup contents. A room's award generator, a pickup's
 * InitSeed and the DropRNG used when opening a chest are separate streams. */
(function (root) {
    'use strict';

    const { rng, spawn, layouts, items, eden } = root.TSA;
    const { IsaacRNG, f32, step } = rng;
    const { POOL, RT } = items;
    const DROP_SHIFT = 30;
    const positive = { 6: 7, 17: 18, 13: 14, 11: 12, 15: 16, 25: 23, 1: 2, 27: 36,
        29: 28, 31: 19, 37: 23, 22: 24, 39: 40, 42: 41, 47: 48 };
    const negative = { 0: 6, 2: 1, 3: 15, 4: 11, 5: 1, 7: 6, 10: 17, 12: 11, 14: 13,
        16: 15, 18: 17, 19: 31, 20: 13, 21: 1, 23: 25, 24: 22, 26: 25, 28: 29, 32: 11,
        33: 13, 34: 15, 35: 17, 36: 27, 38: 6, 40: 39, 41: 42, 43: 44, 45: 37, 46: 44, 48: 47 };

    function pillTable(supply) {
        const good = [46, 75, 303].some(id => supply.held.has(id));
        const bad = supply.held.has(654);
        return supply.effects.map((effect, color) => {
            const adjusted = good === bad ? effect : (good ? positive : negative)[effect] ?? effect;
            return { color: eden.PILL_COLOR_NAMES[color], effect: supply.names.pills[adjusted][0] };
        });
    }

    // The second draw is consumed even at zero luck. The battery and bag
    // overrides also consume draws regardless of the selected pickup.
    function clearRewards(seed, context) {
        const { settings, held } = context.supply;
        const r = new IsaacRNG(seed, spawn.AWARD_SHIFT);
        const luck = Math.max(0, Math.min(10, settings.luck || 0));
        let roll = r.randomFloat();
        if (held.has(46)) roll = f32(f32(roll * f32(0.9)) + f32(0.1));
        roll = f32(roll + f32(f32(r.randomFloat() * f32(luck)) * f32(0.1)));
        if (held.has(670) && roll < f32(0.06)) {
            roll = f32(1 - f32(f32(roll / f32(0.06)) * f32(0.78)));
        }
        let variant = roll <= f32(0.22) ? 0 : awardVariant(roll, r, held);
        if (held.has(134)) {
            if (!r.randomInt(3)) variant = r.randomInt(2) ? 60 : 50;
            else if (!r.randomInt(3)) variant = 0;
        }
        if (!variant) return [];
        // Contract from Below suppresses or doubles an award, except trinkets.
        const contract = held.has(241) && variant !== 350;
        if (contract && r.randomFloat() < f32(0.333)) return [];
        if (settings.hard && variant === 10 && r.randomInt(100) >= 66) return [];
        if (held.has(514)) r.next(); // Broken Modem checks for a duplication.
        const first = pickup({ variant, initSeed: r.next() }, context);
        if (!contract) return [first];
        // J460 sends the original variant and first resolved subtype to the
        // second spawn. Chests and card/pill conversions roll independently.
        const subtype = first.contents || first.variant === 360 || (first.variant >= 50 && first.variant <= 58)
            ? 0 : first.subtype;
        return [first, pickup({ variant, subtype, initSeed: r.next() }, context)];
    }

    function awardVariant(roll, r, held) {
        let variant;
        if (roll < f32(0.3)) {
            if (!r.randomInt(3)) variant = 300;
            else variant = r.randomInt(2) ? 70 : 350;
        } else if (roll < f32(0.45)) variant = 20;
        else if (roll < f32(0.6)) variant = 10;
        else if (roll < f32(0.8)) variant = 30;
        else if (roll < f32(0.95)) variant = 40;
        else variant = 50;
        r.next();
        if (!r.randomInt(50)) variant = 69;
        if (held.has(479) && !r.randomInt(50)) variant = 350;
        return variant;
    }

    function randomVariant(r, kind) {
        const weights = [[20, 20], [10, 15], [30, 15], [40, 15], [50, 5], [60, 5],
            [70, 4], [300, 4], [90, 2], [350, 1], [100, 1]];
        const choices = weights.filter(([variant]) => {
            if (variant === 20) return kind !== 3;
            if (variant === 50 || variant === 60) return ![1, 3, 4].includes(kind);
            if (variant === 350) return kind !== 4;
            if (variant === 100) return kind === 0;
            return true;
        });
        let roll = step(r.next(), spawn.ENTITY_SHIFT) % choices.reduce((sum, [, weight]) => sum + weight, 0);
        for (const [variant, weight] of choices) {
            if (roll < weight) return variant;
            roll -= weight;
        }
    }

    function heart(r, supply) {
        const { unlocked, hard } = supply.settings;
        let type = r.randomInt(2) ? 1 : 2;
        if (!r.randomInt(hard ? 50 : 20)) type = 5;
        if (!r.randomInt(50) && unlocked(411)) type = 12;
        if (!r.randomInt(100) && unlocked(328)) type = 9;
        if (!r.randomInt(100)) type = 10;
        if (!r.randomInt(50) || (supply.held.has(238) && !r.randomInt(40)) ||
            (supply.held.has(239) && !r.randomInt(40))) type = 4;
        if (!r.randomInt(10) || (supply.held.has(173) && !r.randomInt(3))) {
            type = 3;
            if (!r.randomInt(4) && unlocked(33)) type = 8;
            if (!r.randomInt(20) && unlocked(391)) type = 11;
            if (!r.randomInt(20)) type = 6;
            r.next();
        }
        if (!r.randomInt(160) && unlocked(224)) type = 7;
        return type;
    }

    function subtype(variant, r, supply) {
        const { unlocked, hard } = supply.settings;
        if (variant === 10) return heart(r, supply);
        if (variant === 20) {
            let coin = r.randomInt(20) ? 1 : 2;
            if (coin === 1 && !r.randomInt(100) && unlocked(240)) coin = 6;
            if (!r.randomInt(100)) coin = 3;
            if (coin === 1 && !r.randomInt(100) && unlocked(242)) coin = 5;
            if (!r.randomInt(200) && unlocked(613)) coin = 7;
            return coin;
        }
        if (variant === 30) {
            const key = step(r.next(), spawn.ENTITY_SHIFT) % 51;
            if (key === 49) return 2;
            return key === 50 && unlocked(333) ? 4 : 1;
        }
        if (variant === 40) {
            let bomb = r.randomInt(7) ? 1 : 2;
            if (!r.randomInt(100) && unlocked(226)) bomb = 4;
            if (!r.randomInt(50)) bomb = bomb === 4 ? 6 : 5;
            if (!r.randomInt(10)) bomb = bomb === 4 ? 6 : 3;
            return bomb;
        }
        if (variant === 90) {
            const small = r.randomInt(3) && unlocked(33);
            const hardSmall = r.randomInt(2) && hard;
            if (!r.randomInt(100)) return 3;
            if (!r.randomInt(120) && unlocked(615)) return 4;
            return small || hardSmall ? 2 : 1;
        }
        return 0;
    }

    function chestVariant(variant, r, unlocked) {
        if (variant === 50) {
            if (!r.randomInt(40)) return 54;
            if (!r.randomInt(20)) return 360;
            if (!r.randomInt(50)) return 51;
            if (!r.randomInt(80)) return 52;
            if (!r.randomInt(100)) return 69;
            if (!r.randomInt(80) && unlocked(609)) return 56;
            if (!r.randomInt(40) && unlocked(611)) return 58;
        }
        if (!r.randomInt(1600)) return 53;
        if (variant === 60 && !r.randomInt(120) && unlocked(601)) return 57;
        return variant;
    }

    function pickup(point, context, depth = 0) {
        const { supply, pools } = context;
        const { initSeed } = point;
        const r = new IsaacRNG(initSeed, spawn.ENTITY_SHIFT);
        let { variant, subtype: type = 0 } = point;
        if (!variant) {
            variant = randomVariant(r, type);
            type = 0;
        }
        if (!type && (variant === 50 || variant === 60)) {
            variant = chestVariant(variant, r, supply.settings.unlocked);
        }
        if (!type) type = subtype(variant, r, supply);
        const p = { variant, subtype: type, initSeed, itemSeed: r.next(), x: point.x, y: point.y };
        // Humbling Bundle rolls per pickup. BOGO Bombs always doubles single bombs.
        if ((supply.held.has(203) && !(initSeed & 0x8000)) || (variant === 40 && supply.held.has(250))) {
            if (variant === 10 && (type === 1 || type === 9)) p.subtype = 5;
            if (variant === 20 && type === 1) p.subtype = 4;
            if (variant === 30 && type === 1) p.subtype = 3;
            if (variant === 40 && type === 1) p.subtype = 2;
        }
        if (variant === 100) p.item = type || pools.seededCollectible(p.itemSeed, context.room);
        if (variant === 70 || variant === 300 || variant === 350) layouts.resolveSupply(p, supply, true);
        if ((variant === 60 || variant === 50) && depth < 8) {
            p.contents = chestContents(p, context, depth);
        }
        return p;
    }

    // Both chest tables draw a weighted outcome using a child RNG. Its
    // selection does not advance the parent's stream of pickup InitSeeds.
    function chestContents(chest, context, depth) {
        const { supply, pools, floor } = context;
        const r = new IsaacRNG(chest.initSeed, DROP_SHIFT);
        const golden = chest.variant === 60;
        const weighted = () => step(r.next(), spawn.ENTITY_SHIFT) % 100;
        const result = [];
        function add(variant) {
            result.push(pickup({ variant, initSeed: r.next() }, context, depth + 1));
        }
        if (!floor.greed && floor.stage === 11) {
            r.next();
            return [{ variant: 100, item: pools.getCollectible(POOL.TREASURE, r.next()) }];
        }
        const roll = weighted();
        if (roll < 10) add(350);
        else if (roll === 10) add(50);
        else if (roll === 11) add(60);
        else if (roll < 22) add(golden ? 300 : 70);
        else if (golden && roll < 42) {
            r.next();
            const item = pools.getCollectible(POOL.GOLDEN_CHEST, r.next(), 0, 0, POOL.TREASURE);
            result.push({ variant: 100, item });
        } else {
            let count = Math.max(2, r.randomInt(golden ? 7 : 4));
            r.next();
            if (supply.held.has(199)) count *= 2;
            for (let i = 0; i < count; i++) {
                const draw = weighted();
                if (draw < 35) {
                    const coins = 1 + r.randomInt(3);
                    for (let j = 0; j < coins; j++) add(20);
                } else if (draw < 55) add(10);
                else if (draw < 70) add(30);
                else add(40);
            }
        }
        return result;
    }

    function entryLoot(points, context) {
        return points.filter(p => p.slot == null && !p.item && [0, 50, 60, 70, 300, 350].includes(p.variant))
            .map(p => p.name ? p : pickup(p, context))
            .filter(p => p.name || p.item || p.contents || (p.variant >= 50 && p.variant <= 58) || p.variant === 360);
    }

    // Some rooms have hazards that look like enemies but never lock the
    // doors. Mixed entries use the same weighted spawn roll as the layout.
    function hasFight(room, data) {
        const { stage, row } = room.greedLayout || room.optionsLayout || room;
        if (row < 0 || room.type === RT.DUNGEON) return false;
        const mixed = data?.mixedFight?.[stage]?.[row];
        if (mixed) {
            const seeds = spawn.spawnSeeds(room.seeds.spawn, Math.max(...mixed.map(([index]) => index)) + 1);
            return mixed.some(([index, choices]) => {
                const entries = choices.map(([fight, weight]) => [fight, 0, 0, weight]);
                return spawn.pickEntry(entries, rng.unitFromState(seeds[index]))[0];
            });
        }
        const peaceful = data?.noFight?.[stage];
        return peaceful ? !peaceful.includes(row) : room.contents.enemies.length > 0;
    }

    function floorLoot(floor, order, pools, supply, kit, data) {
        // Keep hypothetical chest pedestals out of the run's item pools. Each
        // room shares a blacklist across all the chests opened inside it.
        const scratch = pools.clone();
        const pills = pillTable(supply);
        const rows = [];
        function add(room, source, pickups) {
            if (pickups.length || source === 'Clear') rows.push({ room: room?.id, source, pickups });
        }
        if (floor.n === 1 && [9, 30].includes(supply.settings.character) && kit?.pill) {
            const subtype = kit.pill.color | (kit.pill.horse ? eden.HORSE_PILL_FLAG : 0);
            add(null, 'Starting pill', [{ variant: 70, subtype }]);
        }
        if (floor.n === 1 && supply.settings.character === 8) {
            const subtype = eden.getPill(kit.initSeed, supply.context);
            add(null, 'Starting pill', [{ variant: 70, subtype }]);
        }
        if (floor.n === 1 && supply.settings.character === 1 && supply.settings.unlocked(332)) {
            add(null, 'Starting pill', [{ name: 'Full Health' }]);
        }
        for (const room of order) {
            const group = floor.items.find(g => g.room === room.id);
            if (!room.contents || !room.seeds || room.skipped || group?.unentered) continue;
            scratch.resetRoomBlacklist();
            const context = { floor, room, pools: scratch, supply };
            add(room, 'On entry', entryLoot(room.contents.pickups, context));
            for (const p of group?.bought || []) {
                const crackJacks = p.item === 354 && root.TSA.inventory.canTake(supply.settings.character, pools.data.items, p.item);
                if (p.variant === 350 || crackJacks) supply.trinkets.draw();
            }
            for (const p of group?.stock || group?.pickups || []) {
                if (p.slot == null || ![70, 350].includes(p.variant)) continue;
                // The shop already resolved this slot, including refills.
                // Only advance the independent stream for later loose loot.
                if (p.variant === 350) supply.trinkets.draw();
                add(room, 'Slot ' + (p.slot + 1), [p]);
            }
            if (room.type === RT.BOSS) {
                for (const reward of floor.rewards || []) {
                    if (reward.room !== room.id) continue;
                    const options = [reward, ...(reward.options || [])];
                    add(room, options.length > 1 ? 'Choose one' : 'Clear', options);
                    const extra = reward.extra;
                    if (extra?.item) add(room, 'Bonus', [extra]);
                    if (extra?.trinket) add(room, 'Bonus', [{ name: supply.names.trinkets[extra.trinket] }]);
                }
            } else if (!floor.greed && hasFight(room, data)) {
                add(room, 'Clear', clearRewards(room.seeds.award, context));
            }
        }
        for (const wave of floor.waves || []) {
            const context = { floor, room: { type: RT.DEFAULT }, pools: scratch, supply };
            add(null, 'Wave ' + wave.number, entryLoot(wave.contents.pickups, context));
        }
        if (floor.deals?.possible) {
            for (const which of ['devil', 'angel']) {
                const deal = floor.deals[which];
                if (deal.krampus?.active || (floor.deals.visit && floor.deals.visit !== which)) continue;
                const contents = layouts.resolve(supply.names, deal, deal.seeds.spawn, supply.settings);
                const branch = floor.deals.visit ? supply : layouts.forkSupplies(supply);
                scratch.resetRoomBlacklist();
                const context = { floor, room: deal, pools: scratch, supply: branch };
                add(null, which === 'devil' ? 'Devil Room' : 'Angel Room', entryLoot(contents.pickups, context));
            }
        }
        return { pills, rows };
    }

    root.TSA.awards = { pickup, clearRewards, floorLoot };
    if (typeof module !== 'undefined') module.exports = root.TSA.awards;
})(typeof self !== 'undefined' ? self : globalThis);
