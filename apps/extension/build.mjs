import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const rootDir = dirname(fileURLToPath(import.meta.url));
const chromeDistDir = resolve(rootDir, 'dist');
const chromeStoreDistDir = resolve(rootDir, 'dist-chrome-store');
const edgeDistDir = resolve(rootDir, 'dist-edge');
const firefoxDistDir = resolve(rootDir, 'dist-firefox');
const webDistDir = resolve(rootDir, '../web/dist');
const sharedEntry = resolve(rootDir, '../../packages/shared/src/index.ts');

const FIREFOX_ADDON_ID = 'x-bookmark-organizer@amirhoseinsalimi.dev';
const FIREFOX_DESKTOP_MIN_VERSION = '140.0';
const FIREFOX_ANDROID_MIN_VERSION = '142.0';

if (!existsSync(resolve(webDistDir, 'app.html'))) {
  throw new Error(
    'Missing apps/web/dist/app.html. Run `pnpm build:web` (or `pnpm build`) before building the extension bundle.',
  );
}

/**
 * Deterministic multi-entry MV3 build for Chrome (`dist/`), Microsoft Edge (`dist-edge/`),
 * and Firefox 140+ / Android 142+ (`dist-firefox/`):
 * - Fixed output filenames (no random hashes, no timestamps).
 * - Content scripts build as self-contained IIFEs so MAIN/ISOLATED worlds never fail on relative ESM imports.
 * - Background worker/event page & popup build as self-contained ES modules.
 * - Consolidated React organizer app (app.html + assets) copied from apps/web/dist.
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

rmSync(chromeDistDir, { recursive: true, force: true });
rmSync(chromeStoreDistDir, { recursive: true, force: true });
rmSync(edgeDistDir, { recursive: true, force: true });
rmSync(firefoxDistDir, { recursive: true, force: true });
mkdirSync(chromeDistDir, { recursive: true });

// Copy consolidated React organizer SPA into extension root (app.html + assets + icons + theme-init.js)
cpSync(webDistDir, chromeDistDir, { recursive: true });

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
      outDir: chromeDistDir,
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

mkdirSync(resolve(chromeDistDir, 'popup'), { recursive: true });
cpSync(resolve(rootDir, 'manifest.json'), resolve(chromeDistDir, 'manifest.json'));
cpSync(resolve(rootDir, 'icons'), resolve(chromeDistDir, 'icons'), { recursive: true });
cpSync(resolve(rootDir, 'src/popup/popup.html'), resolve(chromeDistDir, 'popup/popup.html'));
cpSync(
  resolve(rootDir, '../../packages/shared/src/theme/x-design-tokens.css'),
  resolve(chromeDistDir, 'popup/x-design-tokens.css'),
);
cpSync(resolve(rootDir, 'src/popup/popup.css'), resolve(chromeDistDir, 'popup/popup.css'));

const chromeManifest = JSON.parse(readFileSync(resolve(rootDir, 'manifest.json'), 'utf8'));

// Build Chrome Web Store MV3 bundle (omits "key" because Chrome Web Store rejects packages with a manifest key)
cpSync(chromeDistDir, chromeStoreDistDir, { recursive: true });
const chromeStoreManifest = { ...chromeManifest };
delete chromeStoreManifest.key;
writeFileSync(
  resolve(chromeStoreDistDir, 'manifest.json'),
  `${JSON.stringify(chromeStoreManifest, null, 2)}\n`,
  'utf8',
);

// Build Microsoft Edge MV3 bundle (store-ready & edge://extensions unpacked: omits "key")
cpSync(chromeDistDir, edgeDistDir, { recursive: true });
const edgeManifest = { ...chromeManifest };
delete edgeManifest.key;
writeFileSync(
  resolve(edgeDistDir, 'manifest.json'),
  `${JSON.stringify(edgeManifest, null, 2)}\n`,
  'utf8',
);

// Build Firefox 140+ Desktop / 142+ Android MV3 bundle (AMO-ready with data_collection_permissions)
cpSync(chromeDistDir, firefoxDistDir, { recursive: true });
const firefoxManifest = {
  ...chromeManifest,
  browser_specific_settings: {
    gecko: {
      id: FIREFOX_ADDON_ID,
      strict_min_version: FIREFOX_DESKTOP_MIN_VERSION,
      data_collection_permissions: {
        required: ['none'],
      },
    },
    gecko_android: {
      strict_min_version: FIREFOX_ANDROID_MIN_VERSION,
    },
  },
  background: {
    scripts: ['background/service-worker.js'],
    type: 'module',
  },
};
delete firefoxManifest.key;
writeFileSync(
  resolve(firefoxDistDir, 'manifest.json'),
  `${JSON.stringify(firefoxManifest, null, 2)}\n`,
  'utf8',
);

console.log(
  'Built consolidated deterministic MV3 bundles in apps/extension/dist (Chrome unpacked), apps/extension/dist-chrome-store (Chrome Web Store), apps/extension/dist-edge (Microsoft Edge), and apps/extension/dist-firefox (Firefox 140+ / Android 142+)',
);
