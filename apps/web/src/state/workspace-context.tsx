import {
  createContext,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from 'react';
import {
  buildSearchBlob,
  filterAndSortBookmarks,
  hasActiveFilters,
  type BackupEnvelope,
  type BookmarkRecord,
  type BookmarkRepository,
  type BookmarkViewItem,
  type BrowseMode,
  type FilterCriteria,
  type PageSizeOption,
  type TagColorToken,
  type ThemePreference,
  type UserAnnotation,
  type XBridgeClient,
} from '@xbm/shared';
import {
  IndexedDbBookmarkRepository,
  requestPersistentBrowserStorage,
} from '../storage/indexeddb-repository.ts';
import {
  readViewStateFromUrl,
  resolveTagIdsFromUrlTokens,
  syncViewStateToUrl,
} from './url-page-sync.ts';
import {
  createInitialWorkspaceState,
  workspaceReducer,
  type BatchUndoSnapshot,
  type WorkspaceState,
} from './workspace-reducer.ts';

export interface WorkspaceActions {
  switchAccount(accountId: string): Promise<void>;
  resolveAccountMismatch(choice: 'switch' | 'cancel'): Promise<void>;
  setCriteria(patch: Partial<FilterCriteria>): void;
  clearFilters(): void;
  setPage(page: number): void;
  setBrowseMode(mode: BrowseMode): Promise<void>;
  setPageSize(size: PageSizeOption): Promise<void>;
  loadMoreInfinite(): void;
  setTheme(theme: ThemePreference): Promise<void>;
  setPrivacyMode(enabled: boolean): Promise<void>;
  toggleSelect(tweetId: string): void;
  selectMany(tweetIds: string[]): void;
  clearSelection(announce?: boolean): void;
  createTag(name: string, colorToken: TagColorToken): Promise<import('@xbm/shared').TagEntity>;
  updateTag(tagId: string, patch: { name?: string; colorToken?: TagColorToken }): Promise<void>;
  deleteTag(tagId: string): Promise<void>;
  toggleBookmarkTag(tweetId: string, tagId: string, assign: boolean): Promise<void>;
  batchModifyTags(tweetIds: string[], tagId: string, action: 'add' | 'remove'): Promise<void>;
  toggleStageForRemoval(tweetId: string, staged: boolean): Promise<void>;
  batchSetStaged(tweetIds: string[], staged: boolean): Promise<void>;
  undoLastBatch(): Promise<void>;
  markManuallyUnbookmarked(tweetId: string): Promise<void>;
  deleteUnavailableLocally(tweetIds?: string[]): Promise<void>;
  exportBackup(): Promise<BackupEnvelope | null>;
  importBackup(envelope: BackupEnvelope, mode: 'merge' | 'replace', targetAccountId: string): Promise<void>;
  pairExtensionToken(token: string): Promise<void>;
  refreshExtensionStatus(): Promise<void>;
  startCapture(mode: 'refetch_all' | 'quick_sync'): Promise<void>;
  stopActiveJob(): Promise<void>;
  proposeRemoteRemovalWave(
    tweetIds: string[],
    options?: { deleteLocally?: boolean },
  ): Promise<void>;
  clearAlert(): void;
  announceStatus(message: string): void;
}

export interface WorkspaceComputed {
  activeAccountId: string | null;
  allViewItems: BookmarkViewItem[];
  filteredItems: BookmarkViewItem[];
  stagedCount: number;
  unavailableCount: number;
  tagUsageCounts: Map<string, number>;
}

const WorkspaceStateContext = createContext<(WorkspaceState & WorkspaceComputed) | null>(null);
const WorkspaceActionsContext = createContext<WorkspaceActions | null>(null);

const defaultRepository = new IndexedDbBookmarkRepository();

function formatStorageError(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    if (err.name === 'QuotaExceededError' || /quota/i.test(err.message)) {
      return 'Browser storage quota exceeded. Export a JSON backup and free browser storage space before retrying.';
    }
    return err.message || fallback;
  }
  return fallback;
}

export interface WorkspaceProviderProps {
  children: ReactNode;
  repository?: BookmarkRepository;
  bridge?: XBridgeClient;
}

