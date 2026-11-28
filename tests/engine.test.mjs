import { test } from "node:test";
import assert from "node:assert/strict";
import { predict, PINNED_PORT_BUILD } from "../engine.mjs";
import { recordingFromPortLog } from "../port-observations.mjs";

const context = {
  seed: "3JY1 6FLR", character: "Isaac", difficulty: "normal", route: "mother",
  unlockProfile: "synthetic fixture only", actions: ["start", "enter treasure", "reroll"],
};
const build = PINNED_PORT_BUILD; // Synthetic data structure, not a captured run.
const run = { event: "run", seed: context.seed, playerType: 0, playerName: "Isaac", difficulty: 0, players: 1, challenge: 0, continued: false };
const header = { event: "floor", floor: 1, stage: 1, stageType: 0, name: "Basement I", start: 84, stageSeed: 42 };
const room = (id, index, shape, roomType, dimension = 0) =>
  ({ event: "room", floor: 1, id, index, dimension, roomType, shape, name: "Mock", variant: 0 });
const seen = (id, frame, doors, pickups = []) => ({ event: "contents", floor: 1, id, frame, visit: 1,
  doors: doors.map((targetId) => ({ targetId })), pickups });
const pickup = (id, name) => ({id, name, initSeed: 1, price: 0, optionGroup: 0});
const log = (...events) => events.map(event => `[DEBUG] Lua: ISAAC_CHECK_V1 ${JSON.stringify(event)}`);
function example() {
  return recordingFromPortLog(log(run, header, room(0, 84, 1, 1), room(1, 85, 9, 4), room(2, -1, 1, 14, null),
    seen(0, 5, [1]), seen(1, 29, [0], [pickup(10, "Initial collectible")]),
    seen(1, 54, [0], [pickup(11, "Rerolled collectible")]),
    seen(2, 93, [], [])), context, { portBuild: build });
}
test("without a game observation the engine refuses to guess", async () => {
  assert.equal((await predict(context)).status, "unavailable");
  assert.equal((await predict({...context, seed: "3JY1 6FLL"})).status, "invalid");
});
test("one matching game observation keeps geometry, actual doors, and recorded changes", async () => {
  const result = await predict(context, { recording: example() });
  assert.equal(result.status, "observed");
  const floor = result.floors[0];
  assert.equal(floor.rooms[0].isStart, true);
  assert.deepEqual(floor.rooms[0].doors, ["1"]);
  assert.equal(floor.rooms[0].doorsObserved, true);
  assert.deepEqual(floor.rooms[1].cells, [[8, 6], [7, 7], [8, 7]]);
  assert.equal(floor.rooms[2].x, null);
  assert.deepEqual(floor.items.filter(item => item.source === "treasure").map(item => item.name), ["Initial collectible", "Rerolled collectible"]);
  assert.equal(floor.items.find(item => item.source === "devil").status, "observed-empty");
  assert.equal(floor.items.find(item => item.source === "angel").status, "unobserved");
});
test("refuses a recording whose native identity, action order, route or save does not match", async () => {
  const recording = example();
  for (const edit of [{ difficulty: "hard" }, { actions: [...context.actions].reverse() }, { route: "chest" }, {unlockProfile: "different"}]) {
    assert.equal((await predict({...context, ...edit}, {recording})).status, "mismatch");
  }
  assert.equal((await predict(context, {recording:{...recording,nativeRun: {...run,playerType:21, playerName:"Isaac"}}})).status, "mismatch");
});
test("restarting cannot splice observations from two runs", async () => {
  const recording = recordingFromPortLog(log(run, header, room(0,84,1,1), run, header, room(1,84,1,1)), context, {portBuild:build});
  assert.deepEqual(recording.floors[0].rooms.map(room => room.id), ["1"]);
});
test("malformed or incomplete native logs do not produce maps", async () => {
  assert.throws(() => recordingFromPortLog(["ISAAC_CHECK_V1 {"], context, {portBuild:build}), /corrupt/);
  assert.throws(() => recordingFromPortLog(log(run, header, {event:"error",message:"mock"}), context, {portBuild:build}), /reported an error/);
  assert.throws(() => recordingFromPortLog(log(run, room(0,84,1,1)), context, {portBuild:build}), /before their floor/);
});

test("only the pinned version and fresh solo unchallenged native states are accepted", async () => {
  const recording = example();
  assert.equal((await predict(context, {recording: {...recording, portBuild:"other"}})).status, "invalid");
  for (const props of [{players:2}, {challenge:10}, {continued:true}]) {
    const altered = {...recording, nativeRun: {...run, ...props}};
    assert.equal((await predict(context, {recording: altered})).status, "invalid");
  }
});

test("Mother evidence requires the final variant and a clear Corpse II boss room", () => {
  const h = {...header, stage:8, stageType:4, name:"Corpse II"};
  const killed = {event:"mother-defeated", floor:1, frame:50, stage:8, stageType:4, roomId:0, roomType:5,
    entityType:912, variant:10, clear:true};
  const raw = (...events) => log(run, h, room(0,84,1,5), ...events);
  const record = (...events) => recordingFromPortLog(raw(...events), context, {portBuild:build});
  assert.equal(record(killed).motherDefeatedObserved,true);
  assert.equal(record({...killed,variant:30}).motherDefeatedObserved,false);
  assert.equal(record({...killed,clear:false}).motherDefeatedObserved,false);
  assert.equal(record({event:"mother-defeated",floor:1,frame:50}).motherDefeatedObserved,false);
});
