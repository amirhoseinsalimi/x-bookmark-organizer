import { describe, expect, it } from 'vitest';
import {
  buildSearchBlob,
  clampPage,
  DEFAULT_FILTER_CRITERIA,
  filterAndSortBookmarks,
  formatRangeSummary,
  parsePageParam,
  tokenizeSearchQuery,
  validateDateRange,
  type BookmarkRecord,
  type BookmarkViewItem,
} from '../index.ts';

function makeBookmark(overrides: Partial<BookmarkRecord> & { tweetId: string }): BookmarkRecord {
  return {
    accountId: '100',
    text: 'Default bookmark text',
    authorId: '200',
    authorDisplayName: 'Alice Dev',
    authorUsername: 'alice_dev',
    tweetCreatedAt: '2026-06-15T12:00:00.000Z',
    bookmarkedAt: null,
    firstCapturedAt: '2026-07-01T12:00:00.000Z',
    lastSeenOnXAt: '2026-07-01T12:00:00.000Z',
    bookmarkOrderIndex: 0,
    media: [],
    links: [],
    availabilityStatus: 'Active',
    ...overrides,
  };
}

function makeViewItem(
  bm: BookmarkRecord,
  tagIds: string[] = [],
  tagNames: string[] = [],
  stagedForRemoval = false,
): BookmarkViewItem {
  return {
    bookmark: bm,
    annotation:
      tagIds.length > 0 || stagedForRemoval
        ? {
            accountId: bm.accountId,
            tweetId: bm.tweetId,
            tagIds,
            stagedForRemoval,
            stagedAt: stagedForRemoval ? '2026-07-02T00:00:00.000Z' : null,
            updatedAt: '2026-07-02T00:00:00.000Z',
          }
        : null,
    tagNames,
    searchBlob: buildSearchBlob(bm, tagNames),
  };
}

describe('Search Tokenization (FR-SRC-002, FR-SRC-003)', () => {
  it('handles multi-word queries, exact phrases, empty quotes, whitespace, and unclosed quotes', () => {
    expect(tokenizeSearchQuery('   ')).toEqual([]);
    expect(tokenizeSearchQuery('""  ""')).toEqual([]);
    expect(tokenizeSearchQuery('React Accessibility')).toEqual(['react', 'accessibility']);
    expect(tokenizeSearchQuery('"design system" React')).toEqual(['design system', 'react']);
    expect(tokenizeSearchQuery('"unclosed phrase here')).toEqual(['unclosed', 'phrase', 'here']);
  });
});

