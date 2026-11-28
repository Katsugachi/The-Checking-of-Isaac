/* Isaac Seed Analyser – random number core (TSA.rng), bit-exact to isaac-ng.exe v1.9.7.17 (Repentance+, Steam build
 * 22878971); cross-checked with the MIT-licensed isaac-offline-map-generator (github.com/zdd14990) and the game's
 * log.txt. Loads as a classic script (window.TSA.rng), inside a Web Worker (importScripts) and in Node (require). */
(function (root) {
    'use strict';

    /* --------------------------------------------- Xorshift generator --------------------------------------------- */
    // Everything random in a run comes from one 32-bit xorshift generator: state + one of 81 shift triples ("shift
    // index"), Next() = three xorshifts, RandomInt(n) = Next() % n, RandomFloat() in x86 single precision
    // (Math.fround). The 81 full-period (a, b, c) triples from Marsaglia's xorshift paper, in the game's table order.
    const SHIFT_TRIPLES = [
        [1, 3, 10], [1, 5, 16], [1, 5, 19], [1, 9, 29], [1, 11, 6], [1, 11, 16], [1, 19, 3], [1, 21, 20], [1, 27, 27],
        [2, 5, 15], [2, 5, 21], [2, 7, 7], [2, 7, 9], [2, 7, 25], [2, 9, 15], [2, 15, 17], [2, 15, 25], [2, 21, 9],
        [3, 1, 14], [3, 3, 26], [3, 3, 28], [3, 3, 29], [3, 5, 20], [3, 5, 22], [3, 5, 25], [3, 7, 29], [3, 13, 7],
        [3, 23, 25], [3, 25, 24], [3, 27, 11], [4, 3, 17], [4, 3, 27], [4, 5, 15], [5, 3, 21], [5, 7, 22], [5, 9, 7],
        [5, 9, 28], [5, 9, 31], [5, 13, 6], [5, 15, 17], [5, 17, 13], [5, 21, 12], [5, 27, 8], [5, 27, 21], [5, 27, 25],
        [5, 27, 28], [6, 1, 11], [6, 3, 17], [6, 17, 9], [6, 21, 7], [6, 21, 13], [7, 1, 9], [7, 1, 18], [7, 1, 25],
        [7, 13, 25], [7, 17, 21], [7, 25, 12], [7, 25, 20], [8, 7, 23], [8, 9, 23], [9, 5, 14], [9, 5, 25], [9, 11, 19],
        [9, 21, 16], [10, 9, 21], [10, 9, 25], [11, 7, 12], [11, 7, 16], [11, 17, 13], [11, 21, 13], [12, 9, 23],
        [13, 3, 17], [13, 3, 27], [13, 5, 19], [13, 17, 15], [14, 1, 15], [14, 13, 15], [15, 1, 29], [17, 15, 20],
        [17, 15, 23], [17, 15, 26],
    ];
    const MAX_SHIFT_INDEX = SHIFT_TRIPLES.length - 1;     // RNG::SetSeed clamps larger indices to this one
    // RandomFloat multiplies the float32 of the state by the float32 with bit pattern 0x2F7FFFFE (just under 2^-32).
    const RANDOM_FLOAT_SCALE = new Float32Array(new Uint32Array([0x2F7FFFFE]).buffer)[0];
    const f32 = Math.fround;

    class IsaacRNG {
        constructor(seed, shiftIndex) {
            this.seed = seed >>> 0;
            const t = SHIFT_TRIPLES[Math.min(shiftIndex >>> 0, MAX_SHIFT_INDEX)];
            this.a = t[0];
            this.b = t[1];
            this.c = t[2];
        }

        /* a generator continuing from another one's current state with the same shifts (the game copies RNG objects) */
        clone() {
            const r = Object.create(IsaacRNG.prototype);
            r.seed = this.seed;
            r.a = this.a;
            r.b = this.b;
            r.c = this.c;
            return r;
        }

        setSeed(seed, shiftIndex) {
            this.seed = seed >>> 0;
            const t = SHIFT_TRIPLES[Math.min(shiftIndex >>> 0, MAX_SHIFT_INDEX)];
            this.a = t[0];
            this.b = t[1];
            this.c = t[2];
        }

        next() {
            let s = this.seed;
            s ^= s >>> this.a;
            s ^= s << this.b;
            s ^= s >>> this.c;
            return (this.seed = s >>> 0);
        }

        /* Next() % n; n = 0 gives 0 like the game */
        randomInt(n) {
            const v = this.next();
            return n ? v % n : 0;
        }

        randomFloat() {
            return f32(f32(this.next()) * RANDOM_FLOAT_SCALE);
        }

        /* k draws; returns the state after them (= the k-th draw) */
        skip(k) {
            for (let i = 0; i < k; i++) this.next();
            return this.seed;
        }
    }

    /* float32 of a raw state as RandomFloat would turn it into [0, 1) without drawing again */
    function unitFromState(state) {
        return f32(f32(state >>> 0) * RANDOM_FLOAT_SCALE);
    }

    /* one xorshift step on a bare value with a given shift index (handy for "seed → next" derivations) */
    function step(seed, shiftIndex) {
        const r = new IsaacRNG(seed, shiftIndex);
        return r.next();
    }

    /* ------------------------------------------------ Seed strings ------------------------------------------------ */
    // "XXXX XXXX": 8 characters from a 32-letter alphabet = 40 bits: the 32 seed bits XOR a mask, then an 8-bit
    // checksum
    const SEED_ALPHABET = 'ABCDEFGHJKLMNPQRSTWXYZ01234V6789';
    const SEED_XOR_MASK = 0x0FEF7FFD;
    const SEED_CHARS = 8;
    const SEED_BITS_PER_CHAR = 5;
    const CHECKSUM_BITS = 8;
    const CHECKSUM_STEP_SHIFT = 5;
    // characters people type that are not in the alphabet but obviously mean one that is
    const LOOKALIKES = { O: '0', I: '1', U: 'V', '5': 'V' };

    function seedChecksum(seed) {
        let s = seed >>> 0;
        let sum = 0;
        while (s) {
            sum = (sum + (s & 0xFF)) & 0xFF;
            s >>>= CHECKSUM_STEP_SHIFT;
            sum = ((sum << 1) + (sum >>> 7)) & 0xFF;
        }
        return sum;
    }

    /* uint32 run seed (1..2^32-1) → "XXXX XXXX" */
    function seedToString(seed) {
        const s = seed >>> 0;
        // 40 bits do not fit a 32-bit int: keep the top 32 bits (masked seed) and the checksum byte apart
        const hi = (s ^ SEED_XOR_MASK) >>> 0;
        const lo = seedChecksum(s);
        let out = '';
        for (let i = SEED_CHARS - 1; i >= 0; i--) {
            const bit = i * SEED_BITS_PER_CHAR;           // position of this character's lowest bit in the 40-bit value
            let v;
            if (bit >= CHECKSUM_BITS) v = (hi >>> (bit - CHECKSUM_BITS)) & 0x1F;
            else v = ((hi << (CHECKSUM_BITS - bit)) | (lo >>> bit)) & 0x1F;
            out += SEED_ALPHABET[v];
            if (i === SEED_CHARS / 2) out += ' ';
        }
        return out;
    }

    /* Typed text → canonical "XXXX XXXX", or '' when it cannot be a seed (wrong length, bad character, bad checksum). */
    function normalizeSeed(text) {
        let chars = '';
        for (const ch of String(text ?? '').toUpperCase()) {
            if (ch === ' ' || ch === '-') continue;
            const c = LOOKALIKES[ch] || ch;
            if (SEED_ALPHABET.indexOf(c) < 0) return '';
            chars += c;
        }
        if (chars.length !== SEED_CHARS) return '';
        const display = chars.slice(0, 4) + ' ' + chars.slice(4);
        return stringToSeed(display) ? display : '';
    }

    /* "XXXX XXXX" (or 8 characters) → uint32 seed, 0 if invalid */
    function stringToSeed(text) {
        const chars = String(text).replace(' ', '');
        if (chars.length !== SEED_CHARS) return 0;
        let hi = 0;                                         // bits 39..8 (the masked seed)
        let lo = 0;                                         // bits 7..0 (the checksum)
        for (let i = 0; i < SEED_CHARS; i++) {
            const v = SEED_ALPHABET.indexOf(chars[i]);
            if (v < 0) return 0;
            const bit = (SEED_CHARS - 1 - i) * SEED_BITS_PER_CHAR;
            for (let k = 0; k < SEED_BITS_PER_CHAR; k++) {
                if (!((v >>> k) & 1)) continue;
                const b = bit + k;
                if (b >= CHECKSUM_BITS) hi |= 1 << (b - CHECKSUM_BITS);
                else lo |= 1 << b;
            }
        }
        const seed = ((hi >>> 0) ^ SEED_XOR_MASK) >>> 0;
        if (!seed || seedChecksum(seed) !== lo) return 0;
        return seed;
    }

    /* a random valid run seed; rand: () => [0, 1), defaults to Math.random */
    function randomSeed(rand) {
        const r = rand || Math.random;
        let s = 0;
        while (!s) s = (Math.floor(r() * 0x10000) * 0x10000 + Math.floor(r() * 0x10000)) >>> 0;
        return s;
    }

    /* ------------------------------------------------ Stage seeds ------------------------------------------------- */
    // the run seed drives one generator that hands out a seed per floor slot, then the player-init seed
    const START_SEQUENCE_SHIFT_INDEX = 27;               // (3, 23, 25)
    const STAGE_SEED_SLOTS = 14;                         // LevelStage 0..13 (13 = Home)

    /* Seeds::SetStartSeed: one seed per stage slot, then the player-init seed */
    function stageSeeds(startSeed) {
        const r = new IsaacRNG(startSeed, START_SEQUENCE_SHIFT_INDEX);
        const stages = [];
        for (let i = 0; i < STAGE_SEED_SLOTS; i++) stages.push(r.next());
        return { stages, playerInit: r.next(), after: r.seed };
    }

    /* -------------------------------------------------- MT19937 --------------------------------------------------- */
    // the C++ std::mt19937 the game uses for one-off shuffles (boss pools, item pools)
    const MT_N = 624;
    const MT_M = 397;
    const MT_INIT_MULT = 0x6C078965;
    const MT_MATRIX = 0x9908B0DF;

    class MT19937 {
        constructor(seed) {
            const mt = this.mt = new Uint32Array(MT_N);
            mt[0] = seed >>> 0;
            for (let i = 1; i < MT_N; i++) {
                const p = mt[i - 1] ^ (mt[i - 1] >>> 30);
                // 32-bit multiply without losing low bits to double rounding
                mt[i] = ((((p >>> 16) * MT_INIT_MULT) << 16) + (p & 0xFFFF) * MT_INIT_MULT + i) >>> 0;
            }
            this.i = MT_N;
        }

        next() {
            const mt = this.mt;
            if (this.i >= MT_N) {
                for (let k = 0; k < MT_N; k++) {
                    const y = (mt[k] & 0x80000000) | (mt[(k + 1) % MT_N] & 0x7FFFFFFF);
                    mt[k] = mt[(k + MT_M) % MT_N] ^ (y >>> 1) ^ (y & 1 ? MT_MATRIX : 0);
                }
                this.i = 0;
            }
            let y = mt[this.i++];
            y ^= y >>> 11;
            y ^= (y << 7) & 0x9D2C5680;
            y ^= (y << 15) & 0xEFC60000;
            y ^= y >>> 18;
            return y >>> 0;
        }
    }

    /* the game's Fisher-Yates with std::mt19937 (back to front, swap with mt() % (i + 1)) – shuffles in place */
    function mtShuffle(list, seed) {
        const mt = new MT19937(seed);
        for (let i = list.length - 1; i > 0; i--) {
            const j = mt.next() % (i + 1);
            const t = list[i];
            list[i] = list[j];
            list[j] = t;
        }
        return list;
    }

    /* mtShuffle without the full generator: the first n − 1 outputs of std::mt19937 only need state words 0 … n − 1
     * and 397 … 397 + n − 2 (the twist of word k reads words k, k + 1 and k + 397), so the seeding stops there.
     * Same result as mtShuffle for lists shorter than 228 – the reverse seed search shuffles one boss pool per seed. */
    const MT_SCRATCH = new Uint32Array(MT_N);           // reused by mtShuffleFast (single-threaded)

    function mtShuffleFast(list, seed) {
        const draws = list.length - 1;
        if (draws < 1) return list;
        const top = MT_M + draws;
        const mt = top < MT_N ? MT_SCRATCH : new Uint32Array(top + 1);
        mt[0] = seed >>> 0;
        for (let i = 1; i <= top; i++) {
            const p = mt[i - 1] ^ (mt[i - 1] >>> 30);
            mt[i] = (Math.imul(p, MT_INIT_MULT) + i) >>> 0;
        }
        for (let k = 0, i = list.length - 1; k < draws; k++, i--) {
            const y0 = (mt[k] & 0x80000000) | (mt[k + 1] & 0x7FFFFFFF);
            let y = (mt[k + MT_M] ^ (y0 >>> 1) ^ (y0 & 1 ? MT_MATRIX : 0)) >>> 0;
            y ^= y >>> 11;
            y ^= (y << 7) & 0x9D2C5680;
            y ^= (y << 15) & 0xEFC60000;
            y ^= y >>> 18;
            const j = (y >>> 0) % (i + 1);
            const t = list[i];
            list[i] = list[j];
            list[j] = t;
        }
        return list;
    }

    /* --------------------------------------------------- Export --------------------------------------------------- */

    const rng = {
        IsaacRNG, SHIFT_TRIPLES, unitFromState, step, f32,
        seedToString, stringToSeed, normalizeSeed, randomSeed, seedChecksum, SEED_ALPHABET,
        stageSeeds, STAGE_SEED_SLOTS, MT19937, mtShuffle, mtShuffleFast,
    };

    const ns = root.TSA || (root.TSA = {});
    ns.rng = rng;
    if (typeof module !== 'undefined' && module.exports) module.exports = rng;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
