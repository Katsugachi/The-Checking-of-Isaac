import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { instrumentLoader, PORT } from '../scripts/prepare-port.mjs';

const hook = "const modBrowser=!!(params.get('catalogue')||window.isaacModCatalogue);";
function fixture(boot = hook) {
  return '<html><body><script>window.__isaacModules = ' + JSON.stringify({ 'boot_web.mjs': boot, other: 'x<y' }) + ';</script></body></html>';
}
const hashOf = (source) => createHash('sha256').update(source).digest('hex');

test('instrumentation rejects a different runtime and is fail-closed on a missing hook', () => {
  assert.match(PORT.loaderSha256, /^[a-f0-9]{64}$/);
  assert.throws(() => instrumentLoader(fixture(), 'print("x")'), /pinned SHA-256/);
  const source = fixture('not compatible');
  assert.throws(() => instrumentLoader(source, 'print("x")', null, { expectedHash: hashOf(source) }), /seeding hook/);
});

test('mod seeding is installed into both guest roots, the original is untouched, and script lexing is safe', () => {
  const source = fixture();
  const lua = 'print("</script>")';
  const out = instrumentLoader(source, lua, { context: ']=]' }, { expectedHash: hashOf(source) });
  const key = 'window.__isaacModules = ';
  const start = out.indexOf(key) + key.length;
  const end = out.indexOf(';</script>', start);
  const modules = JSON.parse(out.slice(start, end));
  assert.equal(modules.other, 'x<y');
  assert.match(modules['boot_web.mjs'], /c:\/isaac\/mods\/isaac-check-capture\/main\.lua/);
  assert.match(modules['boot_web.mjs'], /c:\/isaac\/documents\/my games\/binding of isaac repentance\+\/mods\/isaac-check-capture\/main\.lua/);
  assert.ok(modules['boot_web.mjs'].includes('ISAAC_CHECK_CONTEXT_JSON = [==['));
  assert.ok(modules['boot_web.mjs'].includes('</script>'));
  assert.ok(!out.slice(start, end).includes('</script>'));
  assert.ok(out.includes('window.isaacCheckCapture'));
  assert.ok(!source.includes('isaac-check-capture'));
});
