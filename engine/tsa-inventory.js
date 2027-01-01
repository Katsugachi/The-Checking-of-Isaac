/* Run inventory. Entries retain their original pools and acquisition order for D4. */
(function (root) {
    'use strict';

    const { items, rng } = root.TSA;
    const { IC, KIND, POOL } = items;
    const TAINTED_ISAAC = 21;
    const BIRTHRIGHT = 619;
    const BACKPACK = 534;
    const GLITCHED_CROWN = 689;

    function cycles(character, owns) {
        const double = character === TAINTED_ISAAC || (character === 0 && owns(BIRTHRIGHT));
        return (double ? 2 : 1) * (owns(GLITCHED_CROWN) ? 5 : 1) - 1;
    }

    function limit(character, owns) {
        return character === TAINTED_ISAAC ? (owns(BIRTHRIGHT) ? 12 : 8) : Infinity;
    }

    function quest(config, id) {
        return !!(config[id]?.[IC.TAGS_HI] & 1);
    }

    // Tainted Cain breaks ordinary pedestals into ingredients but keeps quest items.
    function canTake(character, config, id) {
        return character !== 23 || quest(config, id);
    }

    function passive(config, id) {
        const row = config[id];
        return row && row[IC.KIND] !== KIND.ACTIVE && !quest(config, id);
    }

    function occupiesSlot(config, id) {
        return id !== BIRTHRIGHT && passive(config, id);
    }

    class Inventory {
        constructor(seed, character, config) {
            this.character = character;
            this.config = config;
            this.entries = [];
            this.held = new Set();
            // Player Init's first bank seeds the collectible RNGs in ID order.
            const bank = new rng.IsaacRNG(rng.step(rng.stageSeeds(seed).playerInit, 5), 6);
            bank.skip(284);
            this.d4 = new rng.IsaacRNG(bank.next(), 35);
        }

        clone() {
            return Object.assign(Object.create(Inventory.prototype), this, {
                entries: this.entries.slice(), held: new Set(this.held), d4: this.d4.clone(),
            });
        }

        get capacity() {
            return limit(this.character, id => this.held.has(id));
        }

        get slots() {
            return this.entries.filter(p => occupiesSlot(this.config, p.item));
        }

        take(p, replace, innate = false) {
            if (!p.item) return;
            let dropped;
            const active = id => this.config[id]?.[IC.KIND] === KIND.ACTIVE;
            if (occupiesSlot(this.config, p.item) && this.slots.length >= this.capacity) {
                const slots = this.slots;
                dropped = slots.find(x => x.item === replace) || slots[0];
            } else if (!innate && active(p.item)) {
                const actives = this.entries.filter(x => !x.innate && active(x.item));
                if (actives.length >= (this.held.has(BACKPACK) ? 2 : 1)) dropped = actives[0];
            }
            if (dropped) {
                this.entries.splice(this.entries.indexOf(dropped), 1);
                if (!this.entries.some(x => x.item === dropped.item)) this.held.delete(dropped.item);
            }
            const pool = p.pool >= 0 ? p.pool : POOL.TREASURE;
            this.entries.push({ item: p.item, pool, innate });
            this.held.add(p.item);
            return dropped?.item;
        }

        snapshot() {
            return { entries: this.entries.slice(), capacity: this.capacity, slots: this.slots.map(p => p.item) };
        }

        reroll(pools) {
            const eligible = this.entries.filter(p => !p.innate && passive(this.config, p.item));
            pools.resetRoomBlacklist();
            for (const p of eligible) pools.resetCollectible(p.item);
            const changes = [];
            for (const p of eligible) {
                let item = 0;
                for (let i = 0; i < 10 && !item; i++) {
                    item = pools.getCollectible(p.pool, this.d4.next(), items.FLAG.NO_ACTIVES | items.FLAG.NO_SUBSTITUTES,
                        0, POOL.TREASURE);
                    if (this.character === 30 && item === BIRTHRIGHT) item = 0;
                }
                item ||= 25;
                changes.push({ from: p.item, item, pool: p.pool });
                this.entries[this.entries.indexOf(p)] = { ...p, item };
            }
            this.held.clear();
            for (const p of this.entries) this.held.add(p.item);
            while (this.slots.length > this.capacity) {
                const p = this.slots[0];
                this.entries.splice(this.entries.indexOf(p), 1);
                if (!this.entries.some(x => x.item === p.item)) this.held.delete(p.item);
            }
            return changes;
        }
    }

    // The source identifies a physical pedestal. A choice group also links
    // separate pedestals that vanish when one of them is taken.
    function offers(floor) {
        const list = [];
        function add(source, type, room, pickups, exclusive, available = true) {
            pickups.forEach((p, i) => {
                if (!p.item) return;
                const key = source + ':' + i;
                list.push({ key, group: exclusive ? source : key, source, type, room, p, available });
            });
        }
        for (const g of floor.items) {
            if (g.unentered || g.skipped || g.encounter) continue;
            add('room' + g.room, g.type, g.room, g.stock || g.pickups, g.choice, !g.stock);
        }
        for (const reward of floor.rewards || []) {
            add('boss' + reward.room, 5, reward.room, [reward, ...(reward.options || [])], true);
        }
        for (const which of ['devil', 'angel']) {
            const deal = floor.deals?.[which];
            if (deal?.pickups && floor.deals.possible) {
                const available = floor.deals.visit ? floor.deals.visit === which : !floor.greed;
                add(which, deal.type, null, deal.pickups, which === 'angel', available);
            }
        }
        return list;
    }

    function plan(floor, bag, pools, actions, reroll) {
        const list = offers(floor);
        const chosen = new Set();
        const taken = [];
        const rolls = [];
        const shop = bag.snapshot();
        for (const action of actions) {
            if (action.d4) {
                rolls.push(...bag.reroll(pools));
                pools.ctx.sacredOrb = bag.held.has(691);
                continue;
            }
            const offer = list.find(o => o.key === action.key && o.available);
            if (!offer || chosen.has(offer.group)) continue;
            const { p, source, type } = offer;
            const face = [p.item, ...(p.cycle || [])][action.face || 0];
            if (!face || face !== action.item) continue;
            const room = floor.rooms.find(r => r.id === offer.room) || { type };
            const context = { ...room, greedSecondTreasure: floor.greed && type === 4 && room.index === 98 };
            if (action.spin || action.d6) {
                // Apply the die to every remaining pedestal in the room.
                const targets = list.filter(o => o.source === source && !chosen.has(o.group) && o.p.item);
                const states = targets.map(o => reroll.pedestalFrom({
                    ...o.p, initSeed: o.p.initSeed ?? o.p.itemSeed, item: o === offer ? face : o.p.item,
                }));
                const results = reroll.useDie(pools, states, context, action.d6 ? reroll.DIE.D6 : reroll.DIE.SPINDOWN,
                    { cycles: cycles(bag.character, id => bag.held.has(id)) });
                targets.forEach((o, i) => {
                    const state = states[i];
                    Object.assign(o.p, { item: state.item, initSeed: state.initSeed, cycle: state.cycle, gone: state.gone,
                        price: state.price });
                    if (results[i]?.pool >= 0) o.p.pool = results[i].pool;
                });
                continue;
            }
            if (!canTake(bag.character, bag.config, face)) continue;
            const pool = action.face ? pools.poolForRoom(context, p.initSeed || p.itemSeed) : p.pool;
            const dropped = bag.take({ item: face, pool }, action.replace);
            pools.ctx.sacredOrb = bag.held.has(691);
            pools.removeCollectible(face);
            chosen.add(offer.group);
            taken.push({ item: face, dropped, source });
        }
        // D6 forecasts are computed on demand from the pools as they stand now.
        const snapshot = pools.clone();
        const held = cycles(bag.character, id => bag.held.has(id));
        for (const offer of list) {
            const room = floor.rooms.find(r => r.id === offer.room) || { type: offer.type };
            offer.d6 = (face, n = 5) => {
                const targets = list.filter(o => o.source === offer.source && !chosen.has(o.group) && o.p.item);
                const records = targets.map(o => ({
                    ...o.p, initSeed: o.p.initSeed ?? o.p.itemSeed,
                    item: o === offer ? [o.p.item, ...(o.p.cycle || [])][face] : o.p.item,
                }));
                // Entering an unvisited deal room removes its offers from the pools first.
                let from = snapshot;
                const deal = (offer.source === 'devil' || offer.source === 'angel') && !floor.deals.visit
                    && floor.deals[offer.source];
                if (deal) {
                    from = snapshot.clone();
                    root.TSA.deals.dealPickups(from, deal.config, deal.seeds, { cycles: held });
                }
                const { chains } = reroll.rerollChains(from, records, room, n, { die: reroll.DIE.D6, cycles: held });
                return (chains[targets.indexOf(offer)] || []).map(step => step.item);
            };
            if (chosen.has(offer.group)) offer.available = false;
            offer.faces = [offer.p.item, ...(offer.p.cycle || [])].filter(Boolean).map((item, face) => ({
                item, face, spins: reroll.spindownChain(item, 5, pools),
            }));
        }
        const preview = bag.entries.some(p => !p.innate && passive(bag.config, p.item))
            ? bag.clone().reroll(pools.clone()) : [];
        const drops = [];
        for (const room of floor.rooms) {
            if (room.skipped || floor.items.some(g => g.room === room.id && g.unentered)) continue;
            for (const pickup of room.contents?.pickups || []) {
                const roll = reroll.d20(pickup);
                if (roll) drops.push({ room, pickup, x: pickup.x, y: pickup.y, variant: roll.variant });
            }
        }
        floor.plan = { offers: list, taken, rolls, preview, drops, shop, ...bag.snapshot() };
    }

    root.TSA.inventory = { Inventory, cycles, limit, passive, occupiesSlot, canTake, plan };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.TSA.inventory;
})(globalThis);
