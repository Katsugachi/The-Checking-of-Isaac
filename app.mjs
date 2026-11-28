import { predict } from "./engine.mjs";
import { parseSeed } from "./isaac-seed.mjs";

const doc = document;
const get = (id) => doc.getElementById(id);
const form = get("run-form");
const status = get("result-status");
const content = get("result-content");
const usedConfig = get("used-config");
const seedField = get("seed");
const fileField = get("recording");
const clearFile = get("clear-recording");
const applyFile = get("apply-recording");
const errorBox = get("form-message");
const submit = get("submit");
const generate = get("generate");
const nativeMode = get("native-mode");
const nativeEligibility = get("native-eligibility");
let nativeProfile = "";
let nativeEnabled = false;
let busy = false;
let nativeInFlight = false;
const MAX_RECORDING = 8 * 1024 * 1024;

const names = ["Isaac", "Magdalene", "Cain", "Judas", "???", "Eve", "Samson", "Azazel", "Lazarus", "Eden", "The Lost", "Lilith", "Keeper", "Apollyon", "The Forgotten", "Bethany", "Jacob and Esau"];
const baseIds = [0,1,2,3,4,5,6,7,8,9,10,13,14,15,16,18,19];
const unsupportedCharacters = new Set([19,35]);
const tainted = ["Isaac", "Magdalene", "Cain", "Judas", "???", "Eve", "Samson", "Azazel", "Lazarus", "Eden", "Lost", "Lilith", "Keeper", "Apollyon", "Forgotten", "Bethany", "Jacob"];
const roomTypes = {
  start:["Start", "starting room"], starting:["Start", "starting room"], normal:["", "normal room"],
  treasure:["T", "treasure room"], boss:["B", "boss room"], shop:["S", "shop"],
  devil:["D", "devil room"], angel:["A", "angel room"], secret:["?", "secret room"],
  "super-secret":["??", "super secret room"], "ultra-secret":["???", "ultra secret room"],
  curse:["C", "curse room"], sacrifice:["X", "sacrifice room"], challenge:["!", "challenge room"],
  arcade:["Arc", "arcade"], library:["L", "library"], planetarium:["P", "planetarium"],
  dice:["Di", "dice room"], vault:["V", "vault"], bedroom:["Br", "bedroom"],
};
const itemSources = {
  treasure:"Treasure room", devil:"Devil deal", angel:"Angel deal",
  shop:"Shop", boss:"Boss reward", other:"Other source",
};
const states = {
  exact:"Verified replay", observed:"Recorded only", conditional:"Conditional",
  partial:"Partially recorded", invalid:"Invalid configuration", mismatch:"Recording mismatch",
  unavailable:"No verified outcome", unknown:"Unknown", error:"Could not analyze",
  "not-applicable":"Not applicable", missing:"Not recorded", unobserved:"Not recorded",
  "observed-empty":"No pickup when recorded",
};
const iconMarkup = `<svg viewBox="0 0 180 116" fill="none" aria-hidden="true">
    <circle cx="90" cy="58" r="49" stroke="currentColor" opacity=".19"/>
    <circle cx="90" cy="58" r="42" stroke="currentColor" opacity=".29" stroke-dasharray="2 5"/>
    <path d="M90 3v15m0 80v15M32 58h13m90 0h13M55 23l7 7m56 56 7 7m0-70-7 7M62 86l-7 7" stroke="currentColor" opacity=".58"/>
    <path d="M61 58s10-15 29-15 29 15 29 15-10 15-29 15-29-15-29-15Z" stroke="currentColor" stroke-width="1.5"/>
    <circle cx="90" cy="58" r="6.5" fill="currentColor"/>
  </svg>`;

function e(tag, className, text) {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}
function svg(tag, attrs = {}) {
  const el = doc.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}
function textValue(value) { return typeof value === "string" ? value.trim() : ""; }
function titled(value) {
  return textValue(value).replace(/[_-]/g, " ").replace(/^./, (letter) => letter.toUpperCase());
}
function selectedText(id) { return get(id).selectedOptions[0]?.textContent ?? "Unspecified"; }
for (const [label, characters, ids] of [["Standard characters", names, baseIds], ["Tainted characters", tainted.map((n) => "Tainted " + n), tainted.map((_, n) => 21+n)]]) {
  const group = e("optgroup");
  group.label = label;
  for (const [index, name] of characters.entries()) {
    const disabled = unsupportedCharacters.has(ids[index]);
    const option = e("option", "", name + (disabled ? " (unsupported)" : ""));
    option.disabled = disabled;
    option.value = String(ids[index]);
    group.append(option);
  }
  get("character").append(group);
}

