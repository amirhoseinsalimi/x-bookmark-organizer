import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTER_CRITERIA, type TagEntity } from '@xbm/shared';
import {
  buildUrlSearchParams,
  parseUrlViewState,
  resolveTagIdsFromUrlTokens,
} from './url-page-sync.ts';

const SAMPLE_TAGS: TagEntity[] = [
  {
    accountId: '101',
    tagId: 'tag_ai',
    name: 'AI',
    normalizedName: 'ai',
    colorToken: 'violet',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    accountId: '101',
    tagId: 'tag_prog',
    name: 'Programming',
    normalizedName: 'programming',
    colorToken: 'blue',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
];

describe('URL query synchronization for filters, tabs, sort, and pagination', () => {
  it('parses all supported query params and ignores invalid values safely', () => {
    const parsed = parseUrlViewState(
      '?tab=unavailable&q=react+%22hooks%22&author=Alice&user=@alice_dev&dateBy=bookmark&from=2026-12-01&to=bad-date&images=1&videos=true&links=1&tags=AI,tag_prog&match=any&sort=tweet_newest&page=3',
    );

    expect(parsed.page).toBe(3);
    expect(parsed.criteria).toEqual({
      ...DEFAULT_FILTER_CRITERIA,
      statusFilter: 'Unavailable',
      searchQuery: 'react "hooks"',
      authorDisplayName: 'Alice',
      authorUsername: 'alice_dev',
      dateTarget: 'bookmark',
      dateFrom: '2026-12-01',
      dateTo: null,
      hasImages: true,
      hasVideos: true,
      hasLinks: true,
      tagIds: [],
      tagMatchMode: 'any',
      untaggedOnly: false,
      sortBy: 'tweet_newest',
    });
    expect(parsed.rawTagTokens).toEqual(['AI', 'tag_prog']);
    expect(resolveTagIdsFromUrlTokens(parsed.rawTagTokens, SAMPLE_TAGS)).toEqual([
      'tag_ai',
      'tag_prog',
    ]);
  });

  it('serializes only non-default filters and readable tag names cleanly', () => {
    const emptyParams = buildUrlSearchParams({
      page: 1,
      browseMode: 'pagination',
      pageSize: 50,
      criteria: DEFAULT_FILTER_CRITERIA,
      tags: SAMPLE_TAGS,
    });
    expect(emptyParams.toString()).toBe('');

    const activeParams = buildUrlSearchParams({
      page: 2,
      browseMode: 'pagination',
      pageSize: 50,
      criteria: {
        ...DEFAULT_FILTER_CRITERIA,
        statusFilter: 'Staged',
        searchQuery: 'typescript',
        tagIds: ['tag_ai', 'tag_prog'],
        tagMatchMode: 'any',
        hasImages: true,
        sortBy: 'tweet_newest',
      },
      tags: SAMPLE_TAGS,
    });

    expect(activeParams.get('tab')).toBe('staged');
    expect(activeParams.get('q')).toBe('typescript');
    expect(activeParams.get('tags')).toBe('ai,programming');
    expect(activeParams.get('match')).toBe('any');
    expect(activeParams.get('images')).toBe('1');
    expect(activeParams.get('sort')).toBe('tweet_newest');
    expect(activeParams.get('page')).toBe('2');
  });

  it('enforces untagged mutual exclusion with tags in URL parsing', () => {
    const parsed = parseUrlViewState('?untagged=1&tags=ai,programming');
    expect(parsed.criteria.untaggedOnly).toBe(true);
    expect(parsed.rawTagTokens).toEqual([]);
  });
});
