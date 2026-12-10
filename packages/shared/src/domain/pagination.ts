import type { BrowseMode, NumericPageSize, PageSizeOption } from '../types/entities.ts';

export function parsePageParam(rawParam: string | null | undefined): number {
  if (!rawParam) {
    return 1;
  }
  if (!/^\d+$/.test(rawParam.trim())) {
    return 1;
  }
  const parsed = Number.parseInt(rawParam.trim(), 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

export function getTotalPages(totalCount: number, pageSize: PageSizeOption): number {
  if (totalCount <= 0 || pageSize === 'all') {
    return 1;
  }
  return Math.max(1, Math.ceil(totalCount / pageSize));
}

export function clampPage(rawPage: number, totalCount: number, pageSize: PageSizeOption): number {
  const totalPages = getTotalPages(totalCount, pageSize);
  if (!Number.isFinite(rawPage) || rawPage < 1) {
    return 1;
  }
  const intPage = Math.floor(rawPage);
  return Math.min(intPage, totalPages);
}

export function paginateItems<T>(
  items: readonly T[],
  requestedPage: number,
  pageSize: PageSizeOption,
): {
  items: T[];
  page: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
} {
  const totalCount = items.length;
  if (totalCount === 0) {
    return { items: [], page: 1, totalPages: 1, startIndex: 0, endIndex: 0 };
  }
  if (pageSize === 'all') {
    return {
      items: [...items],
      page: 1,
      totalPages: 1,
      startIndex: 1,
      endIndex: totalCount,
    };
  }
  const totalPages = getTotalPages(totalCount, pageSize);
  const page = clampPage(requestedPage, totalCount, pageSize);
  const offset = (page - 1) * pageSize;
  const slice = items.slice(offset, offset + pageSize);
  return {
    items: slice,
    page,
    totalPages,
    startIndex: offset + 1,
    endIndex: offset + slice.length,
  };
}

export function resolveInfiniteSliceSize(pageSize: PageSizeOption): NumericPageSize {
  return pageSize === 'all' ? 50 : pageSize;
}

/**
 * Formats an unambiguous, truthful range summary (FR-BRW-005).
 * Never emits "Showing 1–0 of 0".
 */
export function formatRangeSummary(options: {
  browseMode: BrowseMode;
  totalCount: number;
  page: number;
  pageSize: PageSizeOption;
  loadedCount?: number;
}): string {
  const { browseMode, totalCount, page, pageSize, loadedCount } = options;
  if (totalCount === 0) {
    return 'Showing 0 of 0 bookmarks';
  }
  if (browseMode === 'infinite') {
    const shown = Math.min(totalCount, Math.max(0, loadedCount ?? 0));
    return `Showing ${shown} of ${totalCount} loaded bookmarks`;
  }
  if (pageSize === 'all') {
    return `Showing 1–${totalCount} of ${totalCount} bookmarks`;
  }
  const clamped = clampPage(page, totalCount, pageSize);
  const start = (clamped - 1) * pageSize + 1;
  const end = Math.min(totalCount, clamped * pageSize);
  return `Showing ${start}–${end} of ${totalCount} bookmarks`;
}
