import { MAX_TWEET_TEXT_LENGTH, MAX_URL_LENGTH } from '../constants.ts';
import { sanitizeAltText, sanitizeBoundedText, stripDeceptiveUnicode } from '../sanitization/unicode.ts';
import { isValidAccountId, isValidTweetId, sanitizeExternalUrl, sanitizeXMediaUrl } from '../sanitization/urls.ts';
import { BookmarkRecordSchema } from './entities.schema.ts';
import type {
  ArticlePreview,
  AvailabilityStatus,
  BookmarkRecord,
  DriftDiagnostic,
  ExternalLink,
  MediaItem,
  QuotedTweet,
  RepostContext,
} from '../types/entities.ts';

type UnknownRecord = Record<string, unknown>;

function asRecord(val: unknown): UnknownRecord | null {
  return val !== null && typeof val === 'object' && !Array.isArray(val)
    ? (val as UnknownRecord)
    : null;
}

function asString(val: unknown): string | null {
  return typeof val === 'string' ? val : null;
}

function asNumber(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function parseTwitterDateToIso(raw: string | null): string | null {
  if (!raw) return null;
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString();
}

function extractTweetCreatedAt(tweetObj: UnknownRecord, legacy: UnknownRecord | null): string | null {
  // New x-web Relay schema uses details.created_at_ms (numeric epoch milliseconds)
  const details = asRecord(tweetObj['details']);
  const createdAtMs = asNumber(details?.['created_at_ms']);
  if (createdAtMs !== null && createdAtMs > 0) {
    const dt = new Date(createdAtMs);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toISOString();
    }
  }
  // Legacy X GraphQL schema uses legacy.created_at (RFC 2822 string)
  return parseTwitterDateToIso(asString(legacy?.['created_at']));
}

function unwrapTweetResult(rawResult: unknown): {
  status: AvailabilityStatus;
  tweetObj: UnknownRecord | null;
} {
  const obj = asRecord(rawResult);
  if (!obj) {
    return { status: 'TweetUnavailable', tweetObj: null };
  }
  const typename = asString(obj['__typename']);
  if (typename === 'TweetTombstone' || typename === 'TweetUnavailable') {
    return { status: 'TweetUnavailable', tweetObj: obj };
  }
  if (typename === 'TweetWithVisibilityResults') {
    const inner = asRecord(obj['tweet']);
    if (!inner) {
      return { status: 'TweetUnavailable', tweetObj: null };
    }
    return unwrapTweetResult(inner);
  }
  return { status: 'Active', tweetObj: obj };
}

function extractAuthor(tweetObj: UnknownRecord): {
  authorId: string | null;
  displayName: string;
  username: string;
  avatarUrl: string | undefined;
} {
  const core = asRecord(tweetObj['core']);
  const userResults = asRecord(core?.['user_results']);
  const result = asRecord(userResults?.['result']);
  const userCore = asRecord(result?.['core']);
  const legacy = asRecord(result?.['legacy']);
  const avatarObj = asRecord(result?.['avatar']);
  const rawRestId = asString(result?.['rest_id']);
  const authorId = rawRestId && isValidAccountId(rawRestId) ? rawRestId : null;
  const rawName = asString(userCore?.['name']) ?? asString(legacy?.['name']) ?? '';
  const rawScreenName =
    asString(userCore?.['screen_name']) ?? asString(legacy?.['screen_name']) ?? '';
  const rawAvatarUrl =
    asString(avatarObj?.['image_url']) ??
    asString(legacy?.['profile_image_url_https']) ??
    asString(userCore?.['profile_image_url_https']) ??
    '';
  const avatarUrl = sanitizeXMediaUrl(rawAvatarUrl) ?? undefined;
  const displayName = sanitizeBoundedText(rawName, 200).trim();
  const username = stripDeceptiveUnicode(rawScreenName).trim().replace(/^@+/, '').slice(0, 50);
  return { authorId, displayName, username, avatarUrl };
}

