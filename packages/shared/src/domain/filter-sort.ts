import type { BookmarkViewItem } from '../types/entities.ts';
import { matchesSearchTokens, tokenizeSearchQuery } from './search.ts';

export type DateFilterTarget = 'tweet' | 'bookmark';
export type TagMatchMode = 'all' | 'any';
export type StatusFilterOption = 'all' | 'Active' | 'Unavailable' | 'Staged';
export type SortOption = 'bookmark_order' | 'tweet_newest' | 'tweet_oldest' | 'author_az';

export interface FilterCriteria {
  searchQuery: string;
  authorDisplayName: string;
  authorUsername: string;
  dateTarget: DateFilterTarget;
  /** YYYY-MM-DD local calendar day (inclusive start 00:00:00.000) */
  dateFrom: string | null;
  /** YYYY-MM-DD local calendar day (inclusive end 23:59:59.999) */
  dateTo: string | null;
  hasImages: boolean;
  hasVideos: boolean;
  hasLinks: boolean;
  tagIds: string[];
  tagMatchMode: TagMatchMode;
  untaggedOnly: boolean;
  statusFilter: StatusFilterOption;
  sortBy: SortOption;
}

export const DEFAULT_FILTER_CRITERIA: FilterCriteria = {
  searchQuery: '',
  authorDisplayName: '',
  authorUsername: '',
  dateTarget: 'tweet',
  dateFrom: null,
  dateTo: null,
  hasImages: false,
  hasVideos: false,
  hasLinks: false,
  tagIds: [],
  tagMatchMode: 'all',
  untaggedOnly: false,
  statusFilter: 'all',
  sortBy: 'bookmark_order',
};

const ISO_DATE_DAY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseLocalDayBoundary(isoDay: string, endOfDay: boolean): number | null {
  const match = ISO_DATE_DAY_REGEX.exec(isoDay);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dt = endOfDay
    ? new Date(year, month, day, 23, 59, 59, 999)
    : new Date(year, month, day, 0, 0, 0, 0);
  const ms = dt.getTime();
  return Number.isNaN(ms) ? null : ms;
}

export function validateDateRange(
  dateFrom: string | null,
  dateTo: string | null,
): { valid: boolean; error?: string } {
  const fromMs = dateFrom ? parseLocalDayBoundary(dateFrom, false) : null;
  const toMs = dateTo ? parseLocalDayBoundary(dateTo, true) : null;
  if ((dateFrom && fromMs === null) || (dateTo && toMs === null)) {
    return { valid: false, error: 'Enter valid calendar dates (YYYY-MM-DD).' };
  }
  if (fromMs !== null && toMs !== null && fromMs > toMs) {
    return { valid: false, error: 'Start date must be on or before end date.' };
  }
  return { valid: true };
}

function compareTweetIdsDesc(a: string, b: string): number {
  if (a === b) return 0;
  try {
    const ba = BigInt(a);
    const bb = BigInt(b);
    return ba > bb ? -1 : 1;
  } catch {
    return b.localeCompare(a);
  }
}

