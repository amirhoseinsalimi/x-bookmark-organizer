export const SEMVER_REGEX = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/**
 * Parse a strict MAJOR.MINOR.PATCH version string (compatible with both SemVer and Chrome MV3).
 * @param {string} version
 * @returns {{ major: number; minor: number; patch: number }}
 */
export function parseSemver(version) {
  const match = SEMVER_REGEX.exec(version.trim());
  if (!match) {
    throw new Error(
      `Invalid SemVer version "${version}". Expected MAJOR.MINOR.PATCH (e.g. 1.2.3).`,
    );
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

/**
 * Compare two strict SemVer strings. Returns -1, 0, or 1.
 * @param {string} a
 * @param {string} b
 * @returns {-1 | 0 | 1}
 */
export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  return 0;
}

/**
 * Compute the next version from a bump kind ("patch" | "minor" | "major") or explicit "X.Y.Z".
 * @param {string} currentVersion
 * @param {string} bumpOrExplicit
 * @returns {string}
 */
export function computeNextVersion(currentVersion, bumpOrExplicit) {
  const cur = parseSemver(currentVersion);
  if (bumpOrExplicit === 'patch') {
    return `${cur.major}.${cur.minor}.${cur.patch + 1}`;
  }
  if (bumpOrExplicit === 'minor') {
    return `${cur.major}.${cur.minor + 1}.0`;
  }
  if (bumpOrExplicit === 'major') {
    return `${cur.major + 1}.0.0`;
  }
  const explicit = bumpOrExplicit.trim();
  parseSemver(explicit);
  if (compareSemver(explicit, currentVersion) <= 0) {
    throw new Error(
      `Target version "${explicit}" must be strictly greater than current version "${currentVersion}".`,
    );
  }
  return explicit;
}

/**
 * Promote entries under `## [Unreleased]` into a dated release heading `## [X.Y.Z] - YYYY-MM-DD`,
 * leaving a fresh `## [Unreleased]` section at the top.
 *
 * @param {string} markdown
 * @param {string} nextVersion
 * @param {string} releaseDate - ISO date string YYYY-MM-DD
 * @param {{ allowEmpty?: boolean }} [options]
 * @returns {string}
 */
export function promoteUnreleasedChangelog(markdown, nextVersion, releaseDate, options = {}) {
  parseSemver(nextVersion);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) {
    throw new Error(`Invalid releaseDate "${releaseDate}". Expected YYYY-MM-DD.`);
  }

  const normalized = markdown.replace(/\r\n/g, '\n');
  const unreleasedHeading = /^## \[Unreleased\]\s*$/m;
  const match = unreleasedHeading.exec(normalized);
  if (!match || match.index === undefined) {
    throw new Error('Changelog is missing a "## [Unreleased]" heading.');
  }

  const afterHeadingIdx = match.index + match[0].length;
  const rest = normalized.slice(afterHeadingIdx);
  const nextSectionMatch = /\n## \[/.exec(rest);
  const unreleasedBodyRaw =
    nextSectionMatch && nextSectionMatch.index !== undefined
      ? rest.slice(0, nextSectionMatch.index)
      : rest;
  const remainder =
    nextSectionMatch && nextSectionMatch.index !== undefined
      ? rest.slice(nextSectionMatch.index + 1)
      : '';

  const unreleasedBody = unreleasedBodyRaw.trim();
  if (!unreleasedBody && !options.allowEmpty) {
    throw new Error(
      `No entries found under "## [Unreleased]" for v${nextVersion}. Add changelog notes first (or pass --allow-empty-changelog).`,
    );
  }

  const prefix = normalized.slice(0, match.index);
  const sectionBody = unreleasedBody || '### Changed\n- Maintenance release.';
  const trailing = remainder.trimStart();

  return (
    `${prefix}## [Unreleased]\n\n` +
    `## [${nextVersion}] - ${releaseDate}\n\n` +
    `${sectionBody}\n` +
    (trailing ? `\n${trailing}` : '')
  );
}

/**
 * Parse CLI arguments for `scripts/release.mjs`.
 * @param {string[]} argv
 */
export function parseReleaseArgs(argv) {
  const flags = {
    dryRun: false,
    noVerify: false,
    noCommit: false,
    noTag: false,
    allowEmptyChangelog: false,
    help: false,
  };
  const positional = [];

  for (const arg of argv) {
    if (arg === '--dry-run') flags.dryRun = true;
    else if (arg === '--no-verify') flags.noVerify = true;
    else if (arg === '--no-commit') flags.noCommit = true;
    else if (arg === '--no-tag') flags.noTag = true;
    else if (arg === '--allow-empty-changelog') flags.allowEmptyChangelog = true;
    else if (arg === '-h' || arg === '--help') flags.help = true;
    else if (arg.startsWith('-')) {
      throw new Error(`Unknown flag "${arg}".`);
    } else {
      positional.push(arg);
    }
  }

  if (flags.help) {
    return { help: true, target: null, bump: null, flags };
  }

  if (positional.length !== 2) {
    throw new Error('Expected <target> <bump>. Example: pnpm release web patch');
  }

  const [target, bump] = positional;
  if (target !== 'web' && target !== 'ext' && target !== 'both') {
    throw new Error(`Invalid target "${target}". Expected "web", "ext", or "both".`);
  }

  return { help: false, target, bump, flags };
}