function setStatus(label, mode = "") {
  status.textContent = label;
  status.dataset.mode = mode;
}
function blank(title, detail) {
  const block = e("div", "blank");
  // Constant project-owned illustration. No user data is interpreted as HTML.
  const seal = e("div");
  seal.innerHTML = iconMarkup;
  block.append(seal, e("h3", "", title), e("p", "", detail));
  return block;
}
function renderIdle() {
  usedConfig.hidden = true;
  setStatus("Awaiting seed");
  const prompt = nativeEnabled
    ? "Generate the first-floor map with the local game port, or attach a matching recording. Unknown rooms and items are never filled with guesses."
    : "Add a matching game recording to display layouts and item observations. Unknown rooms and items are never filled with guesses.";
  content.replaceChildren(blank("No run loaded", prompt));
}
function renderConfig(config, labels, recordingName, portBuild) {
  const parts = [
    ["Seed", config.seed], ["Character", labels.character], ["Difficulty", labels.difficulty],
    ["Route", labels.route], ["Save", config.unlockProfile], ["Actions", String(config.actions.length)],
    ["Recording", recordingName || "None"],
    ...(textValue(portBuild) ? [["Build", portBuild]] : []),
  ];
  const fields = parts.map(([key, value]) => {
    const row = e("span");
    row.append(e("strong", "", key + " "), doc.createTextNode(value));
    return row;
  });
  usedConfig.replaceChildren(...fields);
  usedConfig.hidden = false;
}
function setError(message = "") {
  errorBox.hidden = !message;
  errorBox.textContent = message;
}
function summaryStatus(mode) { return states[mode] || titled(mode) || "Unknown"; }
function constraintList(values) {
  const list = e("ul", "extra-constraints");
  for (const value of Array.isArray(values) ? values : []) {
    const note = textValue(value);
    if (note) list.append(e("li", "", note));
  }
  return list;
}

