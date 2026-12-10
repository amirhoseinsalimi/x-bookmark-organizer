import {
  DEFAULT_FILTER_CRITERIA,
  parsePageParam,
  type BrowseMode,
  type DateFilterTarget,
  type FilterCriteria,
  type PageSizeOption,
  type SortOption,
  type StatusFilterOption,
  type TagEntity,
  type TagMatchMode,
} from '@xbm/shared';

const ISO_DAY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const STATUS_PARAM_MAP: Readonly<Record<string, StatusFilterOption>> = {
  all: 'all',
  active: 'Active',
  staged: 'Staged',
  unavailable: 'Unavailable',
};

const SORT_PARAM_MAP: Readonly<Record<string, SortOption>> = {
  bookmark_order: 'bookmark_order',
  tweet_newest: 'tweet_newest',
  newest: 'tweet_newest',
  tweet_oldest: 'tweet_oldest',
  oldest: 'tweet_oldest',
  author_az: 'author_az',
  author: 'author_az',
};

function parseBoolParam(raw: string | null): boolean {
  if (!raw) return false;
  const v = raw.trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

function parseIsoDayParam(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return ISO_DAY_REGEX.test(trimmed) ? trimmed : null;
}

export interface ParsedUrlViewState {
  page: number;
  criteria: FilterCriteria;
  /** Raw tag names or tagIds parsed from ?tags=..., resolved once tags hydrate from IndexedDB */
  rawTagTokens: string[];
}

export function parseUrlViewState(search: string): ParsedUrlViewState {
  const params = new URLSearchParams(search);
  const page = parsePageParam(params.get('page'));

  const rawTab = params.get('tab')?.trim().toLowerCase() ?? '';
  const statusFilter: StatusFilterOption = STATUS_PARAM_MAP[rawTab] ?? 'all';

  const rawDateBy = params.get('dateBy')?.trim().toLowerCase() ?? '';
  const dateTarget: DateFilterTarget = rawDateBy === 'bookmark' ? 'bookmark' : 'tweet';

  const rawMatch = params.get('match')?.trim().toLowerCase() ?? '';
  const tagMatchMode: TagMatchMode = rawMatch === 'any' ? 'any' : 'all';

  const rawSort = params.get('sort')?.trim().toLowerCase() ?? '';
  const sortBy: SortOption = SORT_PARAM_MAP[rawSort] ?? 'bookmark_order';

  const untaggedOnly = parseBoolParam(params.get('untagged'));

  const rawTagsParam = params.get('tags') ?? '';
  const rawTagTokens = untaggedOnly
    ? []
    : Array.from(
        new Set(
          rawTagsParam
            .split(',')
            .map((t) => t.trim())
            .filter((t) => t.length > 0),
        ),
      );

  const criteria: FilterCriteria = {
    ...DEFAULT_FILTER_CRITERIA,
    searchQuery: params.get('q') ?? '',
    authorDisplayName: params.get('author') ?? '',
    authorUsername: (params.get('user') ?? '').trim().replace(/^@+/, ''),
    dateTarget,
    dateFrom: parseIsoDayParam(params.get('from')),
    dateTo: parseIsoDayParam(params.get('to')),
    hasImages: parseBoolParam(params.get('images')),
    hasVideos: parseBoolParam(params.get('videos')),
    hasLinks: parseBoolParam(params.get('links')),
    tagIds: [],
    tagMatchMode,
    untaggedOnly,
    statusFilter,
    sortBy,
  };

  return { page, criteria, rawTagTokens };
}

export function resolveTagIdsFromUrlTokens(
  rawTokens: readonly string[],
  tags: readonly TagEntity[],
): string[] {
  if (rawTokens.length === 0 || tags.length === 0) return [];
  const byId = new Map<string, TagEntity>();
  const byNormalizedName = new Map<string, TagEntity>();
  for (const tag of tags) {
    byId.set(tag.tagId, tag);
    byNormalizedName.set(tag.normalizedName, tag);
  }

  const resolved: string[] = [];
  for (const token of rawTokens) {
    const match = byId.get(token) ?? byNormalizedName.get(token.toLowerCase());
    if (match && !resolved.includes(match.tagId)) {
      resolved.push(match.tagId);
    }
  }
  return resolved;
}

export function readPageFromUrl(): number {
  if (typeof window === 'undefined') {
    return 1;
  }
  const params = new URLSearchParams(window.location.search);
  return parsePageParam(params.get('page'));
}

export function readViewStateFromUrl(): ParsedUrlViewState {
  if (typeof window === 'undefined') {
    return {
      page: 1,
      criteria: { ...DEFAULT_FILTER_CRITERIA },
      rawTagTokens: [],
    };
  }
  return parseUrlViewState(window.location.search);
}

export interface SyncUrlViewOptions {
  page: number;
  browseMode: BrowseMode;
  pageSize: PageSizeOption;
  criteria: FilterCriteria;
  tags: readonly TagEntity[];
  push?: boolean;
}

export function buildUrlSearchParams(options: Omit<SyncUrlViewOptions, 'push'>): URLSearchParams {
  const params = new URLSearchParams();
  const { criteria, tags, page, browseMode, pageSize } = options;

  if (criteria.statusFilter !== 'all') {
    params.set('tab', criteria.statusFilter.toLowerCase());
  }
  if (criteria.searchQuery.length > 0) {
    params.set('q', criteria.searchQuery);
  }
  if (criteria.authorDisplayName.length > 0) {
    params.set('author', criteria.authorDisplayName);
  }
  const cleanUser = criteria.authorUsername.trim().replace(/^@+/, '');
  if (cleanUser.length > 0) {
    params.set('user', cleanUser);
  }
  if (criteria.dateTarget !== 'tweet') {
    params.set('dateBy', criteria.dateTarget);
  }
  if (criteria.dateFrom) {
    params.set('from', criteria.dateFrom);
  }
  if (criteria.dateTo) {
    params.set('to', criteria.dateTo);
  }
  if (criteria.hasImages) {
    params.set('images', '1');
  }
  if (criteria.hasVideos) {
    params.set('videos', '1');
  }
  if (criteria.hasLinks) {
    params.set('links', '1');
  }
  if (criteria.untaggedOnly) {
    params.set('untagged', '1');
  } else if (criteria.tagIds.length > 0) {
    const tagById = new Map(tags.map((t) => [t.tagId, t]));
    const serializedTags = criteria.tagIds
      .map((id) => tagById.get(id)?.normalizedName ?? id)
      .filter((v) => v.length > 0);
    if (serializedTags.length > 0) {
      params.set('tags', serializedTags.join(','));
    }
    if (serializedTags.length > 1 && criteria.tagMatchMode !== 'all') {
      params.set('match', criteria.tagMatchMode);
    }
  }
  if (criteria.sortBy !== 'bookmark_order') {
    params.set('sort', criteria.sortBy);
  }
  if (browseMode === 'pagination' && pageSize !== 'all' && page > 1) {
    params.set('page', String(Math.floor(page)));
  }

  return params;
}

export function syncViewStateToUrl(options: SyncUrlViewOptions): void {
  if (typeof window === 'undefined' || typeof window.history?.replaceState !== 'function') {
    return;
  }
  const url = new URL(window.location.href);
  const nextParams = buildUrlSearchParams(options);
  const nextSearch = nextParams.toString();
  url.search = nextSearch.length > 0 ? `?${nextSearch}` : '';
  const nextHref = url.toString();
  if (nextHref === window.location.href) {
    return;
  }
  if (options.push && typeof window.history.pushState === 'function') {
    window.history.pushState(null, '', nextHref);
  } else {
    window.history.replaceState(null, '', nextHref);
  }
}

export function syncPageToUrl(
  page: number,
  browseMode: BrowseMode,
  pageSize: PageSizeOption,
): void {
  syncViewStateToUrl({
    page,
    browseMode,
    pageSize,
    criteria: DEFAULT_FILTER_CRITERIA,
    tags: [],
  });
}
