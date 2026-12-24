import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXTENSION_APP_PATH, EXTENSION_ID, FIREFOX_ADDON_ID } from '@xbm/shared';

const REPO_ROOT = resolve(__dirname, '../..');
const SOURCE_MANIFEST_PATH = resolve(REPO_ROOT, 'apps/extension/manifest.json');
const BUILT_CHROME_MANIFEST_PATH = resolve(REPO_ROOT, 'apps/extension/dist/manifest.json');
const BUILT_CHROME_APP_HTML_PATH = resolve(REPO_ROOT, `apps/extension/dist/${EXTENSION_APP_PATH}`);
const BUILT_CHROME_STORE_MANIFEST_PATH = resolve(
  REPO_ROOT,
  'apps/extension/dist-chrome-store/manifest.json',
);
const BUILT_CHROME_STORE_APP_HTML_PATH = resolve(
  REPO_ROOT,
  `apps/extension/dist-chrome-store/${EXTENSION_APP_PATH}`,
);
const BUILT_EDGE_MANIFEST_PATH = resolve(REPO_ROOT, 'apps/extension/dist-edge/manifest.json');
const BUILT_EDGE_APP_HTML_PATH = resolve(REPO_ROOT, `apps/extension/dist-edge/${EXTENSION_APP_PATH}`);
const BUILT_FIREFOX_MANIFEST_PATH = resolve(REPO_ROOT, 'apps/extension/dist-firefox/manifest.json');
const BUILT_FIREFOX_APP_HTML_PATH = resolve(
  REPO_ROOT,
  `apps/extension/dist-firefox/${EXTENSION_APP_PATH}`,
);
const EXT_PACKAGE_PATH = resolve(REPO_ROOT, 'apps/extension/package.json');
const WEB_PACKAGE_PATH = resolve(REPO_ROOT, 'apps/web/package.json');
const GITIGNORE_PATH = resolve(REPO_ROOT, '.gitignore');
const SEMVER_REGEX = /^\d+\.\d+\.\d+$/;

interface ManifestShape {
  manifest_version: number;
  version?: string;
  key?: string;
  background?: { service_worker?: string; scripts?: string[]; type?: string };
  browser_specific_settings?: {
    gecko?: {
      id?: string;
      strict_min_version?: string;
      data_collection_permissions?: {
        required?: string[];
        optional?: string[];
      };
    };
    gecko_android?: { strict_min_version?: string };
  };
  permissions?: string[];
  host_permissions?: string[];
  commands?: Record<string, { suggested_key?: Record<string, string>; description?: string }>;
  omnibox?: { keyword?: string };
  content_scripts?: Array<{ matches?: string[]; js?: string[]; world?: string }>;
  externally_connectable?: unknown;
  content_security_policy?: { extension_pages?: string };
}

function deriveChromiumExtensionId(publicKeyBase64: string): string {
  const der = Buffer.from(publicKeyBase64, 'base64');
  const hex = createHash('sha256').update(der).digest('hex').slice(0, 32);
  return [...hex].map((ch) => String.fromCharCode(97 + Number.parseInt(ch, 16))).join('');
}

function parseCspDirectives(csp: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of csp.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const spaceIdx = trimmed.indexOf(' ');
    if (spaceIdx < 0) continue;
    map.set(trimmed.slice(0, spaceIdx), trimmed.slice(spaceIdx + 1).trim());
  }
  return map;
}

