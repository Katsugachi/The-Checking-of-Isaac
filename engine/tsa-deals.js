/* Isaac Seed Analyser – the Devil Room and the Angel Room behind a floor's boss (TSA.deals): door chance, room configs,
 * Krampus and contents; notes: extract/notes/deals.md. Loads as a classic script (window.TSA.deals), in a Web Worker
 * and in Node. */
(function (root) {
    'use strict';

    /* ------------------------------------------------- Constants -------------------------------------------------- */

    const T = root.TSA || {};
    const rng = T.rng || require('./tsa-rng.js');
    const spawn = T.spawn || require('./tsa-spawn.js');
    const { IsaacRNG, step, unitFromState, f32 } = rng;

    // RNG shift indices
    const DEAL_RNG_SHIFT = 2;               // (1, 5, 19) Level+0x182e4
    const DOOR_ROLL_SHIFT = 17;             // (2, 21, 9) TrySpawnDevilRoomDoor peeks at L2 with this triple
    const DEAL_DOOR_SLOT_SHIFT = 10;        // (2, 5, 21) boss room Decoration seed → first slot tried for the deal door
    const EXIT_DOOR_SLOT_SHIFT = 14;        // (2, 9, 15) boss room Spawn seed → first slot tried for the exit door
    const SURPRISE_SHIFT = 1;               // (1, 5, 16) SpawnSeed → Krampus room config (Level::load_room 0073e0a0)
    const DOOR_SLOTS = 8;
    const DIRECTIONS = 4;
    const OPPOSITE = 2;                     // door slot k faces direction (k + 2) & 3 of the neighbour

    // room config queries
    const RT = { BOSS: 5, MINIBOSS: 6, DEVIL: 14, ANGEL: 15, SECRET_EXIT: 27 };
    const SPECIAL_STAGE = 0;
    const DEAL_VARIANTS = [0, 99];          // ordinary deal rooms
    const WOMB_DEAL_VARIANT = 100;          // 14.100 / 15.100: Womb II before "It Lives!" – trapdoor, no items
    const DEAL_DIFFICULTY = [1, 10];
    const DEAL_TRIES = 10;
    const MIN_FACING_DOORS = 2;
    const NUMBER_MAGNET_SUBTYPE = 1;        // 14.25..14.36
    const KRAMPUS_SUBTYPE = 15;             // miniboss rooms 6.2300..6.2307
    const KRAMPUS_DIFFICULTY = 1;
    const KRAMPUS_ODDS = 20;
    const KRAMPUS_AFTER_VISIT = 1;          // r % 20 < 1 once a devil room was entered
    const KRAMPUS_AFTER_DEAL = 3;           // r % 20 < 3 once a deal was taken
    const KRAMPUS_DAILY_BONUS = 10;
    const SECRET_EXIT_DRAWS = 4;            // D(L2) + config
    const MOMS_HEART_BOSS = 90;             // secret exit kind 4: boss room 5.6040 (Mausoleum Mom's Heart)
    const MAUSOLEUM_MOM_BOSS = 89;          // no secret exit from her room before the Ascent (IsPreAscent)
    const SECRET_EXIT = { NONE: 0, DOWNPOUR: 1, MINES: 2, MAUSOLEUM: 3, MOMS_HEART: 4 };
    const SECRET_EXIT_NAMES = ['', 'Downpour/Dross trapdoor', 'Mines/Ashpit door', 'Mausoleum/Gehenna door', "Mom's Heart (Mausoleum)"];
    const STRANGE_DOOR_KIND = SECRET_EXIT.MAUSOLEUM;

    // stages
    const ALT_TYPES = [4, 5];
    const FIRST_FLOOR = 1;
    const DEPTHS_II = 6;
    const WOMB_II = 8;
    const LAST_DEAL_FLOOR = 8;              // no deal room after Womb II / Corpse I (??? and later)
    const VOID_STAGE = 12;
    const ABS_STAGE_CAP = 13;
    const CHALLENGE_RED_REDEMPTION = 44;
    const PATH_MODE = { SECRET_PATH: 2, STRANGE_DOOR: 3 };
    const DAILY_DEALS_EVERYWHERE = 0x11;    // daily special: deals on every floor, Krampus +10
    const GREED_DEAL_WAVE = 11;             // Greed: no deal door before this wave (+1 in Greedier)
    const MAX_TRINKET_MULTIPLIER = 3;
    const ALL_DOORS = 0xFF;

    // achievements, items, trinkets, flags
    const ACH = { WOMB: 4, IT_LIVES: 34, KRAMPUS: 142, SECRET_EXIT: 407, STRANGE_DOOR: 635 };
    const ITEM = {
        PENTAGRAM: 51, BLACK_CANDLE: 260, BOOK_OF_BELIAL: 34, BOOK_OF_BELIAL_BR: 59, BOOK_OF_REVELATIONS: 78,
        ACT_OF_CONTRITION: 601, SAUSAGE: 669, GOAT_HEAD: 215, EUCHARIST: 499, KEY_PIECE_1: 238, KEY_PIECE_2: 239,
        BOOK_OF_VIRTUES: 584, DUALITY: 498, BROKEN_SHOVEL: 550, MOMS_SHOVEL: 552,
    };
    const TRINKET = { ROSARY_BEAD: 7, NUMBER_MAGNET: 174 };

    // chances (Room::GetDevilRoomChance 007f92b0, angel chance 007f96f0), float32 constants
    const DEVIL = {
        BASE: f32(0.01), PENTAGRAM: f32(0.11), BLACK_CANDLE: f32(0.15), SECOND_PENTAGRAM: f32(0.05),
        BELIAL: f32(0.125), REVELATIONS: f32(0.175), BEGGAR_KILLED: f32(0.35), BOSS_NO_RED_DAMAGE: f32(0.35),
        BOSS_CONTRITION: f32(0.15), FLOOR_NO_RED_DAMAGE: f32(0.99), FLOOR_CONTRITION: f32(0.4),
        SHOPKEEPER_KILLED: f32(0.1), NUMBER_MAGNET: [0, f32(0.1), f32(0.15), f32(0.2)],
        ROSARY_BEAD: [0, 0, f32(0.05), f32(0.1)], SAUSAGE: f32(0.069), ROOM_EFFECT_STEP: f32(0.1),
        RECENT_FACTOR: [f32(0.25), f32(0.25), f32(0.5)], GOAT_HEAD: f32(66.6), CERTAIN: 1,
    };
    const ANGEL = {
        BASE: f32(0.5), UNSEEN: 1, PIECE: f32(0.25), DONATIONS: f32(0.5), DONATION_COUNT: 9,
        DEVIL_BEGGAR_KILLED: f32(0.25), BEGGAR_LEFT: f32(0.1), EUCHARIST: f32(77),
    };
    // LevelStateFlag bits (Level+0x1839c), reset on every Level::Init
    const LEVEL_FLAG = { BUM_KILLED: 0, EVIL_BUM_KILLED: 1, REDHEART_DAMAGED: 2, BUM_LEFT: 3, EVIL_BUM_LEFT: 4,
        SHOPKEEPER_KILLED: 6 };

    /* -------------------------------------------------- Helpers --------------------------------------------------- */

    function isAlt(type) {
        return ALT_TYPES.includes(type);
    }

    function bits(mask) {
        let n = 0;
        for (let k = 0; k < DOOR_SLOTS; k++) if (mask >> k & 1) n++;
        return n;
    }

    /* ------------------------------------------------ Floor rules ------------------------------------------------- */
    /* Level::GetSecretExitKind (0074bae0): 0 none, 1 Downpour/Dross, 2 Mines/Ashpit, 3 Mausoleum/Gehenna,
     * 4 Mom's Heart in Mausoleum II. XL floors count as their second half. */
    function secretExitKind(stage, type, xl, greed) {
        if (greed) return SECRET_EXIT.NONE;
        const alt = isAlt(type);
        if ((stage & 1) && alt && !xl) return SECRET_EXIT.NONE;
        const a = stage + (xl ? 1 : 0) + (alt ? 1 : 0);
        if (a === 7) return alt ? SECRET_EXIT.MOMS_HEART : SECRET_EXIT.NONE;
        if (a === 1 || a === 2) return SECRET_EXIT.DOWNPOUR;
        if (a === 3 || a === 4) return SECRET_EXIT.MINES;
        if (a === 5) return SECRET_EXIT.MAUSOLEUM;
        return SECRET_EXIT.NONE;
    }

    /* Level::CanSpawnDevilRoom (00749830) without the boss door count. h: history flags (see dealRooms). */
    function dealFloorAllowed(stage, type, xl, p, h) {
        if (p.challenge === CHALLENGE_RED_REDEMPTION) return false;
        const s = stage + (xl ? 1 : 0);
        if (!p.greed && isAlt(type) && s === WOMB_II) return false;               // Corpse II: Mother
        if (s === DEPTHS_II && isAlt(type) && h.backwardsPathInit) return false;   // IsPreAscent (0074ea50)
        if (stage >= 1 && stage <= DEPTHS_II && h.backwardsPath) return false;    // Ascent
        if (p.greed) return true;
        const a = s + (isAlt(type) ? 1 : 0);
        if (a === FIRST_FLOOR) return p.dailySpecial === DAILY_DEALS_EVERYWHERE;
        if (a > LAST_DEAL_FLOOR) return false;
        if (a === DEPTHS_II && !p.ach(ACH.WOMB)) return false;
        return true;
    }

    /* When is room −10 created before the deal room? Returns { kind, when: 'start' | 'boss' | null }. */
    function secretExitTiming(stage, type, xl, p, h, bossConfig) {
        if (p.challenge === CHALLENGE_RED_REDEMPTION) return { kind: 0, when: null };
        if (stage >= 1 && stage <= DEPTHS_II && h.backwardsPath) return { kind: 0, when: null };
        const noChallenge = !p.challenge && !p.daily;
        // Strange Door (007f7a40 start-room branch): Depths II, Depths XL
        const strange = p.pathMode === PATH_MODE.STRANGE_DOOR || (p.ach(ACH.STRANGE_DOOR) && noChallenge);
        const depthsII = stage === DEPTHS_II || (stage === DEPTHS_II - 1 && xl);
        if (strange && depthsII && !isAlt(type) && !p.greed) return { kind: STRANGE_DOOR_KIND, when: 'start' };
        if (p.greed) return { kind: 0, when: null };
        // boss-clear branch
        if (bossConfig && bossConfig.subtype === MAUSOLEUM_MOM_BOSS && h.backwardsPathInit && stage + (xl ? 1 : 0) === DEPTHS_II) {
            return { kind: 0, when: null };
        }
        const allowed = noChallenge || p.pathMode === PATH_MODE.SECRET_PATH;
        if (!allowed || !p.ach(ACH.SECRET_EXIT)) return { kind: 0, when: null };
        const kind = secretExitKind(stage, type, xl, p.greed);
        if (!kind) return { kind: 0, when: null };
        if (kind === SECRET_EXIT.MOMS_HEART && h.mausoleumHeartKilled) return { kind: 0, when: null };
        return { kind, when: 'boss' };
    }

    /* -------------------------------------------------- Chances --------------------------------------------------- */
    /* Room::GetDevilRoomChance (007f92b0), the chance that the deal door appears at all. st: { owns(id), count(id),
     * trinket(id) → multiplier, levelFlags (LevelStateFlag bit mask), bossRedDamage, roomEffect292, abs (stage + 1 on
     * alt floors), lastDealStage (0 = none), noDealThisFloor, goatHeadEffect, dailySpecial, krampusSpawned, greed,
     * greedWave, greedier }. The door appears when roll < chance or chance ≥ 1. */
    function devilChance(st) {
        const owns = st.owns || (() => false);
        const count = st.count || (id => (owns(id) ? 1 : 0));
        const trinket = st.trinket || (() => 0);
        const lf = st.levelFlags || 0;
        let c = DEVIL.BASE;
        if (owns(ITEM.PENTAGRAM)) c = DEVIL.PENTAGRAM;
        if (owns(ITEM.BLACK_CANDLE)) c = f32(c + DEVIL.BLACK_CANDLE);
        if (count(ITEM.PENTAGRAM) > 1) c = f32(c + DEVIL.SECOND_PENTAGRAM);
        if (owns(ITEM.BOOK_OF_BELIAL) || owns(ITEM.BOOK_OF_BELIAL_BR)) c = f32(c + DEVIL.BELIAL);
        if (owns(ITEM.BOOK_OF_REVELATIONS)) c = f32(c + DEVIL.REVELATIONS);
        if (lf >> LEVEL_FLAG.BUM_KILLED & 1) c = f32(c + DEVIL.BEGGAR_KILLED);
        if (!st.bossRedDamage) c = f32(c + DEVIL.BOSS_NO_RED_DAMAGE);
        else if (owns(ITEM.ACT_OF_CONTRITION)) c = f32(c + DEVIL.BOSS_CONTRITION);
        if (!(lf >> LEVEL_FLAG.REDHEART_DAMAGED & 1)) c = f32(c + DEVIL.FLOOR_NO_RED_DAMAGE);
        else if (owns(ITEM.ACT_OF_CONTRITION)) c = f32(c + DEVIL.FLOOR_CONTRITION);
        if (lf >> LEVEL_FLAG.SHOPKEEPER_KILLED & 1) c = f32(c + DEVIL.SHOPKEEPER_KILLED);
        c = f32(c + (DEVIL.NUMBER_MAGNET[Math.min(MAX_TRINKET_MULTIPLIER, trinket(TRINKET.NUMBER_MAGNET))] || 0));
        c = f32(c + (DEVIL.ROSARY_BEAD[Math.min(MAX_TRINKET_MULTIPLIER, trinket(TRINKET.ROSARY_BEAD))] || 0));
        if (owns(ITEM.SAUSAGE)) c = f32(c + DEVIL.SAUSAGE);
        c = f32(f32(f32(st.roomEffect292 || 0) * DEVIL.ROOM_EFFECT_STEP) + c);
        if (st.lastDealStage) {
            const d = (st.abs || 0) - st.lastDealStage;
            if (d >= 0 && d < DEVIL.RECENT_FACTOR.length) c = f32(c * DEVIL.RECENT_FACTOR[d]);
        }
        if (st.noDealThisFloor) c = 0;
        if (owns(ITEM.GOAT_HEAD) || st.goatHeadEffect) c = DEVIL.GOAT_HEAD;
        if (st.dailySpecial === DAILY_DEALS_EVERYWHERE && !st.krampusSpawned) c = DEVIL.CERTAIN;
        if (owns(ITEM.EUCHARIST)) c = DEVIL.CERTAIN;
        if (st.greed) c = (st.greedWave || 0) < GREED_DEAL_WAVE + (st.greedier ? 1 : 0) ? 0 : DEVIL.CERTAIN;
        return c;
    }

    /* Angel chance (007f96f0) – angel room when the angel roll is below it. st: { owns(id), levelFlags,
     * donationsThisFloor (Game:DonateAngel counter), angelBonus (Level+0x182f4, sacrifice room), devilSpawned
     * (GameStateFlag 5), angelSpawned (GameStateFlag 0, set when an angel door spawns), devilVisited (flag 6),
     * dealsTaken (Game+0x26568) }. */
    function angelChance(st) {
        const owns = st.owns || (() => false);
        const lf = st.levelFlags || 0;
        const towards = (c, k) => f32(c + f32(f32(1 - c) * k));
        let c = ANGEL.BASE;
        if (!st.devilVisited && !st.angelSpawned) c = ANGEL.UNSEEN;
        if (owns(ITEM.KEY_PIECE_1)) c = towards(c, ANGEL.PIECE);
        if (owns(ITEM.KEY_PIECE_2)) c = towards(c, ANGEL.PIECE);
        if (owns(ITEM.BOOK_OF_VIRTUES)) c = towards(c, ANGEL.PIECE);
        if ((st.donationsThisFloor || 0) > ANGEL.DONATION_COUNT) c = towards(c, ANGEL.DONATIONS);
        if (lf >> LEVEL_FLAG.EVIL_BUM_KILLED & 1) c = towards(c, ANGEL.DEVIL_BEGGAR_KILLED);
        const left = lf >> LEVEL_FLAG.BUM_LEFT & 1;
        const evilLeft = lf >> LEVEL_FLAG.EVIL_BUM_LEFT & 1;
        if (left !== evilLeft) {
            if (left) c = towards(c, ANGEL.BEGGAR_LEFT);
            if (evilLeft) c = f32(c - f32(f32(1 - c) * ANGEL.BEGGAR_LEFT));
        }
        const bonus = f32(st.angelBonus || 0);
        if (bonus > 0 || (owns(ITEM.ACT_OF_CONTRITION) && st.devilSpawned) || owns(ITEM.BOOK_OF_VIRTUES)) {
            c = towards(c, bonus);
        } else if (!st.devilSpawned || st.dealsTaken) {
            c = 0;
        }
        if (owns(ITEM.EUCHARIST)) c = ANGEL.EUCHARIST;
        return Math.min(1, Math.max(0, c));
    }

    /* ----------------------------------------------- The L2 stream ------------------------------------------------ */
    // Both deal rooms live in the off-grid room descriptor −1 and draw from the floor's second Level RNG, the
    // "DevilAngelRoomRNG" (Level+0x182e4 = RNG(stage seed, shift 2), Lua Level:GetDevilAngelRoomRNG 007537f0) that
    // floor generation never touches. Its consumers in game order:
    //   room −10, the secret exit (Level 0074bba0, created once, on demand): D(L2) + 1 config draw = 4 draws; created
    //     when the Depths II start room is entered (the Strange Door) or when the last boss room is cleared
    //     (Room::TrySpawnSecretExitDoor 007f7a40), right before the deal door;
    //   Room::TrySpawnDevilRoomDoor (007f83b0): the door chance roll only peeks at L2 (step with shift 17, no draw),
    //     then Level::InitializeDevilAngelRoom (007499a0): angel roll (1 draw), D(L2) (3 draws: decoration, spawn,
    //     award), 1..10 config draws until 2 or more doors face the boss room's door slots, the Krampus roll (devil
    //     rooms only), and one more L2 draw once the door is placed.
    // The angel roll and the forcing items (Rosary Bead, Duality) only pick the room type: both rooms share the seeds,
    // so the page shows both and the deal history decides which one opens.

    /* The descriptor −1 draws from a given L2 state: angel roll, D(L2), and the config seeds that follow. */
    function dealSeeds(state) {
        const L2 = new IsaacRNG(state, DEAL_RNG_SHIFT);
        const rollState = L2.next();
        const decoration = L2.next();
        const spawnSeed = L2.next();
        const award = L2.next();
        return { angelRoll: unitFromState(rollState), rollState, seeds: { decoration, spawn: spawnSeed, award }, after: L2.seed };
    }

    /* how many boss-room door slots k have a facing door ((k + 2) & 3) in the deal room's config */
    function facingDoors(bossDoors, dealDoors) {
        let n = 0;
        for (let k = 0; k < DOOR_SLOTS; k++) {
            if ((bossDoors >> k & 1) && (dealDoors >> ((k + OPPOSITE) & (DIRECTIONS - 1)) & 1)) n++;
        }
        return n;
    }

    /* InitializeDevilAngelRoom's config loop: up to 10 draws, stop once ≥ 2 boss door slots face a deal room door
     * (or after the first pick when the floor cannot have a deal room – Joker card & co.). Never decays weights. */
    function selectDealConfig(configs, state, q) {
        const L2 = new IsaacRNG(state, DEAL_RNG_SHIFT);
        let entry = null;
        let tries = 0;
        let facing = 0;
        const seeds = [];
        while (tries < DEAL_TRIES) {
            tries++;
            const seed = L2.next();
            seeds.push(seed);
            entry = configs.select({
                seed, stage: SPECIAL_STAGE, type: q.type, minVariant: q.minVariant, maxVariant: q.maxVariant,
                minDifficulty: DEAL_DIFFICULTY[0], maxDifficulty: DEAL_DIFFICULTY[1], subtype: q.subtype,
                reduceWeight: false,
            });
            if (!q.checkDoors || !entry) break;
            facing = facingDoors(q.bossDoors, entry.doors);
            if (facing >= MIN_FACING_DOORS) break;
        }
        return { entry, tries, facing, seeds, after: L2.seed };
    }

    /* -------------------------------------------------- Contents -------------------------------------------------- */
    // TSA.spawn.roomPickups with the descriptor's SpawnSeed: devil pool heart deals (5.150), angel pool pedestals

    /* Room pickups of the deal room on its first visit. The descriptor's AwardSeed is the third L2 output, not
     * step(spawn, 12) like on-map rooms – it only picks the (cosmetic) sale slot of a devil room, fixed here. */
    function dealPickups(pools, entry, seeds, ctx) {
        if (!pools || !entry) return null;
        const rec = spawn.roomRecord(pools.data, SPECIAL_STAGE, entry.index);
        if (!rec) return [];
        const opts = { cycles: ctx.cycles || 0, includeAll: !!ctx.includeAll, adoptionPapers: !!ctx.adoptionPapers };
        const list = spawn.roomPickups(pools, rec, seeds.spawn, opts);
        if (list.shop) {
            const shop = spawn.shopInit({ type: rec.t, subtype: rec.st }, seeds.award, opts);
            list.shop.sale = shop.sale;
            for (const p of list) if (p.slot != null) p.sale = p.slot === shop.sale;
        }
        return list;
    }

    /* Krampus replaces a devil room when its descriptor got the surprise-miniboss flag: the room loads a miniboss
     * config (type 6, subtype 15, same shape, doors ⊇ the devil room's) seeded with step(SpawnSeed, 1). */
    function krampusRoom(configs, devilEntry, seeds) {
        return configs.select({
            seed: step(seeds.spawn, SURPRISE_SHIFT), stage: SPECIAL_STAGE, type: RT.MINIBOSS, shape: devilEntry.shape,
            minDifficulty: KRAMPUS_DIFFICULTY, maxDifficulty: KRAMPUS_DIFFICULTY, doors: devilEntry.doors & ALL_DOORS,
            subtype: KRAMPUS_SUBTYPE, reduceWeight: false,
        });
    }

    /* ------------------------------------------------- One floor -------------------------------------------------- */
    /* the boss room the deal door belongs to: Level+0x18314, the last boss assigned (the XL second boss) */
    function lastBossRoom(floor) {
        const extra = (floor.extraBosses || []).filter(b => b.room != null && b.room >= 0);
        if (extra.length && floor.stage !== VOID_STAGE) {
            const id = extra[extra.length - 1].room;
            const r = floor.rooms.find(x => x.id === id);
            if (r) return r;
        }
        return floor.rooms.find(x => x.type === RT.BOSS) || null;
    }

    function configOf(configs, room) {
        if (!room || room.row < 0) return null;
        return configs.stage(room.stage).entry(room.row);
    }

    function playerFrom(run, ctx) {
        const s = (run && run.s) || {};
        const unlocked = ctx.unlocked || s.unlocked || (() => true);
        return {
            ach: unlocked, owns: ctx.owns || s.owns || (() => false), trinket: ctx.trinket || (() => 0),
            challenge: ctx.challenge != null ? ctx.challenge : (s.challenge || 0), daily: !!(ctx.daily ?? s.daily),
            greed: !!(ctx.greed ?? s.greed), pathMode: ctx.pathMode || 0, dailySpecial: ctx.dailySpecial || 0,
        };
    }

    /* Devil and angel room of a generated floor.
     * run: TSA.run Run (room configs, settings); floor: run.floor()/run.generate() record; pools: TSA.items pools in
     * the state right before the deal room (TSA.analysis order: item rooms, boss reward) or null for no items.
     * ctx (all optional; defaults from run.s):
     *   unlocked(id), owns(id) (collectible held by any player), trinket(id) → multiplier (0 = none), challenge,
     *   daily, greed, pathMode (challenge path mode), dailySpecial;
     *   history: { devilVisited, dealsTaken, krampusSpawned, mausoleumHeartKilled, backwardsPath, backwardsPathInit }
     *            – run state read by the Krampus roll, room −10 and the floor gate (devil/angel itself is left open);
     *   secretExit: 'auto' (default) | true | false – override whether room −10 was created before the deal room;
     *   dealFirst: true when the deal room is created before the boss is cleared (Joker card, sacrifice room …);
     *   extraDraws: L2 draws by consumers not modelled (golden Devil's Crown on treasure rooms, mods);
     *   commit: 'devil' | 'angel' – draw that room's items from `pools` itself (default: both on clones);
     *   cycles, includeAll, adoptionPapers: passed to TSA.spawn.roomPickups.
     * Returns { possible (the floor can get a deal door: 00749830), secretExit (room −10 made first: kind, name, when,
     *   type/variant, seeds) | null, offset (L2 draws before the deal room), doorRoll (door iff devilChance > roll or
     *   ≥ 1), angelRoll (angel iff angelChance > roll), forced ('angel' Rosary Bead, 'both' Duality, null), seeds
     *   (decoration, spawn, award), bossRoom, bossDoors, doorSlots (first slot the game tries for each door),
     *   devil / angel: { type, variant, subtype, row, shape, doors, tries, facing, seeds, pickups, krampus (devil) } }. */
    function dealRooms(run, floor, pools, ctx) {
        ctx = ctx || {};
        const p = playerFrom(run, ctx);
        const h = ctx.history || {};
        const configs = run.roomConfig;
        const { stage, type } = floor;
        const xl = !!floor.xl;
        const boss = lastBossRoom(floor);
        const bossConfig = configOf(configs, boss);
        const bossDoors = bossConfig ? bossConfig.doors : 0;
        const possible = dealFloorAllowed(stage, type, xl, p, h) && bits(bossDoors) >= MIN_FACING_DOORS;

        // room −10 and other L2 draws before InitializeDevilAngelRoom
        const timing = secretExitTiming(stage, type, xl, p, h, bossConfig);
        let exitFirst = !!timing.kind && (timing.when === 'start' || !ctx.dealFirst);
        if (ctx.secretExit === true || ctx.secretExit === false) exitFirst = ctx.secretExit;
        const L2 = new IsaacRNG(floor.stageSeed, DEAL_RNG_SHIFT);
        for (let i = 0; i < (ctx.extraDraws || 0); i++) L2.next();
        let secretExit = null;
        if (exitFirst) {
            const kind = timing.kind || ctx.secretExitKind || secretExitKind(stage, type, xl, false) || STRANGE_DOOR_KIND;
            const decoration = L2.next();
            const spawnSeed = L2.next();
            const award = L2.next();
            const cfgSeed = L2.next();
            const e = kind === SECRET_EXIT.MOMS_HEART
                ? configs.select({ seed: cfgSeed, stage: SPECIAL_STAGE, type: RT.BOSS, subtype: MOMS_HEART_BOSS, reduceWeight: false })
                : configs.select({ seed: cfgSeed, stage: SPECIAL_STAGE, type: RT.SECRET_EXIT, subtype: kind, reduceWeight: false });
            secretExit = {
                kind, name: SECRET_EXIT_NAMES[kind], when: timing.when || 'forced', draws: SECRET_EXIT_DRAWS,
                type: e ? e.type : RT.SECRET_EXIT, variant: e ? e.variant : -1, subtype: e ? e.subtype : kind,
                seeds: { decoration, spawn: spawnSeed, award },
            };
        }
        const offset = (ctx.extraDraws || 0) + (secretExit ? SECRET_EXIT_DRAWS : 0);
        const state = L2.seed;
        const doorRoll = unitFromState(step(state, DOOR_ROLL_SHIFT));
        const drawn = dealSeeds(state);

        // config choice for both outcomes (the angel roll / forcing items only decide the type)
        const s8 = stage + (xl ? 1 : 0) === WOMB_II;
        const shovel = p.owns(ITEM.BROKEN_SHOVEL) || p.owns(ITEM.MOMS_SHOVEL);
        const variantRange = angel => (s8 && !p.ach(ACH.IT_LIVES) && !(angel && shovel)
            ? [WOMB_DEAL_VARIANT, WOMB_DEAL_VARIANT] : DEAL_VARIANTS);
        const numberMagnet = p.trinket(TRINKET.NUMBER_MAGNET) > 0;
        const build = (roomType, angel) => {
            const [minVariant, maxVariant] = variantRange(angel);
            const subtype = roomType === RT.DEVIL && numberMagnet ? NUMBER_MAGNET_SUBTYPE : 0;
            const pick = selectDealConfig(configs, drawn.after, {
                type: roomType, minVariant, maxVariant, subtype, checkDoors: possible, bossDoors,
            });
            const e = pick.entry;
            const out = {
                type: roomType, variant: e ? e.variant : -1, subtype: e ? e.subtype : subtype, stage: SPECIAL_STAGE,
                row: e ? e.index : -1, shape: e ? e.shape : 0, doors: e ? e.doors : 0, config: e,
                tries: pick.tries, facing: pick.facing, configSeeds: pick.seeds, seeds: drawn.seeds, after: pick.after,
            };
            if (roomType === RT.DEVIL) out.krampus = krampusInfo(configs, out, p, h, minVariant, numberMagnet);
            return out;
        };
        const devil = build(RT.DEVIL, false);
        const angel = build(RT.ANGEL, true);

        // contents (both on clones unless the caller commits one of them)
        if (pools) {
            const use = which => (ctx.commit === which ? pools : pools.clone());
            devil.pickups = devil.krampus && devil.krampus.active ? [] : dealPickups(use('devil'), devil.config, devil.seeds, ctx);
            angel.pickups = dealPickups(use('angel'), angel.config, angel.seeds, ctx);
        }
        const forced = p.trinket(TRINKET.ROSARY_BEAD) > 0 ? 'angel' : p.owns(ITEM.DUALITY) ? 'both' : null;
        return {
            possible, secretExit, offset, doorRoll, angelRoll: drawn.angelRoll, forced, seeds: drawn.seeds,
            bossRoom: boss ? boss.id : -1, bossDoors, devil, angel,
            doorSlots: boss && boss.seeds ? {
                dealStart: step(boss.seeds.decoration, DEAL_DOOR_SLOT_SHIFT) & (DOOR_SLOTS - 1),
                exitStart: step(boss.seeds.spawn, EXIT_DOOR_SLOT_SHIFT) & (DOOR_SLOTS - 1),
            } : null,
        };
    }

    /* InitializeDevilAngelRoom's tail: devil rooms (not Number Magnet, not 14.100) turn into a Krampus fight when
     * L2 % 20 < 0 / 1 / 3 (no devil room entered yet / entered / deal taken); needs "Krampus unlocked", once a run. */
    function krampusInfo(configs, devil, p, h, minVariant, numberMagnet) {
        const r = new IsaacRNG(devil.after, DEAL_RNG_SHIFT);
        const roll = r.next() % KRAMPUS_ODDS;
        const possible = !!p.ach(ACH.KRAMPUS) && !h.krampusSpawned && !numberMagnet && minVariant < WOMB_DEAL_VARIANT;
        let threshold = h.devilVisited ? (h.dealsTaken ? KRAMPUS_AFTER_DEAL : KRAMPUS_AFTER_VISIT) : 0;
        if (p.dailySpecial === DAILY_DEALS_EVERYWHERE) threshold += KRAMPUS_DAILY_BONUS;
        const out = {
            roll, possible, ifVisited: possible && roll < KRAMPUS_AFTER_VISIT, ifDealTaken: possible && roll < KRAMPUS_AFTER_DEAL,
            active: possible && roll < threshold,
        };
        if (possible && devil.config && roll < Math.max(threshold, KRAMPUS_AFTER_DEAL)) {
            const e = krampusRoom(configs, devil.config, devil.seeds);
            out.room = e ? { type: e.type, variant: e.variant, subtype: e.subtype } : null;
        }
        return out;
    }

    /* The state for devilChance/angelChance from ctx-like inputs, for the page's "what if" display. */
    function chanceState(floor, extra) {
        const abs = Math.min(ABS_STAGE_CAP, floor.stage + (isAlt(floor.type) ? 1 : 0));
        return Object.assign({ abs }, extra || {});
    }

    function recordVisit(history, floor) {
        if (!floor.deals?.visit || floor.greed) return;
        history.lastDealStage = chanceState(floor).abs;
        if (floor.deals.visit === 'devil') {
            history.devilSpawned = true;
            history.devilVisited = true;
            if (floor.deals.devil.krampus.active) history.krampusSpawned = true;
            if (floor.plan.taken.some(p => p.source === 'devil')) history.dealsTaken = true;
        } else {
            history.angelSpawned = true;
        }
    }

    /* --------------------------------------------------- Export --------------------------------------------------- */

    const deals = {
        dealRooms, dealSeeds, dealPickups, selectDealConfig, facingDoors, secretExitKind, secretExitTiming, dealFloorAllowed,
        devilChance, angelChance, chanceState, recordVisit, krampusRoom, lastBossRoom,
        SECRET_EXIT, SECRET_EXIT_NAMES, ACH, ITEM, TRINKET, LEVEL_FLAG, RT, DEAL_RNG_SHIFT, DOOR_ROLL_SHIFT,
    };

    const ns = root.TSA || (root.TSA = {});
    ns.deals = deals;
    if (typeof module !== 'undefined' && module.exports) module.exports = deals;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
