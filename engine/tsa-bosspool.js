/* Isaac Seed Analyser – boss pools of a run and each floor's boss (TSA.bossPool; Level::select_boss_id VA 00422830,
 * BossPool::PickBoss VA 00422620). Loads as a classic script (window.TSA.bossPool), in a Web Worker and in Node. */
(function (root) {
    'use strict';

    /* ------------------------------------------------- Constants -------------------------------------------------- */

    const rng = root.TSA && root.TSA.rng || (typeof require === 'function' ? require('./tsa-rng.js') : null);
    const { IsaacRNG, f32, mtShuffle } = rng;

    const POOL_SLOTS = 37;
    const MASTER_SHIFT_INDEX = 26;                // (3, 13, 7) – hands out the pool seeds
    const POOL_SHIFT_INDEX = 17;                  // (2, 21, 9) – each pool's own RNG
    const SPECIAL_DRAWS = 7;                      // pool draws made before every pick
    const PICK_ATTEMPTS = 10;                     // whole-pool attempts (pool is refilled after a failed one)
    const REPICKS = 9;                            // remaps inside one attempt
    const DEFAULT_BOSS = 1;                       // Monstro, when nothing can be picked

    // pool name in bosspools.xml → slot (= room-config stage, hard-coded in the game's parser)
    const POOL_SLOT_BY_NAME = {
        basement: 1, cellar: 2, 'burning basement': 3, caves: 4, catacombs: 5, 'flooded caves': 6, depths: 7,
        necropolis: 8, 'dank depths': 9, womb: 10, utero: 11, 'scarred womb': 12, 'blue womb': 13, sheol: 14,
        cathedral: 15, 'dark room': 16, chest: 17, void: 26, downpour: 27, dross: 28, mines: 29, ashpit: 30,
        mausoleum: 31, gehenna: 32, corpse: 33,
    };

    const BOSS = {
        MOM: 6, MOMS_HEART: 8, FAMINE: 9, PESTILENCE: 10, WAR: 11, DEATH: 12, HEADLESS_HORSEMAN: 22, THE_FALLEN: 23,
        SATAN: 24, IT_LIVES: 25, CONQUEST: 38, ISAAC: 39, BLUE_BABY: 40, THE_LAMB: 54, DELIRIUM: 70,
        MOTHER: 88, MOM_MAUSOLEUM: 89,
    };
    const ACH = { HARBINGERS: 5, IT_LIVES: 34, CONQUEST: 66 };
    const HORSEMAN_BY_STAGE = { 1: BOSS.FAMINE, 3: BOSS.PESTILENCE, 5: BOSS.WAR, 7: BOSS.DEATH };
    const HORSEMAN_CHANCE = 10;                   // 1 in 10, then 1 in 10 of those is the Headless Horseman
    const FALLEN_CHANCE = 10;
    const DOUBLE_TROUBLE_CHANCE = { 3: 50, 4: 50, 5: 25, 7: 40 };
    const FALLEN_GAME_FLAG = 6;                   // Game+0x26548 bit 6 (run state; see TSA.floor options)

    /* ------------------------------------------------- Boss pools ------------------------------------------------- */

    /* Per-run state of all boss pools: at run start the game derives one seed per pool (37 slots, indexed by
     * room-config stage), shuffles every pool's entries once with std::mt19937 and keeps a persistent RNG per pool.
     * Bosses picked during a floor attempt are only marked "met" when the floor is accepted (commitFloor). */
    class BossPools {
        /* data: { <name>: [[bossId, weight, achievement, doubleTrouble], …] } (tsa-rooms.json bossPools)
         * doubleTroubleBase: { <name>: base variant } (pool attribute), optional */
        constructor(gameStartSeed, data, doubleTroubleBase) {
            const master = new IsaacRNG(gameStartSeed, MASTER_SHIFT_INDEX);
            this.pools = [];
            for (let slot = 0; slot < POOL_SLOTS; slot++) this.pools.push({ seed: master.next(), rng: null, entries: [], total: 0, dt: 0 });
            for (const name of Object.keys(data)) {
                const slot = POOL_SLOT_BY_NAME[name];
                if (slot == null) continue;
                const p = this.pools[slot];
                p.entries = mtShuffle(data[name].map(e => ({ id: e[0], weight: f32(e[1]), achievement: e[2], dt: e[3] })), p.seed);
                let total = 0;
                for (const e of p.entries) total = f32(total + e.weight);
                p.total = total;
                p.dt = doubleTroubleBase && doubleTroubleBase[name] || 0;
            }
            for (const p of this.pools) p.rng = new IsaacRNG(p.seed, POOL_SHIFT_INDEX);
            this.removed = new Set();             // bosses met on accepted floors
            this.pending = new Set();             // bosses picked by the current floor attempt
        }

        beginAttempt() {
            this.pending.clear();
        }

        commitFloor() {
            for (const id of this.pending) this.removed.add(id);
            this.pending.clear();
        }

        isTaken(id) {
            return this.removed.has(id) || this.pending.has(id);
        }

        /* BossPool::PickBoss on one pool with a starting target; returns the entry or null */
        _pick(p, target, ctx) {
            const ok = e => e.weight > 0 && !(e.id === 74 && ctx.challenge === 0x24) &&
                (e.achievement < 0 || ctx.unlocked(e.achievement)) && !this.isTaken(e.id);
            for (let left = REPICKS; left >= 0; left--) {
                let before = 0;
                for (let i = 0; i < p.entries.length; i++) {
                    const e = p.entries[i];
                    const after = f32(before + e.weight);
                    if (target < after) {
                        if (target < f32(e.weight + before) && ok(e)) {
                            this.pending.add(e.id);
                            return e;
                        }
                        if (left === 0) {
                            // out of repicks: take the next usable entry after this one, wrapping around
                            for (let k = 1; k < p.entries.length; k++) {
                                const f = p.entries[(i + k) % p.entries.length];
                                if (ok(f)) {
                                    this.pending.add(f.id);
                                    return f;
                                }
                            }
                            return null;
                        }
                        target = f32(f32(f32(after - target) / e.weight) * p.total);
                        break;
                    }
                    before = after;
                }
            }
            return null;
        }

        /* Level::select_boss_id: fixed bosses for Mom, Mom's Heart and the endgame floors; otherwise seven draws from
         * the pool's RNG feed the special cases (Harbingers, Headless Horseman, Conquest, Double Trouble, The Fallen)
         * and a copy of that RNG makes the weighted pick, skipping bosses already met this run.
         * stage = LevelStage, stageType, slot = room-config stage of the floor.
         * ctx: { unlocked(achievementId) → bool, challenge (0 = none), gameFlags (Set of Game+0x26548 bits) }
         * Returns { id, doubleTrouble: base variant or 0, special: 'horseman'|'fallen'|… or '' } */
        select(stage, stageType, slot, ctx) {
            const alt = stageType === 4 || stageType === 5;
            if (ctx.challenge === 0x20) return { id: 30, doubleTrouble: 0, special: 'challenge' };
            if (alt) {
                if (stage === 6) return fixed(BOSS.MOM_MAUSOLEUM);
                if (stage === 8) return fixed(BOSS.MOTHER);
                if (stage === 10 || stage === 11) return fixed(BOSS.BLUE_BABY);
                if (stage === 12) return fixed(BOSS.DELIRIUM);
            } else {
                if (stage === 6) return fixed(BOSS.MOM);
                if (stage === 8) return fixed(ctx.unlocked(ACH.IT_LIVES) ? BOSS.IT_LIVES : BOSS.MOMS_HEART);
                if (stage === 10) return fixed(stageType === 1 ? BOSS.ISAAC : BOSS.SATAN);
                if (stage === 11) return fixed(stageType === 1 ? BOSS.BLUE_BABY : BOSS.THE_LAMB);
                if (stage === 12) return fixed(BOSS.DELIRIUM);
            }
            const p = this.pools[slot];
            const d = [];
            for (let i = 0; i < SPECIAL_DRAWS; i++) d.push(p.rng.next());
            const conquest = (d[0] & 1) === 0 && ctx.unlocked(ACH.CONQUEST);
            if (d[1] % HORSEMAN_CHANCE === 0 && ctx.unlocked(ACH.HARBINGERS) && (stage & 1) === 1 && stage <= 7 && !alt) {
                if (d[2] % HORSEMAN_CHANCE === 0 && !this.isTaken(BOSS.HEADLESS_HORSEMAN)) {
                    this.pending.add(BOSS.HEADLESS_HORSEMAN);
                    return { id: BOSS.HEADLESS_HORSEMAN, doubleTrouble: 0, special: 'horseman' };
                }
                const h = HORSEMAN_BY_STAGE[stage];
                if (h && !this.isTaken(h)) {
                    this.pending.add(h);
                    if (h === BOSS.DEATH && conquest) {
                        this.pending.add(BOSS.CONQUEST);
                        return { id: BOSS.CONQUEST, doubleTrouble: 0, special: 'horseman' };
                    }
                    return { id: h, doubleTrouble: 0, special: 'horseman' };
                }
            }
            if (p.dt) {
                const n = ctx.challenge === 0x22 ? 1 : DOUBLE_TROUBLE_CHANCE[stage];
                if (n && d[3] % n === 0) return { id: -p.dt, doubleTrouble: p.dt, special: 'double' };
            }
            if (d[4] % FALLEN_CHANCE === 0 && !alt && ctx.gameFlags && ctx.gameFlags.has(FALLEN_GAME_FLAG) &&
                !this.isTaken(BOSS.THE_FALLEN)) {
                this.pending.add(BOSS.THE_FALLEN);
                return { id: BOSS.THE_FALLEN, doubleTrouble: 0, special: 'fallen' };
            }
            const local = p.rng.clone();
            for (let attempt = 0; attempt < PICK_ATTEMPTS; attempt++) {
                const target = f32(local.randomFloat() * p.total);
                const e = p.entries.length && p.total > 0 ? this._pick(p, target, ctx) : null;
                if (e) return { id: e.dt ? -e.dt : e.id, doubleTrouble: e.dt || 0, special: '' };
                for (const f of p.entries) {
                    this.removed.delete(f.id);
                    this.pending.delete(f.id);
                }
            }
            return { id: DEFAULT_BOSS, doubleTrouble: 0, special: 'default' };
        }

        /* plain snapshot (for carrying state between floors in tests) */
        snapshot() {
            return { rng: this.pools.map(p => p.rng.seed), removed: [...this.removed].sort((a, b) => a - b) };
        }
    }

    /* --------------------------------------------- Helpers and export --------------------------------------------- */

    function fixed(id) {
        return { id, doubleTrouble: 0, special: 'fixed' };
    }

    const bossPool = { BossPools, POOL_SLOT_BY_NAME, BOSS, ACH };

    const ns = root.TSA || (root.TSA = {});
    ns.bossPool = bossPool;
    if (typeof module !== 'undefined' && module.exports) module.exports = bossPool;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