function extractTweetText(tweetObj: UnknownRecord): string {
  // Prefer full long-form note_tweet text when present (DAT-002, FR-DSP-001)
  const noteTweet = asRecord(tweetObj['note_tweet']);
  const noteResults = asRecord(noteTweet?.['note_tweet_results']);
  const noteResult = asRecord(noteResults?.['result']);
  const noteText = asString(noteResult?.['text']);
  if (noteText && noteText.length > 0) {
    return sanitizeBoundedText(noteText, MAX_TWEET_TEXT_LENGTH);
  }
  // New x-web Relay schema stores text in details.full_text
  const details = asRecord(tweetObj['details']);
  const detailsText = asString(details?.['full_text']);
  if (detailsText && detailsText.length > 0) {
    return sanitizeBoundedText(detailsText, MAX_TWEET_TEXT_LENGTH);
  }
  // Legacy X GraphQL schema stores text in legacy.full_text
  const legacy = asRecord(tweetObj['legacy']);
  const fullText = asString(legacy?.['full_text']) ?? asString(legacy?.['text']) ?? '';
  return sanitizeBoundedText(fullText, MAX_TWEET_TEXT_LENGTH);
}

function extractMedia(tweetObj: UnknownRecord, legacy: UnknownRecord | null): MediaItem[] {
  // New x-web Relay schema uses media_entities2 / media_entities; legacy uses legacy.extended_entities.media / legacy.entities.media
  const relayMedia2 = Array.isArray(tweetObj['media_entities2']) ? tweetObj['media_entities2'] : null;
  const relayMedia1 = Array.isArray(tweetObj['media_entities']) ? tweetObj['media_entities'] : null;
  const extMedia = Array.isArray(asRecord(legacy?.['extended_entities'])?.['media'])
    ? (asRecord(legacy?.['extended_entities'])?.['media'] as unknown[])
    : null;
  const entMedia = Array.isArray(asRecord(legacy?.['entities'])?.['media'])
    ? (asRecord(legacy?.['entities'])?.['media'] as unknown[])
    : null;
  const mediaList =
    (relayMedia2 && relayMedia2.length > 0 ? relayMedia2 : null) ??
    (relayMedia1 && relayMedia1.length > 0 ? relayMedia1 : null) ??
    (extMedia && extMedia.length > 0 ? extMedia : null) ??
    (entMedia && entMedia.length > 0 ? entMedia : null) ??
    [];
  const items: MediaItem[] = [];

  for (const rawMedia of mediaList) {
    if (items.length >= 16) break;
    const m = asRecord(rawMedia);
    if (!m) continue;
    const rawType = asString(m['type']);
    const posterUrl = sanitizeXMediaUrl(asString(m['media_url_https']) ?? '');
    const altText = sanitizeAltText(asString(m['ext_alt_text']));
    const origInfo = asRecord(m['original_info']);
    const width = asNumber(origInfo?.['width']);
    const height = asNumber(origInfo?.['height']);

    if (rawType === 'video' || rawType === 'animated_gif') {
      const videoInfo = asRecord(m['video_info']);
      const variants = Array.isArray(videoInfo?.['variants']) ? videoInfo['variants'] : [];
      let bestMp4Url: string | null = null;
      let bestBitrate = -1;
      for (const rawVar of variants) {
        const v = asRecord(rawVar);
        if (!v) continue;
        if (asString(v['content_type']) !== 'video/mp4') continue;
        const candidateUrl = sanitizeXMediaUrl(asString(v['url']) ?? '');
        if (!candidateUrl) continue;
        const bitrate = asNumber(v['bitrate']) ?? 0;
        if (bitrate >= bestBitrate) {
          bestBitrate = bitrate;
          bestMp4Url = candidateUrl;
        }
      }
      const primaryUrl = bestMp4Url ?? posterUrl;
      if (!primaryUrl) continue;
      const mediaItem: MediaItem = { type: 'video', url: primaryUrl };
      if (posterUrl) mediaItem.posterUrl = posterUrl;
      if (altText !== undefined) mediaItem.altText = altText;
      if (width !== null && width > 0) mediaItem.width = Math.round(width);
      if (height !== null && height > 0) mediaItem.height = Math.round(height);
      items.push(mediaItem);
    } else if (posterUrl) {
      const mediaItem: MediaItem = { type: 'image', url: posterUrl };
      if (altText !== undefined) mediaItem.altText = altText;
      if (width !== null && width > 0) mediaItem.width = Math.round(width);
      if (height !== null && height > 0) mediaItem.height = Math.round(height);
      items.push(mediaItem);
    }
  }

  return items;
}

