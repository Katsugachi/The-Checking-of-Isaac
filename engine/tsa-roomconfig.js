/* Isaac Seed Analyser – room database and weighted room choice (TSA.roomConfig, RoomConfig::GetRandomRoom VA 0082c7d0).
 * The game keeps every room of a stage (one .stb file per "room config stage") with a mutable weight.
 * Loads as a classic script (window.TSA.roomConfig), in a Web Worker and in Node. */
(function (root) {
    'use strict';

    /* ------------------------------------------------- Constants -------------------------------------------------- */

    const rng = root.TSA && root.TSA.rng || (typeof require === 'function' ? require('./tsa-rng.js') : null);
    const { IsaacRNG, f32 } = rng;

    const SELECTOR_SHIFT_INDEX = 7;                  // (1, 21, 20)
    const EXACT_DOOR_FACTOR = f32(9.99);             // favours rooms whose doors match the slot exactly
    const WEIGHT_DECAY = f32(0.1);
    const MIN_WEIGHT = f32(1e-7);
    const ANY_SHAPE = 13;
    const ANY_SUBTYPE = -1;
    const MAX_VARIANT = 0xFFFFFFFF;

    // column layout of one room in the data file (see extract/build-rooms-data.js)
    const COL = { TYPE: 0, VARIANT: 1, SUBTYPE: 2, DIFFICULTY: 3, WEIGHT: 4, SHAPE: 5, DOORS: 6 };

    /* ---------------------------------------------- Stage room list ----------------------------------------------- */

    /* One stage's room list plus its current weights. rows: [[type, variant, subtype, difficulty, weight, shape, doors]] */
    class StageRooms {
        constructor(stage, rows) {
            this.stage = stage;
            this.rows = rows;
            const n = rows.length;
            this.type = new Int32Array(n);
            this.variant = new Uint32Array(n);
            this.subtype = new Int32Array(n);
            this.difficulty = new Int32Array(n);
            this.shape = new Int32Array(n);
            this.doors = new Int32Array(n);
            this.initialWeight = new Float32Array(n);
            this.weight = new Float32Array(n);
            this.byType = new Map();                 // room type → row indices in file order
            for (let i = 0; i < n; i++) {
                const r = rows[i];
                this.type[i] = r[COL.TYPE];
                this.variant[i] = r[COL.VARIANT];
                this.subtype[i] = r[COL.SUBTYPE];
                this.difficulty[i] = r[COL.DIFFICULTY];
                this.shape[i] = r[COL.SHAPE];
                this.doors[i] = r[COL.DOORS];
                this.initialWeight[i] = r[COL.WEIGHT];
                let list = this.byType.get(r[COL.TYPE]);
                if (!list) this.byType.set(r[COL.TYPE], list = []);
                list.push(i);
            }
            this.reset();
        }

        reset() {
            this.weight.set(this.initialWeight);
        }

        /* plain object for results/UI */
        entry(i) {
            return {
                stage: this.stage, index: i, type: this.type[i], variant: this.variant[i], subtype: this.subtype[i],
                difficulty: this.difficulty[i], shape: this.shape[i], doors: this.doors[i],
            };
        }
    }

    /* ------------------------------------------------ Room choice ------------------------------------------------- */

    /* All stages of a run. Weights are run state: a stage's weights go back to the file values only when the game
     * resets that stage (see TSA.floor), so the same object must be used for every floor of a run. */
    class RoomConfig {
        constructor(data) {
            this.data = data;
            this.stages = new Map();
        }

        stage(s) {
            let st = this.stages.get(s);
            if (!st) {
                const rows = this.data.stages[s];
                if (!rows) throw new Error(`no room data for stage ${s}`);
                st = new StageRooms(s, rows);
                this.stages.set(s, st);
            }
            return st;
        }

        resetStage(s) {
            this.stage(s).reset();
        }

        /* snapshot / restore of all weights (used to compare runs and by the finder) */
        saveWeights() {
            const out = new Map();
            for (const [s, st] of this.stages) out.set(s, st.weight.slice());
            return out;
        }

        restoreWeights(saved) {
            for (const [s, w] of saved) this.stage(s).weight.set(w);
        }

        /* Filters the stage's rooms, draws a float from a private RNG seeded with q.seed, scans the cumulative float32
         * weights in file order and – unless reduceWeight is false – cuts the winner's weight to a tenth, so repeats
         * get rarer during the run. Draws only when there is something to choose from.
         * q: { seed, stage, type, shape?, minVariant?, maxVariant?, minDifficulty?, maxDifficulty?, doors?, subtype?,
         *      reduceWeight? (default true), allow?: (stageRooms, i) => bool } → entry (StageRooms.entry) or null */
        select(q) {
            if (q.stages) return this._selectUnion(q);
            const st = this.stage(q.stage);
            const list = st.byType.get(q.type);
            if (!list) return null;
            const shape = q.shape == null ? ANY_SHAPE : q.shape;
            const minV = q.minVariant == null ? 0 : q.minVariant;
            const maxV = q.maxVariant == null ? MAX_VARIANT : q.maxVariant;
            const minD = q.minDifficulty == null ? 1 : q.minDifficulty;
            const maxD = q.maxDifficulty == null ? 10 : q.maxDifficulty;
            const req = q.doors || 0;
            const sub = q.subtype == null ? ANY_SUBTYPE : q.subtype;
            const w = st.weight;
            const cand = [];
            const exact = [];
            let total = 0;
            let exactTotal = 0;
            for (const i of list) {
                if (shape !== ANY_SHAPE && st.shape[i] !== shape) continue;
                const v = st.variant[i];
                if (v < minV || v > maxV) continue;
                const d = st.difficulty[i];
                if (d < minD || d > maxD) continue;
                if ((req & st.doors[i]) !== req) continue;
                if (sub !== ANY_SUBTYPE && st.subtype[i] !== sub) continue;
                if (q.allow && !q.allow(st, i)) continue;
                cand.push(i);
                total = f32(total + w[i]);
                if (req && st.doors[i] === req) {
                    exact.push(i);
                    exactTotal = f32(exactTotal + w[i]);
                }
            }
            if (!cand.length || !(total > 0)) return null;
            const r = new IsaacRNG(q.seed, SELECTOR_SHIFT_INDEX);
            const first = r.randomFloat();
            let pool = cand;
            let poolTotal = total;
            if (exact.length) {
                const gate = f32(f32(exactTotal / total) * EXACT_DOOR_FACTOR);
                if (r.randomFloat() < gate) {
                    pool = exact;
                    poolTotal = exactTotal;
                }
            }
            const threshold = f32(first * poolTotal);
            let sum = 0;
            for (const i of pool) {
                sum = f32(sum + w[i]);
                if (threshold < sum) {
                    if (q.reduceWeight !== false) w[i] = Math.max(f32(w[i] * WEIGHT_DECAY), MIN_WEIGHT);
                    return st.entry(i);
                }
            }
            return null;
        }

        /* the same choice over several stages' lists concatenated in order (the Void draws from stages 1..17) */
        _selectUnion(q) {
            const minV = q.minVariant == null ? 0 : q.minVariant;
            const maxV = q.maxVariant == null ? MAX_VARIANT : q.maxVariant;
            const minD = q.minDifficulty == null ? 1 : q.minDifficulty;
            const maxD = q.maxDifficulty == null ? 10 : q.maxDifficulty;
            const shape = q.shape == null ? ANY_SHAPE : q.shape;
            const req = q.doors || 0;
            const sub = q.subtype == null ? ANY_SUBTYPE : q.subtype;
            const cand = [];
            const exact = [];
            let total = 0;
            let exactTotal = 0;
            for (const s of q.stages) {
                const st = this.stage(s);
                const list = st.byType.get(q.type);
                if (!list) continue;
                for (const i of list) {
                    if (shape !== ANY_SHAPE && st.shape[i] !== shape) continue;
                    const v = st.variant[i];
                    if (v < minV || v > maxV) continue;
                    const d = st.difficulty[i];
                    if (d < minD || d > maxD) continue;
                    if ((req & st.doors[i]) !== req) continue;
                    if (sub !== ANY_SUBTYPE && st.subtype[i] !== sub) continue;
                    cand.push([st, i]);
                    total = f32(total + st.weight[i]);
                    if (req && st.doors[i] === req) {
                        exact.push([st, i]);
                        exactTotal = f32(exactTotal + st.weight[i]);
                    }
                }
            }
            if (!cand.length || !(total > 0)) return null;
            const r = new IsaacRNG(q.seed, SELECTOR_SHIFT_INDEX);
            const first = r.randomFloat();
            let pool = cand;
            let poolTotal = total;
            if (exact.length && r.randomFloat() < f32(f32(exactTotal / total) * EXACT_DOOR_FACTOR)) {
                pool = exact;
                poolTotal = exactTotal;
            }
            const threshold = f32(first * poolTotal);
            let sum = 0;
            for (const [st, i] of pool) {
                sum = f32(sum + st.weight[i]);
                if (threshold < sum) {
                    if (q.reduceWeight !== false) st.weight[i] = Math.max(f32(st.weight[i] * WEIGHT_DECAY), MIN_WEIGHT);
                    return st.entry(i);
                }
            }
            return null;
        }

        /* shapes of type-1 rooms in a difficulty window (generate_dungeon's candidate query) → { count, mask } */
        shapesInWindow(stages, minD, maxD) {
            let count = 0;
            let mask = 0;
            for (const s of stages) {
                const st = this.stage(s);
                for (const i of st.byType.get(1) || []) {
                    const d = st.difficulty[i];
                    if (d < minD || d > maxD) continue;
                    count++;
                    mask |= 1 << st.shape[i];
                }
            }
            return { count, mask };
        }
    }

    /* --------------------------------------------------- Export --------------------------------------------------- */

    const roomConfig = { RoomConfig, StageRooms, ANY_SHAPE, ANY_SUBTYPE, MAX_VARIANT };

    const ns = root.TSA || (root.TSA = {});
    ns.roomConfig = roomConfig;
    if (typeof module !== 'undefined' && module.exports) module.exports = roomConfig;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
