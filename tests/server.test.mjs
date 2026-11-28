import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { request } from 'node:http';
import { test } from 'node:test';

async function unusedPort() {
  const s = createServer();
  s.listen(0, '127.0.0.1');
  await once(s, 'listening');
  const port = s.address().port;
  await new Promise((resolve, reject) => s.close(e => e ? reject(e) : resolve()));
  return port;
}

test('unconfigured server stays loopback-only and does not expose project paths', async (t) => {
  const port = await unusedPort();
  const child = spawn(process.execPath, ['scripts/serve.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, PORT: String(port), ISAAC_PINNED_LOADER: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exited = once(child, 'exit');
  t.after(async () => { child.kill(); await exited; });
  await Promise.race([
    once(child.stdout, 'data'),
    exited.then(() => { throw new Error('local workbench did not start'); }),
  ]);
  const base = 'http://127.0.0.1:' + port;
  const home = await fetch(base);
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.deepEqual(await (await fetch(base + '/api/capabilities')).json(), {firstFloor:false});
  assert.equal((await fetch(base + '/api/first-floor')).status, 405);
  assert.equal((await fetch(base + '/api/first-floor', {method:'POST', body:'{}'})).status, 503);
  assert.equal((await fetch(base + '/port-mod/main.lua')).status, 404);
  const blocked = await new Promise((resolve, reject) => {
    const req = request(base + '/api/capabilities', {headers:{Host:'example.invalid'}}, response => {
      response.resume();
      resolve(response.statusCode);
    });
    req.on('error', reject).end();
  });
  assert.equal(blocked, 403);
});