function getTargetTimestampMs(item: BookmarkViewItem, target: DateFilterTarget): number | null {
  const iso =
    target === 'tweet'
      ? item.bookmark.tweetCreatedAt
      : item.bookmark.bookmarkedAt ?? item.bookmark.firstCapturedAt;
  if (!iso) {
    return null;
  }
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Pure deterministic multi-facet filter & sort engine (FR-FLT-001..005, NFR-PERF-002).
 */
export function filterAndSortBookmarks(
  items: readonly BookmarkViewItem[],
  criteria: FilterCriteria,
): BookmarkViewItem[] {
  const searchTokens = tokenizeSearchQuery(criteria.searchQuery);
  const displayNameNeedle = criteria.authorDisplayName.trim().toLowerCase();
  const usernameNeedle = criteria.authorUsername.trim().replace(/^@+/, '').toLowerCase();

  const dateValidation = validateDateRange(criteria.dateFrom, criteria.dateTo);
  const dateActive = dateValidation.valid && (criteria.dateFrom !== null || criteria.dateTo !== null);
  const fromMs = dateActive && criteria.dateFrom ? parseLocalDayBoundary(criteria.dateFrom, false) : null;
  const toMs = dateActive && criteria.dateTo ? parseLocalDayBoundary(criteria.dateTo, true) : null;

  const selectedTagIds = criteria.untaggedOnly ? [] : criteria.tagIds;

  const matched: BookmarkViewItem[] = [];

  for (const item of items) {
    const { bookmark, annotation } = item;

    if (!matchesSearchTokens(item.searchBlob, searchTokens)) {
      continue;
    }

    if (
      displayNameNeedle.length > 0 &&
      !bookmark.authorDisplayName.toLowerCase().includes(displayNameNeedle)
    ) {
      continue;
    }

    if (
      usernameNeedle.length > 0 &&
      !bookmark.authorUsername.toLowerCase().includes(usernameNeedle)
    ) {
      continue;
    }

    if (dateActive) {
      const ts = getTargetTimestampMs(item, criteria.dateTarget);
      if (ts === null) {
        continue;
      }
      if (fromMs !== null && ts < fromMs) {
        continue;
      }
      if (toMs !== null && ts > toMs) {
        continue;
      }
    }

    if (
      criteria.hasImages &&
      !bookmark.media.some((m) => m.type === 'image') &&
      !(bookmark.quotedTweet?.media?.some((m) => m.type === 'image') ?? false)
    ) {
      continue;
    }

    if (
      criteria.hasVideos &&
      !bookmark.media.some((m) => m.type === 'video') &&
      !(bookmark.quotedTweet?.media?.some((m) => m.type === 'video') ?? false)
    ) {
      continue;
    }

    if (criteria.hasLinks && bookmark.links.length === 0) {
      continue;
    }

    const itemTags = annotation?.tagIds ?? [];
    if (criteria.untaggedOnly) {
      if (itemTags.length > 0) {
        continue;
      }
    } else if (selectedTagIds.length > 0) {
      if (criteria.tagMatchMode === 'all') {
        let hasAll = true;
        for (const reqTag of selectedTagIds) {
          if (!itemTags.includes(reqTag)) {
            hasAll = false;
            break;
          }
        }
        if (!hasAll) {
          continue;
        }
      } else {
        let hasAny = false;
        for (const reqTag of selectedTagIds) {
          if (itemTags.includes(reqTag)) {
            hasAny = true;
            break;
          }
        }
        if (!hasAny) {
          continue;
        }
      }
    }

    if (criteria.statusFilter === 'Active') {
      if (bookmark.availabilityStatus !== 'Active') {
        continue;
      }
    } else if (criteria.statusFilter === 'Unavailable') {
      if (
        bookmark.availabilityStatus !== 'RemovedOnX' &&
        bookmark.availabilityStatus !== 'TweetUnavailable'
      ) {
        continue;
      }
    } else if (criteria.statusFilter === 'Staged') {
      if (!annotation?.stagedForRemoval) {
        continue;
      }
    }

    matched.push(item);
  }

  matched.sort((a, b) => {
    switch (criteria.sortBy) {
      case 'bookmark_order': {
        if (a.bookmark.bookmarkOrderIndex !== b.bookmark.bookmarkOrderIndex) {
          return a.bookmark.bookmarkOrderIndex - b.bookmark.bookmarkOrderIndex;
        }
        return compareTweetIdsDesc(a.bookmark.tweetId, b.bookmark.tweetId);
      }
      case 'tweet_newest': {
        const ta = a.bookmark.tweetCreatedAt ? Date.parse(a.bookmark.tweetCreatedAt) : Number.NaN;
        const tb = b.bookmark.tweetCreatedAt ? Date.parse(b.bookmark.tweetCreatedAt) : Number.NaN;
        const aMissing = Number.isNaN(ta);
        const bMissing = Number.isNaN(tb);
        if (aMissing && bMissing) return compareTweetIdsDesc(a.bookmark.tweetId, b.bookmark.tweetId);
        if (aMissing) return 1;
        if (bMissing) return -1;
        if (ta !== tb) return tb - ta;
        return compareTweetIdsDesc(a.bookmark.tweetId, b.bookmark.tweetId);
      }
      case 'tweet_oldest': {
        const ta = a.bookmark.tweetCreatedAt ? Date.parse(a.bookmark.tweetCreatedAt) : Number.NaN;
        const tb = b.bookmark.tweetCreatedAt ? Date.parse(b.bookmark.tweetCreatedAt) : Number.NaN;
        const aMissing = Number.isNaN(ta);
        const bMissing = Number.isNaN(tb);
        if (aMissing && bMissing) return compareTweetIdsDesc(a.bookmark.tweetId, b.bookmark.tweetId);
        if (aMissing) return 1;
        if (bMissing) return -1;
        if (ta !== tb) return ta - tb;
        return compareTweetIdsDesc(a.bookmark.tweetId, b.bookmark.tweetId);
      }
      case 'author_az': {
        const aa = a.bookmark.authorUsername.toLowerCase();
        const ab = b.bookmark.authorUsername.toLowerCase();
        if (!aa && !ab) return compareTweetIdsDesc(a.bookmark.tweetId, b.bookmark.tweetId);
        if (!aa) return 1;
        if (!ab) return -1;
        const cmp = aa.localeCompare(ab);
        if (cmp !== 0) return cmp;
        return compareTweetIdsDesc(a.bookmark.tweetId, b.bookmark.tweetId);
      }
    }
  });

  return matched;
}

export function hasActiveFilters(criteria: FilterCriteria): boolean {
  return (
    criteria.searchQuery.trim().length > 0 ||
    criteria.authorDisplayName.trim().length > 0 ||
    criteria.authorUsername.trim().length > 0 ||
    criteria.dateFrom !== null ||
    criteria.dateTo !== null ||
    criteria.hasImages ||
    criteria.hasVideos ||
    criteria.hasLinks ||
    criteria.tagIds.length > 0 ||
    criteria.untaggedOnly ||
    criteria.statusFilter !== 'all'
  );
}
