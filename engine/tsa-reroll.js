/* Isaac Seed Analyser – what an item pedestal turns into when it is rerolled (TSA.reroll): The D6, Eternal D6, the D6
 * part of D100, and Spindown Dice; from TSA.items (pool state) and TSA.spawn's pedestals. isaac-ng.exe v1.9.7.17,
 * notes: extract/notes/reroll.md. Loads as a classic script (window.TSA.reroll), in a Web Worker and in Node. */
(function (root) {
    'use strict';

    /* ------------------------------------------------- Constants -------------------------------------------------- */

    const T = root.TSA || {};
    const rng = T.rng || require('./tsa-rng.js');
    const items = T.items || require('./tsa-items.js');
    const spawn = T.spawn || require('./tsa-spawn.js');
    const { IsaacRNG, step, f32 } = rng;
    const { POOL, RT, IC, NO_POOL } = items;
    const { SLOT } = spawn;

    // dice
    const DIE = { D6: 105, D20: 166, D4: 284, ETERNAL_D6: 609, D100: 283, SPINDOWN: 723 };

    // RNG shift indices
    const MORPH_SEED_SHIFT = 7;              // (1, 21, 20) Morph without keepSeed: InitSeed → next InitSeed
    const PICKUP_SHIFT = 35;                 // (5, 9, 7) EntityPickup::Init's own generator (item seed, shop seeds)
    const ETERNAL_DELETE_SHIFT = 44;         // (5, 27, 25) Eternal D6: RNG(DropSeed, 44)

    // numbers from the binary
    const ETERNAL_DELETE_CHANCE = f32(0.25); // 0xbaa1d4: deleted when 0.25 >= RandomFloat
    const COLLECTIBLE = 100;
    const EMPTY = 0;
    const DADS_NOTE = 668;                   // CanReroll: never rerolled
    const BUTTER_BEAN = 294;                 // Init may turn it into Wait What? (RNG we do not have) – reported
    const ITEM_FLAG_HIDDEN = 1;              // ItemConfig +0xb3
    const TAG_NO_GREED = 1 << 17;
    const TAG_NO_CHALLENGE = 1 << 28;
    const TAG_NO_DAILY = 1 << 29;
    const TAG_HI_DEVIL_SACRIFICE = 1 << 1;   // "devilsacrifice" (tag bit 33)

    // shop slot kinds that hold a collectible (Room::GetShopItem resolver 00814a50) → fixed pool (8 = room pool)
    const SLOT_POOL = {
        [SLOT.BOSS_POOL]: [POOL.BOSS, POOL.GREED_BOSS], [SLOT.TREASURE_POOL]: [POOL.TREASURE, POOL.GREED_TREASURE],
        [SLOT.DEVIL_POOL]: [POOL.DEVIL, POOL.GREED_DEVIL], [SLOT.ANGEL_POOL]: [POOL.ANGEL, POOL.GREED_ANGEL],
        [SLOT.SECRET_POOL]: [POOL.SECRET, POOL.GREED_SECRET], [SLOT.SHOP_POOL]: [POOL.SHOP, POOL.GREED_SHOP],
        [SLOT.BABY_SHOP_POOL]: [POOL.BABY_SHOP, POOL.BABY_SHOP],
    };

    /* ------------------------------------------------- Pedestals -------------------------------------------------- */
    // a pedestal is a TSA.spawn.roomPickups record ({ item, initSeed, pool, price, slot, slotKind, sale }) or one of a
    // boss reward's pedestals (bossPedestals); a room is the same room record/object TSA.spawn got

    /* the room as TSA.items / TSA.spawn.shopPrice want it (a tsa-items-data record or an object) */
    function normRoom(room) {
        if (room.t !== undefined) {
            return { type: room.t, variant: room.v, subtype: room.st, stage: room.stage, bossId: room.bossId ?? (room.b || 0),
                devilTreasure: !!room.devilTreasure, greedSecondTreasure: !!room.greedSecondTreasure };
        }
        return Object.assign({ bossId: 0 }, room);
    }

    /* Morph's seed step (keepSeed = false): InitSeed' = step(InitSeed, 7) */
    function morphSeed(initSeed) {
        return step(initSeed >>> 0, MORPH_SEED_SHIFT);
    }

    /* Eternal D6: true when this pedestal (current InitSeed) is deleted instead of rerolled */
    function eternalDeletes(initSeed) {
        const f = new IsaacRNG(initSeed >>> 0, ETERNAL_DELETE_SHIFT).randomFloat();
        return ETERNAL_DELETE_CHANCE >= f;
    }

    /* EntityPickup::CanReroll for a pedestal outside challenges (Knife Pieces, Polaroid, Negative are fixed only in
     * challenges whose goal they are – not modelled) */
    function canReroll(item) {
        return item !== EMPTY && item !== DADS_NOTE;
    }

    /* a TSA.spawn record / boss reward entry → the mutable pedestal state the dice work on */
    function pedestalFrom(rec) {
        return {
            item: rec.item, initSeed: rec.initSeed >>> 0, pool: rec.pool ?? NO_POOL, price: rec.price || 0,
            slot: rec.slot ?? -1, slotKind: rec.slotKind ?? -1, sale: !!rec.sale, cycle: (rec.cycle || []).slice(),
            vanishing: !!rec.vanishing,
        };
    }

    /* the pedestals a TSA.spawn.bossReward result leaves (main item, There's Options item); itemSeed there is the
     * pedestal's InitSeed */
    function bossPedestals(reward) {
        const out = [{ item: reward.item, initSeed: reward.itemSeed, pool: reward.pool, cycle: reward.cycle }];
        for (const o of reward.options || []) out.push({ item: o.item, initSeed: o.itemSeed, pool: o.pool, cycle: o.cycle });
        return out.map(pedestalFrom);
    }

    /* ------------------------------------------- Morph (D6, Eternal D6) ------------------------------------------- */

    function tagsHi(pools, id) {
        const ic = pools.config(id);
        return ic ? ic[IC.TAGS_HI] >>> 0 : 0;
    }

    /* ItemConfig::GetTaggedItems(devilsacrifice), in id order (cached per item table) */
    const taggedCache = new WeakMap();
    function devilSacrificeList(pools) {
        let list = taggedCache.get(pools.items);
        if (!list) {
            list = Object.keys(pools.items).map(Number).sort((a, b) => a - b)
                .filter(id => tagsHi(pools, id) & TAG_HI_DEVIL_SACRIFICE);
            taggedCache.set(pools.items, list);
        }
        return list;
    }

    /* Morph's devil-sacrifice rule: a free pedestal from the devil pool holding a devilsacrifice item keeps one when
     * the new subtype is not one: RNG(seed', 35), list[next % n] until it is another item and no cycle item */
    function devilSacrificeSwap(pools, ped, newSubtype, seed) {
        if (ped.pool !== POOL.DEVIL || ped.price !== 0) return 0;
        if (!(tagsHi(pools, ped.item) & TAG_HI_DEVIL_SACRIFICE)) return 0;
        if (newSubtype && pools.config(newSubtype) && (tagsHi(pools, newSubtype) & TAG_HI_DEVIL_SACRIFICE)) return 0;
        const list = devilSacrificeList(pools);
        if (list.length < 1 || list.every(id => id === ped.item || ped.cycle.includes(id))) return 0;
        const r = new IsaacRNG(seed, PICKUP_SHIFT);
        for (;;) {
            const id = list[r.next() % list.length];
            if (id !== ped.item && !ped.cycle.includes(id)) return id;
        }
    }

    /* the collectible a shop slot kind gives for a seed (00814a50); null for kinds that are no collectible */
    function shopSlotItem(pools, room, kind, seed, ctx) {
        const isShop = room.type === RT.SHOP || room.type === RT.BLACK_MARKET;
        if (ctx.adoptionPapers && isShop && (kind === SLOT.ROOM_POOL || kind === SLOT.SHOP_POOL)) kind = SLOT.BABY_SHOP_POOL;
        const info = {};
        if (kind === SLOT.ROOM_POOL) {
            const item = pools.seededCollectible(seed, room, false, info);
            return { item, pool: info.pool, source: info.source };
        }
        const pair = SLOT_POOL[kind];
        if (!pair) return null;
        const pool = pair[pools.ctx.greed ? 1 : 0];
        const item = pools.getCollectible(pool, seed, 0, 0, POOL.TREASURE, info);
        return { item, pool, source: info.source };
    }

    /* EntityPickup::Init's tail after a Morph: Tainted Isaac / Glitched Crown cycle items from the new seed */
    function regrowCycles(pools, room, ped, ctx) {
        ped.cycle = ctx.cycles ? spawn.cycleItems(pools, room, ped.initSeed, ped.item, ctx.cycles) : [];
    }

    /* One D6-style reroll of one pedestal: EntityPickup::Morph(5, 100, 0, keepPrice, keepSeed = false) (006e30a0), then
     * EntityPickup::Init (006e02f0) again with the new seed:
     *   free pedestal   → Room::GetSeededCollectible(step(InitSeed', 35)) – the CURRENT room's pool, normal weight
     *                     decrease/removal; the old item does not go back into the pool;
     *   shop/devil deal → r = RNG(InitSeed', 35): the shop slot resolver (00814a50) for the pedestal's ShopItemId with
     *                     r.Next(), price recomputed (008151e0 / 00816250), new InitSeed = r.Next();
     *   free devil-pool pedestal with a "devilsacrifice" item → another devilsacrifice item (devilSacrificeSwap);
     *   cycle items (Tainted Isaac / Glitched Crown) grow again from the new seed.
     * Mutates pools and ped. */
    function morphReroll(pools, room, ped, ctx) {
        const seed = morphSeed(ped.initSeed);
        const out = { item: 0, seed, itemSeed: null, pool: NO_POOL, source: 'pool' };
        if (ped.price !== 0) {
            // keepPrice with a price and subtype 0: the shop slot path
            const r = new IsaacRNG(seed, PICKUP_SHIFT);
            let got = null;
            if (ped.slot >= 0) {
                out.itemSeed = r.next();
                // a hand-made pedestal without its slot kind: assume the room pool (kind 8, devil deals and shops)
                const kind = ped.slotKind >= 0 ? ped.slotKind : SLOT.ROOM_POOL;
                got = shopSlotItem(pools, room, kind, out.itemSeed, ctx);
            } else {
                r.next();
            }
            out.seed = r.next();
            if (ped.slot >= 0 && !got) {
                // a slot kind that holds no collectible (only after a ShopReshuffle): the pedestal turns into it
                ped.initSeed = out.seed;
                return emptied(ped, Object.assign(out, { source: 'slotPickup', slotKind: ped.slotKind }));
            }
            if (!got) {
                // priced without a shop slot (ShopItemId -1, e.g. Tainted Keeper): Init draws from the room pool
                out.itemSeed = step(out.seed, PICKUP_SHIFT);
                const info = {};
                got = { item: pools.seededCollectible(out.itemSeed, room, false, info), pool: info.pool, source: info.source };
            }
            out.item = got.item;
            out.pool = got.pool;
            out.source = got.source;
            const sale = ped.sale ? ped.slot : -1;
            out.price = spawn.shopPrice(pools, room, { variant: COLLECTIBLE, subtype: out.item }, ped.slot, sale, ctx);
            ped.price = out.price;
        } else {
            const swap = devilSacrificeSwap(pools, ped, 0, seed);
            if (swap) {
                out.item = swap;
                out.source = 'devilSacrifice';
            } else {
                out.itemSeed = step(seed, PICKUP_SHIFT);
                const info = {};
                out.item = pools.seededCollectible(out.itemSeed, room, false, info);
                out.pool = info.pool;
                out.source = info.source;
            }
            out.price = 0;
        }
        if (out.item === BUTTER_BEAN) out.note = 'Butter Bean may become Wait What? (1 in 20, other RNG)';
        ped.item = out.item;
        ped.initSeed = out.seed;
        regrowCycles(pools, room, ped, ctx);
        if (ped.cycle.length) out.cycle = ped.cycle.slice();
        return out;
    }

    /* ----------------------------------------------- Spindown Dice ------------------------------------------------ */
    // Spindown Dice 723 (005c6b85): id − 1 while that id has no ItemConfig or is not available; at 0 the pedestal
    // empties (006ed580); then Morph(5, 100, id, keepPrice, keepSeed = false) – no pool change, price kept

    /* ItemConfig::IsAvailable(flags 3) (007300d0): exists, not hidden, unlocked, not banned by challenge / daily /
     * Greed tags. Pool state, quality and character tags (Keeper, Lost) do NOT matter. */
    function spindownAvailable(pools, id) {
        const ic = pools.config(id);
        if (!ic || (ic[IC.FLAGS] & ITEM_FLAG_HIDDEN)) return false;
        const c = pools.ctx;
        const tags = ic[IC.TAGS_LO] >>> 0;
        if (c.challenge && (tags & TAG_NO_CHALLENGE)) return false;
        if (c.daily && (tags & TAG_NO_DAILY)) return false;
        if (c.greed && (tags & TAG_NO_GREED)) return false;
        return pools.achievementUnlocked(ic[IC.ACHIEVEMENT]);
    }

    /* the item Spindown Dice turns `id` into (0 = the pedestal empties). pools: an ItemPools (its data and ctx:
     * unlocked, greed, daily, challenge) – it is only read. */
    function spindown(id, pools) {
        let next = id;
        while (--next > 0) {
            if (spindownAvailable(pools, next)) return next;
        }
        return EMPTY;
    }

    function spindownChain(id, n, pools) {
        const out = [];
        let cur = id;
        for (let k = 0; k < n && canReroll(cur); k++) {
            cur = spindown(cur, pools);
            out.push(cur);
        }
        return out;
    }

    // D20 checks for a chest before morphing a loose pickup. The ordinary
    // drop table excludes chests and collectibles (76 total weight).
    const CHESTS = new Set([50, 51, 52, 53, 54, 55, 56, 57, 58, 60, 360]);
    const D20_EXCLUDED = new Set([41, 100, 150, 340, 370, 380, 390]);
    const D20_DROPS = [[20, 20], [10, 15], [30, 15], [40, 15], [70, 4], [300, 4], [90, 2], [350, 1]];
    const DROP_NAMES = { 10: 'Heart', 20: 'Coin', 30: 'Key', 40: 'Bomb', 50: 'Chest', 60: 'Locked chest',
        70: 'Pill', 90: 'Battery', 300: 'Card or rune', 350: 'Trinket' };

    function d20(p) {
        if (!p.initSeed || p.item || p.price || p.slot != null || D20_EXCLUDED.has(p.variant)) return null;
        const chest = CHESTS.has(p.variant);
        if (chest && !p.subtype) return null;
        const random = new IsaacRNG(p.initSeed, 61);
        const seed = morphSeed(p.initSeed);
        if ((chest && random.randomInt(5) !== 0) || random.randomInt(10) === 0) {
            return { variant: random.randomInt(4) ? 50 : 60, seed };
        }
        let roll = step(step(seed, PICKUP_SHIFT), PICKUP_SHIFT) % 76;
        for (const [variant, weight] of D20_DROPS) {
            if (roll < weight) return { variant, seed };
            roll -= weight;
        }
    }

    /* ---------------------------------------------- One use of a die ---------------------------------------------- */
    /* One use of `die` (DIE.*) on every pedestal of the room, in entity order (= spawn order):
     * EntityPlayer::UseActiveItem (VA 005b39d0, D6 / Eternal D6 case 005b7f80) resets the room blacklist (00736f90)
     * once, then skips empty pedestals, those EntityPickup::CanReroll (006ee200) refuses and vanishing Options
     * pedestals. Eternal D6: RNG(InitSeed, 44).RandomFloat() <= 0.25 empties the pedestal instead. D100 283 (005b8d47)
     * uses D6, D20, D10, D12, D7, D8, D1, D4 in that order: its D6 part is exact, the D4 part changes the pools (later
     * uses are approximate). Mutates pools and the pedestal states (pedestalFrom). Returns one entry per pedestal: null
     * when it was skipped, else { item, seed (new InitSeed), itemSeed, pool (pool of the draw), source, price, cycle,
     * deleted, approx }. */
    function useDie(pools, pedestals, roomIn, die, ctx) {
        ctx = Object.assign({ devilsCrown: pools.ctx.devilsCrown }, ctx || {});
        const room = normRoom(roomIn);
        if (ctx.devilsCrown && room.type === RT.TREASURE) room.devilTreasure = true;
        pools.resetRoomBlacklist();
        return pedestals.map(ped => {
            if (!ped || ped.gone || !canReroll(ped.item) || ped.vanishing) return null;
            if (die === DIE.SPINDOWN) {
                let item = spindown(ped.item, pools);
                // below id 1 the pedestal empties without a Morph (the seed stays)
                if (!item) return emptied(ped, { item: 0, seed: ped.initSeed, pool: NO_POOL, source: 'spindown' });
                const seed = morphSeed(ped.initSeed);
                const swap = devilSacrificeSwap(pools, ped, item, seed);
                if (swap) item = swap;
                ped.initSeed = seed;
                ped.item = item;
                regrowCycles(pools, room, ped, ctx);
                const out = { item, seed, itemSeed: null, pool: NO_POOL, source: swap ? 'devilSacrifice' : 'spindown',
                    price: ped.price };
                if (ped.cycle.length) out.cycle = ped.cycle.slice();
                return out;
            }
            if (die === DIE.ETERNAL_D6 && eternalDeletes(ped.initSeed)) {
                return emptied(ped, { item: 0, seed: ped.initSeed, pool: NO_POOL, source: 'deleted', deleted: true });
            }
            return morphReroll(pools, room, ped, ctx);
        });
    }

    /* the pedestal empties (006ed580): a free one stays as an empty stand, a shop item disappears */
    function emptied(ped, out) {
        ped.item = EMPTY;
        ped.gone = true;
        ped.cycle = [];
        if (ped.price !== 0) out.removed = true;
        return out;
    }

    /* ----------------------------------------------- Reroll chains ------------------------------------------------ */

    /* n successive uses of a die on all pedestals of a room, on a copy of the pools. pedestals: TSA.spawn records
     * (or pedestalFrom states) in spawn order. ctx: { die (default D6), cycles, adoptionPapers, devilsCrown }.
     * Returns { chains: [[step, …] per pedestal], warnings }; a chain ends when its pedestal empties. */
    function rerollChains(pools, pedestals, room, n, ctx) {
        ctx = ctx || {};
        const die = ctx.die || DIE.D6;
        const p = pools.clone();
        const states = pedestals.map(pedestalFrom);
        const chains = states.map(() => []);
        const warnings = [];
        if (die === DIE.D100) warnings.push('D100 also uses D4 to reroll your items and change the pools. Results are approximate after the first use.');
        for (let k = 0; k < n; k++) {
            const live = states.filter(s => !s.gone && canReroll(s.item));
            if (!live.length) break;
            const res = useDie(p, states, room, die, ctx);
            res.forEach((r, i) => {
                if (!r) return;
                if (die === DIE.D100 && k > 0) r.approx = true;
                chains[i].push(r);
            });
        }
        for (const w of p.warnings) if (!warnings.includes(w)) warnings.push(w);
        return { chains, warnings };
    }

    /* The Eternal D6 chain of a pedestal alone in its room, from its D6 chain: both dice morph the same way, the
     * Eternal D6 only rolls its delete chance on the InitSeed before each use. (With more pedestals a deletion
     * changes the pools for the others – rerollChains with DIE.ETERNAL_D6 then.) */
    function eternalFromD6(pedestal, d6) {
        const out = [];
        let seed = pedestal.initSeed >>> 0;
        for (const st of d6) {
            if (eternalDeletes(seed)) {
                out.push({ item: EMPTY, seed, itemSeed: null, pool: NO_POOL, source: 'deleted', deleted: true });
                break;
            }
            out.push(st);
            seed = st.seed;
        }
        return out;
    }

    /* convenience: the chain of one pedestal alone in its room → [{ item, seed, pool, … }] */
    function rerollChain(pools, pedestal, room, n, ctx) {
        return rerollChains(pools, [pedestal], room, n, ctx).chains[0];
    }

    /* --------------------------------------------------- Export --------------------------------------------------- */

    const reroll = {
        DIE, d20, dropName: variant => DROP_NAMES[variant], useDie, rerollChains, rerollChain, eternalFromD6,
        spindown, spindownChain, spindownAvailable, eternalDeletes, morphSeed,
        canReroll, pedestalFrom, bossPedestals, MORPH_SEED_SHIFT, ETERNAL_DELETE_SHIFT,
    };

    const ns = root.TSA || (root.TSA = {});
    ns.reroll = reroll;
    if (typeof module !== 'undefined' && module.exports) module.exports = reroll;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