function assertSharedLeastPrivilegeManifest(manifest: ManifestShape): void {
  expect(manifest.manifest_version).toBe(3);

  // Minimal permissions only; strictly prohibit cookies/tabs/debugger/webRequestBlocking/history/activeTab
  const permissions = manifest.permissions ?? [];
  expect(permissions).toEqual(['storage', 'scripting']);
  for (const forbidden of ['cookies', 'tabs', 'debugger', 'webRequestBlocking', 'history', 'activeTab']) {
    expect(permissions).not.toContain(forbidden);
  }

  // Host permissions scoped strictly to https://x.com/*
  const hostPermissions = manifest.host_permissions ?? [];
  expect(hostPermissions).toEqual(['https://x.com/*']);
  expect(hostPermissions).not.toContain('<all_urls>');

  // Navigation ergonomics: keyboard command + omnibox keyword
  expect(manifest.commands?.['open-organizer']?.suggested_key?.default).toBe('Alt+Shift+B');
  expect(manifest.omnibox?.keyword).toBe('xbm');

  // Content scripts restricted strictly to /i/bookmarks* & /i/history* (never /messages* or /settings*)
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

  // No externally_connectable now that the organizer app lives inside the extension itself
  expect(manifest.externally_connectable).toBeUndefined();

  // Strict extension_pages CSP: script-src 'self', connect-src 'none', allowlisted X media hosts only
  const csp = manifest.content_security_policy?.extension_pages ?? '';
  const directives = parseCspDirectives(csp);
  expect(directives.get('default-src')).toBe("'none'");
  expect(directives.get('script-src')).toBe("'self'");
  expect(directives.get('font-src')).toBe("'self'");
  expect(directives.get('img-src')).toBe("'self' https://pbs.twimg.com https://abs.twimg.com");
  expect(directives.get('media-src')).toBe('https://video.twimg.com');
  expect(directives.get('connect-src')).toBe("'none'");
  expect(directives.get('object-src')).toBe("'none'");
  expect(directives.get('base-uri')).toBe("'none'");
  expect(csp).not.toContain('unsafe-eval');
  expect(directives.get('script-src')).not.toContain('unsafe-inline');
}

function assertChromiumManifest(manifest: ManifestShape): void {
  assertSharedLeastPrivilegeManifest(manifest);
  expect(typeof manifest.key).toBe('string');
  expect(deriveChromiumExtensionId(manifest.key ?? '')).toBe(EXTENSION_ID);
  expect(manifest.background?.service_worker).toBe('background/service-worker.js');
  expect(manifest.background?.type).toBe('module');
}

function assertEdgeManifest(manifest: ManifestShape): void {
  assertSharedLeastPrivilegeManifest(manifest);
  expect(manifest.key).toBeUndefined();
  expect(manifest.browser_specific_settings).toBeUndefined();
  expect(manifest.background?.service_worker).toBe('background/service-worker.js');
  expect(manifest.background?.type).toBe('module');
}

function assertFirefoxManifest(manifest: ManifestShape): void {
  assertSharedLeastPrivilegeManifest(manifest);
  expect(manifest.key).toBeUndefined();
  expect(manifest.background?.service_worker).toBeUndefined();
  expect(manifest.background?.scripts).toEqual(['background/service-worker.js']);
  expect(manifest.background?.type).toBe('module');
  expect(manifest.browser_specific_settings?.gecko?.id).toBe(FIREFOX_ADDON_ID);
  expect(manifest.browser_specific_settings?.gecko?.strict_min_version).toBe('140.0');
  expect(manifest.browser_specific_settings?.gecko?.data_collection_permissions?.required).toEqual([
    'none',
  ]);
  expect(manifest.browser_specific_settings?.gecko_android?.strict_min_version).toBe('142.0');
}

