import {
  DEFAULT_FILTER_CRITERIA,
  resolveInfiniteSliceSize,
  type AccountSummary,
  type AccountWorkspace,
  type BookmarkRecord,
  type BrowseMode,
  type FilterCriteria,
  type PageSizeOption,
  type RemovalItemOutcome,
  type TagEntity,
  type UserAnnotation,
  type UserPreferencesRecord,
} from '@xbm/shared';
import { createDefaultPreferences } from '../storage/db.ts';

export interface BatchUndoSnapshot {
  label: string;
  accountId: string;
  previousAnnotations: Array<{ tweetId: string; before: UserAnnotation | null }>;
}

export interface CaptureJobState {
  jobId: string;
  mode: 'refetch_all' | 'quick_sync';
  status: 'running' | 'completed' | 'interrupted' | 'halted';
  capturedCount: number;
  suspectedCeiling: boolean;
  reason?: string;
}

export interface RemovalJobState {
  requestId: string | null;
  jobId: string | null;
  status: 'idle' | 'running' | 'completed' | 'stopped' | 'halted';
  completed: number;
  total: number;
  outcomes: RemovalItemOutcome[];
  haltReason?: string;
}

export interface AccountMismatchPrompt {
  detectedAccount: AccountSummary;
  context: 'capture' | 'removal';
}

export interface WorkspaceState {
  hydrated: boolean;
  loading: boolean;
  preferences: UserPreferencesRecord;
  accounts: AccountWorkspace[];
  bookmarks: BookmarkRecord[];
  annotationsByTweetId: Map<string, UserAnnotation>;
  tags: TagEntity[];
  criteria: FilterCriteria;
  page: number;
  infiniteLoadedCount: number;
  selectedTweetIds: Set<string>;
  lastBatchUndo: BatchUndoSnapshot | null;
  extensionConnected: boolean;
  extensionVersion: string | null;
  xTabAvailable: boolean;
  xTabOnBookmarks: boolean;
  xTabAccountId: string | null;
  xTabUsername: string | null;
  accountMismatchPrompt: AccountMismatchPrompt | null;
  captureJob: CaptureJobState | null;
  startingCapture: boolean;
  importingBackup: boolean;
  removalJob: RemovalJobState;
  statusMessage: string;
  alertMessage: string | null;
}

export function createInitialWorkspaceState(
  initialPage = 1,
  initialCriteria?: FilterCriteria,
): WorkspaceState {
  return {
    hydrated: false,
    loading: true,
    preferences: createDefaultPreferences(),
    accounts: [],
    bookmarks: [],
    annotationsByTweetId: new Map(),
    tags: [],
    criteria: initialCriteria ? { ...initialCriteria } : { ...DEFAULT_FILTER_CRITERIA },
    page: initialPage,
    infiniteLoadedCount: 50,
    selectedTweetIds: new Set(),
    lastBatchUndo: null,
    extensionConnected: false,
    extensionVersion: null,
    xTabAvailable: false,
    xTabOnBookmarks: false,
    xTabAccountId: null,
    xTabUsername: null,
    accountMismatchPrompt: null,
    captureJob: null,
    startingCapture: false,
    importingBackup: false,
    removalJob: {
      requestId: null,
      jobId: null,
      status: 'idle',
      completed: 0,
      total: 0,
      outcomes: [],
    },
    statusMessage: '',
    alertMessage: null,
  };
}

