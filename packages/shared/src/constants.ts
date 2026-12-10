/**
 * Shared system-wide constants derived from SRS v1.0.1 and ADR-0001..ADR-0006.
 * Pure TypeScript only (zero DOM, React, or Chrome imports per NFR-REL-003).
 */

export const LOOPBACK_HOST = '127.0.0.1' as const;
export const LOOPBACK_PORT = 6101 as const;
export const SPA_ORIGIN = `http://${LOOPBACK_HOST}:${LOOPBACK_PORT}` as const;

/**
 * Deterministic unpacked Chromium extension ID derived from the public RSA-2048
 * key pinned in apps/extension/manifest.json (ADR-0003).
 */
export const EXTENSION_ID = 'lmoojdjjgcampembkljnemnenejfonbe' as const;

export const SCHEMA_VERSION = 1 as const;
export const THEME_MIRROR_STORAGE_KEY = 'xbm.theme' as const;
export const PAIRING_TOKEN_SESSION_KEY = 'xbm.pairingToken' as const;

// Limits & safety bounds
export const MAX_REMOTE_REMOVAL_WAVE = 25 as const;
export const PROPOSAL_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const MAX_PAIRING_AUTH_FAILURES = 5 as const;

export const QUICK_SYNC_OVERLAP_THRESHOLD = 20 as const;
export const SUSPECTED_CEILING_MIN = 750 as const;
export const SUSPECTED_CEILING_MAX = 850 as const;

export const SCROLL_DELAY_MIN_MS = 1500 as const;
export const SCROLL_DELAY_MAX_MS = 3000 as const;
export const UNBOOKMARK_DELAY_MIN_MS = 2000 as const;
export const UNBOOKMARK_DELAY_MAX_MS = 4000 as const;

export const BACKUP_STALE_DAYS = 14 as const;

// JSON import DoS bounds (IF-005)
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_IMPORT_BOOKMARKS = 25_000 as const;
export const MAX_IMPORT_TAGS = 500 as const;
export const MAX_TWEET_TEXT_LENGTH = 30_000 as const;
export const MAX_URL_LENGTH = 2_048 as const;
export const MAX_ALT_TEXT_LENGTH = 500 as const;
export const MAX_TAG_NAME_LENGTH = 40 as const;
export const MAX_PROPOSAL_PREVIEWS = 5 as const;

// Allowed X CDN media hostnames (NFR-SEC-002, NFR-SEC-004)
export const ALLOWED_X_MEDIA_HOSTS = [
  'pbs.twimg.com',
  'abs.twimg.com',
  'video.twimg.com',
] as const;

export const ALLOWED_X_MEDIA_HOST_SET: ReadonlySet<string> = new Set(ALLOWED_X_MEDIA_HOSTS);

// Strict identifier validation patterns (NFR-SEC-002)
export const TWEET_ID_REGEX = /^[0-9]{1,20}$/;
export const ACCOUNT_ID_REGEX = /^[0-9]{1,20}$/;
export const X_USERNAME_REGEX = /^[A-Za-z0-9_]{1,15}$/;
