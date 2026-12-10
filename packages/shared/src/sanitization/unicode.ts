import { MAX_ALT_TEXT_LENGTH } from '../constants.ts';

/**
 * Strips invisible/deceptive Unicode smuggling and BiDi override characters
 * while explicitly preserving U+200C (ZWNJ) and U+200D (ZWJ) for Persian/Arabic/Indic
 * scripts and compound emojis (NFR-SEC-003).
 */
const DECEPTIVE_UNICODE_REGEX =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u200B\u202A-\u202E\u2060\u2066-\u2069\uFEFF]|\uDB40[\uDC00-\uDDFF]/g;

export function stripDeceptiveUnicode(input: string): string {
  return input.replace(DECEPTIVE_UNICODE_REGEX, '');
}

export function sanitizeBoundedText(input: string, maxLength: number): string {
  const cleaned = stripDeceptiveUnicode(input);
  if (cleaned.length <= maxLength) {
    return cleaned;
  }
  return cleaned.slice(0, maxLength);
}

export function sanitizeAltText(input: string | undefined | null): string | undefined {
  if (typeof input !== 'string') {
    return undefined;
  }
  const cleaned = stripDeceptiveUnicode(input).trim();
  if (cleaned.length === 0) {
    return undefined;
  }
  return cleaned.length <= MAX_ALT_TEXT_LENGTH ? cleaned : cleaned.slice(0, MAX_ALT_TEXT_LENGTH);
}
