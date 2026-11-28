import { parseSeed } from "./isaac-seed.mjs";

export const PINNED_PORT_BUILD = "tboistable29:cda4007dfedbc010e90d313efaea51a2b73f0cac";
export const NATIVE_PROFILE = "fresh disposable port profile";
export const NATIVE_ACTIONS = Object.freeze([
  "Start Normal Isaac on a blank save", "Native seed restart", "Sample the starting room before moving",
]);
const MAX_TEXT = 240;
const DIFFICULTIES = ["normal", "hard", "greed", "greedier"];
const CONSTRAINTS = Object.freeze([
  "One seed does not fix a whole run. Game build, difficulty, character, unlock profile and active mods can change generation.",
  "The route, room-entry order, pickups, rerolls and deal decisions affect what is actually offered later.",
  "Maps and items are shown only where the game reported them. No observation means unknown, not absent.",
  "Save profile, route and action notes are operator annotations, not independently verified by the exporter.",
]);

function text(value, label, maximum = MAX_TEXT) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) {
    throw new TypeError(`${label} must be non-empty text up to ${maximum} characters.`);
  }
  return value.trim();
}

function normalized(context) {
  const seed = parseSeed(context?.seed);
  if (!seed.ok) throw new TypeError(seed.message);
  const difficulty = context?.difficulty?.toLowerCase?.();
  if (!DIFFICULTIES.includes(difficulty)) throw new TypeError("Choose an in-game difficulty.");
  const character = text(typeof context.character === "number" ? String(context.character) : context.character, "Character");
  characterType(character);
  const actions = context?.actions ?? [];
  if (!Array.isArray(actions) || actions.length > 200) throw new TypeError("Enter up to 200 ordered actions.");
  return {
    seed: seed.seed,
    character,
    difficulty,
    route: text(context.route, "Route"),
    unlockProfile: text(context.unlockProfile, "Unlock profile"),
    actions: actions.map((action) => text(action, "Action", 1000)),
  };
}

const BASE_CHARACTERS = [
  [0, "isaac"], [1, "magdalene"], [2, "cain"], [3, "judas"], [4, "???"], [5, "eve"],
  [6, "samson"], [7, "azazel"], [8, "lazarus"], [9, "eden"], [10, "lost"],
  [13, "lilith"], [14, "keeper"], [15, "apollyon"], [16, "forgotten"],
  [18, "bethany"], [19, "jacob & esau"],
];
const TAINTED_CHARACTERS = [
  "isaac", "magdalene", "cain", "judas", "???", "eve", "samson", "azazel", "lazarus",
  "eden", "lost", "lilith", "keeper", "apollyon", "forgotten", "bethany", "jacob",
];
const CHARACTERS = new Map([
  ...BASE_CHARACTERS.map(([id, name]) => [name, id]),
  ...TAINTED_CHARACTERS.map((name, i) => ["tainted " + name, 21 + i]),
  ["blue baby", 4], ["tainted blue baby", 25], ["jacob and esau", 19],
]);
const canonicalCharacter = character => character.toLowerCase().replace(/\bthe /g, "");
function characterType(character) {
  if (/^(0|[1-9][0-9]?)$/.test(character)) {
    const id = Number(character);
    if ([...CHARACTERS.values()].includes(id)) return id;
  }
  if (CHARACTERS.has(canonicalCharacter(character))) return CHARACTERS.get(canonicalCharacter(character));
  throw new TypeError("Choose a supported starting character.");
}
const noData = (status, reason) => ({ status, reason, constraints: [...CONSTRAINTS], floors: [] });
const isInt = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const limit = (value, size, label) => {
  if (!Array.isArray(value) || value.length > size) throw new TypeError(`Invalid ${label} in the recording.`);
  return value;
};

function valueText(value, maximum = MAX_TEXT) {
  if (typeof value !== "string" || value.length > maximum) throw new TypeError("Unexpected text in the recording.");
  return value;
}

function fieldId(value, label) {
  if (typeof value !== "string" && typeof value !== "number") throw new TypeError(`Invalid ${label}.`);
  return text(String(value), label, 80);
}

const itemStatus = new Set(["observed", "observed-empty", "unobserved"]);