export type WorkspaceAction =
  | {
      type: 'HYDRATED';
      preferences: UserPreferencesRecord;
      accounts: AccountWorkspace[];
      bookmarks: BookmarkRecord[];
      annotations: UserAnnotation[];
      tags: TagEntity[];
      resetView?: boolean;
      resolvedTagIds?: string[];
    }
  | { type: 'SYNC_FROM_URL'; criteria: FilterCriteria; page: number }
  | { type: 'SET_PREFERENCES'; preferences: UserPreferencesRecord }
  | { type: 'SET_CRITERIA'; patch: Partial<FilterCriteria>; clearSelection?: boolean }
  | { type: 'CLEAR_FILTERS' }
  | { type: 'SET_PAGE'; page: number }
  | { type: 'SET_BROWSE_MODE'; browseMode: BrowseMode }
  | { type: 'SET_PAGE_SIZE'; pageSize: PageSizeOption }
  | { type: 'LOAD_MORE_INFINITE'; totalCount: number }
  | { type: 'TOGGLE_SELECT'; tweetId: string }
  | { type: 'SELECT_MANY'; tweetIds: string[] }
  | { type: 'CLEAR_SELECTION'; announce?: boolean }
  | { type: 'PRUNE_SELECTION'; visibleTweetIds: ReadonlySet<string> }
  | { type: 'SET_TAGS'; tags: TagEntity[]; deletedTagId?: string }
  | {
      type: 'UPSERT_ANNOTATIONS';
      annotations: UserAnnotation[];
      undo?: BatchUndoSnapshot | null;
      statusMessage?: string;
    }
  | { type: 'CLEAR_UNDO' }
  | {
      type: 'SET_EXTENSION_STATUS';
      connected: boolean;
      extensionVersion?: string | null;
      xTabAvailable?: boolean;
      xTabOnBookmarks?: boolean;
      xTabAccountId?: string | null;
      xTabUsername?: string | null;
    }
  | { type: 'SET_ACCOUNT_MISMATCH_PROMPT'; prompt: AccountMismatchPrompt | null }
  | { type: 'SET_CAPTURE_JOB'; job: CaptureJobState | null }
  | { type: 'SET_STARTING_CAPTURE'; starting: boolean }
  | { type: 'SET_IMPORTING_BACKUP'; importing: boolean }
  | { type: 'SET_REMOVAL_JOB'; job: RemovalJobState }
  | { type: 'SET_STATUS'; message: string }
  | { type: 'SET_ALERT'; message: string | null };

function sortTagsAlphabetically(tags: readonly TagEntity[]): TagEntity[] {
  return [...tags].sort((a, b) => {
    const cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
    if (cmp !== 0) return cmp;
    return a.name.localeCompare(b.name);
  });
}

