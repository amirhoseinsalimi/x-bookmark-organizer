import { useCallback, useEffect, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ChevronLeft, ChevronRight, Play, X } from 'lucide-react';
import { sanitizeXMediaUrl, type MediaItem } from '@xbm/shared';
import { cn } from '../ui/cn.ts';

export interface MediaGallerySliderProps {
  tweetId: string;
  media: readonly MediaItem[];
  safeHandle: string;
  safeIdentity: string;
  canonicalUrl: string | null;
  /** Flush edge-to-edge layout when embedded inside a quoted tweet card */
  embedded?: boolean;
  /** Optional tweetId used for `o` keyboard-shortcut expansion trigger */
  expandTriggerTweetId?: string | undefined;
  /** Accessible subject label (defaults to `bookmark by ${safeIdentity}`) */
  contextLabel?: string;
}

function isDirectVideoUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.hostname.toLowerCase() === 'video.twimg.com';
  } catch {
    return false;
  }
}

export function MediaGallerySlider({
  tweetId,
  media,
  safeHandle,
  safeIdentity,
  canonicalUrl,
  embedded = false,
  expandTriggerTweetId = tweetId,
  contextLabel,
}: MediaGallerySliderProps) {
  const targetLabel = contextLabel ?? `bookmark by ${safeIdentity}`;
  const [activeIndex, setActiveIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [brokenMediaUrls, setBrokenMediaUrls] = useState<Set<string>>(() => new Set());
  const [expandedAltIndex, setExpandedAltIndex] = useState<number | null>(null);
  const touchStartX = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const total = media.length;
  const clampedIndex = Math.min(activeIndex, Math.max(0, total - 1));
  const hasMultiple = total > 1;
  const canGoPrev = clampedIndex > 0;
  const canGoNext = clampedIndex < total - 1;

  const goPrev = useCallback(() => {
    setActiveIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const goNext = useCallback(() => {
    setActiveIndex((prev) => Math.min(total - 1, prev + 1));
  }, [total]);

  // Clamp index if media array shrinks
  useEffect(() => {
    if (activeIndex >= total && total > 0) {
      setActiveIndex(total - 1);
    }
  }, [activeIndex, total]);

  // Keyboard navigation & video playback controls while full-screen lightbox is open
  useEffect(() => {
    if (!lightboxOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (hasMultiple && (event.key === 'ArrowLeft' || key === 'h')) {
        event.preventDefault();
        goPrev();
      } else if (hasMultiple && (event.key === 'ArrowRight' || key === 'l')) {
        event.preventDefault();
        goNext();
      } else if (event.key === ' ' && videoRef.current) {
        event.preventDefault();
        if (videoRef.current.paused) {
          void videoRef.current.play().catch(() => {});
        } else {
          videoRef.current.pause();
        }
      } else if (key === 'm' && videoRef.current) {
        event.preventDefault();
        videoRef.current.muted = !videoRef.current.muted;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxOpen, hasMultiple, goPrev, goNext]);

  const handleTouchStart = (event: React.TouchEvent) => {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (event: React.TouchEvent) => {
    if (touchStartX.current === null || !hasMultiple) return;
    const endX = event.changedTouches[0]?.clientX;
    if (endX === undefined) return;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 40) return;
    if (delta < 0) {
      goNext();
    } else {
      goPrev();
    }
  };

  if (total === 0) return null;

  const activeMedia = media[clampedIndex];
  const activeRawImgSrc =
    activeMedia?.type === 'video' ? activeMedia.posterUrl : activeMedia?.url;
  const activeImgSrc = activeRawImgSrc ? sanitizeXMediaUrl(activeRawImgSrc) : null;
  const activeVideoSrc =
    activeMedia?.type === 'video' ? sanitizeXMediaUrl(activeMedia.url) : null;
  const activeIsDirectVideo = Boolean(activeVideoSrc && isDirectVideoUrl(activeVideoSrc));
  const activeFallbackAlt =
    activeMedia?.altText ??
    (activeMedia?.type === 'video'
      ? `Video poster attached by ${safeHandle}`
      : `Image attached by ${safeHandle}`);

  return (
    <div
      className={embedded ? undefined : 'mt-1'}
      role={hasMultiple ? 'region' : undefined}
      aria-roledescription={hasMultiple ? 'carousel' : undefined}
      aria-label={hasMultiple ? `Media gallery for ${targetLabel}` : undefined}
    >
      <div
        dir="ltr"
        className={cn(
          'relative overflow-hidden bg-[var(--x-surface)]',
          embedded
            ? 'border-t border-[var(--x-border)]'
            : 'rounded-2xl border border-[var(--x-border-strong)]',
        )}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Sliding horizontal track */}
        <div
          className="flex transition-transform duration-250 ease-out will-change-transform"
          style={{ transform: `translateX(-${clampedIndex * 100}%)` }}
        >
          {media.map((item, idx) => {
            const isActive = idx === clampedIndex;
            const rawImgSrc = item.type === 'video' ? item.posterUrl : item.url;
            const imgSrc = rawImgSrc ? sanitizeXMediaUrl(rawImgSrc) : null;
            const isBroken = brokenMediaUrls.has(item.url);
            const fallbackAlt =
              item.altText ??
              (item.type === 'video'
                ? `Video poster attached by ${safeHandle}`
                : `Image attached by ${safeHandle}`);
            const altTextId = `bm-alt-${tweetId}-${idx}`;

            return (
              <div
                key={`${item.url}-${idx}`}
                aria-hidden={!isActive}
                className="relative w-full shrink-0 bg-[var(--x-surface)]"
              >
                {isBroken || !imgSrc ? (
                  <div className="flex min-h-[160px] flex-col items-center justify-center gap-1.5 p-4 text-center">
                    <span className="text-xs text-[var(--x-muted)]">
                      {item.type === 'video'
                        ? 'Video attachment (open on X to play)'
                        : 'Media unavailable (expired or deleted on X)'}
                    </span>
                    {canonicalUrl && (
                      <a
                        href={canonicalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        tabIndex={isActive ? 0 : -1}
                        className="xbm-hit-target inline-flex items-center text-xs font-semibold text-[var(--x-accent-text)] underline decoration-[var(--x-accent-text)]/45 underline-offset-2 hover:decoration-current"
                      >
                        View on X
                      </a>
                    )}
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      tabIndex={isActive ? 0 : -1}
                      data-media-expand-trigger={isActive ? expandTriggerTweetId : undefined}
                      aria-label={`Open media ${idx + 1} of ${total} in full screen for ${targetLabel}`}
                      onClick={() => {
                        setActiveIndex(idx);
                        setLightboxOpen(true);
                      }}
                      className="group/media relative block w-full cursor-zoom-in border-0 bg-transparent p-0 text-left focus-visible:outline-none"
                    >
                      <img
                        src={imgSrc}
                        alt={fallbackAlt}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={() => {
                          setBrokenMediaUrls((prev) => new Set(prev).add(item.url));
                        }}
                        className={cn(
                          'mx-auto block w-full bg-[var(--x-bg)] object-contain',
                          embedded ? 'max-h-[340px]' : 'max-h-[460px]',
                        )}
                      />
                      {item.type === 'video' && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 flex items-center justify-center"
                        >
                          <span className="inline-flex h-12 w-12 items-center justify-center rounded-full border-2 border-white bg-[var(--x-accent)]/90 text-white shadow-lg transition-transform group-hover/media:scale-105">
                            <Play className="ml-0.5 h-5 w-5 fill-current" />
                          </span>
                        </span>
                      )}
                    </button>

                    {(item.type === 'video' || item.altText) && (
                      <div className="absolute bottom-2 left-2 z-10 flex items-center gap-1.5">
                        {item.type === 'video' && (
                          <span
                            aria-label="Video attachment"
                            className="inline-flex min-h-7 items-center rounded-md bg-black/80 px-2 text-xs font-bold text-white"
                          >
                            Video
                          </span>
                        )}
                        {item.altText && (
                          <button
                            type="button"
                            tabIndex={isActive ? 0 : -1}
                            aria-expanded={expandedAltIndex === idx}
                            aria-controls={altTextId}
                            aria-label={`Toggle image description ${idx + 1} for ${targetLabel}`}
                            onClick={() =>
                              setExpandedAltIndex((prev) => (prev === idx ? null : idx))
                            }
                            className="inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-md bg-black/80 px-2 text-xs font-bold text-white hover:bg-black"
                          >
                            ALT
                          </button>
                        )}
                      </div>
                    )}

                    {item.altText && expandedAltIndex === idx && (
                      <div
                        id={altTextId}
                        dir="auto"
                        className="xbm-bidi border-t border-[var(--x-border)] bg-[var(--x-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--x-muted)]"
                      >
                        Alt text: {item.altText}
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Multi-media slider controls (Twitter-style prev/next arrows, counter badge & dots) */}
        {hasMultiple && (
          <>
            <div
              aria-live="polite"
              className="pointer-events-none absolute right-2.5 top-2.5 z-10 rounded-full bg-black/75 px-2.5 py-0.5 text-xs font-bold text-white backdrop-blur-xs"
            >
              {clampedIndex + 1} / {total}
            </div>

            {canGoPrev && (
              <button
                type="button"
                aria-label={`Previous media for ${targetLabel}`}
                onClick={goPrev}
                className="absolute left-2.5 top-1/2 z-10 inline-flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-black/70 text-white shadow-md backdrop-blur-xs transition-colors hover:bg-black/90"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
            )}

            {canGoNext && (
              <button
                type="button"
                aria-label={`Next media for ${targetLabel}`}
                onClick={goNext}
                className="absolute right-2.5 top-1/2 z-10 inline-flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-black/70 text-white shadow-md backdrop-blur-xs transition-colors hover:bg-black/90"
              >
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            )}

            <div className="flex items-center justify-center gap-1 border-t border-[var(--x-border)] bg-[var(--x-bg)] py-1">
              {media.map((item, idx) => {
                const isCurrent = idx === clampedIndex;
                return (
                  <button
                    key={`dot-${item.url}-${idx}`}
                    type="button"
                    aria-label={`Show media ${idx + 1} of ${total} for ${targetLabel}`}
                    aria-current={isCurrent ? 'true' : undefined}
                    onClick={() => setActiveIndex(idx)}
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 hover:bg-[var(--x-surface-hover)]"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'block rounded-full transition-all',
                        isCurrent
                          ? 'h-2 w-4 bg-[var(--x-accent)]'
                          : 'h-2 w-2 bg-[var(--x-border-strong)]',
                      )}
                    />
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Full-screen Twitter-style media lightbox slider */}
      <DialogPrimitive.Root open={lightboxOpen} onOpenChange={setLightboxOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/90 backdrop-blur-xs" />
          <DialogPrimitive.Content
            dir="ltr"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            className="pointer-events-none fixed inset-0 z-50 flex flex-col justify-between p-4 focus:outline-none"
          >
            <DialogPrimitive.Title className="xbm-sr-only">
              Media viewer ({clampedIndex + 1} of {total}) for {targetLabel}
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="xbm-sr-only">
              Use left and right arrow keys or navigation buttons to browse media slides, and Escape
              to close.
            </DialogPrimitive.Description>

            {/* Top bar */}
            <div className="pointer-events-auto flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {hasMultiple && (
                  <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white">
                    {clampedIndex + 1} / {total}
                  </span>
                )}
                {canonicalUrl && (
                  <a
                    href={canonicalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="xbm-hit-target inline-flex items-center rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white underline decoration-white/50 underline-offset-2 hover:bg-white/25 hover:decoration-white"
                  >
                    Open on X
                  </a>
                )}
              </div>

              <DialogPrimitive.Close
                aria-label="Close media viewer"
                className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </DialogPrimitive.Close>
            </div>

            {/* Center stage with prev/next arrows */}
            <div className="relative flex min-h-0 flex-1 items-center justify-center py-3">
              {hasMultiple && canGoPrev && (
                <button
                  type="button"
                  aria-label="Previous media slide"
                  onClick={goPrev}
                  className="pointer-events-auto absolute left-2 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-black/70 text-white shadow-lg ring-1 ring-white/20 transition-colors hover:bg-black/90"
                >
                  <ChevronLeft className="h-6 w-6" aria-hidden="true" />
                </button>
              )}

              {activeMedia && activeMedia.type === 'video' && activeIsDirectVideo && activeVideoSrc ? (
                // eslint-disable-next-line jsx-a11y/media-has-caption -- X bookmark MP4 streams do not include caption tracks
                <video
                  ref={videoRef}
                  key={activeVideoSrc}
                  src={activeVideoSrc}
                  poster={activeImgSrc ?? undefined}
                  autoPlay
                  controls
                  playsInline
                  className="pointer-events-auto max-h-[80vh] max-w-[90vw] rounded-xl bg-black shadow-2xl"
                />
              ) : activeImgSrc ? (
                <img
                  key={activeImgSrc}
                  src={activeImgSrc}
                  alt={activeFallbackAlt}
                  referrerPolicy="no-referrer"
                  className="pointer-events-auto max-h-[80vh] max-w-[90vw] rounded-xl object-contain shadow-2xl"
                />
              ) : (
                <div className="pointer-events-auto rounded-xl bg-white/10 px-4 py-3 text-sm text-white">
                  Media unavailable
                </div>
              )}

              {hasMultiple && canGoNext && (
                <button
                  type="button"
                  aria-label="Next media slide"
                  onClick={goNext}
                  className="pointer-events-auto absolute right-2 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-black/70 text-white shadow-lg ring-1 ring-white/20 transition-colors hover:bg-black/90"
                >
                  <ChevronRight className="h-6 w-6" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Bottom bar: alt text + slide dots */}
            <div className="pointer-events-auto flex flex-col items-center gap-2">
              {activeMedia?.altText && (
                <p
                  dir="auto"
                  className="xbm-bidi m-0 max-w-2xl rounded-xl bg-white/10 px-3.5 py-2 text-center text-xs leading-relaxed text-white/95"
                >
                  {activeMedia.altText}
                </p>
              )}

              {hasMultiple && (
                <div className="flex items-center justify-center gap-1">
                  {media.map((item, idx) => {
                    const isCurrent = idx === clampedIndex;
                    return (
                      <button
                        key={`lb-dot-${item.url}-${idx}`}
                        type="button"
                        aria-label={`Jump to media ${idx + 1} of ${total}`}
                        aria-current={isCurrent ? 'true' : undefined}
                        onClick={() => setActiveIndex(idx)}
                        className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 hover:bg-white/15"
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            'block rounded-full transition-all',
                            isCurrent ? 'h-2 w-4 bg-white' : 'h-2 w-2 bg-white/45',
                          )}
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </div>
  );
}
