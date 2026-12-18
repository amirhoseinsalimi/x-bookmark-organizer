#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeNextVersion,
  parseReleaseArgs,
  promoteUnreleasedChangelog,
} from './release-lib.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const VERSION_JSON_PATHS = [
  resolve(REPO_ROOT, 'apps/extension/package.json'),
  resolve(REPO_ROOT, 'apps/extension/manifest.json'),
  resolve(REPO_ROOT, 'apps/web/package.json'),
];
const CHANGELOG_PATH = resolve(REPO_ROOT, 'CHANGELOG.md');

function printHelp() {
  console.log(`Usage: pnpm release <patch|minor|major|X.Y.Z> [options]

Options:
  --dry-run                Preview version bump, changelog update, commit, and tag without writing files
  --no-verify              Skip pnpm typecheck, lint, build, and test before committing
  --no-commit              Update version files and changelog without creating a git commit or tag
  --no-tag                 Create the release commit without creating a git tag
  --allow-empty-changelog  Allow releasing when "## [Unreleased]" has no entries
  -h, --help               Show this help message

Examples:
  pnpm release patch
  pnpm release minor
  pnpm release 2.0.0 --dry-run
`);
}

function runCommand(cmd, args, options = {}) {
  return execFileSync(cmd, args, {
    cwd: REPO_ROOT,
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
  });
}

function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function writeJson(filePath, data) {
  writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function assertCleanWorkingTree() {
  const status = runCommand('git', ['status', '--porcelain'], { capture: true }).trim();
  if (status.length > 0) {
    throw new Error(
      'Working tree has uncommitted changes. Commit or stash them before running a release (or pass --no-commit / --dry-run).',
    );
  }
}

function assertTagDoesNotExist(tagName) {
  const existing = runCommand('git', ['tag', '-l', tagName], { capture: true }).trim();
  if (existing === tagName) {
    throw new Error(`Git tag "${tagName}" already exists.`);
  }
}

function main() {
  const parsed = parseReleaseArgs(process.argv.slice(2));
  if (parsed.help) {
    printHelp();
    return;
  }

  const { bump, flags } = parsed;

  if (!flags.dryRun && !flags.noCommit) {
    assertCleanWorkingTree();
  }

  const releaseDate = getTodayIsoDate();
  const extPkg = readJson(VERSION_JSON_PATHS[0]);
  const currentVersion = String(extPkg.version);
  const nextVersion = computeNextVersion(currentVersion, bump);
  const tagName = `v${nextVersion}`;

  if (!flags.dryRun && !flags.noCommit && !flags.noTag) {
    assertTagDoesNotExist(tagName);
  }

  const currentChangelog = readFileSync(CHANGELOG_PATH, 'utf8');
  const nextChangelog = promoteUnreleasedChangelog(currentChangelog, nextVersion, releaseDate, {
    allowEmpty: flags.allowEmptyChangelog,
  });

  const updatedJsonFiles = VERSION_JSON_PATHS.map((filePath) => ({
    path: filePath,
    data: { ...readJson(filePath), version: nextVersion },
  }));

  const commitMessage = `release: v${nextVersion}`;

  console.log('\nRelease plan:');
  console.log(`  - X Bookmark Organizer: ${currentVersion} -> ${nextVersion} (tag: ${tagName})`);
  console.log(`  - Release date: ${releaseDate}`);
  if (!flags.noCommit) {
    console.log(`  - Commit: ${commitMessage}`);
  }

  if (flags.dryRun) {
    console.log('\nDry run complete — no files were modified.');
    return;
  }

  const filesToStage = [];
  for (const file of updatedJsonFiles) {
    writeJson(file.path, file.data);
    filesToStage.push(file.path);
  }

  writeFileSync(CHANGELOG_PATH, nextChangelog, 'utf8');
  filesToStage.push(CHANGELOG_PATH);

  if (!flags.noVerify) {
    console.log('\nRunning verification suite (typecheck, lint, build, test)...');
    runCommand('pnpm', ['--config.verify-deps-before-run=false', 'typecheck']);
    runCommand('pnpm', ['--config.verify-deps-before-run=false', 'lint']);
    runCommand('pnpm', ['--config.verify-deps-before-run=false', 'build']);
    runCommand('pnpm', ['--config.verify-deps-before-run=false', 'test']);
  }

  if (!flags.noCommit) {
    runCommand('git', ['add', ...filesToStage]);
    runCommand('git', ['commit', '-m', commitMessage]);

    if (!flags.noTag) {
      runCommand('git', ['tag', '-a', tagName, '-m', `X Bookmark Organizer v${nextVersion}`]);
    }
  }

  console.log('\nRelease ready! Next steps:');
  if (!flags.noCommit) {
    console.log('  git push && git push --tags');
  }
  console.log('  pnpm build  # then reload apps/extension/dist in chrome://extensions');
}

try {
  main();
} catch (err) {
  console.error(`\nRelease failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