function roomKind(room) {
  if (room.start || room.isStart || room.type === "start" || room.type === "starting") return "start";
  return textValue(room.type).toLowerCase().replace(/[_ ]/g, "-") || "normal";
}
function roomName(room) { return textValue(room.name) || roomTypes[roomKind(room)]?.[1] || titled(roomKind(room)) || "room"; }
function int(value) { return Number.isInteger(value); }
function onGrid(value) { return int(value) && value >= -255 && value <= 255; }
function saneRoom(room) {
  return room && onGrid(room.x) && onGrid(room.y) &&
    (room.width === undefined || (int(room.width) && room.width >= 1 && room.width <= 13)) &&
    (room.height === undefined || (int(room.height) && room.height >= 1 && room.height <= 13));
}
const TILE = 45;
const PAD = 3;
function explicitCells(room) {
  if (!Array.isArray(room.cells) || !room.cells.length || room.cells.length > 169) return null;
  const points = room.cells.map((cell) => Array.isArray(cell) ? {x:cell[0], y:cell[1]} : cell);
  return points.every((cell) => cell && onGrid(cell.x) && onGrid(cell.y)) ? points : null;
}
function roomCells(room) {
  const cells = explicitCells(room);
  if (cells) return cells;
  return Array.from({length:(room.width ?? 1) * (room.height ?? 1)}, (_, n) => ({
    x:room.x + n % (room.width ?? 1), y:room.y + Math.floor(n/(room.width ?? 1)),
  }));
}
// Exposed clockwise tile edges form the visual boundary of an L-shaped room.
function footprintPath(cells, x, y) {
  const key = (a, b) => a + ":" + b;
  const filled = new Set(cells.map((cell) => key(cell.x, cell.y)));
  const edges = new Map();
  const add = (a, b, c, d) => {
    const from = key(a,b);
    if (edges.has(from)) return false;
    edges.set(from, {a,b,c,d});
    return true;
  };
  for (const {x:a, y:b} of cells) {
    if (!filled.has(key(a,b-1)) && !add(a,b,a+1,b)) return null;
    if (!filled.has(key(a+1,b)) && !add(a+1,b,a+1,b+1)) return null;
    if (!filled.has(key(a,b+1)) && !add(a+1,b+1,a,b+1)) return null;
    if (!filled.has(key(a-1,b)) && !add(a,b+1,a,b)) return null;
  }
  const ring = [];
  let next = edges.keys().next().value;
  const start = next;
  do {
    const edge = edges.get(next);
    if (!edge || ring.length >= edges.size) return null;
    ring.push(edge);
    next = key(edge.c, edge.d);
  } while (next !== start);
  if (ring.length !== edges.size) return null;
  const vertices = ring.map((edge, i) => {
    const before = ring[(i+ring.length-1)%ring.length];
    const insetX = -(edge.d - edge.b || before.d - before.b) * PAD;
    const insetY = (edge.c - edge.a || before.c - before.a) * PAD;
    return `${x(edge.a)-PAD+insetX} ${y(edge.b)-PAD+insetY}`;
  });
  return "M" + vertices.join("L") + "Z";
}
function connectedCells(a, b) {
  return a.flatMap((one) => b.filter((two) => Math.abs(one.x - two.x) + Math.abs(one.y - two.y) === 1).map((two) => [one, two]));
}
function roomKey(room) { return String(room?.id ?? ""); }
function buildMap(rooms) {
  const valid = rooms.filter(saneRoom);
  if (!valid.length) return buildRoomIndex(rooms);
  const allCells = valid.flatMap(roomCells);
  const bounds = allCells.reduce((b, cell) => ({
    x0:Math.min(b.x0, cell.x), y0:Math.min(b.y0, cell.y),
    x1:Math.max(b.x1, cell.x), y1:Math.max(b.y1, cell.y),
  }), {x0:Infinity, y0:Infinity, x1:-Infinity, y1:-Infinity});
  const x = (n) => (n - bounds.x0) * TILE + PAD;
  const y = (n) => (n - bounds.y0) * TILE + PAD;
  const map = svg("svg", {
    viewBox:`0 0 ${(bounds.x1-bounds.x0+1)*TILE} ${(bounds.y1-bounds.y0+1)*TILE}`,
    role:"img", "aria-label":"Recorded floor map. A text room index follows.",
  });
  const byId = new Map(valid.filter((room) => roomKey(room)).map((room) => [roomKey(room), room]));
  const visited = new Set();
  let doorCount = 0;
  for (const room of valid) {
    const id = roomKey(room);
    if (!id || !Array.isArray(room.doors)) continue;
    for (const entry of room.doors) {
      const targetKey = String(entry && typeof entry === "object" ? entry.to ?? entry.targetId ?? "" : entry);
      const destination = byId.get(targetKey);
      if (!destination || destination === room) continue;
      const key = JSON.stringify([id, targetKey].sort());
      if (visited.has(key)) continue;
      visited.add(key);
      const touching = connectedCells(roomCells(room), roomCells(destination));
      // A room-to-room connection does not identify the slot when several cells share an edge.
      if (touching.length !== 1) continue;
      const [[a,b]] = touching;
      map.append(svg("line", {x1:x(a.x)+20, y1:y(a.y)+20, x2:x(b.x)+20, y2:y(b.y)+20, class:"connector"}));
      doorCount++;
    }
  }
  for (const room of valid) {
    const kind = roomKind(room);
    const graphic = svg("g");
    const title = svg("title");
    title.textContent = `${roomName(room)} (${room.x}, ${room.y})`;
    graphic.append(title);
    // Draw contiguous occupancies as one room and never fill the missing corner of an L.
    const cells = explicitCells(room);
    const full = !cells || (cells.length === (room.width ?? 1) * (room.height ?? 1) &&
      new Set(cells.map((cell) => cell.x + ":" + cell.y)).size === cells.length);
    if (full) {
      graphic.append(svg("rect",{x:x(room.x),y:y(room.y),width:(room.width ?? 1)*TILE-6,height:(room.height ?? 1)*TILE-6,rx:4,class:`room ${kind}`}));
    } else {
      const path = footprintPath(cells, x, y);
      if (path) graphic.append(svg("path", {d:path, "stroke-linejoin":"round", class:`room ${kind}`}));
      else for (const cell of cells) graphic.append(svg("rect", {x:x(cell.x),y:y(cell.y),width:39,height:39,rx:4,class:`room ${kind}`}));
    }
    const marker = roomTypes[kind]?.[0] ?? "·";
    if (marker) {
      const cell = roomCells(room).find((c) => c.x === room.x && c.y === room.y) ?? roomCells(room)[0];
      const mark = svg("text", {x:x(cell.x)+20, y:y(cell.y)+24, class:"map-label"});
      mark.textContent = marker;
      graphic.append(mark);
    }
    map.append(graphic);
  }
  const wrap = e("div");
  const board = e("div", "map-board");
  board.append(map);
  wrap.append(board);
  const legend = e("p", "map-key");
  const legendTypes = [...new Set(valid.map(roomKind))].filter((kind) => roomTypes[kind]?.[0]);
  for (const kind of legendTypes) {
    const entry = e("span");
    entry.append(e("b", "", roomTypes[kind][0]), doc.createTextNode(" " + roomTypes[kind][1]));
    legend.append(entry);
  }
  if (legend.childElementCount) wrap.append(legend);
  if (doorCount === 0) wrap.append(e("p", "map-caption", "Door positions are not shown unless the recorded connection has an unambiguous position."));
  const offGrid = rooms.length - valid.length;
  if (offGrid) wrap.append(e("p", "map-caption", offGrid + (offGrid === 1 ? " room is" : " rooms are") + " off-grid or unplaced. See room descriptions below."));
  wrap.append(buildRoomIndex(rooms));
  return wrap;
}
function buildRoomIndex(rooms, coordinateReason = "") {
  if (!rooms.length) return e("p", "muted map-caption", "No room descriptors were recorded for this floor.");
  const showOpen = rooms.every((room) => !saneRoom(room)) || coordinateReason !== "";
  const index = e("details", "room-index");
  index.open = showOpen;
  index.append(e("summary", "", "Room descriptions and recorded connections"));
  const entries = e("ul");
  const byId = new Map(rooms.filter(Boolean).map((room) => [roomKey(room), room]));
  for (const room of rooms) {
    if (!room) continue;
    const doorIds = Array.isArray(room.doors) ? room.doors.map((door) => String(door && typeof door === "object" ? door.to ?? door.targetId ?? "" : door)) : [];
    const connections = doorIds.map((door) => {
      const target = byId.get(door);
      return target ? roomName(target) + (saneRoom(target) ? ` (${target.x}, ${target.y})` : "") : "room " + door;
    });
    const description = [
      roomName(room) + (roomKey(room) ? ` (#${roomKey(room)})` : ""),
      coordinateReason ? coordinateReason + (saneRoom(room) ? ` (reported ${room.x}, ${room.y})` : "") : (saneRoom(room) ? `(${room.x}, ${room.y})` : "Off the floor grid or location not recorded"),
      connections.length ? "Connects to " + connections.join(", ") : room.doorsObserved === true ? "No doors in this sample" : "Doors not recorded",
    ];
    entries.append(e("li", "", description.join(" · ")));
  }
  index.append(entries);
  return index;
}
function buildDimensions(rooms) {
  if (!rooms.length) return buildMap(rooms);
  const groups = new Map();
  for (const room of rooms) {
    if (!room) continue;
    const dimension = int(room.dimension) ? room.dimension : null;
    if (!groups.has(dimension)) groups.set(dimension, []);
    groups.get(dimension).push(room);
  }
  if (groups.size === 1 && groups.has(0) && groups.get(0).every(saneRoom)) return buildMap(groups.get(0));
  const all = e("div");
  for (const [dimension, list] of [...groups].sort((a, b) => (a[0] ?? Infinity) - (b[0] ?? Infinity))) {
    all.append(e("h4", "", dimension === 0 ? "Main floor" : dimension === null ? "Dimension not recorded" : "Dimension " + dimension));
    if (dimension === null) {
      // A reported coordinate without a dimension is not placed on another map.
      all.append(buildRoomIndex(list, "Not placed: dimension unknown"));
    } else {
      all.append(buildMap(list));
    }
  }
  return all;
}
function localIcon(value) {
  return /^(?:\.\/)?assets\/[\w./-]+\.(?:png|webp|gif)$/i.test(value) && !value.split("/").includes("..");
}
function buildItems(items) {
  if (!items.length) return e("p", "muted map-caption", "No item sources are recorded for this floor. This does not mean those items or rooms are absent.");
  const list = e("ul", "sources");
  for (const item of items.filter(Boolean)) {
    const li = e("li", "source");
    const label = itemSources[item.source] || titled(item.source) || "Item";
    const icon = textValue(item.icon);
    if (localIcon(icon)) {
      const img = e("img");
      img.src = icon;
      img.alt = "";
      img.loading = "lazy";
      li.append(img);
    } else {
      const fallback = e("span", "source-marker", "◇");
      fallback.setAttribute("aria-hidden", "true");
      li.append(fallback);
    }
    const group = e("div");
    const itemName = textValue(item.name);
    group.append(e("span", "source-title", itemName ? label + " · " + itemName : label));
    const notes = [
      summaryStatus(item.status || "unknown"),
      ...(Array.isArray(item.conditions) ? item.conditions : [item.conditions]),
      item.reason,
      item.roomId != null ? "Room #" + item.roomId : "",
      int(item.collectibleId) ? "Collectible #" + item.collectibleId : "",
      int(item.firstFrame) ? "First seen at frame " + item.firstFrame : "",
      int(item.visit) ? "Visit " + item.visit : "",
      int(item.price) ? "Price code " + item.price : "",
      int(item.optionGroup) && item.optionGroup !== 0 ? "Option group " + item.optionGroup : "",
    ].map(textValue).filter(Boolean);
    if (notes.length) group.append(e("span", "source-note", notes.join(" · ")));
    li.append(group);
    list.append(li);
  }
  return list;
}
function buildResults(data, evidence) {
  const wrap = e("div", "result-body");
  if (evidence === "imported") {
    wrap.append(e("p", "result-notes", "Imported file: the recorded run setup matches, but the file's origin is not authenticated."));
  } else if (evidence === "native") {
    wrap.append(e("p", "result-notes", "Generated in the local port using a fresh save. Only this first floor was generated; unsampled items are unknown."));
  }
  if (textValue(data.reason)) wrap.append(e("p", "result-notes", data.reason));
  const floors = data.floors;
  if (floors.length > 1) {
    const nav = e("nav", "floor-nav");
    nav.setAttribute("aria-label", "Recorded floors");
    floors.forEach((floor, n) => {
      const jump = e("a", "", textValue(floor.name) || "Floor " + (n+1));
      jump.href = "#atlas-floor-" + (n+1);
      jump.addEventListener("click", () => {
        const target = get("atlas-floor-" + (n+1));
        if (target) target.open = true;
      });
      nav.append(jump);
    });
    wrap.append(nav);
  }
  floors.forEach((floor, n) => {
    const card = e("details", "floor");
    card.id = "atlas-floor-" + (n+1);
    card.open = n === 0;
    const header = e("summary");
    header.append(doc.createTextNode(textValue(floor.name) || "Floor " + (n+1)), e("span", "floor-state", summaryStatus(floor.status || data.status)));
    const inner = e("div", "floor-inner");
    if (textValue(floor.reason)) inner.append(e("p", "muted map-caption", floor.reason));
    const metadata = [int(floor.stageSeed) ? "Stage seed " + floor.stageSeed : "", floor.ascent ? "Ascent" : ""].filter(Boolean);
    if (metadata.length) inner.append(e("p", "muted map-caption", metadata.join(" · ")));
    inner.append(buildDimensions(Array.isArray(floor.rooms) ? floor.rooms : []));
    inner.append(e("h4", "", "Item sources"), buildItems(Array.isArray(floor.items) ? floor.items : []));
    card.append(header, inner);
    wrap.append(card);
  });
  const notes = constraintList(data.constraints);
  if (notes.childElementCount) wrap.append(notes);
  return wrap;
}

