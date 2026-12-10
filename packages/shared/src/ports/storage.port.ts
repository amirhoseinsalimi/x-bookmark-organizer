import type {
  AccountSummary,
  AccountWorkspace,
  BackupEnvelope,
  BookmarkRecord,
  TagColorToken,
  TagEntity,
  UserAnnotation,
  UserPreferencesRecord,
} from '../types/entities.ts';

export interface WorkspaceSnapshot {
  preferences: UserPreferencesRecord;
  accounts: AccountWorkspace[];
  bookmarks: BookmarkRecord[];
  annotations: UserAnnotation[];
  tags: TagEntity[];
}

export interface BookmarkRepository {
  hydrateWorkspace(accountId?: string | null): Promise<WorkspaceSnapshot>;
  savePreferences(patch: Partial<Omit<UserPreferencesRecord, 'id'>>): Promise<UserPreferencesRecord>;
  upsertAccount(summary: AccountSummary, syncedAt?: string | null): Promise<AccountWorkspace>;
  commitCapturePage(
    account: AccountSummary,
    bookmarks: BookmarkRecord[],
    syncedAt: string,
  ): Promise<{ upsertedCount: number }>;
  completeRefetchAllDiff(
    accountId: string,
    seenTweetIds: ReadonlySet<string>,
    completedAt: string,
  ): Promise<{ markedRemovedCount: number }>;
  deleteUnavailableLocally(accountId: string, tweetIds?: string[]): Promise<{ deletedCount: number }>;
  createTag(accountId: string, name: string, colorToken: TagColorToken): Promise<TagEntity>;
  updateTag(
    accountId: string,
    tagId: string,
    patch: { name?: string; colorToken?: TagColorToken },
  ): Promise<TagEntity>;
  deleteTagCascade(accountId: string, tagId: string): Promise<{ affectedBookmarks: number }>;
  saveAnnotationsBatch(annotations: UserAnnotation[]): Promise<void>;
  markBookmarksRemovedOnX(accountId: string, tweetIds: string[], updatedAt: string): Promise<void>;
  exportAccountBackup(accountId: string, exportedAt: string): Promise<BackupEnvelope>;
  importAccountBackup(
    envelope: BackupEnvelope,
    mode: 'merge' | 'replace',
    targetAccountId: string,
  ): Promise<{ importedBookmarks: number; importedTags: number }>;
}
