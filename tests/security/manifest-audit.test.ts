import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXTENSION_ID, SPA_ORIGIN } from '@xbm/shared';

const REPO_ROOT = resolve(__dirname, '../..');
const SOURCE_MANIFEST_PATH = resolve(REPO_ROOT, 'apps/extension/manifest.json');
const BUILT_MANIFEST_PATH = resolve(REPO_ROOT, 'apps/extension/dist/manifest.json');
const EXT_PACKAGE_PATH = resolve(REPO_ROOT, 'apps/extension/package.json');
const WEB_PACKAGE_PATH = resolve(REPO_ROOT, 'apps/web/package.json');
const GITIGNORE_PATH = resolve(REPO_ROOT, '.gitignore');
const SEMVER_REGEX = /^\d+\.\d+\.\d+$/;

interface ManifestShape {
  manifest_version: number;
  version?: string;
  key?: string;
  permissions?: string[];
  host_permissions?: string[];
  content_scripts?: Array<{ matches?: string[]; js?: string[]; world?: string }>;
  externally_connectable?: { ids?: string[]; matches?: string[] };
  content_security_policy?: { extension_pages?: string };
}

function deriveChromiumExtensionId(publicKeyBase64: string): string {
  const der = Buffer.from(publicKeyBase64, 'base64');
  const hex = createHash('sha256').update(der).digest('hex').slice(0, 32);
  return [...hex].map((ch) => String.fromCharCode(97 + Number.parseInt(ch, 16))).join('');
}

function assertLeastPrivilegeManifest(manifest: ManifestShape): void {
  expect(manifest.manifest_version).toBe(3);

  // Deterministic pinned public key -> matches shared EXTENSION_ID (ADR-0003)
  expect(typeof manifest.key).toBe('string');
  expect(deriveChromiumExtensionId(manifest.key ?? '')).toBe(EXTENSION_ID);

  // Minimal permissions only; strictly prohibit cookies/tabs/debugger/webRequestBlocking/history (IF-003)
  const permissions = manifest.permissions ?? [];
  expect(permissions).toEqual(['storage', 'scripting']);
  for (const forbidden of ['cookies', 'tabs', 'debugger', 'webRequestBlocking', 'history', 'activeTab']) {
    expect(permissions).not.toContain(forbidden);
  }

  // Host permissions scoped strictly to https://x.com/* (IF-003)
  const hostPermissions = manifest.host_permissions ?? [];
  expect(hostPermissions).toEqual(['https://x.com/*']);
  expect(hostPermissions).not.toContain('<all_urls>');

  // Content scripts restricted strictly to /i/bookmarks* & /i/history* (never /messages* or /settings*) (IF-003, DEC-031)
  const scripts = manifest.content_scripts ?? [];
  expect(scripts.length).toBe(2);
  for (const cs of scripts) {
    expect(cs.matches).toEqual([
      'https://x.com/i/bookmarks',
      'https://x.com/i/bookmarks/*',
      'https://x.com/i/history',
      'https://x.com/i/history/*',
    ]);
  }
  expect(scripts.map((s) => s.world).sort()).toEqual(['ISOLATED', 'MAIN']);

  // externally_connectable pinned to exact loopback origin & zero third-party extension IDs (IF-002)
  expect(manifest.externally_connectable?.ids).toEqual([]);
  expect(manifest.externally_connectable?.matches).toEqual([`${SPA_ORIGIN}/*`]);

  // Strict extension_pages CSP (NFR-SEC-004)
  const csp = manifest.content_security_policy?.extension_pages ?? '';
  expect(csp).toContain("default-src 'none'");
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("style-src 'self'");
  expect(csp).toContain("connect-src 'none'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).not.toContain('unsafe-inline');
  expect(csp).not.toContain('unsafe-eval');
}

describe('MV3 Manifest & Repository Privacy Audit (IF-002, IF-003, NFR-SEC-004, NFR-SEC-007, NFR-SEC-008)', () => {
  it('enforces least-privilege permissions, pinned ID, and strict CSP in source manifest.json', () => {
    const manifest = JSON.parse(readFileSync(SOURCE_MANIFEST_PATH, 'utf8')) as ManifestShape;
    assertLeastPrivilegeManifest(manifest);
  });

  it('enforces identical least-privilege constraints in built dist/manifest.json when built', () => {
    if (!existsSync(BUILT_MANIFEST_PATH)) {
      return;
    }
    const manifest = JSON.parse(readFileSync(BUILT_MANIFEST_PATH, 'utf8')) as ManifestShape;
    assertLeastPrivilegeManifest(manifest);
  });

  it('keeps extension manifest.json version in lockstep with apps/extension/package.json and valid SemVer for both packages', () => {
    const manifest = JSON.parse(readFileSync(SOURCE_MANIFEST_PATH, 'utf8')) as ManifestShape;
    const extPkg = JSON.parse(readFileSync(EXT_PACKAGE_PATH, 'utf8')) as { version: string };
    const webPkg = JSON.parse(readFileSync(WEB_PACKAGE_PATH, 'utf8')) as { version: string };

    expect(extPkg.version).toMatch(SEMVER_REGEX);
    expect(webPkg.version).toMatch(SEMVER_REGEX);
    expect(manifest.version).toBe(extPkg.version);

    if (existsSync(BUILT_MANIFEST_PATH)) {
      const builtManifest = JSON.parse(readFileSync(BUILT_MANIFEST_PATH, 'utf8')) as ManifestShape;
      expect(builtManifest.version).toBe(extPkg.version);
    }
  });

  it('protects private bookmark exports and secrets in .gitignore (NFR-SEC-008)', () => {
    const gitignore = readFileSync(GITIGNORE_PATH, 'utf8');
    expect(gitignore).toContain('*bookmarks*.json');
    expect(gitignore).toContain('*PRIVATE*.json');
    expect(gitignore).toContain('.env');
    expect(gitignore).toContain('*.key');
    expect(gitignore).toContain('*.pem');
    expect(gitignore).toContain('dist/');
  });
});
