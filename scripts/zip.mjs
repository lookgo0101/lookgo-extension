// Packs dist/ (at the zip root) into release/lookgo-extension-<version>.zip using the system `zip` tool.
import { mkdir, readFile, rm, access } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');
const { version } = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
await access(resolve(dist, 'manifest.json')).catch(() => {
  console.error('dist/manifest.json missing: run npm run build first');
  process.exit(1);
});
const out = resolve(root, 'release', `lookgo-extension-${version}.zip`);
await mkdir(dirname(out), { recursive: true });
await rm(out, { force: true });
execFileSync('zip', ['-r', '-X', '-q', out, '.', '-x', '*.DS_Store'], { cwd: dist, stdio: 'inherit' });
console.log(`wrote ${out}`);
