import { z } from 'zod';

// Disable Zod v4 JIT (new Function) so strict CSP (script-src 'self') emits zero eval console violations
z.config({ jitless: true });
import {
  ACCOUNT_ID_REGEX,
  MAX_ALT_TEXT_LENGTH,
  MAX_IMPORT_BOOKMARKS,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_TAGS,
  MAX_TAG_NAME_LENGTH,
  MAX_TWEET_TEXT_LENGTH,
  MAX_URL_LENGTH,
  SCHEMA_VERSION,
  TWEET_ID_REGEX,
} from '../constants.ts';
import { isValidTagColorToken } from '../domain/tags.ts';
import { stripPrototypePollutionKeys } from '../sanitization/prototype.ts';
import { sanitizeAltText, sanitizeBoundedText, stripDeceptiveUnicode } from '../sanitization/unicode.ts';
import { sanitizeExternalUrl, sanitizeXMediaUrl } from '../sanitization/urls.ts';
import type {
  AccountWorkspace,
  ArticlePreview,
  BackupEnvelope,
  BookmarkRecord,
  ExternalLink,
  MediaItem,
  QuotedTweet,
  RepostContext,
  TagColorToken,
  TagEntity,
  UserAnnotation,
} from '../types/entities.ts';

const AvailabilityStatusSchema = z.enum(['Active', 'RemovedOnX', 'TweetUnavailable']);
const TagColorTokenSchema = z.string().refine(isValidTagColorToken, {
  message: 'Invalid tag color token.',
});

const TimestampSchema = z.string().max(64);
const NullableTimestampSchema = z.string().max(64).nullable();

export const AccountWorkspaceSchema = z
  .object({
    accountId: z.string().regex(ACCOUNT_ID_REGEX),
    username: z.string().max(50),
    displayName: z.string().max(200),
    avatarUrl: z.string().max(MAX_URL_LENGTH).optional(),
    lastSyncedAt: NullableTimestampSchema,
    lastExportedAt: NullableTimestampSchema,
    createdAt: TimestampSchema,
    updatedAt: TimestampSchema,
  })
  .strict();

const MediaItemSchema = z
  .object({
    type: z.enum(['image', 'video']),
    url: z.string().max(MAX_URL_LENGTH),
    posterUrl: z.string().max(MAX_URL_LENGTH).optional(),
    altText: z.string().max(MAX_ALT_TEXT_LENGTH * 2).optional(),
    width: z.number().int().positive().max(20_000).optional(),
    height: z.number().int().positive().max(20_000).optional(),
  })
  .strict();

const ExternalLinkSchema = z
  .object({
    expandedUrl: z.string().max(MAX_URL_LENGTH),
    displayUrl: z.string().max(MAX_URL_LENGTH),
  })
  .strict();

const ArticlePreviewSchema = z
  .object({
    articleId: z.string().regex(TWEET_ID_REGEX).optional(),
    title: z.string().min(1).max(300),
    previewText: z.string().max(1_000).optional(),
    coverImageUrl: z.string().max(MAX_URL_LENGTH).optional(),
    coverImageWidth: z.number().int().positive().max(20_000).optional(),
    coverImageHeight: z.number().int().positive().max(20_000).optional(),
  })
  .strict();

const QuotedTweetSchema = z
  .object({
    tweetId: z.string().regex(TWEET_ID_REGEX),
    authorDisplayName: z.string().max(200),
    authorUsername: z.string().max(50),
    authorAvatarUrl: z.string().max(MAX_URL_LENGTH).optional(),
    text: z.string().max(MAX_TWEET_TEXT_LENGTH),
    tweetCreatedAt: z.string().nullable(),
    hasMedia: z.boolean(),
    media: z.array(MediaItemSchema).max(16).optional(),
    article: ArticlePreviewSchema.optional(),
    availabilityStatus: AvailabilityStatusSchema,
  })
  .strict();

const RepostContextSchema = z
  .object({
    repostedByDisplayName: z.string().max(200),
    repostedByUsername: z.string().max(50),
  })
  .strict();

