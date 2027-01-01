/* Local, deterministic route heuristics. Only count one side of a pedestal
 * choice and one suggested shop purchase per floor unless the player has
 * explicitly simulated purchases. Deal-room previews are alternatives. */
(function (root) {
    'use strict';

    const { geo } = root.TSA;
    const curseTips = [
        [1, 'Curse of Darkness reduces visibility. Watch for projectiles and hazards at the edges of the light.'],
        [2, 'Curse of the Labyrinth combines two floors. Clear both bosses and check both Treasure Rooms before leaving.'],
        [4, 'Curse of the Lost hides the map. Track explored branches as you go.'],
        [8, 'Curse of the Unknown hides your health. Count damage and healing before spending hearts.'],
        [16, 'Curse of the Cursed puts spikes on doors. Budget health for each crossing.'],
        [32, 'Curse of the Maze can send you through an unexpected door. Check the room before following the next direction.'],
        [64, 'Curse of the Blind hides item sprites. Use the shown room and pedestal positions, or leave blind swaps until you can spare the item.'],
        [128, 'Curse of the Giant generates larger rooms. Leave room to dodge as enemies approach from off-screen.'],
    ];

    // Character tools describe actions available in the starting kit. Extra
    // score below comes from supplies or matchups actually found on the seed.
    const characterTips = {
        0: 'Clear side rooms to charge the D6 before revisiting a weak pedestal.',
        1: 'Use Yum Heart after losing a full red heart so every charge heals its full amount.',
        2: 'Lucky Foot removes bad pill effects. Save your starting key for the best locked pickup.',
        3: 'Save Book of Belial for the boss. Spend a charge earlier only if you have three more rooms to clear.',
        4: 'Use The Poop for cover and break it for a possible pickup. Value soul hearts since you cannot heal with red hearts.',
        5: 'Whore of Babylon activates at one red heart as Eve. Use soul hearts as a buffer before spending red health.',
        6: 'Bloody Lust gives damage for the rest of this floor. Let unavoidable hits build damage and keep healing for later rooms.',
        7: 'Fly over pits to stay within short Brimstone range while enemies approach. Charge the next shot as you dodge.',
        8: 'Before taking a lethal deal as Lazarus, check that the revival is still available and leave health pickups for the revived form.',
        9: 'Plan around the rolled active and stats. Check the starting health before spending it.',
        10: 'Use flight and spectral tears to fight through obstacles. Save Eternal D6 for a pedestal you can afford to lose.',
        13: 'Aim with Incubus’s position. Save Box of Friends for a boss or a room where the second familiar can line up shots.',
        14: 'Use Wooden Nickel and leave pennies on the floor until you need to heal. Check the remaining hit budget before taking deals.',
        15: 'Use Void on a weak passive for stat boosts. An absorbed active fires again on each later use.',
        16: 'Swing the bone club up close and switch to the Soul for enemies across gaps. Use the skeleton body as cover before switching back.',
        18: 'Start building wisps before difficult rooms. Soul hearts charge your active instead of shielding red health.',
        19: 'Move one twin at a time through narrow gaps. Give defensive items to the weaker twin and keep both in firing range.',
        21: 'Watch the pedestal cycle before taking one item. You have eight passive slots, or twelve with Birthright. Actives and quest items are separate.',
        22: 'Finish enemies at contact range to make temporary hearts, then pick them up before they disappear. Save Yum Heart for real health loss.',
        23: 'Bag surplus pickups for crafting. Keep early keys and bombs needed to open rooms with more ingredients.',
        24: 'Time Dark Arts through enemies just before an attack lands. Cross several enemies before ending the dash for a larger damage boost.',
        25: 'Use slowing poop to hold enemies in place, then spend explosive poop on the group or on a useful wall.',
        26: 'Make clots before entering a difficult room. Use Sumptorium to recover health while the clots still have health to return.',
        27: 'Build Berserk in rooms with several enemies, then chain kills to extend it. Keep a safe exit when it expires.',
        28: 'Sneeze at close range before firing Brimstone through the marked enemies.',
        29: 'Check the ghost item behind the pedestal. Collect the first item, then use Flip before leaving to give its counterpart to the other form.',
        30: 'Plan for damage to reroll the starting build. Check the new active and attack pattern after a hit.',
        31: 'Use Holy Cards before dangerous fights. Flight and spectral shots let you keep solid cover between you and ranged enemies.',
        32: 'Use Gello’s initial lash to hit enemies at midrange, then keep the familiar extended to fire.',
        33: 'Stand near enemies as they die so you can catch their coins before they disappear. Keep a penny for each hit you need to heal.',
        34: 'Use Abyss to turn a weak pedestal into a permanent locust. Save strong passives for yourself.',
        35: 'Throw the body into enemies, then steer the Soul away from contact to set up the next throw.',
        36: 'Use Lemegeton near the room pool you want. Keep item wisps behind cover to preserve their effects.',
        37: 'Line enemies up between yourself and Dark Esau, then release Anima Sola to send him through the pack.',
    };
    const fragilePenalty = { 3: 0.6, 10: 2, 14: 1.5, 18: 0.5, 19: 1, 30: 0.7, 31: 2.5, 33: 1.5, 37: 2 };
    const itemTips = {
        52: 'Keep your distance from the bombs until you have blast protection.',
        108: 'The damage cap matters most from the Womb onward.',
        149: 'Fire across the room and back away from close targets to avoid the explosion.',
        169: 'Line up enemies to let excess damage carry through the first target.',
        182: 'Homing and the damage multiplier let you focus on dodging.',
        229: 'Charge between groups and release the spread at close range. Skip it if you prefer continuous fire.',
        341: 'The tears and shot speed boosts make it easier to hit moving targets.',
        345: 'The damage and range boosts let you fight from farther back.',
        395: 'Release fully charged rings through large targets for repeated hits.',
        428: 'Take the soul hearts before risking damage on the next floor.',
        564: 'It boosts fire rate and shot speed.',
    };
    const earlyUpgrades = new Set([1, 4, 7, 12, 32, 51, 70, 101, 132, 189, 224, 254, 306, 341, 345, 428, 494, 564]);
    const risky = new Set([81, 230, 233, 240, 258, 304, 315, 316, 330, 371, 482, 488, 561, 569, 721]);
    const synergies = [
        [210, 170, 'Stand still until invulnerable. Daddy Longlegs keeps attacking while Gnawed Leaf protects you.'],
        [210, 270, 'Stop moving and firing to activate Gnawed Leaf. Let Leech clear enemies while you stay invulnerable.'],
        [223, 52, 'Fire bombs at close range. Pyromaniac turns your own blasts into red-heart healing.'],
        [223, 149, 'Use Ipecac at point-blank range to heal red hearts with your own explosions.'],
        [375, 52, 'Host Hat blocks your own bombs, so you can fire at enemies even at close range.'],
        [118, 3, 'Charge before entering each room. Spoon Bender curves the beam toward enemies.'],
        [118, 395, 'Release charged rings through groups to hit multiple targets with brimstone.'],
        [395, 3, 'Fire charged rings past groups so homing can hold them on a target.'],
        [118, 38, 'Use Tammy’s Head in the middle of the room to fire Brimstone in ten directions.'],
        [360, 247, 'Line up Incubus with your shots. BFFS! boosts the familiar’s damage.'],
        [169, 245, '20/20 removes the Polyphemus fire-rate penalty and doubles your shots.'],
    ];
    const carries = new Set([52, 114, 118, 149, 168, 169, 182, 331, 395, 415, 495, 531, 643, 678]);
    const protection = new Set([108, 223, 232, 313, 375, 581]);
    const labels = ['', 'Free win', 'Easy', 'Moderate', 'High', 'Hard', 'Very hard'];
    const cell = (x, y) => String.fromCharCode(65 + x) + (y + 1);
    const roomLabel = room => cell(room.x + (room.shape === geo.SHAPE.LTL ? 1 : 0), room.y);
    const sentence = text => /[.!?]$/.test(text) ? text : text + '.';

    function secretHint(f) {
        const target = f.rooms.find(room => room.type === (f.greed ? 8 : 7));
        if (!target) return '';
        for (const room of f.rooms.filter(r => ![7, 8, 29].includes(r.type) && !r.skipped)) {
            for (let slot = 0; slot < 8; slot++) {
                if (!(room.doors & (1 << slot))) continue;
                const at = geo.doorTarget(room.x, room.y, room.shape, slot, false);
                if (!at || at[0] !== target.x || at[1] !== target.y) continue;
                const [x, y] = geo.doorSource(room.x, room.y, room.shape, slot);
                const wall = ['left', 'top', 'right', 'bottom'][slot % 4];
                return 'If you have a bomb, try the centre of the ' + wall + ' wall at ' + cell(x, y)
                    + ' for the secret room at ' + roomLabel(target) + '.';
            }
        }
        return '';
    }

    const pillTips = {
        1: 'Leave this Bad Trip pill for an emergency at one heart, when it becomes Full Health.',
        2: 'Use Balls of Steel before a fight to add a soul-heart buffer.',
        5: 'Save Full Health until you have lost several red hearts.',
        7: 'Use Health Up before spending red hearts.',
        16: 'Use Tears Up for faster shots.',
        20: 'Spend your active charge first, then use 48 Hour Energy.',
        23: 'Use I Can See Forever to open the secret rooms without bombs.',
        28: 'Save Percs! for a fight where reduced damage matters.',
        41: 'Save I’m Drowsy for a boss with fast attacks or projectiles.',
    };
    const bossTips = [
        [/Bloat/, 'Attack from above or from outside his horizontal Brimstone lanes.'],
        [/Fistula|Teratoma/, 'Focus one segment at a time so the arena stays manageable as it splits.'],
        [/Haunt/, 'Clear the small ghosts and attack the boss from the side to avoid its downwards laser.'],
        [/Hush/, 'During continuum shots, find a gap in the pattern and hold position until the volley ends.'],
        [/Mask of Infamy/, 'Kill the heart first, then bait the mask into a charge and shoot its back.'],
        [/Bumbino/, 'Leave space to dodge the charge. Dropping coins on hit can make the fight end early.'],
        [/Ultra Greed/, 'Break key coins before they reach the doors and heart coins before they heal the boss.'],
    ];

    function sacrificeAdvice(f, settings, held, supplies, best, name) {
        const route = f.sacrifice;
        const angel = route?.angel && best(route.angel.pickups);
        if (!route || (!angel && !route.item) || settings.character !== 1 || f.n !== 1) return null;
        const room = f.rooms.find(r => r.id === route.room);
        const at = roomLabel(room);
        const hits = route.item === 182 || !angel ? 7 : 6;
        const pill = settings.unlocked(332);
        const accessible = supplies.filter(p => p.at && !p.price && [1, 4, 13].includes(p.type));
        const fullPill = accessible.find(p => p.effect === 5 && ![75, 303, 654].some(id => held.has(id)));
        const healing = { 1: 1, 2: 0.5, 5: 2, 9: 1 };
        const refills = accessible.filter(p => p.variant === 10 && healing[p.subtype]);
        const hearts = refills.reduce((total, p) => total + healing[p.subtype], 0);
        // Keep at least half a heart after the last spike hit. Only count
        // fixed healing and live room pickups, not unrolled clear rewards.
        const extra = hits + 0.5 - 5; // Four starting red hearts plus one Yum Heart use
        const ready = settings.fullHealth && !settings.lowHealth && held.has(45) && (pill || fullPill || hearts >= extra);
        const reward = hits === 6 ? name(angel.item) : name(route.item);
        const routeText = hits === 6
            ? 'Hit six sends you to the Angel Room for ' + reward + '.'
            : (angel ? 'After the sixth-hit Angel Room, return to the spikes. ' : '') + 'Hit seven spawns ' + reward + '.';
        if (!ready) return { tip: 'Sacrifice Room at ' + at + ' can yield ' + reward + ' on hit ' + hits +
            '. Wait until you have four full red hearts, Yum Heart and at least ' + Math.ceil(extra) + ' more hearts of healing.' };
        const refill = pill || fullPill
            ? 'Start at four full hearts. Take three hits, use ' + (pill ? 'the starting Full Health pill' : 'the Full Health pill from ' + fullPill.at) +
                ', then use Yum Heart after hit four.'
            : 'Use Yum Heart after hit one and backtrack for red hearts at ' + [...new Set(refills.map(p => p.at))].join(', ') + ' between payments.';
        return { tip: 'At ' + at + ', use the sacrifice spikes before the boss. ' + refill + ' ' + routeText +
                ' Stop if the next hit would be lethal.',
            item: hits === 6 ? angel.item : route.item };
    }

    // Score one early opportunity per floor. A hint names the specific room,
    // supply or upgrade that makes the technique useful here.
    function technique(character, { f, held, kit, supplies, bosses, advice, name, familiar, peak, activeItem }) {
        if (f.n > 4) return 0;
        const room = type => f.rooms.find(r => r.type === type && !r.skipped);
        const pickup = (variant, subtype) => supplies.find(p => p.at && p.variant === variant && p.subtype === subtype);
        const coin = pickup(20, 1);
        const red = pickup(10, 1);
        const soul = pickup(10, 3);
        const battery = pickup(90, 1);
        const curse = room(10);
        const crowd = f.rooms.find(r => r.type === 1 && r.contents?.enemies.length === peak && peak >= 5);
        const pit = f.rooms.find(r => r.contents?.enemies.length && r.contents.obstacles.some(p => p.type === 3000));
        const found = id => kit.get(id) === f.n;
        const ally = [...kit.keys()].find(id => found(id) && familiar(id));
        const boost = (text, value = 0.5) => {
            advice.push(text);
            return value;
        };
        switch (character) {
            case 0:
                if (battery && held.has(105)) return boost('Leave the battery at ' + battery.at + ' until after the first D6 roll.');
                break;
            case 1:
                if (found(156)) return boost('Habit turns hits into Yum Heart charge. Use the heal before taking another hit at full charge.', 1);
                if (found(356)) return boost('Car Battery doubles Yum Heart. Heal after losing two hearts.', 1);
                break;
            case 2: {
                const pill = supplies.find(p => p.at && [11, 13, 15, 17].includes(p.effect));
                if (pill) return boost('At ' + pill.at + ', Lucky Foot converts the stat-down pill into a stat increase.');
                break;
            }
            case 3:
                if (battery && held.has(34)) return boost('Use Belial in the toughest room, then recharge at ' + battery.at + ' for ' + sentence(bosses[0]));
                if (soul) return boost('Take the soul heart at ' + soul.at + ' before fighting ' + sentence(bosses[0]));
                break;
            case 4:
                if (soul) return boost('Collect the soul heart at ' + soul.at + ' before spending health on doors.', 0.8);
                break;
            case 5:
                if (soul) return boost('Use the soul heart at ' + soul.at + ' to stay protected at one red heart for Whore of Babylon.', 1);
                break;
            case 6:
                if (red && room(13)) return boost('If healthy, take one sacrifice hit at ' + roomLabel(room(13)) +
                    ' for Bloody Lust, then refill at ' + red.at + ' before the boss.');
                break;
            case 7:
                if (found(329)) return boost('Move the Ludovico Brimstone ring over the boss and fly behind cover.', 2);
                if (pit) return boost('At ' + roomLabel(pit) + ', hover over the pit to charge safely against ground enemies.');
                break;
            case 8:
                if (red && room(13)) return boost('If your revival is intact, use the spikes at ' + roomLabel(room(13)) +
                    ' to trigger it before the boss. Leave the heart at ' + red.at + ' for the revived form.');
                break;
            case 9:
                if (battery && activeItem) return boost('Leave the battery at ' + battery.at + ' until ' + name(activeItem) + ' needs a charge.', 0.2);
                break;
            case 10:
                if (curse && held.has(313)) return boost('Fly into the Curse Room at ' + roomLabel(curse) + ' for free. Leave with Holy Mantle intact to absorb the exit hit.');
                break;
            case 13:
                if (ally) return boost('Activate Box of Friends against ' + bosses[0] + ' once you have ' + name(ally) +
                    ' to duplicate it alongside Incubus.', 1);
                break;
            case 14:
                if (coin) return boost('Leave the penny at ' + coin.at + ' for a refill after damage.', 0.7);
                break;
            case 15:
                if (battery && held.has(477)) return boost('Save the battery at ' + battery.at + ' to power Void again after an absorption.');
                break;
            case 16:
                if (soul) return boost('Collect the soul heart at ' + soul.at + ' to extend the Soul’s health budget for ranged fights.');
                break;
            case 18:
                if (soul) return boost('Bank the soul heart at ' + soul.at + ' as two charges for Book of Virtues.');
                break;
            case 19: {
                const choice = f.items.find(g => !g.skipped && g.choice && g.pickups.filter(p => p.item).length > 1);
                if (choice) return boost('At ' + roomLabel(f.rooms.find(r => r.id === choice.room)) +
                    ', line up one twin per pedestal and move onto both simultaneously to collect both options.', 1);
                break;
            }
            case 21:
                if ([...kit.keys()].some(id => found(id) && carries.has(id))) return boost('Keep this floor’s damage carry when the inventory fills. Rotate out a spent utility item first.', 0.3);
                break;
            case 22:
                if (crowd) return boost('Chain contact kills at ' + roomLabel(crowd) + ' and collect each dropped heart before moving to the next target.');
                break;
            case 23:
                if (soul) return boost('At ' + soul.at + ', bag the soul heart for a higher-value ingredient only if you can spare the protection.');
                break;
            case 24:
                if (crowd) return boost('At ' + roomLabel(crowd) + ', dash through the largest group with Dark Arts to stack damage.');
                break;
            case 25:
                if (room(7)) return boost('Save an explosive poop for the secret room at ' + roomLabel(room(7)) + ' if one appears in your queue.', 0);
                break;
            case 26:
                if (red) return boost('Create clots before collecting the heart at ' + red.at + ' so the refill pays for the new attackers.');
                break;
            case 27:
                if (crowd) return boost('At ' + roomLabel(crowd) + ', save the weakest enemies for Berserk to extend the timer.');
                break;
            case 28:
                if (crowd) return boost('At ' + roomLabel(crowd) + ', mark the front enemy with a sneeze and fire through it into the group.');
                break;
            case 29:
                if (battery) return boost('Save the battery at ' + battery.at + ' until you need Flip to claim a second item.');
                break;
            case 30:
                if (found(313)) return boost('Holy Mantle protects the current build from the first hit in each room.', 1);
                break;
            case 31: {
                const card = supplies.find(p => p.name === 'Holy Card');
                if (card) return boost('Keep the Holy Card from ' + (card.at || 'the shop') + ' as a replacement shield.', 1.5);
                break;
            }
            case 32:
                if (crowd) return boost('At ' + roomLabel(crowd) + ', keep retracting Gello to lash through clustered enemies.');
                break;
            case 33:
                if (crowd) return boost('At ' + roomLabel(crowd) + ', kill nearby enemies first to catch their coins before they fade.');
                break;
            case 34:
                if (battery) return boost('Save the battery at ' + battery.at + ' for another Abyss charge after converting a weak item.');
                break;
            case 35:
                if (pit) return boost('At ' + roomLabel(pit) + ', keep the Soul over the pit while throwing the body into the enemies.');
                break;
            case 36:
                if (room(7)) return boost('If you can open the secret room at ' + roomLabel(room(7)) + ', use Lemegeton inside for a chance at a Secret Room wisp.', 0);
                break;
            case 37:
                if (crowd) return boost('At ' + roomLabel(crowd) + ', bait Dark Esau into charging through the group, then dodge sideways.');
                break;
        }
        return 0;
    }

    const isDiamonds = p => p.variant === 300 && p.subtype === 24;
    const isDie = id => id === 166 || id === 489;

    // Replay the first slot's purchases before scanning the second. Both
    // slots consume the same refill RNG and can change the supply pool.
    function shopBreak(group, activeItem, hasDiamonds, name) {
        const batteries = group.stock.filter(p => p.variant === 90 && p.price > 0);
        if (!batteries.length) return null;
        const battery = batteries.sort((a, b) => a.price - b.price)[0];
        const cards = group.stock.filter(p => p.variant === 300);
        const items = group.stock.filter(p => p.item);
        const routes = [];
        function search(slots, matches, before = []) {
            const order = before.flatMap(step => {
                const purchases = Array(step.count).fill(step.slot);
                if (step.face) purchases[step.count - 1] = { slot: step.slot, face: step.face };
                return purchases;
            });
            const found = [];
            for (const p of slots) {
                const stock = [p];
                if (p.slot != null && group.preview) stock.push(...group.preview(p.slot, 10, order));
                let cost = 0;
                for (const [index, offer] of stock.entries()) {
                    cost += offer.price || 0;
                    if (cost > 99) break;
                    const face = [offer.item, ...(offer.cycle || [])].findIndex(item => matches({ ...offer, item }));
                    if (face === -1) continue;
                    const item = face ? offer.cycle[face - 1] : offer.item;
                    found.push([...before, { slot: p.slot, cost, count: index + 1, item, face }]);
                    break;
                }
            }
            return found;
        }
        function record(steps, item) {
            // Blank Card needs two Lil' Batteries. Doubling after recharging
            // yields a profit when the balance exceeds twice that cost.
            const reserve = item === 286 ? battery.price * 4 + 1 : battery.price;
            const cost = steps.reduce((sum, step) => sum + step.cost, 0);
            if (cost + reserve <= 99) routes.push({ steps, item, cost, reserve });
        }
        if (hasDiamonds || cards.length) {
            const blank = p => p.item === 286;
            const first = activeItem === 286 ? [[]] : search(items, blank);
            for (const path of first) {
                if (hasDiamonds) record(path, 286);
                else for (const both of search(cards, isDiamonds, path)) record(both, 286);
            }
            if (activeItem !== 286 && !hasDiamonds) {
                for (const path of search(cards, isDiamonds)) {
                    for (const both of search(items, blank, path)) record(both, 286);
                }
            }
        }
        if (isDie(activeItem)) record([], activeItem);
        else for (const path of search(items, p => isDie(p.item))) record(path, path[0].item);
        const plan = routes.sort((a, b) => Number(b.item === 286) - Number(a.item === 286) || a.cost - b.cost)[0];
        if (!plan) return null;
        const buys = plan.steps.map(step => {
            const label = step.item ? name(step.item) : '2 of Diamonds';
            if (step.slot == null) return label;
            return 'slot ' + (step.slot + 1) + ' × ' + step.count + ' for ' + label +
                (step.face ? ' (choose the alternate ' + step.face + ' on the last buy)' : '');
        });
        const setup = buys.length ? 'Before any other purchases, buy ' + buys.join(', then ') + ' (' + plan.cost + '¢ total). ' : '';
        const source = battery.slot == null ? 'the shop' : 'slot ' + (battery.slot + 1);
        const swap = activeItem && activeItem !== plan.item ? 'Swap out ' + name(activeItem) + ' for ' + name(plan.item) + '. ' : '';
        const loop = plan.item === 286;
        const tip = loop
            ? 'Keep 2 of Diamonds unused. With at least ' + plan.reserve + '¢ left, copy it with Blank Card. ' +
                'Each refill takes two ' + battery.price + '¢ batteries from ' + source + '. Recharge and copy again. Spend down before hitting the coin cap.'
            : 'Leave wave coins on the ground. ' + (plan.item === 489 ? 'Switch D Infinity to D20. ' : '') +
                'Use D20, recharge for ' + battery.price + '¢ at ' + source + ' before opening chests, then reroll the drops. Keep enough for another charge.';
        return { loop, item: plan.item, tip: setup + swap + tip, budget: plan.cost + plan.reserve };
    }

    // Compare the seeded door roll with each reachable damage state. An open
    // door resets the chance even when the player walks past it.
    function nextDeal(kind, floors, history, allowHit, value) {
        const D = root.TSA.deals;
        let best;
        function search(index, state, steps, hits) {
            if (index >= floors.length) return;
            const f = floors[index];
            const d = f.deals;
            // The search starts after the last recorded deal. On unvisited
            // floors, include the player's room pickups and D4 changes.
            const entries = f.plan.entries;
            const owns = id => entries.some(p => p.item === id);
            const st = D.chanceState(f, { ...state, owns, count: id => entries.filter(p => p.item === id).length });
            const clean = D.devilChance(st);
            const roll = d.doorRoll;
            if (roll >= clean) {
                search(index + 1, state, steps, hits);
                return;
            }
            const angel = d.forced !== 'both' && (d.forced === 'angel' || d.angelRoll < D.angelChance(st));
            const opened = { ...state, lastDealStage: st.abs };
            if (angel) opened.angelSpawned = true;
            else opened.devilSpawned = true;
            const krampus = d.devil.krampus;
            const fight = state.dealsTaken ? krampus?.ifDealTaken : state.devilVisited && krampus?.ifVisited;
            if (kind === (angel ? 'angel' : 'devil') && (angel || !fight)) {
                for (const offer of f.plan.offers) {
                    if (offer.source !== kind || !offer.available) continue;
                    for (const face of offer.faces) {
                        const strength = value(face);
                        if (strength < 3 || owns(face.item)) continue;
                        // Prefer an earlier, damage-free path for the same upgrade.
                        const rank = strength - index * 0.08 - hits * 0.2;
                        if (best && best.rank >= rank) continue;
                        const action = { key: offer.key, item: face.item, face: face.face };
                        const target = { n: f.n, name: f.name, action, price: offer.p.price, chance: Math.min(1, clean), roll };
                        best = { rank, strength, target, steps,
                            history: angel ? { ...opened } : { ...opened, devilVisited: true, dealsTaken: true } };
                    }
                }
            }
            search(index + 1, opened, steps.concat({ n: f.n, name: f.name, skip: angel ? 'Angel' : 'Devil' }), hits);
            if (!allowHit) return;
            const damaged = { ...st, levelFlags: 1 << D.LEVEL_FLAG.REDHEART_DAMAGED };
            const boss = roll < D.devilChance(damaged);
            const chance = D.devilChance({ ...damaged, bossRedDamage: boss });
            if (roll >= chance) {
                search(index + 1, state, steps.concat({ n: f.n, name: f.name, boss, chance, roll }), hits + 1);
            }
        }
        search(0, history, [], 0);
        return best;
    }

    function planDeals(kind, result, settings, data, value, name) {
        const Kind = kind === 'angel' ? 'Angel' : 'Devil';
        if (settings.greed || settings.character === 23 || !root.TSA.deals) return;
        const { character } = settings;
        const lost = character === 10 || character === 31;
        const allowHit = settings.fullHealth && !settings.lowHealth &&
            [0, 1, 2, 5, 6, 8, 13, 15, 16, 19, 21, 22, 26, 27, 29, 32].includes(character);
        const D = root.TSA.deals;
        const actions = { ...settings.actions };
        let history = { devilSpawned: settings.devilVisited, devilVisited: settings.devilVisited };
        let start = 0;
        for (const f of result.floors) {
            if (!f.deals?.visit || f.greed) continue;
            start = f.n;
            D.recordVisit(history, f);
        }
        const targets = [];
        const tips = new Map();
        let run = result;
        const percent = n => Number((100 * n).toFixed(2)) + '%';
        const hitFloors = [];
        const lastStage = settings.unlocked(D.ACH.WOMB) ? 8 : 6;
        const protect = lost ? 'Clear the boss on ' : 'Protect red hearts through the boss on ';
        let saveFirst = false;
        while (true) {
            const eligible = run.floors.filter(f => f.n > start && f.stage <= lastStage && f.deals?.possible && f.plan && !f.greed);
            // After paying for a deal we cannot assume spare red health.
            const pick = nextDeal(kind, eligible, history, allowHit && !history.dealsTaken, value);
            if (!pick) break;
            const { target, steps } = pick;
            if (!targets.length) saveFirst = !history.devilSpawned && !history.angelSpawned &&
                steps.length > 0 && steps.every(step => !step.skip) && target.chance === 1;
            for (const step of steps) {
                if (step.skip) {
                    tips.set(step.n, protect + step.name + ' and pass the ' + step.skip +
                        ' door without entering. The route accounts for the door opening.');
                } else {
                    const when = step.boss ? 'during the boss fight' : 'before entering the boss room';
                    hitFloors.push(step.name + (step.boss ? ' (boss)' : ' (before boss)'));
                    tips.set(step.n, 'To save the deal for ' + target.name + ', take one red-heart hit from an enemy ' +
                        when + ' if you can spare it. This cuts the door chance to ' + percent(step.chance) +
                        ' against a ' + percent(step.roll) + ' roll. Soul and black heart hits do not count.');
                }
            }
            const item = name(target.action.item);
            const cost = lost ? 'your free pick' : target.price > 0 ? target.price + '¢' :
                kind === 'devil' && target.price < 0 ? -target.price + '♥ base cost' : 'free';
            const face = target.action.face ? ' on face ' + (target.action.face + 1) : '';
            tips.set(target.n, protect + target.name + '. The ' + percent(target.chance) +
                ' door chance beats this seed’s ' + percent(target.roll) + ' roll. Enter the ' + Kind + ' Room for ' +
                item + face + ' (' + cost + ').' + (lost || kind === 'angel' ? '' : ' Check the live price and keep enough health to survive.'));
            targets.push({ ...target, strength: pick.strength });
            if (target.n === eligible.at(-1).n || !data.rooms || !result.startSeed) break;
            start = target.n;
            history = pick.history;
            actions[start] = [...(actions[start] || []), target.action];
            // Entering a room spends every generated face. Replay the purchase
            // before ranking the next room so later offers use the correct pools.
            run = root.TSA.analysis.analyze(result.startSeed, data, { ...settings, actions },
                result.route.slice(0, eligible.at(-1).n), { deals: true });
        }
        if (!targets.length) return;
        const first = targets[0];
        const hits = hitFloors.length ? ' If safe, take one red-heart hit on ' + hitFloors.join(', ') + '.' : '';
        const later = targets.slice(1).map(t => name(t.action.item) + ' on ' + t.name);
        const opening = Kind + ' route · ' + (saveFirst ? 'Save your 100% door for ' : 'Aim for ') +
            name(first.action.item) + ' on ' + first.name + '.' + hits + ' ' + protect + first.name + '.' +
            (later.length ? ' After that pick, aim for ' + later.join(', then ') + '.' : '');
        return { kind, opening, targets, tips, strength: Math.max(...targets.map(t => t.strength)) };
    }

    function evaluate(result, settings, data, bossName) {
        if (!settings.unlocked) settings = root.TSA.analysis.settingsFrom(settings);
        const character = settings.character;
        const standard = !result.floors[0]?.greed;
        const crafting = character === 23;
        const held = new Set(result.held);
        const kit = new Map();
        const steps = [];
        const reasons = [];
        const name = id => data.items.names[id] || '#' + id;
        const quality = p => data.items.items[p.item]?.[2] || 0;
        const active = id => data.items.items[id]?.[0] === 3;
        const familiar = id => data.items.items[id]?.[0] === 4;
        function best(list) {
            const choices = list.filter(p => p.item).flatMap(p => [p, ...(p.cycle || []).map(item =>
                ({ ...p, item, otherFace: p.item }))]).sort((a, b) => priority(b) - priority(a));
            return choices.find(p => !risky.has(p.item) && (!activeItem || !active(p.item))) || choices[0];
        }
        const priority = p => quality(p) + (carries.has(p.item) ? 3 : 0) + (protection.has(p.item) ? 1 : 0)
            + (earlyUpgrades.has(p.item) ? 1 : 0) - (risky.has(p.item) ? 3 : 0);
        // Lord of the Pit is only flight, so it never justifies steering a route.
        const dealValue = p => active(p.item) || p.item === 82 ? 0 : priority(p);
        const devilPlan = planDeals('devil', result, settings, data, dealValue, name);
        const angelPlan = planDeals('angel', result, settings, data, dealValue, name);
        // Ties go to Angel: its items cost no health.
        const dealPlan = { angel: angelPlan, devil: devilPlan }[settings.dealRoute]
            || (angelPlan && (!devilPlan || angelPlan.strength >= devilPlan.strength) ? angelPlan : devilPlan);
        // A late swap or D4 roll can remove an upgrade after it helped clear
        // earlier floors. Remember it for the 6/6 check without keeping its points.
        const standout = (item, floor) => floor <= 4
            ? priority({ item }) >= 3 || carries.has(item) || protection.has(item) || earlyUpgrades.has(item)
            : priority({ item }) >= 4;
        let recoveryOption = dealPlan?.targets.some(t => standout(t.action.item, t.n)) || false;
        function diceTips(f, advice) {
            if (!f.plan || crafting) return;
            if (activeItem === 723) {
                let bestSpin;
                for (const offer of f.plan.offers) {
                    if (!offer.available && !(f.greed && offer.type === 2)) continue;
                    for (const face of offer.faces) {
                        const index = face.spins.findIndex(item => item && !active(item) && priority({ item }) >= 4 &&
                            priority({ item }) > priority(face));
                        if (index < 0 || (bestSpin && bestSpin.index <= index)) continue;
                        bestSpin = { index, face, offer };
                    }
                }
                if (bestSpin) {
                    recoveryOption = true;
                    const { index, face, offer } = bestSpin;
                    const at = offer.room == null ? offer.source + ' deal' : roomLabel(f.rooms.find(r => r.id === offer.room));
                    advice.push('Spindown option at ' + at + ' · ' + [face.item, ...face.spins.slice(0, index + 1)].map(name).join(' → ') +
                        '. Allow ' + (index + 1) + (index ? ' uses' : ' use') + ' and check the visible face before each roll.');
                }
            }
            if (activeItem === 284 || activeItem === 489) {
                const change = f.plan.preview.find(p => priority(p) >= 4 && priority(p) > priority({ item: p.from }));
                if (change) {
                    recoveryOption = true;
                    advice.push('D4 could turn ' + name(change.from) + ' into ' + name(change.item) +
                        '. Check the other passive replacements in Inventory & dice before committing.');
                }
            }
            if (isDie(activeItem)) {
                const chest = f.plan.drops.find(p => p.variant === 50 || p.variant === 60);
                if (chest) advice.push('D20 at ' + roomLabel(chest.room) + ' · leave the pickup at (' + chest.x + ', ' + chest.y +
                    ') for a possible chest. Collect any supplies you need before rolling.');
            }
        }
        // Tainted characters' fixed actives use the pocket, but Eden's
        // rolled active and Eden's Blessing use the normal active slot.
        const pocket = character >= 21 ? root.TSA.analysis.startItems(character, settings.unlocked) : [];
        let activeItem = result.held.find(id => active(id) && !pocket.includes(id) && !(character === 18 && id === 584));
        let earlySacredHeart = false;
        let rerollScored = false;
        const mentionedPills = new Set();
        const suggested = new Set();
        let power = 0;
        let danger = 0;
        let firstCombo = Infinity;
        let coinLoop = false;
        let rerollEngine = false;
        let diamondsSource = '';
        let toughest = null;

        const points = new Map();
        const slots = () => [...kit.keys()].filter(id => root.TSA.inventory.occupiesSlot(data.items.items, id));
        const capacity = () => root.TSA.inventory.limit(character, id => held.has(id));
        function remove(id) {
            power -= points.get(id) || 0;
            points.delete(id);
            kit.delete(id);
            held.delete(id);
            if (activeItem === id) activeItem = null;
        }
        function fits(p, advice) {
            if (character !== 21 || !root.TSA.inventory.occupiesSlot(data.items.items, p.item)) return true;
            const current = slots();
            if (current.length < capacity()) return true;
            const weakest = current.reduce((a, b) => priority({ item: a }) <= priority({ item: b }) ? a : b);
            if (kit.has(p.item) || priority(p) <= priority({ item: weakest })) return false;
            advice.push('Select ' + name(weakest) + ' to swap out before taking ' + sentence(name(p.item)));
            remove(weakest);
            return true;
        }
        function add(p, floor) {
            if (!p.item || kit.has(p.item)) return;
            if (standout(p.item, floor)) recoveryOption = true;
            kit.set(p.item, floor);
            held.add(p.item);
            const weight = floor <= 2 ? 1 : floor <= 4 ? 0.7 : 0.4;
            if (active(p.item) && floor) activeItem = p.item;
            const value = weight * ([0, 0.1, 0.35, 0.85, 1.6][quality(p)] + (earlyUpgrades.has(p.item) ? 0.35 : 0)
                + (carries.has(p.item) ? 1.8 : 0) + (protection.has(p.item) ? 0.9 : 0));
            points.set(p.item, value);
            power += value;
        }
        for (const item of held) add({ item }, 0);
        const recordedThrough = Math.max(0, ...result.floors.filter(f => f.plan &&
            (settings.actions?.[f.n]?.length || (character === 21 && settings.purchases?.[f.n]?.length))).map(f => f.n));
        if (recordedThrough) reasons.push('Using your recorded inventory through floor ' + recordedThrough + '. Later floors use suggested pickups.');
        const pending = new Set(settings.pickups || []);
        if (crafting) reasons.push('Crafting depends on pickup choices. The rating counts ingredient opportunities and excludes uncrafted pedestals.');
        for (const f of result.floors) {
            const advice = [];
            const explain = id => itemTips[id] ? ' ' + itemTips[id] : '';
            const supplies = [];
            for (const [bit, text] of curseTips) if (f.curse & bit) advice.push(text);
            if ((standard || character === 21) && f.n === 1) {
                let start = characterTips[character];
                if (character === 0 && !held.has(105)) start = 'Save Isaac’s starting bomb for the marked secret room or a tinted rock.';
                if (character === 14 && !held.has(349)) start = 'Leave spare pennies for healing. Avoid spending your last coin at a shop if the room still has enemies.';
                if (character === 9 && result.eden) {
                    const { active, passive, hearts } = result.eden;
                    start = 'Eden starts with ' + name(active) + ' and ' + name(passive) + '. ' +
                        (hearts.red + hearts.soul <= 2 ? 'Prioritise a health buffer before risking a Curse Room.' : 'Check the cost of a deal against your starting hearts.');
                }
                if (start && !(character === 1 && (f.sacrifice?.angel || f.sacrifice?.item))) advice.push(start);
                if (character === 31) advice.push('Item previews may change when a lower-quality item gets rerolled.');
            }
            const recorded = f.n <= recordedThrough && f.plan;
            const constrained = [...pending].filter(p => p.floor <= f.n);
            for (const p of constrained) pending.delete(p);
            if (recorded || (constrained.length && f.plan && character === 21)) {
                const actual = new Set(f.plan.entries.map(p => p.item));
                for (const id of kit.keys()) if (!actual.has(id)) remove(id);
                for (const entry of f.plan.entries) add(entry, f.n);
                for (const p of f.plan.taken) if (p.dropped) advice.push('Swap ' + name(p.dropped) + ' for ' + sentence(name(p.item)));
                if (f.plan.rolls.length) advice.push('D4 rerolled ' + f.plan.rolls.length + ' passive items. Recheck your synergies.');
            } else {
                for (const p of constrained) add(p, f.n);
            }
            for (const group of f.items) {
                if (group.unentered || group.skipped) continue;
                const room = f.rooms.find(r => r.id === group.room);
                const at = roomLabel(room);
                if (group.type === 2) {
                    if (group.encounter) {
                        advice.push('Expect ' + group.encounter + ' in the shop at ' + at + '.');
                        continue;
                    }
                    const stock = group.stock || group.pickups;
                    supplies.push(...stock);
                    if (crafting) continue;
                    if (!recorded) for (const p of group.bought || []) add(p, f.n);
                    if (f.greed && !coinLoop) {
                        if (group.bought.some(isDiamonds)) diamondsSource = f.name + ' shop';
                        const cardRoom = f.rooms.find(r => !r.skipped && r.type !== 2 &&
                            r.contents?.pickups.some(isDiamonds));
                        if (cardRoom) diamondsSource = f.name + ' ' + roomLabel(cardRoom);
                        const plan = shopBreak(group, activeItem, !!diamondsSource, name);
                        if (plan && (plan.loop || !rerollEngine)) {
                            const kind = plan.loop ? 'a repeatable coin loop with Blank Card, 2 of Diamonds and batteries'
                                : 'D20 rerolls with repeatable battery purchases. Profit depends on chest drops';
                            reasons.push(f.name + ' offers ' + kind + '. Budget ' + plan.budget + '¢ including the recharge reserve.');
                            const card = plan.loop && diamondsSource ? 'Bring the 2 of Diamonds from ' + diamondsSource + '. ' : '';
                            advice.push(card + plan.tip);
                            coinLoop = plan.loop;
                            rerollEngine = !plan.loop;
                            activeItem = plan.item;
                            continue;
                        }
                    }
                    const pick = best(stock);
                    if (!recorded && pick && priority(pick) >= 3 && (!activeItem || !active(pick.item)) && !group.bought?.length && fits(pick, advice)) {
                        advice.push('Save ' + pick.price + '¢ for ' + name(pick.item) + ' at ' + at +
                            (pick.sale ? ' while it is on sale.' : '.') + explain(pick.item));
                        add(pick, f.n);
                    }
                    continue;
                }
                const pick = best(group.pickups);
                if (recorded || !pick || ![4, 24].includes(group.type)) continue;
                if (crafting) {
                    power += f.n <= 4 ? 0.6 : 0.25;
                    continue;
                }
                const weak = priority(pick) < 2 || (activeItem && active(pick.item));
                const die = activeItem === 609 ? pick.eternalRerolls : activeItem === 105 ? pick.rerolls : null;
                const roll = die?.[0];
                if (standard && !rerollScored && weak && roll && !roll.deleted && priority(roll) >= 3 && !active(roll.item) && fits(roll, advice)) {
                    advice.push('With a charge at ' + at + ', reroll ' + name(pick.item) + ' with ' + name(activeItem) +
                        ' for ' + name(roll.item) + '.' + explain(roll.item) + ' Later pools can change.');
                    add(roll, f.n);
                    rerollScored = true;
                    continue;
                }
                if (standard && !rerollScored && roll?.deleted) {
                    advice.push('Keep the Eternal D6 charge at ' + at + '. The next roll deletes ' + sentence(name(pick.item)));
                }
                if (weak && standard && ((activeItem === 477 && !active(pick.item)) || character === 34)) {
                    const useVoid = activeItem === 477 && !active(pick.item);
                    advice.push('At ' + at + ', use ' + (useVoid ? 'Void' : 'Abyss') + ' on ' + name(pick.item) +
                        (useVoid ? ' for stat boosts if charged.' : ' for a locust if charged.'));
                    power += f.n <= 4 ? 0.4 : 0.15;
                    continue;
                }
                if (activeItem && active(pick.item)) {
                    if (quality(pick) >= 2) advice.push('At ' + at + ', ' + name(pick.item) + ' would replace ' + name(activeItem) +
                        '. Keep ' + name(activeItem) + ' for this route.');
                    continue;
                }
                if (risky.has(pick.item)) {
                    advice.push('Pass on ' + name(pick.item) + ' at ' + at + ' to preserve the current build.');
                    continue;
                }
                if (!fits(pick, advice)) continue;
                const action = pick.otherFace ? 'Wait for ' + name(pick.otherFace) + ' to cycle to ' : group.choice ? 'Choose ' : 'Take ';
                const key = f.greed && room.index === 85;
                if (key || group.choice || priority(pick) >= 2 || pick.otherFace || itemTips[pick.item]) {
                    advice.push(action + name(pick.item) + ' at ' + at + (key ? ' with a key.' : '.') + explain(pick.item));
                }
                add(pick, f.n);
            }
            for (const room of f.rooms) {
                if (room.skipped || f.items.some(g => g.room === room.id && g.unentered)) continue;
                for (const p of room.contents?.pickups || []) {
                    if (p.slot == null && (p.effect != null || [10, 20, 40, 90, 300].includes(p.variant))) {
                        supplies.push({ ...p, at: roomLabel(room), type: room.type });
                    }
                }
            }
            const sacrifice = !recorded && standard && sacrificeAdvice(f, settings, held, supplies, best, name);
            if (sacrifice) {
                advice.push(sacrifice.tip);
                if (sacrifice.item) {
                    add(sacrifice, f.n);
                    earlySacredHeart = sacrifice.item === 182;
                    reasons.push(f.name + ' offers ' + name(sacrifice.item) + ' through Magdalene’s sacrifice route.' + explain(sacrifice.item));
                }
            }
            const secret = secretHint(f);
            const secretItem = best(f.items.filter(g => g.type === (f.greed ? 8 : 7)).flatMap(g => g.pickups));
            if (secret && (f.n === 1 || secretItem || supplies.some(p => p.effect === 23))) {
                if (secretItem && priority(secretItem) >= 4) recoveryOption = true;
                advice.push(secret + (secretItem ? ' It holds ' + sentence(name(secretItem.item)) : ''));
            }
            for (const p of supplies) {
                if (p.effect == null || mentionedPills.has(p.effect) || [46, 75, 303, 654].some(id => held.has(id))) continue;
                if (p.effect === 5 && sacrifice) continue;
                const [effect, kind] = data.layouts.pills[p.effect];
                const tip = pillTips[p.effect] || (kind.endsWith('-') ? 'Skip ' + sentence(effect) : '');
                if (!tip || (p.price && kind.endsWith('-'))) continue;
                if ([2, 5, 7].includes(p.effect) && [4, 10, 14, 18, 25, 31, 33].includes(character)) continue;
                mentionedPills.add(p.effect);
                advice.push((p.at || 'Shop') + ' · ' + sentence(p.name.replace('Pill · ', '')) + ' ' + tip);
            }
            if (dealPlan?.tips.has(f.n)) advice.push(dealPlan.tips.get(f.n));
            if (f.deals && !dealPlan) {
                const remaining = which => {
                    if (!f.deals.visit || !f.plan) return f.deals[which]?.pickups || [];
                    return f.plan.offers.filter(o => o.source === which && o.available).map(o => o.p);
                };
                const angel = best(remaining('angel'));
                const devil = best(remaining('devil'));
                if (f.greed && !crafting && (angel || devil)) {
                    const offers = [angel, devil].filter(p => p && priority(p) >= 4);
                    if (offers.length) recoveryOption = true;
                    if (f.deals.visit) {
                        const pick = f.deals.visit === 'angel' ? angel : devil;
                        if (pick && offers.includes(pick) && !(activeItem && active(pick.item))) {
                            const cost = pick.price < 0 ? ' if you can spare ' + (-pick.price) + '♥ at base cost'
                                : pick.price > 0 ? ' if you have ' + pick.price + '¢' : '';
                            advice.push('After wave ' + f.waves.length + ', consider ' + name(pick.item) + cost + '.' + explain(pick.item));
                        }
                    } else if (offers.length) {
                        advice.push('If you can survive wave ' + f.waves.length + ', check the deal door. ' +
                            offers.map(p => (p === angel ? 'Angel' : 'Devil') + ' can offer ' + sentence(name(p.item))).join(' '));
                    }
                } else if (f.deals.possible && f.deals.visit !== 'devil' && angel && priority(angel) >= 4 && !settings.devilVisited && !crafting) {
                    recoveryOption = true;
                    advice.push('If an Angel Room opens, prioritise ' + sentence(name(angel.item)));
                }
            }
            const bosses = f.waves?.length ? f.waves.filter(w => w.boss && !w.optional)
                .map(w => [...new Set(w.contents.enemies.map(e => e.name))].join(' + ')).filter(Boolean)
                : [f.greed ? (f.greedier ? 'Ultra Greed and Ultra Greedier' : 'Ultra Greed') : bossName(f.boss.id)];
            const enemies = f.waves?.length ? f.waves.map(w => w.contents.enemies.length)
                : f.rooms.map(room => room.contents?.enemies.length || 0);
            const peak = Math.max(0, ...enemies);
            const pressure = peak / 10 + (f.boss?.doubleTrouble ? 1 : 0) + (f.curse ? 0.3 : 0)
                + (bosses.some(b => /Haunt|Bloat|Rag Man|Gideon|Adversary|Clutch|Rainmaker|Heretic|Bumbino|Stain/.test(b)) ? 1 : 0);
            if (f.n <= 5) {
                danger += pressure;
                if (!toughest || toughest.pressure < pressure) toughest = { pressure, floor: f.name, peak, bosses };
            }
            for (const boss of bosses) {
                const match = bossTips.find(([pattern]) => pattern.test(boss));
                if (match) advice.push(boss + ' · ' + match[1]);
            }
            for (const reward of f.rewards || []) {
                if (reward.source === 'photos') {
                    const throughWomb = result.floors.some(floor => floor.stage === 8 && floor.lane === 'main' ||
                        floor.stage === 7 && floor.xl && floor.lane === 'main');
                    if (throughWomb && !recorded && result.route?.[10] && result.route[9] === result.route[10]) {
                        const photo = result.route[10] === 'alt' ? 327 : 328;
                        if ([reward, ...reward.options].some(p => p.item === photo)) {
                            advice.push('After Mom, take ' + name(photo) + (photo === 327
                                ? ' to reach the Chest through the Cathedral.' : ' to reach the Dark Room through Sheol.'));
                        }
                    }
                    continue;
                }
                const choice = best([reward, ...(reward.options || [])]);
                if (recorded || !choice || crafting || risky.has(choice.item) || (activeItem && active(choice.item)) || !fits(choice, advice)) continue;
                add(choice, f.n);
                if (choice.otherFace || priority(choice) >= 3 || reward.options?.length) {
                    advice.push('After ' + (reward.bossId != null ? bossName(reward.bossId) : bosses[0]) +
                        (choice.otherFace ? ', wait for ' : ', take ') + sentence(name(choice.item)) + explain(choice.item));
                }
            }
            diceTips(f, advice);
            if (standard) power += technique(character, { f, held, kit, supplies, bosses, advice, name, familiar, peak, activeItem });
            const unique = advice.filter(text => {
                if (text.startsWith('Curse of')) return true;
                if (suggested.has(text)) return false;
                suggested.add(text);
                return true;
            });
            const inventory = character === 21 ? { slots: recorded ? f.plan.slots : slots(), capacity: capacity() } : null;
            steps.push({ name: f.name, advice: unique, inventory });
        }
        for (const [a, b, tip] of synergies) {
            if (!kit.has(a) || !kit.has(b)) continue;
            const n = Math.max(kit.get(a), kit.get(b));
            const step = steps.find((_, i) => result.floors[i].n >= n);
            if (step) step.advice.push(tip);
            reasons.push(name(a) + ' + ' + name(b) + '. ' + tip);
            power += n <= 4 ? 3 : 1;
            firstCombo = Math.min(firstCombo, n);
        }
        const strong = [...kit].filter(([id, n]) => n <= 4 && (carries.has(id) || protection.has(id) || earlyUpgrades.has(id)));
        if (strong.length) reasons.push('Early advantages include ' + sentence(strong.map(([id]) => name(id)).join(', ')));
        if (toughest) reasons.push(toughest.floor + ' has up to ' + toughest.peak + ' enemies in one '
            + (settings.greed ? 'wave' : 'room') + ' and a fight with ' + sentence(toughest.bosses.join(' then ')));
        const penalty = fragilePenalty[character] || 0;
        const modePenalty = settings.hard || settings.greedier ? 1 : 0;
        const economy = coinLoop ? 6 : rerollEngine ? 3 : 0;
        const margin = power + economy - danger * 0.35 - modePenalty - penalty;
        let score = margin >= 4.5 ? 2 : margin >= 2 ? 3 : margin >= 0.7 ? 4 : 5;
        if ((firstCombo <= 4 || coinLoop || strong.filter(([id]) => carries.has(id)).length >= 3) && margin >= 6) score = 1;
        if (earlySacredHeart) score = Math.min(score, 2);
        // Require both low absolute power and a deficit against the route's threats.
        const recovery = recoveryOption || economy > 0 || Number.isFinite(firstCombo);
        if (score === 5 && margin <= -0.75 && power < 3 && !crafting && !recovery && result.floors.some(f => f.n >= 5)) {
            score = 6;
            const early = [...kit].filter(([, n]) => n > 0 && n <= 4).slice(0, 3).map(([id]) => name(id));
            const opening = early.length ? 'Early picks include ' + sentence(early.join(', ')) : 'The route starts with few upgrades.';
            reasons.push(opening + ' The build lacks a strong early upgrade, and later items offer little relief.');
        }
        return { score, label: labels[score], reasons, steps, devilPlan, angelPlan, dealPlan };
    }

    root.TSA.guide = { evaluate, roomLabel, maxScore: labels.length - 1 };
})(typeof self !== 'undefined' ? self : globalThis);
