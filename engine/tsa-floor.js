/* Isaac Seed Analyser – one floor from Level::Init to the finished map (TSA.floor), following the binary specification
 * extract/notes/floorgen-spec.md (§ numbers in the comments). `p` (player/save state) is described in TSA.run
 * DEFAULT_SETTINGS. Loads as a classic script (window.TSA.floor), in a Web Worker and in Node. */
(function (root) {
    'use strict';

    const T = root.TSA || {};
    const rng = T.rng || require('./tsa-rng.js');
    const geo = T.geo || require('./tsa-geometry.js');
    const { IsaacRNG, f32, unitFromState, step } = rng;

    /* --------------------------------------------- RNG shift indices ---------------------------------------------- */
    const LEVEL_SHIFT = 35;
    const BOSS_CONFIG_SHIFT = 39;
    const SUPER_SECRET_SHIFT = 9;
    const SHOP_SHIFT = 19;
    const ANGEL_SHIFT = 20;
    const CURSE_ROOM_SHIFT = 66;
    const SECRET_NEXT_SHIFT = 1;
    const ULTRA_SHIFT = 71;
    const KNIFE_SHIFT = 34;
    const CONVERT_SHIFT = 41;
    const DESCRIPTOR_SHIFT = 12;                  // place_room: assign seed → decoration, spawn, award
    const DESCRIPTOR_EXTRA_SHIFT = 66;

    /* ------------------------------------------- Room types and curses -------------------------------------------- */
    const RT = {
        DEFAULT: 1, SHOP: 2, ERROR: 3, TREASURE: 4, BOSS: 5, MINIBOSS: 6, SECRET: 7, SUPERSECRET: 8, ARCADE: 9,
        CURSE: 10, CHALLENGE: 11, LIBRARY: 12, SACRIFICE: 13, DEVIL: 14, ANGEL: 15, DUNGEON: 16, BOSSRUSH: 17,
        ISAACS: 18, BARREN: 19, CHEST: 20, DICE: 21, BLACK_MARKET: 22, PLANETARIUM: 24, ULTRASECRET: 29,
    };
    const CURSE = { DARKNESS: 1, LABYRINTH: 2, LOST: 4, UNKNOWN: 8, CURSED: 16, MAZE: 32, BLIND: 64, GIANT: 128 };
    const CURSE_CHOICES = 6;

    /* ---------------------------- Achievements, items and flags read by the generator ----------------------------- */
    const ACH = {
        WOMB: 4, EVERYTHING_TERRIBLE: 33, STORE_1: 151, STORE_2: 152, STORE_3: 153, STORE_4: 154,
        PLANETARIUM: 406, FORGOTTEN: 390, STRANGE_DOOR: 635,
    };
    const ITEM = { BLACK_CANDLE: 260, VOODOO_HEAD: 599, LUNA: 589, KNIFE_PIECE_1: 626, CRYSTAL_BALL: 158, MAGIC_8_BALL: 194, SAUSAGE: 669 };
    const FLAG = { DEVIL_VISITED: 6, BOOK_PICKED_UP: 8, GREED: 15, SUPER_GREED: 16, ULTRA_PRIDE: 32 };
    const SIN_FLAGS = [[9, 2, 9], [10, 3, 10], [11, 1, 8], [12, 0, 7], [13, 5, 12], [14, 6, 13]];   // flag, normal, super
    const ULTRA_PRIDE_SUBTYPE = 14;
    const SIN_FLAG_BY_SUBTYPE = { 2: 9, 9: 9, 3: 10, 10: 10, 1: 11, 8: 11, 0: 12, 7: 12, 5: 13, 12: 13, 6: 14, 13: 14, 14: 32 };

    /* ------------------------------------------ Numbers from the binary ------------------------------------------- */
    const CURSE_RATE = { BASE: [80, 40], WOMB: [30, 20], TERRIBLE: [10, 6], FREQUENT: [5, 3] };   // [normal, hard]
    const XL_FACTOR = 1.8;
    const XL_MAX_ROOMS = 45;
    const ROOM_CAP = 20;
    const LOST_EXTRA_ROOMS = 4;
    const VOID_BASE_ROOMS = 50;
    const VOID_EXTRA_DEAD_ENDS = 2;
    const ALT_ROOM_REDUCTION = 3;
    const WIDE_WINDOW = [1, 15];
    const MIN_CANDIDATES = 20;
    const DOUBLE_ROOM_VARIANT_MIN = 3700;
    const DOUBLE_ROOM_VARIANT_END = 3850;
    const DOUBLE_TROUBLE_BLOCK = 50;
    const BOSS_CONFIG_RETRIES = 50;
    const SPECIAL_STAGE = 0;
    const BLUE_WOMB_STAGE = 13;
    const VOID_STAGES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17];
    const VOID_MAX_DIFFICULTY = 20;
    const VOID_EXTRA_BOSSES_MIN = 5;
    const VOID_EXTRA_BOSSES_SPREAD = 4;
    const VOID_BOSS_IDS = [0, 5, 7, 8, 11, 12, 15, 16, 19, 22, 24, 25, 30, 31, 33, 35, 38, 39, 40, 41, 42, 46, 48, 49, 51, 53, 54, 58, 59, 66, 68];
    const VOID_REQUIRED_BOSSES = 5;
    const START_VARIANT = 2;
    const RARE_TREASURE = 100;
    const RARE_SHOP_MASK = 0xFF;
    const PLANETARIUM_BASE = 0.01;
    const PLANETARIUM_PER_TREASURE = 0.2;
    const PLANETARIUM_ITEM_BONUS = { [ITEM.MAGIC_8_BALL]: 0.15, [ITEM.CRYSTAL_BALL]: 0.15, [ITEM.SAUSAGE]: 0.069 };
    const CRYSTAL_BALL_SKIP_BONUS = 1.0;
    const DICE_FIRST = 50;
    const DICE_KEYS = 5;
    const SACRIFICE_GATE = 7;
    const LIBRARY_GATE = 20;
    const MINIBOSS_DIFFICULTY_LATE = 10;
    const ULTRA_PRIDE_CHANCE = 10;
    const CHEST_FIRST = 10;
    const CHEST_KEYS = 3;
    const BEDROOM_GATE = 50;
    const BEDROOM_LOW_HEALTH = 5;
    const ARCADE_COINS = 5;
    const CHEST_MIN_KEYS = 2;
    const MIRROR_SUBTYPE = 34;
    const KNIFE_SUBTYPE = 10;
    const MINES_STAGE = 29;
    const DOWNPOUR_STAGE = 27;
    const STRANGE_DOOR_CELL = [6, 5];
    const TKEEPER_SHOP_OFFSET = 100;
    const SHOP_RARE_GOOD = 10;
    const SHOP_RARE_BAD = 11;
    const MOTHER_SUBTYPE = 88;
    const MEGA_SATAN_SUBTYPE = 55;
    const DOUBLE_TROUBLE_LOCKS = [[20, 20, 16], [21, 21, 17], [19, 19, 18], [42, 42, 68], [57, 66, 346], [67, 72, 347]];

    /* ------------------------------------------- Floor inputs (§1–§2.1) ------------------------------------------- */

    function isAlt(type) {
        return type === 4 || type === 5;
    }

    /* Level::get_room_config_stage (0082d030), normal game mode */
    function roomConfigStage(stage, type) {
        if (stage === 13) return 35;
        if (stage > 8) {
            if (stage === 9) return type === 4 ? 36 : 13;
            if (stage === 12) return 26;
            return type + (stage - 3) * 2;
        }
        if (type === 4) return ((stage - 1) & ~1) + 27;
        const half = (stage - 1) >> 1;
        if (type === 5) return half * 2 + 28;
        return type + 1 + half * 3;
    }

    function curseRate(p) {
        const col = p.hard ? 1 : 0;
        let r = CURSE_RATE.BASE[col];
        if (p.ach(ACH.WOMB)) r = CURSE_RATE.WOMB[col];
        if (p.ach(ACH.EVERYTHING_TERRIBLE)) r = CURSE_RATE.TERRIBLE[col];
        if (p.isaacKilled || p.daily) r = CURSE_RATE.FREQUENT[col];
        return r;
    }

    function canHaveLabyrinth(stage, p) {
        return p.challenge !== 44 && (stage & 1) === 1 && stage < 8 && !p.greed;
    }

    function altHalves(stage, type, xl, p) {
        if (!isAlt(type) || p.greed) return { first: false, second: false };
        return { first: stage === 2 || (stage === 1 && xl), second: stage === 4 || (stage === 3 && xl) };
    }

    // The curse stream forks after two level draws. Its next roll also sets Hard room count parity.
    function rollCurse(stage, level, p) {
        let R = curseRate(p);
        if (stage === 1 && !p.ach(ACH.EVERYTHING_TERRIBLE)) R = 0;
        const C = level.clone();
        let curse = 0;
        if (stage !== 13 && R > 0 && !p.owns(ITEM.BLACK_CANDLE) && !p.noCurses) {
            if (C.next() % R === 0) {
                switch (C.next() % CURSE_CHOICES) {
                    case 0: if (canHaveLabyrinth(stage, p)) curse = CURSE.LABYRINTH; break;
                    case 1: if (!p.greed && p.challenge !== 44) curse = CURSE.LOST; break;
                    case 2: curse = CURSE.DARKNESS; break;
                    case 3: curse = CURSE.UNKNOWN; break;
                    case 4: if (!p.greed) curse = CURSE.MAZE; break;
                    default: if (!p.daily) curse = CURSE.BLIND;
                }
            }
        }
        if (stage === 9) curse &= ~CURSE.DARKNESS;
        return { curse, curseRate: R, parity: C.next() };
    }

    /* Level::Init + generate_dungeon inputs (§1.1–§2.1): curse roll, room count, dead ends, difficulty window, allowed
     * shapes, generator seed. rooms = TSA.roomConfig.RoomConfig of the run */
    function initFloor(stage, type, stageSeed, p, rooms) {
        const L = new IsaacRNG(stageSeed, LEVEL_SHIFT);
        L.skip(2);
        const { curse, curseRate: R, parity } = rollCurse(stage, L, p);
        const xl = (curse & CURSE.LABYRINTH) !== 0;
        const halves = altHalves(stage, type, xl, p);
        let base = Math.min(ROOM_CAP, Math.trunc(stage * 10 / 3) + 5 + (L.next() & 1));
        if (halves.first || halves.second) base -= ALT_ROOM_REDUCTION;
        let target = xl ? Math.min(XL_MAX_ROOMS, Math.trunc(base * XL_FACTOR)) : (curse & CURSE.LOST ? base + LOST_EXTRA_ROOMS : base);
        if (stage === 12) target = L.next() % 5 + VOID_BASE_ROOMS;
        if (p.hard) target += 2 + (parity & 1);
        let deadEnds = (stage !== 1 ? 1 : 0) + (xl ? 6 : 5);
        if (stage === 12) deadEnds += VOID_EXTRA_DEAD_ENDS;
        if (p.owns(ITEM.VOODOO_HEAD)) deadEnds++;
        if (halves.first || halves.second) deadEnds++;
        const generatorSeed = L.next();
        const even = (stage & 1) === 0;
        let win;
        if (stage === 12) win = [5, 15];
        else if (xl || stage >= 9) win = p.hard ? [5, 15] : [1, 10];
        else if (p.hard) win = even ? [10, 15] : [5, 10];
        else win = even ? [5, 10] : [1, 5];
        const rcs = roomConfigStage(stage, type);
        const stages = stage === 12 ? VOID_STAGES : [rcs];
        let shapes = rooms.shapesInWindow(stages, win[0], win[1]);
        if (shapes.count < MIN_CANDIDATES) {
            win = WIDE_WINDOW.slice();
            shapes = rooms.shapesInWindow(stages, win[0], win[1]);
        }
        return {
            stageSeed, rcs, curse, xl, target, deadEnds, generatorSeed, minDifficulty: win[0], maxDifficulty: win[1],
            shapeMask: shapes.mask & geo.ALL_SHAPES_MASK, halves, curseRate: R, levelState: L.seed,
        };
    }

    /* --------------------------------------------- Room seeds (§4.1) ---------------------------------------------- */
    // every placed room keeps the seed it was assigned with and the descriptor seeds derived from it; the SpawnSeed is
    // what the game logs as "SpawnRNG seed" and what TSA.spawn needs for the items

    /* descriptor seeds of a room assigned with `seed` (place_room, §4.1) */
    function descriptorSeeds(seed) {
        const r = new IsaacRNG(seed, DESCRIPTOR_SHIFT);
        const decoration = r.next();
        const spawn = r.next();
        const award = r.next();
        return { assign: seed >>> 0, decoration, spawn, award };
    }

    /* same three outputs straight from a live RNG (off-grid rooms, §4.3) */
    function liveSeeds(r) {
        const decoration = r.next();
        const spawn = r.next();
        const award = r.next();
        return { assign: 0, decoration, spawn, award };
    }

    function bossLocked(subtype, ach) {
        for (const l of DOUBLE_TROUBLE_LOCKS) if (subtype >= l[0] && subtype <= l[1]) return !ach(l[2]);
        return false;
    }

    /* GetPlanetariumChance (§3.6.1) */
    function planetariumChance(stage, type, p) {
        const abs = stage + (isAlt(type) ? 1 : 0);
        const lens = p.telescopeLens || false;
        if (stage > 10 || (stage > 6 && !lens) || (stage > 8 && !p.telescopeLensGold && !p.owns(439))) return 0;
        let c = PLANETARIUM_BASE;
        if (!p.planetariumsEntered) {
            if (p.treasureEntered < abs - 1) {
                c = f32(f32((abs - 1 - p.treasureEntered) * PLANETARIUM_PER_TREASURE) + PLANETARIUM_BASE);
                if (p.owns(ITEM.CRYSTAL_BALL)) c = f32(c + CRYSTAL_BALL_SKIP_BONUS);
            }
            for (const id of Object.keys(PLANETARIUM_ITEM_BONUS)) if (p.owns(+id)) c = f32(c + PLANETARIUM_ITEM_BONUS[id]);
        }
        return Math.min(1, Math.max(PLANETARIUM_BASE, c));
    }

    /* --------------------------------------------- Special rooms (§3) --------------------------------------------- */

    /* Level::place_post_topology_rooms, one attempt after a usable topology: boss, super secret, shop, treasure,
     * planetarium, dice/sacrifice, library, curse room, mini boss, challenge, vault/arcade, bedroom, alt-path rooms,
     * secret, ultra secret, ordinary rooms, off-grid rooms. ctx: { run (run-wide state: room weights, boss pools,
     * game-state flags), stage, type, init, p, L, g, topologyNonDeadEnds }. Returns { boss, extraBosses, rooms
     * (generator rooms with configs and seeds), offGrid, notes } or null when the game would throw the attempt away. */
    function postTopology(ctx) {
        const { run, stage, type, init, p, L, g } = ctx;
        const rcs = init.rcs;
        const configs = run.roomConfig;
        const abs = stage + (isAlt(type) ? 1 : 0);
        const assigned = new Map();
        let shopRoom = null;
        let secretRoom = null;
        const assign = (id, e, seed, why) => {
            const r = g.rooms[id];
            r.type = e.type;
            r.variant = e.variant;
            r.subtype = e.subtype;
            r.config = e;
            r.seeds = descriptorSeeds(seed);
            if (why) r.why = why;
            assigned.set(id, e);
        };
        const sel = q => configs.select(q);
        const selS = (q, stageB) => sel(q) || sel(Object.assign({}, q, { stage: stageB, stages: null }));
        const result = { boss: null, extraBosses: [], rooms: g.rooms, notes: [] };
        const stageQuery = stage === 12 ? { stages: VOID_STAGES } : {};

        /* ----------------------------------------------- §3.1 Boss ------------------------------------------------ */
        const selectBossConfig = (b, seed) => {
            const priv = new IsaacRNG(seed, BOSS_CONFIG_SHIFT);
            if (b.id < 0) {
                const base = -b.id;
                for (let left = BOSS_CONFIG_RETRIES; ; left--) {
                    const e = sel({ seed: priv.next(), stage: SPECIAL_STAGE, type: RT.BOSS, minVariant: base, maxVariant: base + DOUBLE_TROUBLE_BLOCK - 1 });
                    if (left < 1 || !e) return e;
                    if (!bossLocked(e.subtype, p.ach)) return e;
                }
            }
            for (let left = BOSS_CONFIG_RETRIES; ; left--) {
                const e = sel({ seed: priv.next(), stage: SPECIAL_STAGE, type: RT.BOSS, subtype: b.id });
                if (!e) return fail(ctx, 1);
                if (!(e.variant >= DOUBLE_ROOM_VARIANT_MIN && e.variant < DOUBLE_ROOM_VARIANT_END) || left <= 0) return e;
            }
        };
        const boss = run.bossPools.select(stage, type, rcs, run.bossCtx);
        result.boss = boss;
        const bossSeed = L.next();
        const bossEntry = selectBossConfig(boss, bossSeed);
        if (!bossEntry) return fail(ctx, 2);
        const bossRoom = g.takeBossRoom(bossEntry);
        if (bossRoom < 0) return fail(ctx, 3);
        assign(bossRoom, bossEntry, bossSeed);
        let lastBoss = bossRoom;
        if (stage === 12) {
            const n = L.next() % VOID_EXTRA_BOSSES_SPREAD + VOID_EXTRA_BOSSES_MIN;
            const list = VOID_BOSS_IDS.slice();
            for (let i = list.length - 1; i > 0; i--) {
                const j = L.next() % (i + 1);
                const t = list[i];
                list[i] = list[j];
                list[j] = t;
            }
            lastBoss = -1;
            for (let k = 0; k < n; k++) {
                const seed = L.next();
                const e = list[k] ? selectBossConfig({ id: list[k] }, seed) : null;
                if (!e) return fail(ctx, 4);
                const id = g.takeEndRoom(e);
                if (id < 0) {
                    if (k < VOID_REQUIRED_BOSSES) return fail(ctx, 5);
                    break;
                }
                assign(id, e, seed);
                result.extraBosses.push({ id: list[k], room: id });
                lastBoss = id;
            }
        } else if (init.xl) {
            const pending = g.addExtraBossRoom(bossRoom, bossEntry.doors);
            const saved = L.seed;
            const second = run.bossPools.select(stage + 1, type, roomConfigStage(stage + 1, type), run.bossCtx);
            const seed2 = L.next();
            const e2 = selectBossConfig(second, seed2);
            if (!e2 || pending < 0 || !g.reshapeEndRoom(pending, e2.shape, e2.doors)) return fail(ctx, 6);
            assign(pending, e2, seed2);
            result.extraBosses.push({ id: second.id, room: pending, special: second.special });
            L.setSeed(saved, LEVEL_SHIFT);
            lastBoss = pending;
        }
        if (lastBoss >= 0) g.blockAround(lastBoss);

        /* ------------------------------------------- §3.2 Super secret -------------------------------------------- */
        {
            const P9 = new IsaacRNG(L.next(), SUPER_SECRET_SHIFT);
            const count = p.owns(ITEM.LUNA) ? 2 : 1;
            for (let i = 0; i < count; i++) {
                const e = sel({ seed: P9.next(), stage: SPECIAL_STAGE, type: RT.SUPERSECRET });
                const id = e ? g.takeEndRoom(e) : -1;
                if (id < 0) {
                    if (i === 0) return fail(ctx, 7);
                    break;
                }
                assign(id, e, P9.seed);
            }
        }
        const S = L.next();                                         // §3.3

        /* ----------------------------------------------- §3.4 Shop ------------------------------------------------ */
        if (stage < 7 && !(p.victoryLaps >= 3)) {
            const a = 1 + (p.ach(ACH.STORE_1) ? 1 : 0) + (p.ach(ACH.STORE_3) ? 1 : 0);
            const b = 1 + (p.ach(ACH.STORE_2) ? 1 : 0) + (p.ach(ACH.STORE_4) ? 1 : 0);
            const P19 = new IsaacRNG(L.next(), SHOP_SHIFT);
            let lvl = P19.next() % a;
            lvl += P19.next() % b;
            const r3 = P19.next();
            if ((r3 & 1) === 0 || !p.hard) lvl = a + b - 2;
            const lb = P19.next() & RARE_SHOP_MASK;
            if (lb === 0) lvl = SHOP_RARE_BAD;
            else if (lb === 1 && lvl >= 2) lvl = SHOP_RARE_GOOD;
            if (p.taintedKeeper) lvl += TKEEPER_SHOP_OFFSET;
            const seed = L.next();
            const e = sel({ seed, stage: SPECIAL_STAGE, type: RT.SHOP, subtype: lvl });
            const id = e ? g.takeEndRoom(e) : -1;
            if (id < 0) return fail(ctx, 8);
            assign(id, e, seed);
            shopRoom = g.rooms[id];
        }

        /* --------------------------------------------- §3.5 Treasure ---------------------------------------------- */
        if (stage < 7) {
            let saved = 0;
            const count = init.xl ? 2 : 1;
            for (let it = 0; it < count; it++) {
                let sub;
                if (L.next() % RARE_TREASURE === 0) sub = 1;
                else {
                    L.next();
                    sub = 0;
                }
                const seed = L.next();
                const e = selS({ seed, stage: rcs, type: RT.TREASURE, subtype: sub }, SPECIAL_STAGE);
                const id = e ? g.takeEndRoom(e) : -1;
                if (id < 0) return fail(ctx, 9);
                assign(id, e, seed);
                if (it === 0) saved = L.seed;
            }
            if (init.xl) L.setSeed(saved, LEVEL_SHIFT);
        }

        /* ------------------------------------- §3.6 Planetarium (every floor) ------------------------------------- */
        // result.planetarium keeps the roll: the room appears whenever the chance is above `roll`, so the page can
        // say what it takes; p.forcePlanetarium generates the floor as it looks with the room (chance above roll)
        {
            const chance = planetariumChance(stage, type, p);
            const seed = L.next();
            const e = sel({ seed, stage: SPECIAL_STAGE, type: RT.PLANETARIUM });
            const id = e ? g.takeEndRoom(e) : -1;
            if (id >= 0) {
                const roll = unitFromState(L.next());
                const possible = chance > 0 && p.ach(ACH.PLANETARIUM);
                const placed = possible && (p.forcePlanetarium || roll < f32(chance));
                result.planetarium = { room: id, roll, chance, possible, placed };
                if (placed) assign(id, e, L.seed, 'planetarium');
                else g.deadEnds.push(id);
            } else {
                result.planetarium = { room: -1, roll: 1, chance, possible: false, placed: false };
            }
        }

        if (stage < 11) {
            /* --------------------------------------- §3.7 Dice / sacrifice ---------------------------------------- */
            {
                let t = RT.SACRIFICE;
                if (L.next() % DICE_FIRST === 0) t = RT.DICE;
                else if (L.next() % DICE_KEYS === 0 && p.keys > 1) t = RT.DICE;
                const seed = L.next();
                const e = sel({ seed, stage: SPECIAL_STAGE, type: t });
                const id = e ? g.takeEndRoom(e) : -1;
                let place = L.next() % SACRIFICE_GATE === 0;
                if (!place) place = (L.next() & 3) === 0 && (p.fullHealth || p.lazarus);
                if (id >= 0) {
                    if (place) assign(id, e, L.seed, t === RT.DICE ? 'dice' : 'sacrifice');
                    else g.deadEnds.push(id);
                }
            }
            /* ---------------------------------------------- Library ----------------------------------------------- */
            {
                let k = 0;
                if (p.ach(ACH.STORE_1)) k = 1;
                if (p.ach(ACH.STORE_2)) k = 2;
                if (p.ach(ACH.STORE_3)) k = 3;
                if (p.ach(ACH.STORE_4)) k = 4;
                const sub = L.next() % (k + 1);
                const seed = L.next();
                const e = sel({ seed, stage: SPECIAL_STAGE, type: RT.LIBRARY, subtype: sub, reduceWeight: false });
                const id = e ? g.takeEndRoom(e) : -1;
                let place = L.next() % LIBRARY_GATE === 0;
                if (!place) place = (L.next() & 3) === 0 && run.flags.has(FLAG.BOOK_PICKED_UP);
                if (id >= 0) {
                    if (place) assign(id, e, L.seed, 'library');
                    else g.deadEnds.push(id);
                }
            }
            /* ------------------------------------ Curse room (no chance roll) ------------------------------------- */
            {
                const P66 = new IsaacRNG(L.next(), CURSE_ROOM_SHIFT);
                const voodoo = p.owns(ITEM.VOODOO_HEAD);
                for (let loop = 0; loop < (voodoo ? 2 : 1); loop++) {
                    let e = null;
                    if (voodoo) e = sel({ seed: P66.next(), stage: SPECIAL_STAGE, type: RT.CURSE, subtype: 1 });
                    if (!e) e = sel({ seed: P66.next(), stage: SPECIAL_STAGE, type: RT.CURSE, subtype: 0 });
                    const id = e ? g.takeEndRoom(e) : -1;
                    if (P66.next() & 1) P66.next();
                    if (id >= 0) assign(id, e, P66.seed);
                }
            }
            /* --------------------------------------------- Mini boss ---------------------------------------------- */
            {
                const diff = stage < 7 ? 1 : MINIBOSS_DIFFICULTY_LATE;
                let sub = -1;
                let den = 0;
                if (abs >= 3) {
                    den = p.ach(ACH.WOMB) ? 30 : 80;
                    if (p.ach(ACH.EVERYTHING_TERRIBLE)) den = 10;
                    if (p.superSinCounter) den = 5;
                }
                let picked = false;
                if (abs >= 3) {
                    if (L.next() % ULTRA_PRIDE_CHANCE === 0 && !run.flags.has(FLAG.ULTRA_PRIDE)) {
                        L.next();
                        sub = ULTRA_PRIDE_SUBTYPE;
                        picked = true;
                    }
                }
                if (!picked) {
                    const sup = den !== 0 && L.next() % den === 0;
                    const cands = SIN_FLAGS.filter(f => !run.flags.has(f[0])).map(f => sup ? f[2] : f[1]);
                    if (cands.length) sub = cands[L.next() % cands.length];
                }
                let e = null;
                let id = -1;
                if (sub >= 0) {
                    e = sel({ seed: L.next(), stage: SPECIAL_STAGE, type: RT.MINIBOSS, subtype: sub, minDifficulty: diff, maxDifficulty: diff });
                    if (!e) e = sel({ seed: L.next(), stage: SPECIAL_STAGE, type: RT.MINIBOSS, subtype: sub });
                    id = e ? g.takeEndRoom(e) : -1;
                }
                let place = (L.next() & 3) === 0;
                if (!place) place = L.next() % 3 === 0 && abs === 1;
                if (id >= 0) {
                    if (place) {
                        assign(id, e, L.seed, 'miniboss');
                        const f = SIN_FLAG_BY_SUBTYPE[sub];
                        if (f != null) run.flags.add(f);
                    } else g.deadEnds.push(id);
                }
            }
            /* --------------------------------------------- Challenge ---------------------------------------------- */
            {
                const seed = L.next();
                const e = sel({ seed, stage: SPECIAL_STAGE, type: RT.CHALLENGE, subtype: (stage & 1) === 0 && stage <= 8 ? 1 : 0 });
                const id = e ? g.takeEndRoom(e) : -1;
                const r2 = L.next();
                const no = ((r2 & 1) && abs < 3) || !p.fullHealth || abs < 2;
                if (id >= 0) {
                    if (no) g.deadEnds.push(id);
                    else assign(id, e, L.seed, 'challenge');
                }
            }
            /* --------------------------------------- Vault (chest) / arcade --------------------------------------- */
            {
                const cainBR = !!p.cainBirthright;
                let t = RT.ARCADE;
                if (L.next() % CHEST_FIRST === 0) t = RT.CHEST;
                else if (L.next() % CHEST_KEYS === 0 && p.keys > 1) t = RT.CHEST;
                let e;
                if (t === RT.CHEST && !cainBR) {
                    e = sel({ seed: L.next(), stage: SPECIAL_STAGE, type: RT.CHEST });
                } else if (cainBR) {
                    e = sel({ seed: L.next(), stage: SPECIAL_STAGE, type: RT.ARCADE, subtype: 1 });
                    if (!e) e = sel({ seed: L.next(), stage: SPECIAL_STAGE, type: RT.ARCADE, subtype: 0 });
                } else {
                    e = sel({ seed: L.next(), stage: SPECIAL_STAGE, type: RT.ARCADE, subtype: 0 });
                }
                const id = e ? g.takeEndRoom(e) : -1;
                if (id >= 0) {
                    const blocked = (e.type !== RT.ARCADE || (p.coins < ARCADE_COINS && !cainBR)) && (e.type !== RT.CHEST || p.keys < CHEST_MIN_KEYS);
                    const floorOk = abs === 2 || abs === 4 || abs === 6 || abs === 8 || (cainBR && abs <= 10);
                    if (!blocked && floorOk) assign(id, e, L.seed, e.type === RT.ARCADE ? 'arcade' : 'vault');
                    else g.deadEnds.push(id);
                }
            }
        }

        /* ---------------------------------------------- §3.8 Bedroom ---------------------------------------------- */
        if (stage < 7) {
            const barrenOk = stage <= 6 && !p.challengeNoNextStage;
            const t = (L.next() & 1) === 0 || !barrenOk ? RT.ISAACS : RT.BARREN;
            const seed = L.next();
            const e = sel({ seed, stage: SPECIAL_STAGE, type: t });
            const id = e ? g.takeEndRoom(e) : -1;
            let place = L.next() % BEDROOM_GATE === 0;
            if (!place) place = L.next() % BEDROOM_LOW_HEALTH === 0 && p.lowHealth;
            if (id >= 0) {
                if (place) assign(id, e, L.seed, 'bedroom');
                else g.deadEnds.push(id);
            }
        }

        /* --------------------------------------- §3.9 Alternate-path rooms ---------------------------------------- */
        let convert = 0;
        if (init.halves.first) {
            const seed = L.next();
            const e = sel({ seed, stage: rcs, type: RT.DEFAULT, minDifficulty: 0, maxDifficulty: 0, subtype: MIRROR_SUBTYPE });
            const id = e ? g.takeEndRoom(e) : -1;
            if (id < 0) return fail(ctx, 10);
            assign(id, e, seed, 'mirror');
            convert = 1;
        } else if (init.halves.second) {
            if (p.owns(ITEM.KNIFE_PIECE_1)) {
                const v = step(L.seed, KNIFE_SHIFT);
                const e = selS({ seed: v, stage: rcs, type: RT.DEFAULT, minDifficulty: 0, maxDifficulty: 0, subtype: KNIFE_SUBTYPE }, MINES_STAGE);
                const id = e ? g.takeEndRoom(e) : -1;
                if (id < 0) return fail(ctx, 11);
                assign(id, e, v, 'knife');
                convert = 2;
            }
        } else if (ctx.strangeDoor) {
            convert = 1;
        }

        /* ---------------------------------------------- §3.10 Secret ---------------------------------------------- */
        {
            const n = (p.fragmentedCard ? 2 : 1) + (p.owns(ITEM.LUNA) ? 1 : 0);
            let s = S;
            for (let i = 0; i < n; i++) {
                const e = selS({ seed: s, stage: rcs, type: RT.SECRET }, SPECIAL_STAGE);
                const id = g.placeSecret(forbiddenAround(g, assigned, stage === 11));
                if (id >= 0 && e) {
                    assign(id, e, s);
                    secretRoom = g.rooms[id];
                }
                s = step(s, SECRET_NEXT_SHIFT);
            }
        }

        /* --------------------------------------- §3.11 Dark Room extra room --------------------------------------- */
        if (stage === 11 && type === 0) {
            const v = L.next();
            const e = p.ach(ACH.FORGOTTEN) ? sel({ seed: v, stage: SPECIAL_STAGE, type: RT.DEFAULT, minVariant: 3, maxVariant: 9 })
                : findVariant(configs, SPECIAL_STAGE, RT.DEFAULT, 3);
            const id = e ? g.takeEndRoom(e) : -1;
            if (id < 0) return fail(ctx, 12);
            assign(id, e, v, 'darkroom');
        }

        /* ------------------------------------------- §3.12 Ultra secret ------------------------------------------- */
        {
            const u = step(S, ULTRA_SHIFT);
            const e = selS({ seed: u, stage: rcs, type: RT.ULTRASECRET }, SPECIAL_STAGE);
            if (e) {
                const id = g.placeUltraSecret(ultraForbidden(g, assigned));
                if (id >= 0) assign(id, e, u);
            }
        }

        /* ------------------------------------------ §3.13 Ordinary rooms ------------------------------------------ */
        const order = ctx.topologyNonDeadEnds.concat(g.deadEnds);
        const pairs = [];
        for (const id of order) {
            const room = g.rooms[id];
            let minD = init.minDifficulty;
            if (minD > 1 && (L.seed & 7) === 0) minD = 1;
            let e;
            if (geo.index(room.x, room.y) === geo.START_INDEX && room.distance === 0) {
                e = stage === 11 ? findVariant(configs, type === 1 ? 17 : 16, RT.DEFAULT, 0) : findVariant(configs, SPECIAL_STAGE, RT.DEFAULT, START_VARIANT);
                if (stage === 11 && type !== 0 && type !== 1) e = findVariant(configs, SPECIAL_STAGE, RT.DEFAULT, START_VARIANT);
            } else {
                L.next();
                e = sel(Object.assign({
                    seed: L.seed, stage: rcs, type: RT.DEFAULT, shape: room.shape, minVariant: stage === 11 ? 1 : 0,
                    minDifficulty: minD, maxDifficulty: stage === 12 ? VOID_MAX_DIFFICULTY : init.maxDifficulty,
                    doors: room.doors & 0xFF, subtype: 0,
                }, stageQuery));
            }
            if (!e) return fail(ctx, 13);
            assign(id, e, L.seed);
            pairs.push(id);
        }
        for (let k = order.length; k < g.rooms.length; k++) L.next();
        if (convert) {
            const P41 = new IsaacRNG(L.seed, CONVERT_SHIFT);
            for (let i = pairs.length - 1; i > 0; i--) {
                const j = P41.next() % (i + 1);
                const t = pairs[i];
                pairs[i] = pairs[j];
                pairs[j] = t;
            }
            const q = rcs === 28 ? 27 : rcs === 30 ? 29 : rcs === 8 || rcs === 9 ? 7 : rcs;
            for (let k = 0; k < pairs.length && convert > 0; k++) {
                const room = g.rooms[pairs[k]];
                if (geo.index(room.x, room.y) === geo.START_INDEX) continue;
                let minD = init.minDifficulty;
                if (minD > 1 && (P41.seed & 7) === 0) minD = 1;
                const base = { stage: rcs, type: RT.DEFAULT, shape: room.shape, doors: room.doors & 0xFF, subtype: 1 };
                let e = selS(Object.assign({ seed: P41.next(), minDifficulty: minD, maxDifficulty: init.maxDifficulty }, base), q);
                if (!e) e = selS(Object.assign({ seed: P41.next(), minDifficulty: 1, maxDifficulty: 10 }, base), q);
                if (!e) continue;
                convert--;
                room.type = e.type;
                room.variant = e.variant;
                room.subtype = e.subtype;
                room.config = e;
                room.shape = e.shape;
                room.why = 'converted';
            }
            if (convert > 0) return fail(ctx, 14);           // the game would grow an extra room here (009addf0) – not modelled
        }

        /* ------------------------------ §3.14 Greed mini-boss flags: two fixed draws ------------------------------ */
        // J460 0x73d1d6: the secret-room roll precedes the shop roll. A placed
        // sin blocks both. The forecast assumes no donations, donation-machine
        // explosions or shopkeeper kills on the preceding floor.
        const chance = f32(f32(p.coins >= 20 ? 1.05 : 1) * f32(1 / 3));
        const secretRoll = L.next();
        const shopRoll = L.next();
        const eligible = !g.rooms.some(r => r.why === 'miniboss') &&
            !(run.flags.has(FLAG.GREED) && run.flags.has(FLAG.SUPER_GREED));
        const secretFight = eligible && secretRoom && stage > 4 && unitFromState(secretRoll) < chance;
        const shopFight = eligible && shopRoom && stage > 3 && unitFromState(shopRoll) < chance &&
            (!secretFight || step(secretRoll, DESCRIPTOR_SHIFT) % 1000 === 0);

        result.offGrid = offGrid(ctx, rcs);
        // On entry (0x73e495) the map keeps its original descriptor. Resolve the
        // encounter in the analyser's visit order: secret room before shop.
        const enterGreedRoom = room => {
            const superGreed = run.flags.has(FLAG.GREED);
            const layout = sel({ seed: step(room.seeds.spawn, 1), stage: SPECIAL_STAGE, type: RT.MINIBOSS,
                shape: room.shape, doors: room.config.doors, minDifficulty: 1, maxDifficulty: 1, subtype: superGreed ? 11 : 4 });
            run.flags.add(superGreed ? FLAG.SUPER_GREED : FLAG.GREED);
            if (layout) {
                room.greedLayout = { stage: layout.stage, row: layout.index, type: layout.type,
                    variant: layout.variant, subtype: layout.subtype };
            }
        };
        if (secretFight) enterGreedRoom(secretRoom);
        if (shopFight) enterGreedRoom(shopRoom);
        return result;
    }

    /* --------------------------------------------- Placement helpers ---------------------------------------------- */

    /* an attempt the game would throw away; the number names the step (debugging aid) */
    function fail(ctx, step) {
        ctx.failStep = step;
        return null;
    }

    function offGrid(ctx, rcs) {
        const { run, stage, type, p, L } = ctx;
        const configs = run.roomConfig;
        const out = [];
        const add = (r, idx, q) => {
            const seeds = liveSeeds(r);
            const e = q ? configs.select(Object.assign({ seed: r.next() }, q)) : (r.next(), null);
            out.push({ index: idx, type: q ? q.type : 0, variant: e ? e.variant : -1, subtype: e ? e.subtype : -1, seeds, config: e });
        };
        add(L, -2, { stage: SPECIAL_STAGE, type: RT.ERROR });
        add(L, -6, { stage: SPECIAL_STAGE, type: RT.BLACK_MARKET });
        add(L, -4, { stage: SPECIAL_STAGE, type: RT.DUNGEON });
        add(L, -5, { stage: SPECIAL_STAGE, type: RT.BOSSRUSH });
        add(L, -7, { stage: SPECIAL_STAGE, type: RT.BOSS, subtype: MEGA_SATAN_SUBTYPE });
        add(L, rcs === BLUE_WOMB_STAGE ? -9 : -8, { stage: BLUE_WOMB_STAGE, type: RT.DEFAULT, minDifficulty: 0, maxDifficulty: 0, subtype: 1 });
        {
            const P19 = new IsaacRNG(L.next(), SHOP_SHIFT);
            let x = P19.next() % (1 + (p.ach(ACH.STORE_3) ? 1 : 0));
            x += P19.next() % (1 + (p.ach(ACH.STORE_2) ? 1 : 0) + (p.ach(ACH.STORE_4) ? 1 : 0));
            add(P19, -13, { stage: SPECIAL_STAGE, type: RT.SHOP, subtype: x });
        }
        {
            const P20 = new IsaacRNG(L.next(), ANGEL_SHIFT);
            add(P20, -18, { stage: SPECIAL_STAGE, type: RT.ANGEL, subtype: 1 });
        }
        if (isAlt(type) && (stage === 8 || (stage === 7 && ctx.init.xl))) {
            L.next();
            add(L, -10, { stage: rcs, type: RT.BOSS, subtype: MOTHER_SUBTYPE });
        }
        return out;
    }

    function findVariant(configs, stage, type, variant) {
        const st = configs.stage(stage);
        const list = st.byType.get(type) || [];
        const i = list.find(k => st.variant[k] === variant);
        return i == null ? null : st.entry(i);
    }

    /* Level::build_secret_candidate_set (00738d70) */
    function forbiddenAround(g, assigned, darkRoomStart) {
        const out = new Set();
        if (darkRoomStart) {
            for (const d of geo.DIRECTIONS) {
                const i = geo.index(geo.START_COLUMN + d[0], geo.START_LINE + d[1]);
                if (i >= 0) out.add(i);
            }
        }
        for (const [id, e] of assigned) {
            const r = g.rooms[id];
            const slots = e.shape === 1 ? [0, 1, 2, 3] : e.shape === 4 ? [0, 1, 2, 3, 4, 6] : e.shape === 6 ? [0, 1, 2, 3, 5, 7] : [0, 1, 2, 3, 4, 5, 6, 7];
            const w = geo.DIMENSIONS[r.shape][0];
            const h = geo.DIMENSIONS[r.shape][1];
            const x = r.x;
            const y = r.y;
            const targets = [[x - 1, y], [x, y - 1], [x + w, y], [x, y + h], [x - 1, y + 1], [x + 1, y - 1], [x + w, y + 1], [x + 1, y + h]];
            const force = e.type === RT.BOSS || e.type === RT.SUPERSECRET || e.type === RT.SECRET;
            for (const s of slots) {
                const i = geo.index(targets[s][0], targets[s][1]);
                if (i >= 0 && (force || !(e.doors & (1 << s)))) out.add(i);
            }
        }
        return out;
    }

    /* red-door exclusion set for the Ultra Secret room (§3.12) */
    function ultraForbidden(g, assigned) {
        const out = new Set();
        for (const [id, e] of assigned) {
            const r = g.rooms[id];
            if (geo.index(r.x, r.y) < 0) continue;
            const force = e.type === RT.BOSS || e.type === RT.SUPERSECRET || e.type === RT.SECRET || e.type === RT.CURSE;
            for (let s = 0; s < 8; s++) {
                if (!force && (e.doors & (1 << s))) continue;
                const t = geo.doorTarget(r.x, r.y, e.shape, s, true);
                const i = t ? geo.index(t[0], t[1]) : -1;
                if (i >= 0) out.add(i);
            }
        }
        return out;
    }

    /* --------------------------------------------------- Export --------------------------------------------------- */

    const floor = {
        initFloor, postTopology, roomConfigStage, isAlt, canHaveLabyrinth, planetariumChance, descriptorSeeds, curseRate, rollCurse,
        RT, CURSE, ACH, FLAG, LEVEL_SHIFT, SPECIAL_STAGE, BLUE_WOMB_STAGE, STRANGE_DOOR_CELL, VOID_STAGES,
    };

    const ns = root.TSA || (root.TSA = {});
    ns.floor = floor;
    if (typeof module !== 'undefined' && module.exports) module.exports = floor;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
