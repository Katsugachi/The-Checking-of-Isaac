/* Isaac Seed Analyser – floor grid geometry (TSA.geo): the 13x13 cell grid, room shapes, door slots and the large-room
 * candidates; tables from the game's LevelGenerator helpers (VA 009af370..009b0b00) as reconstructed by the
 * isaac-offline-map-generator project. Loads as a classic script (window.TSA.geo), in a Web Worker and in Node. */
(function (root) {
    'use strict';

    /* ---------------------------------------------- Grid and shapes ----------------------------------------------- */
    // a room occupies one to four cells by its shape; door slots: 0 left, 1 up, 2 right, 3 down, 4..7 the second
    // left/up/right/down door of rooms that are two cells long on that side

    const GRID = 13;
    const CELLS = GRID * GRID;
    const START_COLUMN = 6;
    const START_LINE = 6;
    const START_INDEX = START_LINE * GRID + START_COLUMN;     // 84
    const INVALID = -1;

    const SHAPE = {
        S1x1: 1, IH: 2, IV: 3, S1x2: 4, IIV: 5, S2x1: 6, IIH: 7, S2x2: 8, LTL: 9, LTR: 10, LBL: 11, LBR: 12,
        ANY: 13,                                            // RoomConfig query wildcard
    };
    const ALL_SHAPES_MASK = 0x1FFE;                          // bits 1..12

    // [width, height] per shape (index = shape)
    const DIMENSIONS = [[0, 0], [1, 1], [1, 1], [1, 1], [1, 2], [1, 2], [2, 1], [2, 1], [2, 2], [2, 2], [2, 2], [2, 2], [2, 2]];
    // occupied cells relative to the anchor (top-left of the bounding box)
    const OFFSETS = [
        [], [[0, 0]], [[0, 0]], [[0, 0]], [[0, 0], [0, 1]], [[0, 0], [0, 1]], [[0, 0], [1, 0]], [[0, 0], [1, 0]],
        [[0, 0], [1, 0], [0, 1], [1, 1]], [[1, 0], [0, 1], [1, 1]], [[0, 0], [0, 1], [1, 1]], [[0, 0], [1, 0], [1, 1]],
        [[0, 0], [1, 0], [0, 1]],
    ];
    const DIRECTIONS = [[-1, 0], [0, -1], [1, 0], [0, 1]];   // left, up, right, down

    /* -------------------------------------------- Cells and door slots -------------------------------------------- */

    function index(x, y) {
        return x >= 0 && x < GRID && y >= 0 && y < GRID ? y * GRID + x : INVALID;
    }

    function cells(x, y, shape) {
        return OFFSETS[shape].map(o => [x + o[0], y + o[1]]);
    }

    /* LevelGenerator::has_shape_slot */
    function hasSlot(shape, slot, ignoreThin) {
        const d = DIMENSIONS[shape];
        if (d[1] === 1 && (slot === 4 || slot === 6)) return false;
        if (d[0] === 1 && (slot === 5 || slot === 7)) return false;
        if (!ignoreThin) {
            if ((shape === SHAPE.IV || shape === SHAPE.IIV) && (slot & 1) === 0) return false;
            if ((shape === SHAPE.IH || shape === SHAPE.IIH) && (slot & 1) === 1) return false;
        }
        return true;
    }

    /* the cell of the room a door slot sits in (LevelGenerator::get_door_source_position) – [x, y] or null */
    function doorSource(x, y, shape, slot) {
        if (!hasSlot(shape, slot, false)) return null;
        let o;
        switch (shape) {
            case 1: case 2: case 3: o = [0, 0]; break;
            case 4: case 5: o = slot === 3 || slot === 4 || slot === 6 ? [0, 1] : [0, 0]; break;
            case 6: case 7: o = slot === 2 || slot === 5 || slot === 7 ? [1, 0] : [0, 0]; break;
            case 8:
                o = slot === 2 || slot === 5 ? [1, 0] : slot === 3 || slot === 4 ? [0, 1] : slot === 6 || slot === 7 ? [1, 1] : [0, 0];
                break;
            case 9: o = slot === 0 || slot === 2 || slot === 5 ? [1, 0] : slot === 1 || slot === 3 || slot === 4 ? [0, 1] : [1, 1]; break;
            case 10: o = slot <= 2 ? [0, 0] : slot === 3 || slot === 4 ? [0, 1] : [1, 1]; break;
            case 11: o = slot === 0 || slot === 1 || slot === 3 ? [0, 0] : slot === 2 || slot === 5 ? [1, 0] : [1, 1]; break;
            default: o = slot === 0 || slot === 1 ? [0, 0] : slot === 2 || slot === 5 || slot === 7 ? [1, 0] : [0, 1];
        }
        return [x + o[0], y + o[1]];
    }

    /* the neighbouring cell a door slot leads to (LevelGenerator::get_door_target_position) – [x, y] or null */
    function doorTarget(x, y, shape, slot, ignoreThin) {
        if (!hasSlot(shape, slot, ignoreThin)) return null;
        const w = DIMENSIONS[shape][0];
        const h = DIMENSIONS[shape][1];
        switch (shape) {
            case SHAPE.LTL:
                return [[x, y], [x, y], [x + 2, y], [x, y + 2], [x - 1, y + 1], [x + 1, y - 1], [x + 2, y + 1], [x + 1, y + 2]][slot];
            case SHAPE.LTR:
                return [[x - 1, y], [x, y - 1], [x + 1, y], [x, y + 2], [x - 1, y + 1], [x + 1, y], [x + 2, y + 1], [x + 1, y + 2]][slot];
            case SHAPE.LBL:
                return [[x - 1, y], [x, y - 1], [x + 2, y], [x, y + 1], [x, y + 1], [x + 1, y - 1], [x + 2, y + 1], [x + 1, y + 2]][slot];
            case SHAPE.LBR:
                return [[x - 1, y], [x, y - 1], [x + 2, y], [x, y + 2], [x - 1, y + 1], [x + 1, y - 1], [x + 1, y + 1], [x + 1, y + 1]][slot];
            default:
                return [[x - 1, y], [x, y - 1], [x + w, y], [x, y + h], [x - 1, y + 1], [x + 1, y - 1], [x + w, y + 1], [x + 1, y + h]][slot];
        }
    }

    /* ------------------------------------------- Large-room candidates -------------------------------------------- */
    // The 13 large-room candidates the generator tries behind each door (RVA 0x005B0B00): anchor role, shape role and
    // the 1-in-N chance (one RNG draw each, always drawn).
    const CANDIDATE_DIVISORS = [48, 24, 24, 24, 24, 72, 72, 36, 36, 36, 36, 24, 24];
    const L_SHAPES_BY_DIRECTION = [
        [SHAPE.LBR, SHAPE.LTR, SHAPE.LBL, SHAPE.LTL],
        [SHAPE.LBR, SHAPE.LBL, SHAPE.LTR, SHAPE.LTL],
        [SHAPE.LBL, SHAPE.LTL, SHAPE.LTR, SHAPE.LBR],
        [SHAPE.LTR, SHAPE.LTL, SHAPE.LBL, SHAPE.LBR],
    ];

    /* [{x, y, shape, divisor}] in the game's order for the cell `target` reached by a door facing `direction` */
    function largeCandidates(tx, ty, direction) {
        const d = direction <= 1 ? DIRECTIONS[direction] : [0, 0];
        const bx = tx + d[0];
        const by = ty + d[1];
        const horizontal = direction === 0 || direction === 2;
        const alt = horizontal ? [bx, by - 1] : [bx - 1, by];
        const third = horizontal ? [tx, ty - 1] : [tx - 1, ty];
        const first = horizontal ? [SHAPE.S2x1, SHAPE.S1x2] : [SHAPE.S1x2, SHAPE.S2x1];
        const narrow = horizontal ? [SHAPE.IH, SHAPE.IIH] : [SHAPE.IV, SHAPE.IIV];
        const l = L_SHAPES_BY_DIRECTION[direction];
        const base = [bx, by];
        const target = [tx, ty];
        const anchors = [base, target, third, base, alt, base, alt, base, alt, base, alt, target, base];
        const shapes = [first[0], first[1], first[1], SHAPE.S2x2, SHAPE.S2x2, l[0], l[1], l[2], l[2], l[3], l[3], narrow[0], narrow[1]];
        const out = [];
        for (let i = 0; i < anchors.length; i++) out.push({ x: anchors[i][0], y: anchors[i][1], shape: shapes[i], divisor: CANDIDATE_DIVISORS[i] });
        return out;
    }

    /* --------------------------------------------------- Export --------------------------------------------------- */

    const geo = {
        GRID, CELLS, START_COLUMN, START_LINE, START_INDEX, INVALID, SHAPE, ALL_SHAPES_MASK, DIMENSIONS, OFFSETS, DIRECTIONS,
        index, cells, hasSlot, doorSource, doorTarget, largeCandidates,
    };

    const ns = root.TSA || (root.TSA = {});
    ns.geo = geo;
    if (typeof module !== 'undefined' && module.exports) module.exports = geo;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