export function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case 'HYDRATED': {
      const annMap = new Map<string, UserAnnotation>();
      for (const ann of action.annotations) {
        annMap.set(ann.tweetId, ann);
      }
      let nextCriteria = action.resetView ? { ...DEFAULT_FILTER_CRITERIA } : state.criteria;
      if (!action.resetView && action.resolvedTagIds !== undefined) {
        nextCriteria = {
          ...nextCriteria,
          tagIds: nextCriteria.untaggedOnly ? [] : action.resolvedTagIds,
        };
      }
      return {
        ...state,
        hydrated: true,
        loading: false,
        preferences: action.preferences,
        accounts: action.accounts,
        bookmarks: action.bookmarks,
        annotationsByTweetId: annMap,
        tags: sortTagsAlphabetically(action.tags),
        criteria: nextCriteria,
        page: action.resetView ? 1 : state.page,
        infiniteLoadedCount: resolveInfiniteSliceSize(action.preferences.pageSize),
        selectedTweetIds: action.resetView ? new Set() : state.selectedTweetIds,
        lastBatchUndo: action.resetView ? null : state.lastBatchUndo,
      };
    }

    case 'SYNC_FROM_URL':
      return {
        ...state,
        criteria: { ...action.criteria },
        page: Math.max(1, Math.floor(action.page)),
        infiniteLoadedCount: resolveInfiniteSliceSize(state.preferences.pageSize),
        selectedTweetIds: new Set(),
      };

    case 'SET_PREFERENCES':
      return {
        ...state,
        preferences: action.preferences,
      };

    case 'SET_CRITERIA': {
      const nextCriteria: FilterCriteria = { ...state.criteria, ...action.patch };
      // Enforce Untagged mutual exclusion (FR-FLT-003)
      if (action.patch.untaggedOnly === true) {
        nextCriteria.tagIds = [];
      } else if (action.patch.tagIds && action.patch.tagIds.length > 0) {
        nextCriteria.untaggedOnly = false;
      }

      const isOnlySort =
        Object.keys(action.patch).length === 1 && action.patch.sortBy !== undefined;
      const shouldClearSelection = action.clearSelection ?? !isOnlySort;
      const hadSelection = state.selectedTweetIds.size > 0;

      return {
        ...state,
        criteria: nextCriteria,
        page: 1,
        infiniteLoadedCount: resolveInfiniteSliceSize(state.preferences.pageSize),
        selectedTweetIds: shouldClearSelection ? new Set() : state.selectedTweetIds,
        statusMessage:
          shouldClearSelection && hadSelection
            ? 'Selection cleared after filter change.'
            : state.statusMessage,
      };
    }

    case 'CLEAR_FILTERS': {
      const hadSelection = state.selectedTweetIds.size > 0;
      return {
        ...state,
        criteria: { ...DEFAULT_FILTER_CRITERIA, sortBy: state.criteria.sortBy },
        page: 1,
        infiniteLoadedCount: resolveInfiniteSliceSize(state.preferences.pageSize),
        selectedTweetIds: new Set(),
        statusMessage: hadSelection ? 'All filters cleared. Selection cleared.' : 'All filters cleared.',
      };
    }

    case 'SET_PAGE':
      return { ...state, page: Math.max(1, Math.floor(action.page)) };

    case 'SET_BROWSE_MODE':
      return {
        ...state,
        preferences: { ...state.preferences, browseMode: action.browseMode },
        page: 1,
        infiniteLoadedCount: resolveInfiniteSliceSize(state.preferences.pageSize),
      };

    case 'SET_PAGE_SIZE':
      return {
        ...state,
        preferences: { ...state.preferences, pageSize: action.pageSize },
        page: 1,
        infiniteLoadedCount: resolveInfiniteSliceSize(action.pageSize),
      };

    case 'LOAD_MORE_INFINITE': {
      const step = resolveInfiniteSliceSize(state.preferences.pageSize);
      return {
        ...state,
        infiniteLoadedCount: Math.min(action.totalCount, state.infiniteLoadedCount + step),
      };
    }

    case 'TOGGLE_SELECT': {
      const next = new Set(state.selectedTweetIds);
      if (next.has(action.tweetId)) {
        next.delete(action.tweetId);
      } else {
        next.add(action.tweetId);
      }
      return { ...state, selectedTweetIds: next };
    }

    case 'SELECT_MANY': {
      const next = new Set(state.selectedTweetIds);
      for (const id of action.tweetIds) {
        next.add(id);
      }
      return { ...state, selectedTweetIds: next };
    }

    case 'CLEAR_SELECTION':
      return {
        ...state,
        selectedTweetIds: new Set(),
        statusMessage:
          action.announce && state.selectedTweetIds.size > 0
            ? 'Selection cleared.'
            : state.statusMessage,
      };

    case 'PRUNE_SELECTION': {
      if (state.selectedTweetIds.size === 0) return state;
      const next = new Set<string>();
      for (const id of state.selectedTweetIds) {
        if (action.visibleTweetIds.has(id)) {
          next.add(id);
        }
      }
      if (next.size === state.selectedTweetIds.size) {
        return state;
      }
      return {
        ...state,
        selectedTweetIds: next,
        statusMessage: 'Updated selection to match visible bookmarks.',
      };
    }

    case 'SET_TAGS': {
      const nextCriteria =
        action.deletedTagId && state.criteria.tagIds.includes(action.deletedTagId)
          ? {
              ...state.criteria,
              tagIds: state.criteria.tagIds.filter((id) => id !== action.deletedTagId),
            }
          : state.criteria;
      return {
        ...state,
        tags: sortTagsAlphabetically(action.tags),
        criteria: nextCriteria,
      };
    }

    case 'UPSERT_ANNOTATIONS': {
      const nextMap = new Map(state.annotationsByTweetId);
      for (const ann of action.annotations) {
        nextMap.set(ann.tweetId, ann);
      }
      return {
        ...state,
        annotationsByTweetId: nextMap,
        lastBatchUndo: action.undo !== undefined ? action.undo : state.lastBatchUndo,
        statusMessage: action.statusMessage ?? state.statusMessage,
      };
    }

    case 'CLEAR_UNDO':
      return { ...state, lastBatchUndo: null };

    case 'SET_EXTENSION_STATUS':
      return {
        ...state,
        extensionConnected: action.connected,
        extensionVersion:
          action.extensionVersion !== undefined
            ? action.extensionVersion
            : action.connected
              ? state.extensionVersion
              : null,
        xTabAvailable: action.xTabAvailable ?? state.xTabAvailable,
        xTabOnBookmarks: action.xTabOnBookmarks ?? state.xTabOnBookmarks,
        xTabAccountId: action.xTabAccountId !== undefined ? action.xTabAccountId : state.xTabAccountId,
        xTabUsername: action.xTabUsername !== undefined ? action.xTabUsername : state.xTabUsername,
      };

    case 'SET_ACCOUNT_MISMATCH_PROMPT':
      return { ...state, accountMismatchPrompt: action.prompt };

    case 'SET_CAPTURE_JOB':
      return { ...state, captureJob: action.job };

    case 'SET_STARTING_CAPTURE':
      return { ...state, startingCapture: action.starting };

    case 'SET_IMPORTING_BACKUP':
      return { ...state, importingBackup: action.importing };

    case 'SET_REMOVAL_JOB':
      return { ...state, removalJob: action.job };

    case 'SET_STATUS':
      return { ...state, statusMessage: action.message };

    case 'SET_ALERT':
      return { ...state, alertMessage: action.message };
  }
}
