import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { parseSeed } from '../isaac-seed.mjs';
import { NATIVE_PROFILE } from '../engine.mjs';
import { PORT } from './prepare-port.mjs';

const files = new Set(['index.html', 'styles.css', 'app.mjs', 'engine.mjs', 'isaac-seed.mjs', 'assets/isaac-loader-frame.png']);
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.png': 'image/png' };
const port = Number(process.env.PORT ?? 4173);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError('PORT must be an integer from 1 to 65535.');
const host = '127.0.0.1:' + port;
const origin = 'http://' + host;
const runner = fileURLToPath(new URL('./run-first-floor.mjs', import.meta.url));
let loader, pending = false;

if (process.env.ISAAC_PINNED_LOADER) {
  loader = resolve(process.env.ISAAC_PINNED_LOADER);
  if ((await stat(loader)).size > 2_000_000 || createHash('sha256').update(await readFile(loader)).digest('hex') !== PORT.loaderSha256) {
    throw new Error('ISAAC_PINNED_LOADER must point to the exact supported loader bytes.');
  }
  createRequire(import.meta.url).resolve('playwright');
  await stat(runner);
}

function sendJson(response, status, body) {
  const data = JSON.stringify(body);
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }).end(data);
}

async function seedFromRequest(request) {
  if (request.headers.origin !== origin || !/^application\/json(?:\s*;.*)?$/i.test(request.headers['content-type'] ?? '')) {
    request.resume();
    return { code: 403, error: 'Only this local workbench can request generation.' };
  }
  let body = '';
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    body += chunk;
    if (Buffer.byteLength(body) > 512) { request.resume(); return { code: 413, error: 'Request is too large.' }; }
  }
  let parsed;
  try { parsed = parseSeed(JSON.parse(body)?.seed); }
  catch { return { code: 400, error: 'Expected a JSON seed.' }; }
  return parsed.ok ? parsed : { code: 400, error: parsed.message };
}

async function runFirstFloor(seed, output) {
  await new Promise((done, fail) => {
    const child = spawn(process.execPath, [runner, loader, seed, output], {
      stdio: ['ignore', 'ignore', 'pipe'], timeout: 450_000,
      windowsHide: true,
    });
    let diagnostic = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { diagnostic = (diagnostic + chunk).slice(-4000); });
    child.once('error', fail);
    child.once('close', (code, signal) => {
      if (code === 0) done();
      else fail(new Error(diagnostic || 'Native runner exited: ' + (signal ?? code)));
    });
  });
  if ((await stat(output)).size > 8 * 1024 * 1024) throw new Error('Unexpected native recording size.');
  return JSON.parse(await readFile(output, 'utf8'));
}

async function generate(request, response) {
  if (request.method !== 'POST') { response.writeHead(405, { Allow: 'POST' }).end(); return; }
  if (!loader) { request.resume(); sendJson(response, 503, { error: 'Native generation is not configured.' }); return; }
  let temp, ownsLock = false;
  try {
    const input = await seedFromRequest(request);
    if (!input.ok) { sendJson(response, input.code, { error: input.error }); return; }
    if (pending) { sendJson(response, 409, { error: 'A native run is already starting. Try again when it finishes.' }); return; }
    pending = true; ownsLock = true;
    temp = await mkdtemp(join(tmpdir(), 'isaac-check-runner-'));
    const recording = await runFirstFloor(input.seed, join(temp, 'observation.json'));
    sendJson(response, 200, { recording });
  } catch (error) {
    console.error('Native first-floor run failed:', error.message);
    if (!response.destroyed) sendJson(response, 502, { error: 'The local WASM run did not produce a matching map. Check the server console.' });
  } finally {
    try { if (temp) await rm(temp, { force: true, recursive: true }); }
    catch (error) { console.error('Temporary native capture cleanup failed:', error.message); }
    finally { if (ownsLock) pending = false; }
  }
}

const app = createServer(async (request, response) => {
  // Bind both socket and HTTP authority to prevent cross-site DNS rebinding.
  if (request.headers.host !== host) { response.writeHead(403).end(); return; }
  const type = request.method;
  const path = (request.url ?? '/').split('?')[0];
  if (path === '/api/first-floor') { await generate(request, response); return; }
  if (type !== 'GET' && type !== 'HEAD') { response.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
  if (path === '/api/capabilities') { sendJson(response, 200, { firstFloor: loader ? { enabled: true, unlockProfile: NATIVE_PROFILE } : false }); return; }
  const name = path === '/' ? 'index.html' : path.slice(1);
  if (!files.has(name)) { response.writeHead(404).end('Not found'); return; }
  try {
    const content = await readFile(new URL('../' + name, import.meta.url));
    const headers = {
      'Content-Type': types[extname(name)],
      'Content-Length': content.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; object-src 'none'; img-src 'self' data: blob:; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    };
    response.writeHead(200, headers).end(type === 'HEAD' ? undefined : content);
  } catch {
    response.writeHead(404).end('Not found');
  }
});
app.listen(port, '127.0.0.1', () => console.log('Isaac Check: ' + origin + '/' + (loader ? ' (native first floor enabled)' : '')));
