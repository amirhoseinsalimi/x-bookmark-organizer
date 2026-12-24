#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIREFOX_DIST_DIR = resolve(REPO_ROOT, 'apps/extension/dist-firefox');
const RELEASE_DIR = resolve(REPO_ROOT, 'release');
const MAX_AMO_JS_FILE_BYTES = 4 * 1024 * 1024; // 4 MB addons-linter JS file size threshold

const SOURCE_ROOT_FILES = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.base.json',
  'vitest.config.ts',
  'eslint.config.js',
  'LICENSE',
  'README.md',
  'PRIVACY.md',
  'CHANGELOG.md',
];

const SOURCE_DIRS = ['packages/shared', 'apps/web', 'apps/extension', 'scripts'];

const EXCLUDED_SOURCE_NAMES = new Set([
  'node_modules',
  'dist',
  'dist-chrome-store',
  'dist-edge',
  'dist-firefox',
  'release',
  'coverage',
  '.git',
  '.idea',
  '.DS_Store',
  'Thumbs.db',
]);

function collectFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

function parseMajorVersion(versionStr) {
  if (typeof versionStr !== 'string') return NaN;
  const match = /^(\d+)(?:\.\d+)*$/.exec(versionStr.trim());
  return match ? Number(match[1]) : NaN;
}

function assertFirefoxBundleValid() {
  const manifestPath = resolve(FIREFOX_DIST_DIR, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error('Missing apps/extension/dist-firefox/manifest.json. Run `pnpm build` first.');
  }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

  if (manifest.manifest_version !== 3) {
    throw new Error(`Expected manifest_version 3, got ${String(manifest.manifest_version)}`);
  }

  if (manifest.key !== undefined) {
    throw new Error(
      'Firefox AMO package must not contain a Chrome "key" field in dist-firefox/manifest.json.',
    );
  }

  if (manifest.background?.service_worker !== undefined) {
    throw new Error(
      'Firefox MV3 manifest should use background.scripts instead of background.service_worker.',
    );
  }

  if (!Array.isArray(manifest.background?.scripts) || manifest.background.scripts.length === 0) {
    throw new Error('Firefox MV3 manifest is missing background.scripts.');
  }

  const gecko = manifest.browser_specific_settings?.gecko;
  if (!gecko || typeof gecko.id !== 'string' || gecko.id.trim().length === 0) {
    throw new Error('Firefox manifest is missing browser_specific_settings.gecko.id.');
  }

  const geckoMinMajor = parseMajorVersion(gecko.strict_min_version);
  if (!Number.isFinite(geckoMinMajor) || geckoMinMajor < 140) {
    throw new Error(
      `browser_specific_settings.gecko.strict_min_version must be >= 140.0 for data_collection_permissions (got ${String(gecko.strict_min_version)}).`,
    );
  }

  const requiredDataPerms = gecko.data_collection_permissions?.required;
  if (
    !Array.isArray(requiredDataPerms) ||
    requiredDataPerms.length !== 1 ||
    requiredDataPerms[0] !== 'none'
  ) {
    throw new Error(
      'Firefox AMO requires browser_specific_settings.gecko.data_collection_permissions.required = ["none"] for extensions that collect no user data.',
    );
  }

  const geckoAndroid = manifest.browser_specific_settings?.gecko_android;
  if (geckoAndroid !== undefined) {
    const androidMinMajor = parseMajorVersion(geckoAndroid.strict_min_version);
    if (!Number.isFinite(androidMinMajor) || androidMinMajor < 142) {
      throw new Error(
        `browser_specific_settings.gecko_android.strict_min_version must be >= 142.0 for data_collection_permissions (got ${String(geckoAndroid.strict_min_version)}).`,
      );
    }
  }

  if (typeof manifest.name !== 'string' || manifest.name.length === 0 || manifest.name.length > 50) {
    throw new Error(`Manifest name must be 1-50 characters for AMO (got ${String(manifest.name?.length)}).`);
  }

  if (
    typeof manifest.description !== 'string' ||
    manifest.description.length === 0 ||
    manifest.description.length > 250
  ) {
    throw new Error(
      `Manifest description must be 1-250 characters for AMO (got ${String(manifest.description?.length)}).`,
    );
  }

  const requiredFiles = [
    'app.html',
    'content/x-unbookmark-step.js',
    ...(manifest.background?.scripts ?? []),
    manifest.action?.default_popup,
    ...Object.values(manifest.icons ?? {}),
    ...(manifest.content_scripts ?? []).flatMap((cs) => cs.js ?? []),
  ].filter(Boolean);

  for (const relPath of requiredFiles) {
    const absPath = resolve(FIREFOX_DIST_DIR, relPath);
    if (!existsSync(absPath)) {
      throw new Error(`Manifest or extension code references missing file: ${relPath}`);
    }
  }

  const allFiles = collectFiles(FIREFOX_DIST_DIR);
  for (const file of allFiles) {
    const rel = relative(FIREFOX_DIST_DIR, file);
    if (rel.endsWith('.map') || rel.endsWith('.DS_Store') || rel.endsWith('Thumbs.db')) {
      throw new Error(`Unexpected non-store artifact in bundle: ${rel}`);
    }
    if (rel.endsWith('.js') && statSync(file).size > MAX_AMO_JS_FILE_BYTES) {
      throw new Error(`JavaScript file exceeds AMO 4 MB threshold: ${rel}`);
    }
  }

  return { manifest, fileCount: allFiles.length };
}

