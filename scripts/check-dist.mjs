// Release gate: dist/ must contain no network API, the manifest must stay minimal, and there must be no runtime deps.
import { readdir, readFile } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');

const FORBIDDEN = [
  ['fetch(', /fetch\s*\(/],
  ['XMLHttpRequest', /XMLHttpRequest/],
  ['WebSocket', /WebSocket/],
  ['EventSource', /EventSource/],
  ['sendBeacon', /sendBeacon/],
  ['importScripts', /importScripts/],
  ['remote <script src>', /<script[^>]+src\s*=\s*["']?\s*(https?:)?\/\//i],
];

async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

const errors = [];
let scanned = 0;

try {
  for await (const file of walk(dist)) {
    if (!/\.(js|mjs|html)$/.test(file)) continue;
    scanned++;
    const lines = (await readFile(file, 'utf8')).split('\n');
    lines.forEach((line, i) => {
      for (const [name, re] of FORBIDDEN) {
        if (re.test(line)) errors.push(`${file.slice(root.length + 1)}:${i + 1}: forbidden "${name}": ${line.trim().slice(0, 120)}`);
      }
    });
  }
} catch (e) {
  errors.push(`cannot scan dist/ (run npm run build first): ${e.message}`);
}
if (scanned === 0 && errors.length === 0) errors.push('no js/html files found in dist/');

const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
try {
  const m = JSON.parse(await readFile(resolve(dist, 'manifest.json'), 'utf8'));
  if ('host_permissions' in m) errors.push('manifest.json: host_permissions must not be declared');
  if (JSON.stringify(m.permissions) !== JSON.stringify(['storage'])) {
    errors.push(`manifest.json: permissions must be exactly ["storage"], got ${JSON.stringify(m.permissions)}`);
  }
  // MAIN-world content scripts (the copy hook) need Chrome 111+.
  if (!(Number(m.minimum_chrome_version) >= 111)) {
    errors.push(`manifest.json: minimum_chrome_version must be >= 111, got ${JSON.stringify(m.minimum_chrome_version)}`);
  }
  if (m.version !== pkg.version) errors.push(`manifest.json version ${m.version} != package.json version ${pkg.version}`);
} catch (e) {
  errors.push(`cannot read dist/manifest.json: ${e.message}`);
}
if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
  errors.push(`package.json dependencies must be empty, got ${Object.keys(pkg.dependencies).join(', ')}`);
}

if (errors.length) {
  console.error('check-dist FAILED:\n' + errors.map((e) => '  - ' + e).join('\n'));
  process.exit(1);
}
console.log(`check-dist OK: ${scanned} files scanned, no network APIs, manifest minimal, zero runtime deps`);
