/* Isaac Seed Analyser – floors plus items for a route (TSA.analysis), the settings shared by page and finder worker,
 * and the finder's condition check. Loads as a classic script (window.TSA.analysis), in a Web Worker and in Node. */
(function (root) {
    'use strict';

    /* ------------------------------------------------- Constants -------------------------------------------------- */

    const T = root.TSA || {};
    const run = T.run || require('./tsa-run.js');
    const items = T.items || require('./tsa-items.js');
    const spawn = T.spawn || require('./tsa-spawn.js');
    const eden = T.eden || require('./tsa-eden.js');
    const fl = T.floor || require('./tsa-floor.js');
    const rng = T.rng || require('./tsa-rng.js');
    const inventory = T.inventory || require('./tsa-inventory.js');
    const RT = fl.RT;
    // deal rooms and room drops are only shown on the page; the finder worker loads neither module
    const dealsModule = () => T.deals || root.TSA.deals || (typeof require === 'function' ? require('./tsa-deals.js') : null);
    const awardsModule = () => T.awards || root.TSA.awards || (typeof require === 'function' ? require('./tsa-awards.js') : null);
    const rerollModule = () => T.reroll || root.TSA.reroll || (typeof require === 'function' ? require('./tsa-reroll.js') : null);
    const COLLECTIBLE = 100;

    // order in which item rooms are entered on every floor
    const VISIT_ORDER = [RT.TREASURE, RT.PLANETARIUM, RT.LIBRARY, RT.SECRET, RT.SUPERSECRET, RT.ULTRASECRET, RT.CURSE,
        RT.CHALLENGE, RT.DEFAULT, RT.SHOP, RT.DICE, RT.SACRIFICE, RT.ARCADE, RT.CHEST, RT.ISAACS, RT.BARREN, RT.MINIBOSS];
    const SKIP = 'skip';
    const WOMB_I = 7;
    const MOM_STAGE = 6;
    const LAST_REWARD_STAGE = 7;
    const CHAR = { EDEN: 9, TAINTED_EDEN: 30, KEEPER: 14, TAINTED_KEEPER: 33, LAZARUS: 8 };
    // save-file counters (rep+persistentgamedata chunk 2)
    const COUNTER_ISAAC_KILLS = 11;
    const COUNTER_SUPER_SIN_A = 24;
    const COUNTER_SUPER_SIN_B = 25;
    const STAT_DECIMALS = 100;                    // the Eden panel shows stats with two decimals
    // an exact stat matches what the game shows with two decimals (either way at a …5 boundary)
    const STAT_MATCH_TOLERANCE = 0.5 / STAT_DECIMALS + 1e-9;
    const EDEN_CONDS = ['eden', 'edenstat', 'edenstats', 'edenhearts'];
    const ITEM = { POLAROID: 327, NEGATIVE: 328, MORE_OPTIONS: 414, SACRED_ORB: 691 };
    const MAX_PICKUP_FLOOR = 13;                  // floors a picked-up item can be set from (Basement I … The Void)
    const MAX_PICKUPS = 64;
    /* More Options turns a Treasure Room into its "options" twin: layout subtype 0 → 1, Pay To Win 2 → 3 */
    const OPTIONS_SUBTYPE = { 0: 1, 2: 3 };
    const MORE_OPTIONS_SHIFT = 1;                 // (1, 5, 16): the room's SpawnSeed one step on
    const OPTIONS_MIN_DIFFICULTY = 1;
    const OPTIONS_MAX_DIFFICULTY = 10;
    /* Collectibles a character holds when a run starts (no challenge); the game takes each one out of every pool:
     * players.xml items plus the unlock-gated D6 / Wooden Nickel / Razor Blade (InitPostLevelInitStats 007bc740:
     * AddCollectible + RemoveCollectible), innate items (00771200, removed bit set by 00771410) and the Tainted
     * characters' pocket actives (007d41d0). Entries: [item] or [item, achievement it needs]. Eden: edenKit. */
    const START_ITEMS = {
        0: [[105, 29]],                        // Isaac: The D6 ("Isaac now holds... The D6")
        1: [[45]],                             // Magdalene: Yum Heart
        2: [[46]],                             // Cain: Lucky Foot (innate)
        3: [[34]],                             // Judas: The Book of Belial
        4: [[36]],                             // ???: The Poop
        5: [[122], [117], [126, 248]],         // Eve: Whore of Babylon, Dead Bird (innate), Razor Blade
        6: [[157]],                            // Samson: Bloody Lust (innate)
        8: [[214, 331]],                       // Lazarus: Anemic (innate, "Laz Bleeds More!")
        10: [[609], [313, 250]],               // The Lost: Eternal D6, Holy Mantle (innate)
        13: [[357], [360], [412]],             // Lilith: Box of Friends, Incubus, Cambion Conception (innate)
        14: [[349, 236]],                      // Keeper: Wooden Nickel
        15: [[477]],                           // Apollyon: Void
        18: [[584]],                           // Bethany: Book of Virtues (innate)
        22: [[45]], 23: [[710]], 24: [[705]], 25: [[715]], 26: [[713]],    // Tainted Magdalene … Eve: pocket actives
        29: [[711]], 34: [[706]], 36: [[712]], 37: [[722]],                 // Tainted Lazarus, Apollyon, Bethany, Jacob
    };
    // the starting active in the first slot when Eden's Blessing rolls (InitPostLevelInitStats adds it before; innate
    // items and pocket actives do not count): a blessing is then never an active
    const SLOT_ACTIVE = { 0: 105, 1: 45, 3: 34, 4: 36, 5: 126, 10: 609, 13: 357, 14: 349, 15: 477 };

    /* -------------------------------------------------- Settings -------------------------------------------------- */

    /* plain, serializable settings → TSA.run settings. plain: { hard, unlocks: 'all' | 'none' | 'save', ach (bytes by
     * achievement id, for 'save'), counters, character, keys, coins, fullHealth, lowHealth, enterTreasureRooms,
     * devilVisited, bookPickedUp, noCurses, edensBlessing (the last run was won holding Eden's Blessing), pickups:
     * [{ item, floor }] collectibles picked up during the run, held from that floor on } */
    function settingsFrom(plain) {
        const p = plain || {};
        let unlocked = () => p.unlocks !== 'none';
        let isaacKilled = p.unlocks !== 'none';
        let superSin = false;
        if (p.unlocks === 'save' && p.ach) {
            const ach = p.ach;
            const counters = p.counters || [];
            unlocked = id => !!ach[id];
            isaacKilled = (counters[COUNTER_ISAAC_KILLS] || 0) > 0;
            superSin = (counters[COUNTER_SUPER_SIN_A] || 0) + (counters[COUNTER_SUPER_SIN_B] || 0) > 0;
        }
        return {
            greed: !!(p.greed || p.greedier), greedier: !!p.greedier, hard: !!(p.hard || p.greedier),
            unlocked, isaacKilled, superSinCounter: superSin, character: p.character | 0,
            keys: p.keys == null ? 1 : p.keys, coins: p.coins == null ? 5 : p.coins, fullHealth: p.fullHealth !== false,
            lowHealth: !!p.lowHealth, enterTreasureRooms: p.enterTreasureRooms !== false, enterPlanetariums: true,
            devilVisited: !!p.devilVisited, bookPickedUp: !!p.bookPickedUp, noCurses: !!p.noCurses,
            luck: Number.isFinite(+p.luck) ? +p.luck : 0, blessings: p.edensBlessing ? 1 : 0,
            taintedKeeper: p.character === CHAR.TAINTED_KEEPER, lazarus: p.character === CHAR.LAZARUS,
            pickups: cleanPickups(p.pickups), purchases: p.purchases || {}, dealVisits: p.dealVisits || {},
            actions: p.actions || {},
            floorResources: p.floorResources || {},
        };
    }

    /* [{ item, floor }] with whole numbers in range, at most MAX_PICKUPS */
    function cleanPickups(list) {
        if (!Array.isArray(list)) return [];
        return list.slice(0, MAX_PICKUPS).map(x => ({ item: Math.floor(+x.item), floor: Math.floor(+x.floor) }))
            .filter(x => x.item > 0 && x.floor >= 1 && x.floor <= MAX_PICKUP_FLOOR);
    }

    /* collectibles picked up by floor n */
    function pickedBy(s, n) {
        return (s.pickups || []).filter(x => x.floor <= n).map(x => x.item);
    }

    /* ------------------------------------------ Starting items and Eden ------------------------------------------- */

    function startItems(character, unlocked) {
        return (START_ITEMS[character] || []).filter(([, ach]) => !ach || unlocked(ach)).map(([id]) => id);
    }

    function edenKit(startSeed, data, s, context) {
        return eden.edenStart(startSeed, { data: data.eden, unlocked: s.unlocked, greed: s.greed, tainted: s.character === CHAR.TAINTED_EDEN, context });
    }

    function isEden(character) {
        return character === CHAR.EDEN || character === CHAR.TAINTED_EDEN;
    }

    /* What the character holds when the run starts: its starting items, Eden's two items and the Eden's Blessing
     * items (not in challenges or daily runs). kit: Eden's start on this seed (shown for every character);
     * blessing: { items, uncertain } or null; held: every collectible id the player starts with. */
    function startKit(startSeed, data, s, context) {
        const base = startItems(s.character, s.unlocked);
        if (!data.eden) return { kit: null, blessing: null, held: base };
        const count = s.challenge || s.daily ? 0 : s.blessings | 0;
        const eden9 = isEden(s.character);
        const kit = eden.edenStart(startSeed, { data: data.eden, unlocked: s.unlocked, greed: s.greed, tainted: s.character === CHAR.TAINTED_EDEN,
            context, blessings: eden9 ? count : 0 });
        let blessing = null;
        if (count) {
            const b = eden9 ? kit : eden.blessingItems(startSeed, { data: data.eden, unlocked: s.unlocked, greed: s.greed, context, count,
                hasActive: base.includes(SLOT_ACTIVE[s.character]) });
            blessing = { items: b.blessings, uncertain: b.blessingsUncertain };
        }
        const held = base.concat(eden9 ? [kit.active, kit.passive].filter(Boolean) : [], blessing ? blessing.items : []);
        return { kit, blessing, held };
    }

    /* owns() for the run after the start: the starting items plus whatever the settings say; with n also the items
     * picked up by floor n */
    function heldOwns(s, n) {
        const held = new Set((s.held || []).concat(n ? pickedBy(s, n) : []));
        const base = s.owns || (() => false);
        return id => held.has(id) || base(id);
    }

    /* Eden's starting hearts (whole hearts): 'red', 'soul' or 'total' */
    function edenHearts(kit, kind) {
        const red = kit.hearts.red;
        const soul = kit.hearts.soul;
        return kind === 'red' ? red : kind === 'soul' ? soul : red + soul;
    }

    /* an Eden stat as the page shows it (item-less HUD value, two decimals) */
    function edenStat(kit, stat) {
        return Math.round(eden.displayStats(kit.stats)[stat] * STAT_DECIMALS) / STAT_DECIMALS;
    }

    /* ----------------------------------------------- Route analysis ----------------------------------------------- */
    // Floor by floor the rooms that hold items are "visited" in a fixed order (VISIT_ORDER) so the item pools change
    // the way they would in a run. Picking items up is not simulated – only that they were spawned, which takes them
    // out of the pools.

    /* route: array of lanes for floors 1..n ('main' | 'alt'; floors covered by an XL floor are set to 'skip' – the
     * array is updated in place); settings: TSA.run settings (see settingsFrom); data: { rooms, items, eden } JSON.
     * opts: { items: false to skip the item simulation, edenContext, planetariums: true to add withPlanetarium to
     * floors whose Planetarium missed its roll, forcePlanetarium: floor n built with its Planetarium, deals: true to
     * add the Devil and Angel Room behind the boss (their items on pool copies: which one opens is up to the run),
     * drops: true to add what lies in each room on entry and what clearing it gives (data.pickups needed),
     * rerolls: n to give every item pedestal the next n items of The D6 and the Eternal D6 (pickup.rerolls,
     * pickup.eternalRerolls, the same on the boss reward) }.
     * Returns { floors: [floor + { items: [{ room, type, pickups }], reward, withPlanetarium, deals, drops: [{ room,
     * type, layout, slots, reward }] }], eden, blessing, warnings } */
    function analyze(startSeed, data, settings, route, opts) {
        const o = opts || {};
        const start = startKit(startSeed, data, settings || {}, o.edenContext);
        const s = Object.assign({}, settings || {}, { held: start.held });
        const withItems = o.items !== false;
        const r = run.create(startSeed, { rooms: data.rooms }, s);
        const keeper = s.character === CHAR.KEEPER || s.character === CHAR.TAINTED_KEEPER;
        const pools = withItems ? items.createPools(startSeed, data.items, {
            unlocked: s.unlocked, greed: s.greed, keeper, taintedLost: s.character === 31,
        }) : null;
        if (pools) for (const id of start.held) pools.removeCollectible(id);
        const kit = start.kit;
        const supply = data.layouts && data.eden && pools ? T.layouts.supplies(startSeed, data, s, kit) : null;
        const A = o.drops && pools && data.pickups ? awardsModule() : null;
        // cards, pills and trinkets of drops: the run's card/pill availability and its one trinket sequence
        const runPickups = A ? A.createRunPickups(startSeed, { data: data.eden, unlocked: s.unlocked }) : null;
        const floors = [];
        const bag = pools && new inventory.Inventory(startSeed, s.character, data.items.items);
        if (bag) {
            const fixed = startItems(s.character, s.unlocked);
            for (const item of start.held) bag.take({ item }, null, fixed.includes(item) && item !== SLOT_ACTIVE[s.character]);
            r.held = bag.held;
            if (supply) {
                supply.inventory = bag;
                supply.held = bag.held;
            }
        }
        const pending = new Set(s.pickups || []);
        const history = { devilVisited: !!s.devilVisited, devilSpawned: !!s.devilVisited };
        for (let n = 1; n <= (s.greed ? 7 : route.length); n++) {
            if (!s.greed && route[n - 1] === SKIP) continue;
            if (bag) {
                for (const p of pending) {
                    if (p.floor > n) continue;
                    pending.delete(p);
                    bag.take(p);
                    pools.removeCollectible(p.item);
                }
                // Run uses held from floor two on. Don't re-add discarded items.
                r.s.pickups = n === 1 ? s.pickups?.filter(p => p.floor === 1 && bag.held.has(p.item)) : [];
                pools.ctx.sacredOrb = bag.held.has(ITEM.SACRED_ORB);
            }
            const f = s.greed ? T.greed.floor(r, n, data.layouts)
                : r.floor(n, route[n - 1], { forcePlanetarium: o.forcePlanetarium === n });
            const owns = bag ? id => bag.held.has(id) || !!s.owns?.(id) : heldOwns(s, n);
            // Curse of the Labyrinth: this floor is also the next one (Womb XL even skips ???)
            if (f.xl) {
                if (n < route.length) route[n] = SKIP;
                if (f.stage === WOMB_I && route.length > n + 1) route[n + 1] = SKIP;
            }
            f.items = [];
            if (s.greed && pools) {
                T.greed.visit(f, pools, data.layouts, supply, s);
                if (o.deals && f.waves.length) f.deals = T.greed.dealRooms(f, data.layouts, pools, s.dealVisits?.[n]);
            }
            else if (pools) visitItemRooms(f, pools, data, o.rerolls ? rerollModule() : null, o.rerolls | 0,
                { owns, run: r, deals: o.deals });
            if (supply && !s.greed) T.layouts.populate(f, data.layouts, supply);
            if (o.deals && !s.greed) f.deals = dealsOf(r, f, pools, s, owns, history);
            if (runPickups) f.drops = dropsOf(f, pools, data, s, A, runPickups);
            if (bag) inventory.plan(f, bag, pools, s.actions?.[n] || [], rerollModule());
            if (!s.greed && f.deals?.possible && !f.deals.visit) {
                f.deals.doorChances = doorChances(f, owns, history);
            }
            if (f.deals?.visit && !s.greed) {
                dealsModule().recordVisit(history, f);
                if (history.devilVisited) r.flags.add(fl.FLAG.DEVIL_VISITED);
            }
            floors.push(f);
        }
        if (o.planetariums) for (const f of floors) addPlanetariumVariant(f, startSeed, data, settings, route, o, s);
        return { startSeed, route, floors, held: start.held, eden: kit, blessing: start.blessing,
            warnings: pools ? pools.warnings.slice() : [] };
    }

    /* A Planetarium that missed its roll: the floor as it is built when the chance beats the roll (the same run up
     * to this floor, so items are right too) and how many skipped Treasure Rooms raise the chance that far. */
    function addPlanetariumVariant(f, startSeed, data, settings, route, o, s) {
        const pl = f.planetarium;
        if (!pl || !pl.possible || pl.placed) return;
        const sub = analyze(startSeed, data, settings, route.slice(0, f.n),
            { items: o.items, edenContext: o.edenContext, deals: o.deals, drops: o.drops, rerolls: o.rerolls, forcePlanetarium: f.n });
        const v = sub.floors[sub.floors.length - 1];
        if (!v || v.n !== f.n || !v.planetarium || !v.planetarium.placed) return;
        f.withPlanetarium = v;
        pl.skipsNeeded = skipsForPlanetarium(f, s);
    }

    /* Devil and Angel Room behind the floor's boss, plus the door chance in three plain cases (no red-heart damage on
     * the floor / red-heart damage before the boss only / in the boss fight). Only recorded visits count here. */
    function dealsOf(r, f, pools, s, owns, history) {
        const D = dealsModule();
        if (!D) return null;
        const cycles = inventory.cycles(s.character, owns);
        const d = D.dealRooms(r, f, pools, { history, owns, cycles });
        if (!d.possible) return d;
        // Entering a deal room consumes its offers even without a purchase.
        const visit = s.dealVisits?.[f.n];
        if (visit === 'angel' || visit === 'devil') d.visit = visit;
        if (visit === 'krampus' && d.devil.krampus.active) d.visit = 'devil';
        for (const action of s.actions?.[f.n] || []) {
            if (d.visit) break;
            const [which, index] = action.key?.split(':') || [];
            if (which !== 'angel' && which !== 'devil') continue;
            const deal = d[which];
            const p = deal?.pickups?.[index];
            if (!p || [p.item, ...(p.cycle || [])][action.face || 0] !== action.item) continue;
            d.visit = which;
        }
        if (d.visit) {
            const deal = d[d.visit];
            if (!deal.krampus?.active) D.dealPickups(pools, deal.config, deal.seeds, { cycles });
            d.doorChances = doorChances(f, owns, history);
        }
        return d;
    }

    function doorChances(f, owns, history) {
        const D = dealsModule();
        const chance = (floorHit, bossHit) => D.devilChance(D.chanceState(f, {
            owns, lastDealStage: history.lastDealStage, bossRedDamage: bossHit,
            levelFlags: floorHit ? 1 << D.LEVEL_FLAG.REDHEART_DAMAGED : 0,
        }));
        return { clean: chance(false, false), floorHit: chance(true, false), bossHit: chance(true, true) };
    }

    /* fewest Treasure Rooms left out on earlier floors (no Planetarium entered yet) that beat the roll; -1: none */
    function skipsForPlanetarium(f, s) {
        const abs = f.stage + (fl.isAlt(f.type) ? 1 : 0);
        const owns = heldOwns(s, f.n);
        for (let k = 0; k < abs; k++) {
            const c = fl.planetariumChance(f.stage, f.type, { owns, planetariumsEntered: 0, treasureEntered: abs - 1 - k });
            if (f.planetarium.roll < Math.fround(c)) return k;
        }
        return -1;
    }

    /* ------------------------------------------------- Item rooms ------------------------------------------------- */

    /* Eternal D6 chains of a room's pedestals; a pedestal alone follows its D6 chain (d6: rerollChains result) */
    function eternalChains(R, pools, peds, room, n, d6) {
        if (peds.length === 1) return [R.eternalFromD6(peds[0], d6.chains[0])];
        return R.rerollChains(pools, peds, room, n, { die: R.DIE.ETERNAL_D6 }).chains;
    }

    /* More Options (Level, 0073e0a0 ~0x73e556: a Treasure Room entered for the first time while someone holds it): the
     * room gets an "options" layout instead – subtype 1, or 3 for Pay To Win – of the same shape with at least the
     * old layout's doors, picked with the room's SpawnSeed one step on from the level's room list (else the special
     * rooms); the pick lowers that layout's weight like every other. Returns the config entry or null. */
    function moreOptionsLayout(r, f, room) {
        const sub = OPTIONS_SUBTYPE[room.subtype];
        if (sub === undefined || room.stage < 0 || room.row < 0) return null;
        const old = r.roomConfig.stage(room.stage);
        const q = { seed: new rng.IsaacRNG(room.seeds.spawn, MORE_OPTIONS_SHIFT).next(), type: RT.TREASURE,
            shape: old.shape[room.row], doors: old.doors[room.row], subtype: sub,
            minDifficulty: OPTIONS_MIN_DIFFICULTY, maxDifficulty: OPTIONS_MAX_DIFFICULTY };
        return r.roomConfig.select(Object.assign({ stage: f.rcs }, q)) || r.roomConfig.select(Object.assign({ stage: fl.SPECIAL_STAGE }, q));
    }

    /* The active layout on room entry, including Greed and More Options replacements. */
    function layoutOf(room) {
        return room.greedLayout || room.optionsLayout || room;
    }

    // J460's central sacrifice spike is a grid entity. Layout spawns are ordered
    // top to bottom, left to right, including empty rolls and static obstacles.
    function sacrificePreview(f, room, pools, layouts, env) {
        const { spawns, terrain } = T.layouts.entries(layouts, room.stage, room.row);
        const spike = terrain[1930]?.[0];
        if (spike == null) return null;
        const before = Object.values(terrain).flat().filter(cell => cell < spike).length
            + spawns.filter(([, x, y]) => y * 26 + x < spike).length;
        const gridSeed = new rng.IsaacRNG(room.seeds.spawn, spawn.SPAWN_SHIFT).skip(before + 1);
        const grid = new rng.IsaacRNG(gridSeed, spawn.ENTITY_SHIFT);
        grid.skip(2); // grid initialization
        const hit = () => new rng.IsaacRNG(grid.next(), 2);
        grid.skip(5);
        const teleport = hit().randomInt(3) === 0;
        const seventh = hit();
        const collectible = seventh.randomInt(3) === 0;
        const branch = pools.clone();
        // Visit before fighting the boss. The sixth hit forces an Angel Room
        // unless a deal room already exists. Only this branch spends its draws.
        const angel = teleport ? dealsModule().dealRooms(env.run, f, branch,
            { dealFirst: true, commit: 'angel', owns: env.owns, cycles: env.cycles }).angel : null;
        let item = 0;
        if (collectible) {
            seventh.next(); // pickup initialization
            item = branch.getCollectible(items.POOL.ANGEL, seventh.next());
        }
        return { room: room.id, angel, item };
    }

    /* R: TSA.reroll or null; n: D6 uses to look ahead. A die rerolls every pedestal of the room together, on a copy of
     * the pools as they are right after the room was entered. env: { owns (on this floor), run, deals }. */
    function visitItemRooms(f, pools, data, R, n, env) {
        const cycles = inventory.cycles(env.run.s.character, env.owns);
        const stepOf = c => ({ item: c.item, price: c.price, deleted: !!c.deleted });
        const addRerolls = (list, room, roomPools) => {
            const peds = list.filter(p => p.item);
            if (!R || !n || !peds.length) return;
            const res = R.rerollChains(roomPools, peds, room, n, {});
            const eternal = eternalChains(R, roomPools, peds, room, n, res);
            peds.forEach((p, i) => {
                p.rerolls = res.chains[i].map(stepOf);
                p.eternalRerolls = eternal[i].map(stepOf);
            });
        };
        pools.ctx.stage = f.stage;
        const order = f.rooms.slice().sort((a, b) => rank(a.type) - rank(b.type));
        const bossRooms = [];
        for (const room of order) {
            if (room.type === RT.BOSS) {
                bossRooms.push(room);
                continue;
            }
            if (!room.seeds || room.row < 0) continue;
            if (room.type === RT.TREASURE && !room.skipped && env.owns(ITEM.MORE_OPTIONS)) {
                const e = moreOptionsLayout(env.run, f, room);
                if (e) room.optionsLayout = { stage: e.stage, row: e.index, variant: e.variant, subtype: e.subtype };
            }
            const at = layoutOf(room);
            const rec = spawn.roomRecord(data.items, at.stage, at.row);
            if (!rec && !room.greedLayout) continue;
            // A room left out spawns nothing in the live run: forecast its contents from a copy of the pools.
            const unentered = room.skipped || (room.type === RT.PLANETARIUM && env.run && !env.run.s.enterPlanetariums);
            const roomPools = unentered ? pools.clone() : pools;
            const pickups = rec ? spawn.roomPickups(roomPools, rec, room.seeds.spawn, { cycles }) : [];
            addRerolls(pickups, rec, roomPools);
            if (pickups.length || room.greedLayout) {
                // Alt-path treasure rooms can have a blind choice even in subtype 0.
                const choice = room.type === RT.TREASURE && (at.subtype === OPTIONS_SUBTYPE[0] ||
                    at.subtype === OPTIONS_SUBTYPE[2] || (fl.isAlt(f.type) && pickups.filter(p => p.item).length > 1));
                const encounter = room.greedLayout && (at.subtype === 11 ? 'Super Greed' : 'Greed');
                f.items.push({ room: room.id, type: room.type, encounter, pickups, shop: pickups.shop || null, skipped: !!room.skipped,
                    unentered, moreOptions: !!room.optionsLayout, choice });
            }
        }
        const sacrifice = f.rooms.find(room => room.type === RT.SACRIFICE);
        if (sacrifice && data.layouts && env.deals && dealsModule()) {
            f.sacrifice = sacrificePreview(f, sacrifice, pools, data.layouts, { ...env, cycles });
        }
        if (bossRooms.length) {
            f.rewards = [];
            for (const bossRoom of bossRooms) {
                if (!bossRoom.seeds) continue;
                const rec = spawn.roomRecord(data.items, bossRoom.stage, bossRoom.row);
                const extra = (f.extraBosses || []).find(b => b.room === bossRoom.id);
                const rewardStage = extra && f.xl ? f.stage + 1 : f.stage;
                const bossId = extra ? extra.id : (f.boss.id < 0 ? bossRoom.subtype : f.boss.id);
                if (rewardStage === MOM_STAGE) {
                    // Mom's photos are one fixed choice, independent of the boss pool.
                    const award = new rng.IsaacRNG(bossRoom.seeds.award, spawn.AWARD_SHIFT);
                    const [photo, ...options] = [ITEM.POLAROID, ITEM.NEGATIVE]
                        .filter(id => pools.achievementUnlocked(pools.config(id)[items.IC.ACHIEVEMENT]))
                        .map(item => ({ item, itemSeed: award.next() }));
                    if (photo) {
                        const reward = { bossId, room: bossRoom.id, ...photo, source: 'photos', options };
                        f.rewards.push(reward);
                        if (!f.reward) f.reward = reward;
                    }
                    continue;
                }
                if (rewardStage > LAST_REWARD_STAGE) continue;
                if (!rec) continue;
                const bossRec = Object.assign({}, rec, { bossId });
                const reward = spawn.bossReward(pools, bossRec, bossRoom.seeds.spawn, { owns: env.owns, cycles });
                reward.bossId = bossId;
                reward.room = bossRoom.id;
                if (R && n && reward && reward.item) {
                    const peds = R.bossPedestals(reward);
                    const res = R.rerollChains(pools, peds, bossRec, n, {});
                    const eternal = eternalChains(R, pools, peds, bossRec, n, res);
                    reward.rerolls = res.chains[0].map(stepOf);
                    reward.eternalRerolls = eternal[0].map(stepOf);
                    // There's Options: the second pedestal (pedestal k + 1 of the reroll)
                    reward.options.forEach((o, k) => {
                        o.rerolls = res.chains[k + 1].map(stepOf);
                        o.eternalRerolls = eternal[k + 1].map(stepOf);
                    });
                }
                f.rewards.push(reward);
                if (!f.reward) f.reward = reward;
            }
        }
    }

    /* ----------------------------------------- Pickups and clear rewards ------------------------------------------ */

    /* Pickups, slot machines and beggars a room's layout puts down when it is entered (items and shop wares are in
     * f.items) and its clear reward, in the visiting order of the item rooms. Runs on a copy of the pools: the
     * pedestals were already drawn there. */
    function dropsOf(f, pools, data, s, A, runPickups) {
        const scratch = pools.clone();
        const base = { hard: !!s.hard, stage: f.stage, unlocked: s.unlocked, luck: s.luck || 0, eden: runPickups.eden,
            trinketPool: runPickups.trinketPool };
        const order = f.rooms.slice().sort((a, b) => rank(a.type) - rank(b.type));
        const out = [];
        for (const room of order) {
            if (room.type === RT.BOSS || room.skipped || !room.seeds || room.row < 0) continue;
            const ctx = Object.assign({}, base, { roomShape: room.shape });
            const at = layoutOf(room);
            const rec = spawn.roomRecord(data.pickups, at.stage, at.row);
            const layout = rec ? A.layoutPickups(scratch, rec, room.seeds.spawn, ctx)
                .filter(p => p.variant && p.variant !== COLLECTIBLE && p.slot === undefined) : [];
            const slots = rec ? A.layoutSlots(rec, room.seeds.spawn, ctx) : [];
            for (const sl of slots) if (sl.pickup) layout.push(sl.pickup);
            let reward = null;
            if (A.roomHasFight(data.pickups, at.stage, at.row, room.seeds.spawn)) {
                const target = { type: at.type ?? room.type, variant: at.variant, subtype: at.subtype, gridIndex: room.index };
                reward = A.clearReward(scratch, target, room.seeds, ctx);
            }
            const machines = slots.filter(sl => !sl.pickup);
            if (layout.length || machines.length || reward) out.push({ room: room.id, type: room.type, layout, slots: machines, reward });
        }
        return out;
    }

    function rank(type) {
        const i = VISIT_ORDER.indexOf(type);
        return i < 0 ? VISIT_ORDER.length : i;
    }

    /* --------------------------------------------- Finder conditions ---------------------------------------------- */
    /* Condition types:
     *   { type: 'eden', item }                        Eden / Tainted Eden start with the item (active or passive)
     *   { type: 'edenstat', stat, op, value }         Eden's stat (damage, tears, speed, range, shotSpeed, luck as the
     *                                                 page shows it) is at least ('min') / at most ('max') the value
     *   { type: 'edenstats', values: { stat: v } }   Eden's stats are exactly these (as shown, two decimals); stats left
     *                                                 out can be anything
     *   { type: 'edenhearts', kind, op, value }       Eden's red / soul / total hearts at least / at most the value
     *   { type: 'treasure', item, floor }             a Treasure Room up to floor N holds the item
     *   { type: 'anyitem', item, floor }              any item room or boss reward up to floor N holds the item
     *   { type: 'boss', boss, floor }                 the boss of floor N (main path)
     *   { type: 'room', room, floor }                 floor N has a room of this type
     *   { type: 'nocurse', floor }                    no curse up to floor N
     *   { type: 'stagetype', stage, floor }           floor N is a given stage (by name, e.g. "Burning Basement I")
     * All floor conditions follow the main path. Returns null or { eden, stats, items, bosses } (what matched, for
     * display; stats: [[stat, value], …]). */
    function check(startSeed, data, settings, conds, ctx) {
        const c = ctx || {};
        let kit = null;
        const hits = { eden: null, stats: [], items: [], bosses: [] };
        let maxFloor = 0;
        let needItems = false;
        for (const cond of conds) {
            if (cond.type === 'eden') {
                kit = kit || edenKit(startSeed, data, settings, c.edenContext);
                if (kit.active !== cond.item && kit.passive !== cond.item) return null;
                hits.eden = [kit.active, kit.passive];
            } else if (cond.type === 'edenstat') {
                kit = kit || edenKit(startSeed, data, settings, c.edenContext);
                const v = edenStat(kit, cond.stat);
                if (cond.op === 'max' ? v > cond.value : v < cond.value) return null;
                hits.stats.push([cond.stat, v]);
            } else if (cond.type === 'edenstats') {
                kit = kit || edenKit(startSeed, data, settings, c.edenContext);
                const shown = eden.displayStats(kit.stats);
                for (const [stat, value] of Object.entries(cond.values || {})) {
                    if (!(Math.abs(shown[stat] - value) <= STAT_MATCH_TOLERANCE)) return null;
                    hits.stats.push([stat, edenStat(kit, stat)]);
                }
            } else if (cond.type === 'edenhearts') {
                kit = kit || edenKit(startSeed, data, settings, c.edenContext);
                const v = edenHearts(kit, cond.kind);
                if (cond.op === 'max' ? v > cond.value : v < cond.value) return null;
                hits.stats.push([cond.kind + 'Hearts', v]);
            } else {
                maxFloor = Math.max(maxFloor, cond.floor || 1);
                if (cond.type === 'treasure' || cond.type === 'anyitem') needItems = true;
            }
        }
        if (!maxFloor) return hits;
        const route = Array.from({ length: maxFloor }, () => 'main');
        const res = analyze(startSeed, data, settings, route, { items: needItems, edenContext: c.edenContext });
        const byN = new Map(res.floors.map(f => [f.n, f]));
        const upTo = n => res.floors.filter(f => f.n <= n || (f.xl && f.n === n - 1));
        const floorAt = n => byN.get(n) || byN.get(n - 1);
        for (const cond of conds) {
            if (EDEN_CONDS.includes(cond.type)) continue;
            const n = cond.floor || 1;
            if (cond.type === 'treasure' || cond.type === 'anyitem') {
                const ok = upTo(n).some(f => f.items.some(g => (cond.type === 'anyitem' || g.type === RT.TREASURE) &&
                    g.pickups.some(p => p.item === cond.item)) || (cond.type === 'anyitem' && f.reward && f.reward.item === cond.item));
                if (!ok) return null;
                hits.items.push(cond.item);
            } else if (cond.type === 'boss') {
                const f = floorAt(n);
                if (!f || !(f.boss.id === cond.boss || (f.extraBosses || []).some(b => b.id === cond.boss))) return null;
                hits.bosses.push(cond.boss);
            } else if (cond.type === 'room') {
                const f = floorAt(n);
                if (!f || !f.rooms.some(r => r.type === cond.room)) return null;
            } else if (cond.type === 'nocurse') {
                if (upTo(n).some(f => f.curse)) return null;
            } else if (cond.type === 'stagetype') {
                const f = floorAt(n);
                if (!f || f.name !== cond.stage) return null;
            }
        }
        return hits;
    }

    /* --------------------------------------------------- Export --------------------------------------------------- */

    const analysis = { analyze, check, settingsFrom, edenKit, edenStat, edenHearts, startItems, VISIT_ORDER, SKIP, CHAR,
        MAX_PICKUP_FLOOR, MAX_PICKUPS };

    const ns = root.TSA || (root.TSA = {});
    ns.analysis = analysis;
    if (typeof module !== 'undefined' && module.exports) module.exports = analysis;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
