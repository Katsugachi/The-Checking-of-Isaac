import { engineInternals, PINNED_PORT_BUILD } from "./engine.mjs";

const MARKER = "ISAAC_CHECK_V1 ";
const WALL = 13;
const TYPES = [
  "unknown", "normal", "shop", "error", "treasure", "boss", "miniboss", "secret",
  "super-secret", "arcade", "curse", "challenge", "library", "sacrifice", "devil", "angel",
  "crawlspace", "boss-rush", "isaacs", "barren", "chest", "dice", "black-market",
  "greed-exit", "planetarium", "teleporter", "teleporter-exit", "secret-exit", "blue", "ultra-secret",
];
const TRACK = ["treasure", "devil", "angel", "shop", "boss"];
// Each shape maps to its bounding dimensions and, for L rooms, one absent quadrant.
const SHAPES = [
  null, [1, 1], [1, 1], [1, 1], [1, 2], [1, 2], [2, 1], [2, 1], [2, 2],
  [2, 2, 0], [2, 2, 1], [2, 2, 2], [2, 2, 3],
];

function eventFrom(line) {
  const start = line.indexOf(MARKER);
  if (start < 0) return null;
  let event;
  try { event = JSON.parse(line.slice(start + MARKER.length)); }
  catch { throw new TypeError("A native observer line was truncated or corrupt."); }
  if (!event || typeof event.event !== "string") throw new TypeError("Invalid native observer event.");
  return event;
}

function roomGeometry(r) {
  if (!Number.isInteger(r.index) || r.index < 0 || r.index >= WALL * WALL || r.dimension === null) {
    return { x: null, y: null, width: null, height: null };
  }
  const dims = SHAPES[r.shape];
  if (!dims) throw new TypeError(`Unknown native room shape ${r.shape}.`);
  const [width, height, hole] = dims;
  const x = r.index % WALL, y = Math.floor(r.index / WALL);
  if (x + width > WALL || y + height > WALL) throw new TypeError("Room extends beyond the observed grid.");
  const cells = [];
  for (let dy = 0; dy < height; dy++) {
    for (let dx = 0; dx < width; dx++) {
      if (dy * width + dx !== hole) cells.push([x + dx, y + dy]);
    }
  }
  return { x, y, width, height, cells };
}

