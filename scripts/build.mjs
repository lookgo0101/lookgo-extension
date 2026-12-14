// Builds dist/: two self-contained IIFE content scripts + popup page, copies public/ (manifest, locales, icons).
import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { build } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');

await rm(dist, { recursive: true, force: true });

const base = { root, configFile: false, logLevel: 'warn', publicDir: false };

function iife(entry, name, fileName) {
  return build({
    ...base,
    build: {
      outDir: dist,
      emptyOutDir: false,
      minify: false,
      sourcemap: false,
      target: 'es2022',
      lib: { entry: resolve(root, entry), name, formats: ['iife'], fileName: () => fileName },
    },
  });
}

await iife('src/content/index.ts', 'LookGoContent', 'content.js');
await iife('src/mainworld/index.ts', 'LookGoMainWorld', 'mainworld.js');

await build({
  ...base,
  root: resolve(root, 'src/popup'),
  base: './',
  publicDir: resolve(root, 'public'),
  build: {
    outDir: dist,
    emptyOutDir: false,
    minify: false,
    target: 'es2022',
    modulePreload: false, // the preload polyfill contains a fetch() call; the extension must have none
    rollupOptions: { input: resolve(root, 'src/popup/popup.html') },
  },
});
console.log('built dist/');
