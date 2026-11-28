#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { NATIVE_PROFILE, PINNED_PORT_BUILD } from "../engine.mjs";
import { PORT } from "./prepare-port.mjs";

const [baselineFile, oracleFile] = process.argv.slice(2);
if (!baselineFile || !oracleFile) throw new Error("Usage: node scripts/compare-held-out.mjs PRISTINE-REFERENCE.json NATIVE-RESTART.json");
const read = async path => JSON.parse(await readFile(path, "utf8"));
const reference = await read(baselineFile);
const oracle = await read(oracleFile);
const outputs = oracle.kind === "isaac-observation-batch" ? oracle.recordings : [oracle];
if (!Array.isArray(reference) || !Array.isArray(outputs)) throw new Error("Expected reference and oracle observation arrays.");
if (!reference.length || reference.length !== outputs.length) throw new Error("The reference and result must cover the same nonzero number of seeds.");
const checks = [], seeds = new Set();
for (const sample of reference) {
  const seed = sample.context?.startSeed;
  if (!seed || seeds.has(seed)) throw new Error("The reference seed list must contain no duplicates or empty seeds.");
  seeds.add(seed);
  const matches = outputs.filter(result => result.context?.seed === seed);
  if (matches.length !== 1 || !Array.isArray(matches[0].floors) || matches[0].floors.length !== 1) {
    checks.push({seed, passed:false, reason:"Unique oracle floor not found for the reference seed."});
    continue;
  }
  const match = matches[0];
  const [observed] = match.floors, baseline = sample.floor;
  const correctContext = sample.context.character === "Isaac" && sample.context.difficulty === "Normal"
    && sample.context.unlockProfile === "clean fresh file"
    && sample.context.portBuild === "tboistable29@" + PORT.gitCommit
    && match.kind === "isaac-observation" && match.schemaVersion === 1 && match.portBuild === PINNED_PORT_BUILD
    && match.context.character === "0" && match.context.difficulty === "normal" && match.context.unlockProfile === NATIVE_PROFILE
    && match.nativeRun?.seed === seed && match.nativeRun?.playerType === 0 && match.nativeRun?.difficulty === 0;
  if (!correctContext) {
    checks.push({seed, passed:false, reason:"The native and reference run contexts are not comparable."});
    continue;
  }
  const fields = [
    ["gridIndex","gridIndex"], ["safeGridIndex","safeGridIndex"], ["nativeType","type"],
    ["variant","variant"], ["shape","shape"], ["spawnSeed","spawnSeed"], ["awardSeed","awardSeed"],
  ];
  const differences = [];
  const pristineStageSeed = Number(/\bSeed (\d+)/.exec(baseline.nativeLevelInit)?.[1]);
  if (observed.stage !== baseline.stage || observed.stageType !== baseline.stageType
    || observed.stageSeed !== pristineStageSeed) {
    differences.push({field:"stage identity", expected:[baseline.stage, baseline.stageType, pristineStageSeed],
      observed:[observed.stage, observed.stageType, observed.stageSeed]});
  }
  const actualStarts = observed.rooms.filter(room => room.isStart).map(room => room.gridIndex);
  if (actualStarts.length !== 1 || actualStarts[0] !== baseline.startGridIndex) {
    differences.push({field:"starting room", expected:[baseline.startGridIndex], observed:actualStarts});
  }
  const left = new Map(baseline.rooms.map(room => [String(room.listIndex), room]));
  const right = new Map(observed.rooms.map(room => [String(room.id), room]));
  if (left.size !== baseline.rooms.length || right.size !== observed.rooms.length) {
    differences.push({field:"descriptor IDs", reason:"Duplicate descriptor IDs are invalid."});
  }
  for (const roomId of [...new Set([...left.keys(), ...right.keys()])]) {
    if (!left.has(roomId) || !right.has(roomId)) {
      differences.push({roomId, field:"descriptor presence", expected:left.has(roomId), observed:right.has(roomId)});
      continue;
    }
    for (const [key, refKey] of fields) {
      const actual = right.get(roomId)[key];
      const expected = left.get(roomId)[refKey];
      if (actual == null || expected == null || actual !== expected) differences.push({roomId, field:key, expected, observed:actual});
    }
  }
  checks.push({seed, passed:!differences.length, descriptors:observed.rooms.length, differences,
    scope:"Independent native first-floor descriptors only; no item, future floor, or natural-route claims."});
}
console.log(JSON.stringify(checks, null, 2));
if (!checks.length || checks.some(check => !check.passed)) process.exitCode = 1;
