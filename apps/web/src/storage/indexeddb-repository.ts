import {
  BACKUP_STALE_DAYS,
  computeRefetchAllMissingIds,
  isValidTagColorToken,
  mergeCapturedBookmark,
  planJsonMergeImport,
  sanitizeXMediaUrl,
  SCHEMA_VERSION,
  stripDeceptiveUnicode,
  validateTagName,
  type AccountSummary,
  type AccountWorkspace,
  type BackupEnvelope,
  type BookmarkRecord,
  type BookmarkRepository,
  type TagColorToken,
  type TagEntity,
  type UserAnnotation,
  type UserPreferencesRecord,
  type WorkspaceSnapshot,
} from '@xbm/shared';
import { createDefaultPreferences, DEFAULT_DB_NAME, openXbmDb, type XbmDatabase } from './db.ts';
import { applyThemeToDocument, writeMirroredTheme } from './theme-mirror.ts';

export class StorageOperationError extends Error {
  readonly code: 'QUOTA_EXCEEDED' | 'STORAGE_UNAVAILABLE' | 'VALIDATION_ERROR' | 'NOT_FOUND' | 'UNKNOWN';

  constructor(
    code: 'QUOTA_EXCEEDED' | 'STORAGE_UNAVAILABLE' | 'VALIDATION_ERROR' | 'NOT_FOUND' | 'UNKNOWN',
    message: string,
    cause?: unknown,
  ) {
    super(message, { cause });
    this.name = 'StorageOperationError';
    this.code = code;
  }
}

export function normalizeStorageError(err: unknown): StorageOperationError {
  if (err instanceof StorageOperationError) {
    return err;
  }
  const name = err instanceof Error ? err.name : '';
  if (name === 'QuotaExceededError') {
    return new StorageOperationError(
      'QUOTA_EXCEEDED',
      'Local browser storage quota was exceeded. Export a JSON backup and free disk space or remove unavailable local items.',
      err,
    );
  }
  if (name === 'SecurityError' || name === 'InvalidStateError') {
    return new StorageOperationError(
      'STORAGE_UNAVAILABLE',
      'Browser IndexedDB storage is unavailable or blocked. Check Chromium site storage settings and keep a JSON backup.',
      err,
    );
  }
  return new StorageOperationError(
    'UNKNOWN',
    err instanceof Error ? err.message : 'Unexpected local storage error.',
    err,
  );
}

export function isBackupStale(
  bookmarkCount: number,
  lastExportedAt: string | null,
  nowMs: number = Date.now(),
): boolean {
  if (bookmarkCount <= 0) {
    return false;
  }
  if (!lastExportedAt) {
    return true;
  }
  const exportedMs = Date.parse(lastExportedAt);
  if (Number.isNaN(exportedMs)) {
    return true;
  }
  const thresholdMs = BACKUP_STALE_DAYS * 24 * 60 * 60 * 1000;
  return nowMs - exportedMs > thresholdMs;
}

export async function requestPersistentBrowserStorage(): Promise<boolean> {
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.persist === 'function'
    ) {
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore unsupported environments gracefully
  }
  return false;
}

