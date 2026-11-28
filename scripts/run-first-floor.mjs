#!/usr/bin/env node
import { createServer } from "node:http";
import { once } from "node:events";
import { readFile, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { createRequire } from "node:module";
import { parseSeed } from "../isaac-seed.mjs";
import { PINNED_PORT_BUILD, NATIVE_PROFILE, NATIVE_ACTIONS, predict } from "../engine.mjs";
import { recordingFromPortLog } from "../port-observations.mjs";
import { instrumentLoader } from "./prepare-port.mjs";

const OPTIONS = "[Options]\r\nEnableDebugConsole=1\r\nSaveCommandHistory=1\r\nVSync=0\r\nEnableMods=1\r\nAnnouncerVoiceMode=0\r\n";

function consoleState() {
  const guest = window.isaacGuest, game = guest?.u32(0xc71678);
  if (!game) return { state: 0, line: null };
  const c = game + 0x68d78;
  const line = c + 0x1c;
  const size = guest.u32(line + 16), capacity = guest.u32(line + 20);
  if (size > 256 || size > capacity || capacity > 1_000_000) throw new Error("Invalid pinned native console state.");
  const ptr = capacity > 15 ? guest.u32(line) : line;
  return { state: guest.u32(c), line: new TextDecoder().decode(Uint8Array.from({ length: size }, (_, i) => guest.u8(ptr + i))) };
}

function gameState() {
  const guest = window.isaacGuest, game = guest?.u32(0xc71678);
  const room = game && guest.u32(game + 0x18300);
  const players = game && guest.u32(game + 0x1baa8);
  const firstPlayer = players && guest.u32(players);
  const recent = window.isaacLog?.slice(-12) ?? [];
  return {
    stage: game && guest.u32(game),
    frame: game && guest.u32(game + 0x264f8),
    ready: document.getElementById("overlay")?.hidden === true,
    live: !!(room && firstPlayer && !guest.u8(firstPlayer + 0x173) && guest.u32(room + 0xc) > 0 && guest.u32(room + 0xc) < 64),
    consoleState: game && guest.u32(game + 0x68d78),
    transition: game && guest.u32(game + 0x1b83c),
    error: document.getElementById("error-text")?.textContent || null,
    done: window.isaacDone || null, recent,
  };
}

async function hold(page, key, milliseconds = 140) {
  await page.keyboard.down(key);
  try { await page.waitForTimeout(milliseconds); } finally { await page.keyboard.up(key); }
  await page.waitForTimeout(100);
}

async function until(page, reader, predicate, milliseconds, label) {
  const end = Date.now() + milliseconds;
  let value;
  while (Date.now() < end) {
    value = await page.evaluate(reader);
    if (value?.error || value?.done) throw new Error(`Native run stopped while waiting for ${label}: ${JSON.stringify(value)}`);
    if (predicate(value)) return value;
    await page.waitForTimeout(170);
  }
  const diagnostic = await page.evaluate(gameState);
  throw new Error(`Timed out waiting for ${label}: ${JSON.stringify(diagnostic)}`);
}

async function loadOptions(page, base) {
  await page.goto(base + "/blank");
  await page.evaluate(async options => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open("isaac-saves", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("files");
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("files", "readwrite");
        tx.objectStore("files").put({ src: null, bytes: new TextEncoder().encode(options) }, "c:/isaac/documents/my games/binding of isaac repentance+/options.ini");
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, OPTIONS);
}

async function openConsole(page) {
  // Slow headless animation can drop a single physical Backquote after restart.
  // Retry only when the native state still says fully closed, and distinguish
  // an unexpected nonempty command from a delivery delay.
  await page.locator("canvas#canvas").focus();
  for (let attempt = 0; attempt < 6; attempt++) {
    const before = await page.evaluate(consoleState);
    if (before.state === 2) {
      if (before.line !== "") throw new Error("Unexpected text in the native console.");
      return;
    }
    if (before.state === 0) {
      await until(page, gameState, s => s.live && s.frame > 24 && s.transition === 0, 35_000, "native input-ready gameplay");
      if (attempt % 2 === 0) await hold(page, "Backquote", 180);
      else {
        await page.evaluate(() => window.isaacInjectKey("grave", true));
        try { await page.waitForTimeout(220); }
        finally { await page.evaluate(() => window.isaacInjectKey("grave", false)); }
      }
    }
    const end = Date.now() + 1800;
    while (Date.now() < end) {
      const current = await page.evaluate(consoleState);
      if (current.state === 2) {
        if (current.line !== "") throw new Error("Unexpected text in the native console.");
        return;
      }
      await page.waitForTimeout(150);
    }
  }
  throw new Error("The native console did not open after paced key retries.");
}

async function applySeed(page, seed) {
  await openConsole(page);
  const command = `seed ${seed}`;
  let typed;
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = await page.evaluate(consoleState);
    if (before.state !== 2 || before.line !== "") throw new Error("The native console is not empty.");
    if (attempt === 0) {
      for (const c of command) {
        const key = c === " " ? "Space" : /^\d$/.test(c) ? "Digit" + c
          : (c.toUpperCase() === c ? "Shift+" : "") + "Key" + c.toUpperCase();
        await page.keyboard.press(key, { delay: 100 });
        await page.waitForTimeout(90);
      }
    } else {
      // Use the port's documented key injector; this still passes through
      // the guest's console and is verified before pressing Enter.
      await page.evaluate(input => {
        for (const c of input) {
          const shift = c !== c.toLowerCase();
          if (shift) window.isaacInjectKey("shift", true);
          const key = c === " " ? "space" : c.toLowerCase();
          window.isaacInjectKey(key, true);
          window.isaacInjectKey(key, false);
          if (shift) window.isaacInjectKey("shift", false);
        }
      }, command);
      await page.waitForTimeout(850);
    }
    typed = await page.evaluate(consoleState);
    if (typed.state === 2 && typed.line === command) break;
    if (typed.state !== 2 || typed.line == null || typed.line.length > command.length + 5) {
      throw new Error("Unexpected native console state while entering the seed.");
    }
    // Only clear the bounded partial command we just entered. Never submit it.
    for (let i = 0; i < typed.line.length; i++) await page.keyboard.press("Backspace", { delay: 100 });
    await until(page, consoleState, c => c.state === 2 && c.line === "", 5500, "native console cleared for one retry");
  }
  if (typed.state !== 2 || typed.line !== command) throw new Error("The native console did not receive the exact seed command after key retries.");
  const start = await page.evaluate(() => window.isaacLog.length);
  // Only retry an Enter which the console positively says was not consumed.
  // Never re-submit against an empty or different line.
  let freshSeed = null;
  for (let attempt = 0; attempt < 3 && !freshSeed; attempt++) {
    const current = await page.evaluate(consoleState);
    if (current.state === 2 && current.line === command) {
      if (attempt === 0) await hold(page, "Enter", 180);
      else {
        await page.evaluate(() => window.isaacInjectKey("enter", true));
        try { await page.waitForTimeout(200); }
        finally { await page.evaluate(() => window.isaacInjectKey("enter", false)); }
      }
    } else if (current.line !== "" && current.line !== null) {
      throw new Error("Unexpected native console text during seed submission.");
    }
    const end = Date.now() + (attempt === 2 ? 30_000 : 3500);
    while (!freshSeed && Date.now() < end) {
      freshSeed = await page.evaluate(n => window.isaacLog.slice(n).find(line => line.includes("RNG Start Seed:")) ?? null, start);
      if (!freshSeed) await page.waitForTimeout(150);
    }
  }
  if (!freshSeed || !freshSeed.includes("RNG Start Seed: " + seed + " ") || !freshSeed.includes("[New,")) {
    const details = await page.evaluate(n => window.isaacLog.slice(n).filter(Boolean).slice(-8), start);
    throw new Error(`The native seed restart did not confirm ${seed}: ${freshSeed ?? JSON.stringify(details)}`);
  }
  const state = await until(page, consoleState, s => [0, 2].includes(s.state), 12_000, "console state after native restart");
  if (state.state === 2) {
    if (state.line !== "") throw new Error("Unexpected native console text after restart.");
    await hold(page, "Enter", 170);
  }
  await until(page, gameState, s => s.stage === 1 && s.live && s.consoleState === 0, 60_000, "playable first floor");
  return start;
}

async function main() {
  const [index, input, out, ...extra] = process.argv.slice(2);
  if (!index || !input || !out || extra.length) throw new Error("Usage: node scripts/run-first-floor.mjs PINNED-PORT.html SEED-8[,SEED-8...] OUTPUT.json");
  const seeds = input.split(",").map(parseSeed);
  if (seeds.length > 10) throw new Error("Run up to ten seed restarts per invocation.");
  const invalid = seeds.find(seed => !seed.ok);
  if (invalid) throw new Error(invalid.message);
  if (new Set(seeds.map(seed => seed.seed)).size !== seeds.length) throw new Error("Give each requested seed only once.");
  if ((await stat(index)).size > 2_000_000) throw new Error("Expected the pinned standalone 459 KB loader.");
  const loader = instrumentLoader(await readFile(index, "utf8"), await readFile(new URL("../port-mod/main.lua", import.meta.url), "utf8"));
  let chromium;
  try { ({ chromium } = createRequire(import.meta.url)("playwright")); }
  catch { throw new Error("Install Playwright and a current Chromium with WebAssembly JSPI; see the README."); }
  const server = createServer((req, res) => {
    if (req.method !== "GET" || !req.url) { res.writeHead(405).end(); return; }
    const path = req.url.split("?")[0];
    if (path !== "/blank" && path !== "/") { res.writeHead(404).end(); return; }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(path === "/blank" ? "<!doctype html><title>Disposable setup</title>" : loader);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  let browser;
  try {
    const proxy = process.env.ISAAC_BROWSER_PROXY;
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.ISAAC_CHROMIUM_PATH || undefined,
      proxy: proxy ? { server: proxy, bypass: "127.0.0.1,localhost" } : undefined,
      args: ["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader",
        "--autoplay-policy=no-user-gesture-required", "--mute-audio", "--disable-background-timer-throttling",
        "--disable-renderer-backgrounding"],
    });
    const context = await browser.newContext({
      viewport: { width: 960, height: 540 },
      ignoreHTTPSErrors: process.env.ISAAC_BROWSER_IGNORE_CERT_ERRORS === "1",
    });
    const page = await context.newPage();
    const base = `http://127.0.0.1:${server.address().port}`;
    await loadOptions(page, base);
    await page.goto(base + "/?stats=1&touch=0&decoders=2", { waitUntil: "domcontentloaded", timeout: 120_000 });
    if (!await page.evaluate(() => typeof WebAssembly.Suspending === "function")) throw new Error("Chromium lacks WebAssembly JSPI.");
    await until(page, gameState, s => s.ready, 240_000, "native game boot");
    console.error("Pinned port booted; starting a disposable Normal Isaac run.");
    await page.locator("canvas#canvas").focus();
    for (let attempt = 0; attempt < 20; attempt++) {
      const s = await page.evaluate(gameState);
      if (s.stage === 1 && s.live) break;
      if (s.error || s.done) throw new Error(`Native game stopped: ${JSON.stringify(s)}`);
      await hold(page, "Enter", 170);
      await page.waitForTimeout(650);
    }
    await until(page, gameState, s => s.stage === 1 && s.live, 60_000, "disposable normal Isaac run");
    const recordings = [];
    // Optional operator-controlled checkpoint directory. Keep earlier completed
    // native receipts even if a later browser transition times out.
    const checkpoint = process.env.ISAAC_CHECKPOINT_DIR;
    if (checkpoint && !(await stat(checkpoint)).isDirectory()) throw new Error("Checkpoint path is not a directory.");
    for (const parsed of seeds) {
      console.error(`Applying seed ${parsed.seed} in the native console.`);
      const since = await applySeed(page, parsed.seed);
      await page.waitForFunction(({ since, seed }) => {
        const delta = window.isaacLog.slice(since);
        return delta.some(line => line.includes("ISAAC_CHECK_V1 ") && line.includes('"event":"run"') && line.includes('"seed":"' + seed + '"'))
          && delta.some(line => line.includes("ISAAC_CHECK_V1 ") && line.includes('"event":"contents"'));
      }, { since, seed: parsed.seed }, { timeout: 45_000, polling: 100 });
      const native = await page.evaluate(start => window.isaacLog.slice(start), since);
      const settings = {
        seed: parsed.seed, character: "0", difficulty: "normal", route: "unspecified",
        unlockProfile: NATIVE_PROFILE,
        actions: NATIVE_ACTIONS,
      };
      const recording = recordingFromPortLog(native, settings, { portBuild: PINNED_PORT_BUILD, method: "instrumented" });
      const result = await predict(settings, { recording });
      if (result.status !== "observed" || result.floors.length !== 1 || result.floors[0].stage !== 1 ||
        result.floors[0].rooms.filter(room => room.isStart).length !== 1) {
        throw new Error("Fresh native restart did not give one first-floor map with an identifiable start.");
      }
      if (checkpoint) await writeFile(join(checkpoint, parsed.compact + ".json"), JSON.stringify(recording, null, 2) + "\n", { flag: "wx", mode: 0o600 });
      recordings.push(recording);
      console.log(`Observed ${result.floors[0].rooms.length} native room descriptors for ${parsed.seed}. Unvisited room items and future floors remain unknown.`);
    }
    const completed = recordings.length === 1 ? recordings[0] : {schemaVersion:1, kind:"isaac-observation-batch", recordings};
    await writeFile(out, JSON.stringify(completed, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(() => resolve()));
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