export const BookmarkRecordSchema = z
  .object({
    accountId: z.string().regex(ACCOUNT_ID_REGEX),
    tweetId: z.string().regex(TWEET_ID_REGEX),
    text: z.string().max(MAX_TWEET_TEXT_LENGTH),
    authorId: z.string().regex(ACCOUNT_ID_REGEX).nullable(),
    authorDisplayName: z.string().max(200),
    authorUsername: z.string().max(50),
    authorAvatarUrl: z.string().max(MAX_URL_LENGTH).optional(),
    tweetCreatedAt: NullableTimestampSchema,
    bookmarkedAt: NullableTimestampSchema,
    firstCapturedAt: TimestampSchema,
    lastSeenOnXAt: TimestampSchema,
    bookmarkOrderIndex: z.number().int().min(0),
    media: z.array(MediaItemSchema).max(16),
    links: z.array(ExternalLinkSchema).max(32),
    article: ArticlePreviewSchema.optional(),
    quotedTweet: QuotedTweetSchema.optional(),
    repostContext: RepostContextSchema.optional(),
    availabilityStatus: AvailabilityStatusSchema,
  })
  .strict();

export const UserAnnotationSchema = z
  .object({
    accountId: z.string().regex(ACCOUNT_ID_REGEX),
    tweetId: z.string().regex(TWEET_ID_REGEX),
    tagIds: z.array(z.string().min(1).max(100)).max(MAX_IMPORT_TAGS),
    stagedForRemoval: z.boolean(),
    stagedAt: NullableTimestampSchema,
    updatedAt: TimestampSchema,
  })
  .strict();

export const TagEntitySchema = z
  .object({
    accountId: z.string().regex(ACCOUNT_ID_REGEX),
    tagId: z.string().min(1).max(100),
    name: z.string().min(1).max(MAX_TAG_NAME_LENGTH * 2),
    normalizedName: z.string().min(1).max(MAX_TAG_NAME_LENGTH * 2),
    colorToken: TagColorTokenSchema,
    createdAt: TimestampSchema,
    updatedAt: TimestampSchema,
  })
  .strict();

export const BackupEnvelopeSchema = z
  .object({
    schemaVersion: z.number().int().min(1).max(SCHEMA_VERSION),
    exportedAt: TimestampSchema,
    account: AccountWorkspaceSchema,
    tags: z.array(TagEntitySchema).max(MAX_IMPORT_TAGS),
    annotations: z.array(UserAnnotationSchema).max(MAX_IMPORT_BOOKMARKS),
    bookmarks: z.array(BookmarkRecordSchema).max(MAX_IMPORT_BOOKMARKS),
  })
  .strict();

export type BackupParseResult =
  | { ok: true; envelope: BackupEnvelope }
  | { ok: false; error: string };

