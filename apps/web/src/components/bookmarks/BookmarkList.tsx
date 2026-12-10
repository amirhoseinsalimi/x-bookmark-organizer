import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import {
  formatRangeSummary,
  hasActiveFilters,
  paginateItems,
  type PageSizeOption,
  type TagEntity,
} from '@xbm/shared';
import { useWorkspaceActions, useWorkspaceState } from '../../state/workspace-context.tsx';
import { Button } from '../ui/Button.tsx';
import { cn } from '../ui/cn.ts';
import { BookmarkCard } from './BookmarkCard.tsx';

export interface BookmarkListProps {
  summaryHeadingRef?: RefObject<HTMLHeadingElement | null>;
  focusedTweetId?: string | null;
  onOpenSyncModal: () => void;
  onHashtagClick?: (hashtag: string) => void;
}

function buildPageNumbers(current: number, total: number): (number | 'ellipsis')[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: (number | 'ellipsis')[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push('ellipsis');
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

export function BookmarkList({
  summaryHeadingRef: externalHeadingRef,
  focusedTweetId = null,
  onOpenSyncModal,
  onHashtagClick,
}: BookmarkListProps) {
  const {
    bookmarks,
    filteredItems,
    tags,
    preferences,
    page,
    infiniteLoadedCount,
    selectedTweetIds,
    criteria,
  } = useWorkspaceState();
  const {
    setPage,
    setBrowseMode,
    setPageSize,
    loadMoreInfinite,
    clearFilters,
    toggleSelect,
    toggleBookmarkTag,
    createTag,
    toggleStageForRemoval,
    setCriteria,
  } = useWorkspaceActions();

  const internalHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const summaryHeadingRef = externalHeadingRef ?? internalHeadingRef;
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const [listOffsetTop, setListOffsetTop] = useState(0);

  const tagById = useMemo(() => {
    const map = new Map<string, TagEntity>();
    for (const t of tags) {
      map.set(t.tagId, t);
    }
    return map;
  }, [tags]);

  const isInfinite = preferences.browseMode === 'infinite';
  const isVirtualized = isInfinite || preferences.pageSize === 'all';

  const paginated = useMemo(
    () => paginateItems(filteredItems, page, preferences.pageSize),
    [filteredItems, page, preferences.pageSize],
  );

  // Clamp page state if deletion shrank totalPages (FR-BRW-001) without stealing focus from search/filters
  useEffect(() => {
    if (!isInfinite && preferences.pageSize !== 'all' && page !== paginated.page) {
      setPage(paginated.page);
    }
  }, [isInfinite, preferences.pageSize, page, paginated.page, setPage]);

  // Predictable focus reset to results summary heading ONLY on explicit pagination navigation (FR-BRW-004, QA M-03)
  const handleExplicitPageChange = (nextPage: number) => {
    setPage(nextPage);
    summaryHeadingRef.current?.focus();
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0 });
    }
  };

  const visibleSlice = useMemo(() => {
    if (isInfinite) {
      return filteredItems.slice(0, Math.min(filteredItems.length, infiniteLoadedCount));
    }
    return paginated.items;
  }, [isInfinite, filteredItems, infiniteLoadedCount, paginated.items]);

  useLayoutEffect(() => {
    if (!isVirtualized) return;
    const measureOffset = () => {
      const el = listContainerRef.current;
      if (!el || typeof window === 'undefined') return;
      const top = Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY));
      setListOffsetTop((prev) => (prev === top ? prev : top));
    };
    measureOffset();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measureOffset);
    observer.observe(document.body);
    window.addEventListener('resize', measureOffset, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measureOffset);
    };
  }, [isVirtualized, filteredItems.length]);

  const virtualizer = useWindowVirtualizer({
    count: isVirtualized ? visibleSlice.length : 0,
    getItemKey: (index) => visibleSlice[index]?.bookmark.tweetId ?? index,
    estimateSize: () => 220,
    measureElement: (el, entry) => {
      const boxHeight = entry?.borderBoxSize?.[0]?.blockSize;
      if (typeof boxHeight === 'number' && boxHeight > 0) {
        return Math.ceil(boxHeight);
      }
      const h = el.getBoundingClientRect().height;
      return h > 0 ? Math.ceil(h) : 220;
    },
    overscan: 6,
    scrollMargin: listOffsetTop,
    useFlushSync: false,
  });

  // Scroll keyboard-focused bookmark card into view (works in both virtualized and paginated modes)
  useEffect(() => {
    if (!focusedTweetId) return;
    const idx = visibleSlice.findIndex((item) => item.bookmark.tweetId === focusedTweetId);
    if (idx === -1) return;
    if (isVirtualized) {
      virtualizer.scrollToIndex(idx, { align: 'auto' });
    }
    const rafId =
      typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
        ? window.requestAnimationFrame(() => {
            const el = document.querySelector<HTMLElement>(
              `[data-tweet-id="${focusedTweetId}"]`,
            );
            if (el && typeof el.scrollIntoView === 'function') {
              el.scrollIntoView({ block: 'nearest' });
            }
          })
        : null;
    return () => {
      if (rafId !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [focusedTweetId, isVirtualized, visibleSlice, virtualizer]);

  // Infinite scroll triggers cleanly from the single page window scrollbar
  useEffect(() => {
    if (!isInfinite || visibleSlice.length >= filteredItems.length) return;
    const onWindowScroll = () => {
      const docEl = document.documentElement;
      const remaining = docEl.scrollHeight - (window.scrollY + window.innerHeight);
      if (remaining < 450) {
        loadMoreInfinite();
      }
    };
    window.addEventListener('scroll', onWindowScroll, { passive: true });
    return () => window.removeEventListener('scroll', onWindowScroll);
  }, [isInfinite, visibleSlice.length, filteredItems.length, loadMoreInfinite]);

  const summaryText = formatRangeSummary({
    browseMode: preferences.browseMode,
    totalCount: filteredItems.length,
    page: paginated.page,
    pageSize: preferences.pageSize,
    loadedCount: visibleSlice.length,
  });

  const handleCreateAndAssign = async (tweetId: string, name: string) => {
    const created = await createTag(name, 'slate');
    await toggleBookmarkTag(tweetId, created.tagId, true);
  };

  const renderCard = (item: (typeof visibleSlice)[number]) => (
    <BookmarkCard
      key={item.bookmark.tweetId}
      item={item}
      allTags={tags}
      tagById={tagById}
      selected={selectedTweetIds.has(item.bookmark.tweetId)}
      keyboardFocused={focusedTweetId === item.bookmark.tweetId}
      privacyMode={preferences.privacyMode}
      onToggleSelect={toggleSelect}
      onToggleTag={toggleBookmarkTag}
      onCreateAndAssignTag={handleCreateAndAssign}
      onToggleStage={toggleStageForRemoval}
      {...(onHashtagClick ? { onHashtagClick } : {})}
    />
  );

  const pageNumbers = useMemo(
    () => buildPageNumbers(paginated.page, paginated.totalPages),
    [paginated.page, paginated.totalPages],
  );

  return (
    <div className="flex flex-col">
      {/* Results heading & browsing controls placed cleanly above the feed (FR-BRW-003, FR-BRW-005) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--x-border)] bg-[var(--x-bg)] px-4 py-2">
        <h2
          ref={summaryHeadingRef}
          tabIndex={-1}
          className="m-0 text-xs font-bold text-[var(--x-secondary)] focus:outline-none"
        >
          {summaryText}
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Browsing mode"
            value={preferences.browseMode}
            onChange={(e) => {
              const v = e.currentTarget.value;
              if (v === 'pagination' || v === 'infinite') {
                void setBrowseMode(v);
              }
            }}
            className="h-7 rounded-full border border-[var(--x-border)] bg-[var(--x-surface)] px-2.5 text-xs font-medium text-[var(--x-text)]"
          >
            <option value="pagination">Pagination</option>
            <option value="infinite">Infinite scroll</option>
          </select>

          <select
            aria-label="Bookmarks per page"
            value={String(preferences.pageSize)}
            onChange={(e) => {
              const v = e.currentTarget.value;
              if (!v) return;
              const parsed: PageSizeOption =
                v === 'all' ? 'all' : (Number.parseInt(v, 10) as 20 | 50 | 100);
              void setPageSize(parsed);
            }}
            className="h-7 rounded-full border border-[var(--x-border)] bg-[var(--x-surface)] px-2.5 text-xs font-medium text-[var(--x-text)]"
          >
            <option value="20">20 / page</option>
            <option value="50">50 / page</option>
            <option value="100">100 / page</option>
            <option value="all">All</option>
          </select>
        </div>
      </div>

      {/* Distinct empty states (FR-DSP-006) */}
      {bookmarks.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
          <h3 className="m-0 text-xl font-extrabold tracking-tight text-[var(--x-text)]">
            No bookmarks yet
          </h3>
          <p className="m-0 max-w-md text-sm text-[var(--x-muted)]">
            Connect the browser extension to sync your X bookmarks, or import a JSON backup.
          </p>
          <Button variant="cta" size="md" onClick={onOpenSyncModal} className="mt-1">
            Sync Bookmarks
          </Button>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
          {criteria.statusFilter === 'Staged' ? (
            <>
              <h3 className="m-0 text-xl font-extrabold tracking-tight text-[var(--x-text)]">
                No bookmarks staged for removal
              </h3>
              <p className="m-0 max-w-md text-sm text-[var(--x-muted)]">
                Stage bookmarks from the list to review them before unbookmarking on X.
              </p>
              <Button variant="secondary" onClick={() => setCriteria({ statusFilter: 'all' })}>
                Return to all bookmarks
              </Button>
            </>
          ) : (
            <>
              <h3 className="m-0 text-xl font-extrabold tracking-tight text-[var(--x-text)]">
                No bookmarks match your current search or filters
              </h3>
              <p className="m-0 max-w-md text-sm text-[var(--x-muted)]">
                Try relaxing your query or clearing active filters.
              </p>
              {hasActiveFilters(criteria) && (
                <Button variant="primary" onClick={clearFilters}>
                  Clear all filters
                </Button>
              )}
            </>
          )}
        </div>
      ) : (
        <section aria-label="Bookmarked X posts">
          {isVirtualized ? (
            <div className="flex flex-col">
              <div
                ref={listContainerRef}
                style={{
                  height: `${virtualizer.getTotalSize()}px`,
                  width: '100%',
                  position: 'relative',
                }}
              >
                {virtualizer.getVirtualItems().map((vItem) => {
                  const item = visibleSlice[vItem.index];
                  if (!item) return null;
                  return (
                    <div
                      key={vItem.key}
                      data-index={vItem.index}
                      ref={virtualizer.measureElement}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        transform: `translateY(${vItem.start - virtualizer.options.scrollMargin}px)`,
                      }}
                    >
                      {renderCard(item)}
                    </div>
                  );
                })}
              </div>

              {isInfinite && visibleSlice.length < filteredItems.length && (
                <div className="flex justify-center border-t border-[var(--x-border)] py-4">
                  <Button variant="secondary" onClick={loadMoreInfinite}>
                    Load more ({filteredItems.length - visibleSlice.length} remaining)
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col">
              <div>{visibleSlice.map(renderCard)}</div>
              {paginated.totalPages > 1 && (
                <nav
                  aria-label="Bookmark pagination"
                  className="flex items-center justify-center gap-1.5 py-5"
                >
                  <button
                    type="button"
                    aria-label="Previous page"
                    disabled={paginated.page <= 1}
                    onClick={() => handleExplicitPageChange(paginated.page - 1)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--x-border)] bg-[var(--x-surface)] text-[var(--x-text)] transition-colors hover:bg-[var(--x-surface-hover)] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  </button>

                  {pageNumbers.map((entry, idx) =>
                    entry === 'ellipsis' ? (
                      <span
                        key={`ellipsis-${idx}`}
                        aria-hidden="true"
                        className="px-1.5 text-xs text-[var(--x-muted)]"
                      >
                        …
                      </span>
                    ) : (
                      <button
                        key={entry}
                        type="button"
                        aria-current={entry === paginated.page ? 'page' : undefined}
                        onClick={() => handleExplicitPageChange(entry)}
                        className={cn(
                          'inline-flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-xs font-bold transition-colors cursor-pointer',
                          entry === paginated.page
                            ? 'bg-[var(--x-accent)] text-white'
                            : 'text-[var(--x-secondary)] hover:bg-[var(--x-surface-hover)] hover:text-[var(--x-text)]',
                        )}
                      >
                        {entry}
                      </button>
                    ),
                  )}

                  <button
                    type="button"
                    aria-label="Next page"
                    disabled={paginated.page >= paginated.totalPages}
                    onClick={() => handleExplicitPageChange(paginated.page + 1)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--x-border)] bg-[var(--x-surface)] text-[var(--x-text)] transition-colors hover:bg-[var(--x-surface-hover)] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </nav>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