describe('Filtering, Sorting & Pagination (FR-FLT-001..005, FR-BRW-001, FR-BRW-005)', () => {
  const items: BookmarkViewItem[] = [
    makeViewItem(
      makeBookmark({
        tweetId: '10001',
        text: 'React design system guide',
        authorDisplayName: 'Alice Dev',
        authorUsername: 'alice_dev',
        tweetCreatedAt: '2026-05-10T10:00:00.000Z',
        bookmarkOrderIndex: 2,
        media: [{ type: 'image', url: 'https://pbs.twimg.com/media/1.jpg' }],
        links: [{ expandedUrl: 'https://react.dev', displayUrl: 'react.dev' }],
      }),
      ['t1', 't2'],
      ['React', 'Design'],
    ),
    makeViewItem(
      makeBookmark({
        tweetId: '10002',
        text: 'TypeScript performance tips',
        authorDisplayName: 'Bob Systems',
        authorUsername: 'bob_sys',
        tweetCreatedAt: '2026-06-20T15:00:00.000Z',
        bookmarkOrderIndex: 0,
        media: [{ type: 'video', url: 'https://video.twimg.com/vid/2.mp4' }],
      }),
      ['t1'],
      ['React'],
      true,
    ),
    makeViewItem(
      makeBookmark({
        tweetId: '10003',
        text: 'This tweet is unavailable on X.',
        authorDisplayName: '',
        authorUsername: '',
        tweetCreatedAt: null,
        bookmarkOrderIndex: 1,
        availabilityStatus: 'TweetUnavailable',
      }),
      [],
      [],
    ),
  ];

  it('filters by multi-tag All (AND) vs Any (OR) and respects Untagged exclusion', () => {
    const allTags = filterAndSortBookmarks(items, {
      ...DEFAULT_FILTER_CRITERIA,
      tagIds: ['t1', 't2'],
      tagMatchMode: 'all',
    });
    expect(allTags.map((i) => i.bookmark.tweetId)).toEqual(['10001']);

    const anyTags = filterAndSortBookmarks(items, {
      ...DEFAULT_FILTER_CRITERIA,
      tagIds: ['t1', 't2'],
      tagMatchMode: 'any',
    });
    expect(anyTags.map((i) => i.bookmark.tweetId)).toEqual(['10002', '10001']);

    const untagged = filterAndSortBookmarks(items, {
      ...DEFAULT_FILTER_CRITERIA,
      untaggedOnly: true,
      tagIds: ['t1'], // must be ignored when untaggedOnly is true
    });
    expect(untagged.map((i) => i.bookmark.tweetId)).toEqual(['10003']);
  });

  it('strips leading @ in username filter, validates date ranges, and excludes null timestamps when date filtering', () => {
    expect(
      filterAndSortBookmarks(items, {
        ...DEFAULT_FILTER_CRITERIA,
        authorUsername: '@ALICE_DEV',
      }).map((i) => i.bookmark.tweetId),
    ).toEqual(['10001']);

    expect(validateDateRange('2026-07-01', '2026-06-01').valid).toBe(false);

    const juneOnly = filterAndSortBookmarks(items, {
      ...DEFAULT_FILTER_CRITERIA,
      dateTarget: 'tweet',
      dateFrom: '2026-06-01',
      dateTo: null,
    });
    expect(juneOnly.map((i) => i.bookmark.tweetId)).toEqual(['10002']);
  });

  it('sorts deterministically placing null fields last', () => {
    const newest = filterAndSortBookmarks(items, {
      ...DEFAULT_FILTER_CRITERIA,
      sortBy: 'tweet_newest',
    });
    expect(newest.map((i) => i.bookmark.tweetId)).toEqual(['10002', '10001', '10003']);

    const authorAz = filterAndSortBookmarks(items, {
      ...DEFAULT_FILTER_CRITERIA,
      sortBy: 'author_az',
    });
    expect(authorAz.map((i) => i.bookmark.tweetId)).toEqual(['10001', '10002', '10003']);
  });

  it('clamps ?page params and formats truthful range summaries (never 1-0 of 0)', () => {
    expect(parsePageParam('abc')).toBe(1);
    expect(parsePageParam('0')).toBe(1);
    expect(parsePageParam('-5')).toBe(1);
    expect(clampPage(99, 120, 50)).toBe(3);
    expect(
      formatRangeSummary({ browseMode: 'pagination', totalCount: 0, page: 1, pageSize: 50 }),
    ).toBe('Showing 0 of 0 bookmarks');
    expect(
      formatRangeSummary({ browseMode: 'pagination', totalCount: 120, page: 3, pageSize: 50 }),
    ).toBe('Showing 101–120 of 120 bookmarks');
    expect(
      formatRangeSummary({
        browseMode: 'infinite',
        totalCount: 120,
        page: 1,
        pageSize: 50,
        loadedCount: 50,
      }),
    ).toBe('Showing 50 of 120 loaded bookmarks');
  });

  it('benchmarks combined search, multi-facet filter, and sort on 10,000 bookmarks <= 100ms p95 (NFR-PERF-002)', () => {
    const dataset: BookmarkViewItem[] = [];
    for (let i = 0; i < 10_000; i += 1) {
      const bm = makeBookmark({
        tweetId: String(1_900_000_000_000_000_000n + BigInt(i)),
        text:
          i % 5 === 0
            ? `Deep dive into "design system" accessibility and React ${i}`
            : `General bookmark entry number ${i}`,
        authorUsername: i % 2 === 0 ? 'alice_dev' : 'bob_sys',
        bookmarkOrderIndex: i,
        media: i % 3 === 0 ? [{ type: 'image', url: 'https://pbs.twimg.com/media/sample.jpg' }] : [],
      });
      dataset.push(makeViewItem(bm, i % 4 === 0 ? ['t1'] : [], i % 4 === 0 ? ['Frontend'] : []));
    }

    const durations: number[] = [];
    for (let run = 0; run < 10; run += 1) {
      const start = performance.now();
      const result = filterAndSortBookmarks(dataset, {
        ...DEFAULT_FILTER_CRITERIA,
        searchQuery: '"design system" react',
        hasImages: true,
        tagIds: ['t1'],
        sortBy: 'tweet_newest',
      });
      durations.push(performance.now() - start);
      expect(result.length).toBeGreaterThan(0);
    }

    durations.sort((a, b) => a - b);
    const p95 = durations[Math.min(durations.length - 1, Math.floor(durations.length * 0.95))] ?? 0;
    expect(p95).toBeLessThanOrEqual(100);
  });
});