export function WorkspaceProvider({
  children,
  repository = defaultRepository,
  bridge,
}: WorkspaceProviderProps) {
  const initialUrlStateRef = useRef<ReturnType<typeof readViewStateFromUrl> | null>(null);
  if (initialUrlStateRef.current === null) {
    initialUrlStateRef.current = readViewStateFromUrl();
  }
  const pendingUrlTagTokensRef = useRef<string[]>(initialUrlStateRef.current.rawTagTokens);
  const prevStatusTabRef = useRef(initialUrlStateRef.current.criteria.statusFilter);
  const syncingFromPopstateRef = useRef(false);

  const [state, dispatch] = useReducer(workspaceReducer, undefined, () =>
    createInitialWorkspaceState(
      initialUrlStateRef.current?.page ?? 1,
      initialUrlStateRef.current?.criteria,
    ),
  );
  const lastSyncAnnounceAtRef = useRef<number>(0);
  const seenCaptureIdsRef = useRef<Set<string>>(new Set());
  const captureModeRef = useRef<'refetch_all' | 'quick_sync' | null>(null);
  const activeCaptureAccountIdRef = useRef<string | null>(null);
  const deleteLocallyRequestsRef = useRef<Set<string>>(new Set());
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const hasAnnouncedInitialFilterRef = useRef<boolean>(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  const enqueueWrite = useCallback((task: () => Promise<void>) => {
    writeQueueRef.current = writeQueueRef.current.then(task).catch((err: unknown) => {
      dispatch({
        type: 'SET_ALERT',
        message: formatStorageError(err, 'Could not save changes locally.'),
      });
    });
  }, []);

  const announceThrottledSync = useCallback((message: string, force = false) => {
    const now = Date.now();
    if (force || now - lastSyncAnnounceAtRef.current >= 2000) {
      lastSyncAnnounceAtRef.current = now;
      dispatch({ type: 'SET_STATUS', message });
    }
  }, []);

  // Initial IndexedDB hydration + persistent storage request (FR-STO-001, FR-STO-007)
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const snapshot = await repository.hydrateWorkspace();
        if (!active) return;
        const pendingTokens = pendingUrlTagTokensRef.current;
        pendingUrlTagTokensRef.current = [];
        const resolvedTagIds =
          pendingTokens.length > 0
            ? resolveTagIdsFromUrlTokens(pendingTokens, snapshot.tags)
            : undefined;
        dispatch({
          type: 'HYDRATED',
          preferences: snapshot.preferences,
          accounts: snapshot.accounts,
          bookmarks: snapshot.bookmarks,
          annotations: snapshot.annotations,
          tags: snapshot.tags,
          ...(resolvedTagIds !== undefined ? { resolvedTagIds } : {}),
        });
        void requestPersistentBrowserStorage();
      } catch (err: unknown) {
        if (!active) return;
        dispatch({
          type: 'SET_ALERT',
          message: formatStorageError(err, 'Could not load your saved bookmarks.'),
        });
      }
    })();
    return () => {
      active = false;
    };
  }, [repository]);

  // Auto-reconcile extension status on mount, window focus, and tab visibility change
  // (recovers seamlessly if Chrome's MV3 service worker went idle and closed the event port after 30s)
  useEffect(() => {
    if (!bridge) return;
    let active = true;
    const syncStatus = (markInitialPending = false) => {
      const existingToken = bridge.getPairingToken();
      if (!existingToken) return;
      if (markInitialPending) {
        dispatch({
          type: 'SET_EXTENSION_STATUS',
          paired: false,
          connected: false,
          hasPairingToken: true,
        });
      }
      void bridge.pingStatus().then((res) => {
        if (!active) return;
        if (res.ok) {
          dispatch({
            type: 'SET_EXTENSION_STATUS',
            paired: true,
            connected: true,
            extensionVersion: res.extensionVersion ?? null,
            hasPairingToken: true,
            ...(res.xTab
              ? {
                  xTabAvailable: res.xTab.available,
                  xTabOnBookmarks: res.xTab.onBookmarksPage,
                  xTabAccountId: res.xTab.account?.accountId ?? null,
                  xTabUsername: res.xTab.account?.username ?? null,
                }
              : {}),
          });
        } else {
          if (res.code === 'UNAUTHORIZED') {
            // Clear stale session token (e.g. after reloading the extension) so we don't burn
            // failed-auth attempts on focus and the user can immediately paste the new token.
            bridge.setPairingToken(null);
          }
          dispatch({
            type: 'SET_EXTENSION_STATUS',
            paired: false,
            connected: false,
            hasPairingToken: Boolean(bridge.getPairingToken()),
          });
        }
      });
    };

    syncStatus(true);

    const onFocus = () => syncStatus(false);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncStatus(false);
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      active = false;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [bridge]);

  // Keep filters, status tab, sort, and pagination synchronized with URL query parameters
  useEffect(() => {
    if (!state.hydrated) return;
    if (syncingFromPopstateRef.current) {
      syncingFromPopstateRef.current = false;
      prevStatusTabRef.current = state.criteria.statusFilter;
      return;
    }
    const tabChanged = prevStatusTabRef.current !== state.criteria.statusFilter;
    prevStatusTabRef.current = state.criteria.statusFilter;
    syncViewStateToUrl({
      page: state.page,
      browseMode: state.preferences.browseMode,
      pageSize: state.preferences.pageSize,
      criteria: state.criteria,
      tags: state.tags,
      push: tabChanged,
    });
  }, [
    state.hydrated,
    state.page,
    state.preferences.browseMode,
    state.preferences.pageSize,
    state.criteria,
    state.tags,
  ]);

  // Restore filters/tabs when user navigates with browser Back / Forward
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const parsed = readViewStateFromUrl();
      const resolvedTagIds = resolveTagIdsFromUrlTokens(
        parsed.rawTagTokens,
        stateRef.current.tags,
      );
      syncingFromPopstateRef.current = true;
      dispatch({
        type: 'SYNC_FROM_URL',
        page: parsed.page,
        criteria: {
          ...parsed.criteria,
          tagIds: parsed.criteria.untaggedOnly ? [] : resolvedTagIds,
        },
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Subscribe to MV3 extension bridge streaming events when bridge is provided
  useEffect(() => {
    if (!bridge) return;
    const unsubscribe = bridge.subscribe((event) => {
      const current = stateRef.current;
      switch (event.type) {
        case 'CAPTURE_PAGE': {
          const activeAccId = current.preferences.activeAccountId;
          if (activeAccId && activeAccId !== event.account.accountId) {
            dispatch({
              type: 'SET_ACCOUNT_MISMATCH_PROMPT',
              prompt: { detectedAccount: event.account, context: 'capture' },
            });
            dispatch({
              type: 'SET_ALERT',
              message: `Your X tab is signed in as @${event.account.username}. Sync stopped to keep accounts separate.`,
            });
            void bridge.stopJob(event.jobId);
            return;
          }
          activeCaptureAccountIdRef.current = event.account.accountId;
          for (const bm of event.bookmarks) {
            seenCaptureIdsRef.current.add(bm.tweetId);
          }
          dispatch({
            type: 'SET_CAPTURE_JOB',
            job: {
              jobId: event.jobId,
              mode: captureModeRef.current ?? 'refetch_all',
              status: 'running',
              capturedCount: event.capturedCount,
              suspectedCeiling: false,
            },
          });
          enqueueWrite(async () => {
            const nowIso = new Date().toISOString();
            await repository.commitCapturePage(
              event.account,
              event.bookmarks as unknown as BookmarkRecord[],
              nowIso,
            );
            if (!stateRef.current.preferences.activeAccountId) {
              await repository.savePreferences({ activeAccountId: event.account.accountId });
            }
            const snap = await repository.hydrateWorkspace(event.account.accountId);
            dispatch({
              type: 'HYDRATED',
              preferences: snap.preferences,
              accounts: snap.accounts,
              bookmarks: snap.bookmarks,
              annotations: snap.annotations,
              tags: snap.tags,
            });
            announceThrottledSync(`Synced ${event.capturedCount} bookmarks…`);
          });
          break;
        }

        case 'CAPTURE_STATE': {
          const mode = captureModeRef.current ?? 'refetch_all';
          dispatch({
            type: 'SET_CAPTURE_JOB',
            job: {
              jobId: event.jobId,
              mode,
              status: event.status,
              capturedCount: event.capturedCount,
              suspectedCeiling: Boolean(event.suspectedCeiling),
              ...(event.reason ? { reason: event.reason } : {}),
            },
          });

          if (event.status === 'completed' && mode === 'refetch_all') {
            const capturedIdsSnapshot = new Set(seenCaptureIdsRef.current);
            const accId =
              activeCaptureAccountIdRef.current ?? stateRef.current.preferences.activeAccountId;
            if (accId) {
              enqueueWrite(async () => {
                await repository.completeRefetchAllDiff(
                  accId,
                  capturedIdsSnapshot,
                  new Date().toISOString(),
                );
                const snap = await repository.hydrateWorkspace(accId);
                dispatch({
                  type: 'HYDRATED',
                  preferences: snap.preferences,
                  accounts: snap.accounts,
                  bookmarks: snap.bookmarks,
                  annotations: snap.annotations,
                  tags: snap.tags,
                });
              });
            }
            announceThrottledSync(`Sync complete: ${event.capturedCount} bookmarks saved.`, true);
          } else if (event.status === 'halted') {
            dispatch({
              type: 'SET_ALERT',
              message: `Sync stopped (${event.reason ?? 'X error'}). Bookmarks synced so far were saved. Check your X tab before trying again.`,
            });
          } else if (event.status === 'interrupted') {
            announceThrottledSync(
              `Sync stopped. ${event.capturedCount} bookmarks saved.`,
              true,
            );
          }
          break;
        }

        case 'PROPOSAL_STATUS':
          if (event.status === 'rejected' || event.status === 'expired') {
            deleteLocallyRequestsRef.current.delete(event.requestId);
          }
          dispatch({
            type: 'SET_REMOVAL_JOB',
            job: {
              ...current.removalJob,
              requestId: event.requestId,
              status:
                event.status === 'awaiting_popup'
                  ? 'awaiting_popup'
                  : event.status === 'confirmed'
                    ? 'running'
                    : 'idle',
            },
          });
          break;

        case 'REMOVAL_PROGRESS': {
          const nextOutcomes = [...current.removalJob.outcomes, event.itemOutcome];
          dispatch({
            type: 'SET_REMOVAL_JOB',
            job: {
              ...current.removalJob,
              jobId: event.jobId,
              requestId: event.requestId,
              status: 'running',
              completed: event.completed,
              total: event.total,
              outcomes: nextOutcomes,
            },
          });
          if (event.itemOutcome.status === 'Succeeded' && current.preferences.activeAccountId) {
            const accId = current.preferences.activeAccountId;
            const removedId = event.itemOutcome.tweetId;
            const shouldDeleteLocally = deleteLocallyRequestsRef.current.has(event.requestId);
            enqueueWrite(async () => {
              await repository.markBookmarksRemovedOnX(accId, [removedId], new Date().toISOString());
              if (shouldDeleteLocally) {
                await repository.deleteUnavailableLocally(accId, [removedId]);
              }
              const snap = await repository.hydrateWorkspace(accId);
              dispatch({
                type: 'HYDRATED',
                preferences: snap.preferences,
                accounts: snap.accounts,
                bookmarks: snap.bookmarks,
                annotations: snap.annotations,
                tags: snap.tags,
              });
            });
          }
          break;
        }

        case 'REMOVAL_COMPLETE': {
          const wasDeleteLocally = deleteLocallyRequestsRef.current.delete(event.requestId);
          const processedCount = event.outcomes.filter((o) => o.status !== 'Skipped').length;
          dispatch({
            type: 'SET_REMOVAL_JOB',
            job: {
              requestId: event.requestId,
              jobId: event.jobId,
              status: event.status,
              completed: processedCount,
              total: event.outcomes.length,
              outcomes: event.outcomes,
              ...(event.haltReason ? { haltReason: event.haltReason } : {}),
            },
          });
          if (event.status === 'halted') {
            dispatch({
              type: 'SET_ALERT',
              message: `Removal stopped (${event.haltReason ?? 'error'}). Remaining bookmarks are still staged—you can open them on X to unbookmark manually.`,
            });
          } else {
            const succeeded = event.outcomes.filter((o) => o.status === 'Succeeded').length;
            const unit = succeeded === 1 ? 'bookmark' : 'bookmarks';
            dispatch({
              type: 'SET_STATUS',
              message: wasDeleteLocally
                ? `Removed ${succeeded} ${unit} from X and this app.`
                : `Removed ${succeeded} ${unit} from X.`,
            });
          }
          break;
        }
      }
    });

    return unsubscribe;
  }, [bridge, repository, announceThrottledSync, enqueueWrite]);

  // Derived view models (precomputed searchBlob + tag counts)
  const tagNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of state.tags) {
      map.set(t.tagId, t.name);
    }
    return map;
  }, [state.tags]);

  const allViewItems = useMemo<BookmarkViewItem[]>(() => {
    return state.bookmarks.map((bookmark) => {
      const annotation = state.annotationsByTweetId.get(bookmark.tweetId) ?? null;
      const tagNames: string[] = [];
      if (annotation) {
        for (const tid of annotation.tagIds) {
          const name = tagNameById.get(tid);
          if (name) tagNames.push(name);
        }
      }
      return {
        bookmark,
        annotation,
        tagNames,
        searchBlob: buildSearchBlob(bookmark, tagNames),
      };
    });
  }, [state.bookmarks, state.annotationsByTweetId, tagNameById]);

  const deferredSearch = useDeferredValue(state.criteria.searchQuery);
  const deferredCriteria = useMemo<FilterCriteria>(
    () => ({ ...state.criteria, searchQuery: deferredSearch }),
    [state.criteria, deferredSearch],
  );

  const filteredItems = useMemo(
    () => filterAndSortBookmarks(allViewItems, deferredCriteria),
    [allViewItems, deferredCriteria],
  );

  // Debounced polite live-region announcement of search/filter match counts (FR-SRC-004, QA M-08)
  useEffect(() => {
    if (!state.hydrated) return;
    if (!hasAnnouncedInitialFilterRef.current) {
      hasAnnouncedInitialFilterRef.current = true;
      return;
    }
    if (!hasActiveFilters(deferredCriteria)) return;
    const count = filteredItems.length;
    const timer = setTimeout(() => {
      dispatch({
        type: 'SET_STATUS',
        message: `Showing ${count} matching ${count === 1 ? 'bookmark' : 'bookmarks'}.`,
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [state.hydrated, deferredCriteria, filteredItems.length]);

  // Prune selection when a batch mutation moves selected items out of active filtered view (FR-BAT-002)
  useEffect(() => {
    if (state.selectedTweetIds.size === 0) return;
    const visibleIds = new Set(filteredItems.map((i) => i.bookmark.tweetId));
    dispatch({ type: 'PRUNE_SELECTION', visibleTweetIds: visibleIds });
  }, [filteredItems, state.selectedTweetIds.size]);

  const { stagedCount, unavailableCount, tagUsageCounts } = useMemo(() => {
    let staged = 0;
    let unavailable = 0;
    const counts = new Map<string, number>();

    for (const bm of state.bookmarks) {
      if (bm.availabilityStatus === 'RemovedOnX' || bm.availabilityStatus === 'TweetUnavailable') {
        unavailable += 1;
      }
      const ann = state.annotationsByTweetId.get(bm.tweetId);
      if (ann?.stagedForRemoval) {
        staged += 1;
      }
      if (ann) {
        for (const tid of ann.tagIds) {
          counts.set(tid, (counts.get(tid) ?? 0) + 1);
        }
      }
    }
    return { stagedCount: staged, unavailableCount: unavailable, tagUsageCounts: counts };
  }, [state.bookmarks, state.annotationsByTweetId]);

  const actions = useMemo<WorkspaceActions>(() => {
    const getOrBuildAnnotation = (accountId: string, tweetId: string): UserAnnotation => {
      const existing = stateRef.current.annotationsByTweetId.get(tweetId);
      if (existing) return existing;
      return {
        accountId,
        tweetId,
        tagIds: [],
        stagedForRemoval: false,
        stagedAt: null,
        updatedAt: new Date().toISOString(),
      };
    };

    const reportError = (err: unknown, fallback: string) => {
      dispatch({ type: 'SET_ALERT', message: formatStorageError(err, fallback) });
    };

    return {
      async switchAccount(accountId: string) {
        try {
          await repository.savePreferences({ activeAccountId: accountId });
          const snap = await repository.hydrateWorkspace(accountId);
          dispatch({
            type: 'HYDRATED',
            preferences: snap.preferences,
            accounts: snap.accounts,
            bookmarks: snap.bookmarks,
            annotations: snap.annotations,
            tags: snap.tags,
            resetView: true,
          });
          dispatch({ type: 'SET_STATUS', message: 'Switched account workspace.' });
        } catch (err: unknown) {
          reportError(err, 'Failed to switch account.');
        }
      },

      async resolveAccountMismatch(choice) {
        const prompt = stateRef.current.accountMismatchPrompt;
        dispatch({ type: 'SET_ACCOUNT_MISMATCH_PROMPT', prompt: null });
        if (!prompt || choice !== 'switch') {
          dispatch({ type: 'SET_STATUS', message: 'Kept current account workspace.' });
          return;
        }
        try {
          await repository.commitCapturePage(prompt.detectedAccount, [], new Date().toISOString());
          await repository.savePreferences({ activeAccountId: prompt.detectedAccount.accountId });
          const snap = await repository.hydrateWorkspace(prompt.detectedAccount.accountId);
          dispatch({
            type: 'HYDRATED',
            preferences: snap.preferences,
            accounts: snap.accounts,
            bookmarks: snap.bookmarks,
            annotations: snap.annotations,
            tags: snap.tags,
            resetView: true,
          });
          dispatch({ type: 'SET_ALERT', message: null });
          dispatch({
            type: 'SET_STATUS',
            message: `Switched to @${prompt.detectedAccount.username || prompt.detectedAccount.accountId}. You can sync now.`,
          });
        } catch (err: unknown) {
          reportError(err, 'Failed to switch to detected X account workspace.');
        }
      },

      setCriteria(patch) {
        dispatch({ type: 'SET_CRITERIA', patch });
      },

      clearFilters() {
        dispatch({ type: 'CLEAR_FILTERS' });
      },

      setPage(page) {
        dispatch({ type: 'SET_PAGE', page });
      },

      async setBrowseMode(mode) {
        dispatch({ type: 'SET_BROWSE_MODE', browseMode: mode });
        try {
          const prefs = await repository.savePreferences({ browseMode: mode });
          dispatch({ type: 'SET_PREFERENCES', preferences: prefs });
        } catch (err: unknown) {
          reportError(err, 'Failed to save browsing mode.');
        }
      },

      async setPageSize(size) {
        dispatch({ type: 'SET_PAGE_SIZE', pageSize: size });
        try {
          const prefs = await repository.savePreferences({ pageSize: size });
          dispatch({ type: 'SET_PREFERENCES', preferences: prefs });
        } catch (err: unknown) {
          reportError(err, 'Failed to save page size.');
        }
      },

      loadMoreInfinite() {
        dispatch({ type: 'LOAD_MORE_INFINITE', totalCount: filteredItems.length });
      },

      async setTheme(theme) {
        try {
          if (typeof window !== 'undefined') {
            window.localStorage.setItem('xbm.theme', theme);
          }
        } catch {
          // Ignore storage restrictions
        }
        try {
          const prefs = await repository.savePreferences({ theme });
          dispatch({ type: 'SET_PREFERENCES', preferences: prefs });
          dispatch({ type: 'SET_STATUS', message: `Appearance set to ${theme}.` });
        } catch (err: unknown) {
          reportError(err, 'Failed to save theme preference.');
        }
      },

      async setPrivacyMode(enabled) {
        try {
          const prefs = await repository.savePreferences({ privacyMode: enabled });
          dispatch({ type: 'SET_PREFERENCES', preferences: prefs });
          dispatch({
            type: 'SET_STATUS',
            message: enabled
              ? 'Privacy Mode on. Images and videos are hidden until you click to load them.'
              : 'Privacy Mode off.',
          });
        } catch (err: unknown) {
          reportError(err, 'Failed to save Privacy Mode preference.');
        }
      },

      toggleSelect(tweetId) {
        dispatch({ type: 'TOGGLE_SELECT', tweetId });
      },

      selectMany(tweetIds) {
        dispatch({ type: 'SELECT_MANY', tweetIds });
      },

      clearSelection(announce = true) {
        dispatch({ type: 'CLEAR_SELECTION', announce });
      },

      async createTag(name, colorToken) {
        const accId = stateRef.current.preferences.activeAccountId;
        if (!accId) {
          throw new Error('No active account workspace.');
        }
        try {
          const tag = await repository.createTag(accId, name, colorToken);
          dispatch({ type: 'SET_TAGS', tags: [...stateRef.current.tags, tag] });
          dispatch({ type: 'SET_STATUS', message: `Created tag "${tag.name}".` });
          return tag;
        } catch (err: unknown) {
          reportError(err, 'Failed to create tag.');
          throw err;
        }
      },

      async updateTag(tagId, patch) {
        const accId = stateRef.current.preferences.activeAccountId;
        if (!accId) {
          throw new Error('No active account workspace.');
        }
        try {
          const updated = await repository.updateTag(accId, tagId, patch);
          dispatch({
            type: 'SET_TAGS',
            tags: stateRef.current.tags.map((t) => (t.tagId === tagId ? updated : t)),
          });
          dispatch({ type: 'SET_STATUS', message: `Updated tag "${updated.name}".` });
        } catch (err: unknown) {
          reportError(err, 'Failed to update tag.');
          throw err;
        }
      },

      async deleteTag(tagId) {
        const accId = stateRef.current.preferences.activeAccountId;
        if (!accId) return;
        try {
          await repository.deleteTagCascade(accId, tagId);
          const snap = await repository.hydrateWorkspace(accId);
          dispatch({
            type: 'HYDRATED',
            preferences: snap.preferences,
            accounts: snap.accounts,
            bookmarks: snap.bookmarks,
            annotations: snap.annotations,
            tags: snap.tags,
          });
          dispatch({ type: 'SET_TAGS', tags: snap.tags, deletedTagId: tagId });
          dispatch({ type: 'SET_STATUS', message: 'Tag deleted and unassigned from bookmarks.' });
        } catch (err: unknown) {
          reportError(err, 'Failed to delete tag.');
        }
      },

      async toggleBookmarkTag(tweetId, tagId, assign) {
        const accId = stateRef.current.preferences.activeAccountId;
        if (!accId) return;
        const currentAnn = getOrBuildAnnotation(accId, tweetId);
        const nextTagIds = assign
          ? currentAnn.tagIds.includes(tagId)
            ? currentAnn.tagIds
            : [...currentAnn.tagIds, tagId]
          : currentAnn.tagIds.filter((id) => id !== tagId);
        const updated: UserAnnotation = {
          ...currentAnn,
          tagIds: nextTagIds,
          updatedAt: new Date().toISOString(),
        };
        try {
          await repository.saveAnnotationsBatch([updated]);
          dispatch({
            type: 'UPSERT_ANNOTATIONS',
            annotations: [updated],
            statusMessage: assign ? 'Tag assigned.' : 'Tag removed.',
          });
        } catch (err: unknown) {
          reportError(err, 'Failed to update bookmark tag.');
        }
      },

      async batchModifyTags(tweetIds, tagId, action) {
        const accId = stateRef.current.preferences.activeAccountId;
        if (!accId || tweetIds.length === 0) return;

        const nowIso = new Date().toISOString();
        const previousAnnotations: BatchUndoSnapshot['previousAnnotations'] = [];
        const updatedBatch: UserAnnotation[] = [];

        for (const tweetId of tweetIds) {
          const existing = stateRef.current.annotationsByTweetId.get(tweetId) ?? null;
          previousAnnotations.push({ tweetId, before: existing });
          const base = getOrBuildAnnotation(accId, tweetId);
          const nextTagIds =
            action === 'add'
              ? base.tagIds.includes(tagId)
                ? base.tagIds
                : [...base.tagIds, tagId]
              : base.tagIds.filter((id) => id !== tagId);
          updatedBatch.push({ ...base, tagIds: nextTagIds, updatedAt: nowIso });
        }

        try {
          await repository.saveAnnotationsBatch(updatedBatch);
          const label =
            action === 'add'
              ? `Added tag to ${tweetIds.length} bookmarks`
              : `Removed tag from ${tweetIds.length} bookmarks`;
          dispatch({
            type: 'UPSERT_ANNOTATIONS',
            annotations: updatedBatch,
            undo: { label, accountId: accId, previousAnnotations },
            statusMessage: `${label}.`,
          });
        } catch (err: unknown) {
          reportError(err, 'Failed to save batch tag changes.');
        }
      },

      async toggleStageForRemoval(tweetId, staged) {
        const accId = stateRef.current.preferences.activeAccountId;
        if (!accId) return;
        const nowIso = new Date().toISOString();
        const base = getOrBuildAnnotation(accId, tweetId);
        const updated: UserAnnotation = {
          ...base,
          stagedForRemoval: staged,
          stagedAt: staged ? nowIso : null,
          updatedAt: nowIso,
        };
        try {
          await repository.saveAnnotationsBatch([updated]);
          dispatch({
            type: 'UPSERT_ANNOTATIONS',
            annotations: [updated],
            statusMessage: staged ? 'Bookmark staged for removal.' : 'Bookmark unstaged.',
          });
        } catch (err: unknown) {
          reportError(err, 'Failed to update staged state.');
        }
      },

      async batchSetStaged(tweetIds, staged) {
        const accId = stateRef.current.preferences.activeAccountId;
        if (!accId || tweetIds.length === 0) return;
        const nowIso = new Date().toISOString();
        const previousAnnotations: BatchUndoSnapshot['previousAnnotations'] = [];
        const updatedBatch: UserAnnotation[] = [];

        for (const tweetId of tweetIds) {
          const existing = stateRef.current.annotationsByTweetId.get(tweetId) ?? null;
          previousAnnotations.push({ tweetId, before: existing });
          const base = getOrBuildAnnotation(accId, tweetId);
          updatedBatch.push({
            ...base,
            stagedForRemoval: staged,
            stagedAt: staged ? nowIso : null,
            updatedAt: nowIso,
          });
        }

        try {
          await repository.saveAnnotationsBatch(updatedBatch);
          const label = staged
            ? `Staged ${tweetIds.length} bookmarks for removal`
            : `Unstaged ${tweetIds.length} bookmarks`;
          dispatch({
            type: 'UPSERT_ANNOTATIONS',
            annotations: updatedBatch,
            undo: { label, accountId: accId, previousAnnotations },
            statusMessage: `${label}.`,
          });
        } catch (err: unknown) {
          reportError(err, 'Failed to save batch staging changes.');
        }
      },

      async undoLastBatch() {
        const undo = stateRef.current.lastBatchUndo;
        const accId = stateRef.current.preferences.activeAccountId;
        if (!undo || !accId || undo.accountId !== accId) return;

        const nowIso = new Date().toISOString();
        const restored: UserAnnotation[] = undo.previousAnnotations.map(({ tweetId, before }) =>
          before
            ? before
            : {
                accountId: accId,
                tweetId,
                tagIds: [],
                stagedForRemoval: false,
                stagedAt: null,
                updatedAt: nowIso,
              },
        );
        try {
          await repository.saveAnnotationsBatch(restored);
          dispatch({
            type: 'UPSERT_ANNOTATIONS',
            annotations: restored,
            undo: null,
            statusMessage: `Undid: ${undo.label}.`,
          });
        } catch (err: unknown) {
          reportError(err, 'Failed to undo last batch action.');
        }
      },

      async markManuallyUnbookmarked(tweetId) {
        const accId = stateRef.current.preferences.activeAccountId;
        if (!accId) return;
        try {
          await repository.markBookmarksRemovedOnX(accId, [tweetId], new Date().toISOString());
          const snap = await repository.hydrateWorkspace(accId);
          dispatch({
            type: 'HYDRATED',
            preferences: snap.preferences,
            accounts: snap.accounts,
            bookmarks: snap.bookmarks,
            annotations: snap.annotations,
            tags: snap.tags,
          });
          dispatch({
            type: 'SET_STATUS',
            message: 'Marked as removed on X.',
          });
        } catch (err: unknown) {
          reportError(err, 'Failed to mark bookmark as removed.');
        }
      },

      async deleteUnavailableLocally(tweetIds) {
        const accId = stateRef.current.preferences.activeAccountId;
        if (!accId) return;
        try {
          const res = await repository.deleteUnavailableLocally(accId, tweetIds);
          const snap = await repository.hydrateWorkspace(accId);
          dispatch({
            type: 'HYDRATED',
            preferences: snap.preferences,
            accounts: snap.accounts,
            bookmarks: snap.bookmarks,
            annotations: snap.annotations,
            tags: snap.tags,
          });
          dispatch({
            type: 'SET_STATUS',
            message: `Deleted ${res.deletedCount} unavailable ${res.deletedCount === 1 ? 'bookmark' : 'bookmarks'}.`,
          });
        } catch (err: unknown) {
          reportError(err, 'Failed to delete unavailable bookmarks.');
        }
      },

      async exportBackup() {
        const accId = stateRef.current.preferences.activeAccountId;
        if (!accId) return null;
        try {
          const exportedAt = new Date().toISOString();
          const envelope = await repository.exportAccountBackup(accId, exportedAt);
          const snap = await repository.hydrateWorkspace(accId);
          dispatch({
            type: 'HYDRATED',
            preferences: snap.preferences,
            accounts: snap.accounts,
            bookmarks: snap.bookmarks,
            annotations: snap.annotations,
            tags: snap.tags,
          });
          dispatch({ type: 'SET_STATUS', message: 'Backup exported.' });
          return envelope;
        } catch (err: unknown) {
          reportError(err, 'Failed to export backup.');
          return null;
        }
      },

      async importBackup(envelope, mode, targetAccountId) {
        dispatch({ type: 'SET_IMPORTING_BACKUP', importing: true });
        try {
          const res = await repository.importAccountBackup(envelope, mode, targetAccountId);
          await repository.savePreferences({ activeAccountId: targetAccountId });
          const snap = await repository.hydrateWorkspace(targetAccountId);
          dispatch({
            type: 'HYDRATED',
            preferences: snap.preferences,
            accounts: snap.accounts,
            bookmarks: snap.bookmarks,
            annotations: snap.annotations,
            tags: snap.tags,
            resetView: mode === 'replace',
          });
          dispatch({
            type: 'SET_STATUS',
            message: `Imported ${res.importedBookmarks} bookmarks and ${res.importedTags} tags.`,
          });
        } catch (err: unknown) {
          reportError(err, 'Failed to import backup.');
        } finally {
          dispatch({ type: 'SET_IMPORTING_BACKUP', importing: false });
        }
      },

      async pairExtensionToken(token) {
        if (!bridge) return;
        bridge.setPairingToken(token.trim());
        const res = await bridge.pingStatus();
        if (res.ok) {
          dispatch({
            type: 'SET_EXTENSION_STATUS',
            paired: true,
            connected: true,
            extensionVersion: res.extensionVersion ?? null,
            hasPairingToken: true,
            ...(res.xTab
              ? {
                  xTabAvailable: res.xTab.available,
                  xTabOnBookmarks: res.xTab.onBookmarksPage,
                  xTabAccountId: res.xTab.account?.accountId ?? null,
                  xTabUsername: res.xTab.account?.username ?? null,
                }
              : {}),
          });
          dispatch({ type: 'SET_STATUS', message: 'Connected to the browser extension.' });
        } else {
          bridge.setPairingToken(null);
          dispatch({
            type: 'SET_EXTENSION_STATUS',
            paired: false,
            connected: false,
            hasPairingToken: false,
          });
          dispatch({ type: 'SET_ALERT', message: res.message });
        }
      },

      async refreshExtensionStatus() {
        if (!bridge || !bridge.getPairingToken()) return;
        const res = await bridge.pingStatus();
        if (res.ok) {
          dispatch({
            type: 'SET_EXTENSION_STATUS',
            paired: true,
            connected: true,
            extensionVersion: res.extensionVersion ?? null,
            hasPairingToken: true,
            ...(res.xTab
              ? {
                  xTabAvailable: res.xTab.available,
                  xTabOnBookmarks: res.xTab.onBookmarksPage,
                  xTabAccountId: res.xTab.account?.accountId ?? null,
                  xTabUsername: res.xTab.account?.username ?? null,
                }
              : {}),
          });
        } else {
          if (res.code === 'UNAUTHORIZED') {
            // Clear stale session token (e.g. after reloading the extension) so we don't burn
            // failed-auth attempts on focus and the user can immediately paste the new token.
            bridge.setPairingToken(null);
          }
          dispatch({
            type: 'SET_EXTENSION_STATUS',
            paired: false,
            connected: false,
            hasPairingToken: Boolean(bridge.getPairingToken()),
          });
        }
      },

      async startCapture(mode) {
        if (!bridge || !stateRef.current.extensionPaired) {
          dispatch({
            type: 'SET_ALERT',
            message: 'Connect the browser extension before syncing.',
          });
          return;
        }
        seenCaptureIdsRef.current = new Set();
        captureModeRef.current = mode;
        activeCaptureAccountIdRef.current = stateRef.current.preferences.activeAccountId;

        // Send up to 1000 newest Active bookmarks ordered by bookmarkOrderIndex asc for Quick Sync (QA B-05)
        const knownIds =
          mode === 'quick_sync'
            ? [...stateRef.current.bookmarks]
                .filter((b) => b.availabilityStatus === 'Active')
                .sort((a, b) => {
                  const idxDiff = a.bookmarkOrderIndex - b.bookmarkOrderIndex;
                  if (idxDiff !== 0) return idxDiff;
                  return b.lastSeenOnXAt.localeCompare(a.lastSeenOnXAt);
                })
                .slice(0, 1000)
                .map((b) => b.tweetId)
            : undefined;

        dispatch({ type: 'SET_STARTING_CAPTURE', starting: true });
        try {
          const res = await bridge.startCapture({
            mode,
            expectedAccountId: stateRef.current.preferences.activeAccountId,
            ...(knownIds ? { knownTweetIds: knownIds } : {}),
          });
          if (!res.ok) {
            if (res.code === 'ACCOUNT_MISMATCH' && res.detectedAccount) {
              dispatch({
                type: 'SET_ACCOUNT_MISMATCH_PROMPT',
                prompt: { detectedAccount: res.detectedAccount, context: 'capture' },
              });
            }
            dispatch({ type: 'SET_ALERT', message: res.message });
            return;
          }
          dispatch({
            type: 'SET_CAPTURE_JOB',
            job: {
              jobId: res.jobId ?? 'capture',
              mode,
              status: 'running',
              capturedCount: 0,
              suspectedCeiling: false,
            },
          });
        } finally {
          dispatch({ type: 'SET_STARTING_CAPTURE', starting: false });
        }
      },

      async stopActiveJob() {
        if (!bridge) return;
        const jobId = stateRef.current.captureJob?.jobId ?? stateRef.current.removalJob.jobId;
        if (!jobId) return;
        await bridge.stopJob(jobId);
      },

      async proposeRemoteRemovalWave(tweetIds, options) {
        if (!bridge || !stateRef.current.extensionPaired) {
          dispatch({
            type: 'SET_ALERT',
            message: 'Extension not connected. You can still open each bookmark on X to unbookmark it manually.',
          });
          return;
        }
        const accId = stateRef.current.preferences.activeAccountId;
        if (!accId) return;

        const bmById = new Map(stateRef.current.bookmarks.map((b) => [b.tweetId, b]));
        const items = tweetIds
          .slice(0, 25)
          .map((id) => {
            const bm = bmById.get(id);
            return {
              tweetId: id,
              username: bm?.authorUsername ?? 'unknown',
              previewText: (bm?.text ?? '').slice(0, 140),
            };
          });

        const res = await bridge.proposeRemoval(accId, items);
        if (!res.ok) {
          dispatch({ type: 'SET_ALERT', message: res.message });
          return;
        }
        if (res.requestId) {
          if (options?.deleteLocally) {
            deleteLocallyRequestsRef.current.add(res.requestId);
          } else {
            deleteLocallyRequestsRef.current.delete(res.requestId);
          }
        }
        dispatch({
          type: 'SET_REMOVAL_JOB',
          job: {
            requestId: res.requestId ?? null,
            jobId: null,
            status: 'awaiting_popup',
            completed: 0,
            total: items.length,
            outcomes: [],
          },
        });
        dispatch({
          type: 'SET_STATUS',
          message: `Ready to remove ${items.length} ${items.length === 1 ? 'bookmark' : 'bookmarks'}. Open the extension popup to confirm.`,
        });
      },

      clearAlert() {
        dispatch({ type: 'SET_ALERT', message: null });
      },

      announceStatus(message) {
        dispatch({ type: 'SET_STATUS', message });
      },
    };
  }, [repository, bridge, filteredItems.length]);

  const value = useMemo(
    () => ({
      ...state,
      activeAccountId: state.preferences.activeAccountId,
      allViewItems,
      filteredItems,
      stagedCount,
      unavailableCount,
      tagUsageCounts,
    }),
    [state, allViewItems, filteredItems, stagedCount, unavailableCount, tagUsageCounts],
  );

  return (
    <WorkspaceStateContext.Provider value={value}>
      <WorkspaceActionsContext.Provider value={actions}>{children}</WorkspaceActionsContext.Provider>
    </WorkspaceStateContext.Provider>
  );
}

export function useWorkspaceState() {
  const ctx = useContext(WorkspaceStateContext);
  if (!ctx) {
    throw new Error('useWorkspaceState must be used within WorkspaceProvider.');
  }
  return ctx;
}

export function useWorkspaceActions() {
  const ctx = useContext(WorkspaceActionsContext);
  if (!ctx) {
    throw new Error('useWorkspaceActions must be used within WorkspaceProvider.');
  }
  return ctx;
}