// Select fields explicitly: a JSON recording is data, not executable configuration.
function validateFloors(source) {
  const floorIds = new Set();
  return limit(source, 100, "floors").map((floor) => {
    const id = fieldId(floor?.id, "Floor ID");
    if (floorIds.has(id)) throw new TypeError("Duplicate floor ID in the recording.");
    floorIds.add(id);
    const roomIds = new Set();
    const rooms = limit(floor.rooms, 512, "rooms").map((room) => {
      const roomId = fieldId(room?.id, "Room ID");
      if (roomIds.has(roomId)) throw new TypeError("Duplicate room ID in the recording.");
      roomIds.add(roomId);
      const offGrid = room.x == null && room.y == null;
      if (!offGrid && (!isInt(room.x, 0, 12) || !isInt(room.y, 0, 12))) throw new TypeError("Invalid room coordinates.");
      if (!offGrid && (!isInt(room.width, 1, 2) || !isInt(room.height, 1, 2)
        || room.x + room.width > 13 || room.y + room.height > 13)) throw new TypeError("Invalid room dimensions.");
      const cells = room.cells == null ? undefined : limit(room.cells, 4, "room cells").map((point) => {
        if (!Array.isArray(point) || point.length !== 2 || offGrid
          || !isInt(point[0], room.x, room.x + room.width - 1)
          || !isInt(point[1], room.y, room.y + room.height - 1)) throw new TypeError("Invalid occupied room tile.");
        return [...point];
      });
      return {
        id: roomId, x: offGrid ? null : room.x, y: offGrid ? null : room.y,
        width: offGrid ? null : room.width, height: offGrid ? null : room.height,
        type: text(room.type, "Room type", 80), name: valueText(room.name ?? ""),
        isStart: room.isStart === true, dimension: isInt(room.dimension, 0, 2) ? room.dimension : null,
        variant: Number.isInteger(room.variant) ? room.variant : null,
        gridIndex: Number.isInteger(room.gridIndex) ? room.gridIndex : null,
        safeGridIndex: Number.isInteger(room.safeGridIndex) ? room.safeGridIndex : null,
        shape: isInt(room.shape, 1, 12) ? room.shape : null,
        nativeType: isInt(room.nativeType, 0, 31) ? room.nativeType : null,
        spawnSeed: Number.isInteger(room.spawnSeed) ? room.spawnSeed >>> 0 : null,
        awardSeed: Number.isInteger(room.awardSeed) ? room.awardSeed >>> 0 : null,
        decorationSeed: Number.isInteger(room.decorationSeed) ? room.decorationSeed >>> 0 : null,
        doors: limit(room.doors ?? [], 8, "doors").map(door => fieldId(door, "Door target")),
        doorsObserved: room.doorsObserved === true,
        cells,
      };
    });
    const items = limit(floor.items, 4096, "items").map((item) => {
      if (!itemStatus.has(item?.status)) throw new TypeError("Invalid item observation status.");
      return {
        source: text(item.source, "Item source", 80),
        status: item.status,
        roomId: item.roomId == null ? null : fieldId(item.roomId, "Item room"),
        name: item.status === "observed" ? text(item.name, "Item name") : "",
        collectibleId: Number.isInteger(item.collectibleId) ? item.collectibleId : null,
        firstFrame: Number.isInteger(item.firstFrame) ? item.firstFrame : null,
        visit: Number.isInteger(item.visit) ? item.visit : null,
        price: Number.isInteger(item.price) ? item.price : null,
        optionGroup: Number.isInteger(item.optionGroup) ? item.optionGroup : null,
        conditions: valueText(item.conditions ?? "", 500),
      };
    });
    return {
      id, name: text(floor.name, "Floor name"), status: "observed", rooms, items,
      stage: Number.isInteger(floor.stage) ? floor.stage : null,
      stageType: Number.isInteger(floor.stageType) ? floor.stageType : null,
      stageSeed: Number.isInteger(floor.stageSeed) ? floor.stageSeed >>> 0 : null,
      curses: Number.isInteger(floor.curses) ? floor.curses : null,
      ascent: floor.ascent === true,
      reason: "Room descriptors come from this played floor. Unentered rooms may have unobserved doors or contents.",
    };
  });
}

function assertIdentity(context, native) {
  const nativeSeed = parseSeed(native?.seed);
  if (!nativeSeed.ok || !Number.isInteger(native?.playerType) || !native.playerName || !Number.isInteger(native?.difficulty)) {
    throw new TypeError("The recording does not include a complete in-game run identity.");
  }
  if (native.players !== 1 || native.challenge !== 0 || native.continued !== false) {
    throw new TypeError("Only fresh, solo, non-challenge observations are supported.");
  }
  const playerMatches = characterType(context.character) === native.playerType;
  return {
    matches: nativeSeed.seed === context.seed && playerMatches && DIFFICULTIES[native.difficulty] === context.difficulty,
    identity: {
      seed: nativeSeed.seed, playerType: native.playerType, playerName: valueText(native.playerName),
      difficulty: native.difficulty, players: native.players, challenge: native.challenge,
    },
  };
}

export async function predict(input, { recording } = {}) {
  let context;
  try { context = normalized(input); }
  catch (error) { return noData("invalid", error.message); }
  if (recording == null) return noData("unavailable", "No matching game observation is attached. A seed alone is not a verified prediction.");
  try {
    if (typeof recording !== "object" || recording.schemaVersion !== 1 || recording.kind !== "isaac-observation") {
      throw new TypeError("Attach a version 1 Isaac observation created from the game exporter.");
    }
    const source = normalized(recording.context);
    const { matches, identity } = assertIdentity(context, recording.nativeRun);
    if (!matches || source.seed !== context.seed || characterType(source.character) !== characterType(context.character)
      || source.difficulty !== context.difficulty
      || source.route !== context.route || source.unlockProfile !== context.unlockProfile
      || JSON.stringify(source.actions) !== JSON.stringify(context.actions)) {
      return noData("mismatch", "The game identity or annotated route, save profile and ordered actions do not match this request.");
    }
    const portBuild = text(recording.portBuild, "Port build");
    if (portBuild !== PINNED_PORT_BUILD) throw new TypeError("This observation does not identify the supported pinned port build.");
    const floors = validateFloors(recording.floors);
    if (!floors.length) return noData("unavailable", "The matching run did not report a floor.");
    const method = recording.method === "instrumented" ? "instrumented" : "unspecified";
    return {
      status: "observed",
      reason: "This is a replay of reported game observations, not a forecast of future floors or alternative outcomes.",
      context, nativeRun: identity, portBuild, method,
      motherDefeatedObserved: recording.motherDefeatedObserved === true,
      floors, constraints: [...CONSTRAINTS],
    };
  } catch (error) {
    return noData("invalid", error.message);
  }
}

export const engineInternals = { normalized, assertIdentity };
