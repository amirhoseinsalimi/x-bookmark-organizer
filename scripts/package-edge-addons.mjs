#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EDGE_DIST_DIR = resolve(REPO_ROOT, 'apps/extension/dist-edge');
const RELEASE_DIR = resolve(REPO_ROOT, 'release');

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

function assertEdgeBundleValid() {
  const manifestPath = resolve(EDGE_DIST_DIR, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error('Missing apps/extension/dist-edge/manifest.json. Run `pnpm build` first.');
  }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

  if (manifest.manifest_version !== 3) {
    throw new Error(`Expected manifest_version 3, got ${String(manifest.manifest_version)}`);
  }

  if (manifest.key !== undefined) {
    throw new Error(
      'Microsoft Edge Add-ons Store rejects packages containing a Chrome development "key" field. Remove "key" from dist-edge/manifest.json.',
    );
  }

  if (manifest.browser_specific_settings !== undefined) {
    throw new Error(
      'dist-edge/manifest.json should not contain Firefox-only "browser_specific_settings".',
    );
  }

  if (!manifest.background?.service_worker) {
    throw new Error('Microsoft Edge MV3 manifest must declare background.service_worker.');
  }

  if (
    !manifest.icons ||
    typeof manifest.icons !== 'object' ||
    Array.isArray(manifest.icons) ||
    !manifest.icons['128']
  ) {
    throw new Error(
      'Microsoft Edge MV3 manifest must declare "icons" as an object map including a "128" icon.',
    );
  }

  if (typeof manifest.name !== 'string' || manifest.name.length === 0 || manifest.name.length > 75) {
    throw new Error(`Manifest name must be 1-75 characters (got ${String(manifest.name?.length)}).`);
  }

  if (
    typeof manifest.description !== 'string' ||
    manifest.description.length === 0 ||
    manifest.description.length > 132
  ) {
    throw new Error(
      `Manifest description must be 1-132 characters (got ${String(manifest.description?.length)}).`,
    );
  }

  const requiredFiles = [
    'app.html',
    'content/x-unbookmark-step.js',
    manifest.background.service_worker,
    manifest.action?.default_popup,
    ...Object.values(manifest.icons),
    ...(manifest.content_scripts ?? []).flatMap((cs) => cs.js ?? []),
  ].filter(Boolean);

  for (const relPath of requiredFiles) {
    const absPath = resolve(EDGE_DIST_DIR, relPath);
    if (!existsSync(absPath)) {
      throw new Error(`Manifest or extension code references missing file: ${relPath}`);
    }
  }

  const allFiles = collectFiles(EDGE_DIST_DIR);
  for (const file of allFiles) {
    const rel = relative(EDGE_DIST_DIR, file);
    if (rel.endsWith('.map') || rel.endsWith('.DS_Store') || rel.endsWith('Thumbs.db')) {
      throw new Error(`Unexpected non-store artifact in bundle: ${rel}`);
    }
  }

  return { manifest, fileCount: allFiles.length };
}

function main() {
  const { manifest, fileCount } = assertEdgeBundleValid();
  const version = String(manifest.version);

  mkdirSync(RELEASE_DIR, { recursive: true });
  const zipName = `x-bookmark-organizer-v${version}-edge-addons.zip`;
  const zipPath = resolve(RELEASE_DIR, zipName);
  rmSync(zipPath, { force: true });

  execFileSync('zip', ['-rq', '-X', zipPath, '.'], {
    cwd: EDGE_DIST_DIR,
    stdio: 'inherit',
  });

  const zipSizeKb = (statSync(zipPath).size / 1024).toFixed(1);
  console.log('\nMicrosoft Edge Add-ons package ready:');
  console.log(`  File:    ${relative(REPO_ROOT, zipPath)}`);
  console.log(`  Version: ${version}`);
  console.log(`  Files:   ${fileCount} (manifest.json at archive root, MV3, no "key" field)`);
  console.log(`  Size:    ${zipSizeKb} KB`);
}

try {
  main();
} catch (err) {
  console.error(
    `\nMicrosoft Edge packaging failed: ${err instanceof Error ? err.message : String(err)}`,
  );
  process.exit(1);
}
