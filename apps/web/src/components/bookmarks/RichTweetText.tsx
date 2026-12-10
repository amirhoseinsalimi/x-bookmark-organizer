import { Fragment, useMemo, useState } from 'react';
import { sanitizeExternalUrl } from '@xbm/shared';

export type TextLinkToken =
  | { type: 'text'; value: string }
  | { type: 'link'; text: string; href: string };

const URL_CANDIDATE_REGEX = /(?:https?:\/\/|(?<![@\w/.-])www\.)[^\s<>"'`]+/gi;

const TRAILING_PUNCTUATION = new Set([
  '.',
  ',',
  ';',
  ':',
  '!',
  '?',
  "'",
  '"',
  '\u060C', // Arabic/Persian comma (،)
  '\u061B', // Arabic/Persian semicolon (؛)
  '\u061F', // Arabic/Persian question mark (؟)
  '\u00AB', // «
  '\u00BB', // »
  '\u201D', // ”
  '\u2019', // ’
]);

const MATCHING_OPEN: Readonly<Record<string, string>> = {
  ')': '(',
  ']': '[',
  '}': '{',
};

function countChar(input: string, ch: string): number {
  let count = 0;
  for (let i = 0; i < input.length; i += 1) {
    if (input[i] === ch) count += 1;
  }
  return count;
}

function splitTrailingPunctuation(raw: string): { urlText: string; trailing: string } {
  let end = raw.length;

  while (end > 0) {
    const lastChar = raw[end - 1];
    if (!lastChar) break;

    if (TRAILING_PUNCTUATION.has(lastChar)) {
      end -= 1;
      continue;
    }

    const openChar = MATCHING_OPEN[lastChar];
    if (openChar) {
      const candidate = raw.slice(0, end);
      if (countChar(candidate, lastChar) > countChar(candidate, openChar)) {
        end -= 1;
        continue;
      }
    }

    break;
  }

  return {
    urlText: raw.slice(0, end),
    trailing: raw.slice(end),
  };
}

/**
 * Splits untrusted tweet text into safe plain-text and validated http(s) link tokens (NFR-SEC-001, NFR-SEC-002).
 * Any URL rejected by sanitizeExternalUrl remains plain inert text.
 */
export function tokenizeTextWithLinks(text: string): TextLinkToken[] {
  if (!text) return [];

  const tokens: TextLinkToken[] = [];
  let cursor = 0;

  const pushText = (value: string) => {
    if (!value) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.type === 'text') {
      prev.value += value;
    } else {
      tokens.push({ type: 'text', value });
    }
  };

  URL_CANDIDATE_REGEX.lastIndex = 0;
  let match = URL_CANDIDATE_REGEX.exec(text);
  while (match !== null) {
    const matchIndex = match.index;
    const rawMatch = match[0];

    if (matchIndex > cursor) {
      pushText(text.slice(cursor, matchIndex));
    }

    const { urlText, trailing } = splitTrailingPunctuation(rawMatch);
    const candidateHref = /^https?:\/\//i.test(urlText) ? urlText : `https://${urlText}`;
    const safeHref = urlText.length > 0 ? sanitizeExternalUrl(candidateHref) : null;

    if (safeHref) {
      tokens.push({ type: 'link', text: urlText, href: safeHref });
      pushText(trailing);
    } else {
      pushText(rawMatch);
    }

    cursor = matchIndex + rawMatch.length;
    match = URL_CANDIDATE_REGEX.exec(text);
  }

  if (cursor < text.length) {
    pushText(text.slice(cursor));
  }

  return tokens;
}

export interface RichTweetTextProps {
  text: string;
}

export function RichTweetText({ text }: RichTweetTextProps) {
  const tokens = tokenizeTextWithLinks(text);

  return (
    <>
      {tokens.map((token, idx) =>
        token.type === 'link' ? (
          <a
            key={`${token.href}-${idx}`}
            href={token.href}
            target="_blank"
            rel="noopener noreferrer"
            dir="ltr"
            className="text-[var(--x-accent-text)] underline decoration-[var(--x-accent-text)]/50 underline-offset-2 transition-colors [overflow-wrap:anywhere] hover:text-[var(--x-accent-hover)] hover:decoration-current focus-visible:rounded-sm"
          >
            {token.text}
          </a>
        ) : (
          <Fragment key={idx}>{token.value}</Fragment>
        ),
      )}
    </>
  );
}