function renderResult(data, evidence) {
  const mode = textValue(data?.status) || "unavailable";
  const badge = mode !== "observed" ? summaryStatus(mode)
    : evidence === "native" ? "Generated first floor"
    : evidence === "imported" ? "Imported recording" : summaryStatus(mode);
  setStatus(badge, mode === "invalid" || mode === "mismatch" ? "error" : mode);
  if (Array.isArray(data?.floors) && data.floors.length) {
    content.replaceChildren(buildResults(data, evidence));
    return;
  }
  const note = textValue(data?.reason) || "This configuration has no independently verified floor layout or item outcome. No guessed maps or items are shown.";
  content.replaceChildren(blank(summaryStatus(mode), note));
  const list = constraintList(data?.constraints);
  if (list.childElementCount) {
    const wrap = e("div", "result-body");
    wrap.append(list);
    content.append(wrap);
  }
}
function nativeSetupMatches() {
  const profile = get("unlockProfile").value.trim();
  return get("character").value === "0" && get("difficulty").value === "normal" &&
    get("route").value === "unspecified" &&
    (!profile || profile === nativeProfile) && !get("actions").value.trim() && !fileField.files.length;
}
function refreshNativeMode() {
  nativeMode.hidden = !nativeEnabled;
  const matches = nativeSetupMatches();
  generate.disabled = busy || nativeInFlight || !matches;
  nativeEligibility.hidden = matches;
}
function setBusy(value) {
  busy = value;
  submit.disabled = value;
  refreshNativeMode();
}
async function loadCapabilities() {
  try {
    const reply = await fetch("./api/capabilities", {cache:"no-store", credentials:"same-origin"});
    if (!reply.ok) return;
    const caps = await reply.json();
    nativeEnabled = caps.firstFloor === true || caps.firstFloor?.enabled === true;
    nativeProfile = textValue(caps.firstFloor?.unlockProfile) || "fresh disposable port profile";
    get("recording-required").textContent = nativeEnabled ? "for importing results" : "required for maps";
    refreshNativeMode();
    if (!analysisStarted && nativeEnabled) renderIdle();
  } catch {
    // Offline and static-hosted builds support recording import only.
  }
}
let serial = 0;
let analysisStarted = false;
function markEdited() {
  refreshNativeMode();
  if (!analysisStarted) return;
  ++serial;
  setBusy(false);
  setError();
  usedConfig.hidden = true;
  setStatus("Inputs changed");
  content.replaceChildren(blank("Run setup changed", "Analyze again to show results for the current inputs."));
}
form.addEventListener("input", markEdited);
form.addEventListener("change", markEdited);
seedField.addEventListener("input", () => seedField.setCustomValidity(""));
fileField.addEventListener("change", () => {
  clearFile.hidden = applyFile.hidden = !fileField.files.length;
});
async function readRecording(file) {
  if (file.size > MAX_RECORDING) throw new Error("The recording is larger than 8 MB.");
  try { return JSON.parse(await file.text()); }
  catch { throw new Error("The attachment could not be read as JSON."); }
}
function setRecordedOption(id, value, label) {
  const select = get(id);
  const fallback = select.querySelector("option[data-recorded-value]");
  if (fallback) fallback.remove();
  if (![...select.options].some((option) => option.value === value)) {
    const option = e("option", "", label || value);
    option.value = value;
    option.dataset.recordedValue = "true";
    select.append(option);
  }
  select.value = value;
}
applyFile.addEventListener("click", async () => {
  const file = fileField.files[0];
  if (!file) return;
  try {
    const recording = await readRecording(file);
    if (file !== fileField.files[0]) return;
    const setup = recording?.context;
    const parsed = parseSeed(setup?.seed);
    const type = recording?.nativeRun?.playerType;
    const difficulty = textValue(setup?.difficulty).toLowerCase();
    const route = textValue(setup?.route);
    const profile = textValue(setup?.unlockProfile);
    const actions = setup?.actions;
    if (recording?.schemaVersion !== 1 || recording.kind !== "isaac-observation" || !parsed.ok ||
        !int(type) || type < 0 || unsupportedCharacters.has(type) || !["normal","hard","greed","greedier"].includes(difficulty) ||
        !route || route.length > 240 || !profile || profile.length > 240 ||
        !Array.isArray(actions) || actions.length > 200 ||
        actions.some((action) => !textValue(action) || action.length > 1000 || /[\r\n]/.test(action))) {
      throw new Error("The recording does not contain a supported run setup.");
    }
    setError();
    markEdited();
    seedField.setCustomValidity("");
    seedField.value = parsed.seed;
    setRecordedOption("character", String(type), textValue(recording.nativeRun.playerName).slice(0, 80) || ("Player type " + type));
    get("difficulty").value = difficulty;
    setRecordedOption("route", route);
    get("unlockProfile").value = profile;
    get("actions").value = actions.join("\n");
    refreshNativeMode();
    submit.focus();
  } catch (error) {
    if (file === fileField.files[0]) setError(error.message);
  }
});
clearFile.addEventListener("click", () => {
  fileField.value = "";
  clearFile.hidden = applyFile.hidden = true;
  markEdited();
  fileField.focus();
});
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const parsedSeed = parseSeed(seedField.value);
  if (!parsedSeed.ok) {
    seedField.setCustomValidity(parsedSeed.message);
    seedField.reportValidity();
    return;
  }
  seedField.value = parsedSeed.seed;
  const token = ++serial;
  analysisStarted = true;
  const config = {
    seed: parsedSeed.seed,
    character: get("character").value,
    difficulty: get("difficulty").value,
    route: get("route").value,
    unlockProfile: get("unlockProfile").value.trim() || "unknown",
    actions: get("actions").value.split(/\r?\n/).map((a) => a.trim()).filter(Boolean),
  };
  const labels = {character:selectedText("character"), difficulty:selectedText("difficulty"), route:selectedText("route")};
  const file = fileField.files[0];
  setError();
  setStatus("Checking…");
  content.replaceChildren(blank("Checking the run", "No outcomes will be inferred from an incomplete recording."));
  renderConfig(config, labels, file?.name);
  setBusy(true);
  try {
    const recording = file ? await readRecording(file) : undefined;
    if (token !== serial) return;
    const result = await predict(config, {recording});
    if (token === serial) {
      renderConfig(config, labels, file?.name, result?.portBuild);
      renderResult(result, "imported");
    }
  } catch (error) {
    if (token === serial) {
      const message = error instanceof Error ? error.message : "Could not read the run data.";
      setError(message);
      renderResult({status:"error",reason:message});
    }
  } finally {
    if (token === serial) setBusy(false);
  }
});
generate.addEventListener("click", async () => {
  if (!nativeEnabled || busy || nativeInFlight || !nativeSetupMatches()) return;
  const parsed = parseSeed(seedField.value);
  if (!parsed.ok) {
    seedField.setCustomValidity(parsed.message);
    seedField.reportValidity();
    return;
  }
  const token = ++serial;
  seedField.value = parsed.seed;
  analysisStarted = true;
  setError();
  nativeInFlight = true;
  setBusy(true);
  setStatus("Running port…");
  content.replaceChildren(blank("Generating the first floor", "The game port is using a disposable save. Later floors and unsampled item rooms will stay unknown."));
  usedConfig.hidden = true;
  try {
    const response = await fetch("./api/first-floor", {
      method:"POST", headers:{"Content-Type":"application/json"}, credentials:"same-origin",
      body:JSON.stringify({seed:parsed.seed}),
    });
    const result = await response.json();
    if (!response.ok || !result?.recording) throw new Error(textValue(result?.error) || "The local game port did not return a recording.");
    if (token !== serial) return;
    const config = result.recording.context;
    if (String(config?.character) !== "0" || config?.difficulty !== "normal" ||
        config?.route !== "unspecified" || config?.unlockProfile !== nativeProfile || config?.seed !== parsed.seed) {
      throw new Error("The local port returned a different run setup.");
    }
    const observed = await predict(config, {recording:result.recording});
    if (token !== serial) return;
    if (observed?.status !== "observed" || observed.floors.length !== 1 || observed.floors[0].stage !== 1 ||
        observed.floors[0].rooms.filter(room => room.isStart && room.dimension === 0 && saneRoom(room)).length !== 1) {
      throw new Error("The local port did not return one supported first-floor map.");
    }
    renderConfig(config, {character:"Isaac", difficulty:"Normal", route:"Not decided"}, "Generated by local port", observed?.portBuild);
    renderResult(observed, "native");
  } catch (error) {
    if (token === serial) {
      const message = error instanceof Error ? error.message : "Could not generate a floor.";
      setError(message);
      renderResult({status:"error",reason:message});
    }
  } finally {
    nativeInFlight = false;
    if (token === serial) setBusy(false);
    else refreshNativeMode();
  }
});
renderIdle();
void loadCapabilities();
