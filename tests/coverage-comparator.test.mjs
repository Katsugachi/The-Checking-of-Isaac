import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const script = fileURLToPath(new URL('../scripts/compare-held-out.mjs', import.meta.url));
const fixture = fileURLToPath(new URL('./fixtures/held-out-native-layouts.json', import.meta.url));

test('held-out comparator rejects subsets and unlabeled duplicates', async t => {
  const root = await mkdtemp(join(tmpdir(), 'isaac-compare-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const out = join(root, 'out.json');
  const one = { context: { seed: 'EK1K GQEK' }, floors: [] };
  await writeFile(out, JSON.stringify(one));
  await assert.rejects(run(process.execPath, [script, fixture, out]), /same nonzero number/);
  await writeFile(out, JSON.stringify({ kind: 'isaac-observation-batch', recordings: Array(5).fill(one) }));
  await assert.rejects(run(process.execPath, [script, fixture, out]), error => error.code === 1 && JSON.parse(error.stdout).every(row => row.passed === false));
});