function extractLinks(tweetObj: UnknownRecord, legacy: UnknownRecord | null): ExternalLink[] {
  // New x-web Relay schema uses url_entities; legacy uses legacy.entities.urls
  const relayUrls = Array.isArray(tweetObj['url_entities']) ? tweetObj['url_entities'] : null;
  const entities = asRecord(legacy?.['entities']);
  const legacyUrls = Array.isArray(entities?.['urls']) ? entities['urls'] : [];
  const urls = relayUrls && relayUrls.length > 0 ? relayUrls : legacyUrls;
  const links: ExternalLink[] = [];

  for (const rawUrl of urls) {
    if (links.length >= 32) break;
    const u = asRecord(rawUrl);
    if (!u) continue;
    const expanded = sanitizeExternalUrl(asString(u['expanded_url']) ?? asString(u['url']) ?? '');
    if (!expanded) continue;
    const display = sanitizeBoundedText(asString(u['display_url']) ?? expanded, MAX_URL_LENGTH).trim();
    links.push({
      expandedUrl: expanded,
      displayUrl: display || expanded,
    });
  }

  return links;
}

function extractArticle(tweetObj: UnknownRecord): ArticlePreview | undefined {
  // Support standard X GraphQL (`article.article_results.result`), Relay (`article_results.result`), or direct `article`
  const articleWrapper = asRecord(tweetObj['article']);
  const articleResults =
    asRecord(articleWrapper?.['article_results']) ?? asRecord(tweetObj['article_results']);
  const result = asRecord(articleResults?.['result']) ?? articleWrapper;
  if (!result) return undefined;

  const rawTitle = asString(result['title']);
  if (!rawTitle) return undefined;
  const title = sanitizeBoundedText(rawTitle, 300).trim();
  if (!title) return undefined;

  const rawArticleId = asString(result['rest_id']);
  const articleId = rawArticleId && isValidTweetId(rawArticleId) ? rawArticleId : undefined;

  const rawPreview = asString(result['preview_text']) ?? asString(result['plain_text']) ?? '';
  const previewText = sanitizeBoundedText(rawPreview, 1_000).trim();

  const coverMedia = asRecord(result['cover_media']);
  const mediaInfo = asRecord(coverMedia?.['media_info']);
  const rawCoverUrl =
    asString(mediaInfo?.['original_img_url']) ??
    asString(mediaInfo?.['url']) ??
    asString(coverMedia?.['media_url_https']) ??
    '';
  const coverImageUrl = sanitizeXMediaUrl(rawCoverUrl) ?? undefined;

  const origInfo = asRecord(coverMedia?.['original_info']);
  const rawWidth =
    asNumber(mediaInfo?.['original_img_width']) ?? asNumber(origInfo?.['width']);
  const rawHeight =
    asNumber(mediaInfo?.['original_img_height']) ?? asNumber(origInfo?.['height']);

  const article: ArticlePreview = { title };
  if (articleId) article.articleId = articleId;
  if (previewText) article.previewText = previewText;
  if (coverImageUrl) article.coverImageUrl = coverImageUrl;
  if (rawWidth !== null && rawWidth > 0) article.coverImageWidth = Math.round(rawWidth);
  if (rawHeight !== null && rawHeight > 0) article.coverImageHeight = Math.round(rawHeight);
  return article;
}

