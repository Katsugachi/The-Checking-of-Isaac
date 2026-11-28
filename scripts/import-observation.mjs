#!/usr/bin/env node
import { open, writeFile } from "node:fs/promises";
import { recordingFromPortLog } from "../port-observations.mjs";
import { predict } from "../engine.mjs";

async function readBounded(path, maxBytes) {
  const file = await open(path, "r");
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > maxBytes) throw new Error("Input is not a regular file within the permitted size.");
    const buffer = Buffer.alloc(maxBytes + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size, size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > maxBytes) throw new Error("Input grew beyond the permitted size.");
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, size));
  } finally {
    await file.close();
  }
}

const [logFile, contextFile, portBuild, outFile] = process.argv.slice(2);
if (!logFile || !contextFile || !portBuild || !outFile) {
  console.error("Usage: node scripts/import-observation.mjs LOG.{json,log} CONTEXT.json PORT-BUILD OBSERVATION.json");
  process.exitCode = 2;
} else {
  try {
    const rawText = await readBounded(logFile, 16 * 1024 * 1024);
    // Native browser download is newline-delimited; exported arrays are JSON.
    // One text log entry may begin with "[odsa]", so do not infer by '[' alone.
    const raw = /\.json$/i.test(logFile)
      ? JSON.parse(rawText)
      : rawText.split(/\r?\n/);
    const contextFileData = JSON.parse(await readBounded(contextFile, 256 * 1024));
    const { method, ...context } = contextFileData;
    const recording = recordingFromPortLog(raw, context, { portBuild, method });
    const result = await predict(context, { recording });
    if (result.status !== "observed") throw new Error(result.reason);
    await writeFile(outFile, JSON.stringify(recording, null, 2) + "\n", { flag: "wx" });
    console.log(`Saved ${result.floors.length} observed floor(s); no future floors inferred.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