function observedItems(source, roomId, history) {
  if (!history?.length) {
    return TRACK.includes(source)
      ? [{ source, roomId, status: "unobserved", conditions: "Room contents were not sampled." }] : [];
  }
  const seen = new Set(), result = [];
  for (const entry of history) {
    for (const pickup of entry.pickups) {
      const key = `${pickup.initSeed}:${pickup.id}:${pickup.price}:${pickup.optionGroup}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        source, roomId, status: "observed", collectibleId: pickup.id, name: pickup.name,
        firstFrame: entry.frame, visit: entry.visit, price: pickup.price, optionGroup: pickup.optionGroup,
        conditions: "Observed in this run; not a guarantee after a different entry order, reroll or deal decision.",
      });
    }
  }
  if (!result.length && TRACK.includes(source)) {
    result.push({
      source, roomId, status: "observed-empty", firstFrame: history[0].frame,
      conditions: "No collectible pedestal in the samples for this room. Items may appear at a different point in play.",
    });
  }
  return result;
}

function buildFloor(floor) {
  const { ordinal, header: f, roomEntries, histories } = floor;
  const rooms = [], items = [];
  for (const r of [...roomEntries.values()].sort((a, b) => a.id - b.id)) {
    const id = String(r.id), geometry = roomGeometry(r), history = histories.get(r.id);
    const type = TYPES[r.roomType] ?? "unknown";
    const doorTargets = (history?.at(-1)?.doors ?? []).map(d => d.targetId).filter(target => target != null);
    rooms.push({
      id, ...geometry, name: r.name, type, variant: r.variant, dimension: r.dimension,
      gridIndex: r.index, safeGridIndex: r.safeIndex, shape: r.shape, nativeType: r.roomType,
      spawnSeed: r.spawnSeed, awardSeed: r.awardSeed, decorationSeed: r.decorationSeed,
      isStart: r.dimension === 0 && (r.index === f.start || geometry.cells?.some(([x, y]) => y * WALL + x === f.start)),
      doors: [...new Set(doorTargets.map(String))], doorsObserved: !!history,
    });
    items.push(...observedItems(type, id, history));
  }
  for (const source of TRACK) {
    if (!items.some((item) => item.source === source)) {
      items.push({ source, status: "unobserved", conditions: "No such offer was sampled on this floor. This does not establish absence." });
    }
  }
  return {
    id: String(ordinal), name: f.name || `Stage ${f.stage}`, status: "observed", stage: f.stage,
    stageType: f.stageType, stageSeed: f.stageSeed, curses: f.curses, ascent: f.ascent, rooms, items,
  };
}

/**
 * Turn one captured game run into a portable observation. All run combat and
 * route actions belong to the operator or harness, never this read adapter.
 * No remote calls; operator supplies the exact loader build identifier.
 */
export function recordingFromPortLog(raw, contextInput, {portBuild, method = "unspecified"} = {}) {
  if (!Array.isArray(raw) || raw.length > 200_000 || raw.some(line => typeof line !== "string")) {
    throw new TypeError("Expected the native log as an array of text lines.");
  }
  if (portBuild !== PINNED_PORT_BUILD) throw new TypeError("Supply the supported pinned loader build identifier.");
  if (!["unspecified", "instrumented"].includes(method)) throw new TypeError("Unknown observation method.");
  const context = engineInternals.normalized(contextInput);
  let nativeRun = null, floors = new Map(), failure = null, motherDefeatedObserved = false;
  for (const line of raw) {
    const e = eventFrom(line);
    if (!e) continue;
    if (e.event === "run") {
      nativeRun = e; floors = new Map(); failure = null; motherDefeatedObserved = false;
    } else if (e.event === "error") {
      failure = e.message ?? "unknown error";
    } else if (e.event === "floor") {
      if (!Number.isInteger(e.floor) || e.floor < 1 || e.floor > 100 || floors.has(e.floor)) {
        throw new TypeError("Native log contains an invalid or repeated floor ordinal.");
      }
      floors.set(e.floor, { ordinal: e.floor, header: e, roomEntries: new Map(), histories: new Map() });
    } else if (e.event === "room" || e.event === "contents" || e.event === "mother-defeated") {
      const floor = floors.get(e.floor);
      if (!floor) throw new TypeError("Native log contains events before their floor header.");
      if (e.event === "room") {
        if (!Number.isInteger(e.id) || e.id < 0) throw new TypeError("Native room identity is invalid.");
        floor.roomEntries.set(e.id, e);
      } else if (e.event === "contents") {
        if (!floor.roomEntries.has(e.id) || !Array.isArray(e.doors) || !Array.isArray(e.pickups)) {
          throw new TypeError("Native room contents are invalid or missing their descriptor.");
        }
        const history = floor.histories.get(e.id) ?? [];
        history.push(e);
        floor.histories.set(e.id, history);
      } else if (
        e.entityType === 912 && e.variant === 10 && e.clear === true &&
        e.stage === 8 && e.stageType === 4 && e.roomType === 5 &&
        floor.header.stage === 8 && floor.header.stageType === 4 &&
        floor.roomEntries.get(e.roomId)?.roomType === 5
      ) {
        motherDefeatedObserved = true;
      }
    }
  }
  if (failure) throw new TypeError(`Native exporter reported an error: ${failure}`);
  if (!nativeRun) throw new TypeError("No in-game run identity was recorded.");
  if (!engineInternals.assertIdentity(context, nativeRun).matches) throw new TypeError("The requested seed, difficulty or character does not match the native run.");
  if (!floors.size) throw new TypeError("No game floors were reported.");
  return {
    schemaVersion: 1, kind: "isaac-observation", portBuild, context, nativeRun, method,
    motherDefeatedObserved, floors: [...floors.values()].map(buildFloor),
  };
}
