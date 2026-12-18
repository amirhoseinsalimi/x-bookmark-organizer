import { useMemo, useState } from 'react';
import { Undo2 } from 'lucide-react';
import { paginateItems } from '@xbm/shared';
import { useWorkspaceActions, useWorkspaceState } from '../../state/workspace-context.tsx';
import { Button } from '../ui/Button.tsx';
import { cn } from '../ui/cn.ts';

export interface BatchToolbarProps {
  onOpenStagedModal: () => void;
}

export function BatchToolbar({ onOpenStagedModal }: BatchToolbarProps) {
  const {
    filteredItems,
    selectedTweetIds,
    tags,
    preferences,
    page,
    infiniteLoadedCount,
    lastBatchUndo,
  } = useWorkspaceState();
  const {
    selectMany,
    clearSelection,
    batchModifyTags,
    batchSetStaged,
    undoLastBatch,
  } = useWorkspaceActions();

  const [selectedTagId, setSelectedTagId] = useState<string>('');

  const selectedList = useMemo(() => [...selectedTweetIds], [selectedTweetIds]);
  const totalMatching = filteredItems.length;

  const activeSelectedIds = useMemo(() => {
    const activeIds = new Set(
      filteredItems
        .filter((i) => i.bookmark.availabilityStatus === 'Active')
        .map((i) => i.bookmark.tweetId),
    );
    return selectedList.filter((id) => activeIds.has(id));
  }, [filteredItems, selectedList]);

  const currentPageSliceIds = useMemo(() => {
    if (preferences.browseMode === 'infinite') {
      return filteredItems
        .slice(0, Math.min(totalMatching, infiniteLoadedCount))
        .map((i) => i.bookmark.tweetId);
    }
    return paginateItems(filteredItems, page, preferences.pageSize).items.map(
      (i) => i.bookmark.tweetId,
    );
  }, [
    filteredItems,
    totalMatching,
    infiniteLoadedCount,
    preferences.browseMode,
    preferences.pageSize,
    page,
  ]);

  const handleDirectBatchRemoval = async () => {
    if (activeSelectedIds.length > 0) {
      await batchSetStaged(activeSelectedIds, true);
    }
    onOpenStagedModal();
  };

  const hasSelection = selectedList.length > 0;

  return (
    <section
      aria-label="Batch actions"
      className={cn(
        'border-b border-[var(--x-border)] px-3 py-2 transition-colors sm:px-4',
        hasSelection ? 'bg-[var(--x-accent-soft)] border-[var(--x-accent)]/35' : 'bg-[var(--x-bg)]',
      )}
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {preferences.browseMode === 'pagination' && preferences.pageSize !== 'all' && (
              <Button
                size="xs"
                variant="secondary"
                disabled={currentPageSliceIds.length === 0}
                onClick={() => selectMany(currentPageSliceIds)}
              >
                Select all on current page ({currentPageSliceIds.length})
              </Button>
            )}
            {preferences.browseMode === 'infinite' && (
              <Button
                size="xs"
                variant="secondary"
                disabled={currentPageSliceIds.length === 0}
                onClick={() => selectMany(currentPageSliceIds)}
              >
                Select all loaded ({currentPageSliceIds.length})
              </Button>
            )}
            <Button
              size="xs"
              variant="secondary"
              disabled={totalMatching === 0}
              onClick={() => selectMany(filteredItems.map((i) => i.bookmark.tweetId))}
            >
              Select all matching ({totalMatching})
            </Button>
            {hasSelection && (
              <Button size="xs" variant="ghost" onClick={() => clearSelection(true)}>
                Clear selection ({selectedList.length})
              </Button>
            )}
          </div>

          {lastBatchUndo && (
            <Button size="xs" variant="primary" onClick={() => void undoLastBatch()}>
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              Undo last batch action
            </Button>
          )}
        </div>

        {hasSelection && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-extrabold text-[var(--x-accent-text)]">
              {selectedList.length} selected:
            </span>

            {tags.length > 0 && (
              <>
                <select
                  aria-label="Choose tag for batch action"
                  value={selectedTagId}
                  onChange={(e) => setSelectedTagId(e.currentTarget.value)}
                  className="h-7 rounded-full border border-[var(--x-border-strong)] bg-[var(--x-bg)] px-2.5 text-xs font-medium text-[var(--x-text)]"
                >
                  <option value="">Pick tag…</option>
                  {tags.map((t) => (
                    <option key={t.tagId} value={t.tagId}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <Button
                  size="xs"
                  variant="primary"
                  disabled={!selectedTagId}
                  onClick={() => {
                    if (selectedTagId) {
                      void batchModifyTags(selectedList, selectedTagId, 'add');
                    }
                  }}
                >
                  Add tag
                </Button>
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={!selectedTagId}
                  onClick={() => {
                    if (selectedTagId) {
                      void batchModifyTags(selectedList, selectedTagId, 'remove');
                    }
                  }}
                >
                  Remove tag
                </Button>
              </>
            )}

            <Button
              size="xs"
              variant="secondary"
              onClick={() => void batchSetStaged(selectedList, true)}
            >
              Stage for removal
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => void batchSetStaged(selectedList, false)}
            >
              Unstage
            </Button>

            <Button
              size="xs"
              variant="danger"
              disabled={activeSelectedIds.length === 0}
              onClick={() => void handleDirectBatchRemoval()}
            >
              Remove from X Bookmarks
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
