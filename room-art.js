/* Still room previews. Frame rectangles in room-art.json are in native sprite pixels. */
(function (root) {
  'use strict';

  const { geo } = root.TSA;
  const TILE = 26;
  const WALL = 2;
  const COLUMNS = 13;
  const ROWS = 7;
  // Fissure spawners and event pits connect to the surrounding pit floor.
  const PIT_TYPES = [3000, 3001, 3009];
  const specialRooms = { 2: 20, 7: 23, 8: 23, 9: 25, 12: 19, 13: 30, 18: 21, 19: 22, 21: 24, 22: 20 };
  const alternateStages = { 24: 20, 25: 28, 27: 31, 28: 45, 29: 32, 30: 46, 31: 33, 32: 47, 33: 34, 36: 1 };
  const doors = { 2: 'doorKey', 4: 'door02', 5: 'door10', 7: 'door08', 8: 'door08',
    9: 'door05', 10: 'door04', 11: 'door03', 12: 'doorKey', 23: 'door32' };
  const terrain = {
    1300: 'tnt', 1400: '33.0', 1410: '33.1', 1490: 'poop1', 1494: 'poop4', 1495: 'poop2',
    1496: 'poop3', 1497: 'poop0', 1498: 'poop0', 1499: 'poop0', 1500: 'poop0', 1501: 'poop0',
    1940: 'web', 4000: 'lock', 4500: 'plate', 5000: 'statue', 5001: 'angel', 9000: 'trap', 9100: 'ladder',
  };

  function theme(floor, room) {
    if (specialRooms[room.type]) return specialRooms[room.type];
    const stage = floor.rcs === 26 ? room.stage : floor.rcs;
    return alternateStages[stage] || (stage >= 1 && stage <= 17 ? stage : 1);
  }

  // A room sheet contains a top-left quarter, including two tiles of wall.
  // Fold each axis toward its nearer edge. In L rooms the missing quadrant
  // shortens the spans on both adjoining sides and adds a concave corner.
  function bounds(shape) {
    const [w, h] = geo.DIMENSIONS[shape];
    const left = shape === 3 || shape === 5 ? 4 : 0;
    const top = shape === 2 || shape === 7 ? 2 : 0;
    return { left, top, right: w * COLUMNS - left, bottom: h * ROWS - top };
  }

  function backdrop(ctx, art, shape, stage, box) {
    const { left, top, right, bottom } = box;
    const [u, v] = art.frames['room' + stage];
    const turn = art.frames['turn' + stage];
    const notchLeft = shape === 9 || shape === 11;
    const notchTop = shape === 9 || shape === 10;
    const axis = (i, start, end) => {
      const flip = end - 1 - i < i - start;
      return [flip ? end - 1 - i : i - start, flip ? -1 : 1];
    };
    for (let y = top - WALL; y < bottom + WALL; y++) {
      for (let x = left - WALL; x < right + WALL; x++) {
        const cutX = shape >= 9 && (x < COLUMNS) === notchLeft;
        const cutY = shape >= 9 && (y < ROWS) === notchTop;
        const [dx, fx] = axis(x, cutY && notchLeft ? COLUMNS : left, cutY && !notchLeft ? COLUMNS : right);
        const [dy, fy] = axis(y, cutX && notchTop ? ROWS : top, cutX && !notchTop ? ROWS : bottom);
        const corner = cutX && cutY && dx >= -WALL && dy >= -WALL;
        if (dx < -WALL && dy < -WALL) continue;
        // Continue the straight wall past an inner corner.
        const tx = dx < -WALL ? 3 : dx;
        const ty = dy < -WALL ? 2 : dy;
        // Repeat interior tiles only. Tile zero includes a wall shadow.
        const sx = u + (WALL + (tx > 6 ? 1 + (tx - 1) % 6 : tx)) * TILE;
        const sy = v + (WALL + (ty > 3 ? 1 + (ty - 1) % 3 : ty)) * TILE;
        ctx.save();
        ctx.translate((x + 0.5) * TILE, (y + 0.5) * TILE);
        ctx.scale(fx, fy);
        if (corner && turn) {
          ctx.drawImage(art.sheet, turn[0] + (dx + WALL) * TILE, turn[1] + (dy + WALL) * TILE,
            TILE, TILE, -13, -13, TILE, TILE);
        } else {
          ctx.drawImage(art.sheet, sx, sy, TILE, TILE, -13, -13, TILE, TILE);
        }
        ctx.restore();
      }
    }
  }

  function doorFrames(ctx, art, floor, room) {
    for (let slot = 0; slot < 8; slot++) {
      if (!(room.doors & (1 << slot))) continue;
      const source = geo.doorSource(room.x, room.y, room.shape, slot);
      const target = geo.doorTarget(room.x, room.y, room.shape, slot, false);
      if (!source || !target) continue;
      const neighbor = floor.rooms.find(r => geo.cells(r.x, r.y, r.shape).some(([x, y]) => x === target[0] && y === target[1]));
      // Some templates allow more exits than this floor actually connects.
      if (!neighbor || neighbor.type === 29) continue;
      const type = neighbor.type;
      const key = floor.greed && type === 4 && neighbor.index === 98 ? 'door31' : doors[type] || 'door01';
      const rect = art.frames[key];
      const [dx, dy] = geo.DIRECTIONS[slot % 4];
      const x = (source[0] - room.x + 0.5) * COLUMNS + dx * (COLUMNS / 2 + 0.9);
      const y = (source[1] - room.y + 0.5) * ROWS + dy * (ROWS / 2 + 0.9);
      ctx.save();
      ctx.translate(Math.round(x * TILE), Math.round(y * TILE));
      ctx.rotate(((slot % 4) - 1) * Math.PI / 2);
      ctx.drawImage(art.sheet, ...rect, -Math.floor(rect[2] / 2), -Math.floor(rect[3] / 2), rect[2], rect[3]);
      ctx.restore();
    }
  }

  function obstacle(p, stage, seed, cells, greed) {
    const { x, y, type, variant } = p;
    const roll = (seed + x * 17 + y * 7) >>> 0;
    if (type === 4500 && greed) return 'button';
    if (terrain[type]) return terrain[type];
    if (type === 17 && !variant) return 'keeper' + (roll % 9 + 1);
    if (type < 1000) return type + '.' + variant;
    if (type === 1930 || type === 1931) return 'spike' + roll % 4;
    if (PIT_TYPES.includes(type)) {
      const mask = geo.DIRECTIONS.reduce((bits, [dx, dy], i) =>
        cells.has((y + dy) * 32 + x + dx) ? bits | (1 << i) : bits, 0);
      return 'pit' + stage + '.' + mask;
    }
    if (type === 6000 || type === 6001 || type === 6100) {
      return cells.has((y + 1) * 32 + x) || cells.has((y - 1) * 32 + x) ? 'railV' : 'rail';
    }
    const rock = { 1000: roll % 3, 1001: 3, 1002: 4 + roll % 3, 1008: 4, 1009: 0,
      1010: 8, 1011: 9, 1900: 7, 1901: 7 }[type];
    if (rock != null) return 'rock' + stage + '.' + rock;
  }

  function pickupFrame(p) {
    if (p.variant === 350) return 'trinket' + (p.subtype & 0x7fff);
    if (p.variant === 300) return 'p300.0';
    const subtype = p.subtype & 0x7ff;
    return 'p' + p.variant + '.' + subtype;
  }

  function paint(ctx, art, frame, point, lift, shadow) {
    const rect = art.frames[frame];
    if (!rect) return;
    const [, , w, h] = rect;
    const x = point.x * TILE + TILE / 2;
    const y = point.y * TILE + TILE / 2;
    if (shadow) {
      ctx.fillStyle = 'rgba(0,0,0,.36)';
      ctx.beginPath();
      ctx.ellipse(x, y + 6, Math.min(w * 0.44, 36), Math.min(h * 0.16, 10), 0, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.drawImage(art.sheet, ...rect, x - Math.floor(w / 2), y - Math.floor(h / 2) - lift, w, h);
  }

  function draw(canvas, art, floor, room, wave) {
    const box = bounds(room.shape);
    canvas.width = (box.right - box.left + 2 * WALL) * TILE;
    canvas.height = (box.bottom - box.top + 2 * WALL) * TILE;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.translate((WALL - box.left) * TILE, (WALL - box.top) * TILE);
    const stage = theme(floor, room);
    backdrop(ctx, art, room.shape, stage, box);
    doorFrames(ctx, art, floor, room);

    const obstacles = room.contents.obstacles.concat(wave?.contents.obstacles || []);
    const pickups = room.contents.pickups.concat(wave?.contents.pickups || []);
    const enemies = wave ? wave.contents.enemies : room.contents.enemies;
    const stock = floor.items.find(group => group.room === room.id)?.stock;
    const positions = types => new Set(obstacles.filter(p => types.includes(p.type)).map(p => p.y * 32 + p.x));
    const pits = positions(PIT_TYPES);
    const rails = positions([6000, 6001, 6100]);
    const sprites = [];
    for (const p of obstacles) {
      const rail = p.type >= 6000 && p.type <= 6100;
      const frame = obstacle(p, stage, room.seeds.decoration, rail ? rails : pits, floor.greed);
      if (!frame) continue;
      if (rail || PIT_TYPES.includes(p.type) || [1940, 4500, 999].includes(p.type)) paint(ctx, art, frame, p, 0, false);
      else sprites.push({ p, frame, lift: p.type === 33 || p.type === 1400 || p.type === 1410 ? 9 : 1 });
    }
    for (const point of pickups) {
      const p = stock?.[point.slot] || point;
      if (p.gone) continue;
      const itemId = p.item || (p.variant === 100 && p.subtype > 0 ? p.subtype : 0);
      if (itemId) {
        const pedestal = point.slot == null;
        if (pedestal) paint(ctx, art, 'altar', point, 0, true);
        const item = new Image();
        item.onload = () => ctx.drawImage(item, point.x * TILE - 3, point.y * TILE - (pedestal ? 25 : 8), 32, 32);
        item.onerror = () => paint(ctx, art, 'question', point, pedestal ? 22 : 5, false);
        item.src = 'assets/items/' + itemId + '.png';
      } else {
        const key = pickupFrame(p);
        const frame = [key, 'p' + p.variant + '.0', 'p' + p.variant + '.1'].find(k => art.frames[k]);
        sprites.push({ p: point, frame: frame || 'question', lift: 3 });
      }
    }
    for (const p of enemies) {
      const frame = p.type + '.' + p.variant;
      const height = art.frames[frame]?.[3] || 0;
      sprites.push({ p, frame, lift: Math.min(13, Math.max(5, Math.round(height / 4))) });
    }
    sprites.sort((a, b) => a.p.y - b.p.y);
    for (const { p, frame, lift } of sprites) paint(ctx, art, frame, p, lift, true);
  }

  function icon(canvas, art, enemy) {
    const rect = art.frames[enemy.type + '.' + enemy.variant];
    if (!rect) return;
    canvas.width = rect[2];
    canvas.height = rect[3];
    canvas.getContext('2d').drawImage(art.sheet, ...rect, 0, 0, rect[2], rect[3]);
  }

  root.TSA.roomArt = { draw, icon };
})(typeof self !== 'undefined' ? self : globalThis);
