/* Isaac Seed Analyser – the run's item pools (TSA.items), the game's ItemPool object bit for bit (isaac-ng.exe
 * v1.9.7.17; all addresses: extract/notes/items.md). Loads as a classic script (window.TSA.items), in a Web Worker and
 * in Node. Data: data/tsa-items-data.json. */
(function (root) {
    'use strict';

    const rng = root.TSA && root.TSA.rng || (typeof require === 'function' ? require('./tsa-rng.js') : null);
    const { IsaacRNG, f32, unitFromState, step, MT19937 } = rng;

    /* --------------------------------------------------- Enums ---------------------------------------------------- */
    const POOL = {
        TREASURE: 0, SHOP: 1, BOSS: 2, DEVIL: 3, ANGEL: 4, SECRET: 5, LIBRARY: 6, SHELL_GAME: 7, GOLDEN_CHEST: 8,
        RED_CHEST: 9, BEGGAR: 10, DEMON_BEGGAR: 11, CURSE: 12, KEY_MASTER: 13, BATTERY_BUM: 14, MOMS_CHEST: 15,
        GREED_TREASURE: 16, GREED_BOSS: 17, GREED_SHOP: 18, GREED_DEVIL: 19, GREED_ANGEL: 20, GREED_CURSE: 21,
        GREED_SECRET: 22, CRANE_GAME: 23, ULTRA_SECRET: 24, BOMB_BUM: 25, PLANETARIUM: 26, OLD_CHEST: 27,
        BABY_SHOP: 28, WOODEN_CHEST: 29, ROTTEN_BEGGAR: 30,
    };
    const POOL_COUNT = 31;
    const NO_POOL = -1;
    const RT = {
        NULL: 0, DEFAULT: 1, SHOP: 2, ERROR: 3, TREASURE: 4, BOSS: 5, MINIBOSS: 6, SECRET: 7, SUPERSECRET: 8,
        ARCADE: 9, CURSE: 10, CHALLENGE: 11, LIBRARY: 12, SACRIFICE: 13, DEVIL: 14, ANGEL: 15, DUNGEON: 16,
        BOSSRUSH: 17, ISAACS: 18, BARREN: 19, CHEST: 20, DICE: 21, BLACK_MARKET: 22, GREED_EXIT: 23,
        PLANETARIUM: 24, TELEPORTER: 25, TELEPORTER_EXIT: 26, SECRET_EXIT: 27, BLUE: 28, ULTRASECRET: 29,
    };
    const ROOM_TYPE_COUNT = 31;
    const KIND = { PASSIVE: 1, TRINKET: 2, ACTIVE: 3, FAMILIAR: 4 };

    // Game constructor (VA 006f1020): room type → pool, everything else -1 (= treasure through GetSeededCollectible)
    const ROOM_POOL = new Array(ROOM_TYPE_COUNT).fill(NO_POOL);
    ROOM_POOL[RT.SHOP] = POOL.SHOP;
    ROOM_POOL[RT.TREASURE] = POOL.TREASURE;
    ROOM_POOL[RT.BOSS] = POOL.BOSS;
    ROOM_POOL[RT.SECRET] = POOL.SECRET;
    ROOM_POOL[RT.SUPERSECRET] = POOL.SECRET;
    ROOM_POOL[RT.CURSE] = POOL.CURSE;
    ROOM_POOL[RT.CHALLENGE] = POOL.TREASURE;
    ROOM_POOL[RT.LIBRARY] = POOL.LIBRARY;
    ROOM_POOL[RT.DEVIL] = POOL.DEVIL;
    ROOM_POOL[RT.ANGEL] = POOL.ANGEL;
    ROOM_POOL[RT.DUNGEON] = POOL.TREASURE;
    ROOM_POOL[RT.BOSSRUSH] = POOL.TREASURE;
    ROOM_POOL[RT.ISAACS] = POOL.TREASURE;
    ROOM_POOL[RT.BARREN] = POOL.TREASURE;
    ROOM_POOL[RT.CHEST] = POOL.GOLDEN_CHEST;
    ROOM_POOL[RT.DICE] = POOL.TREASURE;
    ROOM_POOL[RT.BLACK_MARKET] = POOL.SHOP;
    ROOM_POOL[RT.PLANETARIUM] = POOL.PLANETARIUM;
    ROOM_POOL[RT.ULTRASECRET] = POOL.ULTRA_SECRET;
    // the Greed table is the same list with the six main pools swapped for their Greed versions
    const GREED_SWAP = {
        [POOL.TREASURE]: POOL.GREED_TREASURE, [POOL.SHOP]: POOL.GREED_SHOP, [POOL.BOSS]: POOL.GREED_BOSS,
        [POOL.DEVIL]: POOL.GREED_DEVIL, [POOL.ANGEL]: POOL.GREED_ANGEL, [POOL.SECRET]: POOL.GREED_SECRET,
        [POOL.CURSE]: POOL.GREED_CURSE,
    };
    const GREED_ROOM_POOL = ROOM_POOL.map(p => (p in GREED_SWAP ? GREED_SWAP[p] : p));

    /* --------------------------------------------- RNG shift indices ---------------------------------------------- */
    const SEEDS_SHIFT = 27;                  // start-seed generator (Seeds)
    const SEEDS_DRAWS_BEFORE_POOL = 17;      // 14 stage seeds, player init, Game RNG, ItemPool::Init
    const POOL_INIT_SHIFT = 3;               // (1, 9, 29) ItemPool+0x654
    const POOL_STREAM_SHIFT = 35;            // (5, 9, 7) the two per-pool generators
    const GET_COLLECTIBLE_SHIFT = 4;         // (1, 11, 6)
    const ERROR_ROOM_SHIFT = 7;              // (1, 21, 20) random pool of an error room
    const MAGIC_SKIN_SHIFT = 55;             // (7, 17, 21)

    /* ------------------------------------------ Numbers from the binary ------------------------------------------- */
    const ONE = f32(1);
    const RESCALE_DIVISOR = f32(3.37316989898681640625);   // 0x4057E204: re-pick target when it equals the weight
    const BASE_REPICKS = 10;                 // FUN_00732fa0 re-pick budget …
    const NO_ACTIVE_REPICKS = 20;            // … or with the "no actives" flag
    const QUALITY_REPICK_BONUS = [6, 5, 4, 3, 2];   // extra re-picks per excluded quality 0..4
    const SACRED_ORB_ROLLED_QUALITY = 2;
    const SACRED_ORB_SHIFT = 19;                    // (3, 3, 26)
    const SACRED_ORB_ODDS = 3;
    const SACRED_ORB_ZERO_BASE = 1;                 // the game's seed when start seed + id wraps to 0
    const RETRY_LIMIT = 20;                  // GetCollectible's loop over not-yet-unlocked entries
    const MAX_COLLECTIBLE_ID = 732;          // default item ids above this are ignored
    const BREAKFAST = 25;
    const THE_BIBLE = 33;
    const ROSARY = 72;
    const MAGIC_SKIN = 642;
    const WAIT_WHAT = 484;
    const BUTTER_BEAN = 294;
    const VANISHING_TWIN = 697;
    const VANISHING_TWIN_LAST_STAGE = 6;
    const ROSARY_BEAD_CHANCE_PER_MULTIPLIER = 2;
    const MAGIC_SKIN_CHANCE_PER_PICKUP = f32(0.01);
    const MAGIC_SKIN_GUARANTEE = 4;
    const FALLEN_BOSS_ID = 23;
    const HOME_STAGE = 35;
    const MOM_BEDROOM_SUBTYPE = 2;
    const BOSS_CHALLENGE_SUBTYPE = 1;
    const ERROR_ROOM_POOLS = 30;
    const CHALLENGE_CANTRIPPED = 43;
    const ACH_NEVER = -2;                    // achievement id that is never unlocked
    const ACH_COUNT = 642;                   // ids at or above are never unlocked

    // GetCollectible / pick flags
    const FLAG = {
        NO_DECREASE: 0x1, NO_ACTIVES: 0x2, NO_SUBSTITUTES: 0x4, ONLY_ACTIVES: 0x8,
        EXCLUDE_QUALITY_0: 0x10, EXCLUDE_QUALITY_1: 0x20, EXCLUDE_QUALITY_2: 0x40, EXCLUDE_QUALITY_3: 0x80,
        EXCLUDE_QUALITY_4: 0x100, NO_DEVIL_SACRIFICE: 0x200,
    };
    const QUALITY_FLAG_BASE = 0x10;

    // ItemConfig tags (64-bit; hi word = bits 32+)
    const TAG = {
        NO_GREED: 1 << 17, OFFENSIVE: 1 << 20, NO_KEEPER: 1 << 21, NO_LOST_BR: 1 << 22,
        NO_CHALLENGE: 1 << 28, NO_DAILY: 1 << 29,
    };
    const TAG_HI_DEVIL_SACRIFICE = 1 << 1;
    const ITEM_FLAG_HIDDEN = 1;
    // columns of data.items rows (see extract/build-items-data.js)
    const IC = { KIND: 0, ACHIEVEMENT: 1, QUALITY: 2, TAGS_LO: 3, TAGS_HI: 4, FLAGS: 5, SHOP_PRICE: 6, DEVIL_PRICE: 7 };
    const PE = { ID: 0, WEIGHT: 1, DECREASE: 2, REMOVE_ON: 3 };

    /* ------------------------------------------------ Run context ------------------------------------------------- */

    /* What the game knows about the player/save that changes item choices – everything besides the seed. Unsupported
     * effects (Chaos, TMTRAINER, challenges, Tainted Lost's random rejections) are reported through pools.warnings
     * instead of being guessed. */
    const DEFAULT_CTX = {
        unlocked: null,          // (achievementId) => bool; null = everything unlocked
        greed: false,            // Greed / Greedier mode
        challenge: 0,            // only 0 is supported
        daily: false,
        stage: 1,                // current LevelStage (Vanishing Twin is gone after stage 6)
        keeper: false,           // a Keeper or Tainted Keeper is playing → no "nokeeper" items
        lostBirthright: false,   // The Lost holds Birthright → no "nolostbr" items
        taintedLost: false,      // Tainted Lost: only "offensive" items (+ random rejections – unsupported)
        sacredOrb: false,        // Sacred Orb held: no quality 0–1, a third of the quality 2 items (fixed per run)
        noTrinket: false,        // trinket NO! held → no active items
        noTrinketMultiplier: 0,  // golden NO! / Mom's Box: quality 0 items are gone when > 1
        rosaryBeadMultiplier: 0, // Rosary Bead multiplier (> 1 can turn picks into Rosary)
        chaos: false,            // unsupported
        tmtrainer: false,        // unsupported
        magicSkinPickups: 0,     // times Magic Skin was picked up this run (Game+0x67748)
        magicSkinHeld: false,
        magicSkinOnFloor: false, // a Magic Skin pedestal already lies somewhere on the floor
        satanicBible: false,     // used this floor: boss item comes from the devil pool
        devilsCrown: false,      // treasure rooms become devil-deal rooms
    };

    /* -------------------------------------------------- Helpers --------------------------------------------------- */

    /* Sacred Orb's quality-2 test (IsAvailable 007300d0, ~0x7305ce): a fresh generator seeded with the start seed plus
     * the item id (shifts 3, 3, 26), RandomInt(3) == 0 rejects. It is the same answer for an item all run long. */
    function sacredOrbRejects(startSeed, id) {
        const seed = (startSeed + id) >>> 0 || (SACRED_ORB_ZERO_BASE + id);
        return new IsaacRNG(seed, SACRED_ORB_SHIFT).randomInt(SACRED_ORB_ODDS) === 0;
    }

    /* The ItemPool seed: the start-seed generator's 17th draw (Game::Start, VA 006f5320). */
    function itemPoolSeed(startSeed) {
        const r = new IsaacRNG(startSeed, SEEDS_SHIFT);
        for (let i = 1; i < SEEDS_DRAWS_BEFORE_POOL; i++) r.next();
        return r.next();
    }

    /* GetPoolForRoom (VA 00732dc0): table lookup, error rooms pick one of the other room types' pools. */
    function poolForRoomType(roomType, seed, greed) {
        const table = greed ? GREED_ROOM_POOL : ROOM_POOL;
        if (roomType === RT.ERROR) {
            const r = step(seed >>> 0, ERROR_ROOM_SHIFT);
            return table[1 + (r % ERROR_ROOM_POOLS)];
        }
        return roomType >= 0 && roomType < ROOM_TYPE_COUNT ? table[roomType] : NO_POOL;
    }

    function isCollectibleKind(kind) {
        return kind === KIND.PASSIVE || kind === KIND.ACTIVE || kind === KIND.FAMILIAR;
    }

    /* ------------------------------------------------- Item pools ------------------------------------------------- */

    class ItemPools {
        /* ------------------------------------------------- Set-up ------------------------------------------------- */

        /* startSeed: run seed (uint32); data: tsa-items-data.json; ctx: see DEFAULT_CTX (kept and may be changed
         * later, e.g. ctx.stage per floor). opts.poolSeed overrides the derived ItemPool seed. */
        constructor(startSeed, data, ctx, opts) {
            this.data = data;
            this.ctx = Object.assign({}, DEFAULT_CTX, ctx || {});
            this.warnings = [];
            this.items = data.items;
            this.maxId = Object.keys(data.items).reduce((m, k) => Math.max(m, +k), 0);
            this.removed = new Uint8Array(this.maxId + 1);       // ItemPool+0x67c
            this.roomBlacklist = new Uint8Array(this.maxId + 1); // ItemPool+0x68c
            this.lastPool = POOL.TREASURE;
            this.startSeed = startSeed >>> 0;
            this.seed = (opts && opts.poolSeed) >>> 0 || itemPoolSeed(startSeed);
            this.init();
            if (this.ctx.chaos) this.warn('Predictions omit the random item pools from Chaos.');
            if (this.ctx.tmtrainer) this.warn('Predictions omit glitched items from TMTRAINER.');
            if (this.ctx.challenge) this.warn('challenge-specific item rules are not modelled');
            if (this.ctx.taintedLost) this.warn('random quality rejections are not modelled');
        }

        warn(text) {
            if (!this.warnings.includes(text)) this.warnings.push(text);
        }

        /* ItemPool::Init (VA 00734f30): a private generator (shift 3) hands out two seeds per pool, the pools are
         * re-read from itempools.xml (VA 00735a30), then one std::mt19937 shuffles every pool's list (VA 00735910). */
        init() {
            const a = new IsaacRNG(this.seed, POOL_INIT_SHIFT);
            a.next();                                        // also seeds a second generator the pools never use
            this.pools = [];
            for (let p = 0; p < POOL_COUNT; p++) {
                const rng1 = a.next();
                const rng2 = a.next();
                this.pools.push({ type: p, total: 0, entries: [], rng1, rng2, bibleUpgrades: 0 });
            }
            this.data.pools.forEach((list, p) => {
                const pool = this.pools[p];
                for (const row of list) {
                    const id = row[PE.ID];
                    const ic = this.items[id];
                    const weight = f32(row[PE.WEIGHT]);
                    const ach = ic ? ic[IC.ACHIEVEMENT] : -1;
                    pool.entries.push({
                        id, weight, current: weight, decreaseBy: f32(row[PE.DECREASE]), removeOn: f32(row[PE.REMOVE_ON]),
                        unlocked: !!ic && (ach < 0 || this.achievementUnlocked(ach)),   // entry byte +0x14
                    });
                    pool.total = f32(pool.total + weight);
                }
            });
            const mt = new MT19937(a.seed);
            for (const pool of this.pools) {
                const e = pool.entries;
                for (let i = e.length - 1; i > 0; i--) {
                    const j = mt.next() % (i + 1);
                    if (j !== i) { const t = e[i]; e[i] = e[j]; e[j] = t; }
                }
            }
        }

        clone() {
            const c = Object.create(ItemPools.prototype);
            Object.assign(c, this);
            c.ctx = Object.assign({}, this.ctx);
            c.warnings = this.warnings.slice();
            c.removed = this.removed.slice();
            c.roomBlacklist = this.roomBlacklist.slice();
            c.pools = this.pools.map(p => Object.assign({}, p, { entries: p.entries.map(e => Object.assign({}, e)) }));
            return c;
        }

        /* ---------------------------------------------- Availability ---------------------------------------------- */

        /* PersistentGameData::Unlocked (VA 00929aa0) */
        achievementUnlocked(id) {
            if (id === ACH_NEVER) return false;
            if (id < 0 || id === 0) return true;
            if (id >= ACH_COUNT) return false;
            return this.ctx.unlocked ? !!this.ctx.unlocked(id) : true;
        }

        config(id) {
            return id >= 0 ? this.items[id] || null : null;
        }

        /* ItemConfig::Item::IsAvailable(flags = -1) (VA 007300d0) for collectibles. */
        isAvailable(id, checkAchievement = true) {
            const ic = this.config(id);
            if (!ic) return false;
            const ctx = this.ctx;
            if (ic[IC.FLAGS] & ITEM_FLAG_HIDDEN) return false;
            const tags = ic[IC.TAGS_LO] >>> 0;
            const collectible = isCollectibleKind(ic[IC.KIND]);
            if (collectible && ctx.challenge && (tags & TAG.NO_CHALLENGE)) return false;
            if (ctx.daily && (tags & TAG.NO_DAILY)) return false;
            if (ctx.greed && (tags & TAG.NO_GREED)) return false;
            if (collectible && !ctx.greed && ctx.stage > VANISHING_TWIN_LAST_STAGE && id === VANISHING_TWIN) return false;
            if (ctx.keeper && (tags & TAG.NO_KEEPER)) return false;
            if (ctx.lostBirthright && (tags & TAG.NO_LOST_BR)) return false;
            if (collectible) {
                const q = ic[IC.QUALITY];
                if (ctx.taintedLost && !(tags & TAG.OFFENSIVE)) return false;
                if (ctx.sacredOrb && (q < 2 || (q === SACRED_ORB_ROLLED_QUALITY && sacredOrbRejects(this.startSeed, id)))) return false;
                if (ctx.noTrinketMultiplier > 1 && q === 0) return false;
            }
            if (checkAchievement && !this.achievementUnlocked(ic[IC.ACHIEVEMENT])) return false;
            return true;
        }

        /* the per-entry filter of the weighted pick */
        entryAllowed(ic, id, flags) {
            if (!ic || !this.isAvailable(id)) return false;
            const kind = ic[IC.KIND];
            if ((flags & FLAG.NO_ACTIVES) && kind === KIND.ACTIVE) return false;
            if ((flags & FLAG.ONLY_ACTIVES) && kind !== KIND.ACTIVE) return false;
            if (flags & (QUALITY_FLAG_BASE << ic[IC.QUALITY])) return false;
            if ((flags & FLAG.NO_DEVIL_SACRIFICE) && (ic[IC.TAGS_HI] & TAG_HI_DEVIL_SACRIFICE)) return false;
            return true;
        }

        blocked(id) {
            return id >= 0 && id < this.removed.length && (this.removed[id] || this.roomBlacklist[id]);
        }

        /* --------------------------------------------- Weighted pick ---------------------------------------------- */

        /* FUN_00732fa0: weighted pick from one pool with a float32 target. Returns the entry or null. Decreases the
         * picked entry's weight (and removes it everywhere when it drops below RemoveOn) unless NO_DECREASE. */
        pick(pool, target, flags) {
            const entries = pool.entries;
            let repicks = (flags & FLAG.NO_ACTIVES) ? NO_ACTIVE_REPICKS : BASE_REPICKS;
            QUALITY_REPICK_BONUS.forEach((bonus, q) => { if (flags & (QUALITY_FLAG_BASE << q)) repicks += bonus; });
            let t = target;
            let sum = f32(0);
            let result = null;
            for (let i = 0; i < entries.length; i++) {
                const e = entries[i];
                sum = f32(sum + e.weight);
                if (!(sum > t)) continue;
                const frac = f32(f32(sum - t) / e.weight);
                const oneMinus = f32(ONE - frac);
                const ratio = f32(e.current / e.weight);
                const ic = this.config(e.id);
                const ok = this.entryAllowed(ic, e.id, flags);
                if (ratio > oneMinus && !this.blocked(e.id) && ok) { result = e; break; }
                if (repicks < 1) {
                    // "[warn] item pool ran out of repicks": first usable entry after this one (wrapping)
                    result = this.scanFrom(entries, i, flags, ic);
                    break;
                }
                // deterministic re-pick: the position inside the slot becomes the new target
                sum = f32(0);
                const total = pool.total;
                t = f32(total * frac);
                if (t === total) t = f32(total / RESCALE_DIVISOR);
                repicks--;
                i = -1;
            }
            if (result && result.current > 0 && !(flags & FLAG.NO_DECREASE)) {
                result.current = f32(result.current - result.decreaseBy);
                if (result.removeOn > result.current) {
                    result.current = 0;
                    this.markRemoved(result.id);
                }
            }
            return result;
        }

        /* the out-of-repicks scan; note the game checks the quality flags against the *first* item's quality */
        scanFrom(entries, start, flags, firstConfig) {
            const n = entries.length;
            for (let k = 1; k < n; k++) {
                const e = entries[(start + k) % n];
                if (!(e.current > 0) || this.blocked(e.id)) continue;
                const ic = this.config(e.id);
                if (!ic || !this.isAvailable(e.id)) continue;
                const kind = ic[IC.KIND];
                if ((flags & FLAG.NO_ACTIVES) && kind === KIND.ACTIVE) continue;
                if ((flags & FLAG.ONLY_ACTIVES) && kind !== KIND.ACTIVE) continue;
                if (firstConfig && (flags & (QUALITY_FLAG_BASE << firstConfig[IC.QUALITY]))) continue;
                return e;
            }
            return null;
        }

        /* -------------------------------------- Removing and restoring items -------------------------------------- */

        markRemoved(id) {
            if (id < 0 || this.ctx.challenge === CHALLENGE_CANTRIPPED) return;
            if (id === WAIT_WHAT) this.removeCollectible(BUTTER_BEAN);
            if (id < this.removed.length) this.removed[id] = 1;
        }

        /* ItemPool::RemoveCollectible (VA 00733ff0) – returns true if it was still available */
        removeCollectible(id) {
            if (id < 0) return true;
            if (this.ctx.challenge === CHALLENGE_CANTRIPPED) return false;
            if (id === WAIT_WHAT) this.removeCollectible(BUTTER_BEAN);
            if (id >= this.removed.length) return true;
            const was = !this.removed[id];
            this.removed[id] = 1;
            return was;
        }

        /* ItemPool::ResetCollectible (VA 007340b0): back into every pool at full weight – the game does this for
         * items a player loses to a reroll (D4, Tainted Eden's hits: EntityPlayer reroll, 005c88a0) and Genesis */
        resetCollectible(id) {
            if (id < 0) return;
            if (id < this.removed.length) {
                this.removed[id] = 0;
                this.roomBlacklist[id] = 0;
            }
            for (const pool of this.pools) {
                for (const e of pool.entries) if (e.id === id) e.current = e.weight;
            }
        }

        /* ItemPool::HasCollectible-like check used by boss rewards (VA 00732d00): not removed, not blacklisted,
         * available (ignoreLocks skips the achievement test) and not an active item while NO! is held. */
        canSpawn(id, ignoreLocks) {
            if (this.blocked(id)) return false;
            const ic = this.config(id);
            if (!this.isAvailable(id, !ignoreLocks)) return false;
            return !(this.ctx.noTrinket && ic && ic[IC.KIND] === KIND.ACTIVE);
        }

        resetRoomBlacklist() {
            this.roomBlacklist.fill(0);
        }

        /* ----------------------------------------- Drawing a collectible ------------------------------------------ */

        /* ItemPool::GetCollectible(pool, seed, flags, defaultItem, fallbackPool) (VA 00733610): one generator (seed,
         * shift 4), float32 target = RandomFloat × pool weight, weighted pick with re-picks, retry loop over locked
         * entries, empty-pool fallback (fallback pool, else Breakfast), Bible / Magic Skin / Rosary substitutions.
         * Returns the item id; info (optional object) receives { pool, source }. */
        getCollectible(poolType, seed, flags = 0, defaultItem = 0, fallbackPool = NO_POOL, info) {
            seed >>>= 0;
            if (poolType === NO_POOL || poolType < 0 || poolType >= POOL_COUNT || !seed) return 0;
            if (defaultItem < 0 || defaultItem > MAX_COLLECTIBLE_ID) defaultItem = 0;
            const decrease = !(flags & FLAG.NO_DECREASE);
            if (this.ctx.noTrinket) flags |= FLAG.NO_ACTIVES;
            const noActives = !!(flags & FLAG.NO_ACTIVES);
            this.lastPool = poolType;
            const pool = this.pools[poolType];
            const r = new IsaacRNG(seed, GET_COLLECTIBLE_SHIFT);
            let entry = this.pick(pool, f32(r.randomFloat() * pool.total), flags);
            let counter = RETRY_LIMIT;
            let item = 0;
            let found = false;
            while (entry) {
                if (entry.unlocked) {
                    found = counter !== 0;
                    break;
                }
                if (counter <= 0) { found = true; break; }
                counter--;
                r.next();
                entry = this.pick(pool, f32(unitFromState(r.seed) * pool.total), flags);
            }
            let source = 'pool';
            if (found) {
                item = entry.id;
                if (decrease && item < this.roomBlacklist.length) this.roomBlacklist[item] = 1;
                if (!this.blocked(THE_BIBLE) && !noActives && this.isAvailable(THE_BIBLE)) {
                    if (r.randomInt(Math.trunc(pool.total)) < pool.bibleUpgrades) {
                        if (decrease) this.roomBlacklist[THE_BIBLE] = 1;
                        item = THE_BIBLE;
                        source = 'bible';
                    }
                }
            } else if (defaultItem) {
                item = defaultItem;
                source = 'default';
            } else if (fallbackPool !== NO_POOL) {
                const sub = {};
                item = this.getCollectible(fallbackPool, seed, flags, 0, NO_POOL, sub);
                source = 'fallback:' + sub.source;
            } else {
                item = BREAKFAST;
                source = 'empty';
            }
            if (!(flags & FLAG.NO_SUBSTITUTES)) {
                if (this.magicSkinReplaces(seed)) { item = MAGIC_SKIN; source = 'magicSkin'; }
                const mult = this.ctx.rosaryBeadMultiplier;
                if (mult > 1 && r.randomInt(Math.trunc(pool.total)) < mult * ROSARY_BEAD_CHANCE_PER_MULTIPLIER) {
                    item = ROSARY;
                    source = 'rosaryBead';
                }
            }
            if (info) { info.pool = poolType; info.source = source; }
            return item;
        }

        /* FUN_007333f0: once Magic Skin was picked up and nobody holds it, it may come back in place of a pick. */
        magicSkinReplaces(seed) {
            const ctx = this.ctx;
            if (ctx.magicSkinPickups < 1 || ctx.magicSkinHeld) return false;
            const r = new IsaacRNG(seed, MAGIC_SKIN_SHIFT);
            if (r.randomFloat() < f32(f32(ctx.magicSkinPickups) * MAGIC_SKIN_CHANCE_PER_PICKUP)) return true;
            if (ctx.magicSkinOnFloor) return false;
            const n = Math.max(1, MAGIC_SKIN_GUARANTEE - ctx.magicSkinPickups);
            return r.next() % n === 0;
        }

        /* --------------------------------------------- Pool of a room --------------------------------------------- */

        /* Which room type's pool a room uses (FUN_007ebe20): boss rooms (The Fallen, Satanic Bible), treasure rooms
         * (Devil's Crown, Greed), boss challenge rooms. room: { type, subtype, stage, bossId, devilTreasure,
         * greedSecondTreasure } – stage = the room's .stb stage number, bossId = boss of the layout. */
        roomPoolType(room) {
            const ctx = this.ctx;
            let rt = room.type;
            if (rt === RT.BOSS) {
                if (room.bossId === FALLEN_BOSS_ID || ctx.satanicBible) rt = RT.DEVIL;
            } else if (rt === RT.TREASURE) {
                if (ctx.greed && room.greedSecondTreasure) rt = RT.BOSS;
                else if (room.devilTreasure || ctx.devilsCrown) rt = RT.DEVIL;
            } else if (rt === RT.CHALLENGE && room.subtype === BOSS_CHALLENGE_SUBTYPE) {
                rt = RT.BOSS;
            }
            return rt;
        }

        poolForRoom(room, seed) {
            let pool = poolForRoomType(this.roomPoolType(room), seed, this.ctx.greed);
            if (room.type === RT.DEFAULT && room.stage === HOME_STAGE && room.subtype === MOM_BEDROOM_SUBTYPE) {
                pool = POOL.MOMS_CHEST;
            }
            return pool;
        }

        /* Room::GetSeededCollectible(seed, noDecrease) (VA 007ec0a0): the room's pool, fallback treasure. */
        seededCollectible(seed, room, noDecrease, info) {
            let pool = this.poolForRoom(room, seed);
            if (pool === NO_POOL) pool = POOL.TREASURE;
            return this.getCollectible(pool, seed, noDecrease ? FLAG.NO_DECREASE : 0, 0, POOL.TREASURE, info);
        }

        name(id) {
            return (this.data.names && this.data.names[id]) || ('#' + id);
        }
    }

    /* --------------------------------------------------- Export --------------------------------------------------- */

    function createPools(startSeed, data, ctx, opts) {
        return new ItemPools(startSeed, data, ctx, opts);
    }

    const items = {
        createPools, ItemPools, itemPoolSeed, poolForRoomType, POOL, RT, KIND, FLAG, ROOM_POOL, GREED_ROOM_POOL,
        DEFAULT_CTX, NO_POOL, POOL_COUNT, IC,
    };

    const ns = root.TSA || (root.TSA = {});
    ns.items = items;
    if (typeof module !== 'undefined' && module.exports) module.exports = items;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
