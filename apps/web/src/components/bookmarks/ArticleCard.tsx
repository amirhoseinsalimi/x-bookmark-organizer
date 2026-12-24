import { useState } from 'react';
import { sanitizeXMediaUrl, type ArticlePreview } from '@xbm/shared';
import { Button } from '../ui/Button.tsx';
import { cn } from '../ui/cn.ts';

export interface ArticleCardProps {
  article: ArticlePreview;
  canonicalUrl: string | null;
  safeIdentity: string;
  showMedia: boolean;
  onLoadMedia: () => void;
  embedded?: boolean;
}

export function ArticleCard({
  article,
  canonicalUrl,
  safeIdentity,
  showMedia,
  onLoadMedia,
  embedded = false,
}: ArticleCardProps) {
  const [coverBroken, setCoverBroken] = useState(false);
  const safeCoverUrl = article.coverImageUrl ? sanitizeXMediaUrl(article.coverImageUrl) : null;
  const hasVisibleCover = Boolean(safeCoverUrl && showMedia && !coverBroken);

  const cardBody = (
    <>
      {hasVisibleCover && safeCoverUrl && (
        <div className="relative w-full overflow-hidden bg-[var(--x-bg)]">
          <img
            src={safeCoverUrl}
            alt={article.title}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setCoverBroken(true)}
            className={cn(
              'block w-full object-cover',
              embedded ? 'max-h-[200px]' : 'max-h-[280px]',
            )}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[var(--x-surface)] to-transparent"
          />
        </div>
      )}

      <div className={cn('flex flex-col gap-1.5', embedded ? 'p-3' : 'px-3.5 py-3.5 sm:px-4')}>
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--x-muted)]">
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 fill-current text-[var(--x-secondary)]"
          >
            <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
          </svg>
          <span>Article</span>
        </div>

        <h4
          dir="auto"
          className={cn(
            'xbm-bidi m-0 font-extrabold leading-snug text-[var(--x-text)] [overflow-wrap:anywhere]',
            embedded ? 'text-[15px]' : 'text-[17px] sm:text-[18px]',
          )}
        >
          {article.title}
        </h4>

        {article.previewText && (
          <p
            dir="auto"
            className="xbm-bidi m-0 line-clamp-3 text-sm leading-[1.45] text-[var(--x-secondary)] [overflow-wrap:anywhere]"
          >
            {article.previewText}
          </p>
        )}
      </div>
    </>
  );

  return (
    <div
      data-article-card="true"
      className={cn(
        'overflow-hidden bg-[var(--x-surface)] transition-colors',
        embedded
          ? 'border-t border-[var(--x-border)]'
          : 'mt-1 rounded-2xl border border-[var(--x-border-strong)]',
      )}
    >
      {safeCoverUrl && !showMedia && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--x-border)] bg-[var(--x-bg)]/60 px-3.5 py-2">
          <span className="text-xs text-[var(--x-muted)]">
            Article cover hidden by Privacy Mode
          </span>
          <Button
            size="xs"
            variant="secondary"
            aria-label={`Load media for bookmark by ${safeIdentity}`}
            onClick={onLoadMedia}
          >
            Load media
          </Button>
        </div>
      )}

      {canonicalUrl ? (
        <a
          href={canonicalUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Read X Article: ${article.title}`}
          className="block text-inherit no-underline transition-colors hover:bg-[var(--x-surface-hover)]"
        >
          {cardBody}
        </a>
      ) : (
        <div>{cardBody}</div>
      )}
    </div>
  );
}
