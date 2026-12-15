/* Local, deterministic route heuristics. Only count one side of a pedestal
 * choice and one suggested shop purchase per floor unless the player has
 * explicitly simulated purchases. Deal-room previews are alternatives. */
(function (root) {
    'use strict';

    const { geo } = root.TSA;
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
    const carries = new Set([52, 114, 118, 149, 168, 169, 182, 331, 395, 643]);
    const protection = new Set([108, 223, 232, 313, 375, 581]);
    const labels = ['', 'Free win', 'Easy', 'Moderate', 'Hard', 'Very hard'];
    const cell = (x, y) => String.fromCharCode(65 + x) + (y + 1);
    const roomLabel = room => cell(room.x + (room.shape === geo.SHAPE.LTL ? 1 : 0), room.y);

    function secretHint(f) {
        const target = f.rooms.find(room => room.type === (f.greed ? 8 : 7));
        if (!target) return '';
        for (const room of f.rooms.filter(r => ![7, 8, 29].includes(r.type) && !r.skipped)) {
            for (let slot = 0; slot < 8; slot++) {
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

    function pillHint(p, layouts) {
        const [effect, kind] = layouts.pills[p.effect];
        const action = kind.endsWith('-') ? 'Skip' : kind.endsWith('+') ? 'Take' : 'Check';
        return action + ' ' + p.name + ' (' + effect + ').';
    }

    function evaluate(result, settings, data, bossName) {
        const held = new Set(result.held);
        const kit = new Map();
        const steps = [];
        const reasons = [];
        const name = id => data.items.names[id] || '#' + id;
        const quality = p => data.items.items[p.item]?.[2] || 0;
        const best = list => list.filter(p => p.item).sort((a, b) => priority(b) - priority(a))[0];
        const priority = p => quality(p) + (carries.has(p.item) ? 3 : 0) + (protection.has(p.item) ? 1 : 0);
        let power = 0;
        let danger = 0;
        let combo = false;
        let coinLoop = false;
        let rerollEngine = false;
        let toughest = null;

        function add(p, floor) {
            if (!p.item || kit.has(p.item)) return;
            kit.set(p.item, floor);
            held.add(p.item);
            const weight = floor <= 2 ? 1 : floor <= 4 ? 0.7 : 0.4;
            power += weight * ([0, 0.1, 0.35, 0.85, 1.6][quality(p)]
                + (carries.has(p.item) ? 1.8 : 0) + (protection.has(p.item) ? 0.9 : 0));
        }
        for (const item of held) add({ item }, 0);
        for (const f of result.floors) {
            const advice = [];
            const supplies = [];
            for (const p of settings.pickups || []) if (p.floor === f.n) add(p, f.n);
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
                    for (const p of group.bought || []) add(p, f.n);
                    const pick = best(stock);
                    if (pick && (priority(pick) >= 3 || settings.greed)) {
                        advice.push('Save ' + pick.price + '¢ for ' + name(pick.item) + ' at ' + at + '.');
                        add(pick, f.n);
                    }
                    continue;
                }
                const pick = best(group.pickups);
                if (!pick || ![4, 24].includes(group.type)) continue;
                const action = group.choice ? 'Choose ' : 'Take ';
                advice.push(action + name(pick.item) + ' at ' + at + (f.greed && room.index === 85 ? ' with a key.' : '.'));
                add(pick, f.n);
            }
            const secret = secretHint(f);
            if (secret) advice.push(secret);
            for (const room of f.rooms) {
                if (room.skipped) continue;
                for (const p of room.contents?.pickups || []) {
                    if (p.slot == null && p.effect != null) supplies.push({ ...p, at: roomLabel(room) });
                }
            }
            for (const p of supplies) {
                if (p.effect != null && ![46, 75, 303, 654].some(id => held.has(id))) {
                    advice.push((p.at ? p.at + ' · ' : 'Shop · ') + pillHint(p, data.layouts));
                }
            }
            if (settings.greed) {
                const battery = supplies.find(p => p.variant === 90);
                const diamonds = supplies.find(p => p.variant === 300 && p.subtype === 24);
                if (!coinLoop && battery && diamonds && held.has(286)) {
                    advice.push('Pick up 2 of Diamonds. Once your balance exceeds twice the recharge cost, copy it with Blank Card, buy batteries to recharge and repeat. Spend before reaching the coin cap.');
                    coinLoop = true;
                    reasons.push(f.name + ' offers a repeatable coin loop with Blank Card, 2 of Diamonds and batteries.');
                }
                if (battery && (held.has(166) || held.has(489))) {
                    advice.push('Leave wave coins on the ground. Use D20, buy a battery before opening chests, then reroll the new pickups. Keep enough coins for another charge.');
                    if (!rerollEngine) reasons.push(f.name + ' has batteries for repeat D20 rolls. Chest drops determine the profit.');
                    rerollEngine = true;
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
            if (bosses.length) advice.push('Prepare for ' + bosses.join(' then ') + '.');
            for (const reward of f.rewards || []) {
                const choice = best([reward, ...(reward.options || [])]);
                if (!choice) continue;
                add(choice, f.n);
                advice.push('Take ' + name(choice.item) + ' after the fight.');
            }
            steps.push({ name: f.name, advice });
        }
        for (const [a, b, tip] of synergies) {
            if (!kit.has(a) || !kit.has(b)) continue;
            const n = Math.max(kit.get(a), kit.get(b));
            const step = steps.find((_, i) => result.floors[i].n >= n);
            if (step) step.advice.push(tip);
            reasons.push(name(a) + ' + ' + name(b) + '. ' + tip);
            power += n <= 4 ? 3 : 1;
            if (n <= 4) combo = true;
        }
        const strong = [...kit].filter(([id, n]) => n <= 4 && (carries.has(id) || protection.has(id)));
        if (strong.length) reasons.push('Early advantages include ' + strong.map(([id]) => name(id)).join(', ') + '.');
        else reasons.push('The first four floors offer few standout damage or defence upgrades on this route.');
        if (toughest) reasons.push(toughest.floor + ' has up to ' + toughest.peak + ' enemies in one '
            + (settings.greed ? 'wave' : 'room') + ' and a fight with ' + toughest.bosses.join(' then ') + '.');
        const fragile = [10, 14, 33, 37].includes(settings.character);
        const modePenalty = settings.hard || settings.greedier ? 1 : 0;
        const economy = coinLoop ? 6 : rerollEngine ? 3 : 0;
        const margin = power + economy - danger * 0.35 - modePenalty - (fragile ? 2 : 0);
        let score = margin >= 4.5 ? 2 : margin >= 2 ? 3 : margin >= 0.7 ? 4 : 5;
        if ((combo || coinLoop || strong.length >= 3) && margin >= 6) score = 1;
        return { score, label: labels[score], reasons, steps };
    }

    root.TSA.guide = { evaluate, roomLabel };
})(typeof self !== 'undefined' ? self : globalThis);
