import { useEffect, useState } from 'react';
import { ExternalLink, Link2, Repeat2, Trash2 } from 'lucide-react';
import {
  buildCanonicalProfileUrl,
  buildCanonicalTweetUrl,
  isValidXUsername,
  sanitizeExternalUrl,
  type BookmarkViewItem,
  type TagEntity,
} from '@xbm/shared';
import { TagPicker } from '../tags/TagPicker.tsx';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Checkbox } from '../ui/Checkbox.tsx';
import { cn } from '../ui/cn.ts';
import { UserAvatar } from '../ui/UserAvatar.tsx';
import { ArticleCard } from './ArticleCard.tsx';
import { MediaGallerySlider } from './MediaGallerySlider.tsx';
import { CollapsibleTweetText } from './RichTweetText.tsx';

export interface BookmarkCardProps {
  item: BookmarkViewItem;
  allTags: readonly TagEntity[];
  tagById: ReadonlyMap<string, TagEntity>;
  selected: boolean;
  keyboardFocused?: boolean;
  privacyMode: boolean;
  onToggleSelect: (tweetId: string) => void;
  onToggleTag: (tweetId: string, tagId: string, assign: boolean) => Promise<void>;
  onCreateAndAssignTag: (tweetId: string, name: string) => Promise<void>;
  onToggleStage: (tweetId: string, staged: boolean) => Promise<void>;
  onHashtagClick?: (hashtag: string) => void;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return 'Date unavailable';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Date unavailable';
  return dt.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function isBareTcoUrl(text: string): boolean {
  return /^https?:\/\/t\.co\/[A-Za-z0-9]+$/i.test(text.trim());
}

function isXArticleLinkUrl(url: string): boolean {
  return /^https?:\/\/(?:x\.com|twitter\.com)\/(?:i\/article\/|[A-Za-z0-9_]{1,15}\/article\/)/i.test(
    url,
  );
}

export function BookmarkCard({
  item,
  allTags,
  tagById,
  selected,
  keyboardFocused = false,
  privacyMode,
  onToggleSelect,
  onToggleTag,
  onCreateAndAssignTag,
  onToggleStage,
  onHashtagClick,
}: BookmarkCardProps) {
  const { bookmark, annotation } = item;
  const [mediaLoadedOverride, setMediaLoadedOverride] = useState(false);

  // Reset per-card load override whenever global Privacy Mode is turned back ON (QA m-03)
  useEffect(() => {
    if (privacyMode) {
      setMediaLoadedOverride(false);
    }
  }, [privacyMode]);

  // Safe validated tokens ONLY for trusted control accessible names (NFR-A11Y-007)
  const safeHandle = isValidXUsername(bookmark.authorUsername)
    ? `@${bookmark.authorUsername}`
    : 'unknown author';
  const safeIdentity = `${safeHandle} (${bookmark.tweetId})`;
  const headingId = `bm-h-${bookmark.tweetId}`;

  const canonicalUrl = buildCanonicalTweetUrl(bookmark.tweetId, bookmark.authorUsername);
  const profileUrl = buildCanonicalProfileUrl(bookmark.authorUsername);
  const quotedProfileUrl = bookmark.quotedTweet
    ? buildCanonicalProfileUrl(bookmark.quotedTweet.authorUsername)
    : null;
  const quotedCanonicalUrl = bookmark.quotedTweet
    ? buildCanonicalTweetUrl(bookmark.quotedTweet.tweetId, bookmark.quotedTweet.authorUsername)
    : null;
  const quotedSafeHandle =
    bookmark.quotedTweet && isValidXUsername(bookmark.quotedTweet.authorUsername)
      ? `@${bookmark.quotedTweet.authorUsername}`
      : 'unknown author';
  const quotedSafeIdentity = bookmark.quotedTweet
    ? `${quotedSafeHandle} (${bookmark.quotedTweet.tweetId})`
    : '';
  const quotedMedia = bookmark.quotedTweet?.media ?? [];
  const assignedTagIds = annotation?.tagIds ?? [];
  const isStaged = Boolean(annotation?.stagedForRemoval);
  const showMedia = !privacyMode || mediaLoadedOverride;

  const secondaryDateIso = bookmark.bookmarkedAt ?? bookmark.firstCapturedAt;
  const secondaryDateLabel = bookmark.bookmarkedAt
    ? `Bookmarked ${formatShortDate(bookmark.bookmarkedAt)}`
    : `Synced ${formatShortDate(bookmark.firstCapturedAt)}`;

  const safeLinks = bookmark.links
    .map((link) => {
      const safeHref = sanitizeExternalUrl(link.expandedUrl);
      if (!safeHref) return null;
      if (bookmark.article && isXArticleLinkUrl(safeHref)) return null;
      return { ...link, safeHref };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const showPrimaryText =
    bookmark.text.trim().length > 0 && !(bookmark.article && isBareTcoUrl(bookmark.text));
  const showQuotedText = Boolean(
    bookmark.quotedTweet &&
      bookmark.quotedTweet.text.trim().length > 0 &&
      !(bookmark.quotedTweet.article && isBareTcoUrl(bookmark.quotedTweet.text)),
  );

  return (
    <article
      aria-labelledby={headingId}
      data-tweet-id={bookmark.tweetId}
      data-selected={selected ? 'true' : undefined}
      data-keyboard-focused={keyboardFocused ? 'true' : undefined}
      className={cn(
        'group border-b border-[var(--x-border)] bg-[var(--x-bg)] px-3 py-3 text-[var(--x-text)] transition-colors duration-150 break-words hover:bg-[var(--x-feed-hover)] sm:px-4',
        selected &&
          'bg-[color-mix(in_srgb,var(--x-accent)_10%,var(--x-bg))] shadow-[inset_3px_0_0_var(--x-accent)]',
        keyboardFocused &&
          'ring-2 ring-inset ring-[var(--x-accent)]/75 bg-[color-mix(in_srgb,var(--x-accent)_6%,var(--x-bg))]',
      )}
    >
      {bookmark.repostContext && (
        <div className="mb-1 flex items-center gap-2 pl-9 text-xs font-bold text-[var(--x-muted)]">
          <Repeat2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span dir="auto">
            Reposted by{' '}
            {bookmark.repostContext.repostedByDisplayName ||
              `@${bookmark.repostContext.repostedByUsername}`}
          </span>
        </div>
      )}

      <div className="grid grid-cols-[36px_minmax(0,1fr)] items-start gap-x-2.5 sm:grid-cols-[40px_minmax(0,1fr)] sm:gap-x-3">
        {/* Left column: X profile picture (respecting Privacy Mode & no-referrer) with monogram fallback */}
        <UserAvatar
          avatarUrl={bookmark.authorAvatarUrl}
          displayName={bookmark.authorDisplayName}
          username={bookmark.authorUsername}
          privacyMode={privacyMode}
          size="lg"
        />

        {/* Right column: Header, BiDi body, media, quote, links, tags & X action bar */}
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 leading-snug">
              <h3
                id={headingId}
                dir="auto"
                className="xbm-bidi m-0 text-[15px] font-bold text-[var(--x-text)]"
              >
                {profileUrl ? (
                  <a
                    href={profileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-inherit no-underline hover:underline"
                  >
                    {bookmark.authorDisplayName || safeHandle}
                  </a>
                ) : (
                  bookmark.authorDisplayName || safeHandle
                )}
              </h3>
              {profileUrl ? (
                <a
                  href={profileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  dir="ltr"
                  aria-label={`Open ${safeHandle} profile on X`}
                  className="whitespace-nowrap text-sm text-[var(--x-muted)] no-underline transition-colors hover:text-[var(--x-accent-text)] hover:underline"
                >
                  {safeHandle}
                </a>
              ) : (
                <span className="whitespace-nowrap text-sm text-[var(--x-muted)]" dir="ltr">
                  {safeHandle}
                </span>
              )}
              <span className="text-sm text-[var(--x-muted)]" aria-hidden="true">
                ·
              </span>
              <span
                className="whitespace-nowrap text-sm text-[var(--x-muted)]"
                title={bookmark.tweetCreatedAt ?? undefined}
              >
                <time dateTime={bookmark.tweetCreatedAt ?? undefined}>
                  {formatShortDate(bookmark.tweetCreatedAt)}
                </time>
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {bookmark.availabilityStatus === 'RemovedOnX' && (
                <Badge tone="neutral">Removed on X</Badge>
              )}
              {bookmark.availabilityStatus === 'TweetUnavailable' && (
                <Badge tone="warning">Unavailable</Badge>
              )}
              {isStaged && <Badge tone="danger">Staged</Badge>}

              <div className="flex h-7 w-7 items-center justify-center">
                <Checkbox
                  checked={selected}
                  onCheckedChange={() => onToggleSelect(bookmark.tweetId)}
                  ariaLabel={`Select bookmark by ${safeIdentity}`}
                  className={cn(
                    'transition-opacity',
                    selected ? 'opacity-100' : 'opacity-65 group-hover:opacity-100',
                  )}
                />
              </div>
            </div>
          </div>

          {/* Auto-escaped untrusted tweet text with X-style automatic RTL/LTR BiDi alignment, safe clickable links & Show more collapse for long posts (NFR-SEC-001, NFR-SEC-002) */}
          {showPrimaryText && (
            <CollapsibleTweetText
              text={bookmark.text}
              paragraphClassName="xbm-bidi m-0 w-full whitespace-pre-wrap text-[15px] leading-[1.48] text-[var(--x-text)] [overflow-wrap:anywhere]"
              toggleContextLabel={`bookmark by ${safeIdentity}`}
              {...(onHashtagClick ? { onHashtagClick } : {})}
            />
          )}

          {/* Official X-style Article preview card */}
          {bookmark.article && (
            <ArticleCard
              article={bookmark.article}
              canonicalUrl={canonicalUrl}
              safeIdentity={safeIdentity}
              showMedia={showMedia}
              onLoadMedia={() => setMediaLoadedOverride(true)}
            />
          )}

          {/* Remote X media slider & full-screen lightbox with Privacy Mode & no-referrer (FR-DSP-004, FR-DSP-005) */}
          {bookmark.media.length > 0 && (
            !showMedia ? (
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed border-[var(--x-border-strong)] bg-[var(--x-surface)] px-3.5 py-2.5">
                <span className="text-xs text-[var(--x-muted)]">
                  Media hidden by Privacy Mode ({bookmark.media.length}{' '}
                  {bookmark.media.length === 1 ? 'item' : 'items'})
                </span>
                <Button
                  size="xs"
                  variant="secondary"
                  aria-label={`Load media for bookmark by ${safeIdentity}`}
                  onClick={() => setMediaLoadedOverride(true)}
                >
                  Load media
                </Button>
              </div>
            ) : (
              <MediaGallerySlider
                tweetId={bookmark.tweetId}
                media={bookmark.media}
                safeHandle={safeHandle}
                safeIdentity={safeIdentity}
                canonicalUrl={canonicalUrl}
              />
            )
          )}

          {/* Nested quoted tweet in X-style 16px rounded bordered card with inline quoted media (FR-DSP-003) */}
          {bookmark.quotedTweet && (
            <div className="mt-1 overflow-hidden rounded-2xl border border-[var(--x-border-strong)] bg-[var(--x-bg)]">
              <div className="flex flex-col gap-1.5 p-3">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <UserAvatar
                    avatarUrl={bookmark.quotedTweet.authorAvatarUrl}
                    displayName={bookmark.quotedTweet.authorDisplayName}
                    username={bookmark.quotedTweet.authorUsername}
                    privacyMode={privacyMode}
                    size="sm"
                  />
                  {bookmark.quotedTweet.availabilityStatus === 'TweetUnavailable' ? (
                    <span className="text-xs text-[var(--x-muted)]">Unavailable quoted post</span>
                  ) : (
                    <>
                      <strong dir="auto" className="xbm-bidi text-sm font-bold text-[var(--x-text)]">
                        {quotedProfileUrl ? (
                          <a
                            href={quotedProfileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-inherit no-underline hover:underline"
                          >
                            {bookmark.quotedTweet.authorDisplayName ||
                              `@${bookmark.quotedTweet.authorUsername}`}
                          </a>
                        ) : (
                          bookmark.quotedTweet.authorDisplayName ||
                          `@${bookmark.quotedTweet.authorUsername}`
                        )}
                      </strong>
                      {quotedProfileUrl ? (
                        <a
                          href={quotedProfileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          dir="ltr"
                          aria-label={`Open @${bookmark.quotedTweet.authorUsername} profile on X`}
                          className="text-xs text-[var(--x-muted)] no-underline transition-colors hover:text-[var(--x-accent-text)] hover:underline"
                        >
                          @{bookmark.quotedTweet.authorUsername}
                        </a>
                      ) : (
                        <span className="text-xs text-[var(--x-muted)]" dir="ltr">
                          @{bookmark.quotedTweet.authorUsername}
                        </span>
                      )}
                      {bookmark.quotedTweet.tweetCreatedAt && (
                        <>
                          <span className="text-xs text-[var(--x-muted)]" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs text-[var(--x-muted)]">
                            {formatShortDate(bookmark.quotedTweet.tweetCreatedAt)}
                          </span>
                        </>
                      )}
                    </>
                  )}
                </div>
                {showQuotedText && (
                  <CollapsibleTweetText
                    text={bookmark.quotedTweet.text}
                    paragraphClassName="xbm-bidi m-0 w-full whitespace-pre-wrap text-sm leading-relaxed text-[var(--x-text)] [overflow-wrap:anywhere]"
                    toggleContextLabel={`quoted post in bookmark by ${safeIdentity}`}
                    maxChars={240}
                    maxLines={5}
                    {...(onHashtagClick ? { onHashtagClick } : {})}
                  />
                )}
              </div>

              {bookmark.quotedTweet.article && (
                <ArticleCard
                  article={bookmark.quotedTweet.article}
                  canonicalUrl={quotedCanonicalUrl}
                  safeIdentity={safeIdentity}
                  showMedia={showMedia}
                  onLoadMedia={() => setMediaLoadedOverride(true)}
                  embedded
                />
              )}

              {quotedMedia.length > 0 ? (
                !showMedia ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--x-border)] bg-[var(--x-surface)] px-3 py-2">
                    <span className="text-xs text-[var(--x-muted)]">
                      Quoted media hidden by Privacy Mode ({quotedMedia.length}{' '}
                      {quotedMedia.length === 1 ? 'item' : 'items'})
                    </span>
                    <Button
                      size="xs"
                      variant="secondary"
                      aria-label={`Load quoted media for bookmark by ${safeIdentity}`}
                      onClick={() => setMediaLoadedOverride(true)}
                    >
                      Load media
                    </Button>
                  </div>
                ) : (
                  <MediaGallerySlider
                    tweetId={`${bookmark.tweetId}-qt-${bookmark.quotedTweet.tweetId}`}
                    media={quotedMedia}
                    safeHandle={quotedSafeHandle}
                    safeIdentity={quotedSafeIdentity}
                    canonicalUrl={quotedCanonicalUrl}
                    embedded
                    expandTriggerTweetId={bookmark.media.length === 0 ? bookmark.tweetId : undefined}
                    contextLabel={`quoted post by ${quotedSafeIdentity}`}
                  />
                )
              ) : bookmark.quotedTweet.hasMedia ? (
                <div className="flex items-center justify-between gap-2 border-t border-[var(--x-border)] bg-[var(--x-surface)] px-3 py-1.5 text-xs text-[var(--x-muted)]">
                  <span>Quoted post includes media — run Refetch All to preview inline</span>
                  {quotedCanonicalUrl && (
                    <a
                      href={quotedCanonicalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 font-semibold text-[var(--x-accent-text)] no-underline hover:underline"
                    >
                      View on X
                    </a>
                  )}
                </div>
              ) : null}
            </div>
          )}

          {/* Sanitized clickable external links styled as sleek X pill chips (NFR-SEC-002) */}
          {safeLinks.length > 0 && (
            <div className="mt-0.5 flex flex-wrap gap-1.5">
              {safeLinks.map((link, idx) => (
                <a
                  key={`${link.safeHref}-${idx}`}
                  href={link.safeHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  dir="ltr"
                  title={link.safeHref}
                  className="xbm-hit-target inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--x-accent)]/35 bg-[var(--x-surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--x-accent-text)] underline decoration-[var(--x-accent-text)]/45 underline-offset-2 transition-colors hover:border-[var(--x-accent)]/60 hover:bg-[var(--x-accent-soft)] hover:decoration-current"
                >
                  <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{link.displayUrl}</span>
                </a>
              ))}
            </div>
          )}

          {/* Assigned WCAG-verified tag chips with visible labels & inline remove */}
          {assignedTagIds.length > 0 && (
            <div
              aria-label={`Assigned tags for bookmark by ${safeIdentity}`}
              className="mt-0.5 flex flex-wrap gap-1.5"
            >
              {assignedTagIds.map((tagId) => {
                const tag = tagById.get(tagId);
                if (!tag) return null;
                return (
                  <span key={tag.tagId} className="xbm-tag-chip" data-tag-color={tag.colorToken}>
                    <span>{tag.name}</span>
                    <button
                      type="button"
                      aria-label={`Remove tag ${tag.name} from bookmark by ${safeIdentity}`}
                      onClick={() => void onToggleTag(bookmark.tweetId, tag.tagId, false)}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full border-0 bg-transparent p-0 text-xs font-bold text-inherit opacity-75 hover:opacity-100 cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                );
              })}
            </div>
          )}

          {/* Authentic X bottom action bar with safe-token unambiguous accessible names (NFR-A11Y-007) */}
          <div className="mt-1 -ml-2 flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-1">
              <TagPicker
                triggerLabel={`Edit tags for bookmark by ${safeIdentity}`}
                triggerDataTweetId={bookmark.tweetId}
                allTags={allTags}
                assignedTagIds={assignedTagIds}
                onToggleTag={(tagId, assign) => onToggleTag(bookmark.tweetId, tagId, assign)}
                onCreateAndAssign={(name) => onCreateAndAssignTag(bookmark.tweetId, name)}
              />

              <button
                type="button"
                aria-pressed={isStaged}
                aria-label={
                  isStaged
                    ? `Unstage bookmark by ${safeIdentity} from removal`
                    : `Stage bookmark by ${safeIdentity} for removal`
                }
                onClick={() => void onToggleStage(bookmark.tweetId, !isStaged)}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors cursor-pointer',
                  isStaged
                    ? 'bg-[var(--x-danger-soft)] font-bold text-[var(--x-danger)]'
                    : 'text-[var(--x-muted)] hover:bg-[var(--x-danger-soft)] hover:text-[var(--x-danger)]',
                )}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>{isStaged ? 'Unstage' : 'Stage for removal'}</span>
              </button>

              {canonicalUrl && (
                <a
                  href={canonicalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open bookmark by ${safeIdentity} on X`}
                  className="xbm-hit-target inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-[var(--x-muted)] no-underline transition-colors hover:bg-[var(--x-accent-soft)] hover:text-[var(--x-accent-text)]"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  <span>Open on X</span>
                </a>
              )}
            </div>

            <span className="text-xs text-[var(--x-muted)]">
              <time dateTime={secondaryDateIso}>{secondaryDateLabel}</time>
            </span>
          </div>
        </div>
      </div>
    </article>
  );
}