function extractQuotedTweet(tweetObj: UnknownRecord): QuotedTweet | undefined {
  // New x-web Relay uses quoted_tweet_results; legacy uses quoted_status_result
  const quotedContainer =
    asRecord(tweetObj['quoted_tweet_results']) ?? asRecord(tweetObj['quoted_status_result']);
  if (!quotedContainer) return undefined;
  const unwrapped = unwrapTweetResult(quotedContainer['result']);
  if (unwrapped.status === 'TweetUnavailable' || !unwrapped.tweetObj) {
    const fallbackId =
      asString(quotedContainer['rest_id']) ??
      asString(asRecord(tweetObj['legacy'])?.['quoted_status_id_str']);
    if (!fallbackId || !isValidTweetId(fallbackId)) {
      return undefined;
    }
    return {
      tweetId: fallbackId,
      authorDisplayName: '',
      authorUsername: '',
      text: 'Quoted tweet is unavailable.',
      tweetCreatedAt: null,
      hasMedia: false,
      availabilityStatus: 'TweetUnavailable',
    };
  }

  const qtObj = unwrapped.tweetObj;
  const qtId = asString(qtObj['rest_id']);
  if (!qtId || !isValidTweetId(qtId)) {
    return undefined;
  }
  const qtLegacy = asRecord(qtObj['legacy']);
  const qtAuthor = extractAuthor(qtObj);
  const qtMedia = extractMedia(qtObj, qtLegacy);
  const qtArticle = extractArticle(qtObj);

  return {
    tweetId: qtId,
    authorDisplayName: qtAuthor.displayName,
    authorUsername: qtAuthor.username,
    ...(qtAuthor.avatarUrl ? { authorAvatarUrl: qtAuthor.avatarUrl } : {}),
    text: extractTweetText(qtObj),
    tweetCreatedAt: extractTweetCreatedAt(qtObj, qtLegacy),
    hasMedia: qtMedia.length > 0,
    ...(qtMedia.length > 0 ? { media: qtMedia } : {}),
    ...(qtArticle ? { article: qtArticle } : {}),
    availabilityStatus: 'Active',
  };
}

export interface GraphqlErrorSignal {
  kind: 'RATE_LIMIT_429' | 'AUTH_EXPIRED' | 'CHALLENGE_DETECTED' | 'GRAPHQL_ERROR';
  message: string;
}

export interface NormalizedBookmarksPage {
  bookmarks: BookmarkRecord[];
  bottomCursor: string | null;
  graphqlError: GraphqlErrorSignal | null;
  driftDiagnostics: DriftDiagnostic[];
}

function detectGraphqlError(root: UnknownRecord): GraphqlErrorSignal | null {
  const errors = root['errors'];
  if (!Array.isArray(errors) || errors.length === 0) {
    return null;
  }
  for (const rawErr of errors) {
    const err = asRecord(rawErr);
    if (!err) continue;
    const code = asNumber(err['code']);
    const msg = (asString(err['message']) ?? '').toLowerCase();
    if (code === 88 || msg.includes('rate limit')) {
      return { kind: 'RATE_LIMIT_429', message: 'X GraphQL reported rate limit exceeded.' };
    }
    if (code === 32 || code === 239 || msg.includes('authenticate') || msg.includes('unauthorized')) {
      return { kind: 'AUTH_EXPIRED', message: 'X GraphQL reported expired or invalid authentication.' };
    }
    if (code === 326 || msg.includes('locked') || msg.includes('challenge') || msg.includes('verify')) {
      return { kind: 'CHALLENGE_DETECTED', message: 'X GraphQL reported account verification/challenge required.' };
    }
  }
  return { kind: 'GRAPHQL_ERROR', message: 'X GraphQL returned an error payload.' };
}

