import { useId, useMemo, useState } from 'react';
import { Search, Tag, X } from 'lucide-react';
import { validateTagName, type TagEntity } from '@xbm/shared';
import { Button } from '../ui/Button.tsx';
import { Checkbox } from '../ui/Checkbox.tsx';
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
  const [opened, setOpened] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredTags = useMemo(
    () =>
      normalizedQuery
        ? allTags.filter((tag) => tag.name.toLowerCase().includes(normalizedQuery))
        : allTags,
    [allTags, normalizedQuery],
  );

  const handleOpenChange = (next: boolean) => {
    setOpened(next);
    if (!next) {
      setSearchQuery('');
      setError(null);
    }
  };

  const handleQuickCreate = async (candidateName = newName) => {
    const check = validateTagName(candidateName, allTags);
    if (!check.ok) {
      setError(check.error ?? 'Invalid tag name.');
      return;
    }
    setError(null);
    await onCreateAndAssign(check.sanitizedName);
    if (candidateName === newName) {
      setNewName('');
    } else {
      setSearchQuery('');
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
      <PopoverContent align="start" className="w-[270px]">
        <div className="flex flex-col gap-2.5">
          <div className="text-xs font-bold text-[var(--x-text)]">Assign tags</div>

          {allTags.length > 0 && (
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--x-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                placeholder="Search tags..."
                aria-label="Search tags"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.currentTarget.value)}
                className="h-8 w-full rounded-full border border-[var(--x-border-strong)] bg-[var(--x-input-bg)] pl-8 pr-7 text-xs text-[var(--x-text)] placeholder:text-[var(--x-muted)] focus:border-[var(--x-accent)] focus:outline-none [&::-webkit-search-cancel-button]:hidden"
              />
              {searchQuery.length > 0 && (
                <button
                  type="button"
                  aria-label="Clear tag search"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[var(--x-muted)] transition-colors hover:bg-[var(--x-surface-hover)] hover:text-[var(--x-text)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {allTags.length === 0 ? (
            <p className="m-0 text-xs text-[var(--x-muted)]">
              No tags yet. Create your first tag below.
            </p>
          ) : filteredTags.length === 0 ? (
            <div className="flex flex-col gap-1.5 py-1">
              <p className="m-0 text-xs text-[var(--x-muted)]">
                No tags match &ldquo;{searchQuery.trim()}&rdquo;.
              </p>
              {canCreateFromSearch && (
                <button
                  type="button"
                  onClick={() => void handleQuickCreate(searchQuery)}
                  className="w-fit text-xs font-semibold text-[var(--x-accent-text)] transition-colors hover:text-[var(--x-accent-hover)] hover:underline cursor-pointer"
                >
                  Create &ldquo;{searchQuery.trim()}&rdquo; and assign
                </button>
              )}
            </div>
          ) : (
            <div className="flex max-h-44 flex-col gap-2 overflow-y-auto pr-1">
              {filteredTags.map((tag) => {
                const checked = assignedTagIds.includes(tag.tagId);
                const checkId = `${idPrefix}-${tag.tagId}`;
                return (
                  <div key={tag.tagId} className="flex items-center gap-2">
                    <Checkbox
                      id={checkId}
                      checked={checked}
                      onCheckedChange={(next) => void onToggleTag(tag.tagId, next)}
                    />
                    <label htmlFor={checkId} className="cursor-pointer">
                      <span className="xbm-tag-chip" data-tag-color={tag.colorToken}>
                        {tag.name}
                      </span>
                    </label>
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
