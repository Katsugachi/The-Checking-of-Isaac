/* Isaac Seed Analyser – a whole run, floor after floor (TSA.run): the state the game carries between floors, each
 * floor's stage type, and TSA.floor's generation attempts until one is accepted (floorgen-spec.md §2.2).
 * Loads as a classic script (window.TSA.run), in a Web Worker and in Node. */
(function (root) {
    'use strict';

    /* ------------------------------------------------- Constants -------------------------------------------------- */

    const T = root.TSA || {};
    const rng = T.rng || require('./tsa-rng.js');
    const geo = T.geo || require('./tsa-geometry.js');
    const gen = T.generator || require('./tsa-generator.js');
    const rc = T.roomConfig || require('./tsa-roomconfig.js');
    const bp = T.bossPool || require('./tsa-bosspool.js');
    const fl = T.floor || require('./tsa-floor.js');
    const { IsaacRNG } = rng;
    const { RT } = fl;

    const ACH = {
        CELLAR: 86, CATACOMBS: 87, NECROPOLIS: 88, BURNING: 342, FLOODED: 343, DANK: 344, SCARRED: 345,
        DROSS: 412, ASHPIT: 413, GEHENNA: 414, PLANETARIUM: 406, STRANGE_DOOR: 635,
    };
    const WOTL_ACH = [ACH.CELLAR, ACH.CATACOMBS, ACH.NECROPOLIS, 0];   // 0: Utero needs nothing
    const AB_ACH = [ACH.BURNING, ACH.FLOODED, ACH.DANK, ACH.SCARRED];
    const ALT_B_ACH = [ACH.DROSS, ACH.ASHPIT, ACH.GEHENNA];
    const DOUBLE_TROUBLE_BASE = {
        caves: 3700, catacombs: 3700, 'flooded caves': 3700, depths: 3750, necropolis: 3750, 'dank depths': 3750,
        womb: 3800, utero: 3800, 'scarred womb': 3800,
    };
    const MAX_ATTEMPTS = 5000;                 // the game never gives up; this only guards against endless loops
    const MAX_TARGET = 64;
    const GROW_EVERY = 5;
    const GROW_AFTER = 9;
    const MAX_FLOOR = 12;
    const BLUE_WOMB = 9;
    const HUSH = 63;
    const BLUE_WOMB_LAYOUT = [[6, 6, 4], [6, 8, 1], [7, 7, 1], [5, 7, 1], [6, 4, 8]];   // x, y, shape: start, shop, treasure, treasure, boss
    const TKEEPER_SHOP = 100;

    /* -------------------------------------------------- Settings -------------------------------------------------- */

    /* What the generator reads besides the seed (floorgen-spec.md §6). Player values describe player 1 when a floor
     * starts. */
    const DEFAULT_SETTINGS = {
        hard: false,
        unlocked: () => true,         // achievement id → unlocked?
        isaacKilled: true,            // save has beaten Isaac (curse rate 1/5 · 1/3)
        superSinCounter: false,       // the two unidentified save counters that make super sins 1 in 5
        owns: () => false,            // collectible held by any player
        held: [],                     // collectibles held from the run start: owned from floor 2 on (see Run)
        pickups: [],                  // [{ item, floor }]: collectibles picked up during the run, owned from that floor on
        keys: 1,
        coins: 5,
        fullHealth: true,
        lowHealth: false,
        lazarus: false,
        taintedKeeper: false,
        cainBirthright: false,
        enterTreasureRooms: true,     // counts toward the Planetarium chance
        skippedTreasure: null,        // Set of treasureKey: Treasure Rooms the player leaves out …
        enteredTreasure: null,        // … or enters although enterTreasureRooms is off
        enterPlanetariums: true,
        devilVisited: false,          // game-state flag 6 (The Fallen as a boss)
        bookPickedUp: false,          // game-state flag 8 (Library chance 1 in 4)
        noCurses: false,
        challenge: 0,
        daily: false,
        greed: false,
    };

    /* ------------------------------------------------ Stage names ------------------------------------------------- */

    const CHAPTER_NAMES = [
        ['Basement', 'Cellar', 'Burning Basement', null, 'Downpour', 'Dross'],
        ['Caves', 'Catacombs', 'Flooded Caves', null, 'Mines', 'Ashpit'],
        ['Depths', 'Necropolis', 'Dank Depths', null, 'Mausoleum', 'Gehenna'],
        ['Womb', 'Utero', 'Scarred Womb', null, 'Corpse', 'Corpse'],
    ];

    function stageName(stage, type, xl) {
        if (stage <= 8) {
            const base = CHAPTER_NAMES[(stage - 1) >> 1][type] || 'Unknown';
            if (xl) return base + ' XL';
            return base + ((stage & 1) ? ' I' : ' II');
        }
        switch (stage) {
            case 9: return '???';
            case 10: return type === 1 ? 'Cathedral' : 'Sheol';
            case 11: return type === 1 ? 'The Chest' : 'Dark Room';
            case 12: return 'The Void';
            case 13: return 'Home';
            default: return 'Stage ' + stage;
        }
    }

    /* ---------------------------------------------------- Run ----------------------------------------------------- */

    /* Usage: const run = TSA.run.create(startSeed, { rooms }, settings); const f = run.floor(n, lane);
     * Floors must be generated in order: each one changes the run state (stage seeds, boss pools, room weights,
     * game-state flags) the next one starts from.
     * Floors are addressed by absolute number n (1 = first floor) and lane: 'main' is Basement … Womb, ??? (n 9), Sheol
     * (10), Dark Room (11), Void (12); 'alt' is the Repentance path Downpour I (n 2) … Corpse II (n 9) and, on n 10/11,
     * Cathedral and The Chest. */
    class Run {
        constructor(startSeed, data, settings) {
            this.startSeed = startSeed >>> 0;
            this.data = data;
            this.s = Object.assign({}, DEFAULT_SETTINGS, settings || {});
            this.seeds = rng.stageSeeds(this.startSeed);
            this.roomConfig = new rc.RoomConfig(data.rooms);
            this.bossPools = new bp.BossPools(this.startSeed, data.rooms.bossPools, DOUBLE_TROUBLE_BASE);
            this.flags = new Set();
            if (this.s.devilVisited) this.flags.add(fl.FLAG.DEVIL_VISITED);
            if (this.s.bookPickedUp) this.flags.add(fl.FLAG.BOOK_PICKED_UP);
            this.bossCtx = { unlocked: this.s.unlocked, challenge: this.s.challenge, gameFlags: this.flags };
            this.floors = [];
            // Game::Start builds floor 1 in Level::Init before InitPostLevelInitStats hands out the starting items
            this.held = new Set(this.s.held || []);
            this.treasureEntered = 0;
            this.planetariumsEntered = 0;
        }

        slotSeed(slot) {
            return this.seeds.stages[Math.max(0, Math.min(slot, rng.STAGE_SEED_SLOTS - 1))];
        }

        /* stage + type of absolute floor n on a lane, from the stage seeds and unlocks (Level::pre_init_alt_fixup) */
        stageFor(n, lane) {
            const u = this.s.unlocked;
            if (n >= 10) return { stage: n, type: n <= 11 && lane === 'alt' ? 1 : 0 };
            if (n === BLUE_WOMB && lane !== 'alt') return { stage: BLUE_WOMB, type: 0 };
            if (lane === 'alt' && n >= 2) {
                const stage = n - 1;
                if (stage >= 7) return { stage, type: 4 };
                const chapter = (stage - 1) >> 1;
                const type = (this.slotSeed(n) & 2) === 0 && u(ALT_B_ACH[chapter]) ? 5 : 4;
                return { stage, type };
            }
            return { stage: n, type: this.chapterType(n, (n - 1) >> 1) };
        }

        chapterType(n, chapter) {
            const u = this.s.unlocked;
            const seed = this.slotSeed(n);
            let type = 0;
            if ((seed & 1) === 0 && (!WOTL_ACH[chapter] || u(WOTL_ACH[chapter]))) type = 1;
            if (seed % 3 === 0 && u(AB_ACH[chapter])) type = 2;
            return type;
        }

        /* floor n on a lane – generates it (must follow the previous floor of the route). opts: { forcePlanetarium }
         * builds the floor as it comes out when the Planetarium chance beats the floor's roll */
        floor(n, lane, opts) {
            const { stage, type } = this.stageFor(n, lane);
            const f = this.generate(stage, type, Object.assign({}, opts, { n, lane }));
            f.n = n;
            f.lane = lane;
            return f;
        }

        _player(opts) {
            const s = this.s;
            const held = this.held;
            const base = held.size && this.floors.length ? id => held.has(id) || s.owns(id) : s.owns;
            const n = opts && opts.n;
            const picked = n && s.pickups && s.pickups.length ? new Set(s.pickups.filter(p => p.floor <= n).map(p => p.item)) : null;
            const owns = picked && picked.size ? id => picked.has(id) || base(id) : base;
            const entry = s.floorResources?.[n];
            return {
                forcePlanetarium: !!(opts && opts.forcePlanetarium),
                hard: s.hard, ach: s.unlocked, owns, isaacKilled: s.isaacKilled, superSinCounter: s.superSinCounter,
                keys: entry?.keys ?? s.keys, coins: entry?.coins ?? s.coins,
                fullHealth: s.fullHealth, lowHealth: s.lowHealth, lazarus: s.lazarus,
                taintedKeeper: s.taintedKeeper, cainBirthright: s.cainBirthright, noCurses: s.noCurses,
                challenge: s.challenge, daily: s.daily, greed: s.greed,
                treasureEntered: this.treasureEntered, planetariumsEntered: this.planetariumsEntered,
            };
        }

        generate(stage, type, opts) {
            const p = this._player(opts);
            const slot = stage + (fl.isAlt(type) ? 1 : 0);
            const stageSeed = this.slotSeed(slot);
            const init = fl.initFloor(stage, type, stageSeed, p, this.roomConfig);
            if (stage === 12) for (const st of fl.VOID_STAGES) this.roomConfig.resetStage(st);
            else this.roomConfig.resetStage(init.rcs);
            this.roomConfig.resetStage(fl.SPECIAL_STAGE);
            const rec = stage === BLUE_WOMB ? this._blueWomb(init, p) : this._generated(stage, type, init, p);
            rec.name = stageName(stage, type, init.xl);
            rec.stage = stage;
            rec.type = type;
            rec.slot = slot;
            rec.stageSeed = stageSeed;
            rec.rcs = init.rcs;
            rec.curse = init.curse;
            rec.xl = init.xl;
            rec.curseRate = init.curseRate;
            // Treasure Rooms left out: nothing in them spawns, and they do not count toward the Planetarium chance
            for (const r of rec.rooms) if (r.type === RT.TREASURE && this._leftOut(opts, r)) r.skipped = true;
            this.treasureEntered += rec.rooms.filter(r => r.type === RT.TREASURE && !r.skipped).length;
            if (this.s.enterPlanetariums && rec.rooms.some(r => r.type === RT.PLANETARIUM)) this.planetariumsEntered++;
            this.floors.push(rec);
            return rec;
        }

        _leftOut(opts, room) {
            const key = opts && opts.n ? treasureKey(opts.n, opts.lane, room.index) : null;
            if (key && this.s.enteredTreasure && this.s.enteredTreasure.has(key)) return false;
            if (key && this.s.skippedTreasure && this.s.skippedTreasure.has(key)) return true;
            return !this.s.enterTreasureRooms;
        }

        _generated(stage, type, init, p) {
            const L = new IsaacRNG(init.generatorSeed, fl.LEVEL_SHIFT);
            const g = new gen.LevelGenerator(init.generatorSeed);
            g.isXL = init.xl;
            g.isVoid = stage === 12;
            g.isStage11 = stage === 11;
            const strangeDoor = !p.greed && !fl.isAlt(type) && (stage === 6 || (stage === 5 && init.xl)) &&
                !p.challenge && !p.daily && p.ach(ACH.STRANGE_DOOR);
            const ctx = { run: this, stage, type, init, p, L, g, strangeDoor, topologyNonDeadEnds: null };
            let target = init.target;
            let result = null;
            let attempts = 0;
            let topology = null;
            for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
                attempts = attempt;
                this.bossPools.beginAttempt();
                g.blocked.fill(0);
                if (strangeDoor) g.block(fl.STRANGE_DOOR_CELL[0], fl.STRANGE_DOOR_CELL[1]);
                g.generateOnce(target, init.deadEnds, init.shapeMask);
                if (g.deadEnds.length < init.deadEnds) {
                    if (attempt > GROW_AFTER && attempt % GROW_EVERY === 0 && target < MAX_TARGET) target++;
                    continue;
                }
                ctx.topologyNonDeadEnds = g.nonDeadEnds.slice();
                topology = { placed: g.placedCount, loops: g.loops, large: g.rooms.filter(r => r.shape !== 1).map(r => r.shape) };
                result = fl.postTopology(ctx);
                if (result) break;
            }
            if (!result) throw new Error(`floor ${stage}/${type} could not be generated`);
            this.bossPools.commitFloor();
            return {
                attempts, topology, boss: result.boss, extraBosses: result.extraBosses, strangeDoor,
                rooms: g.rooms.map(roomRecord), offGrid: result.offGrid, planetarium: result.planetarium || null,
            };
        }

        /* ??? (Blue Womb): fixed five rooms (floorgen-spec.md §5) */
        _blueWomb(init, p) {
            const L = new IsaacRNG(init.levelState, fl.LEVEL_SHIFT);
            L.next();
            const cfg = this.roomConfig;
            const stage = fl.BLUE_WOMB_STAGE;
            const picks = [
                cfg.select({ seed: L.next(), stage, type: RT.SHOP, shape: 1, subtype: p.taintedKeeper ? TKEEPER_SHOP : 0 }),
                cfg.select({ seed: L.next(), stage, type: RT.TREASURE }),
                cfg.select({ seed: L.next(), stage, type: RT.TREASURE }),
                cfg.select({ seed: L.next(), stage, type: RT.BOSS, shape: geo.SHAPE.S2x2 }),
            ];
            const st = cfg.stage(stage);
            const startIdx = (st.byType.get(RT.DEFAULT) || []).find(k => st.variant[k] === 0);
            const configs = [startIdx == null ? null : st.entry(startIdx)].concat(picks);
            const g = new gen.LevelGenerator(1);
            BLUE_WOMB_LAYOUT.forEach((l, i) => {
                const e = configs[i];
                const r = g.place(gen.makeRoom(l[0], l[1], l[2]));
                r.type = e ? e.type : RT.DEFAULT;
                r.variant = e ? e.variant : -1;
                r.subtype = e ? e.subtype : -1;
                r.config = e;
                r.seeds = fl.descriptorSeeds(L.next());
            });
            g.rebuildAllConnections();
            return { attempts: 1, topology: null, boss: { id: HUSH, doubleTrouble: 0, special: 'fixed' }, extraBosses: [], rooms: g.rooms.map(roomRecord), offGrid: [], planetarium: null };
        }
    }

    /* ------------------------------------------ Room records and export ------------------------------------------- */

    function roomRecord(r) {
        return {
            id: r.id, x: r.x, y: r.y, index: geo.index(r.x, r.y), shape: r.shape, doors: r.doors, type: r.type,
            variant: r.variant, subtype: r.subtype, redDoors: r.redDoors || null, distance: r.distance,
            stage: r.config ? r.config.stage : -1, row: r.config ? r.config.index : -1,
            greedLayout: r.greedLayout || null,
            seeds: r.seeds || null, why: r.why || '',
        };
    }

    function create(startSeed, data, settings) {
        return new Run(startSeed, data, settings);
    }

    /* the key of a Treasure Room in settings.skippedTreasure: floor number, lane, grid index of the room */
    function treasureKey(n, lane, index) {
        return `${n}${lane === 'greed' ? 'g' : lane === 'alt' ? 'a' : 'm'}${index}`;
    }

    const run = { create, Run, roomRecord, stageName, treasureKey, DEFAULT_SETTINGS, ACH, MAX_FLOOR };

    const ns = root.TSA || (root.TSA = {});
    ns.run = run;
    if (typeof module !== 'undefined' && module.exports) module.exports = run;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