export interface CollapseTweetOptions {
  maxChars?: number;
  minOverflowChars?: number;
  maxLines?: number;
}

export interface CollapsedTweetResult {
  isTruncated: boolean;
  preview: string;
}

function avoidSplittingSurrogate(text: string, cutoff: number): number {
  if (cutoff <= 0 || cutoff >= text.length) return cutoff;
  const prevCode = text.charCodeAt(cutoff - 1);
  // High surrogate U+D800..U+DBFF must not be orphaned at the end of a slice
  if (prevCode >= 0xd800 && prevCode <= 0xdbff) {
    return cutoff - 1;
  }
  return cutoff;
}

/**
 * Collapses long X "Note Tweets" to match the official X feed preview (~280 chars or maxLines)
 * without splitting mid-word, mid-URL, or mid-surrogate-pair.
 */
export function collapseTweetText(
  text: string,
  options?: CollapseTweetOptions,
): CollapsedTweetResult {
  const maxChars = options?.maxChars ?? 280;
  const minOverflowChars = options?.minOverflowChars ?? 20;
  const maxLines = options?.maxLines ?? 7;

  if (!text) {
    return { isTruncated: false, preview: '' };
  }

  const lines = text.split('\n');
  const exceedsLines = lines.length > maxLines;
  const exceedsChars = text.length > maxChars + minOverflowChars;

  if (!exceedsLines && !exceedsChars) {
    return { isTruncated: false, preview: text };
  }

  let cutoff = text.length;
  if (exceedsLines) {
    cutoff = lines.slice(0, maxLines).join('\n').length;
  }
  if (cutoff > maxChars) {
    cutoff = maxChars;
  }

  // Never slice a URL token in half: back up before any link straddling the cutoff
  const tokens = tokenizeTextWithLinks(text);
  let pos = 0;
  for (const tok of tokens) {
    const len = tok.type === 'link' ? tok.text.length : tok.value.length;
    const end = pos + len;
    if (tok.type === 'link' && pos < cutoff && end > cutoff) {
      cutoff = pos;
      break;
    }
    pos = end;
    if (pos >= cutoff) break;
  }

  // Prefer breaking cleanly on whitespace (preserves Persian ZWNJ words since \u200C is not \s)
  if (cutoff < text.length && cutoff > 0 && !/\s/.test(text[cutoff] ?? '')) {
    const minWordBackup = Math.floor(maxChars * 0.6);
    let lastSpace = -1;
    for (let i = cutoff - 1; i >= minWordBackup; i -= 1) {
      if (/\s/.test(text[i] ?? '')) {
        lastSpace = i;
        break;
      }
    }
    if (lastSpace > 0) {
      cutoff = lastSpace;
    }
  }

  cutoff = avoidSplittingSurrogate(text, cutoff);
  const preview = text.slice(0, cutoff).trimEnd();
  if (!preview || preview.length >= text.trimEnd().length) {
    return { isTruncated: false, preview: text };
  }

  return { isTruncated: true, preview };
}

export interface CollapsibleTweetTextProps {
  text: string;
  paragraphClassName: string;
  toggleContextLabel: string;
  maxChars?: number;
  maxLines?: number;
}

export function CollapsibleTweetText({
  text,
  paragraphClassName,
  toggleContextLabel,
  maxChars = 280,
  maxLines = 7,
}: CollapsibleTweetTextProps) {
  const [expanded, setExpanded] = useState(false);

  const collapsed = useMemo(
    () => collapseTweetText(text, { maxChars, maxLines }),
    [text, maxChars, maxLines],
  );

  const displayedText = collapsed.isTruncated && !expanded ? collapsed.preview : text;

  return (
    <div className="flex flex-col items-start">
      <p dir="auto" className={paragraphClassName}>
        <RichTweetText text={displayedText} />
      </p>
      {collapsed.isTruncated && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={
            expanded
              ? `Show less of ${toggleContextLabel}`
              : `Show more of ${toggleContextLabel}`
          }
          onClick={() => setExpanded((prev) => !prev)}
          className="mt-0.5 inline-flex min-h-7 items-center border-0 bg-transparent p-0 text-[15px] font-normal leading-snug text-[var(--x-accent-text)] transition-colors hover:underline focus-visible:rounded-sm cursor-pointer"
        >
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  );
}