describe('MV3 Manifest & Consolidated Extension Security Audit (Chrome, Edge & Firefox)', () => {
  it('enforces least-privilege permissions, pinned ID, commands/omnibox, and strict CSP in source manifest.json', () => {
    const manifest = JSON.parse(readFileSync(SOURCE_MANIFEST_PATH, 'utf8')) as ManifestShape;
    assertChromiumManifest(manifest);
  });

  it('enforces identical least-privilege constraints and bundles app.html in Chromium dist/ when built', () => {
    if (!existsSync(BUILT_CHROME_MANIFEST_PATH)) {
      return;
    }
    const manifest = JSON.parse(readFileSync(BUILT_CHROME_MANIFEST_PATH, 'utf8')) as ManifestShape;
    assertChromiumManifest(manifest);
    expect(existsSync(BUILT_CHROME_APP_HTML_PATH)).toBe(true);
  });

  it('generates a store-ready Chrome Web Store MV3 manifest (without "key") and bundles app.html in dist-chrome-store/ when built', () => {
    if (!existsSync(BUILT_CHROME_STORE_MANIFEST_PATH)) {
      return;
    }
    const manifest = JSON.parse(readFileSync(BUILT_CHROME_STORE_MANIFEST_PATH, 'utf8')) as ManifestShape;
    assertEdgeManifest(manifest);
    expect(existsSync(BUILT_CHROME_STORE_APP_HTML_PATH)).toBe(true);
  });

  it('generates a store-ready Microsoft Edge MV3 manifest and bundles app.html in dist-edge/ when built', () => {
    if (!existsSync(BUILT_EDGE_MANIFEST_PATH)) {
      return;
    }
    const manifest = JSON.parse(readFileSync(BUILT_EDGE_MANIFEST_PATH, 'utf8')) as ManifestShape;
    assertEdgeManifest(manifest);
    expect(existsSync(BUILT_EDGE_APP_HTML_PATH)).toBe(true);
  });

  it('generates a valid AMO-ready Firefox 140+ MV3 manifest (desktop + Android 142+) and bundles app.html in dist-firefox/ when built', () => {
    if (!existsSync(BUILT_FIREFOX_MANIFEST_PATH)) {
      return;
    }
    const manifest = JSON.parse(readFileSync(BUILT_FIREFOX_MANIFEST_PATH, 'utf8')) as ManifestShape;
    assertFirefoxManifest(manifest);
    expect(existsSync(BUILT_FIREFOX_APP_HTML_PATH)).toBe(true);
  });

  it('keeps extension manifest.json, apps/extension/package.json, and apps/web/package.json versions in unified lockstep', () => {
    const manifest = JSON.parse(readFileSync(SOURCE_MANIFEST_PATH, 'utf8')) as ManifestShape;
    const extPkg = JSON.parse(readFileSync(EXT_PACKAGE_PATH, 'utf8')) as { version: string };
    const webPkg = JSON.parse(readFileSync(WEB_PACKAGE_PATH, 'utf8')) as { version: string };

    expect(extPkg.version).toMatch(SEMVER_REGEX);
    expect(webPkg.version).toMatch(SEMVER_REGEX);
    expect(manifest.version).toBe(extPkg.version);
    expect(webPkg.version).toBe(extPkg.version);

    if (existsSync(BUILT_CHROME_MANIFEST_PATH)) {
      const builtManifest = JSON.parse(readFileSync(BUILT_CHROME_MANIFEST_PATH, 'utf8')) as ManifestShape;
      expect(builtManifest.version).toBe(extPkg.version);
    }
    if (existsSync(BUILT_CHROME_STORE_MANIFEST_PATH)) {
      const builtStoreManifest = JSON.parse(
        readFileSync(BUILT_CHROME_STORE_MANIFEST_PATH, 'utf8'),
      ) as ManifestShape;
      expect(builtStoreManifest.version).toBe(extPkg.version);
    }
    if (existsSync(BUILT_EDGE_MANIFEST_PATH)) {
      const builtEdgeManifest = JSON.parse(
        readFileSync(BUILT_EDGE_MANIFEST_PATH, 'utf8'),
      ) as ManifestShape;
      expect(builtEdgeManifest.version).toBe(extPkg.version);
    }
    if (existsSync(BUILT_FIREFOX_MANIFEST_PATH)) {
      const builtFfManifest = JSON.parse(
        readFileSync(BUILT_FIREFOX_MANIFEST_PATH, 'utf8'),
      ) as ManifestShape;
      expect(builtFfManifest.version).toBe(extPkg.version);
    }
  });

  it('protects private bookmark exports and secrets in .gitignore', () => {
    const gitignore = readFileSync(GITIGNORE_PATH, 'utf8');
    expect(gitignore).toContain('*bookmarks*.json');
    expect(gitignore).toContain('*PRIVATE*.json');
    expect(gitignore).toContain('.env');
    expect(gitignore).toContain('*.key');
    expect(gitignore).toContain('*.pem');
    expect(gitignore).toContain('dist/');
    expect(gitignore).toContain('dist-chrome-store/');
    expect(gitignore).toContain('dist-edge/');
    expect(gitignore).toContain('dist-firefox/');
    expect(gitignore).toContain('release/');
  });
});
