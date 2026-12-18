import type { RefObject } from 'react';
import {
  Calendar,
  Film,
  Image as ImageIcon,
  Link2,
  Plus,
  Search,
  Tag as TagIcon,
  Tag,
  User,
  X,
} from 'lucide-react';
import {
  hasActiveFilters,
  validateDateRange,
  type DateFilterTarget,
  type SortOption,
  type TagMatchMode,
} from '@xbm/shared';
import { useWorkspaceActions, useWorkspaceState } from '../../state/workspace-context.tsx';
import { cn } from '../ui/cn.ts';
import { DatePicker } from '../ui/DatePicker.tsx';

export interface FilterDockProps {
  searchInputRef: RefObject<HTMLInputElement | null>;
  collapsed?: boolean;
  pinned?: boolean;
  onClosePinned?: () => void;
  onOpenManageTags: () => void;
}

const SORT_OPTIONS: readonly { value: SortOption; label: string }[] = [
  { value: 'bookmark_order', label: 'Bookmark order' },
  { value: 'tweet_newest', label: 'Newest' },
  { value: 'tweet_oldest', label: 'Oldest' },
  { value: 'author_az', label: 'Author A–Z' },
];

function formatLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function countActiveFilterDimensions(criteria: {
  searchQuery: string;
  authorDisplayName: string;
  authorUsername: string;
  dateFrom: string | null;
  dateTo: string | null;
  hasImages: boolean;
  hasVideos: boolean;
  hasLinks: boolean;
  untaggedOnly: boolean;
  tagIds: string[];
  statusFilter: string;
}): number {
  let count = 0;
  if (criteria.searchQuery.trim().length > 0) count += 1;
  if (criteria.authorDisplayName.trim().length > 0) count += 1;
  if (criteria.authorUsername.trim().length > 0) count += 1;
  if (criteria.dateFrom || criteria.dateTo) count += 1;
  if (criteria.hasImages) count += 1;
  if (criteria.hasVideos) count += 1;
  if (criteria.hasLinks) count += 1;
  if (criteria.untaggedOnly) count += 1;
  if (!criteria.untaggedOnly && criteria.tagIds.length > 0) count += criteria.tagIds.length;
  if (criteria.statusFilter !== 'all') count += 1;
  return count;
}