function generateTagId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tag_${crypto.randomUUID()}`;
  }
  return `tag_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export class IndexedDbBookmarkRepository implements BookmarkRepository {
  private readonly dbName: string;
  private dbPromise: Promise<XbmDatabase> | null = null;

  constructor(dbName: string = DEFAULT_DB_NAME) {
    this.dbName = dbName;
  }

  private async getDb(): Promise<XbmDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openXbmDb(this.dbName).catch((err: unknown) => {
        this.dbPromise = null;
        throw normalizeStorageError(err);
      });
    }
    return this.dbPromise;
  }

  async close(): Promise<void> {
    if (this.dbPromise) {
      const db = await this.dbPromise;
      db.close();
      this.dbPromise = null;
    }
  }

  async hydrateWorkspace(requestedAccountId?: string | null): Promise<WorkspaceSnapshot> {
    try {
      const db = await this.getDb();
      const tx = db.transaction(
        ['preferences', 'accounts', 'bookmarks', 'userAnnotations', 'tags'],
        'readonly',
      );

      const [storedPrefs, accounts] = await Promise.all([
        tx.objectStore('preferences').get('singleton'),
        tx.objectStore('accounts').getAll(),
      ]);

      const defaults = createDefaultPreferences();
      const preferences: UserPreferencesRecord = storedPrefs
        ? {
            ...defaults,
            ...storedPrefs,
            slowSync: storedPrefs.slowSync ?? defaults.slowSync,
          }
        : defaults;
      const candidateAccountId =
        requestedAccountId !== undefined
          ? requestedAccountId
          : preferences.activeAccountId ?? accounts[0]?.accountId ?? null;

      const activeAccountId =
        candidateAccountId && accounts.some((a) => a.accountId === candidateAccountId)
          ? candidateAccountId
          : accounts[0]?.accountId ?? null;

      let bookmarks: BookmarkRecord[] = [];
      let annotations: UserAnnotation[] = [];
      let tags: TagEntity[] = [];

      if (activeAccountId) {
        [bookmarks, annotations, tags] = await Promise.all([
          tx.objectStore('bookmarks').index('by-account').getAll(activeAccountId),
          tx.objectStore('userAnnotations').index('by-account').getAll(activeAccountId),
          tx.objectStore('tags').index('by-account').getAll(activeAccountId),
        ]);
      }

      await tx.done;

      const resolvedPrefs: UserPreferencesRecord = {
        ...preferences,
        activeAccountId,
      };
      writeMirroredTheme(resolvedPrefs.theme);
      applyThemeToDocument(resolvedPrefs.theme);

      return {
        preferences: resolvedPrefs,
        accounts,
        bookmarks,
        annotations,
        tags,
      };
    } catch (err: unknown) {
      throw normalizeStorageError(err);
    }
  }

  async savePreferences(
    patch: Partial<Omit<UserPreferencesRecord, 'id'>>,
  ): Promise<UserPreferencesRecord> {
    try {
      const db = await this.getDb();
      const tx = db.transaction('preferences', 'readwrite');
      const store = tx.objectStore('preferences');
      const defaults = createDefaultPreferences();
      const stored = await store.get('singleton');
      const existing: UserPreferencesRecord = stored
        ? {
            ...defaults,
            ...stored,
            slowSync: stored.slowSync ?? defaults.slowSync,
          }
        : defaults;
      const updated: UserPreferencesRecord = {
        ...existing,
        ...patch,
        id: 'singleton',
        schemaVersion: SCHEMA_VERSION,
        updatedAt: new Date().toISOString(),
      };
      await store.put(updated);
      await tx.done;

      if (patch.theme !== undefined) {
        writeMirroredTheme(updated.theme);
        applyThemeToDocument(updated.theme);
      }

      return updated;
    } catch (err: unknown) {
      throw normalizeStorageError(err);
    }
  }

  async upsertAccount(summary: AccountSummary, syncedAt?: string | null): Promise<AccountWorkspace> {
    try {
      const db = await this.getDb();
      const nowIso = new Date().toISOString();
      const tx = db.transaction('accounts', 'readwrite');
      const store = tx.objectStore('accounts');
      const existing = await store.get(summary.accountId);
      const safeAvatarUrl =
        (summary.avatarUrl ? sanitizeXMediaUrl(summary.avatarUrl) : null) ??
        existing?.avatarUrl;
      const workspace: AccountWorkspace = {
        accountId: summary.accountId,
        username: stripDeceptiveUnicode(summary.username).trim().replace(/^@+/, ''),
        displayName: stripDeceptiveUnicode(summary.displayName).trim(),
        ...(safeAvatarUrl ? { avatarUrl: safeAvatarUrl } : {}),
        lastSyncedAt: syncedAt !== undefined ? syncedAt : existing?.lastSyncedAt ?? null,
        lastExportedAt: existing?.lastExportedAt ?? null,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      await store.put(workspace);
      await tx.done;
      return workspace;
    } catch (err: unknown) {
      throw normalizeStorageError(err);
    }
  }

  async commitCapturePage(
    account: AccountSummary,
    bookmarks: BookmarkRecord[],
    syncedAt: string,
  ): Promise<{ upsertedCount: number }> {
    try {
      const db = await this.getDb();
      // Strictly opens ONLY accounts + bookmarks (NEVER userAnnotations per DAT-003)
      const tx = db.transaction(['accounts', 'bookmarks'], 'readwrite');
      const accountsStore = tx.objectStore('accounts');
      const bookmarksStore = tx.objectStore('bookmarks');

      const existingAcc = await accountsStore.get(account.accountId);
      const safeAvatarUrl =
        (account.avatarUrl ? sanitizeXMediaUrl(account.avatarUrl) : null) ??
        existingAcc?.avatarUrl;
      await accountsStore.put({
        accountId: account.accountId,
        username: stripDeceptiveUnicode(account.username).trim().replace(/^@+/, ''),
        displayName: stripDeceptiveUnicode(account.displayName).trim(),
        ...(safeAvatarUrl ? { avatarUrl: safeAvatarUrl } : {}),
        lastSyncedAt: syncedAt,
        lastExportedAt: existingAcc?.lastExportedAt ?? null,
        createdAt: existingAcc?.createdAt ?? syncedAt,
        updatedAt: syncedAt,
      });

      let upsertedCount = 0;
      for (const incoming of bookmarks) {
        const normalized: BookmarkRecord = {
          ...incoming,
          accountId: account.accountId,
        };
        const existing = await bookmarksStore.get([account.accountId, normalized.tweetId]);
        const merged = mergeCapturedBookmark(existing, normalized);
        await bookmarksStore.put(merged);
        upsertedCount += 1;
      }

      await tx.done;
      return { upsertedCount };
    } catch (err: unknown) {
      throw normalizeStorageError(err);
    }
  }

  async completeRefetchAllDiff(
    accountId: string,
    seenTweetIds: ReadonlySet<string>,
    completedAt: string,
  ): Promise<{ markedRemovedCount: number }> {
    try {
      const db = await this.getDb();
      // Strictly preserves userAnnotations (DAT-003, FR-CAP-006)
      const tx = db.transaction(['accounts', 'bookmarks'], 'readwrite');
      const accountsStore = tx.objectStore('accounts');
      const bookmarksStore = tx.objectStore('bookmarks');

      const existingBookmarks = await bookmarksStore.index('by-account').getAll(accountId);
      const missingIds = computeRefetchAllMissingIds(existingBookmarks, seenTweetIds);
      const missingSet = new Set(missingIds);

      for (const bm of existingBookmarks) {
        if (missingSet.has(bm.tweetId)) {
          await bookmarksStore.put({
            ...bm,
            availabilityStatus: 'RemovedOnX',
          });
        }
      }

      const acc = await accountsStore.get(accountId);
      if (acc) {
        await accountsStore.put({
          ...acc,
          lastSyncedAt: completedAt,
          updatedAt: completedAt,
        });
      }

      await tx.done;
      return { markedRemovedCount: missingIds.length };
    } catch (err: unknown) {
      throw normalizeStorageError(err);
    }
  }

  async deleteUnavailableLocally(
    accountId: string,
    tweetIds?: string[],
  ): Promise<{ deletedCount: number }> {
    try {
      const db = await this.getDb();
      const tx = db.transaction(['bookmarks', 'userAnnotations'], 'readwrite');
      const bookmarksStore = tx.objectStore('bookmarks');
      const annotationsStore = tx.objectStore('userAnnotations');

      const allForAccount = await bookmarksStore.index('by-account').getAll(accountId);
      const allowedSet = tweetIds ? new Set(tweetIds) : null;
      let deletedCount = 0;

      for (const bm of allForAccount) {
        const isUnavailable =
          bm.availabilityStatus === 'RemovedOnX' || bm.availabilityStatus === 'TweetUnavailable';
        if (!isUnavailable) continue;
        if (allowedSet && !allowedSet.has(bm.tweetId)) continue;

        await bookmarksStore.delete([accountId, bm.tweetId]);
        await annotationsStore.delete([accountId, bm.tweetId]);
        deletedCount += 1;
      }

      await tx.done;
      return { deletedCount };
    } catch (err: unknown) {
      throw normalizeStorageError(err);
    }
  }

  async createTag(accountId: string, name: string, colorToken: TagColorToken): Promise<TagEntity> {
    if (!isValidTagColorToken(colorToken)) {
      throw new StorageOperationError('VALIDATION_ERROR', 'Invalid tag color token.');
    }
    try {
      const db = await this.getDb();
      const tx = db.transaction('tags', 'readwrite');
      const store = tx.objectStore('tags');
      const existing = await store.index('by-account').getAll(accountId);
      const check = validateTagName(name, existing);
      if (!check.ok) {
        throw new StorageOperationError('VALIDATION_ERROR', check.error ?? 'Invalid tag name.');
      }

      const nowIso = new Date().toISOString();
      const tag: TagEntity = {
        accountId,
        tagId: generateTagId(),
        name: check.sanitizedName,
        normalizedName: check.normalizedName,
        colorToken,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await store.add(tag);
      await tx.done;
      return tag;
    } catch (err: unknown) {
      throw normalizeStorageError(err);
    }
  }

  async updateTag(
    accountId: string,
    tagId: string,
    patch: { name?: string; colorToken?: TagColorToken },
  ): Promise<TagEntity> {
    if (patch.colorToken !== undefined && !isValidTagColorToken(patch.colorToken)) {
      throw new StorageOperationError('VALIDATION_ERROR', 'Invalid tag color token.');
    }
    try {
      const db = await this.getDb();
      const tx = db.transaction('tags', 'readwrite');
      const store = tx.objectStore('tags');
      const existingTag = await store.get([accountId, tagId]);
      if (!existingTag) {
        throw new StorageOperationError('NOT_FOUND', 'Tag not found.');
      }

      let nextName = existingTag.name;
      let nextNormalized = existingTag.normalizedName;
      if (patch.name !== undefined) {
        const allTags = await store.index('by-account').getAll(accountId);
        const check = validateTagName(patch.name, allTags, tagId);
        if (!check.ok) {
          throw new StorageOperationError('VALIDATION_ERROR', check.error ?? 'Invalid tag name.');
        }
        nextName = check.sanitizedName;
        nextNormalized = check.normalizedName;
      }

      const updated: TagEntity = {
        ...existingTag,
        name: nextName,
        normalizedName: nextNormalized,
        colorToken: patch.colorToken ?? existingTag.colorToken,
        updatedAt: new Date().toISOString(),
      };
      await store.put(updated);
      await tx.done;
      return updated;
    } catch (err: unknown) {
      throw normalizeStorageError(err);
    }
  }

  async deleteTagCascade(accountId: string, tagId: string): Promise<{ affectedBookmarks: number }> {
    try {
      const db = await this.getDb();
      // Atomic cascade across tags + userAnnotations; never deletes bookmarks (FR-TAG-006)
      const tx = db.transaction(['tags', 'userAnnotations'], 'readwrite');
      const tagsStore = tx.objectStore('tags');
      const annotationsStore = tx.objectStore('userAnnotations');

      await tagsStore.delete([accountId, tagId]);

      const annotations = await annotationsStore.index('by-account').getAll(accountId);
      const nowIso = new Date().toISOString();
      let affectedBookmarks = 0;

      for (const ann of annotations) {
        if (ann.tagIds.includes(tagId)) {
          await annotationsStore.put({
            ...ann,
            tagIds: ann.tagIds.filter((id) => id !== tagId),
            updatedAt: nowIso,
          });
          affectedBookmarks += 1;
        }
      }

      await tx.done;
      return { affectedBookmarks };
    } catch (err: unknown) {
      throw normalizeStorageError(err);
    }
  }

  async saveAnnotationsBatch(annotations: UserAnnotation[]): Promise<void> {
    if (annotations.length === 0) return;
    try {
      const db = await this.getDb();
      const tx = db.transaction('userAnnotations', 'readwrite');
      const store = tx.objectStore('userAnnotations');
      for (const ann of annotations) {
        await store.put(ann);
      }
      await tx.done;
    } catch (err: unknown) {
      throw normalizeStorageError(err);
    }
  }

  async markBookmarksRemovedOnX(
    accountId: string,
    tweetIds: string[],
    updatedAt: string,
  ): Promise<void> {
    if (tweetIds.length === 0) return;
    try {
      const db = await this.getDb();
      const tx = db.transaction(['bookmarks', 'userAnnotations'], 'readwrite');
      const bookmarksStore = tx.objectStore('bookmarks');
      const annotationsStore = tx.objectStore('userAnnotations');

      for (const tweetId of tweetIds) {
        const bm = await bookmarksStore.get([accountId, tweetId]);
        if (bm) {
          await bookmarksStore.put({
            ...bm,
            availabilityStatus: 'RemovedOnX',
          });
        }
        const ann = await annotationsStore.get([accountId, tweetId]);
        if (ann) {
          await annotationsStore.put({
            ...ann,
            stagedForRemoval: false,
            stagedAt: null,
            updatedAt,
          });
        }
      }

      await tx.done;
    } catch (err: unknown) {
      throw normalizeStorageError(err);
    }
  }

  async exportAccountBackup(accountId: string, exportedAt: string): Promise<BackupEnvelope> {
    try {
      const db = await this.getDb();
      const tx = db.transaction(
        ['accounts', 'bookmarks', 'userAnnotations', 'tags', 'preferences'],
        'readwrite',
      );

      const account = await tx.objectStore('accounts').get(accountId);
      if (!account) {
        throw new StorageOperationError('NOT_FOUND', 'Active account workspace not found.');
      }

      const [bookmarks, annotations, tags, existingPrefs] = await Promise.all([
        tx.objectStore('bookmarks').index('by-account').getAll(accountId),
        tx.objectStore('userAnnotations').index('by-account').getAll(accountId),
        tx.objectStore('tags').index('by-account').getAll(accountId),
        tx.objectStore('preferences').get('singleton'),
      ]);

      const updatedAccount: AccountWorkspace = {
        ...account,
        lastExportedAt: exportedAt,
        updatedAt: exportedAt,
      };
      await tx.objectStore('accounts').put(updatedAccount);

      const prefs = existingPrefs ?? createDefaultPreferences(exportedAt);
      await tx.objectStore('preferences').put({
        ...prefs,
        lastExportedAt: exportedAt,
        updatedAt: exportedAt,
      });

      await tx.done;

      return {
        schemaVersion: SCHEMA_VERSION,
        exportedAt,
        account: updatedAccount,
        tags,
        annotations,
        bookmarks,
      };
    } catch (err: unknown) {
      throw normalizeStorageError(err);
    }
  }

  async importAccountBackup(
    envelope: BackupEnvelope,
    mode: 'merge' | 'replace',
    targetAccountId: string,
  ): Promise<{ importedBookmarks: number; importedTags: number }> {
    try {
      const db = await this.getDb();
      const tx = db.transaction(['accounts', 'tags', 'bookmarks', 'userAnnotations'], 'readwrite');
      const accountsStore = tx.objectStore('accounts');
      const tagsStore = tx.objectStore('tags');
      const bookmarksStore = tx.objectStore('bookmarks');
      const annotationsStore = tx.objectStore('userAnnotations');

      const [existingAcc, existingTags, existingBookmarks, existingAnnotations] = await Promise.all([
        accountsStore.get(targetAccountId),
        tagsStore.index('by-account').getAll(targetAccountId),
        bookmarksStore.index('by-account').getAll(targetAccountId),
        annotationsStore.index('by-account').getAll(targetAccountId),
      ]);

      const nowIso = new Date().toISOString();
      const safeAvatarUrl =
        (envelope.account.avatarUrl ? sanitizeXMediaUrl(envelope.account.avatarUrl) : null) ??
        existingAcc?.avatarUrl;
      const mergedLastSyncedAt =
        mode === 'replace'
          ? envelope.account.lastSyncedAt ?? existingAcc?.lastSyncedAt ?? null
          : existingAcc?.lastSyncedAt && envelope.account.lastSyncedAt
            ? Date.parse(envelope.account.lastSyncedAt) > Date.parse(existingAcc.lastSyncedAt)
              ? envelope.account.lastSyncedAt
              : existingAcc.lastSyncedAt
            : existingAcc?.lastSyncedAt ?? envelope.account.lastSyncedAt;
      const nextAccount: AccountWorkspace = {
        accountId: targetAccountId,
        username: envelope.account.username || existingAcc?.username || '',
        displayName: envelope.account.displayName || existingAcc?.displayName || '',
        ...(safeAvatarUrl ? { avatarUrl: safeAvatarUrl } : {}),
        lastSyncedAt: mergedLastSyncedAt,
        lastExportedAt: existingAcc?.lastExportedAt ?? envelope.account.lastExportedAt,
        createdAt: existingAcc?.createdAt ?? envelope.account.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      await accountsStore.put(nextAccount);

      if (mode === 'replace') {
        // Clear ONLY targetAccountId keys (preserving all other accounts strictly per DEC-011)
        for (const tag of existingTags) {
          await tagsStore.delete([targetAccountId, tag.tagId]);
        }
        for (const bm of existingBookmarks) {
          await bookmarksStore.delete([targetAccountId, bm.tweetId]);
        }
        for (const ann of existingAnnotations) {
          await annotationsStore.delete([targetAccountId, ann.tweetId]);
        }

        for (const tag of envelope.tags) {
          await tagsStore.put({ ...tag, accountId: targetAccountId });
        }
        for (const bm of envelope.bookmarks) {
          await bookmarksStore.put({ ...bm, accountId: targetAccountId });
        }
        for (const ann of envelope.annotations) {
          await annotationsStore.put({ ...ann, accountId: targetAccountId });
        }

        await tx.done;
        return {
          importedBookmarks: envelope.bookmarks.length,
          importedTags: envelope.tags.length,
        };
      }

      // Non-destructive merge using deterministic shared planner (FR-STO-006)
      const planned = planJsonMergeImport(
        {
          accountId: targetAccountId,
          tags: existingTags,
          bookmarks: existingBookmarks,
          annotations: existingAnnotations,
        },
        envelope,
      );

      for (const tag of planned.tags) {
        await tagsStore.put({ ...tag, accountId: targetAccountId });
      }
      for (const bm of planned.bookmarks) {
        await bookmarksStore.put({ ...bm, accountId: targetAccountId });
      }
      for (const ann of planned.annotations) {
        await annotationsStore.put({ ...ann, accountId: targetAccountId });
      }

      await tx.done;
      return {
        importedBookmarks: planned.bookmarks.length,
        importedTags: planned.tags.length,
      };
    } catch (err: unknown) {
      throw normalizeStorageError(err);
    }
  }
}
