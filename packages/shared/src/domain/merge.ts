import { MAX_REMOTE_REMOVAL_WAVE } from '../constants.ts';
import type {
  BackupEnvelope,
  BookmarkRecord,
  TagEntity,
  UserAnnotation,
} from '../types/entities.ts';

/**
 * Deduplicates and merges a newly captured bookmark into an existing local bookmark (FR-CAP-005):
 * - Preserves original firstCapturedAt
 * - Restores RemovedOnX -> Active when re-bookmarked on X
 * - Never touches UserAnnotation (separate store per DAT-003)
 */
export function mergeCapturedBookmark(
  existing: BookmarkRecord | undefined,
  incoming: BookmarkRecord,
): BookmarkRecord {
  if (!existing) {
    return incoming;
  }

  const mergedAvatar = incoming.authorAvatarUrl ?? existing.authorAvatarUrl;
  const mergedArticle = incoming.article ?? existing.article;
  let mergedQuotedTweet = incoming.quotedTweet;
  if (
    incoming.quotedTweet &&
    existing.quotedTweet &&
    incoming.quotedTweet.tweetId === existing.quotedTweet.tweetId
  ) {
    const qtAvatar = incoming.quotedTweet.authorAvatarUrl ?? existing.quotedTweet.authorAvatarUrl;
    const qtMedia =
      incoming.quotedTweet.media && incoming.quotedTweet.media.length > 0
        ? incoming.quotedTweet.media
        : existing.quotedTweet.media;
    const qtArticle = incoming.quotedTweet.article ?? existing.quotedTweet.article;
    mergedQuotedTweet = {
      ...incoming.quotedTweet,
      ...(qtAvatar ? { authorAvatarUrl: qtAvatar } : {}),
      ...(qtMedia && qtMedia.length > 0 ? { media: qtMedia, hasMedia: true } : {}),
      ...(qtArticle ? { article: qtArticle } : {}),
    };
  }
  return {
    ...incoming,
    ...(mergedAvatar ? { authorAvatarUrl: mergedAvatar } : {}),
    ...(mergedArticle ? { article: mergedArticle } : {}),
    ...(mergedQuotedTweet ? { quotedTweet: mergedQuotedTweet } : {}),
    firstCapturedAt: existing.firstCapturedAt,
    bookmarkedAt: incoming.bookmarkedAt ?? existing.bookmarkedAt,
    availabilityStatus:
      incoming.availabilityStatus === 'Active' ? 'Active' : incoming.availabilityStatus,
  };
}

/**
 * Computes previously Active tweetIds absent from a completed, non-interrupted Refetch All (FR-CAP-006).
 */
export function computeRefetchAllMissingIds(
  existingBookmarks: readonly BookmarkRecord[],
  seenTweetIds: ReadonlySet<string>,
): string[] {
  const missing: string[] = [];
  for (const bm of existingBookmarks) {
    if (bm.availabilityStatus === 'Active' && !seenTweetIds.has(bm.tweetId)) {
      missing.push(bm.tweetId);
    }
  }
  return missing;
}

export interface PlannedJsonMerge {
  tags: TagEntity[];
  bookmarks: BookmarkRecord[];
  annotations: UserAnnotation[];
}

/**
 * Deterministic in-memory planner for Non-Destructive JSON Merge Import (FR-STO-006):
 * - Deduplicates bookmarks by tweetId
 * - Reconciles tags by normalizedName (remapping imported tagIds to existing local tags, preserving local color)
 * - Unions tagIds per bookmark and picks newer updatedAt for stagedForRemoval
 * - Strips dangling tagId references
 */