export function FilterDock({
  searchInputRef,
  collapsed = false,
  pinned = false,
  onClosePinned,
  onOpenManageTags,
}: FilterDockProps) {
  const { criteria, tags, bookmarks, tagUsageCounts } = useWorkspaceState();
  const { setCriteria, clearFilters } = useWorkspaceActions();

  const hasVerifiedBookmarkDates = bookmarks.some((b) => b.bookmarkedAt !== null);
  const dateValidation = validateDateRange(criteria.dateFrom, criteria.dateTo);
  const active = hasActiveFilters(criteria);
  const activeCount = countActiveFilterDimensions(criteria);

  const toggleTagId = (tagId: string) => {
    const exists = criteria.tagIds.includes(tagId);
    const nextTagIds = exists
      ? criteria.tagIds.filter((id) => id !== tagId)
      : [...criteria.tagIds, tagId];
    setCriteria({ untaggedOnly: false, tagIds: nextTagIds });
  };

  const applyDatePreset = (days: number) => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - days);
    setCriteria({
      dateFrom: formatLocalIsoDate(start),
      dateTo: formatLocalIsoDate(end),
    });
  };

  const toggleDateTarget = (target: DateFilterTarget) => {
    setCriteria({ dateTarget: target });
  };

  const toggleTagMatchMode = (mode: TagMatchMode) => {
    setCriteria({ tagMatchMode: mode });
  };

  return (
    <aside
      aria-label="Search and filters"
      className={cn(
        'border-b border-[var(--x-border)] bg-[var(--x-surface)] px-3 py-3 transition-all sm:px-4',
        pinned && 'border-b-2 border-[var(--x-border-strong)]',
        collapsed && 'hidden',
      )}
    >
      <div className="flex flex-col gap-2.5">
        {pinned && onClosePinned && (
          <div className="flex items-center justify-between gap-2 border-b border-[var(--x-border)] pb-2">
            <span className="text-xs font-extrabold uppercase tracking-wider text-[var(--x-muted)]">
              Search &amp; Filters
            </span>
            <button
              type="button"
              onClick={onClosePinned}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--x-border-strong)] bg-[var(--x-bg)] px-2.5 text-xs font-semibold text-[var(--x-text)] transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Done</span>
            </button>
          </div>
        )}

        {/* Row 1: X Pill Search + ClickUp-style One-Click Content Facet Chips */}
        <div className="flex flex-wrap items-center gap-2">
          <div role="search" aria-label="Bookmark search" className="relative min-w-0 w-full sm:min-w-[220px] sm:flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--x-muted)]"
              aria-hidden="true"
            />
              <input
                ref={searchInputRef}
                type="search"
                aria-label="Search bookmarks"
                placeholder='Search bookmarks, keywords or "exact phrase"...'
                value={criteria.searchQuery}
                onChange={(e) => setCriteria({ searchQuery: e.currentTarget.value })}
                className="h-9 w-full rounded-full border border-[var(--x-border-strong)] bg-[var(--x-input-bg)] pl-10 pr-9 text-sm text-[var(--x-text)] placeholder:text-[var(--x-muted)] transition-colors focus:border-[var(--x-accent)] focus:outline-none sm:pr-12"
              />
              {criteria.searchQuery.length > 0 ? (
                <button
                  type="button"
                  aria-label="Clear search query"
                  onClick={() => setCriteria({ searchQuery: '' })}
                  className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--x-accent)] text-white hover:bg-[var(--x-accent-hover)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border border-[var(--x-border)] bg-[var(--x-surface)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--x-muted)] sm:inline-block"
                >
                  ⌘K
                </span>
              )}
            </div>

          <div
            role="group"
            aria-label="Attachments and content filters"
            className="grid w-full grid-cols-2 gap-1 rounded-2xl border border-[var(--x-border)] bg-[var(--x-input-bg)] p-1 min-[360px]:grid-cols-4 sm:inline-flex sm:w-auto sm:rounded-full sm:p-0.5"
          >
            <button
              type="button"
              aria-pressed={criteria.hasImages}
              onClick={() => setCriteria({ hasImages: !criteria.hasImages })}
              className={cn(
                'inline-flex h-7 items-center justify-center gap-1 rounded-full border px-2 text-xs font-semibold transition-colors cursor-pointer sm:gap-1.5 sm:px-2.5',
                criteria.hasImages
                  ? 'border-[var(--x-accent)]/50 bg-[var(--x-accent-soft)] text-[var(--x-accent-text)]'
                  : 'border-transparent text-[var(--x-secondary)] hover:bg-[var(--x-surface-hover)] hover:text-[var(--x-text)]',
              )}
            >
              <ImageIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Images
            </button>
            <button
              type="button"
              aria-pressed={criteria.hasVideos}
              onClick={() => setCriteria({ hasVideos: !criteria.hasVideos })}
              className={cn(
                'inline-flex h-7 items-center justify-center gap-1 rounded-full border px-2 text-xs font-semibold transition-colors cursor-pointer sm:gap-1.5 sm:px-2.5',
                criteria.hasVideos
                  ? 'border-[var(--x-accent)]/50 bg-[var(--x-accent-soft)] text-[var(--x-accent-text)]'
                  : 'border-transparent text-[var(--x-secondary)] hover:bg-[var(--x-surface-hover)] hover:text-[var(--x-text)]',
              )}
            >
              <Film className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Videos
            </button>
            <button
              type="button"
              aria-pressed={criteria.hasLinks}
              onClick={() => setCriteria({ hasLinks: !criteria.hasLinks })}
              className={cn(
                'inline-flex h-7 items-center justify-center gap-1 rounded-full border px-2 text-xs font-semibold transition-colors cursor-pointer sm:gap-1.5 sm:px-2.5',
                criteria.hasLinks
                  ? 'border-[var(--x-accent)]/50 bg-[var(--x-accent-soft)] text-[var(--x-accent-text)]'
                  : 'border-transparent text-[var(--x-secondary)] hover:bg-[var(--x-surface-hover)] hover:text-[var(--x-text)]',
              )}
            >
              <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Links
            </button>
            <button
              type="button"
              aria-pressed={criteria.untaggedOnly}
              onClick={() => setCriteria({ untaggedOnly: !criteria.untaggedOnly })}
              className={cn(
                'inline-flex h-7 items-center justify-center gap-1 rounded-full border px-2 text-xs font-semibold transition-colors cursor-pointer sm:gap-1.5 sm:px-2.5',
                criteria.untaggedOnly
                  ? 'border-[var(--x-accent)]/50 bg-[var(--x-accent-soft)] text-[var(--x-accent-text)]'
                  : 'border-transparent text-[var(--x-secondary)] hover:bg-[var(--x-surface-hover)] hover:text-[var(--x-text)]',
              )}
            >
              <Tag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Untagged
            </button>
          </div>
        </div>

        {/* Row 2: ClickUp-Style Structured Inline Field Blocks (Author + Non-Native Calendar Date Range) */}
        <div className="grid grid-cols-1 gap-2">
          {/* Author block */}
          <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-[var(--x-border)] bg-[var(--x-input-bg)] px-2.5 py-1.5 sm:flex-row sm:items-center sm:gap-1.5 sm:py-1">
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--x-muted)] sm:border-r sm:border-[var(--x-border)] sm:pr-2">
              <User className="h-3.5 w-3.5" aria-hidden="true" />
              Author
            </span>
            <div className="grid min-w-0 flex-1 grid-cols-2 items-center divide-x divide-[var(--x-border)]">
              <input
                type="text"
                aria-label="Author display name"
                placeholder="Display name…"
                value={criteria.authorDisplayName}
                onChange={(e) => setCriteria({ authorDisplayName: e.currentTarget.value })}
                className="h-7 min-w-0 w-full rounded-l-md bg-transparent px-1.5 text-xs text-[var(--x-text)] placeholder:text-[var(--x-muted)] focus:bg-[var(--x-surface)] focus:outline-none"
              />
              <input
                type="text"
                aria-label="Author @username"
                placeholder="@username"
                value={criteria.authorUsername}
                onChange={(e) => setCriteria({ authorUsername: e.currentTarget.value })}
                className="h-7 min-w-0 w-full rounded-r-md bg-transparent px-2 text-xs text-[var(--x-text)] placeholder:text-[var(--x-muted)] focus:bg-[var(--x-surface)] focus:outline-none"
              />
            </div>
          </div>

          {/* Date Range block with custom Radix Popover + DayPicker calendars */}
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1.5 rounded-xl border border-[var(--x-border)] bg-[var(--x-input-bg)] px-2.5 py-1.5 sm:py-1">
            <span className="inline-flex shrink-0 items-center gap-1.5 border-r border-[var(--x-border)] pr-2 text-[11px] font-bold uppercase tracking-wider text-[var(--x-muted)]">
              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
              Date
            </span>

            <div
              role="group"
              aria-label="Date range field"
              className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-[var(--x-border)] bg-[var(--x-surface)] p-0.5"
            >
              <button
                type="button"
                aria-pressed={criteria.dateTarget === 'tweet'}
                title="Filter by when the post was published on X"
                onClick={() => toggleDateTarget('tweet')}
                className={cn(
                  'rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer',
                  criteria.dateTarget === 'tweet'
                    ? 'bg-[var(--x-accent-soft)] text-[var(--x-accent-text)]'
                    : 'text-[var(--x-muted)] hover:text-[var(--x-text)]',
                )}
              >
                Posted
              </button>
              <button
                type="button"
                aria-pressed={criteria.dateTarget === 'bookmark'}
                title={
                  hasVerifiedBookmarkDates
                    ? 'Filter by when the post was bookmarked on X'
                    : 'Filter by when the bookmark was first synced into this app'
                }
                onClick={() => toggleDateTarget('bookmark')}
                className={cn(
                  'rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer',
                  criteria.dateTarget === 'bookmark'
                    ? 'bg-[var(--x-accent-soft)] text-[var(--x-accent-text)]'
                    : 'text-[var(--x-muted)] hover:text-[var(--x-text)]',
                )}
              >
                {hasVerifiedBookmarkDates ? 'Bookmarked' : 'First synced'}
              </button>
            </div>

            <div className="inline-flex items-center gap-1">
              <DatePicker
                value={criteria.dateFrom}
                onChange={(val) => setCriteria({ dateFrom: val })}
                placeholder="From date"
                ariaLabel="From date"
                hasError={!dateValidation.valid}
              />
              <span className="text-xs text-[var(--x-muted)]" aria-hidden="true">
                →
              </span>
              <DatePicker
                value={criteria.dateTo}
                onChange={(val) => setCriteria({ dateTo: val })}
                placeholder="To date"
                ariaLabel="To date"
                hasError={!dateValidation.valid}
              />
            </div>

            <div className="ml-auto inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => applyDatePreset(7)}
                className="rounded-full border border-[var(--x-border)] px-2 py-0.5 text-[11px] font-semibold text-[var(--x-muted)] transition-colors hover:border-[var(--x-accent)] hover:bg-[var(--x-accent-soft)] hover:text-[var(--x-accent-text)] cursor-pointer"
              >
                7d
              </button>
              <button
                type="button"
                onClick={() => applyDatePreset(30)}
                className="rounded-full border border-[var(--x-border)] px-2 py-0.5 text-[11px] font-semibold text-[var(--x-muted)] transition-colors hover:border-[var(--x-accent)] hover:bg-[var(--x-accent-soft)] hover:text-[var(--x-accent-text)] cursor-pointer"
              >
                30d
              </button>
            </div>
          </div>
        </div>

        {!dateValidation.valid && dateValidation.error && (
          <p role="alert" className="m-0 px-1 text-xs font-medium text-[var(--x-danger)]">
            {dateValidation.error}
          </p>
        )}

        {/* Row 3: Expanded Tag Filter Strip (Header row + full-width wrapping pills) */}
        <div className="flex flex-col gap-2 rounded-xl border border-[var(--x-border)] bg-[var(--x-input-bg)] px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--x-muted)]">
                <TagIcon className="h-3.5 w-3.5" aria-hidden="true" />
                Tags
              </span>
              {criteria.tagIds.length > 0 && !criteria.untaggedOnly && (
                <span className="rounded-full bg-[var(--x-accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--x-accent-text)]">
                  {criteria.tagIds.length} selected
                </span>
              )}
            </div>

            {criteria.tagIds.length > 1 && !criteria.untaggedOnly && (
              <div className="inline-flex shrink-0 items-center gap-1.5">
                <span className="text-[11px] font-semibold text-[var(--x-muted)]">Match:</span>
                <div
                  role="group"
                  aria-label="Multi-tag match mode"
                  className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--x-border)] bg-[var(--x-surface)] p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={criteria.tagMatchMode === 'all'}
                    onClick={() => toggleTagMatchMode('all')}
                    className={cn(
                      'rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer',
                      criteria.tagMatchMode === 'all'
                        ? 'bg-[var(--x-accent-soft)] text-[var(--x-accent-text)]'
                        : 'text-[var(--x-muted)] hover:text-[var(--x-text)]',
                    )}
                  >
                    All (AND)
                  </button>
                  <button
                    type="button"
                    aria-pressed={criteria.tagMatchMode === 'any'}
                    onClick={() => toggleTagMatchMode('any')}
                    className={cn(
                      'rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer',
                      criteria.tagMatchMode === 'any'
                        ? 'bg-[var(--x-accent-soft)] text-[var(--x-accent-text)]'
                        : 'text-[var(--x-muted)] hover:text-[var(--x-text)]',
                    )}
                  >
                    Any (OR)
                  </button>
                </div>
              </div>
            )}
          </div>

          {tags.length === 0 ? (
            <div className="flex items-center gap-2 text-xs text-[var(--x-muted)]">
              <span>No tags created yet</span>
              <button
                type="button"
                onClick={onOpenManageTags}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--x-border-strong)] px-2.5 py-0.5 text-xs font-semibold text-[var(--x-text)] hover:bg-[var(--x-surface-hover)] cursor-pointer"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                Create tag
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {tags.map((tag) => {
                const isSelected = !criteria.untaggedOnly && criteria.tagIds.includes(tag.tagId);
                const count = tagUsageCounts.get(tag.tagId) ?? 0;
                return (
                  <button
                    key={tag.tagId}
                    type="button"
                    disabled={criteria.untaggedOnly}
                    aria-pressed={isSelected}
                    data-tag-color={tag.colorToken}
                    data-active={isSelected ? 'true' : undefined}
                    onClick={() => toggleTagId(tag.tagId)}
                    className="xbm-tag-filter-pill cursor-pointer"
                  >
                    <span className="xbm-tag-dot" aria-hidden="true" />
                    <span>{tag.name}</span>
                    <span className="text-[11px] opacity-70">{count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Row 4: Expanded Sort Pills + Active Filter Count & Clear All */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div role="group" aria-label="Sort order" className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-[var(--x-muted)]">Sort:</span>
            {SORT_OPTIONS.map((opt) => {
              const isSelected = criteria.sortBy === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setCriteria({ sortBy: opt.value })}
                  className={cn(
                    'h-7 rounded-full border px-2.5 text-xs font-semibold transition-colors cursor-pointer',
                    isSelected
                      ? 'border-[var(--x-text)] bg-[var(--x-text)] text-[var(--x-bg)]'
                      : 'border-[var(--x-border)] bg-transparent text-[var(--x-secondary)] hover:bg-[var(--x-surface-hover)] hover:text-[var(--x-text)]',
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {active && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[var(--x-muted)]">
                {activeCount} active {activeCount === 1 ? 'filter' : 'filters'}
              </span>
              <button
                type="button"
                onClick={clearFilters}
                className="rounded-full px-2.5 py-1 text-xs font-bold text-[var(--x-accent-text)] hover:bg-[var(--x-accent-soft)] cursor-pointer"
              >
                Clear all filters
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
