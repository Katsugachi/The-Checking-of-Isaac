/* Isaac Seed Analyser – floor layout generator (TSA.generator), a port of the game's LevelGenerator (VA 009adaf0 to
 * 009b1b20) following the MIT-licensed isaac-offline-map-generator reconstruction (github.com/zdd14990), re-checked
 * against the decompilation. Loads as a classic script (window.TSA.generator), in a Web Worker and in Node. */
(function (root) {
    'use strict';

    /* ------------------------------------------------- Constants -------------------------------------------------- */

    const T = root.TSA || {};
    const rng = T.rng || require('./tsa-rng.js');
    const geo = T.geo || require('./tsa-geometry.js');
    const { IsaacRNG } = rng;
    const { GRID, CELLS, SHAPE, DIRECTIONS } = geo;

    const GENERATOR_SHIFT_INDEX = 35;            // (5, 9, 7)
    const START_SOURCE_WANTS_ALL = 16;           // from this target size on, the start room opens every candidate
    const XL_BOSS_SPACE = 3;                    // XL: free cells needed beyond the first boss room
    const LINKED_NEIGHBOUR_CHANCE = 10;          // XL/Void: 1 in 10 to accept a cell that touches two rooms
    const QUEUE_BACK_CHANCE = 3;                 // 1 in 3 placed rooms are expanded last instead of next
    const FORCE_DEAD_END_TRIES = 5;
    const SECRET_BASE_SCORE = 10;
    const SECRET_SCORE_SPREAD = 5;
    const BLOCKED_PENALTY = 100;
    const TWO_NEIGHBOUR_PENALTY = 3;
    const ONE_NEIGHBOUR_PENALTY = 6;
    // cells checked around an Ultra Secret candidate: two steps straight or one diagonal step away
    const ULTRA_OUTER = [[-2, 0], [-1, -1], [0, -2], [1, -1], [2, 0], [1, 1], [0, 2], [-1, 1]];

    /* ------------------------------------------------ Room record ------------------------------------------------- */

    function makeRoom(x, y, shape) {
        return {
            x, y, shape, id: -1, doors: 0, originDir: -1, originSlot: -1, linkX: -1, linkY: -1,
            neighbors: new Set(), deadEnd: false, distance: 0,
            type: 1, variant: -1, subtype: -1,               // filled by the floor pipeline
        };
    }

    /* ---------------------------------------------- Level generator ----------------------------------------------- */

    /* Rooms grow out of the start cell in breadth-first order with random large-room candidates; dead ends are found
     * and sorted by distance; special rooms later take over dead ends ("end rooms") and may reshape them; Secret and
     * Ultra Secret rooms are dropped into empty cells by a scoring pass. */
    class LevelGenerator {
        constructor(seed) {
            this.rng = new IsaacRNG(seed, GENERATOR_SHIFT_INDEX);
            this.allowedShapes = 0;
            this.map = new Int32Array(CELLS).fill(-1);
            this.blocked = new Uint8Array(CELLS);
            this.rooms = [];
            this.deadEnds = [];
            this.nonDeadEnds = [];
            this.isXL = false;
            this.isStage11 = false;                 // Dark Room/Chest: no room directly above the start room
            this.isVoid = false;
            this.loops = 0;                          // queue pops, for the "N rooms in M loops" log line
        }

        /* ---------------------------------------------- Grid checks ----------------------------------------------- */

        shapeAllowed(shape) {
            return (this.allowedShapes & (1 << shape)) !== 0;
        }

        isPosFree(x, y, shape) {
            let ch6Forbidden = -1;
            if (this.isStage11 && this.rooms.length) ch6Forbidden = geo.index(this.rooms[0].x, this.rooms[0].y - 1);
            for (const o of geo.OFFSETS[shape]) {
                const i = geo.index(x + o[0], y + o[1]);
                if (i < 0) return false;
                if (i === ch6Forbidden) return false;
                if (this.map[i] >= 0 || this.blocked[i]) return false;
            }
            return true;
        }

        /* rooms other than the one at (x, y) that touch it orthogonally (VA 009b0440) */
        neighborLinks(x, y) {
            const c = geo.index(x, y);
            const self = c >= 0 ? this.map[c] : -1;
            let n = 0;
            for (const d of DIRECTIONS) {
                const i = geo.index(x + d[0], y + d[1]);
                if (i < 0) continue;
                const r = this.map[i];
                if (r >= 0 && r !== self) n++;
            }
            return n;
        }

        /* every neighbour behind one of the room's door cells must have a door back (VA 009b0240) */
        placementValid(room) {
            for (let slot = 0; slot < 8; slot++) {
                const src = geo.doorSource(room.x, room.y, room.shape, slot);
                const t = geo.doorTarget(room.x, room.y, room.shape, slot, true);
                if (!t) continue;
                const ti = geo.index(t[0], t[1]);
                if (ti < 0) continue;
                const nid = this.map[ti];
                if (nid < 0) continue;
                if (!src) return false;
                const nb = this.rooms[nid];
                let back = false;
                for (let s = 0; s < 8 && !back; s++) {
                    const bt = geo.doorTarget(nb.x, nb.y, nb.shape, s, false);
                    if (bt && bt[0] === src[0] && bt[1] === src[1]) back = true;
                }
                if (!back) return false;
            }
            return true;
        }

        place(room) {
            room.id = this.rooms.length;
            this.rooms.push(room);
            for (const o of geo.OFFSETS[room.shape]) this.map[geo.index(room.x + o[0], room.y + o[1])] = room.id;
            return room;
        }

        /* ------------------------------------------ Growing the topology ------------------------------------------ */

        _candidate(x, y, shape, source, slot, t) {
            const r = makeRoom(x, y, shape);
            r.originDir = slot & 3;
            r.originSlot = slot;
            r.linkX = t[0];
            r.linkY = t[1];
            r.distance = source.distance + 1;
            return r;
        }

        /* rooms that could be attached behind each door of a room (VA 009b0b00); one draw per large template */
        candidates(id, forceAllLarge) {
            const src = this.rooms[id];
            const out = [];
            const oneAllowed = this.shapeAllowed(SHAPE.S1x1);
            for (let slot = 0; slot < 8; slot++) {
                const t = geo.doorTarget(src.x, src.y, src.shape, slot, false);
                if (!t || geo.index(t[0], t[1]) < 0) continue;
                if (!this.isPosFree(t[0], t[1], SHAPE.S1x1)) continue;
                if (oneAllowed) out.push(this._candidate(t[0], t[1], SHAPE.S1x1, src, slot, t));
                for (const tpl of geo.largeCandidates(t[0], t[1], slot & 3)) {
                    const draw = this.rng.next();
                    const gate = draw % tpl.divisor === 0 || !oneAllowed || forceAllLarge;
                    if (!gate || !this.shapeAllowed(tpl.shape)) continue;
                    if (!this.isPosFree(tpl.x, tpl.y, tpl.shape)) continue;
                    out.push(this._candidate(tpl.x, tpl.y, tpl.shape, src, slot, t));
                }
            }
            return out;
        }

        shuffle(list) {
            for (let n = list.length; n > 1; n--) {
                const j = this.rng.next() % n;
                const t = list[n - 1];
                list[n - 1] = list[j];
                list[j] = t;
            }
        }

        _growRooms(target, start) {
            this.place(start);
            const queue = [start.id];
            let placed = 0;
            while (queue.length && placed < target) {
                const sid = queue.shift();
                this.loops++;
                const cand = this.candidates(sid, false);
                this.shuffle(cand);
                let wanted;
                if (sid === start.id) {
                    wanted = target < START_SOURCE_WANTS_ALL ? 2 + (this.rng.next() & 1) : cand.length;
                } else {
                    let bits = 0;
                    for (let k = 0; k < 4; k++) bits += this.rng.next() & 1;
                    wanted = Math.min(cand.length, bits);
                }
                let fromSource = 0;
                for (const c of cand) {
                    if (!this.isPosFree(c.x, c.y, c.shape)) continue;
                    if (this.neighborLinks(c.linkX, c.linkY) >= 2) {
                        if (!(this.isXL || this.isVoid)) continue;
                        if (this.rng.next() % LINKED_NEIGHBOUR_CHANCE !== 0) continue;
                    }
                    if (!this.placementValid(c)) continue;
                    const r = this.place(c);
                    if (this.rng.next() % QUEUE_BACK_CHANCE === 0) queue.push(r.id);
                    else queue.unshift(r.id);
                    placed++;
                    fromSource++;
                    if (fromSource >= wanted || placed >= target) break;
                }
            }
        }

        /* ------------------------------------------ Doors and dead ends ------------------------------------------- */

        updateConnections(room) {
            room.doors = 0;
            room.neighbors.clear();
            for (let slot = 0; slot < 8; slot++) {
                const t = geo.doorTarget(room.x, room.y, room.shape, slot, false);
                if (!t) continue;
                const i = geo.index(t[0], t[1]);
                if (i < 0) continue;
                const n = this.map[i];
                if (n < 0 || n === room.id) continue;
                room.doors |= 1 << slot;
                room.neighbors.add(n);
            }
        }

        _markDeadEnds() {
            for (let k = 1; k < this.rooms.length; k++) {
                const r = this.rooms[k];
                if (this.neighborLinks(r.linkX, r.linkY) < 2) r.deadEnd = true;
            }
            for (let k = 1; k < this.rooms.length; k++) {
                const r = this.rooms[k];
                if (r.linkX < 0) continue;
                const d = DIRECTIONS[(r.originDir + 2) & 3];
                const pi = geo.index(r.linkX + d[0], r.linkY + d[1]);
                const pid = pi >= 0 ? this.map[pi] : -1;
                if (pid >= 0) this.rooms[pid].deadEnd = false;
            }
        }

        classifyDeadEnds() {
            this.deadEnds = [];
            this.nonDeadEnds = [];
            this._markDeadEnds();
            for (const r of this.rooms) {
                this.updateConnections(r);
                (r.deadEnd ? this.deadEnds : this.nonDeadEnds).push(r.id);
            }
        }

        _forceNewDeadEnd() {
            for (let k = 0; k < this.rooms.length; k++) {
                for (const c of this.candidates(this.rooms[k].id, true)) {
                    if (!this.isPosFree(c.x, c.y, c.shape)) continue;
                    if (this.neighborLinks(c.linkX, c.linkY) >= 2) continue;
                    this.place(c);
                    return true;
                }
            }
            return false;
        }

        /* one topology attempt (LevelGenerator::Generate body); the caller checks deadEnds.length */
        generateOnce(target, requiredDeadEnds, allowedShapes) {
            this.allowedShapes = allowedShapes;
            this.map.fill(-1);
            this.rooms = [];
            this.deadEnds = [];
            this.nonDeadEnds = [];
            this.loops = 0;
            this._growRooms(target, makeRoom(geo.START_COLUMN, geo.START_LINE, SHAPE.S1x1));
            this.placedCount = this.rooms.length - 1;
            this.classifyDeadEnds();
            for (let left = FORCE_DEAD_END_TRIES; this.deadEnds.length < requiredDeadEnds && left > 0; left--) {
                this._forceNewDeadEnd();
                this.classifyDeadEnds();
            }
            // in-place selection sort, farthest first (a stable sort would order ties differently)
            const de = this.deadEnds;
            for (let p = 0; p < de.length; p++) {
                let best = p;
                for (let s = p + 1; s < de.length; s++) {
                    if (this.rooms[de[best]].distance < this.rooms[de[s]].distance) best = s;
                }
                const t = de[p];
                de[p] = de[best];
                de[best] = t;
            }
        }

        /* ---------------------- End rooms, boss rooms and blocked cells (after the topology) ---------------------- */

        rebuildAllConnections() {
            for (const r of this.rooms) this.updateConnections(r);
        }

        /* Try to turn dead end `id` into a room of `shape` whose doors are `doorMask` (LevelGenerator::room_matches_mask,
         * VA 009b1220): the 1x1 cell itself, then the 13 large templates grown away from the parent. */
        reshapeEndRoom(id, shape, doorMask) {
            const room = this.rooms[id];
            const dir = room.originDir;
            const opp = (dir + 2) & 3;
            const tries = [{ x: room.linkX, y: room.linkY, shape: SHAPE.S1x1, slot: opp }];
            const slotRoles = [opp, opp + 4, opp, opp + 4, opp, opp + 4, opp, opp + 4, opp, opp + 4, opp, opp, opp];
            const tpls = geo.largeCandidates(room.linkX, room.linkY, dir);
            for (let k = 0; k < tpls.length; k++) tries.push({ x: tpls[k].x, y: tpls[k].y, shape: tpls[k].shape, slot: slotRoles[k] });
            for (const c of tries) {
                if (c.shape !== shape) continue;
                if (!(doorMask & (1 << c.slot))) continue;
                let ok = true;
                for (const o of geo.OFFSETS[c.shape]) {
                    const i = geo.index(c.x + o[0], c.y + o[1]);
                    if (i < 0 || (this.map[i] !== -1 && this.map[i] !== id)) { ok = false; break; }
                }
                if (!ok) continue;
                let external = 0;
                for (let slot = 0; slot < 8 && ok; slot++) {
                    const t = geo.doorTarget(c.x, c.y, c.shape, slot, false);
                    if (!t) continue;
                    const i = geo.index(t[0], t[1]);
                    if (i < 0) continue;
                    const n = this.map[i];
                    if (n < 0 || n === id) continue;
                    if (!this.rooms[n].countExempt) external++;
                    if (!(doorMask & (1 << slot))) ok = false;
                }
                if (!ok || external >= 2) continue;
                for (const o of geo.OFFSETS[room.shape]) {
                    const i = geo.index(room.x + o[0], room.y + o[1]);
                    if (i >= 0 && this.map[i] === id) this.map[i] = -1;
                }
                room.x = c.x;
                room.y = c.y;
                room.shape = c.shape;
                for (const o of geo.OFFSETS[room.shape]) this.map[geo.index(room.x + o[0], room.y + o[1])] = id;
                this.rebuildAllConnections();
                return true;
            }
            return false;
        }

        /* take the first dead end (in list order) that can host the config; removes it from the list */
        takeEndRoom(entry, minDistance) {
            for (let p = 0; p < this.deadEnds.length; p++) {
                const id = this.deadEnds[p];
                if (minDistance != null && !(this.rooms[id].distance > minDistance)) continue;
                if (!this.reshapeEndRoom(id, entry.shape, entry.doors)) continue;
                this.deadEnds.splice(p, 1);
                return id;
            }
            return -1;
        }

        /* LevelGenerator::DetermineBossRoom (009aed50): first dead end more than one step from the start that can take
         * the boss room; on XL floors the three cells beyond it (away from its parent) must be free and touch no other
         * room, so the second boss room fits */
        takeBossRoom(entry) {
            for (let p = 0; p < this.deadEnds.length; p++) {
                const id = this.deadEnds[p];
                const room = this.rooms[id];
                if (!(room.distance > 1)) continue;
                if (this.isXL && !this._roomBeyond(room)) continue;
                if (!this.reshapeEndRoom(id, entry.shape, entry.doors)) continue;
                this.deadEnds.splice(p, 1);
                return id;
            }
            return -1;
        }

        _roomBeyond(room) {
            const d = DIRECTIONS[room.originDir];
            let x = room.linkX;
            let y = room.linkY;
            let ok = true;
            for (let k = 0; k < XL_BOSS_SPACE; k++) {
                x += d[0];
                y += d[1];
                const i = geo.index(x, y);
                let free = false;
                if (i >= 0) free = this.map[i] === room.id || this.map[i] < 0;
                let touching = 0;
                for (const n of DIRECTIONS) {
                    const ni = geo.index(x + n[0], y + n[1]);
                    if (ni >= 0 && this.map[ni] >= 0 && this.map[ni] !== room.id) touching++;
                }
                ok = touching < 1 ? (free && ok) : false;
            }
            return ok;
        }

        /* LevelGenerator::BlockPosition */
        block(x, y) {
            const i = geo.index(x, y);
            if (i >= 0) this.blocked[i] = 1;
        }

        /* XL: grow a second boss room straight out of the first (arm of VA 009aef10) */
        addExtraBossRoom(primaryId, requiredDoors) {
            const cand = this.candidates(primaryId, false);
            this.shuffle(cand);
            let made = -1;
            for (const c of cand) {
                if (!this.isPosFree(c.x, c.y, c.shape)) continue;
                if (this.neighborLinks(c.linkX, c.linkY) >= 2) continue;
                if (!(requiredDoors & (1 << c.originSlot))) continue;
                const r = this.place(c);
                r.deadEnd = true;
                made = r.id;
                break;
            }
            this.rebuildAllConnections();
            return made;
        }

        /* center + 4 neighbours of every cell of a room become unusable for Secret/Ultra (VA 009b1860) */
        blockAround(id) {
            for (const o of geo.OFFSETS[this.rooms[id].shape]) {
                const x = this.rooms[id].x + o[0];
                const y = this.rooms[id].y + o[1];
                for (const d of [[0, 0]].concat(DIRECTIONS)) {
                    const i = geo.index(x + d[0], y + d[1]);
                    if (i >= 0) this.blocked[i] = 1;
                }
            }
        }

        /* ------------------------------------- Secret and Ultra Secret rooms -------------------------------------- */

        _appendSingle(index) {
            const r = makeRoom(index % GRID, Math.floor(index / GRID), SHAPE.S1x1);
            this.place(r);
            return r;
        }

        /* LevelGenerator::PlaceSecretRoom (VA 009ae170) */
        placeSecret(forbidden) {
            let best = [];
            let bestScore = 0;
            for (let i = 0; i < CELLS; i++) {
                if (this.map[i] >= 0 || forbidden.has(i) || this.blocked[i]) continue;
                let score = this.rng.next() % SECRET_SCORE_SPREAD + SECRET_BASE_SCORE;
                const x = i % GRID;
                const y = Math.floor(i / GRID);
                let count = 0;
                for (let dir = 0; dir < 4; dir++) {
                    const d = DIRECTIONS[dir];
                    const ni = geo.index(x + d[0], y + d[1]);
                    if (ni < 0) continue;
                    const nid = this.map[ni];
                    if (nid < 0) continue;
                    const nb = this.rooms[nid];
                    if (!geo.doorTarget(nb.x, nb.y, nb.shape, (dir + 2) & 3, false)) score -= BLOCKED_PENALTY;
                    else count++;
                }
                if (!count || score < 0) continue;
                const fin = count >= 3 ? score : score - (count === 2 ? TWO_NEIGHBOUR_PENALTY : ONE_NEIGHBOUR_PENALTY);
                if (fin > bestScore) {
                    bestScore = fin;
                    best = [i];
                } else if (fin === bestScore) best.push(i);
            }
            if (!best.length) return -1;
            const pick = best[this.rng.next() % best.length];
            const r = this._appendSingle(pick);
            this.updateConnections(r);
            const x = r.x;
            const y = r.y;
            for (const d of DIRECTIONS) {
                const ni = geo.index(x + d[0], y + d[1]);
                if (ni >= 0 && this.map[ni] >= 0) this.updateConnections(this.rooms[this.map[ni]]);
            }
            return r.id;
        }

        _ultraNeighbourOk(room, off, forbidden) {
            for (let dir = 0; dir < 4; dir++) {
                const d = DIRECTIONS[dir];
                if (d[0] * off[0] + d[1] * off[1] <= 0) continue;
                const t = geo.doorTarget(room.x, room.y, room.shape, (dir + 2) & 3, false);
                const i = t ? geo.index(t[0], t[1]) : -1;
                if (i < 0 || forbidden.has(i)) return false;
            }
            return true;
        }

        /* LevelGenerator::PlaceUltraSecretRoom (VA 009ae640); returns id or -1. Red doors are recorded in room.redDoors. */
        placeUltraSecret(forbidden) {
            let best = [];
            let bestScore = 0;
            for (let i = 0; i < CELLS; i++) {
                if (this.map[i] >= 0 || this.blocked[i] || forbidden.has(i)) continue;
                let score = this.rng.next() % SECRET_SCORE_SPREAD + SECRET_BASE_SCORE;
                const x = i % GRID;
                const y = Math.floor(i / GRID);
                for (const d of DIRECTIONS) {
                    const ni = geo.index(x + d[0], y + d[1]);
                    if (ni < 0) continue;
                    if (this.map[ni] >= 0 || this.blocked[ni]) {
                        score -= BLOCKED_PENALTY;
                        break;
                    }
                }
                let count = 0;
                if (score >= 0) {
                    for (const off of ULTRA_OUTER) {
                        if (score < 0) break;
                        const oi = geo.index(x + off[0], y + off[1]);
                        if (oi < 0) continue;
                        const rid = this.map[oi];
                        if (rid < 0) continue;
                        if (!this._ultraNeighbourOk(this.rooms[rid], off, forbidden)) score -= BLOCKED_PENALTY;
                        count++;
                    }
                }
                if (!count || score < 0) continue;
                const fin = count >= 3 ? score : score - (count === 2 ? TWO_NEIGHBOUR_PENALTY : ONE_NEIGHBOUR_PENALTY);
                if (fin > bestScore) {
                    bestScore = fin;
                    best = [i];
                } else if (fin === bestScore) best.push(i);
            }
            if (!best.length) return -1;
            const pick = best[this.rng.next() % best.length];
            const r = this._appendSingle(pick);
            this.updateConnections(r);
            // rooms around it get "red room" doors into the empty cells next to the Ultra Secret room
            const ux = r.x;
            const uy = r.y;
            for (const off of ULTRA_OUTER) {
                const oi = geo.index(ux + off[0], uy + off[1]);
                if (oi < 0) continue;
                const rid = this.map[oi];
                if (rid < 0) continue;
                const room = this.rooms[rid];
                for (let slot = 0; slot < 8; slot++) {
                    const t = geo.doorTarget(room.x, room.y, room.shape, slot, false);
                    const ti = t ? geo.index(t[0], t[1]) : -1;
                    if (ti < 0 || this.map[ti] >= 0) continue;
                    if (Math.abs(t[0] - ux) + Math.abs(t[1] - uy) !== 1) continue;
                    room.doors |= 1 << slot;
                    (room.redDoors || (room.redDoors = [])).push(ti);
                }
            }
            return r.id;
        }
    }

    /* --------------------------------------------------- Export --------------------------------------------------- */

    const generator = { LevelGenerator, makeRoom, GENERATOR_SHIFT_INDEX, START_SOURCE_WANTS_ALL };

    const ns = root.TSA || (root.TSA = {});
    ns.generator = generator;
    if (typeof module !== 'undefined' && module.exports) module.exports = generator;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
