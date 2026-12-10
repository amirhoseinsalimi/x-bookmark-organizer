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

const TARGETS = {
  web: {
    key: 'web',
    label: 'Web App',
    packageJsonPath: resolve(REPO_ROOT, 'apps/web/package.json'),
    changelogPath: resolve(REPO_ROOT, 'apps/web/CHANGELOG.md'),
    extraJsonPaths: [],
    tagPrefix: 'web-v',
  },
  ext: {
    key: 'ext',
    label: 'Browser Extension',
    packageJsonPath: resolve(REPO_ROOT, 'apps/extension/package.json'),
    changelogPath: resolve(REPO_ROOT, 'apps/extension/CHANGELOG.md'),
    extraJsonPaths: [resolve(REPO_ROOT, 'apps/extension/manifest.json')],
    tagPrefix: 'ext-v',
  },
};

function printHelp() {
  console.log(`Usage: pnpm release <web|ext|both> <patch|minor|major|X.Y.Z> [options]

Options:
  --dry-run                Preview version bumps, changelog updates, commit, and tags without writing files
  --no-verify              Skip pnpm typecheck, lint, build, and test before committing
  --no-commit              Update version files and changelogs without creating a git commit or tag
  --no-tag                 Create the release commit without creating git tag(s)
  --allow-empty-changelog  Allow releasing when "## [Unreleased]" has no entries
  -h, --help               Show this help message

Examples:
  pnpm release web patch
  pnpm release ext minor
  pnpm release both 1.1.0 --dry-run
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

  const { target, bump, flags } = parsed;
  const selectedTargets = target === 'both' ? [TARGETS.web, TARGETS.ext] : [TARGETS[target]];

  if (!flags.dryRun && !flags.noCommit) {
    assertCleanWorkingTree();
  }

  const releaseDate = getTodayIsoDate();

  // Preflight: compute versions, validate tags & changelogs before touching any files.
  const plans = selectedTargets.map((cfg) => {
    const pkg = readJson(cfg.packageJsonPath);
    const currentVersion = String(pkg.version);
    const nextVersion = computeNextVersion(currentVersion, bump);
    const tagName = `${cfg.tagPrefix}${nextVersion}`;

    if (!flags.dryRun && !flags.noCommit && !flags.noTag) {
      assertTagDoesNotExist(tagName);
    }

    const currentChangelog = readFileSync(cfg.changelogPath, 'utf8');
    const nextChangelog = promoteUnreleasedChangelog(currentChangelog, nextVersion, releaseDate, {
      allowEmpty: flags.allowEmptyChangelog,
    });

    const extraFiles = cfg.extraJsonPaths.map((p) => ({
      path: p,
      data: { ...readJson(p), version: nextVersion },
    }));

    return {
      cfg,
      currentVersion,
      nextVersion,
      tagName,
      nextPkg: { ...pkg, version: nextVersion },
      nextChangelog,
      extraFiles,
    };
  });

  const commitMessage =
    plans.length === 1
      ? `release(${plans[0].cfg.key}): v${plans[0].nextVersion}`
      : `release: web v${plans[0].nextVersion}, ext v${plans[1].nextVersion}`;

  console.log('\nRelease plan:');
  for (const plan of plans) {
    console.log(
      `  - ${plan.cfg.label}: ${plan.currentVersion} -> ${plan.nextVersion} (tag: ${plan.tagName})`,
    );
  }
  console.log(`  - Release date: ${releaseDate}`);
  if (!flags.noCommit) {
    console.log(`  - Commit: ${commitMessage}`);
  }

  if (flags.dryRun) {
    console.log('\nDry run complete — no files were modified.');
    return;
  }

  const filesToStage = [];
  for (const plan of plans) {
    writeJson(plan.cfg.packageJsonPath, plan.nextPkg);
    filesToStage.push(plan.cfg.packageJsonPath);

    for (const extra of plan.extraFiles) {
      writeJson(extra.path, extra.data);
      filesToStage.push(extra.path);
    }

    writeFileSync(plan.cfg.changelogPath, plan.nextChangelog, 'utf8');
    filesToStage.push(plan.cfg.changelogPath);
  }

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
      for (const plan of plans) {
        runCommand('git', [
          'tag',
          '-a',
          plan.tagName,
          '-m',
          `${plan.cfg.label} v${plan.nextVersion}`,
        ]);
      }
    }
  }

  console.log('\nRelease ready! Next steps:');
  if (!flags.noCommit) {
    console.log('  git push && git push --tags');
  }
  if (plans.some((p) => p.cfg.key === 'web')) {
    console.log('  docker compose up -d --build');
  }
  if (plans.some((p) => p.cfg.key === 'ext')) {
    console.log(
      '  docker build --target extension-export --output type=local,dest=./apps/extension/dist .  # then click Reload in chrome://extensions',
    );
  }
}

try {
  main();
} catch (err) {
  console.error(`\nRelease failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
