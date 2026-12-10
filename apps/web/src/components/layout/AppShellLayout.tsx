import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Download,
  Filter,
  Keyboard,
  Loader2,
  RefreshCw,
  Tag,
  Trash2,
} from 'lucide-react';
import {
  buildCanonicalTweetUrl,
  paginateItems,
  type StatusFilterOption,
  type ThemePreference,
} from '@xbm/shared';
import { isBackupStale } from '../../storage/indexeddb-repository.ts';
import { useWorkspaceActions, useWorkspaceState } from '../../state/workspace-context.tsx';
import { APP_VERSION } from '../../version.ts';
import { ImportExportPanel } from '../backup/ImportExportPanel.tsx';
import { BatchToolbar } from '../batch/BatchToolbar.tsx';
import { BookmarkList } from '../bookmarks/BookmarkList.tsx';
import { appendHashtagToSearchQuery, RichTweetText } from '../bookmarks/RichTweetText.tsx';
import { ConfirmAlertDialog } from '../common/ConfirmAlertDialog.tsx';
import { KeyboardShortcutsModal } from '../common/KeyboardShortcutsModal.tsx';
import { countActiveFilterDimensions, FilterDock } from '../filters/FilterDock.tsx';
import { StagedRemovalView } from '../removal/StagedRemovalView.tsx';
import { SyncPanel } from '../sync/SyncPanel.tsx';
import { TagManagerModal } from '../tags/TagManagerModal.tsx';
import { Alert } from '../ui/Alert.tsx';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { cn } from '../ui/cn.ts';
import { Switch } from '../ui/Switch.tsx';
import { UserAvatar } from '../ui/UserAvatar.tsx';