function findTimelineInstructions(node: unknown, depth = 0): unknown[] | null {
  if (depth > 6) return null;
  const rec = asRecord(node);
  if (!rec) return null;
  if (Array.isArray(rec['instructions'])) {
    return rec['instructions'];
  }
  const timeline = asRecord(rec['timeline']);
  if (timeline && Array.isArray(timeline['instructions'])) {
    return timeline['instructions'];
  }
  for (const val of Object.values(rec)) {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const found = findTimelineInstructions(val, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Normalizes a raw X GraphQL Bookmarks response payload (both legacy `Bookmarks` and new `x-web`
 * Relay `BookmarkTimeline`) into validated, sanitized BookmarkRecord entities with non-sensitive
 * drift diagnostics (NFR-REL-001, NFR-SEC-005).
 */
export function normalizeXBookmarksPayload(
  rawPayload: unknown,
  context: {
    accountId: string;
    capturedAt: string;
    startingOrderIndex?: number;
  },
): NormalizedBookmarksPage {
  const driftDiagnostics: DriftDiagnostic[] = [];
  const root = asRecord(rawPayload);
  if (!root) {
    driftDiagnostics.push({
      code: 'INVALID_ROOT',
      fieldPath: '$',
      message: 'GraphQL payload root is not a JSON object.',
    });
    return { bookmarks: [], bottomCursor: null, graphqlError: null, driftDiagnostics };
  }

  const graphqlError = detectGraphqlError(root);

  const data = asRecord(root['data']) ?? root;
  const bookmarkTimeline =
    asRecord(data['bookmark_timeline_v2']) ?? asRecord(data['bookmark_timeline']);
  const timeline = asRecord(bookmarkTimeline?.['timeline']);
  const instructions =
    (Array.isArray(timeline?.['instructions']) ? timeline['instructions'] : null) ??
    findTimelineInstructions(data);

  if (!instructions) {
    if (!graphqlError) {
      driftDiagnostics.push({
        code: 'MISSING_INSTRUCTIONS',
        fieldPath: 'data.bookmark_timeline_v2.timeline.instructions',
        message: 'Expected timeline instructions array was not found.',
      });
    }
    return { bookmarks: [], bottomCursor: null, graphqlError, driftDiagnostics };
  }

  const bookmarks: BookmarkRecord[] = [];
  let bottomCursor: string | null = null;
  let orderIndex = context.startingOrderIndex ?? 0;

  for (let iIdx = 0; iIdx < instructions.length; iIdx += 1) {
    const instr = asRecord(instructions[iIdx]);
    if (!instr) continue;
    const rawEntries: unknown[] = [];
    if (Array.isArray(instr['entries'])) {
      rawEntries.push(...instr['entries']);
    }
    if (instr['entry']) {
      rawEntries.push(instr['entry']);
    }
    const moduleItems = Array.isArray(instr['moduleItems'])
      ? instr['moduleItems']
      : Array.isArray(instr['module_items'])
        ? instr['module_items']
        : null;
    if (moduleItems) {
      for (const modItem of moduleItems) {
        const mRec = asRecord(modItem);
        if (mRec) {
          rawEntries.push({
            entryId: mRec['entry_id'] ?? mRec['entryId'] ?? '',
            content: asRecord(mRec['item']) ?? mRec,
          });
        }
      }
    }

    for (let eIdx = 0; eIdx < rawEntries.length; eIdx += 1) {
      const entry = asRecord(rawEntries[eIdx]);
      if (!entry) continue;
      // Support both new x-web snake_case `entry_id` and legacy camelCase `entryId`
      const entryId = asString(entry['entry_id']) ?? asString(entry['entryId']) ?? '';
      const content = asRecord(entry['content']);
      if (!content) continue;

      // Flatten TimelineTimelineModule entries (`content.items`) if bookmarks are grouped in a module
      const nestedModuleItems = Array.isArray(content['items']) ? content['items'] : null;
      if (nestedModuleItems && nestedModuleItems.length > 0) {
        for (const modItem of nestedModuleItems) {
          const mRec = asRecord(modItem);
          if (mRec) {
            rawEntries.push({
              entryId: mRec['entry_id'] ?? mRec['entryId'] ?? '',
              content: asRecord(mRec['item']) ?? mRec,
            });
          }
        }
        continue;
      }

      // Support both new x-web `content.content` and legacy `content.itemContent`
      const itemContent = asRecord(content['content']) ?? asRecord(content['itemContent']);
      const cursorType =
        asString(content['cursor_type']) ??
        asString(content['cursorType']) ??
        asString(itemContent?.['cursor_type']) ??
        asString(itemContent?.['cursorType']);

      const cursorTypeLower = cursorType?.toLowerCase();

      if (cursorTypeLower === 'bottom' || entryId.startsWith('cursor-bottom-')) {
        const cursorVal = asString(content['value']) ?? asString(itemContent?.['value']);
        if (cursorVal) {
          bottomCursor = cursorVal;
        }
        continue;
      }

      if (cursorTypeLower === 'top' || entryId.startsWith('cursor-top-')) {
        continue;
      }

      const tweetResults = asRecord(itemContent?.['tweet_results']);
      if (!tweetResults) {
        continue;
      }

      const unwrapped = unwrapTweetResult(tweetResults['result']);
      if (unwrapped.status === 'TweetUnavailable' || !unwrapped.tweetObj) {
        const matchId = /tweet-(\d{1,20})/.exec(entryId);
        const fallbackTweetId = asString(tweetResults['rest_id']) ?? matchId?.[1] ?? null;
        if (!fallbackTweetId || !isValidTweetId(fallbackTweetId)) {
          driftDiagnostics.push({
            code: 'SKIPPED_TOMBSTONE_NO_ID',
            fieldPath: `instructions[${iIdx}].entries[${eIdx}]`,
            message: 'Skipped unavailable tweet entry without a valid numeric tweetId.',
          });
          continue;
        }
        bookmarks.push({
          accountId: context.accountId,
          tweetId: fallbackTweetId,
          text: 'This tweet is unavailable on X.',
          authorId: null,
          authorDisplayName: '',
          authorUsername: '',
          tweetCreatedAt: null,
          bookmarkedAt: null,
          firstCapturedAt: context.capturedAt,
          lastSeenOnXAt: context.capturedAt,
          bookmarkOrderIndex: orderIndex,
          media: [],
          links: [],
          availabilityStatus: 'TweetUnavailable',
        });
        orderIndex += 1;
        continue;
      }

      let primaryTweetObj = unwrapped.tweetObj;
      let repostContext: RepostContext | undefined;

      // Unwrap repost wrapper if bookmarked entry is a repost (supports legacy + x-web)
      const outerLegacy = asRecord(primaryTweetObj['legacy']);
      const rtContainer =
        asRecord(primaryTweetObj['retweeted_tweet_results']) ??
        asRecord(outerLegacy?.['retweeted_status_result']);
      if (rtContainer) {
        const reposter = extractAuthor(primaryTweetObj);
        const innerUnwrapped = unwrapTweetResult(rtContainer['result']);
        if (innerUnwrapped.status === 'Active' && innerUnwrapped.tweetObj) {
          repostContext = {
            repostedByDisplayName: reposter.displayName,
            repostedByUsername: reposter.username,
          };
          primaryTweetObj = innerUnwrapped.tweetObj;
        }
      }

      const legacy = asRecord(primaryTweetObj['legacy']);
      const tweetId =
        asString(primaryTweetObj['rest_id']) ??
        (!repostContext ? asString(tweetResults['rest_id']) : null) ??
        asString(legacy?.['id_str']);
      if (!tweetId || !isValidTweetId(tweetId)) {
        driftDiagnostics.push({
          code: 'INVALID_TWEET_ID',
          fieldPath: `instructions[${iIdx}].entries[${eIdx}].rest_id`,
          message: 'Skipped bookmark entry with missing or invalid numeric tweetId.',
        });
        continue;
      }

      const author = extractAuthor(primaryTweetObj);
      const record: BookmarkRecord = {
        accountId: context.accountId,
        tweetId,
        text: extractTweetText(primaryTweetObj),
        authorId: author.authorId,
        authorDisplayName: author.displayName,
        authorUsername: author.username,
        ...(author.avatarUrl ? { authorAvatarUrl: author.avatarUrl } : {}),
        tweetCreatedAt: extractTweetCreatedAt(primaryTweetObj, legacy),
        // Leave bookmarkedAt null until OQ-002 sortIndex semantics are empirically verified (DEC-015)
        bookmarkedAt: null,
        firstCapturedAt: context.capturedAt,
        lastSeenOnXAt: context.capturedAt,
        bookmarkOrderIndex: orderIndex,
        media: extractMedia(primaryTweetObj, legacy),
        links: extractLinks(primaryTweetObj, legacy),
        availabilityStatus: 'Active',
      };

      const article = extractArticle(primaryTweetObj);
      if (article) {
        record.article = article;
      }

      const quotedTweet = extractQuotedTweet(primaryTweetObj);
      if (quotedTweet) {
        record.quotedTweet = quotedTweet;
      }
      if (repostContext) {
        record.repostContext = repostContext;
      }

      const checked = BookmarkRecordSchema.safeParse(record);
      if (!checked.success) {
        driftDiagnostics.push({
          code: 'SCHEMA_VALIDATION_SKIPPED',
          fieldPath: `instructions[${iIdx}].entries[${eIdx}]`,
          message: 'Skipped bookmark entry failing schema validation.',
        });
        continue;
      }

      bookmarks.push(record);
      orderIndex += 1;
    }
  }

  return { bookmarks, bottomCursor, graphqlError, driftDiagnostics };
}
