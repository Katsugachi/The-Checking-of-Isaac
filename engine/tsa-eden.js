/* Isaac Seed Analyser – Eden's and Tainted Eden's random start (TSA.eden), plus the ItemPool's trinkets, cards, pills.
 * Matches isaac-ng.exe v1.9.7.17, verified against a real log (seed ZSW0 L3SE); all addresses: extract/notes/eden.md.
 * Loads as a classic script (window.TSA.eden), in a Web Worker and in Node. Data: data/tsa-eden-data.json. */
(function (root) {
    'use strict';

    /* ------------------------------------------------- Constants -------------------------------------------------- */

    const rng = root.TSA && root.TSA.rng || (typeof require === 'function' ? require('./tsa-rng.js') : null);
    const { IsaacRNG, f32, unitFromState, step } = rng;

    // seed chain
    const SEEDS_SHIFT_INDEX = 27;                // Seeds' own generator (the one rng.stageSeeds runs)
    const SEEDS_DRAWS_AFTER_PLAYER_INIT = 2;     // Game::Start: 1st → Game RNG, 2nd → ItemPool::Init seed
    const PLAYER_INIT_SHIFT_INDEX = 5;           // (1, 11, 16) – Player::Init's local generator
    const PLAYER_INIT_SEED_DRAW = 5;             // draws 1–4 seed the RNG banks, draw 5 = Entity InitSeed
    const EDEN_SHIFT_INDEX = 2;                  // (1, 5, 19) – InitStats and InitPostLevelInitStats

    // pocket item (InitPostLevelInitStats)
    const POCKET_TRINKET_ODDS = 3;               // draw % 3 == 0 → trinket
    const POCKET = { NONE: 'none', TRINKET: 'trinket', CARD: 'card', PILL: 'pill' };
    const EDEN_CARD_ARGS = { special: 25, rune: 0, suit: 0, nonCards: true };   // GetCard(seed, 25, 0, 0, 1)

    // collectibles
    const EDEN_ITEM_ROLLS = 100;                 // always 100 rolls, no early exit
    const SKIPPED_COLLECTIBLE_IDS = [43, 61, 235];   // hard-coded in the roll loop (ids that do not exist)
    const ITEM_TYPE = { PASSIVE: 1, ACTIVE: 3, FAMILIAR: 4 };
    const MAX_BLESSINGS = 2;                     // Eden's Blessing items granted per run start
    const SACRED_ORB = 691;                      // held: quality < 2 unavailable, quality 2 only 2 in 3 (other RNG)
    const SACRED_ORB_MIN_QUALITY = 2;
    const BLESSING_ROLLS = 100;                  // tries per blessing item

    // InitStats
    const RED_HEARTS_MASK = 3;                   // draw & 3 = red heart containers (full hearts)
    const HEART_TOTAL = 4;                       // soul = RandomInt(4 - red)
    const MIN_SOUL_WITHOUT_RED = 2;              // no red hearts and < 2 soul hearts → 2 soul hearts
    const PICKUP_ODDS = 3;                       // draw % 3 != 0 and the next draw odd → one pickup kind
    const PICKUP_KINDS = 3;
    const PICKUP_KIND = { COINS: 0, KEYS: 1, BOMBS: 2 };   // by draw % PICKUP_KINDS
    const MAX_COINS = 5;                         // coins = draw % 5 + 1
    const MAX_BOMBS = 2;                         // bombs = RandomInt(2) + 1
    // offset = RandomFloat * span - span / 2, all float32; draw order is the order of this list
    const STAT_OFFSETS = [
        { key: 'damage', span: 2, half: 1 },     // player +0x1554, added after the damage multiplier
        { key: 'speed', span: 0.3, half: 0.15 }, // +0x154c, per-character speed table entry
        { key: 'tears', span: 1.5, half: 0.75 }, // +0x1550, added to the tears-up sum (×0.68665 if negative)
        { key: 'range', span: 120, half: 60 },   // +0x1558, TearRange units (40 = one tile)
        { key: 'shotSpeed', span: 0.5, half: 0.25 },   // +0x155c
        { key: 'luck', span: 2, half: 1 },       // +0x1560
    ];

    // ItemPool trinkets
    const ITEMPOOL_SHIFT_INDEX = 3;              // (1, 9, 29) – ItemPool main RNG, one draw seeds the trinket RNG
    const TRINKET_SHIFT_INDEX = 2;               // ItemPool +0x664
    const TRINKET_RETRY_SHIFT_INDEX = 35;        // local retries in GetTrinket
    const GOLDEN_TRINKET_SHIFT_INDEX = 19;       // (3, 3, 26)
    const GOLDEN_TRINKET_ODDS = 50;
    const GOLDEN_TRINKET_FLAG = 0x8000;
    const TRINKET_PERFECTION = 145;              // never in the trinket pool
    const TRINKET_NO = 88;                       // "NO!": multiplier > 1 (golden) bans quality-0 collectibles

    // cards and pills
    const CARD_SHIFT_INDEX = 21;                 // (3, 3, 29)
    const CARD_TYPE = { TAROT: 0, SUIT: 1, RUNE: 2, SPECIAL: 3, OBJECT: 4, TAROT_REVERSE: 5 };
    const RUNE_SHARD = 55;                       // never drawn from the lists, fallback of the rune roll
    const MIN_RUNE_LIST = 6;                     // rune list is padded with "nothing" entries up to this length
    const RUNE_FALLBACK_ODDS = 5;
    const LAST_TAROT = 22;                       // tarot 1..22 may flip to reversed (id + 55)
    const REVERSED_OFFSET = 55;
    const REVERSED_ODDS = 7;
    const PILL_SHIFT_INDEX = 12;                 // (2, 7, 9)
    const PILL_COLORS = 13;                      // colours 1..13
    const GOLD_PILL = 14;
    const GOLD_PILL_ODDS = 140;
    const HORSE_PILL_ODDS = 70;
    const HORSE_PILL_FLAG = 0x800;
    const PILL_COLOR_NAMES = ['', 'Blue/Blue', 'White/Blue', 'Orange/Orange', 'White/White', 'Red dots/Red',
        'Pink/Red', 'Blue/Cadet blue', 'Yellow/Orange', 'Orange dots/White', 'White/Azure', 'Black/Yellow',
        'White/Black', 'White/Yellow', 'Gold'];

    // achievements (PersistentGameData byte 0x4C + id)
    const ACH = { GOLD_PILL: 603, HORSE_PILLS: 606, GOLDEN_TRINKETS: 617, EDEN: 81, TAINTED_EDEN: 483 };
    const NO_ACHIEVEMENT_NEEDED = 0;             // PersistentGameData::Unlocked (00929aa0): ids <= 0 always pass

    // flag bits written by extract/build-eden-data.js
    const FLAG = { NOEDEN: 1, HIDDEN: 2, NOGREED: 4, NODAILY: 8, NOCHALLENGE: 16, NOT_IN_GREED: 32 };

    /* ------------------------------------------------ Unlock state ------------------------------------------------ */
    // unlocks matter only through ItemConfig::IsAvailable: achievement per item/trinket/card, golden trinkets,
    // gold/horse pills, reversed tarot cards

    /* unlocked: undefined/null = everything unlocked; a function id → bool; a Set or array of unlocked ids; or a
     * byte array indexed by achievement id (PersistentGameData's own layout minus the 0x4C offset) */
    function unlockTest(unlocked) {
        if (unlocked == null) return () => true;
        if (typeof unlocked === 'function') return id => !!unlocked(id);
        if (unlocked instanceof Set) return id => unlocked.has(id);
        if (ArrayBuffer.isView(unlocked)) return id => !!unlocked[id];
        if (Array.isArray(unlocked)) {
            const set = new Set(unlocked);
            return id => set.has(id);
        }
        throw new TypeError('unlocked: expected function, Set, array or byte array');
    }

    /* ItemConfig::IsAvailable(-1) for a single-player run (VA 007300d0): hidden, mode tags, achievement */
    function available(flags, achievement, ctx) {
        if (flags & FLAG.HIDDEN) return false;
        if (ctx.greed && (flags & FLAG.NOGREED)) return false;
        if (ctx.daily && (flags & FLAG.NODAILY)) return false;
        return achievement <= NO_ACHIEVEMENT_NEEDED || ctx.isUnlocked(achievement);
    }

    /* Everything that depends on data + unlocks + mode but not on the seed; build once, reuse for many seeds.
     * options: { data, unlocked, greed, daily, collectibleCount } (collectibleCount overrides the data's for
     * item mods – the roll range depends on it) */
    function createContext(options) {
        const o = options || {};
        const data = o.data;
        if (!data || !data.collectibles) throw new Error('TSA.eden: options.data (tsa-eden-data.json) is required');
        const ctx = {
            isUnlocked: unlockTest(o.unlocked),
            greed: !!o.greed,
            daily: !!o.daily,
            collectibleCount: o.collectibleCount || data.collectibleCount,
            trinketCount: data.trinketCount,
        };
        // per collectible id: type (0 = cannot be rolled at all), quality
        ctx.itemType = new Uint8Array(ctx.collectibleCount);
        ctx.itemQuality = new Uint8Array(ctx.collectibleCount);
        for (const [id, type, ach, flags, quality] of data.collectibles) {
            if (id >= ctx.collectibleCount || SKIPPED_COLLECTIBLE_IDS.includes(id)) continue;
            if ((flags & FLAG.NOEDEN) || !available(flags, ach, ctx)) continue;
            ctx.itemType[id] = type;
            ctx.itemQuality[id] = quality;
        }
        ctx.trinketOk = new Uint8Array(ctx.trinketCount);
        for (const [id, ach, flags] of data.trinkets) {
            if (id !== TRINKET_PERFECTION && available(flags, ach, ctx)) ctx.trinketOk[id] = 1;
        }
        ctx.cards = new Map(data.cards.map(([id, type, ach, flags]) => [id, { type, ach, flags }]));
        ctx.cardCount = data.cardCount;
        ctx.cardOk = id => {
            const c = ctx.cards.get(id);
            if (!c || (ctx.greed && (c.flags & FLAG.NOT_IN_GREED))) return false;
            return c.ach <= NO_ACHIEVEMENT_NEEDED || ctx.isUnlocked(c.ach);
        };
        return ctx;
    }

    /* ------------------------------------------------- Seed chain ------------------------------------------------- */
    // Eden and Tainted Eden run the same code (player config id 9 or 30), so the run seed alone decides the kit:
    // playerInit seed → Player::Init's generator (shift 5): draws 1–4 seed the player's RNG banks, draw 5 is the
    // entity's InitSeed. InitStats and InitPostLevelInitStats each start RNG(InitSeed, 2), so their first draws are the
    // same.

    /* the player entity's InitSeed: 5th draw of RNG(playerInit seed, shift 5) */
    function playerInitSeed(startSeed) {
        const r = new IsaacRNG(rng.stageSeeds(startSeed).playerInit, PLAYER_INIT_SHIFT_INDEX);
        r.skip(PLAYER_INIT_SEED_DRAW - 1);
        return r.next();
    }

    /* ItemPool::Init's seed: two more draws of the start-seed generator after the player-init seed */
    function itemPoolSeed(startSeed) {
        const r = new IsaacRNG(rng.stageSeeds(startSeed).after, SEEDS_SHIFT_INDEX);
        r.skip(SEEDS_DRAWS_AFTER_PLAYER_INIT - 1);
        return r.next();
    }

    /* -------------------------------------------------- Trinkets -------------------------------------------------- */
    /* the run's ItemPool trinket list + RNG (ItemPool::Init VA 00734f30, ResetTrinkets 00736a90) */
    class TrinketPool {
        constructor(startSeed, ctx) {
            const main = new IsaacRNG(itemPoolSeed(startSeed), ITEMPOOL_SHIFT_INDEX);
            this.rng = new IsaacRNG(main.next(), TRINKET_SHIFT_INDEX);
            this.ctx = ctx;
            this.left = Uint8Array.from(ctx.trinketOk);
        }

        /* ItemPool::GetTrinket(false) (VA 00733ca0) → trinket id, | 0x8000 when golden; 0 if nothing is left */
        draw() {
            const size = this.ctx.trinketCount;
            const ok = i => this.left[i] === 1;
            let idx = this.rng.randomInt(size);
            let u = this.rng.seed;
            let found = -1;
            let tries = size >> 1;
            do {
                if (ok(idx)) { found = idx; break; }
                u = step(u, TRINKET_RETRY_SHIFT_INDEX);
                idx = size ? u % size : 0;
            } while (--tries > 0);
            if (found < 0) {                     // "GetTrinket: no tries left" – linear scan from a fresh draw
                let j = this.rng.randomInt(size);
                for (let k = 0; k < size && found < 0; k++) {
                    j = (j + 1) % size;
                    if (ok(j)) found = j;
                }
            }
            if (found < 0) return 0;
            this.left[found] = 0;
            const golden = this.ctx.isUnlocked(ACH.GOLDEN_TRINKETS)
                && step(this.rng.seed, GOLDEN_TRINKET_SHIFT_INDEX) % GOLDEN_TRINKET_ODDS === 0;
            return golden ? found | GOLDEN_TRINKET_FLAG : found;
        }
    }

    /* ---------------------------------------------- Cards and pills ----------------------------------------------- */
    /* ItemPool::GetCard (VA 00734180). args: { special, rune, suit, nonCards } = chances (1 in n, 0 = never;
     * rune -1 = always roll runes) and whether "object" cards join the special list. */
    function getCard(seed, ctx, args) {
        const { special, rune, suit, nonCards } = args;
        const lists = { tarot: [], suit: [], rune: [], special: [] };
        for (let id = 1; id < ctx.cardCount; id++) {
            const c = ctx.cards.get(id);
            if (!c || id === RUNE_SHARD || !ctx.cardOk(id)) continue;
            if (c.type === CARD_TYPE.TAROT) lists.tarot.push(id);
            else if (c.type === CARD_TYPE.SUIT && suit) lists.suit.push(id);
            else if (c.type === CARD_TYPE.RUNE && rune) lists.rune.push(id);
            else if (c.type === CARD_TYPE.SPECIAL && special) lists.special.push(id);
            else if (c.type === CARD_TYPE.OBJECT && special && nonCards) lists.special.push(id);
        }
        if (lists.rune.length || rune === -1) while (lists.rune.length < MIN_RUNE_LIST) lists.rune.push(0);
        const runeOdds = rune === -1 ? 1 : rune;
        const r = new IsaacRNG(seed, CARD_SHIFT_INDEX);
        const pick = list => list[r.randomInt(list.length)];
        let card = 0;
        if (special && r.next() % special === 0 && lists.special.length) card = pick(lists.special);
        if (!card && runeOdds && r.next() % runeOdds === 0 && lists.rune.length) {
            card = pick(lists.rune);
            if (!card && (runeOdds === 1 || r.randomInt(RUNE_FALLBACK_ODDS) === 0)) return RUNE_SHARD;
        }
        if (!card && suit && r.next() % suit === 0 && lists.suit.length) card = pick(lists.suit);
        if (!card) {
            if (!lists.tarot.length) return 0;   // "No unlocked cards/runes to pick from!"
            card = lists.tarot[r.next() % lists.tarot.length];
        }
        if (card >= 1 && card <= LAST_TAROT && r.next() % REVERSED_ODDS === 0 && ctx.cardOk(card + REVERSED_OFFSET)) {
            card += REVERSED_OFFSET;
        }
        return card;
    }

    /* ItemPool::GetPill (VA 00734900) → pill colour (1..13, 14 gold), | 0x800 for a horse pill */
    function getPill(seed, ctx) {
        const r = new IsaacRNG(seed, PILL_SHIFT_INDEX);
        let color = r.next() % PILL_COLORS + 1;
        if (r.next() % GOLD_PILL_ODDS === 0 && ctx.isUnlocked(ACH.GOLD_PILL)) color = GOLD_PILL;
        if (r.next() % HORSE_PILL_ODDS === 0 && ctx.isUnlocked(ACH.HORSE_PILLS)) color |= HORSE_PILL_FLAG;
        return color;
    }

    function describePill(pill) {
        return { color: pill & ~HORSE_PILL_FLAG, horse: !!(pill & HORSE_PILL_FLAG), gold: (pill & ~HORSE_PILL_FLAG) === GOLD_PILL,
            name: PILL_COLOR_NAMES[pill & ~HORSE_PILL_FLAG] || '' };
    }

    /* ------------------------------------ InitStats (VA 007bbbd0, Eden branch) ------------------------------------ */
    // hearts, soul hearts, one pickup kind, six float32 stat offsets. Never random: black/bone/eternal/golden hearts,
    // more than one pickup kind. Hearts are full hearts (red = filled containers).
    function initStats(initSeed) {
        const r = new IsaacRNG(initSeed, EDEN_SHIFT_INDEX);
        const red = r.next() & RED_HEARTS_MASK;
        let soul = r.randomInt(HEART_TOTAL - red);
        if (red === 0 && soul < MIN_SOUL_WITHOUT_RED) soul = MIN_SOUL_WITHOUT_RED;
        const out = { hearts: { red, soul, black: 0 }, coins: 0, bombs: 0, keys: 0, stats: {} };
        // one pickup kind; the stat rolls continue from whatever this branch drew last
        if (r.next() % PICKUP_ODDS !== 0 && (r.next() & 1)) {
            const kind = r.next() % PICKUP_KINDS;
            if (kind === PICKUP_KIND.COINS) out.coins = r.randomInt(MAX_COINS) + 1;
            else if (kind === PICKUP_KIND.KEYS) out.keys = 1;
            else out.bombs = r.randomInt(MAX_BOMBS) + 1;
        }
        // RandomFloat · span − span/2 in SSE single precision (span 2 is compiled as f + f: same result)
        for (const { key, span, half } of STAT_OFFSETS) {
            const f = unitFromState(r.next());
            out.stats[key] = f32(f32(f * f32(span)) - f32(half));
        }
        return out;
    }

    /* ----------------------------- InitPostLevelInitStats (VA 007bc740, Eden branch) ------------------------------ */
    // pocket item (trinket 1/3, card 1/6, pill 1/6, nothing 1/3; never a rune, soul stone or playing card), then 100
    // rolls over every collectible id: the first available active and the first available passive/familiar win
    function rollItem(r, ctx, accept) {
        const id = r.randomInt(ctx.collectibleCount - 1) + 1;
        const type = ctx.itemType[id];
        return type && accept(id, type) ? id : 0;
    }

    function edenStart(startSeed, options) {
        const o = options || {};
        const ctx = o.context || createContext(o);
        const initSeed = playerInitSeed(startSeed);
        const out = Object.assign({ startSeed: startSeed >>> 0, tainted: !!o.tainted, initSeed }, initStats(initSeed));
        out.pocket = POCKET.NONE;
        out.trinket = null;
        out.card = 0;
        out.pill = null;
        out.rune = 0;                            // GetCard is called with rune chance 0: Eden never starts with a rune

        const r = new IsaacRNG(initSeed, EDEN_SHIFT_INDEX);
        if (r.next() % POCKET_TRINKET_ODDS === 0) {
            out.pocket = POCKET.TRINKET;
            const t = new TrinketPool(startSeed, ctx).draw();
            out.trinket = t ? { id: t & ~GOLDEN_TRINKET_FLAG, golden: !!(t & GOLDEN_TRINKET_FLAG) } : null;
        } else if ((r.next() & 1) === 0) {
            const isPill = r.next() & 1;
            const seed = r.next();
            if (isPill) {
                out.pocket = POCKET.PILL;
                out.pill = describePill(getPill(seed, ctx));
            } else {
                out.pocket = POCKET.CARD;
                out.card = getCard(seed, ctx, EDEN_CARD_ARGS);
            }
        }

        // a golden "NO!" is already held during the rolls and bans quality-0 items (IsAvailable flag 4)
        const noQualityZero = !!(out.trinket && out.trinket.id === TRINKET_NO && out.trinket.golden);
        const qualityOk = id => !noQualityZero || ctx.itemQuality[id] > 0;
        let active = 0;
        let passive = 0;
        for (let i = 0; i < EDEN_ITEM_ROLLS; i++) {
            const id = rollItem(r, ctx, qualityOk);
            if (!id) continue;
            if (ctx.itemType[id] === ITEM_TYPE.ACTIVE) { if (!active) active = id; } else if (!passive) passive = id;
        }
        out.active = active;
        out.passive = passive;

        // Eden's Blessing: the same RNG keeps rolling after Eden's own items
        Object.assign(out, rollBlessings(r, ctx, o.blessings, { hasActive: !!active, qualityOk, sacredOrb: passive === SACRED_ORB }));
        return out;
    }

    /* Eden's Blessing (InitPostLevelInitStats, any character; not in challenges, daily runs or online): `count` items
     * (at most 2) from InitPostLevelInitStats' RNG as it stands, up to 100 rolls each over every collectible id with
     * Eden's filters; an active only while the player holds none (the starting items are added before).
     * st: { hasActive, qualityOk(id), sacredOrb } */
    function rollBlessings(r, ctx, count, st) {
        const out = { blessings: [], blessingsUncertain: false };
        let hasActive = !!st.hasActive;
        let sacredOrb = !!st.sacredOrb;
        const accept = (id, type) => {
            if (!st.qualityOk(id) || (type === ITEM_TYPE.ACTIVE && hasActive)) return false;
            if (sacredOrb && ctx.itemQuality[id] <= SACRED_ORB_MIN_QUALITY) {
                if (ctx.itemQuality[id] < SACRED_ORB_MIN_QUALITY) return false;
                out.blessingsUncertain = true;  // the 2-in-3 roll uses an RNG this module does not track
            }
            return true;
        };
        const n = Math.min(count | 0, MAX_BLESSINGS);
        for (let b = 0; b < n; b++) {
            for (let t = 0; t < BLESSING_ROLLS; t++) {
                const id = rollItem(r, ctx, accept);
                if (!id) continue;
                out.blessings.push(id);
                if (ctx.itemType[id] === ITEM_TYPE.ACTIVE) hasActive = true;
                if (id === SACRED_ORB) sacredOrb = true;
                break;
            }
        }
        return out;
    }

    /* Eden's Blessing for a character other than Eden: InitPostLevelInitStats' RNG(InitSeed, 2) has drawn nothing
     * when the blessing rolls start (only Eden's branch draws before them). options: { data, unlocked, context,
     * count, hasActive (a starting active in the first slot) } → { blessings: [ids], blessingsUncertain } */
    function blessingItems(startSeed, options) {
        const o = options || {};
        const ctx = o.context || createContext(o);
        const r = new IsaacRNG(playerInitSeed(startSeed), EDEN_SHIFT_INDEX);
        return rollBlessings(r, ctx, o.count, { hasActive: !!o.hasActive, qualityOk: () => true, sacredOrb: false });
    }

    /* ------------------------------------------------ Shown stats ------------------------------------------------- */

    /* Item-less stat sheet the HUD shows for these offsets (EvaluateItems VA 00763570; double maths, display only):
     * damage 3.5 + d, speed 1 + s, shot speed 1 + v, luck l, range (260 + r) / 40 tiles,
     * tears 30 / (MaxFireDelay + 1) with x = t (t · 0.68665 when t < 0) and
     * MaxFireDelay = max(5, 16 − 6·sqrt(max(0, 1.3·x + 1)) − 6·min(0, x)). */
    const BASE = { DAMAGE: 3.5, SPEED: 1, SHOT_SPEED: 1, RANGE_UNITS: 260, UNITS_PER_TILE: 40,
        NEGATIVE_TEARS_SCALE: 0.6866549849510193, TEARS_MULT: 1.3, FIRE_DELAY_BASE: 16, FIRE_DELAY_MULT: 6,
        MIN_FIRE_DELAY: 5, FRAMES_PER_SECOND: 30 };
    function displayStats(stats) {
        const x = stats.tears < 0 ? stats.tears * BASE.NEGATIVE_TEARS_SCALE : stats.tears;
        const delay = Math.max(BASE.MIN_FIRE_DELAY, BASE.FIRE_DELAY_BASE
            - BASE.FIRE_DELAY_MULT * Math.sqrt(Math.max(0, BASE.TEARS_MULT * x + 1)) - BASE.FIRE_DELAY_MULT * Math.min(0, x));
        return {
            damage: BASE.DAMAGE + stats.damage,
            speed: BASE.SPEED + stats.speed,
            tears: BASE.FRAMES_PER_SECOND / (delay + 1),
            range: (BASE.RANGE_UNITS + stats.range) / BASE.UNITS_PER_TILE,
            shotSpeed: BASE.SHOT_SPEED + stats.shotSpeed,
            luck: stats.luck,
        };
    }

    /* --------------------------------------------------- Export --------------------------------------------------- */

    const eden = {
        edenStart, blessingItems, createContext, displayStats, playerInitSeed, itemPoolSeed, TrinketPool, getCard, getPill, describePill,
        initStats, POCKET, CARD_TYPE, ITEM_TYPE, ACH, PILL_COLOR_NAMES, GOLDEN_TRINKET_FLAG, HORSE_PILL_FLAG,
        EDEN_CARD_ARGS, STAT_OFFSETS,
    };

    const ns = root.TSA || (root.TSA = {});
    ns.eden = eden;
    if (typeof module !== 'undefined' && module.exports) module.exports = eden;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
