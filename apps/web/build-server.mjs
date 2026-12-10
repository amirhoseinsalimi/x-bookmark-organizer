import { mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const rootDir = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(rootDir, 'dist-server');
const sharedEntry = resolve(rootDir, '../../packages/shared/src/index.ts');

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

await build({
  configFile: false,
  logLevel: 'warn',
  resolve: {
    alias: {
      '@xbm/shared': sharedEntry,
    },
  },
  build: {
    ssr: true,
    outDir,
    emptyOutDir: true,
    sourcemap: false,
    minify: false,
    target: 'node22',
    rollupOptions: {
      input: resolve(rootDir, 'src/server/prod-server.ts'),
      external: [/^node:/],
      output: {
        entryFileNames: 'server.mjs',
        format: 'es',
        inlineDynamicImports: true,
      },
    },
  },
});

console.log('Built standalone hardened production server in apps/web/dist-server/server.mjs');