function utf8ByteLength(str: string): number {
  let bytes = 0;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      // High surrogate + low surrogate = 4 UTF-8 bytes
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * Validates, bounds-checks, strips prototype-pollution keys, and runs the full
 * ingest sanitization pipeline on imported JSON backups (IF-005, FR-STO-006, NFR-SEC-001..003).
 */
export function parseAndValidateBackupJson(
  rawText: string,
  byteLength?: number,
): BackupParseResult {
  const effectiveBytes =
    byteLength !== undefined
      ? byteLength
      : rawText.length > MAX_IMPORT_BYTES
        ? rawText.length
        : utf8ByteLength(rawText);

  if (effectiveBytes > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      error: `Backup file exceeds maximum allowed size (${Math.round(MAX_IMPORT_BYTES / (1024 * 1024))} MB).`,
    };
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Backup file is not valid JSON.' };
  }

  let stripped: unknown;
  try {
    stripped = stripPrototypePollutionKeys(parsedRaw, 24);
  } catch {
    return { ok: false, error: 'Backup JSON exceeds safe nesting depth.' };
  }

  const checked = BackupEnvelopeSchema.safeParse(stripped);
  if (!checked.success) {
    const firstIssue = checked.error.issues[0];
    const path = firstIssue?.path.join('.') || 'root';
    return {
      ok: false,
      error: `Invalid backup schema at ${path}: ${firstIssue?.message ?? 'validation failed'}`,
    };
  }

  const raw = checked.data;

  // Sanitize every string, URL, media host, and tag name through the identical ingest pipeline
  const safeAccountAvatar = raw.account.avatarUrl
    ? sanitizeXMediaUrl(raw.account.avatarUrl)
    : null;
  const sanitizedAccount: AccountWorkspace = {
    accountId: raw.account.accountId,
    username: stripDeceptiveUnicode(raw.account.username).trim().replace(/^@+/, ''),
    displayName: sanitizeBoundedText(raw.account.displayName, 200).trim(),
    ...(safeAccountAvatar ? { avatarUrl: safeAccountAvatar } : {}),
    lastSyncedAt: raw.account.lastSyncedAt,
    lastExportedAt: raw.account.lastExportedAt,
    createdAt: raw.account.createdAt,
    updatedAt: raw.account.updatedAt,
  };

  const sanitizedTags: TagEntity[] = [];
  const seenNormalizedNames = new Set<string>();
  for (const tag of raw.tags) {
    const name = stripDeceptiveUnicode(tag.name).trim();
    if (name.length === 0) {
      return { ok: false, error: 'Backup contains an empty tag name after sanitization.' };
    }
    if (name.length > MAX_TAG_NAME_LENGTH) {
      return {
        ok: false,
        error: `Backup contains tag "${name.slice(0, 20)}..." exceeding ${MAX_TAG_NAME_LENGTH} characters.`,
      };
    }
    const normalizedName = name.toLowerCase();
    if (seenNormalizedNames.has(normalizedName)) {
      return { ok: false, error: `Backup contains duplicate case-insensitive tag "${name}".` };
    }
    seenNormalizedNames.add(normalizedName);
    sanitizedTags.push({
      accountId: sanitizedAccount.accountId,
      tagId: tag.tagId,
      name,
      normalizedName,
      colorToken: tag.colorToken as TagColorToken,
      createdAt: tag.createdAt,
      updatedAt: tag.updatedAt,
    });
  }

  const sanitizeMediaList = (rawMedia: readonly z.infer<typeof MediaItemSchema>[]): MediaItem[] => {
    const sanitized: MediaItem[] = [];
    for (const m of rawMedia) {
      const safeUrl = sanitizeXMediaUrl(m.url);
      if (!safeUrl) continue;
      const item: MediaItem = { type: m.type, url: safeUrl };
      if (m.posterUrl) {
        const safePoster = sanitizeXMediaUrl(m.posterUrl);
        if (safePoster) item.posterUrl = safePoster;
      }
      const safeAlt = sanitizeAltText(m.altText);
      if (safeAlt !== undefined) item.altText = safeAlt;
      if (m.width !== undefined) item.width = m.width;
      if (m.height !== undefined) item.height = m.height;
      sanitized.push(item);
    }
    return sanitized;
  };

  const sanitizeArticlePreview = (
    rawArticle: z.infer<typeof ArticlePreviewSchema> | undefined,
  ): ArticlePreview | undefined => {
    if (!rawArticle) return undefined;
    const title = sanitizeBoundedText(rawArticle.title, 300).trim();
    if (!title) return undefined;
    const previewText = rawArticle.previewText
      ? sanitizeBoundedText(rawArticle.previewText, 1_000).trim()
      : '';
    const safeCover = rawArticle.coverImageUrl
      ? sanitizeXMediaUrl(rawArticle.coverImageUrl)
      : null;
    const article: ArticlePreview = { title };
    if (rawArticle.articleId) article.articleId = rawArticle.articleId;
    if (previewText) article.previewText = previewText;
    if (safeCover) article.coverImageUrl = safeCover;
    if (rawArticle.coverImageWidth !== undefined) {
      article.coverImageWidth = rawArticle.coverImageWidth;
    }
    if (rawArticle.coverImageHeight !== undefined) {
      article.coverImageHeight = rawArticle.coverImageHeight;
    }
    return article;
  };

  const sanitizedBookmarks: BookmarkRecord[] = raw.bookmarks.map((bm) => {
    const media = sanitizeMediaList(bm.media);

    const links: ExternalLink[] = [];
    for (const link of bm.links) {
      const safeHref = sanitizeExternalUrl(link.expandedUrl);
      if (!safeHref) continue;
      links.push({
        expandedUrl: safeHref,
        displayUrl: sanitizeBoundedText(link.displayUrl, MAX_URL_LENGTH).trim() || safeHref,
      });
    }

    const safeAuthorAvatar = bm.authorAvatarUrl ? sanitizeXMediaUrl(bm.authorAvatarUrl) : null;
    const sanitizedArticle = sanitizeArticlePreview(bm.article);
    const record: BookmarkRecord = {
      accountId: sanitizedAccount.accountId,
      tweetId: bm.tweetId,
      text: sanitizeBoundedText(bm.text, MAX_TWEET_TEXT_LENGTH),
      authorId: bm.authorId,
      authorDisplayName: sanitizeBoundedText(bm.authorDisplayName, 200).trim(),
      authorUsername: stripDeceptiveUnicode(bm.authorUsername).trim().replace(/^@+/, ''),
      ...(safeAuthorAvatar ? { authorAvatarUrl: safeAuthorAvatar } : {}),
      tweetCreatedAt: bm.tweetCreatedAt,
      bookmarkedAt: bm.bookmarkedAt,
      firstCapturedAt: bm.firstCapturedAt,
      lastSeenOnXAt: bm.lastSeenOnXAt,
      bookmarkOrderIndex: bm.bookmarkOrderIndex,
      media,
      links,
      ...(sanitizedArticle ? { article: sanitizedArticle } : {}),
      availabilityStatus: bm.availabilityStatus,
    };

    if (bm.quotedTweet) {
      const safeQtAvatar = bm.quotedTweet.authorAvatarUrl
        ? sanitizeXMediaUrl(bm.quotedTweet.authorAvatarUrl)
        : null;
      const qtMedia = bm.quotedTweet.media ? sanitizeMediaList(bm.quotedTweet.media) : [];
      const qtArticle = sanitizeArticlePreview(bm.quotedTweet.article);
      const qt: QuotedTweet = {
        tweetId: bm.quotedTweet.tweetId,
        authorDisplayName: sanitizeBoundedText(bm.quotedTweet.authorDisplayName, 200).trim(),
        authorUsername: stripDeceptiveUnicode(bm.quotedTweet.authorUsername).trim().replace(/^@+/, ''),
        ...(safeQtAvatar ? { authorAvatarUrl: safeQtAvatar } : {}),
        text: sanitizeBoundedText(bm.quotedTweet.text, MAX_TWEET_TEXT_LENGTH),
        tweetCreatedAt: bm.quotedTweet.tweetCreatedAt,
        hasMedia: bm.quotedTweet.hasMedia || qtMedia.length > 0,
        ...(qtMedia.length > 0 ? { media: qtMedia } : {}),
        ...(qtArticle ? { article: qtArticle } : {}),
        availabilityStatus: bm.quotedTweet.availabilityStatus,
      };
      record.quotedTweet = qt;
    }

    if (bm.repostContext) {
      const rc: RepostContext = {
        repostedByDisplayName: sanitizeBoundedText(bm.repostContext.repostedByDisplayName, 200).trim(),
        repostedByUsername: stripDeceptiveUnicode(bm.repostContext.repostedByUsername)
          .trim()
          .replace(/^@+/, ''),
      };
      record.repostContext = rc;
    }

    return record;
  });

  const validTagIdSet = new Set(sanitizedTags.map((t) => t.tagId));
  const sanitizedAnnotations: UserAnnotation[] = raw.annotations.map((ann) => ({
    accountId: sanitizedAccount.accountId,
    tweetId: ann.tweetId,
    tagIds: ann.tagIds.filter((id) => validTagIdSet.has(id)),
    stagedForRemoval: ann.stagedForRemoval,
    stagedAt: ann.stagedForRemoval ? ann.stagedAt : null,
    updatedAt: ann.updatedAt,
  }));

  return {
    ok: true,
    envelope: {
      schemaVersion: raw.schemaVersion,
      exportedAt: raw.exportedAt,
      account: sanitizedAccount,
      tags: sanitizedTags,
      annotations: sanitizedAnnotations,
      bookmarks: sanitizedBookmarks,
    },
  };
}
