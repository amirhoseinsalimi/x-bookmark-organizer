import type { ALLOWED_X_MEDIA_HOSTS } from '../constants.ts';

export type AvailabilityStatus = 'Active' | 'RemovedOnX' | 'TweetUnavailable';
export type ThemePreference = 'system' | 'light' | 'dark';
export type BrowseMode = 'pagination' | 'infinite';
export type NumericPageSize = 20 | 50 | 100;
export type PageSizeOption = NumericPageSize | 'all';

export type TagColorToken =
  | 'slate'
  | 'red'
  | 'rose'
  | 'orange'
  | 'amber'
  | 'lime'
  | 'green'
  | 'emerald'
  | 'teal'
  | 'cyan'
  | 'blue'
  | 'indigo'
  | 'violet'
  | 'purple';

export type AllowedXMediaHost = (typeof ALLOWED_X_MEDIA_HOSTS)[number];

export interface AccountSummary {
  accountId: string;
  username: string;
  displayName: string;
  avatarUrl?: string | undefined;
}

export interface AccountWorkspace extends AccountSummary {
  lastSyncedAt: string | null;
  lastExportedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MediaItem {
  type: 'image' | 'video';
  url: string;
  posterUrl?: string;
  altText?: string;
  width?: number;
  height?: number;
}

export interface ExternalLink {
  expandedUrl: string;
  displayUrl: string;
}

export interface ArticlePreview {
  articleId?: string;
  title: string;
  previewText?: string;
  coverImageUrl?: string;
  coverImageWidth?: number;
  coverImageHeight?: number;
}

export interface QuotedTweet {
  tweetId: string;
  authorDisplayName: string;
  authorUsername: string;
  authorAvatarUrl?: string | undefined;
  text: string;
  tweetCreatedAt: string | null;
  hasMedia: boolean;
  media?: MediaItem[];
  article?: ArticlePreview;
  availabilityStatus: AvailabilityStatus;
}

export interface RepostContext {
  repostedByDisplayName: string;
  repostedByUsername: string;
}

/**
 * Synced X bookmark record (DAT-002).
 * Strictly excludes user-defined tags and staging flags (stored separately in UserAnnotation).
 */
export interface BookmarkRecord {
  accountId: string;
  tweetId: string;
  text: string;
  authorId: string | null;
  authorDisplayName: string;
  authorUsername: string;
  authorAvatarUrl?: string | undefined;
  tweetCreatedAt: string | null;
  /** Populated ONLY if verified from X; null otherwise (DEC-015). */
  bookmarkedAt: string | null;
  firstCapturedAt: string;
  lastSeenOnXAt: string;
  bookmarkOrderIndex: number;
  media: MediaItem[];
  links: ExternalLink[];
  article?: ArticlePreview;
  quotedTweet?: QuotedTweet;
  repostContext?: RepostContext;
  availabilityStatus: AvailabilityStatus;
}

/**
 * Separate user annotation store entity (DAT-003).
 * Sync transactions never touch this store, guaranteeing tag & staging immunity.
 */
export interface UserAnnotation {
  accountId: string;
  tweetId: string;
  tagIds: string[];
  stagedForRemoval: boolean;
  stagedAt: string | null;
  updatedAt: string;
}

export interface TagEntity {
  accountId: string;
  tagId: string;
  name: string;
  normalizedName: string;
  colorToken: TagColorToken;
  createdAt: string;
  updatedAt: string;
}

export interface UserPreferencesRecord {
  id: 'singleton';
  schemaVersion: number;
  theme: ThemePreference;
  privacyMode: boolean;
  slowSync: boolean;
  browseMode: BrowseMode;
  pageSize: PageSizeOption;
  activeAccountId: string | null;
  lastExportedAt: string | null;
  updatedAt: string;
}

export interface BackupEnvelope {
  schemaVersion: number;
  exportedAt: string;
  account: AccountWorkspace;
  tags: TagEntity[];
  annotations: UserAnnotation[];
  bookmarks: BookmarkRecord[];
}

export interface BookmarkViewItem {
  bookmark: BookmarkRecord;
  annotation: UserAnnotation | null;
  tagNames: string[];
  searchBlob: string;
}

export interface DriftDiagnostic {
  code: string;
  fieldPath: string;
  message: string;
}
