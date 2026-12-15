/* Isaac Seed Analyser – what a room's layout turns into on the first visit (TSA.spawn): item pedestals, shop and
 * devil-deal items, the boss reward; from TSA.items (pool state) and the room's seeds. isaac-ng.exe v1.9.7.17,
 * notes: extract/notes/items.md. Loads as a classic script (window.TSA.spawn), in a Web Worker and in Node. */
(function (root) {
    'use strict';

    /* ------------------------------------------------- Constants -------------------------------------------------- */

    const T = root.TSA || {};
    const rng = T.rng || require('./tsa-rng.js');
    const items = T.items || require('./tsa-items.js');
    const { IsaacRNG, unitFromState, step, f32 } = rng;
    const { POOL, RT, IC, NO_POOL } = items;

    // seeds
    const SPAWN_SHIFT = 11;                  // (2, 7, 7) per layout spawn
    const ENTITY_SHIFT = 35;                 // (5, 9, 7) spawn seed → InitSeed, InitSeed → item seed
    const AWARD_FROM_SPAWN_SHIFT = 12;       // (2, 7, 9) descriptor owner: SpawnSeed → AwardSeed
    const AWARD_SHIFT = 35;                  // SpawnClearAward / ShopInit generator
    const CYCLE_SHIFT = 38;                  // (5, 13, 6) Tainted Isaac / Glitched Crown cycle items from InitSeed
    // pedestals that never cycle (EntityPickup::Init): Dad's Note, Knife Pieces, Polaroid, Negative, Key Pieces
    const NO_CYCLE_ITEMS = [668, 626, 627, 327, 328, 238, 239];

    const PICKUP = 5;
    const VARIANT = { HEART: 10, COIN: 20, KEY: 30, BOMB: 40, CHEST: 50, GRAB_BAG: 69, PILL: 70, LIL_BATTERY: 90,
        COLLECTIBLE: 100, SHOP_ITEM: 150, CARD: 300, TRINKET: 350 };
    const HEART = { FULL: 1, HALF: 2, SOUL: 3, ETERNAL: 4, BLACK: 6 };

    // shop
    const SHOP_SLOTS = 8;
    const SALE_NONE = -1;
    const SALE_SKIP_ODDS = 3;                // next % 3 == 0 → no sale slot
    const SALE_SLOT_RANGE = 6;
    const SHOP_EXTRA_COLLECTIBLE_LEVEL = 3;  // shop level > 3 adds a 9th kind (collectible) before the shuffle
    const STORE_UPGRADE_ACH = [151, 152, 153, 154];   // Store Upgrade lv.1..4 → shop level 2..5
    const KEEPER_SHOP_SUBTYPE_MIN = 100;     // shop subtypes 100..119 are Keeper shops
    const KEEPER_SHOP_SUBTYPE_SPAN = 20;
    // slot kinds (FUN_00814a50 switch)
    const SLOT = {
        HEART: 0, BOMB: 1, PILL: 2, KEY: 3, SOUL_HEART: 4, LIL_BATTERY: 5, CARD: 6, GRAB_BAG: 7, ROOM_POOL: 8,
        BOSS_POOL: 9, TREASURE_POOL: 10, TRINKET: 11, DEVIL_POOL: 12, ANGEL_POOL: 13, SECRET_POOL: 14,
        HEART_SPECIAL: 15, RUNE: 16, SHOP_POOL: 17, BABY_SHOP_POOL: 18, ETERNAL_HEART: 19, KEY_OR_CARD: 20,
        CARD_92: 21,
    };
    const NORMAL_SHOP_KINDS = 8;             // kinds 0..7
    const ANGEL_SHOP_KINDS = [SLOT.ROOM_POOL, SLOT.SOUL_HEART, SLOT.SOUL_HEART, SLOT.KEY, SLOT.KEY,
        SLOT.ETERNAL_HEART, SLOT.ETERNAL_HEART, SLOT.KEY_OR_CARD];
    const ANGEL_FORCED_SLOT = 1;
    const KEEPER_SHOP_KINDS = [SLOT.TRINKET, SLOT.KEY, SLOT.BOMB, SLOT.CARD, SLOT.LIL_BATTERY, SLOT.PILL];
    const KEEPER_SALE_SLOTS = 8;
    // prices (Room::GetShopItemPrice 008151e0)
    const PRICE = { HEART: 3, DEFAULT: 5, GRAB_BAG: 7, DOUBLE: 10, COLLECTIBLE: 15, ANGEL_DOUBLE: 30, SPIKES: -5 };
    const SALE_BIG_PRICE = 6;                // from 6 coins on a sale halves (floor), below rounds up

    // boss rewards
    const BOSS = { FAMINE: 9, DEATH: 12, GISH: 19, STEVEN: 20, CHAD: 21, HEADLESS_HORSEMAN: 22, CONQUEST: 38,
        BABY_PLUM: 84 };
    const ITEM = { CUBE_OF_MEAT: 73, BALL_OF_BANDAGES: 207, LITTLE_GISH: 99, STEVEN: 50, LITTLE_STEVEN: 100,
        LITTLE_CHAD: 96, A_PONY: 130, WHITE_PONY: 181, PLUM_FLUTE: 650, BROKEN_SHOVEL_1: 550, BROKEN_SHOVEL_2: 551,
        THERES_OPTIONS: 249 };
    const HORSEMAN_CHOICES = 2;              // RandomInt(2): 0 → Cube of Meat, else Ball of Bandages
    const LITTLE_STEVEN_ODDS = 6;            // RandomInt(6) == 0 → Steven instead of Little Steven
    const BOSS_EXTRA_ODDS = 100;             // FUN_0080e320: next % 100 == 0 → the boss's own extra drop
    // FUN_0080e320 (switch on boss id - 1): the boss's own 1 % drop – a collectible, a trinket, or for a few bosses
    // one of eleven trinkets picked with one more draw
    const BOSS_EXTRA_ITEM = {
        1: 86, 3: 88, 4: 384, 5: 229, 13: 10, 14: 578, 15: 87, 16: 537, 17: 318, 18: 525, 23: 646, 27: 683,
        28: 384, 29: 148, 30: 155, 31: 435, 32: 612, 33: 645, 34: 211, 35: 242, 36: 266, 41: 170, 42: 89,
        43: 277, 44: 36, 45: 369, 46: 375, 47: 314, 48: 610, 49: 384, 50: 259, 51: 572, 52: 658, 53: 167,
        56: 384, 57: 682, 58: 576, 59: 545, 60: 503, 61: 288, 64: 680, 65: 378, 66: 549, 67: 3, 68: 225,
        69: 503, 72: 473, 73: 453, 74: 358, 75: 308, 76: 270, 77: 469, 78: 676, 80: 663, 81: 216, 82: 256,
        83: 210, 85: 642, 86: 729, 87: 639, 91: 264, 92: 291, 93: 616, 95: 209, 96: 641, 97: 504, 102: 677,
    };
    const BOSS_EXTRA_TRINKET = { 9: 115, 10: 114, 11: 113, 12: 116, 38: 117, 79: 141, 101: 183 };
    const BOSS_EXTRA_TRINKET_BOSSES = [2, 7, 26, 37];
    const BOSS_EXTRA_TRINKET_LIST = [12, 26, 9, 11, 27, 10, 64, 65, 96, 144, 66];
    const ANY_BOSS_EXTRA_FLAG = 0x10000;     // descriptor flag 0x10000: the 1 % drop is always Yuck Heart
    const DESC_FLAG_EXTRA_ITEM = 639;

    /* ---------------------------------------------- Rooms and seeds ----------------------------------------------- */
    // A room is either a record of data/tsa-items-data.json (roomRecord(data, stage, row): { t, v, st, n, s, b }) or
    // { type, variant, subtype, stage, spawnCount, bossId, spawns } with spawns as [[index, x, y, [[type, variant,
    // subtype, weight], …]], …] (only spawns that can hold items; spawnCount = the full layout's spawn count) or as the
    // complete layout [{ x, y, entities }, …]. Optional: devilTreasure (descriptor flag 0x800), greedSecondTreasure.

    /* [[index, x, y, entities], …]; plain { x, y, entities } objects get their list position as index */
    function toSpawnList(room) {
        return (room.spawns || []).map((sp, i) => (Array.isArray(sp) ? sp : [sp.index ?? i, sp.x, sp.y, sp.entities]));
    }

    function normRoom(room) {
        if (room.t !== undefined) {
            return { type: room.t, variant: room.v, subtype: room.st, stage: room.stage, spawnCount: room.n,
                spawns: room.s, bossId: room.b || 0, bossId2: room.b2 || 0, descriptorFlags: room.descriptorFlags || 0,
                devilTreasure: !!room.devilTreasure, greedSecondTreasure: !!room.greedSecondTreasure };
        }
        return Object.assign({ bossId: 0, bossId2: 0, spawnCount: (room.spawns || []).length }, room);
    }

    function entryOf(e) {
        return Array.isArray(e) ? e : [e.type, e.variant, e.subtype, e.weight];
    }

    /* RoomConfig::Spawn::PickEntry: float32 running sum against r × sum of weights; first entry as fallback */
    function pickEntry(entities, r) {
        const list = entities.map(entryOf);
        let total = f32(0);
        for (const e of list) total = f32(total + f32(e[3]));
        const target = f32(r * total);
        let sum = f32(0);
        for (const e of list) {
            sum = f32(sum + f32(e[3]));
            if (sum > target) return e;
        }
        return list[0];
    }

    /* AwardSeed = SpawnSeed advanced once with the descriptor owner's shift 12 (RNG__inline_seed_helper, 00428940) */
    function awardSeed(spawnSeed) {
        return step(spawnSeed >>> 0, AWARD_FROM_SPAWN_SHIFT);
    }

    /* every layout spawn's own seed (index → state after index + 1 steps): Room::Init (VA 007f2800) walks the spawn
     * seed one step (shift 11) per layout spawn, also for spawns that end up empty */
    function spawnSeeds(spawnSeed, count) {
        const out = new Array(count);
        let s = spawnSeed >>> 0;
        for (let i = 0; i < count; i++) {
            s = step(s, SPAWN_SHIFT);
            out[i] = s;
        }
        return out;
    }

    /* --------------------------------------------------- Shops ---------------------------------------------------- */

    function shopLevel(unlocked) {
        let level = 1;
        STORE_UPGRADE_ACH.forEach((ach, i) => { if (!unlocked || unlocked(ach)) level = Math.max(level, i + 2); });
        return level;
    }

    function shuffleWith(r, list) {
        for (let i = list.length - 1; i > 0; i--) {
            const j = r.next() % (i + 1);
            const t = list[i];
            list[i] = list[j];
            list[j] = t;
        }
        return list;
    }

    function saleSlot(r, roll) {
        if (r.next() % SALE_SKIP_ODDS === 0) return SALE_NONE;
        return roll(r);
    }

    /* Room::ShopInit (VA 00813d90): the kind of each of the 8 shop slots and the sale slot. */
    function shopInit(room, award, ctx) {
        const r = new IsaacRNG(award, AWARD_SHIFT);
        const devilLike = room.type === RT.DEVIL || room.type === RT.BLACK_MARKET || isDevilTreasure(room, ctx);
        let slots;
        let sale;
        if (devilLike) {
            slots = new Array(SHOP_SLOTS).fill(SLOT.ROOM_POOL);
            sale = saleSlot(r, x => x.next() % SALE_SLOT_RANGE);
        } else if (room.type === RT.ANGEL) {
            slots = shuffleWith(r, ANGEL_SHOP_KINDS.slice());
            slots[ANGEL_FORCED_SLOT] = SLOT.ROOM_POOL;
            sale = saleSlot(r, x => x.next() % SALE_SLOT_RANGE);
        } else if (ctx.greed && room.type === RT.SHOP) {
            const kinds = [SLOT.KEY, SLOT.BOMB, SLOT.HEART, SLOT.SOUL_HEART, SLOT.ROOM_POOL,
                SLOT.TREASURE_POOL, SLOT.LIL_BATTERY, SLOT.PILL, SLOT.CARD, SLOT.TRINKET];
            slots = [SLOT.KEY, SLOT.HEART, SLOT.ROOM_POOL, SLOT.BOSS_POOL];
            while (slots.length < SHOP_SLOTS) slots.push(kinds[r.randomInt(kinds.length)]);
            sale = saleSlot(r, x => x.randomInt(SHOP_SLOTS));
        } else if (room.type === RT.SHOP && room.subtype - KEEPER_SHOP_SUBTYPE_MIN >= 0 &&
            room.subtype - KEEPER_SHOP_SUBTYPE_MIN < KEEPER_SHOP_SUBTYPE_SPAN) {
            const list = shuffleWith(r, KEEPER_SHOP_KINDS.slice());
            slots = [list[0], list[1], SLOT.ROOM_POOL, SLOT.BOSS_POOL, SLOT.TREASURE_POOL];
            list[0] = SLOT.ROOM_POOL;
            list[1] = SLOT.TREASURE_POOL;
            shuffleWith(r, list);
            slots.push(list[0], list[1], SLOT.TREASURE_POOL);
            sale = r.randomInt(SALE_SKIP_ODDS) === 0 ? SALE_NONE : r.randomInt(KEEPER_SALE_SLOTS);
        } else {
            const list = [];
            for (let k = 0; k < NORMAL_SHOP_KINDS; k++) list.push(k);
            if (shopLevel(ctx.unlocked) > SHOP_EXTRA_COLLECTIBLE_LEVEL) list.push(SLOT.ROOM_POOL);
            shuffleWith(r, list);
            slots = list.slice(0, SHOP_SLOTS);
            slots[r.next() & 1] = SLOT.ROOM_POOL;
            sale = saleSlot(r, x => x.next() % SALE_SLOT_RANGE);
        }
        return { slots, sale, next: 0, awardAfter: r.seed };
    }

    function isDevilTreasure(room, ctx) {
        return room.type === RT.TREASURE && (room.devilTreasure || !!(ctx && ctx.devilsCrown));
    }

    /* EntityPickup::Init: Tainted Isaac / Isaac with Birthright (1) or Glitched Crown (4) add cycle items to every
     * fresh collectible pedestal, each drawn with GetSeededCollectible from the room pool (and removed from it). */
    function cycleItems(pools, room, initSeed, item, count) {
        if (!count || !item || NO_CYCLE_ITEMS.includes(item)) return [];
        const out = [];
        let s = initSeed >>> 0;
        for (let k = 0; k < count; k++) {
            s = step(s, CYCLE_SHIFT);
            out.push(pools.seededCollectible(s, room, false));
        }
        return out;
    }

    /* FUN_00814a50: one shop slot → pickup. Collectibles are drawn here, other pickups are only named. */
    function shopSlotPickup(pools, room, kind, seed, ctx) {
        const greed = !!pools.ctx.greed;
        const isShop = room.type === RT.SHOP || room.type === RT.BLACK_MARKET;
        if (ctx.adoptionPapers && isShop && (kind === SLOT.ROOM_POOL || kind === SLOT.SHOP_POOL)) {
            kind = SLOT.BABY_SHOP_POOL;
        }
        const fromPool = pool => {
            const info = {};
            const id = pools.getCollectible(pool, seed, 0, 0, POOL.TREASURE, info);
            return { variant: VARIANT.COLLECTIBLE, subtype: id, pool, source: info.source };
        };
        switch (kind) {
            case SLOT.HEART: return { variant: VARIANT.HEART, subtype: HEART.FULL };
            case SLOT.BOMB: return { variant: VARIANT.BOMB, subtype: 1 };
            case SLOT.PILL: return { variant: VARIANT.PILL, subtype: 0, note: 'pill (colour from ItemPool::GetPill)' };
            case SLOT.KEY: return { variant: VARIANT.KEY, subtype: 1 };
            case SLOT.SOUL_HEART: return { variant: VARIANT.HEART, subtype: HEART.SOUL };
            case SLOT.LIL_BATTERY: return { variant: VARIANT.LIL_BATTERY, subtype: 1 };
            case SLOT.CARD: return { variant: VARIANT.CARD, subtype: 0, note: 'card (ItemPool::GetCard)' };
            case SLOT.GRAB_BAG: return { variant: VARIANT.GRAB_BAG, subtype: 1 };
            case SLOT.ROOM_POOL: {
                const info = {};
                const id = pools.seededCollectible(seed, room, false, info);
                return { variant: VARIANT.COLLECTIBLE, subtype: id, pool: info.pool, source: info.source };
            }
            case SLOT.BOSS_POOL: return fromPool(greed ? POOL.GREED_BOSS : POOL.BOSS);
            case SLOT.TREASURE_POOL: return fromPool(greed ? POOL.GREED_TREASURE : POOL.TREASURE);
            case SLOT.TRINKET: return { variant: VARIANT.TRINKET, subtype: 0, note: 'trinket (ItemPool::GetTrinket)' };
            case SLOT.DEVIL_POOL: return fromPool(greed ? POOL.GREED_DEVIL : POOL.DEVIL);
            case SLOT.ANGEL_POOL: return fromPool(greed ? POOL.GREED_ANGEL : POOL.ANGEL);
            case SLOT.SECRET_POOL: return fromPool(greed ? POOL.GREED_SECRET : POOL.SECRET);
            case SLOT.HEART_SPECIAL: return { variant: VARIANT.HEART, subtype: HEART.BLACK, note: 'black/eternal/bone/rotten heart' };
            case SLOT.RUNE: return { variant: VARIANT.CARD, subtype: 0, note: 'rune' };
            case SLOT.SHOP_POOL: return fromPool(greed ? POOL.GREED_SHOP : POOL.SHOP);
            case SLOT.BABY_SHOP_POOL: return fromPool(POOL.BABY_SHOP);
            case SLOT.ETERNAL_HEART: return { variant: VARIANT.HEART, subtype: HEART.ETERNAL };
            case SLOT.KEY_OR_CARD: return { variant: VARIANT.KEY, subtype: 1, note: 'key or card 51' };
            case SLOT.CARD_92: return { variant: VARIANT.CARD, subtype: 92 };
            default: return { variant: 0, subtype: 0 };
        }
    }

    /* Room::GetShopItemPrice for a run without price modifiers (Steam Sale, Restock, Keeper, A Pound of Flesh …):
     * coins ≥ 0, devil deals as -1 / -2 red hearts (the game later swaps in soul-heart prices by player health) */
    function shopPrice(pools, room, pickup, slot, sale, ctx) {
        const devilLike = room.type === RT.DEVIL || room.type === RT.BLACK_MARKET || isDevilTreasure(room, ctx) ||
            (room.type === RT.BOSS && pools.ctx.satanicBible);
        const ic = pickup.variant === VARIANT.COLLECTIBLE ? pools.config(pickup.subtype) : null;
        if (devilLike) {
            if (pickup.variant !== VARIANT.COLLECTIBLE) return PRICE.SPIKES;
            if (pools.ctx.keeper) return ic ? ic[IC.DEVIL_PRICE] * PRICE.COLLECTIBLE : PRICE.COLLECTIBLE;
            return ic ? -ic[IC.DEVIL_PRICE] : -1;
        }
        let price;
        if (pickup.variant === VARIANT.HEART && (pickup.subtype === HEART.FULL || pickup.subtype === HEART.HALF)) {
            price = PRICE.HEART;
        } else if ((pickup.variant === VARIANT.BOMB && pickup.subtype === 4) ||
            (pickup.variant === VARIANT.KEY && pickup.subtype === 2)) {
            price = PRICE.DOUBLE;
        } else if (pickup.variant === VARIANT.COLLECTIBLE) {
            price = ic ? ic[IC.SHOP_PRICE] : PRICE.COLLECTIBLE;
            if (room.type === RT.ANGEL && price === PRICE.COLLECTIBLE && ic && ic[IC.DEVIL_PRICE] === 2) {
                price = PRICE.ANGEL_DOUBLE;
            }
        } else {
            price = pickup.variant === VARIANT.GRAB_BAG ? PRICE.GRAB_BAG : PRICE.DEFAULT;
        }
        if (slot >= 0 && slot === sale && price > 0) {
            price = price >= SALE_BIG_PRICE ? Math.floor(price / 2) : Math.ceil(price / 2);
        }
        return price;
    }

    /* ------------------------------------------------ Room pickups ------------------------------------------------ */

    /* All item-relevant pickups of a room on its first visit, in spawn order. Call order matters: every pick changes
     * the pools, so feed rooms in the order the player visits them. Per spawn: the float of its seed picks the entry
     * (RoomConfig::Spawn::PickEntry, 0082d290), InitSeed = one more step with shift 35 (Room::SpawnEntity, 007ed310);
     * EntityPickup::Init (006e02f0) steps once more (shift 35) for a collectible with subtype 0
     * (Room::GetSeededCollectible) or a shop item (Room::GetShopItem 00814980).
     * room: data record or object (see "Rooms and seeds"); spawnSeed: the descriptor's SpawnSeed ("SpawnRNG seed").
     * ctx: { unlocked, devilsCrown, adoptionPapers, cycles } (unlocked defaults to pools.ctx.unlocked; cycles =
     * extra cycle items per pedestal: 1 for Tainted Isaac / Isaac + Birthright, 4 with Glitched Crown;
     * includeAll: also list the other pickups the layout's weighted entries chose – chests, coins, …).
     * Returns [{ spawn, x, y, type, variant, subtype, initSeed, itemSeed, item, pool, price, slot, sale }]. */
    function roomPickups(pools, roomIn, spawnSeed, ctx) {
        ctx = Object.assign({ greed: pools.ctx.greed, unlocked: pools.ctx.unlocked, devilsCrown: pools.ctx.devilsCrown }, ctx || {});
        const room = normRoom(roomIn);
        if (ctx.devilsCrown && room.type === RT.TREASURE) room.devilTreasure = true;
        pools.resetRoomBlacklist();                          // Room::Init → ItemPool::ResetRoomBlacklist
        const list = toSpawnList(room);
        const seeds = spawnSeeds(spawnSeed, Math.max(room.spawnCount || 0, ...list.map(sp => sp[0] + 1)));
        const award = ctx.awardSeed ?? awardSeed(spawnSeed);
        let shop = null;
        const out = [];
        for (const sp of list) {
            const [index, x, y, entities] = sp;
            if (!entities || !entities.length) continue;
            const s = seeds[index];
            const e = pickEntry(entities, unitFromState(s));
            if (e[0] !== PICKUP) continue;
            let variant = e[1];
            const subtype = e[2];
            const initSeed = step(s, ENTITY_SHIFT);
            const itemSeed = step(initSeed, ENTITY_SHIFT);
            // FUN_007ec100: Devil's Crown turns plain treasure pedestals into devil deals
            if (variant === VARIANT.COLLECTIBLE && subtype === 0 && isDevilTreasure(room, ctx)) variant = VARIANT.SHOP_ITEM;
            const rec = { spawn: index, x, y, type: PICKUP, variant, subtype, initSeed, itemSeed, item: 0, pool: NO_POOL, price: 0 };
            if (variant === VARIANT.COLLECTIBLE) {
                if (subtype) {
                    rec.item = subtype;
                } else {
                    const info = {};
                    rec.item = pools.seededCollectible(itemSeed, room, false, info);
                    rec.pool = info.pool;
                    rec.source = info.source;
                }
            } else if (variant === VARIANT.SHOP_ITEM) {
                if (!shop) shop = shopInit(room, award, ctx);
                const slot = shop.next;
                shop.next = (shop.next + 1) % SHOP_SLOTS;
                const p = shopSlotPickup(pools, room, shop.slots[slot], itemSeed, ctx);
                rec.slot = slot;
                rec.slotKind = shop.slots[slot];
                rec.sale = shop.sale === slot;
                rec.variant = p.variant;
                rec.subtype = p.subtype;
                if (p.variant === VARIANT.COLLECTIBLE) {
                    rec.item = p.subtype;
                    rec.pool = p.pool;
                    rec.source = p.source;
                }
                if (p.note) rec.note = p.note;
                rec.price = shopPrice(pools, room, p, slot, shop.sale, ctx);
            } else if (!ctx.includeAll) {
                continue;
            }
            if (rec.variant === VARIANT.COLLECTIBLE && ctx.cycles) {
                rec.cycle = cycleItems(pools, room, initSeed, rec.item, ctx.cycles);
            }
            out.push(rec);
        }
        if (shop) out.shop = { slots: shop.slots, sale: shop.sale };
        return out;
    }

    /* ------------------------------------------------ Boss reward ------------------------------------------------- */

    /* Room::SpawnClearAward (007fb250) for an ordinary boss room (stages 1-5 and 7; not Mom, Mom's Heart and later):
     * AwardSeed generator (shift 35) – boss specials or GetSeededCollectible, the 1 % boss extra (0080e320), then the
     * pedestal seed.
     * room: data record / object with bossId; spawnSeed: SpawnRNG seed (or opts.awardSeed).
     * opts: { awardSeed, plumSpared, owns(itemId), cycles } – owns: collectibles held by any player (There's
     * Options, horsemen items, Broken Shovel); cycles as in roomPickups.
     * Returns { item, itemSeed (pedestal InitSeed), pool, source, options: [...], extra: { item|trinket, seed } }. */
    function bossReward(pools, roomIn, spawnSeed, opts) {
        opts = opts || {};
        const room = normRoom(roomIn);
        const owns = opts.owns || (() => false);
        const award = opts.awardSeed !== undefined ? opts.awardSeed >>> 0 : awardSeed(spawnSeed);
        const r = new IsaacRNG(award, AWARD_SHIFT);
        const boss = room.bossId;
        let item = 0;
        let source = 'pool';
        let pool = NO_POOL;
        const special = id => pools.canSpawn(id, true);
        if (boss === BOSS.CONQUEST && special(ITEM.WHITE_PONY)) item = ITEM.WHITE_PONY;
        else if (boss === BOSS.HEADLESS_HORSEMAN && special(ITEM.A_PONY)) item = ITEM.A_PONY;
        else if (boss === BOSS.CHAD && special(ITEM.LITTLE_CHAD)) item = ITEM.LITTLE_CHAD;
        else if (boss === BOSS.GISH && special(ITEM.LITTLE_GISH)) item = ITEM.LITTLE_GISH;
        else if (boss === BOSS.STEVEN && (special(ITEM.STEVEN) || special(ITEM.LITTLE_STEVEN))) {
            item = !special(ITEM.STEVEN) ? ITEM.LITTLE_STEVEN
                : (!special(ITEM.LITTLE_STEVEN) || r.randomInt(LITTLE_STEVEN_ODDS) === 0 ? ITEM.STEVEN : ITEM.LITTLE_STEVEN);
        } else if ((boss >= BOSS.FAMINE && boss <= BOSS.DEATH) || boss === BOSS.CONQUEST || boss === BOSS.HEADLESS_HORSEMAN) {
            item = r.randomInt(HORSEMAN_CHOICES) ? ITEM.BALL_OF_BANDAGES : ITEM.CUBE_OF_MEAT;
            if (owns(ITEM.CUBE_OF_MEAT)) item = ITEM.CUBE_OF_MEAT;
            else if (owns(ITEM.BALL_OF_BANDAGES)) item = ITEM.BALL_OF_BANDAGES;
        } else if (room.type === RT.BOSSRUSH && owns(ITEM.BROKEN_SHOVEL_1)) {
            item = ITEM.BROKEN_SHOVEL_2;
        } else if (boss === BOSS.BABY_PLUM && opts.plumSpared && special(ITEM.PLUM_FLUTE)) {
            item = ITEM.PLUM_FLUTE;
        }
        if (item) {
            source = 'boss';
            pools.removeCollectible(item);
        } else {
            const info = {};
            item = pools.seededCollectible(r.next(), room, false, info);
            pool = info.pool;
            source = info.source;
        }
        // FUN_0080e320: one draw for the 1 % boss-specific extra drop
        const extra = bossExtra(pools, room, r);
        const result = { item, itemSeed: r.next(), pool, source, awardSeed: award, options: [] };
        if (opts.cycles) result.cycle = cycleItems(pools, room, result.itemSeed, item, opts.cycles);
        if (owns(ITEM.THERES_OPTIONS)) {
            const info = {};
            const second = pools.seededCollectible(r.next(), room, false, info);
            pools.removeCollectible(second);
            const opt = { item: second, itemSeed: r.next(), pool: info.pool };
            if (opts.cycles) opt.cycle = cycleItems(pools, room, opt.itemSeed, second, opts.cycles);
            result.options.push(opt);
        }
        if (extra) {
            result.extra = extra;
            if (extra.item) {
                pools.removeCollectible(extra.item);
                extra.itemSeed = r.next();
            }
        }
        return result;
    }

    function bossExtra(pools, room, r) {
        if (room.type !== RT.BOSS && room.bossId2) return null;
        if (r.next() % BOSS_EXTRA_ODDS !== 0) return null;
        const out = {};
        if (room.descriptorFlags & ANY_BOSS_EXTRA_FLAG) {
            out.item = DESC_FLAG_EXTRA_ITEM;
        } else if (BOSS_EXTRA_TRINKET_BOSSES.includes(room.bossId)) {
            out.trinket = BOSS_EXTRA_TRINKET_LIST[r.randomInt(BOSS_EXTRA_TRINKET_LIST.length)];
        } else if (BOSS_EXTRA_ITEM[room.bossId]) {
            out.item = BOSS_EXTRA_ITEM[room.bossId];
        } else if (BOSS_EXTRA_TRINKET[room.bossId]) {
            out.trinket = BOSS_EXTRA_TRINKET[room.bossId];
        }
        if (out.item && !pools.canSpawn(out.item, false)) delete out.item;
        return out.item || out.trinket ? out : null;
    }

    /* ------------------------------------------ Data records and export ------------------------------------------- */

    /* data record lookup: rooms[stage][row] of tsa-items-data.json, with the stage attached */
    function roomRecord(data, stage, row) {
        const rec = data.rooms && data.rooms[stage] && data.rooms[stage][row];
        return rec ? Object.assign({ stage: +stage }, rec) : null;
    }

    const spawn = {
        roomPickups, bossReward, shopInit, shopPrice, pickEntry, spawnSeeds, awardSeed, shopLevel, roomRecord, cycleItems,
        shuffleWith, shopSlotPickup, SLOT, VARIANT, BOSS, ITEM, SPAWN_SHIFT, ENTITY_SHIFT, AWARD_FROM_SPAWN_SHIFT, AWARD_SHIFT,
    };

    const ns = root.TSA || (root.TSA = {});
    ns.spawn = spawn;
    if (typeof module !== 'undefined' && module.exports) module.exports = spawn;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
