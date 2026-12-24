import type { BookmarkRecord } from '../types/entities.ts';

/**
 * Tokenizes a local search query (FR-SRC-002, FR-SRC-003, DEC-013):
 * - Case-insensitive
 * - Double-quoted "exact phrase" tokens preserved as contiguous phrases
 * - Empty quotes "" and whitespace-only queries ignored
 * - Unclosed quotes fall back gracefully to literal word splitting
 */
export function tokenizeSearchQuery(rawQuery: string): string[] {
  const trimmed = rawQuery.trim().toLowerCase();
  if (trimmed.length === 0) {
    return [];
  }

  const tokens: string[] = [];
  let i = 0;

  while (i < trimmed.length) {
    while (i < trimmed.length && /\s/.test(trimmed[i] ?? '')) {
      i += 1;
    }
    if (i >= trimmed.length) {
      break;
    }

    if (trimmed[i] === '"') {
      const closeIndex = trimmed.indexOf('"', i + 1);
      if (closeIndex !== -1) {
        const phrase = trimmed.slice(i + 1, closeIndex).trim();
        if (phrase.length > 0) {
          tokens.push(phrase);
        }
        i = closeIndex + 1;
        continue;
      }
      // Unclosed quote: fall back gracefully to literal words after the opening quote.
      const remainder = trimmed.slice(i + 1).trim();
      if (remainder.length > 0) {
        for (const word of remainder.split(/\s+/)) {
          if (word.length > 0) {
            tokens.push(word);
          }
        }
      }
      break;
    }

    let end = i;
    while (end < trimmed.length && !/\s/.test(trimmed[end] ?? '') && trimmed[end] !== '"') {
      end += 1;
    }
    const word = trimmed.slice(i, end);
    if (word.length > 0) {
      tokens.push(word);
    }
    i = end;
  }

  return tokens;
}

/**
 * Precomputes a normalized lowercase search blob covering all searchable fields (FR-SRC-002):
 * tweet text, quoted tweet text, author display name, @username, link URLs, and tag names.
 */
export function buildSearchBlob(bookmark: BookmarkRecord, tagNames: readonly string[]): string {
  const parts: string[] = [
    bookmark.text,
    bookmark.authorDisplayName,
    bookmark.authorUsername,
    bookmark.authorUsername ? `@${bookmark.authorUsername}` : '',
  ];

  if (bookmark.article) {
    parts.push(bookmark.article.title);
    if (bookmark.article.previewText) {
      parts.push(bookmark.article.previewText);
    }
  }

  if (bookmark.quotedTweet) {
    parts.push(
      bookmark.quotedTweet.text,
      bookmark.quotedTweet.authorDisplayName,
      bookmark.quotedTweet.authorUsername,
    );
    if (bookmark.quotedTweet.article) {
      parts.push(bookmark.quotedTweet.article.title);
      if (bookmark.quotedTweet.article.previewText) {
        parts.push(bookmark.quotedTweet.article.previewText);
      }
    }
  }

  for (const link of bookmark.links) {
    parts.push(link.expandedUrl, link.displayUrl);
  }

  for (const tag of tagNames) {
    parts.push(tag);
  }

  return parts.join('\n').toLowerCase();
}

export function matchesSearchTokens(searchBlob: string, tokens: readonly string[]): boolean {
  if (tokens.length === 0) {
    return true;
  }
  for (const token of tokens) {
    if (!searchBlob.includes(token)) {
      return false;
    }
  }
  return true;
}
