import {
  ACCOUNT_ID_REGEX,
  ALLOWED_X_MEDIA_HOST_SET,
  MAX_URL_LENGTH,
  TWEET_ID_REGEX,
  X_USERNAME_REGEX,
} from '../constants.ts';
import { stripDeceptiveUnicode } from './unicode.ts';

interface ParsedStandardUrl {
  protocol: string;
  hostname: string;
  port: string;
  username: string;
  password: string;
  href: string;
}

type StandardUrlConstructor = new (input: string) => ParsedStandardUrl;

function parseStandardUrl(input: string): ParsedStandardUrl | null {
  const UrlCtor = (globalThis as { URL?: StandardUrlConstructor }).URL;
  if (typeof UrlCtor !== 'function') {
    return null;
  }
  try {
    return new UrlCtor(input);
  } catch {
    return null;
  }
}

export function isValidTweetId(value: string): boolean {
  return TWEET_ID_REGEX.test(value);
}

export function isValidAccountId(value: string): boolean {
  return ACCOUNT_ID_REGEX.test(value);
}

export function isValidXUsername(value: string): boolean {
  return X_USERNAME_REGEX.test(value);
}

/**
 * Validates external clickable links (NFR-SEC-002):
 * - https: or http: only
 * - rejects embedded credentials (username/password)
 * - enforces <= MAX_URL_LENGTH
 */
export function sanitizeExternalUrl(raw: string): string | null {
  const cleaned = stripDeceptiveUnicode(raw).trim();
  if (cleaned.length === 0 || cleaned.length > MAX_URL_LENGTH) {
    return null;
  }
  const parsed = parseStandardUrl(cleaned);
  if (!parsed) {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return null;
  }
  if (parsed.href.length > MAX_URL_LENGTH) {
    return null;
  }
  return parsed.href;
}

/**
 * Validates remote X media URLs (NFR-SEC-002, FR-DSP-004):
 * - https: ONLY
 * - exact hostname in ALLOWED_X_MEDIA_HOST_SET (pbs.twimg.com, abs.twimg.com, video.twimg.com)
 * - rejects embedded credentials
 */
export function sanitizeXMediaUrl(raw: string): string | null {
  const cleaned = stripDeceptiveUnicode(raw).trim();
  if (cleaned.length === 0 || cleaned.length > MAX_URL_LENGTH) {
    return null;
  }
  const parsed = parseStandardUrl(cleaned);
  if (!parsed) {
    return null;
  }
  if (parsed.protocol !== 'https:') {
    return null;
  }
  if (parsed.port !== '') {
    return null;
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return null;
  }
  if (!ALLOWED_X_MEDIA_HOST_SET.has(parsed.hostname.toLowerCase())) {
    return null;
  }
  if (parsed.href.length > MAX_URL_LENGTH) {
    return null;
  }
  return parsed.href;
}

/**
 * Builds a verified canonical X tweet URL (FR-DSP-002, NFR-SEC-002).
 * Returns null if tweetId is invalid; falls back to /i/web/status/<tweetId> if username is invalid.
 */
export function buildCanonicalTweetUrl(tweetId: string, username?: string | null): string | null {
  if (!isValidTweetId(tweetId)) {
    return null;
  }
  if (typeof username === 'string' && isValidXUsername(username)) {
    return `https://x.com/${username}/status/${tweetId}`;
  }
  return `https://x.com/i/web/status/${tweetId}`;
}

/**
 * Builds a verified canonical X user profile URL (NFR-SEC-002).
 * Returns null if username is missing or invalid.
 */
export function buildCanonicalProfileUrl(username?: string | null): string | null {
  if (typeof username === 'string' && isValidXUsername(username)) {
    return `https://x.com/${username}`;
  }
  return null;
}

/**
 * Sanitizes username strictly to [A-Za-z0-9_] (fallback 'account') for private JSON exports (FR-STO-005).
 */
export function buildSafeExportFilename(username: string | null | undefined, date: Date): string {
  const sanitized = typeof username === 'string' ? username.replace(/[^A-Za-z0-9_]/g, '') : '';
  const safeHandle = sanitized.length > 0 ? sanitized.slice(0, 15) : 'account';
  const yyyy = String(date.getFullYear()).padStart(4, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `x-bookmarks-PRIVATE-${safeHandle}-${yyyy}-${mm}-${dd}.json`;
}
