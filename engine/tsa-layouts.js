/* J460 room entries, indexed by the same stage and row as RoomConfig. */
(function (root) {
    'use strict';

    const { rng, spawn, eden } = root.TSA;
    const { VARIANT } = spawn;
    const machineUnlocks = { 15: 608, 16: 607, 17: 616, 18: 614 }; // Hell Game, crane, confessional, rotten beggar

    // Static terrain is grouped by type, with positions stored at a fixed stride of 26.
    // Dynamic rows keep the original spawn ordinal, including gaps for all omitted entries.
    function entries(data, stage, row) {
        const [points = [], terrain = {}] = data[stage]?.[row] || [];
        const spawns = points.map(([index, x, y, type, variant, subtype]) => {
            const options = Array.isArray(type) ? type : [[type, variant, subtype, 1]];
            return [index, x, y, options];
        });
        return { spawns, terrain };
    }

    // Entity replacements on saves without Everything Is Terrible (33) or
    // The Gate Is Open (348). J460 checks these before spawning.
    function enemyType(type, variant, settings) {
        if (type === 61 && variant === 5 && !settings.unlocked(33)) return [13, 0];
        if (!settings.unlocked(348)) {
            switch (type) {
                case 231: return [231, 0];
                case 300: return [27, 0];
                case 301: return [32, 0];
                case 302: return [settings.hard ? 257 : 208, 0];
                case 303: return settings.hard ? [250, 0] : [29, 1];
                case 304: return [settings.hard ? 242 : 240, 0];
                case 305: return [29, 0];
            }
        }
        return [type, variant];
    }

    function resolve(data, layout, seed, settings, shift = spawn.SPAWN_SHIFT) {
        const { spawns, terrain } = entries(data, layout.stage, layout.row);
        const random = new rng.IsaacRNG(seed, shift);
        const enemies = [];
        const obstacles = [];
        const pickups = [];
        for (const [type, cells] of Object.entries(terrain)) {
            for (const cell of cells) obstacles.push({ type: +type, x: cell % 26, y: Math.floor(cell / 26) });
        }
        let next = 0;
        for (const [index, x, y, options] of spawns) {
            random.skip(index - next);
            next = index + 1;
            const [type, variant, subtype] = spawn.pickEntry(options, random.randomFloat());
            const point = { x, y, type, variant, subtype, spawn: index };
            if (type === 6) {
                // Roll even discarded slots to preserve subsequent spawn seeds. Revive is co-op only.
                const unlock = machineUnlocks[variant];
                if (variant === 19 || (unlock && !settings.unlocked(unlock))) continue;
                // Both Greed modes replace blood donation machines with devil beggars.
                if (variant === 2 && settings.greed) point.variant = 5;
            }
            if (type === 5) {
                point.initSeed = rng.step(random.seed, spawn.ENTITY_SHIFT);
                point.itemSeed = rng.step(point.initSeed, spawn.ENTITY_SHIFT);
                pickups.push(point);
            } else if (type === 6 || type === 17 || type === 33 || (type >= 999 && type < 65535)) {
                obstacles.push(point);
            } else if (type >= 10 && type < 969) {
                // 969 and 970 are room events and environment controls.
                [point.type, point.variant] = enemyType(type, variant, settings);
                const label = data.names[point.type + '.' + point.variant];
                point.name = !label || label === String(point.type) ? 'Entity ' + point.type : label;
                enemies.push(point);
            }
        }
        return { enemies, obstacles, pickups };
    }

    // ItemPool::Init shuffles colours and available effects separately, then removes
    // the first matching class for each colour. Unconstrained slots draw at random.
    function pillEffects(seed, data, context) {
        const random = new rng.IsaacRNG(eden.itemPoolSeed(seed), 3);
        random.skip(1 + 2 * data.items.pools.length);
        const colours = spawn.shuffleWith(random, Array.from({ length: 13 }, (_, i) => i + 1));
        const pills = data.layouts.pills;
        const available = pills.map((_, i) => i).filter(i => {
            const [, , achievement, greed] = pills[i];
            return (!context.greed || greed) && (achievement < 1 || context.isUnlocked(achievement));
        });
        spawn.shuffleWith(random, available);
        const classes = [3, 3, 3, 3, 2, 1, 0, -1, -1, 3, 2, 1, -1];
        const effects = [];
        colours.forEach((colour, i) => {
            let at = available.findIndex(id => Number(pills[id][1][0]) === classes[i]);
            if (at < 0) at = random.randomInt(available.length);
            effects[colour] = available.splice(at, 1)[0];
        });
        return effects;
    }

    function supplies(seed, data, settings, kit) {
        const context = eden.createContext({ data: data.eden, unlocked: settings.unlocked, greed: settings.greed });
        const effects = pillEffects(seed, data, context);
        const trinkets = new eden.TrinketPool(seed, context);
        if (settings.character === 9 || settings.character === 30) {
            // Eden may consume the first trinket before entering the first room.
            if (kit?.trinket) trinkets.draw();
        }
        return { context, settings, effects, trinkets, names: data.layouts, held: new Set(settings.held) };
    }

    function forkSupplies(source) {
        const pool = source.trinkets;
        const trinkets = Object.assign(Object.create(eden.TrinketPool.prototype), pool, {
            rng: pool.rng.clone(), left: pool.left.slice(),
        });
        const inventory = source.inventory?.clone();
        return { ...source, trinkets, inventory, held: inventory?.held || new Set(source.held) };
    }

    function resolveSupply(p, supply, loose = false) {
        const { context, effects, trinkets, names } = supply;
        // Loose pickups convert before their first subtype draw. Shop slots
        // have already consumed the original draw when converting stock.
        const starterDeck = supply.held.has(251);
        const littleBaggy = supply.held.has(252);
        const convert = p.itemSeed && starterDeck !== littleBaggy;
        if (convert && p.variant === VARIANT.PILL && starterDeck) {
            p.variant = VARIANT.CARD;
            p.subtype = eden.getCard(loose ? p.itemSeed : rng.step(p.itemSeed, spawn.ENTITY_SHIFT), context,
                { special: 25, rune: 10, suit: 10, nonCards: true });
        } else if (convert && p.variant === VARIANT.CARD && littleBaggy &&
            ![eden.CARD_TYPE.RUNE, eden.CARD_TYPE.OBJECT].includes(context.cards.get(p.subtype)?.type)) {
            p.variant = VARIANT.PILL;
            p.subtype = eden.getPill(loose ? p.itemSeed : rng.step(p.itemSeed, spawn.ENTITY_SHIFT), context);
        }
        switch (p.variant) {
            case VARIANT.PILL: {
                p.subtype ||= eden.getPill(p.itemSeed, context);
                const pill = eden.describePill(p.subtype);
                p.name = (pill.horse ? 'Horse pill' : 'Pill') + ' · ' + pill.name;
                p.effect = effects[pill.color];
                break;
            }
            case VARIANT.CARD:
                p.subtype ||= eden.getCard(p.itemSeed, context, { special: 25, rune: loose ? 10 : 0, suit: 10, nonCards: true });
                p.name = names.cards[p.subtype];
                break;
            case VARIANT.TRINKET:
                p.subtype ||= trinkets.draw();
                p.name = (p.subtype & 0x8000 ? 'Golden ' : '') + names.trinkets[p.subtype & 0x7fff];
                break;
        }
        if (p.name) delete p.note;
    }

    function populate(floor, data, supply) {
        for (const room of floor.rooms) {
            if (!room.seeds) continue;
            const layout = room.greedLayout || room.optionsLayout || room;
            const contents = resolve(data, layout, room.seeds.spawn, supply.settings);
            const stock = floor.items.find(group => group.room === room.id);
            const local = stock?.unentered || room.skipped ? forkSupplies(supply) : supply;
            for (const [i, point] of contents.pickups.entries()) {
                const p = stock?.pickups.find(item => item.spawn === point.spawn);
                if (p) contents.pickups[i] = p;
                if (p?.slot != null || point.subtype > 0 || point.variant === VARIANT.PILL) {
                    resolveSupply(p || point, local, p?.slot == null);
                }
            }
            room.contents = contents;
        }
    }

    root.TSA.layouts = { entries, resolve, supplies, forkSupplies, resolveSupply, populate };
})(typeof self !== 'undefined' ? self : globalThis);