function shouldIncludeSourceEntry(srcPath) {
  const rel = relative(REPO_ROOT, srcPath);
  if (!rel) return true;
  const parts = rel.split('/');
  for (const part of parts) {
    if (EXCLUDED_SOURCE_NAMES.has(part)) return false;
  }
  const base = parts[parts.length - 1] ?? '';
  if (
    base.startsWith('.env') ||
    base.endsWith('.pem') ||
    base.endsWith('.key') ||
    base.endsWith('.map') ||
    base.endsWith('.backup.json') ||
    base.includes('PRIVATE') ||
    /bookmarks.*\.json$/i.test(base)
  ) {
    return false;
  }
  return true;
}

function buildSourceInstructions(version) {
  const rootPkg = JSON.parse(readFileSync(resolve(REPO_ROOT, 'package.json'), 'utf8'));
  const packageManager = String(rootPkg.packageManager ?? 'pnpm@12.8.1');

  return `# Build Instructions for Mozilla Add-ons (AMO) Reviewers

- **Add-on:** X Bookmark Organizer
- **Version:** ${version}
- **Add-on ID:** \`x-bookmark-organizer@amirhoseinsalimi.dev\`
- **Build Environment:** Linux/macOS/Windows with Node.js >= 22 (tested on Node.js ${process.version}) and \`${packageManager}\`

## Exact Reproducible Build Steps

1. Unpack this source archive and open a terminal in its root directory.
2. Ensure \`pnpm\` is available (for example via \`corepack enable\`, which automatically uses \`${packageManager}\` declared in \`package.json\`).
3. Install exact locked dependencies:
   \`\`\`bash
   pnpm install --frozen-lockfile
   \`\`\`
4. Build the React organizer UI and all Manifest V3 extension bundles:
   \`\`\`bash
   pnpm build
   \`\`\`
5. The built Firefox Add-on package contents are located at:
   \`\`\`
   apps/extension/dist-firefox/
   \`\`\`
   To generate the exact upload zip (manifest.json at archive root):
   \`\`\`bash
   pnpm package:firefox
   \`\`\`
   This outputs \`release/x-bookmark-organizer-v${version}-firefox-amo.zip\`.

## Notes on Build Artifacts

- \`apps/web/\` (React 19 + TypeScript + Tailwind CSS v4 + Vite 7) compiles into \`apps/web/dist/\` and is copied into \`apps/extension/dist-firefox/\` (\`app.html\`, \`assets/app.js\`, \`assets/app.css\`, bundled Inter/Vazirmatn fonts, and \`theme-init.js\`).
- \`apps/extension/src/\` (vanilla TypeScript + \`@xbm/shared\` Zod schemas) compiles with \`minify: false\` via \`apps/extension/build.mjs\` into \`background/service-worker.js\`, \`content/x-main-observer.js\`, \`content/x-isolated-relay.js\`, \`content/x-unbookmark-step.js\`, and \`popup/popup.js\`.
- Zero remote code is loaded or executed; \`content_security_policy.extension_pages\` enforces \`script-src 'self'\` and \`connect-src 'none'\`.
`;
}

