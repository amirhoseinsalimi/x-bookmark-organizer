import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search, Tag, X } from 'lucide-react';
import { validateTagName, type TagEntity } from '@xbm/shared';
import { Button } from '../ui/Button.tsx';
import { Checkbox } from '../ui/Checkbox.tsx';
import { cn } from '../ui/cn.ts';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover.tsx';

export interface TagPickerProps {
  triggerLabel: string;
  triggerDataTweetId?: string;
  allTags: readonly TagEntity[];
  assignedTagIds: readonly string[];
  onToggleTag: (tagId: string, assign: boolean) => Promise<void>;
  onCreateAndAssign: (name: string) => Promise<void>;
}

export function TagPicker({
  triggerLabel,
  triggerDataTweetId,
  allTags,
  assignedTagIds,
  onToggleTag,
  onCreateAndAssign,
}: TagPickerProps) {
  const idPrefix = useId();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [opened, setOpened] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [newName, setNewName] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredTags = useMemo(
    () =>
      normalizedQuery
        ? allTags.filter((tag) => tag.name.toLowerCase().includes(normalizedQuery))
        : allTags,
    [allTags, normalizedQuery],
  );

  const clampedHighlightedIndex =
    filteredTags.length === 0 ? -1 : Math.min(highlightedIndex, filteredTags.length - 1);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [normalizedQuery, filteredTags.length]);

  useEffect(() => {
    if (!opened || clampedHighlightedIndex < 0) return;
    const row = rowRefs.current[clampedHighlightedIndex];
    if (row && typeof row.scrollIntoView === 'function') {
      row.scrollIntoView({ block: 'nearest' });
    }
  }, [opened, clampedHighlightedIndex]);

  const refocusSearchInput = () => {
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  };

  const handleOpenChange = (next: boolean) => {
    setOpened(next);
    if (!next) {
      setSearchQuery('');
      setHighlightedIndex(0);
      setError(null);
    }
  };

  const handleQuickCreate = async (candidateName = newName, fromSearch = false) => {
    const check = validateTagName(candidateName, allTags);
    if (!check.ok) {
      setError(check.error ?? 'Invalid tag name.');
      return;
    }
    setError(null);
    await onCreateAndAssign(check.sanitizedName);
    if (fromSearch) {
      setSearchQuery('');
      setHighlightedIndex(0);
      refocusSearchInput();
    } else {
      setNewName('');
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (filteredTags.length === 0) return;
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % filteredTags.length);
      return;
    }

    if (e.key === 'ArrowUp') {
      if (filteredTags.length === 0) return;
      e.preventDefault();
      setHighlightedIndex((prev) => (prev - 1 + filteredTags.length) % filteredTags.length);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredTags.length > 0 && clampedHighlightedIndex >= 0) {
        const targetTag = filteredTags[clampedHighlightedIndex];
        if (!targetTag) return;
        const isAssigned = assignedTagIds.includes(targetTag.tagId);
        setError(null);
        void onToggleTag(targetTag.tagId, !isAssigned).then(() => {
          setSearchQuery('');
          setHighlightedIndex(0);
          refocusSearchInput();
        });
        return;
      }

      if (normalizedQuery.length > 0) {
        void handleQuickCreate(searchQuery, true);
      }
    }
  };

  const canCreateFromSearch =
    normalizedQuery.length > 0 &&
    filteredTags.length === 0 &&
    validateTagName(searchQuery, allTags).ok;

  return (
    <Popover open={opened} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={triggerLabel}
          data-tag-picker-trigger={triggerDataTweetId}
          className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-[var(--x-muted)] transition-colors hover:bg-[var(--x-accent-soft)] hover:text-[var(--x-accent-text)] cursor-pointer"
        >
          <Tag className="h-4 w-4" aria-hidden="true" />
          <span>Tags{assignedTagIds.length > 0 ? ` (${assignedTagIds.length})` : ''}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          searchInputRef.current?.focus();
        }}
        className="w-[280px]"
      >
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold text-[var(--x-text)]">Assign tags</div>
            <span className="text-[10px] font-medium text-[var(--x-muted)]">
              ↑↓ navigate · ↵ toggle/create
            </span>
          </div>

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--x-muted)]"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="search"
              placeholder={allTags.length > 0 ? 'Search or create tag...' : 'Type a tag name & press Enter...'}
              aria-label="Search tags"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.currentTarget.value);
                if (error) setError(null);
              }}
              onKeyDown={handleSearchKeyDown}
              className="h-8 w-full rounded-full border border-[var(--x-border-strong)] bg-[var(--x-input-bg)] pl-8 pr-7 text-xs text-[var(--x-text)] placeholder:text-[var(--x-muted)] focus:border-[var(--x-accent)] focus:outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                aria-label="Clear tag search"
                onClick={() => {
                  setSearchQuery('');
                  refocusSearchInput();
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[var(--x-muted)] transition-colors hover:bg-[var(--x-surface-hover)] hover:text-[var(--x-text)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {allTags.length === 0 && normalizedQuery.length === 0 ? (
            <p className="m-0 text-xs text-[var(--x-muted)]">
              No tags yet. Type a name above and press Enter to create and assign it.
            </p>
          ) : filteredTags.length === 0 ? (
            <div className="flex flex-col gap-1.5 rounded-xl border border-dashed border-[var(--x-border-strong)] bg-[var(--x-surface)] px-2.5 py-2">
              <p className="m-0 text-xs text-[var(--x-muted)]">
                No tags match &ldquo;{searchQuery.trim()}&rdquo;.
              </p>
              {canCreateFromSearch && (
                <button
                  type="button"
                  onClick={() => void handleQuickCreate(searchQuery, true)}
                  className="inline-flex w-fit items-center gap-1.5 text-xs font-semibold text-[var(--x-accent-text)] transition-colors hover:text-[var(--x-accent-hover)] hover:underline cursor-pointer"
                >
                  <span>Create &ldquo;{searchQuery.trim()}&rdquo; and assign</span>
                  <CornerDownLeft className="h-3 w-3 shrink-0" aria-hidden="true" />
                </button>
              )}
            </div>
          ) : (
            <div
              role="list"
              aria-label="Available tags"
              className="flex max-h-48 flex-col gap-1 overflow-y-auto px-1 py-1"
            >
              {filteredTags.map((tag, idx) => {
                const checked = assignedTagIds.includes(tag.tagId);
                const isHighlighted = idx === clampedHighlightedIndex;
                const checkId = `${idPrefix}-${tag.tagId}`;
                return (
                  <div
                    key={tag.tagId}
                    role="listitem"
                    ref={(el) => {
                      rowRefs.current[idx] = el;
                    }}
                    data-highlighted={isHighlighted ? 'true' : undefined}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-lg px-1.5 py-1 transition-colors',
                      isHighlighted &&
                        'bg-[var(--x-surface-hover)] ring-1 ring-inset ring-[var(--x-accent)]/45',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Checkbox
                        id={checkId}
                        checked={checked}
                        onCheckedChange={(next) => {
                          void onToggleTag(tag.tagId, next);
                          refocusSearchInput();
                        }}
                      />
                      <label htmlFor={checkId} className="min-w-0 cursor-pointer truncate">
                        <span className="xbm-tag-chip" data-tag-color={tag.colorToken}>
                          {tag.name}
                        </span>
                      </label>
                    </div>
                    {isHighlighted && (
                      <CornerDownLeft
                        className="h-3 w-3 shrink-0 text-[var(--x-muted)]"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-start gap-1.5 pt-1">
            <div className="min-w-0 flex-1">
              <input
                type="text"
                placeholder="New tag name"
                aria-label="New tag name"
                value={newName}
                onChange={(e) => {
                  setNewName(e.currentTarget.value);
                  if (error) setError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleQuickCreate();
                  }
                }}
                className="h-8 w-full rounded-full border border-[var(--x-border-strong)] bg-[var(--x-input-bg)] px-3 text-xs text-[var(--x-text)] placeholder:text-[var(--x-muted)] focus:border-[var(--x-accent)] focus:outline-none"
              />
              {error && <p className="mt-1 mb-0 text-[11px] text-[var(--x-danger)]">{error}</p>}
            </div>
            <Button size="xs" variant="primary" onClick={() => void handleQuickCreate()}>
              Add
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