export function planJsonMergeImport(
  current: {
    accountId: string;
    tags: readonly TagEntity[];
    bookmarks: readonly BookmarkRecord[];
    annotations: readonly UserAnnotation[];
  },
  imported: BackupEnvelope,
): PlannedJsonMerge {
  const targetAccountId = current.accountId;

  // 1. Reconcile tags by normalizedName (DAT-004 case-insensitive uniqueness)
  const tagByNormalizedName = new Map<string, TagEntity>();
  const validTagIds = new Set<string>();
  const mergedTags: TagEntity[] = [];

  for (const existingTag of current.tags) {
    tagByNormalizedName.set(existingTag.normalizedName, existingTag);
    validTagIds.add(existingTag.tagId);
    mergedTags.push(existingTag);
  }

  const importedTagIdRemap = new Map<string, string>();
  for (const impTag of imported.tags) {
    const existing = tagByNormalizedName.get(impTag.normalizedName);
    if (existing) {
      importedTagIdRemap.set(impTag.tagId, existing.tagId);
    } else {
      const remappedTag: TagEntity = {
        ...impTag,
        accountId: targetAccountId,
      };
      tagByNormalizedName.set(remappedTag.normalizedName, remappedTag);
      validTagIds.add(remappedTag.tagId);
      importedTagIdRemap.set(impTag.tagId, remappedTag.tagId);
      mergedTags.push(remappedTag);
    }
  }

  // 2. Deduplicate bookmarks by tweetId
  const bookmarkByTweetId = new Map<string, BookmarkRecord>();
  for (const existingBm of current.bookmarks) {
    bookmarkByTweetId.set(existingBm.tweetId, existingBm);
  }
  for (const impBm of imported.bookmarks) {
    const existing = bookmarkByTweetId.get(impBm.tweetId);
    const normalizedBm: BookmarkRecord = {
      ...impBm,
      accountId: targetAccountId,
    };
    if (!existing) {
      bookmarkByTweetId.set(normalizedBm.tweetId, normalizedBm);
    } else {
      const existingSeen = Date.parse(existing.lastSeenOnXAt);
      const importedSeen = Date.parse(normalizedBm.lastSeenOnXAt);
      const importedIsFresher =
        !Number.isNaN(importedSeen) && (Number.isNaN(existingSeen) || importedSeen > existingSeen);
      const fresher = importedIsFresher ? normalizedBm : existing;
      const fallback = importedIsFresher ? existing : normalizedBm;
      const earliestFirstCaptured =
        Date.parse(normalizedBm.firstCapturedAt) < Date.parse(existing.firstCapturedAt)
          ? normalizedBm.firstCapturedAt
          : existing.firstCapturedAt;
      const mergedAvatar = fresher.authorAvatarUrl ?? fallback.authorAvatarUrl;
      const mergedArticle = fresher.article ?? fallback.article;
      let mergedQuotedTweet = fresher.quotedTweet ?? fallback.quotedTweet;
      if (
        fresher.quotedTweet &&
        fallback.quotedTweet &&
        fresher.quotedTweet.tweetId === fallback.quotedTweet.tweetId
      ) {
        const qtAvatar =
          fresher.quotedTweet.authorAvatarUrl ?? fallback.quotedTweet.authorAvatarUrl;
        const qtMedia =
          fresher.quotedTweet.media && fresher.quotedTweet.media.length > 0
            ? fresher.quotedTweet.media
            : fallback.quotedTweet.media;
        const qtArticle = fresher.quotedTweet.article ?? fallback.quotedTweet.article;
        mergedQuotedTweet = {
          ...fresher.quotedTweet,
          ...(qtAvatar ? { authorAvatarUrl: qtAvatar } : {}),
          ...(qtMedia && qtMedia.length > 0 ? { media: qtMedia, hasMedia: true } : {}),
          ...(qtArticle ? { article: qtArticle } : {}),
        };
      }
      bookmarkByTweetId.set(normalizedBm.tweetId, {
        ...fresher,
        ...(mergedAvatar ? { authorAvatarUrl: mergedAvatar } : {}),
        ...(mergedArticle ? { article: mergedArticle } : {}),
        ...(mergedQuotedTweet ? { quotedTweet: mergedQuotedTweet } : {}),
        accountId: targetAccountId,
        firstCapturedAt: earliestFirstCaptured,
      });
    }
  }

  // 3. Merge annotations: union valid tagIds, newer updatedAt wins for stagedForRemoval
  const annotationByTweetId = new Map<string, UserAnnotation>();
  for (const existingAnn of current.annotations) {
    annotationByTweetId.set(existingAnn.tweetId, {
      ...existingAnn,
      tagIds: existingAnn.tagIds.filter((id) => validTagIds.has(id)),
    });
  }

  for (const impAnn of imported.annotations) {
    const remappedTagIds: string[] = [];
    for (const rawId of impAnn.tagIds) {
      const mapped = importedTagIdRemap.get(rawId) ?? rawId;
      if (validTagIds.has(mapped) && !remappedTagIds.includes(mapped)) {
        remappedTagIds.push(mapped);
      }
    }

    const existing = annotationByTweetId.get(impAnn.tweetId);
    if (!existing) {
      annotationByTweetId.set(impAnn.tweetId, {
        accountId: targetAccountId,
        tweetId: impAnn.tweetId,
        tagIds: remappedTagIds,
        stagedForRemoval: impAnn.stagedForRemoval,
        stagedAt: impAnn.stagedForRemoval ? impAnn.stagedAt : null,
        updatedAt: impAnn.updatedAt,
      });
    } else {
      const unionTags = [...existing.tagIds];
      for (const tid of remappedTagIds) {
        if (!unionTags.includes(tid)) {
          unionTags.push(tid);
        }
      }
      const existingUpdated = Date.parse(existing.updatedAt);
      const importedUpdated = Date.parse(impAnn.updatedAt);
      const importedIsNewer =
        !Number.isNaN(importedUpdated) &&
        (Number.isNaN(existingUpdated) || importedUpdated > existingUpdated);

      annotationByTweetId.set(impAnn.tweetId, {
        accountId: targetAccountId,
        tweetId: impAnn.tweetId,
        tagIds: unionTags,
        stagedForRemoval: importedIsNewer ? impAnn.stagedForRemoval : existing.stagedForRemoval,
        stagedAt: importedIsNewer
          ? impAnn.stagedForRemoval
            ? impAnn.stagedAt
            : null
          : existing.stagedAt,
        updatedAt: importedIsNewer ? impAnn.updatedAt : existing.updatedAt,
      });
    }
  }

  return {
    tags: mergedTags,
    bookmarks: [...bookmarkByTweetId.values()],
    annotations: [...annotationByTweetId.values()],
  };
}

