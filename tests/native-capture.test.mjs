import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { predict } from '../engine.mjs';
import { recordingFromPortLog } from '../port-observations.mjs';

test('pinned WASM capture round-trips a real Basement I map without inventing items', async () => {
  const lines = (await readFile(new URL('./fixtures/repentance-plus-basement-i.txt', import.meta.url), 'utf8')).split(/\r?\n/);
  const context = { seed: '4RN9 PM6N', character: '0', difficulty: 'normal', route: 'unspecified', unlockProfile: 'clean-port-slot-1', actions: [] };
  const recording = recordingFromPortLog(lines, context, {
    portBuild: 'tboistable29:cda4007dfedbc010e90d313efaea51a2b73f0cac',
    method: 'instrumented',
  });
  const result = await predict(context, { recording });
  assert.equal(result.status, 'observed');
  assert.equal(result.floors.length, 1);
  const [floor] = result.floors;
  assert.equal(floor.name, 'Basement I');
  assert.equal(floor.rooms.length, 12);
  const [start] = floor.rooms.filter(room => room.isStart);
  assert.deepEqual([start.x, start.y, start.doors.length], [6, 6, 3]);
  for (const source of ['treasure', 'devil', 'angel']) {
    assert.ok(floor.items.some(item => item.source === source && item.status === 'unobserved'));
    assert.ok(!floor.items.some(item => item.source === source && item.status === 'observed'));
  }
});
