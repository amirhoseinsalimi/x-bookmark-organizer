import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Bookmark,
  CircleHelp,
  Download,
  Filter,
  Keyboard,
  Loader2,
  Menu,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  X,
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
import { FaqModal } from '../common/FaqModal.tsx';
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
    annotationsByTweetId,
    filteredItems,
    selectedTweetIds,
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
    clearFilters,
    loadMoreInfinite,
    toggleSelect,
    toggleStageForRemoval,
    batchSetStaged,
    undoLastBatch,
    startCapture,
    stopActiveJob,
    clearAlert,
  } = useWorkspaceActions();

  const appRootRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const summaryHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const pendingGChordRef = useRef(false);
  const gChordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [tagsModalOpen, setTagsModalOpen] = useState(false);
  const [stagedModalOpen, setStagedModalOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [faqModalOpen, setFaqModalOpen] = useState(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);
  const [cleanupDialogOpen, setCleanupDialogOpen] = useState(false);
  const [filterDockCollapsed, setFilterDockCollapsed] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    // Start collapsed on narrow mobile viewports (unless URL filters are active) so bookmarks are immediately visible above the fold
    return (
      window.matchMedia('(max-width: 767px)').matches &&
      countActiveFilterDimensions(criteria) === 0
    );
  });
  const [isScrolled, setIsScrolled] = useState(false);
  const [pinnedWhileScrolled, setPinnedWhileScrolled] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(96);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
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
    faqModalOpen ||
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

  // Track scroll depth so Filters & Search remain 1-click accessible while scrolled down (mobile + desktop)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onScroll = () => {
      const y = window.scrollY;
      setIsScrolled((prev) => {
        if (y > 140) return true;
        if (y < 40) return false;
        return prev;
      });
      if (y < 40) {
        setPinnedWhileScrolled(false);
      }
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Measure sticky header height dynamically so the scroll-pinned FilterDock sits flush beneath it
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const measure = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) {
        setHeaderHeight((prev) => (prev === h ? prev : h));
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Lock background scroll & support Escape when mobile drawer is open
  useEffect(() => {
    if (!mobileNavOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [mobileNavOpen]);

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
        if (window.scrollY > 140) {
          setPinnedWhileScrolled(true);
        }
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }

      if (event.key === 'Escape' && pinnedWhileScrolled) {
        event.preventDefault();
        clearGChord();
        setPinnedWhileScrolled(false);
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
        } else if (lowerKey === 'q') {
          event.preventDefault();
          setFaqModalOpen(true);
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
        if (window.scrollY > 140) {
          setPinnedWhileScrolled(true);
        }
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }

      if (lowerKey === 'f') {
        event.preventDefault();
        if (window.scrollY > 140) {
          setFilterDockCollapsed(false);
          setPinnedWhileScrolled((v) => !v);
        } else {
          setFilterDockCollapsed((v) => !v);
        }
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

      if (lowerKey === 'm') {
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
      } else if (lowerKey === 'x') {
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
    pinnedWhileScrolled,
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

  const activeSelectedIds = useMemo(() => {
    if (selectedTweetIds.size === 0) return [];
    const activeIds = new Set(
      filteredItems
        .filter((i) => i.bookmark.availabilityStatus === 'Active')
        .map((i) => i.bookmark.tweetId),
    );
    return [...selectedTweetIds].filter((id) => activeIds.has(id));
  }, [filteredItems, selectedTweetIds]);

  const fabRemovalCount = useMemo(() => {
    const ids = new Set<string>();
    for (const bm of bookmarks) {
      if (annotationsByTweetId.get(bm.tweetId)?.stagedForRemoval) {
        ids.add(bm.tweetId);
      }
    }
    for (const id of activeSelectedIds) {
      ids.add(id);
    }
    return ids.size;
  }, [bookmarks, annotationsByTweetId, activeSelectedIds]);

  const handleFabRemoveBookmarks = async () => {
    if (activeSelectedIds.length > 0) {
      await batchSetStaged(activeSelectedIds, true);
    }
    setStagedModalOpen(true);
  };

  const activeFilterCount = countActiveFilterDimensions(criteria);

  const statusTabs: readonly { value: StatusFilterOption; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: bookmarks.length },
    { value: 'Active', label: 'Active', count: activeCount },
    { value: 'Staged', label: 'Staged', count: stagedCount },
    { value: 'Unavailable', label: 'Unavailable', count: unavailableCount },
  ];

  const isPinnedFilters = isScrolled && pinnedWhileScrolled;
  const isFiltersVisible = isScrolled ? pinnedWhileScrolled : !filterDockCollapsed;

  const handleToggleFilters = () => {
    setMobileNavOpen(false);
    if (isScrolled) {
      setFilterDockCollapsed(false);
      setPinnedWhileScrolled((v) => !v);
    } else {
      setFilterDockCollapsed((v) => !v);
    }
  };

  const handleQuickSearchFromHeader = () => {
    setMobileNavOpen(false);
    setFilterDockCollapsed(false);
    if (isScrolled) {
      setPinnedWhileScrolled(true);
    }
    requestAnimationFrame(() => searchInputRef.current?.focus());
  };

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
        className="mx-auto grid min-h-screen max-w-[1096px] grid-cols-1 justify-center md:grid-cols-[232px_minmax(0,600px)] lg:grid-cols-[248px_minmax(0,600px)] xl:grid-cols-[248px_600px_248px]"
      >
        {/* Persistent root ARIA live regions mounted at startup (NFR-A11Y-006) */}
        <div role="status" aria-live="polite" aria-atomic="true" className="xbm-sr-only">
          {statusMessage}
        </div>
        <div role="alert" aria-live="assertive" aria-atomic="true" className="xbm-sr-only">
          {alertMessage ?? ''}
        </div>

        {/* Mobile navigation drawer backdrop (< md) */}
        {mobileNavOpen && (
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 z-40 border-0 bg-[var(--x-overlay)] p-0 backdrop-blur-[2px] md:hidden"
          />
        )}

        {/* ================================================================
            X-Faithful Left Navigation Rail (Slide-over drawer on mobile, sticky rail on tablet/desktop)
            ================================================================ */}
        <nav
          aria-label="Workspace navigation"
          className={cn(
            'flex flex-col justify-between gap-4 bg-[var(--x-bg)] px-3 py-3 md:sticky md:top-0 md:flex md:h-screen md:overflow-y-auto md:border-b-0 md:px-3 lg:px-4 md:py-3',
            mobileNavOpen
              ? 'fixed inset-y-0 left-0 z-50 w-[288px] max-w-[85vw] overflow-y-auto border-r border-[var(--x-border-strong)] shadow-2xl md:static md:z-auto md:w-auto md:max-w-none md:border-r-0 md:shadow-none'
              : 'max-md:hidden',
          )}
        >
          <div className="flex flex-col gap-1">
            {/* Brand Header */}
            <div className="mb-1 flex items-center justify-between px-2 py-1">
              <div className="inline-flex items-center gap-2.5">
                <img
                  src="./favicon.svg"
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
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMobileNavOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--x-text)] transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer md:hidden"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Primary Nav Items */}
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => {
                  setCriteria({ statusFilter: 'all' });
                  setMobileNavOpen(false);
                }}
                className={cn(
                  'inline-flex items-center gap-3 rounded-full px-3 py-2.5 text-left text-[15px] whitespace-nowrap transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer lg:gap-3.5 lg:px-3.5 lg:text-[16px] md:w-fit',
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
                onClick={() => {
                  setStagedModalOpen(true);
                  setMobileNavOpen(false);
                }}
                className="inline-flex items-center gap-3 rounded-full px-3 py-2.5 text-left text-[15px] whitespace-nowrap text-[var(--x-text)]/90 transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer lg:gap-3.5 lg:px-3.5 lg:text-[16px] md:w-fit"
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
                onClick={() => {
                  setTagsModalOpen(true);
                  setMobileNavOpen(false);
                }}
                className="inline-flex items-center gap-3 rounded-full px-3 py-2.5 text-left text-[15px] whitespace-nowrap text-[var(--x-text)]/90 transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer lg:gap-3.5 lg:px-3.5 lg:text-[16px] md:w-fit"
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
                onClick={() => {
                  setBackupModalOpen(true);
                  setMobileNavOpen(false);
                }}
                className="inline-flex items-center gap-3 rounded-full px-3 py-2.5 text-left text-[15px] whitespace-nowrap text-[var(--x-text)]/90 transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer lg:gap-3.5 lg:px-3.5 lg:text-[16px] md:w-fit"
              >
                <Download className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{backupStale ? 'Backup (Due)' : 'Backup & Restore'}</span>
              </button>

              <button
                type="button"
                aria-label="FAQ"
                onClick={() => {
                  setFaqModalOpen(true);
                  setMobileNavOpen(false);
                }}
                className="inline-flex items-center gap-3 rounded-full px-3 py-2.5 text-left text-[15px] whitespace-nowrap text-[var(--x-text)]/90 transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer lg:gap-3.5 lg:px-3.5 lg:text-[16px] md:w-fit"
              >
                <CircleHelp className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>FAQ</span>
              </button>

              {unavailableCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCleanupDialogOpen(true);
                    setMobileNavOpen(false);
                  }}
                  className="inline-flex items-center gap-2.5 rounded-full px-3 py-2 text-left text-sm whitespace-nowrap font-semibold text-[var(--x-danger)] transition-colors hover:bg-[var(--x-danger-soft)] cursor-pointer lg:gap-3 lg:px-3.5 md:w-fit"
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
              onClick={() => {
                setSyncModalOpen(true);
                setMobileNavOpen(false);
              }}
              className="mt-2 inline-flex h-11 w-full text-[15px] md:mt-3"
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
              {/* Extension status */}
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-xs font-medium text-[var(--x-secondary)]">Sync Engine</span>
                {extensionConnected ? (
                  <Badge tone="success">Ready</Badge>
                ) : (
                  <Badge tone="neutral">Offline</Badge>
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
              <span>v{extensionVersion ?? APP_VERSION}</span>
            </div>
          </div>
        </nav>

        {/* ================================================================
            Center X Timeline Column (Hairline Borders + Sticky Tabs + Dock)
            ================================================================ */}
        <div className="flex min-w-0 flex-col md:border-x md:border-[var(--x-border)]">
          {/* Sticky X Frosted Header & Monochrome Underlined Status Tabs */}
          <header
            ref={headerRef}
            className="sticky top-0 z-30 border-b border-[var(--x-border)] bg-[var(--x-bg-sticky)] backdrop-blur-md"
          >
            <div className="flex items-center justify-between gap-2 px-3 pt-2.5 pb-1 sm:px-4">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  aria-label="Open navigation menu"
                  aria-expanded={mobileNavOpen}
                  onClick={() => {
                    setPinnedWhileScrolled(false);
                    setMobileNavOpen((v) => !v);
                  }}
                  className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--x-text)] transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer md:hidden"
                >
                  <Menu className="h-5 w-5" aria-hidden="true" />
                  {(stagedCount > 0 || isSyncBusy) && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute right-1.5 top-1.5 h-2 w-2 rounded-full',
                        isSyncBusy ? 'bg-[var(--x-accent)]' : 'bg-[var(--x-danger)]',
                      )}
                    />
                  )}
                </button>
                <div className="flex min-w-0 items-baseline gap-2">
                  <h1 className="m-0 truncate text-base font-extrabold tracking-tight text-[var(--x-text)] sm:text-lg">
                    X Bookmark Organizer
                  </h1>
                  {activeAccount?.username && (
                    <span className="hidden truncate text-xs text-[var(--x-muted)] sm:inline">
                      @{activeAccount.username}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {!isFiltersVisible && (
                  <button
                    type="button"
                    aria-label="Quick search"
                    title="Focus search (/)"
                    onClick={handleQuickSearchFromHeader}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--x-border-strong)] bg-[var(--x-surface)] text-[var(--x-text)] transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer"
                  >
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}

                <button
                  type="button"
                  aria-label="Keyboard shortcuts"
                  title="Keyboard shortcuts (?)"
                  onClick={() => setShortcutsModalOpen(true)}
                  className="hidden h-8 items-center gap-1 rounded-full border border-[var(--x-border-strong)] bg-[var(--x-surface)] px-2.5 text-xs font-semibold text-[var(--x-muted)] transition-colors hover:bg-[var(--x-surface-hover)] hover:text-[var(--x-text)] cursor-pointer sm:inline-flex"
                >
                  <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
                  <kbd className="font-mono text-[11px] font-bold">?</kbd>
                </button>

                <button
                  type="button"
                  aria-expanded={isFiltersVisible}
                  onClick={handleToggleFilters}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition-colors cursor-pointer sm:px-3',
                    activeFilterCount > 0 || isPinnedFilters
                      ? 'border-[var(--x-accent)]/60 bg-[var(--x-accent-soft)] text-[var(--x-accent-text)]'
                      : 'border-[var(--x-border-strong)] bg-[var(--x-surface)] text-[var(--x-text)] hover:bg-[var(--x-surface-hover)]',
                  )}
                >
                  <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{activeFilterCount > 0 ? `Filters (${activeFilterCount})` : 'Filters'}</span>
                </button>
              </div>
            </div>

            {/* X-style Underlined Status Tabs (full-width monochrome white/dark indicator) */}
            <div role="tablist" aria-label="Bookmark status" className="flex items-stretch">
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
                      'relative flex h-11 flex-1 items-center justify-center gap-1 px-1 text-xs whitespace-nowrap transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer sm:h-12 sm:gap-1.5 sm:text-sm',
                      isSelected
                        ? 'font-bold text-[var(--x-text)]'
                        : 'font-medium text-[var(--x-muted)] hover:text-[var(--x-text)]',
                    )}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none sm:text-[11px]',
                        isSelected
                          ? 'bg-[var(--x-surface-elevated)] text-[var(--x-text)]'
                          : 'bg-[var(--x-surface-elevated)] text-[var(--x-muted)]',
                      )}
                    >
                      {tab.count}
                    </span>
                    {isSelected && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[3px] bg-[#0f1419] dark:bg-white"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Compact active-filter summary strip when scrolled down with filters tucked away */}
            {isScrolled && !pinnedWhileScrolled && activeFilterCount > 0 && (
              <div className="flex items-center justify-between gap-2 border-t border-[var(--x-border)] bg-[var(--x-accent-soft)] px-3 py-1.5 text-xs sm:px-4">
                <span className="font-semibold text-[var(--x-accent-text)]">
                  {activeFilterCount} active {activeFilterCount === 1 ? 'filter' : 'filters'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFilterDockCollapsed(false);
                      setPinnedWhileScrolled(true);
                    }}
                    className="font-bold text-[var(--x-text)] underline decoration-current/40 underline-offset-2 hover:decoration-current cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="font-bold text-[var(--x-accent-text)] hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}
          </header>

          {/* ClickUp-Inspired Expanded Top Filter Dock — pins directly below sticky header when toggled while scrolled */}
          <div
            data-filter-pinned={isPinnedFilters ? 'true' : undefined}
            className={cn(
              isPinnedFilters &&
                'sticky z-20 overflow-y-auto shadow-2xl',
            )}
            style={
              isPinnedFilters
                ? {
                    top: `${headerHeight}px`,
                    maxHeight: `calc(100dvh - ${headerHeight}px - 8px)`,
                  }
                : undefined
            }
          >
            <FilterDock
              searchInputRef={searchInputRef}
              collapsed={filterDockCollapsed}
              pinned={isPinnedFilters}
              onClosePinned={() => setPinnedWhileScrolled(false)}
              onOpenManageTags={() => setTagsModalOpen(true)}
            />
          </div>

          {/* Main Content Area */}
          <main className={cn('flex min-w-0 flex-1 flex-col', fabRemovalCount > 0 && 'pb-20')}>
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

        {/* Floating Action Dock: always-visible Remove Bookmarks FAB + Back-to-Top button */}
        {(fabRemovalCount > 0 || isScrolled) && (
          <div className="fixed bottom-5 right-4 z-30 flex items-center gap-2 sm:right-5">
            {fabRemovalCount > 0 && (
              <button
                type="button"
                aria-label={`Remove bookmarks (${fabRemovalCount})`}
                onClick={() => void handleFabRemoveBookmarks()}
                className="inline-flex h-11 items-center gap-2 rounded-full bg-[#c92a2a] px-4 text-sm font-bold text-white shadow-xl transition-all hover:bg-[#b52222] active:scale-[0.98] cursor-pointer"
              >
                <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Remove bookmarks ({fabRemovalCount})</span>
              </button>
            )}
            {isScrolled && (
              <button
                type="button"
                aria-label="Scroll back to top"
                title="Back to top"
                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--x-border-strong)] bg-[var(--x-bg-sticky)] text-[var(--x-text)] shadow-lg backdrop-blur-md transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer"
              >
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Modals & alertdialogs rendered outside #app-root so background inert does not trap them */}
      <TagManagerModal opened={tagsModalOpen} onClose={() => setTagsModalOpen(false)} />
      <StagedRemovalView opened={stagedModalOpen} onClose={() => setStagedModalOpen(false)} />
      <SyncPanel opened={syncModalOpen} onClose={() => setSyncModalOpen(false)} />
      <ImportExportPanel
        opened={backupModalOpen}
        onClose={() => setBackupModalOpen(false)}
      />
      <FaqModal
        opened={faqModalOpen}
        onClose={() => setFaqModalOpen(false)}
        version={extensionVersion}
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
