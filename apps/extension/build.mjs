import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const rootDir = dirname(fileURLToPath(import.meta.url));
const distDir = resolve(rootDir, 'dist');
const sharedEntry = resolve(rootDir, '../../packages/shared/src/index.ts');

/**
 * Deterministic multi-entry MV3 build (NFR-SEC-007, CON-007):
 * - Fixed output filenames (no random hashes, no timestamps).
 * - Content scripts build as self-contained IIFEs so Chromium MAIN/ISOLATED
 *   worlds never fail on relative ESM imports.
 * - Service worker & popup build as self-contained ES modules.
 */
const entries = [
  { input: 'src/background/service-worker.ts', outFile: 'background/service-worker.js', format: 'es' },
  { input: 'src/content/x-main-observer.ts', outFile: 'content/x-main-observer.js', format: 'iife' },
  { input: 'src/content/x-isolated-relay.ts', outFile: 'content/x-isolated-relay.js', format: 'iife' },
  {
    input: 'src/content/x-unbookmark-step.ts',
    outFile: 'content/x-unbookmark-step.js',
    format: 'iife',
    globalName: '__xbmUnbookmarkStep',
  },
  { input: 'src/popup/popup.ts', outFile: 'popup/popup.js', format: 'es' },
];

rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });

for (const entry of entries) {
  await build({
    configFile: false,
    logLevel: 'warn',
    resolve: {
      alias: {
        '@xbm/shared': sharedEntry,
      },
    },
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: false,
      minify: false,
      target: 'es2023',
      rollupOptions: {
        input: resolve(rootDir, entry.input),
        output: {
          entryFileNames: entry.outFile,
          format: entry.format,
          ...(entry.globalName ? { name: entry.globalName } : {}),
          inlineDynamicImports: true,
        },
      },
    },
  });
}

mkdirSync(resolve(distDir, 'popup'), { recursive: true });
cpSync(resolve(rootDir, 'manifest.json'), resolve(distDir, 'manifest.json'));
cpSync(resolve(rootDir, 'icons'), resolve(distDir, 'icons'), { recursive: true });
cpSync(resolve(rootDir, 'src/popup/popup.html'), resolve(distDir, 'popup/popup.html'));
cpSync(
  resolve(rootDir, '../../packages/shared/src/theme/x-design-tokens.css'),
  resolve(distDir, 'popup/x-design-tokens.css'),
);
cpSync(resolve(rootDir, 'src/popup/popup.css'), resolve(distDir, 'popup/popup.css'));

console.log('Built deterministic MV3 extension bundle in apps/extension/dist');