export interface RemovalWaveSelection {
  wave: BookmarkRecord[];
  remainingStagedCount: number;
  excludedRemovedOnXCount: number;
}

/**
 * Deterministic <=25 wave selector for staged remote removals (FR-REM-005, DEC-018):
 * - Excludes bookmarks already marked RemovedOnX (routed to FR-CAP-007 local cleanup)
 * - Orders deterministically by stagedAt ascending, tie-broken by tweetId
 */
export function selectRemovalWave(
  bookmarks: readonly BookmarkRecord[],
  annotationsByTweetId: ReadonlyMap<string, UserAnnotation>,
  maxWave: number = MAX_REMOTE_REMOVAL_WAVE,
): RemovalWaveSelection {
  const eligible: Array<{ bookmark: BookmarkRecord; stagedAt: string }> = [];
  let excludedRemovedOnXCount = 0;

  for (const bm of bookmarks) {
    const ann = annotationsByTweetId.get(bm.tweetId);
    if (!ann?.stagedForRemoval) {
      continue;
    }
    if (bm.availabilityStatus === 'RemovedOnX') {
      excludedRemovedOnXCount += 1;
      continue;
    }
    eligible.push({
      bookmark: bm,
      stagedAt: ann.stagedAt ?? ann.updatedAt,
    });
  }

  eligible.sort((a, b) => {
    const cmp = a.stagedAt.localeCompare(b.stagedAt);
    if (cmp !== 0) return cmp;
    return a.bookmark.tweetId.localeCompare(b.bookmark.tweetId);
  });

  const cap = Math.max(1, Math.min(maxWave, MAX_REMOTE_REMOVAL_WAVE));
  const wave = eligible.slice(0, cap).map((entry) => entry.bookmark);
  return {
    wave,
    remainingStagedCount: Math.max(0, eligible.length - wave.length),
    excludedRemovedOnXCount,
  };
}
