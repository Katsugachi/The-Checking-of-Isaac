import { createHash } from 'node:crypto';
import { chmod, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PORT = Object.freeze({
  gitCommit: '5fb84d6d39b450b642fc24e1138351f4e545a68e',
  loaderSha256: '2dbe0985bd01f3278143648be9fa18a25fb07aacb6a257434d6d3a281712ba50',
  gitBlob: 'cda4007',
});
const marker = 'window.__isaacModules = ';
const hook = "const modBrowser=!!(params.get('catalogue')||window.isaacModCatalogue);";
const roots = ['c:/isaac/mods/', 'c:/isaac/documents/my games/binding of isaac repentance+/mods/'];
const metadata = '<?xml version="1.0" encoding="UTF-8"?><metadata><name>Isaac Check capture</name><directory>isaac-check-capture</directory><description>Local evidence exporter</description><version>1</version></metadata>';

function luaText(value) {
  // A Lua long string delimiter must not occur in the payload.
  let eq = '=';
  while (value.includes(']' + eq + ']')) eq += '=';
  return '[' + eq + '[' + value + ']' + eq + ']';
}

export function instrumentLoader(source, lua, context = null, { expectedHash = PORT.loaderSha256 } = {}) {
  if (typeof source !== 'string' || typeof lua !== 'string' || !lua.trim() || Buffer.byteLength(lua) > 2_000_000) {
    throw new Error('Expected a UTF-8 loader and a non-empty local Lua exporter under 2 MB.');
  }
  const hash = createHash('sha256').update(source).digest('hex');
  if (hash !== expectedHash) throw new Error('Port loader does not match the pinned SHA-256. No generated files were written.');
  const start = source.indexOf(marker);
  if (start < 0 || source.indexOf(marker, start + marker.length) >= 0) throw new Error('Unexpected portable loader module wrapper.');
  const pos = start + marker.length;
  const eol = source.indexOf('</script>', pos);
  if (eol < 0 || source.slice(pos, eol).includes('\n')) throw new Error('Portable loader module list is incomplete.');
  const line = source.slice(pos, eol);
  if (!line.trimEnd().endsWith(';')) throw new Error('Unexpected portable loader module terminator.');
  const modules = JSON.parse(line.trimEnd().slice(0, -1));
  const boot = modules['boot_web.mjs'];
  if (typeof boot !== 'string' || boot.split(hook).length !== 2) throw new Error('Expected exactly one compatible native mod seeding hook.');
  const config = context === null ? '' : 'ISAAC_CHECK_CONTEXT_JSON = ' + luaText(JSON.stringify(context)) + '\n';
  const installers = [];
  for (const root of roots) {
    const prefix = root + 'isaac-check-capture/';
    for (const [name, body] of [['metadata.xml', metadata], ['main.lua', config + lua]]) {
      installers.push('if(!seed(' + JSON.stringify(prefix + name) + ',new TextEncoder().encode(' + JSON.stringify(body) + ')))throw new Error("Isaac Check capture failed to seed");');
    }
  }
  modules['boot_web.mjs'] = boot.replace(hook, () => installers.join('') + 'log("[isaac-check] Local capture files staged");' + hook);
  // In script data, escaping every "<" prevents any embedded "</script>" from
  // terminating this script without changing JSON.parse's resulting module text.
  const encoded = JSON.stringify(modules).split('<').join('\\u003c');
  const patched = source.slice(0, pos) + encoded + ';' + source.slice(eol);
  const end = patched.lastIndexOf('</body>');
  if (end < 0) throw new Error('Portable loader closing body was not found.');
  const exportUi = `<script>
  (() => {
    const records = () => (window.isaacLog || []).filter(line => typeof line === 'string' && line.includes('ISAAC_CHECK_V1 '));
    window.isaacCheckCapture = Object.freeze({ records });
    window.addEventListener('keydown', event => {
      if (!(event.altKey && event.shiftKey && event.code === 'KeyE')) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      if (event.repeat) return;
      const data = records();
      if (!data.length) {
        console.warn('Isaac Check: no native capture records have arrived yet.');
        return;
      }
      const url = URL.createObjectURL(new Blob([data.join('\\n') + '\\n'], { type: 'text/plain' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'isaac-native-capture.log';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    }, { capture: true });
  })();
  </script>`;
  return patched.slice(0, end) + exportUi + patched.slice(end);
}

async function main() {
  const [original, lua, target, contextPath, ...extra] = process.argv.slice(2);
  if (!original || !lua || !target || extra.length) throw new Error('Usage: node scripts/prepare-port.mjs <pinned-port-index.html> <local-main.lua> <new-output.html> [context.json]');
  if ([original, lua, contextPath].filter(Boolean).some((p) => resolve(p) === resolve(target))) {
    throw new Error('The output must be separate from all input files.');
  }
  if ((await stat(original)).size > 2_000_000) throw new Error('Expected the standalone packed loader index under 2 MB, not an application bundle.');
  if ((await stat(lua)).size > 2_000_000) throw new Error('Lua exporter exceeds 2 MB.');
  const source = await readFile(original, 'utf8');
  const capture = await readFile(lua, 'utf8');
  let context = null;
  if (contextPath) {
    if ((await stat(contextPath)).size > 100_000) throw new Error('Capture context exceeds 100 KB.');
    context = JSON.parse(await readFile(contextPath, 'utf8'));
    if (!context || Array.isArray(context) || typeof context !== 'object') throw new Error('Capture context must be a JSON object.');
  }
  const output = instrumentLoader(source, capture, context);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, output, { flag: 'wx', mode: 0o600 });
  await chmod(target, 0o600);
  console.log('Created a separate instrumented loader. Use a clean browser profile and serve it on loopback; do not publish it.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((e) => { console.error(e.message); process.exitCode = 1; });
}
