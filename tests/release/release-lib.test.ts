import { describe, expect, it } from 'vitest';
import {
  compareSemver,
  computeNextVersion,
  parseReleaseArgs,
  parseSemver,
  promoteUnreleasedChangelog,
} from '../../scripts/release-lib.mjs';

describe('release-lib SemVer & changelog helpers', () => {
  it('parses and compares strict MAJOR.MINOR.PATCH versions', () => {
    expect(parseSemver('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3 });
    expect(compareSemver('1.0.0', '1.0.1')).toBe(-1);
    expect(compareSemver('1.2.0', '1.2.0')).toBe(0);
    expect(compareSemver('2.0.0', '1.9.9')).toBe(1);
    expect(() => parseSemver('1.0.0-alpha.1')).toThrow(/Invalid SemVer/);
    expect(() => parseSemver('v1.0.0')).toThrow(/Invalid SemVer/);
  });

  it('computes patch, minor, major, and explicit version bumps safely', () => {
    expect(computeNextVersion('1.0.0', 'patch')).toBe('1.0.1');
    expect(computeNextVersion('1.2.5', 'minor')).toBe('1.3.0');
    expect(computeNextVersion('1.2.5', 'major')).toBe('2.0.0');
    expect(computeNextVersion('1.0.0', '1.4.2')).toBe('1.4.2');
    expect(() => computeNextVersion('1.2.0', '1.2.0')).toThrow(/strictly greater/);
    expect(() => computeNextVersion('1.2.0', '1.1.9')).toThrow(/strictly greater/);
  });

  it('promotes [Unreleased] entries into a dated release section while preserving history', () => {
    const initial = [
      '# Changelog',
      '',
      '## [Unreleased]',
      '',
      '### Added',
      '- Searchable tag picker.',
      '',
      '## [1.0.0] - 2026-12-10',
      '',
      '### Added',
      '- Initial release.',
      '',
    ].join('\n');

    const promoted = promoteUnreleasedChangelog(initial, '1.1.0', '2026-12-15');
    expect(promoted).toBe(
      [
        '# Changelog',
        '',
        '## [Unreleased]',
        '',
        '## [1.1.0] - 2026-12-15',
        '',
        '### Added',
        '- Searchable tag picker.',
        '',
        '## [1.0.0] - 2026-12-10',
        '',
        '### Added',
        '- Initial release.',
        '',
      ].join('\n'),
    );
  });

  it('rejects empty [Unreleased] sections unless allowEmpty is enabled', () => {
    const emptyUnreleased = '# Changelog\n\n## [Unreleased]\n\n## [1.0.0] - 2026-12-10\n\n- Init\n';
    expect(() => promoteUnreleasedChangelog(emptyUnreleased, '1.0.1', '2026-12-12')).toThrow(
      /No entries found/,
    );
    const forced = promoteUnreleasedChangelog(emptyUnreleased, '1.0.1', '2026-12-12', {
      allowEmpty: true,
    });
    expect(forced).toContain('## [1.0.1] - 2026-12-12');
    expect(forced).toContain('Maintenance release.');
  });

  it('parses CLI arguments and rejects invalid targets or unknown flags', () => {
    expect(parseReleaseArgs(['web', 'patch', '--dry-run', '--no-verify'])).toEqual({
      help: false,
      target: 'web',
      bump: 'patch',
      flags: {
        dryRun: true,
        noVerify: true,
        noCommit: false,
        noTag: false,
        allowEmptyChangelog: false,
        help: false,
      },
    });
    expect(parseReleaseArgs(['--help']).help).toBe(true);
    expect(() => parseReleaseArgs(['server', 'patch'])).toThrow(/Invalid target/);
    expect(() => parseReleaseArgs(['web', 'patch', '--bogus'])).toThrow(/Unknown flag/);
  });
});
