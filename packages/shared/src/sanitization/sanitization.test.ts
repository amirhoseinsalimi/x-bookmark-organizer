import { describe, expect, it } from 'vitest';
import {
  buildCanonicalProfileUrl,
  buildCanonicalTweetUrl,
  buildSafeExportFilename,
  sanitizeAltText,
  sanitizeExternalUrl,
  sanitizeXMediaUrl,
  stripDeceptiveUnicode,
  stripPrototypePollutionKeys,
} from '../index.ts';

describe('Unicode & Alt-Text Sanitization (NFR-SEC-003)', () => {
  it('strips Unicode Tags, Variation Selectors Supplement, BiDi overrides, and zero-width smuggling chars', () => {
    const tagPayload = String.fromCodePoint(0xe0041, 0xe0042, 0xe0043);
    const varSuppPayload = String.fromCodePoint(0xe0100, 0xe01ef);
    const bidiPayload = '\u202Eevil\u202C\u2066override\u2069';
    const zwPayload = '\u200B\u2060\uFEFF\u00AD';
    const input = `Hello ${tagPayload}${varSuppPayload}${bidiPayload}${zwPayload}World\nLine 2`;

    expect(stripDeceptiveUnicode(input)).toBe('Hello eviloverrideWorld\nLine 2');
  });

  it('preserves U+200C (ZWNJ) for Persian/Arabic scripts and U+200D (ZWJ) for compound emojis', () => {
    const persianWithZwnj = 'می\u200Cخواهم کتاب\u200Cها را مرتب کنم';
    const zwjEmoji = '👩\u200D💻';
    expect(stripDeceptiveUnicode(persianWithZwnj)).toBe(persianWithZwnj);
    expect(stripDeceptiveUnicode(zwjEmoji)).toBe(zwjEmoji);
  });

  it('bounds alt-text to 500 chars and strips deceptive Unicode', () => {
    const longAlt = `${'\u202E'}${'a'.repeat(650)}`;
    const sanitized = sanitizeAltText(longAlt);
    expect(sanitized).toBe('a'.repeat(500));
    expect(sanitizeAltText('   \u200B  ')).toBeUndefined();
  });
});

describe('URL, Media Host, Identifier & Filename Sanitization (NFR-SEC-002, FR-DSP-002, FR-STO-005)', () => {
  it('allows https/http external links and rejects dangerous or credentialed URLs', () => {
    expect(sanitizeExternalUrl('https://example.com/path?a=1')).toBe('https://example.com/path?a=1');
    expect(sanitizeExternalUrl('http://example.org')).toBe('http://example.org/');
    expect(sanitizeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeExternalUrl('blob:https://x.com/123')).toBeNull();
    expect(sanitizeExternalUrl('file:///etc/passwd')).toBeNull();
    expect(sanitizeExternalUrl('chrome://extensions')).toBeNull();
    expect(sanitizeExternalUrl('https://x.com@evil.com/phish')).toBeNull();
    expect(sanitizeExternalUrl('https://user:pass@example.com')).toBeNull();
  });

  it('restricts X media URLs strictly to https on exact X CDN hostnames', () => {
    expect(sanitizeXMediaUrl('https://pbs.twimg.com/media/123.jpg')).toBe(
      'https://pbs.twimg.com/media/123.jpg',
    );
    expect(sanitizeXMediaUrl('https://abs.twimg.com/emoji/v2/svg/1f600.svg')).toBe(
      'https://abs.twimg.com/emoji/v2/svg/1f600.svg',
    );
    expect(sanitizeXMediaUrl('https://video.twimg.com/ext_tw_video/1/vid.mp4')).toBe(
      'https://video.twimg.com/ext_tw_video/1/vid.mp4',
    );
    expect(sanitizeXMediaUrl('http://pbs.twimg.com/media/123.jpg')).toBeNull();
    expect(sanitizeXMediaUrl('https://pbs.twimg.com.evil.com/media/123.jpg')).toBeNull();
    expect(sanitizeXMediaUrl('https://evil.com/img.png')).toBeNull();
    expect(sanitizeXMediaUrl('https://user@pbs.twimg.com/media/123.jpg')).toBeNull();
  });

  it('builds canonical tweet URLs strictly validating tweetId and username', () => {
    expect(buildCanonicalTweetUrl('1900000000000000001', 'alice_dev')).toBe(
      'https://x.com/alice_dev/status/1900000000000000001',
    );
    expect(buildCanonicalTweetUrl('1900000000000000001', '../admin')).toBe(
      'https://x.com/i/web/status/1900000000000000001',
    );
    expect(buildCanonicalTweetUrl('1900000000000000001', 'way_too_long_handle_16')).toBe(
      'https://x.com/i/web/status/1900000000000000001',
    );
    expect(buildCanonicalTweetUrl('../123', 'alice_dev')).toBeNull();
    expect(buildCanonicalTweetUrl('not-numeric', 'alice_dev')).toBeNull();

    expect(buildCanonicalProfileUrl('alice_dev')).toBe('https://x.com/alice_dev');
    expect(buildCanonicalProfileUrl('../admin')).toBeNull();
    expect(buildCanonicalProfileUrl('way_too_long_handle_16')).toBeNull();
    expect(buildCanonicalProfileUrl('')).toBeNull();
  });

  it('sanitizes export filenames strictly to [A-Za-z0-9_]', () => {
    const dt = new Date(2026, 11, 8);
    expect(buildSafeExportFilename('alice_dev', dt)).toBe(
      'x-bookmarks-PRIVATE-alice_dev-2026-12-08.json',
    );
    expect(buildSafeExportFilename('../../etc/passwd', dt)).toBe(
      'x-bookmarks-PRIVATE-etcpasswd-2026-12-08.json',
    );
    expect(buildSafeExportFilename('!!!', dt)).toBe('x-bookmarks-PRIVATE-account-2026-12-08.json');
  });
});

describe('Prototype Pollution Stripping (IF-005)', () => {
  it('recursively strips __proto__, constructor, and prototype keys without polluting Object.prototype', () => {
    const malicious = JSON.parse(
      '{"safe": 1, "__proto__": {"polluted": true}, "nested": {"constructor": {"prototype": {"x": 1}}, "ok": "yes"}}',
    ) as unknown;

    const cleaned = stripPrototypePollutionKeys(malicious) as Record<string, unknown>;
    expect(cleaned['safe']).toBe(1);
    expect(Object.prototype.hasOwnProperty.call(cleaned, '__proto__')).toBe(false);
    expect((cleaned['nested'] as Record<string, unknown>)['ok']).toBe('yes');
    expect(Object.prototype.hasOwnProperty.call(cleaned['nested'], 'constructor')).toBe(false);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });
});
