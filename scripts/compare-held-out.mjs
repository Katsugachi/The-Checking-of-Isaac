#!/usr/bin/env node
import { readFile } from "node:fs/promises";

const [baselineFile, oracleFile] = process.argv.slice(2);
if (!baselineFile || !oracleFile) throw new Error("Usage: node scripts/compare-held-out.mjs PRISTINE-REFERENCE.json NATIVE-RESTART.json");
const read = async path => JSON.parse(await readFile(path, "utf8"));
const reference = await read(baselineFile);
const oracle = await read(oracleFile);
const outputs = oracle.kind === "isaac-observation-batch" ? oracle.recordings : [oracle];
if (!Array.isArray(reference) || !Array.isArray(outputs)) throw new Error("Expected reference and oracle observation arrays.");
const checks = [];
for (const result of outputs) {
  const { context, floors } = result;
  const referenceMatches = reference.filter(sample => sample.context.startSeed === context.seed);
  if (referenceMatches.length !== 1 || floors.length !== 1) {
    checks.push({seed:context.seed, passed:false, reason:"Unique independent reference or oracle floor not found."});
    continue;
  }
  const [observed] = floors, baseline = referenceMatches[0].floor;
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
  checks.push({seed:context.seed, passed:!differences.length, descriptors:observed.rooms.length, differences,
    scope:"Independent native first-floor descriptors only; no item, future floor, or natural-route claims."});
}
console.log(JSON.stringify(checks, null, 2));
if (!checks.length || checks.some(check => !check.passed)) process.exitCode = 1;