function applyDocumentColorScheme(theme: ThemePreference): void {
  if (typeof document === 'undefined') return;
  const prefersDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const resolved = theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme;
  document.documentElement.setAttribute('data-theme', resolved);
  document.documentElement.classList.toggle('dark', resolved === 'dark');
  document.documentElement.style.colorScheme = resolved;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

export function AppShellLayout() {
  const {
    accounts,
    activeAccountId,
    bookmarks,
    filteredItems,
    tags,
    criteria,
    preferences,
    page,
    infiniteLoadedCount,
    lastBatchUndo,
    stagedCount,
    unavailableCount,
    extensionConnected,
    extensionVersion,
    captureJob,
    startingCapture,
    importingBackup,
    accountMismatchPrompt,
    statusMessage,
    alertMessage,
  } = useWorkspaceState();
  const {
    switchAccount,
    resolveAccountMismatch,
    setTheme,
    setPrivacyMode,
    deleteUnavailableLocally,
    setCriteria,
    loadMoreInfinite,
    toggleSelect,
    toggleStageForRemoval,
    undoLastBatch,
    startCapture,
    stopActiveJob,
    clearAlert,
  } = useWorkspaceActions();

  const appRootRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const summaryHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const pendingGChordRef = useRef(false);
  const gChordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [tagsModalOpen, setTagsModalOpen] = useState(false);
  const [stagedModalOpen, setStagedModalOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);
  const [cleanupDialogOpen, setCleanupDialogOpen] = useState(false);
  const [filterDockCollapsed, setFilterDockCollapsed] = useState(false);
  const [focusedTweetId, setFocusedTweetId] = useState<string | null>(null);

  // Sync theme & live OS prefers-color-scheme changes (FR-APP-001, QA m-02)
  useEffect(() => {
    applyDocumentColorScheme(preferences.theme);
    if (
      preferences.theme !== 'system' ||
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyDocumentColorScheme('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [preferences.theme]);

  // Mark background #app-root inert whenever a modal/alertdialog is open (NFR-A11Y-005, QA M-02)
  const anyModalOpen =
    tagsModalOpen ||
    stagedModalOpen ||
    syncModalOpen ||
    backupModalOpen ||
    shortcutsModalOpen ||
    cleanupDialogOpen ||
    accountMismatchPrompt !== null;

  useEffect(() => {
    const el = appRootRef.current;
    if (!el) return;
    if (anyModalOpen) {
      el.setAttribute('inert', '');
      (el as HTMLElement & { inert?: boolean }).inert = true;
    } else {
      el.removeAttribute('inert');
      (el as HTMLElement & { inert?: boolean }).inert = false;
    }
  }, [anyModalOpen]);

  const visibleSlice = useMemo(() => {
    if (preferences.browseMode === 'infinite') {
      return filteredItems.slice(0, Math.min(filteredItems.length, infiniteLoadedCount));
    }
    return paginateItems(filteredItems, page, preferences.pageSize).items;
  }, [filteredItems, infiniteLoadedCount, page, preferences.browseMode, preferences.pageSize]);

  // Clear keyboard focus if the focused tweet leaves the visible slice
  useEffect(() => {
    if (focusedTweetId && !visibleSlice.some((item) => item.bookmark.tweetId === focusedTweetId)) {
      setFocusedTweetId(null);
    }
  }, [focusedTweetId, visibleSlice]);

  const isCapturing = captureJob?.status === 'running';
  const isSyncBusy = startingCapture || isCapturing;

  // Global X/Vim-style keyboard shortcuts (FR-BRW-002)
  useEffect(() => {
    const clearGChord = () => {
      pendingGChordRef.current = false;
      if (gChordTimerRef.current !== null) {
        clearTimeout(gChordTimerRef.current);
        gChordTimerRef.current = null;
      }
    };

    const hasOpenOverlay = () =>
      anyModalOpen ||
      Boolean(
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]',
        ),
      );

    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        if (anyModalOpen) return;
        event.preventDefault();
        clearGChord();
        setFilterDockCollapsed(false);
        searchInputRef.current?.focus();
        return;
      }

      if (isTypingTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      // ? toggles the Keyboard Shortcuts help modal
      if (event.key === '?') {
        if (shortcutsModalOpen) {
          event.preventDefault();
          clearGChord();
          setShortcutsModalOpen(false);
          return;
        }
        if (!hasOpenOverlay()) {
          event.preventDefault();
          clearGChord();
          setShortcutsModalOpen(true);
        }
        return;
      }

      if (hasOpenOverlay()) {
        clearGChord();
        return;
      }

      if (event.key === 'Escape') {
        clearGChord();
        if (focusedTweetId !== null) {
          setFocusedTweetId(null);
        }
        return;
      }

      const lowerKey = event.key.toLowerCase();

      // Handle second key of "g <key>" navigation chord
      if (pendingGChordRef.current) {
        clearGChord();
        if (event.shiftKey) return;
        if (lowerKey === 'b') {
          event.preventDefault();
          setCriteria({ statusFilter: 'all' });
        } else if (lowerKey === 'a') {
          event.preventDefault();
          setCriteria({ statusFilter: 'Active' });
        } else if (lowerKey === 's') {
          event.preventDefault();
          setStagedModalOpen(true);
        } else if (lowerKey === 't') {
          event.preventDefault();
          setTagsModalOpen(true);
        } else if (lowerKey === 'y') {
          event.preventDefault();
          setSyncModalOpen(true);
        } else if (lowerKey === 'e') {
          event.preventDefault();
          setBackupModalOpen(true);
        }
        return;
      }

      if (event.shiftKey) {
        if (lowerKey === 't') {
          event.preventDefault();
          const nextTheme: ThemePreference =
            preferences.theme === 'system'
              ? 'light'
              : preferences.theme === 'light'
                ? 'dark'
                : 'system';
          void setTheme(nextTheme);
        }
        return;
      }

      if (lowerKey === 'g') {
        pendingGChordRef.current = true;
        gChordTimerRef.current = setTimeout(() => {
          pendingGChordRef.current = false;
          gChordTimerRef.current = null;
        }, 1000);
        return;
      }

      if (event.key === '/') {
        event.preventDefault();
        setFilterDockCollapsed(false);
        searchInputRef.current?.focus();
        return;
      }

      if (lowerKey === 'f') {
        event.preventDefault();
        setFilterDockCollapsed((v) => !v);
        return;
      }

      if (lowerKey === 'p') {
        event.preventDefault();
        void setPrivacyMode(!preferences.privacyMode);
        return;
      }

      if (event.key === '.') {
        event.preventDefault();
        if (extensionConnected && !isSyncBusy) {
          void startCapture('quick_sync');
        } else {
          setSyncModalOpen(true);
        }
        return;
      }

      if (lowerKey === 'z') {
        if (lastBatchUndo) {
          event.preventDefault();
          void undoLastBatch();
        }
        return;
      }

      if (lowerKey === 'j' || lowerKey === 'k') {
        if (visibleSlice.length === 0) return;
        event.preventDefault();
        const curIdx = focusedTweetId
          ? visibleSlice.findIndex((item) => item.bookmark.tweetId === focusedTweetId)
          : -1;
        let nextIdx: number;
        if (lowerKey === 'j') {
          nextIdx = curIdx === -1 ? 0 : Math.min(visibleSlice.length - 1, curIdx + 1);
          if (
            preferences.browseMode === 'infinite' &&
            nextIdx >= visibleSlice.length - 3 &&
            visibleSlice.length < filteredItems.length
          ) {
            loadMoreInfinite();
          }
        } else {
          nextIdx = curIdx <= 0 ? 0 : curIdx - 1;
        }
        const nextItem = visibleSlice[nextIdx];
        if (nextItem) {
          setFocusedTweetId(nextItem.bookmark.tweetId);
        }
        return;
      }

      // Focused bookmark actions
      if (!focusedTweetId) return;
      const focusedItem = visibleSlice.find((item) => item.bookmark.tweetId === focusedTweetId);
      if (!focusedItem) return;

      if (lowerKey === 'x') {
        event.preventDefault();
        toggleSelect(focusedTweetId);
      } else if (lowerKey === 'd') {
        event.preventDefault();
        const isStaged = Boolean(focusedItem.annotation?.stagedForRemoval);
        void toggleStageForRemoval(focusedTweetId, !isStaged);
      } else if (lowerKey === 't') {
        event.preventDefault();
        const trigger = document.querySelector<HTMLButtonElement>(
          `[data-tag-picker-trigger="${focusedTweetId}"]`,
        );
        trigger?.click();
      } else if (lowerKey === 'o') {
        event.preventDefault();
        const mediaTrigger = document.querySelector<HTMLButtonElement>(
          `[data-media-expand-trigger="${focusedTweetId}"]`,
        );
        if (mediaTrigger) {
          mediaTrigger.click();
        } else {
          const loadMediaBtn = document.querySelector<HTMLButtonElement>(
            `[data-tweet-id="${focusedTweetId}"] button[aria-label^="Load media for bookmark"]`,
          );
          loadMediaBtn?.click();
        }
      } else if (lowerKey === 'v') {
        event.preventDefault();
        const url = buildCanonicalTweetUrl(
          focusedItem.bookmark.tweetId,
          focusedItem.bookmark.authorUsername,
        );
        if (url) {
          window.open(url, '_blank', 'noopener,noreferrer');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      clearGChord();
    };
  }, [
    anyModalOpen,
    shortcutsModalOpen,
    focusedTweetId,
    visibleSlice,
    filteredItems.length,
    preferences.browseMode,
    preferences.privacyMode,
    preferences.theme,
    extensionConnected,
    isSyncBusy,
    lastBatchUndo,
    setCriteria,
    setPrivacyMode,
    setTheme,
    startCapture,
    undoLastBatch,
    loadMoreInfinite,
    toggleSelect,
    toggleStageForRemoval,
  ]);

  const activeAccount = accounts.find((a) => a.accountId === activeAccountId) ?? null;
  const backupStale = isBackupStale(
    bookmarks.length,
    activeAccount?.lastExportedAt ?? preferences.lastExportedAt,
  );

  const activeCount = useMemo(
    () => bookmarks.filter((b) => b.availabilityStatus === 'Active').length,
    [bookmarks],
  );

  const activeFilterCount = countActiveFilterDimensions(criteria);

  const statusTabs: readonly { value: StatusFilterOption; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: bookmarks.length },
    { value: 'Active', label: 'Active', count: activeCount },
    { value: 'Staged', label: 'Staged', count: stagedCount },
    { value: 'Unavailable', label: 'Unavailable', count: unavailableCount },
  ];

  const handleHashtagClick = (hashtag: string) => {
    setFilterDockCollapsed(false);
    setCriteria({
      searchQuery: appendHashtagToSearchQuery(criteria.searchQuery, hashtag),
    });
  };

  return (
    <>
      <div
        id="app-root"
        ref={appRootRef}
        className="mx-auto grid min-h-screen max-w-[1096px] grid-cols-1 justify-center md:grid-cols-[248px_minmax(0,600px)] xl:grid-cols-[248px_600px_248px]"
      >
        {/* Persistent root ARIA live regions mounted at startup (NFR-A11Y-006) */}
        <div role="status" aria-live="polite" aria-atomic="true" className="xbm-sr-only">
          {statusMessage}
        </div>
        <div role="alert" aria-live="assertive" aria-atomic="true" className="xbm-sr-only">
          {alertMessage ?? ''}
        </div>

        {/* ================================================================
            X-Faithful Left Navigation Rail
            ================================================================ */}
        <nav
          aria-label="Workspace navigation"
          className="flex flex-col justify-between gap-4 border-b border-[var(--x-border)] px-3 py-3 md:sticky md:top-0 md:h-screen md:overflow-y-auto md:border-b-0 md:px-4 md:py-3"
        >
          <div className="flex flex-col gap-1">
            {/* Brand Header */}
            <div className="mb-1 flex items-center justify-between px-2 py-1">
              <div className="inline-flex items-center gap-2.5">
                <img
                  src="/favicon.svg"
                  width={28}
                  height={28}
                  alt=""
                  aria-hidden="true"
                  className="h-7 w-7 shrink-0"
                />
                <span className="text-sm font-bold tracking-tight text-[var(--x-muted)]">
                  Bookmarks
                </span>
              </div>
            </div>

            {/* Primary Nav Items */}
            <div className="flex flex-row flex-wrap gap-1 md:flex-col">
              <button
                type="button"
                onClick={() => setCriteria({ statusFilter: 'all' })}
                className={cn(
                  'inline-flex items-center gap-3.5 rounded-full px-3.5 py-2.5 text-[16px] transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer md:w-fit',
                  criteria.statusFilter === 'all'
                    ? 'font-bold text-[var(--x-text)]'
                    : 'font-normal text-[var(--x-text)]/90',
                )}
              >
                <Bookmark
                  className={cn('h-5 w-5 shrink-0', criteria.statusFilter === 'all' && 'fill-current')}
                  aria-hidden="true"
                />
                <span>Bookmarks</span>
              </button>

              <button
                type="button"
                aria-label={`Staged (${stagedCount})`}
                onClick={() => setStagedModalOpen(true)}
                className="inline-flex items-center gap-3.5 rounded-full px-3.5 py-2.5 text-[16px] text-[var(--x-text)]/90 transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer md:w-fit"
              >
                <Trash2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>Staged</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-bold',
                    stagedCount > 0
                      ? 'bg-[var(--x-danger)] text-white'
                      : 'bg-[var(--x-surface-elevated)] text-[var(--x-muted)]',
                  )}
                >
                  {stagedCount}
                </span>
              </button>

              <button
                type="button"
                aria-label="Manage Tags"
                onClick={() => setTagsModalOpen(true)}
                className="inline-flex items-center gap-3.5 rounded-full px-3.5 py-2.5 text-[16px] text-[var(--x-text)]/90 transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer md:w-fit"
              >
                <Tag className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>Manage Tags</span>
                {tags.length > 0 && (
                  <span
                    aria-hidden="true"
                    className="inline-flex min-w-5 items-center justify-center rounded-full bg-[var(--x-surface-elevated)] px-1.5 py-0.5 text-[11px] font-bold text-[var(--x-muted)]"
                  >
                    {tags.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                aria-label="Sync & Extension"
                onClick={() => setSyncModalOpen(true)}
                className="inline-flex items-center gap-3.5 rounded-full px-3.5 py-2.5 text-[16px] text-[var(--x-text)]/90 transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer md:w-fit"
              >
                <RefreshCw
                  className={cn(
                    'h-5 w-5 shrink-0',
                    isSyncBusy && 'animate-spin text-[var(--x-accent-text)]',
                  )}
                  aria-hidden="true"
                />
                <span>Sync &amp; Extension</span>
                {extensionConnected && (
                  <span
                    aria-hidden="true"
                    title="Extension connected"
                    className="h-2 w-2 rounded-full bg-[var(--x-success)]"
                  />
                )}
              </button>

              <button
                type="button"
                onClick={() => setBackupModalOpen(true)}
                className="inline-flex items-center gap-3.5 rounded-full px-3.5 py-2.5 text-[16px] text-[var(--x-text)]/90 transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer md:w-fit"
              >
                <Download className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{backupStale ? 'Backup (Due)' : 'Backup & Restore'}</span>
              </button>

              {unavailableCount > 0 && (
                <button
                  type="button"
                  onClick={() => setCleanupDialogOpen(true)}
                  className="inline-flex items-center gap-3 rounded-full px-3.5 py-2 text-sm font-semibold text-[var(--x-danger)] transition-colors hover:bg-[var(--x-danger-soft)] cursor-pointer md:w-fit"
                >
                  <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Delete Unavailable ({unavailableCount})</span>
                </button>
              )}
            </div>

            {/* X-style Primary Pill CTA Button */}
            <Button
              variant="cta"
              size="md"
              onClick={() => setSyncModalOpen(true)}
              className="mt-3 hidden h-11 w-full text-[15px] md:inline-flex"
            >
              <RefreshCw
                className={cn('h-4 w-4', isSyncBusy && 'animate-spin')}
                aria-hidden="true"
              />
              {isCapturing
                ? `Syncing… (${captureJob.capturedCount})`
                : startingCapture
                  ? 'Starting sync…'
                  : 'Sync Bookmarks'}
            </Button>
          </div>

          {/* Bottom Utility Controls + Account Pill */}
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--x-border)] bg-[var(--x-surface)] p-3">
              {/* Extension connection status */}
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-xs font-medium text-[var(--x-secondary)]">Extension</span>
                {extensionConnected ? (
                  <Badge tone="success">Connected</Badge>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSyncModalOpen(true)}
                    className="inline-flex min-h-7 items-center gap-1 rounded-full border border-[var(--x-danger)]/45 bg-[var(--x-danger-soft)] px-2.5 text-[11px] font-bold text-[var(--x-danger)] transition-colors hover:bg-[var(--x-danger)] hover:text-white cursor-pointer"
                  >
                    Connect
                  </button>
                )}
              </div>

              {/* Privacy Mode Switch */}
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="xbm-privacy-switch"
                  className="cursor-pointer text-xs font-medium text-[var(--x-secondary)]"
                >
                  Privacy Mode
                </label>
                <Switch
                  id="xbm-privacy-switch"
                  checked={preferences.privacyMode}
                  onCheckedChange={(checked) => void setPrivacyMode(checked)}
                />
              </div>

              {/* Appearance Theme Segmented Selector */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--x-secondary)]">Theme</span>
                <div
                  role="group"
                  aria-label="Appearance theme"
                  className="inline-flex items-center rounded-full border border-[var(--x-border)] bg-[var(--x-input-bg)] p-0.5"
                >
                  {(['system', 'light', 'dark'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={preferences.theme === mode}
                      onClick={() => void setTheme(mode)}
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize transition-colors cursor-pointer',
                        preferences.theme === mode
                          ? 'bg-[var(--x-surface-elevated)] text-[var(--x-text)]'
                          : 'text-[var(--x-muted)] hover:text-[var(--x-text)]',
                      )}
                    >
                      {mode === 'system' ? 'Auto' : mode}
                    </button>
                  ))}
                </div>
              </div>

              {/* Keyboard Shortcuts Hint */}
              <button
                type="button"
                onClick={() => setShortcutsModalOpen(true)}
                className="flex w-full items-center justify-between gap-2 rounded-xl px-1 py-0.5 text-xs font-medium text-[var(--x-secondary)] transition-colors hover:text-[var(--x-text)] cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Keyboard className="h-3.5 w-3.5 text-[var(--x-muted)]" aria-hidden="true" />
                  <span>Shortcuts</span>
                </span>
                <kbd className="inline-flex min-w-5 items-center justify-center rounded border border-[var(--x-border-strong)] bg-[var(--x-input-bg)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--x-muted)]">
                  ?
                </kbd>
              </button>
            </div>

            {/* Bottom Account Workspace Pill */}
            {activeAccount && (
              <div className="flex items-center gap-2.5 rounded-full px-2.5 py-2 transition-colors hover:bg-[var(--x-surface-hover)]">
                <UserAvatar
                  avatarUrl={activeAccount.avatarUrl}
                  displayName={activeAccount.displayName}
                  username={activeAccount.username}
                  privacyMode={preferences.privacyMode}
                  size="md"
                  fallbackChar="X"
                />
                <div className="min-w-0 flex-1">
                  {accounts.length > 1 ? (
                    <select
                      aria-label="Active X account workspace"
                      value={activeAccountId ?? ''}
                      onChange={(e) => {
                        if (e.currentTarget.value) void switchAccount(e.currentTarget.value);
                      }}
                      className="w-full rounded-lg border border-[var(--x-border)] bg-[var(--x-surface)] px-2 py-1 text-xs font-semibold text-[var(--x-text)]"
                    >
                      {accounts.map((a) => (
                        <option key={a.accountId} value={a.accountId}>
                          {a.username ? `@${a.username}` : a.accountId}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <>
                      <div className="truncate text-sm font-bold text-[var(--x-text)]">
                        {activeAccount.displayName || activeAccount.username || 'X Account'}
                      </div>
                      <div className="truncate text-xs text-[var(--x-muted)]">
                        {activeAccount.username ? `@${activeAccount.username}` : activeAccount.accountId}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-2.5 text-[11px] font-medium text-[var(--x-muted)]">
              <span>App v{APP_VERSION}</span>
              {extensionConnected && extensionVersion && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Extension v{extensionVersion}</span>
                </>
              )}
            </div>
          </div>
        </nav>

        {/* ================================================================
            Center X Timeline Column (Hairline Borders + Sticky Tabs + Dock)
            ================================================================ */}
        <div className="flex min-w-0 flex-col md:border-x md:border-[var(--x-border)]">
          {/* Sticky X Frosted Header & Blue-Underlined Status Tabs */}
          <header className="sticky top-0 z-20 border-b border-[var(--x-border)] bg-[var(--x-bg-sticky)] backdrop-blur-md">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-2.5 pb-1">
              <div className="flex items-baseline gap-2.5">
                <h1 className="m-0 text-lg font-extrabold tracking-tight text-[var(--x-text)]">
                  X Bookmark Organizer
                </h1>
                {activeAccount?.username && (
                  <span className="text-xs text-[var(--x-muted)]">@{activeAccount.username}</span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Keyboard shortcuts"
                  title="Keyboard shortcuts (?)"
                  onClick={() => setShortcutsModalOpen(true)}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--x-border-strong)] bg-[var(--x-surface)] px-2.5 text-xs font-semibold text-[var(--x-muted)] transition-colors hover:bg-[var(--x-surface-hover)] hover:text-[var(--x-text)] cursor-pointer"
                >
                  <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
                  <kbd className="font-mono text-[11px] font-bold">?</kbd>
                </button>

                <button
                  type="button"
                  aria-expanded={!filterDockCollapsed}
                  onClick={() => setFilterDockCollapsed((v) => !v)}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors cursor-pointer',
                    activeFilterCount > 0
                      ? 'border-[var(--x-accent)]/60 bg-[var(--x-accent-soft)] text-[var(--x-accent-text)]'
                      : 'border-[var(--x-border-strong)] bg-[var(--x-surface)] text-[var(--x-text)] hover:bg-[var(--x-surface-hover)]',
                  )}
                >
                  <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{activeFilterCount > 0 ? `Filters (${activeFilterCount})` : 'Filters'}</span>
                </button>
              </div>
            </div>

            {/* X-style Underlined Status Tabs */}
            <div role="tablist" aria-label="Bookmark status" className="flex items-stretch px-1">
              {statusTabs.map((tab) => {
                const isSelected = criteria.statusFilter === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setCriteria({ statusFilter: tab.value })}
                    className={cn(
                      'relative flex h-11 flex-1 items-center justify-center gap-1.5 text-sm transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer',
                      isSelected
                        ? 'font-bold text-[var(--x-text)]'
                        : 'font-medium text-[var(--x-muted)] hover:text-[var(--x-text)]',
                    )}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none',
                        isSelected
                          ? 'bg-[var(--x-accent-soft)] text-[var(--x-accent-text)]'
                          : 'bg-[var(--x-surface-elevated)] text-[var(--x-muted)]',
                      )}
                    >
                      {tab.count}
                    </span>
                    {isSelected && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-1/2 h-1 w-14 -translate-x-1/2 rounded-full bg-[var(--x-accent)]"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </header>

          {/* ClickUp-Inspired Expanded Top Filter Dock (Complementary Landmark) */}
          <FilterDock
            searchInputRef={searchInputRef}
            collapsed={filterDockCollapsed}
            onOpenManageTags={() => setTagsModalOpen(true)}
          />

          {/* Main Content Area */}
          <main className="flex min-w-0 flex-1 flex-col">
            {isSyncBusy && (
              <div
                aria-busy="true"
                className="border-b border-[var(--x-accent)]/35 bg-[var(--x-accent-soft)] px-4 py-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[var(--x-accent-text)]">
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                    <span>
                      {isCapturing ? 'Syncing bookmarks from X…' : 'Starting bookmark sync…'}
                    </span>
                    {isCapturing && (
                      <span className="rounded-full bg-[var(--x-bg)]/80 px-2 py-0.5 text-[11px] font-bold text-[var(--x-text)]">
                        {captureJob.capturedCount} synced
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button size="xs" variant="secondary" onClick={() => setSyncModalOpen(true)}>
                      Details
                    </Button>
                    {isCapturing && (
                      <Button size="xs" variant="danger-soft" onClick={() => void stopActiveJob()}>
                        Stop
                      </Button>
                    )}
                  </div>
                </div>
                <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--x-border)]">
                  <div className="xbm-indeterminate-bar h-full rounded-full bg-[var(--x-accent)]" />
                </div>
              </div>
            )}

            {importingBackup && (
              <div
                aria-busy="true"
                className="border-b border-[var(--x-accent)]/35 bg-[var(--x-accent-soft)] px-4 py-2.5"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--x-accent-text)]">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                  <span>Importing bookmarks from backup…</span>
                </div>
                <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--x-border)]">
                  <div className="xbm-indeterminate-bar h-full rounded-full bg-[var(--x-accent)]" />
                </div>
              </div>
            )}

            {alertMessage && (
              <div className="border-b border-[var(--x-border)] p-3">
                <Alert tone="danger" title="Action required" onClose={clearAlert}>
                  <RichTweetText text={alertMessage} />
                </Alert>
              </div>
            )}

            <BatchToolbar onOpenStagedModal={() => setStagedModalOpen(true)} />
            <BookmarkList
              summaryHeadingRef={summaryHeadingRef}
              focusedTweetId={focusedTweetId}
              onOpenSyncModal={() => setSyncModalOpen(true)}
              onHashtagClick={handleHashtagClick}
            />
          </main>
        </div>

        {/* Right balancing spacer on wide screens so the 600px X timeline stays dead-center */}
        <div aria-hidden="true" className="hidden xl:block" />
      </div>

      {/* Modals & alertdialogs rendered outside #app-root so background inert does not trap them */}
      <TagManagerModal opened={tagsModalOpen} onClose={() => setTagsModalOpen(false)} />
      <StagedRemovalView opened={stagedModalOpen} onClose={() => setStagedModalOpen(false)} />
      <SyncPanel opened={syncModalOpen} onClose={() => setSyncModalOpen(false)} />
      <ImportExportPanel
        opened={backupModalOpen}
        onClose={() => setBackupModalOpen(false)}
      />
      <KeyboardShortcutsModal
        opened={shortcutsModalOpen}
        onClose={() => setShortcutsModalOpen(false)}
      />

      <ConfirmAlertDialog
        opened={cleanupDialogOpen}
        title="Delete unavailable bookmarks?"
        description={`Permanently delete ${unavailableCount} unavailable ${unavailableCount === 1 ? 'bookmark' : 'bookmarks'} from this app? This won't affect your X account.`}
        confirmLabel="Delete"
        onConfirm={() => {
          setCleanupDialogOpen(false);
          void deleteUnavailableLocally().then(() => {
            summaryHeadingRef.current?.focus();
          });
        }}
        onCancel={() => setCleanupDialogOpen(false)}
      />

      <ConfirmAlertDialog
        opened={accountMismatchPrompt !== null}
        title="Different X account detected"
        description={
          accountMismatchPrompt
            ? `Your X tab is signed in as @${accountMismatchPrompt.detectedAccount.username || accountMismatchPrompt.detectedAccount.accountId}, which is different from your current workspace. Switch to that account?`
            : ''
        }
        confirmLabel="Switch account"
        cancelLabel="Stay here"
        destructive={false}
        onConfirm={() => {
          setSyncModalOpen(false);
          void resolveAccountMismatch('switch');
        }}
        onCancel={() => void resolveAccountMismatch('cancel')}
      />
    </>
  );
}