function createSourceArchive(version) {
  const stagingDir = mkdtempSync(join(tmpdir(), 'xbm-firefox-source-'));
  try {
    for (const relFile of SOURCE_ROOT_FILES) {
      const absSrc = resolve(REPO_ROOT, relFile);
      if (existsSync(absSrc)) {
        cpSync(absSrc, resolve(stagingDir, relFile));
      }
    }

    for (const relDir of SOURCE_DIRS) {
      const absSrc = resolve(REPO_ROOT, relDir);
      cpSync(absSrc, resolve(stagingDir, relDir), {
        recursive: true,
        filter: shouldIncludeSourceEntry,
      });
    }

    writeFileSync(
      resolve(stagingDir, 'AMO_BUILD_INSTRUCTIONS.md'),
      buildSourceInstructions(version),
      'utf8',
    );

    const sourceFilesCount = collectFiles(stagingDir).length;
    const sourceZipName = `x-bookmark-organizer-v${version}-firefox-source.zip`;
    const sourceZipPath = resolve(RELEASE_DIR, sourceZipName);
    rmSync(sourceZipPath, { force: true });

    execFileSync('zip', ['-rq', '-X', sourceZipPath, '.'], {
      cwd: stagingDir,
      stdio: 'inherit',
    });

    return { sourceZipPath, sourceFilesCount };
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
  }
}

function main() {
  const { manifest, fileCount } = assertFirefoxBundleValid();
  const version = String(manifest.version);

  mkdirSync(RELEASE_DIR, { recursive: true });
  const addonZipName = `x-bookmark-organizer-v${version}-firefox-amo.zip`;
  const addonZipPath = resolve(RELEASE_DIR, addonZipName);
  rmSync(addonZipPath, { force: true });

  execFileSync('zip', ['-rq', '-X', addonZipPath, '.'], {
    cwd: FIREFOX_DIST_DIR,
    stdio: 'inherit',
  });

  const { sourceZipPath, sourceFilesCount } = createSourceArchive(version);

  const addonSizeKb = (statSync(addonZipPath).size / 1024).toFixed(1);
  const sourceSizeKb = (statSync(sourceZipPath).size / 1024).toFixed(1);

  console.log('\nFirefox Add-ons (AMO) packages ready:');
  console.log(`  Extension: ${relative(REPO_ROOT, addonZipPath)} (${addonSizeKb} KB, ${fileCount} files)`);
  console.log(`  Source:    ${relative(REPO_ROOT, sourceZipPath)} (${sourceSizeKb} KB, ${sourceFilesCount} files)`);
  console.log(`  Version:   ${version}`);
  console.log(`  Add-on ID: ${manifest.browser_specific_settings.gecko.id}`);
  console.log(
    `  Min Ver:   Firefox ${manifest.browser_specific_settings.gecko.strict_min_version} (Desktop), ${manifest.browser_specific_settings.gecko_android?.strict_min_version ?? 'n/a'} (Android)`,
  );
  console.log(
    `  Data Perm: ${JSON.stringify(manifest.browser_specific_settings.gecko.data_collection_permissions)}`,
  );
}

try {
  main();
} catch (err) {
  console.error(`\nFirefox AMO packaging failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
