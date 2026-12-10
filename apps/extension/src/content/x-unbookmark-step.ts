import { isValidAccountId, isValidTweetId } from '@xbm/shared';
import type { StepExecutionResult } from '../background/removal-controller.ts';

function isExactTweetStatusUrl(currentUrl: string, expectedTweetId: string): boolean {
  try {
    const parsed = new URL(currentUrl);
    if (parsed.origin !== 'https://x.com') {
      return false;
    }
    const exactPathPattern = new RegExp(
      `^/(?:[A-Za-z0-9_]{1,15}|i/web)/status/${expectedTweetId}(?:/|$)`,
    );
    return exactPathPattern.test(parsed.pathname);
  } catch {
    return false;
  }
}

function normalizeStatusPath(rawHref: string): string {
  let path = rawHref.trim();
  if (/^https?:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\//i.test(path)) {
    try {
      path = new URL(path).pathname;
    } catch {
      return rawHref;
    }
  } else {
    const queryOrHashIdx = path.search(/[?#]/);
    if (queryOrHashIdx !== -1) {
      path = path.slice(0, queryOrHashIdx);
    }
  }
  if (path.length > 1 && path.endsWith('/')) {
    path = path.slice(0, -1);
  }
  return path;
}

const ANY_STATUS_ID_REGEX = /^\/(?:[A-Za-z0-9_]{1,15}|i\/web)\/status\/(\d{1,20})(?:\/|$)/;

function extractStatusIdFromPath(rawHref: string): string | null {
  const path = normalizeStatusPath(rawHref);
  const match = ANY_STATUS_ID_REGEX.exec(path);
  return match?.[1] ?? null;
}

function isInsideNestedQuotedCard(
  el: Element,
  article: Element,
  expectedTweetId?: string,
): boolean {
  const nearestLinkContainer = el.closest('[role="link"]');
  if (
    !nearestLinkContainer ||
    !article.contains(nearestLinkContainer) ||
    nearestLinkContainer === el
  ) {
    return false;
  }
  // If there is another [role="link"] ancestor inside the article, this is definitely nested (quoted card)
  const parentLinkContainer = nearestLinkContainer.parentElement?.closest('[role="link"]');
  if (parentLinkContainer && article.contains(parentLinkContainer)) {
    return true;
  }
  const dataHref = nearestLinkContainer.getAttribute('data-href');
  if (!dataHref) {
    // Classic X quoted-tweet card uses <div role="link"> without data-href
    return true;
  }
  // On x-web focal tweet pages, the outer tweet may NOT have [role="link"], while a nested
  // quoted tweet uses <div role="link" data-href="/other/status/<otherId>">.
  const containerStatusId = extractStatusIdFromPath(dataHref);
  if (expectedTweetId && containerStatusId && containerStatusId !== expectedTweetId) {
    return true;
  }
  return false;
}

function isElementHidden(el: Element): boolean {
  if (el.closest('[hidden], [aria-hidden="true"]')) {
    return true;
  }
  let cur: Element | null = el;
  while (cur) {
    if (cur instanceof HTMLElement && cur.style.display === 'none') {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function getArticleCanonicalTimeStatusId(
  article: Element,
  expectedTweetId: string,
): string | null {
  const timeAnchors = Array.from(
    article.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]'),
  );
  for (const a of timeAnchors) {
    if (!a.querySelector('time')) continue;
    if (isInsideNestedQuotedCard(a, article, expectedTweetId)) continue;
    const statusId = extractStatusIdFromPath(a.getAttribute('href') ?? '');
    if (statusId) {
      return statusId;
    }
  }
  return null;
}

function findMatchingPrimaryArticles(doc: Document, expectedTweetId: string): HTMLElement[] {
  const exactStatusHrefPattern = new RegExp(
    `^/(?:[A-Za-z0-9_]{1,15}|i/web)/status/${expectedTweetId}$`,
  );
  const statusSubpathPattern = new RegExp(
    `^/(?:[A-Za-z0-9_]{1,15}|i/web)/status/${expectedTweetId}/`,
  );

  // Prefer visible primary column / main landmark when present so hidden route caches or sidebars are ignored
  const primaryScope =
    doc.querySelector<HTMLElement>('[data-testid="primaryColumn"]') ??
    doc.querySelector<HTMLElement>('main') ??
    doc;
  const scopedArticles = Array.from(primaryScope.querySelectorAll<HTMLElement>('article'));
  const candidateArticles = (
    scopedArticles.length > 0
      ? scopedArticles
      : Array.from(doc.querySelectorAll<HTMLElement>('article'))
  ).filter((article) => !isElementHidden(article));

  let matched = candidateArticles.filter((article) => {
    // Exclude articles whose own canonical <time> status link belongs to a different tweet (e.g., replies/parents)
    const timeStatusId = getArticleCanonicalTimeStatusId(article, expectedTweetId);
    if (timeStatusId && timeStatusId !== expectedTweetId) {
      return false;
    }

    // 0. Check data-href on the <article> element itself if present
    const articleDataHref = article.getAttribute('data-href');
    if (articleDataHref) {
      const normalized = normalizeStatusPath(articleDataHref);
      if (exactStatusHrefPattern.test(normalized)) {
        return true;
      }
      const otherId = extractStatusIdFromPath(normalized);
      if (otherId && otherId !== expectedTweetId) {
        return false;
      }
    }

    // 1. Standard primary tweet status anchor outside nested quoted-tweet cards
    const anchors = Array.from(article.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]'));
    let hasExactStatus = false;
    let hasDifferentPrimaryStatus = false;
    let hasExpectedSubpathStatus = false;

    for (const a of anchors) {
      const href = normalizeStatusPath(a.getAttribute('href') ?? '');
      if (isInsideNestedQuotedCard(a, article, expectedTweetId)) {
        continue;
      }
      if (exactStatusHrefPattern.test(href)) {
        hasExactStatus = true;
        continue;
      }
      if (statusSubpathPattern.test(href)) {
        hasExpectedSubpathStatus = true;
        continue;
      }
      const otherId = extractStatusIdFromPath(href);
      if (otherId && otherId !== expectedTweetId) {
        hasDifferentPrimaryStatus = true;
      }
    }

    if (hasExactStatus) {
      return true;
    }

    // 2. x-web fallback: primary tweet card wrapper with data-href="/<handle>/status/<id>"
    const dataHrefEls = Array.from(article.querySelectorAll<HTMLElement>('[data-href*="/status/"]'));
    for (const el of dataHrefEls) {
      const href = normalizeStatusPath(el.getAttribute('data-href') ?? '');
      if (!exactStatusHrefPattern.test(href)) continue;
      // Must not be nested inside another [role="link"] (quoted card) inside this article
      const parentRoleLink = el.parentElement?.closest('[role="link"]');
      if (parentRoleLink && article.contains(parentRoleLink)) {
        continue;
      }
      return true;
    }

    if (hasDifferentPrimaryStatus) {
      return false;
    }

    // 3. Focal-tweet subpath fallback (e.g. /<handle>/status/<id>/analytics or /photo/1 when no bare status link exists)
    if (hasExpectedSubpathStatus) {
      return true;
    }

    return false;
  });

  if (matched.length <= 1) {
    return matched;
  }

  // Deduplicate nested <article> wrappers for the same tweet (keep innermost matched article)
  const nonAncestor = matched.filter(
    (candidate) => !matched.some((other) => other !== candidate && candidate.contains(other)),
  );
  if (nonAncestor.length > 0 && nonAncestor.length < matched.length) {
    matched = nonAncestor;
  }
  if (matched.length <= 1) {
    return matched;
  }

  // Disambiguate focal tweet on /status/<id>: X marks the focal <article> with tabindex="-1"
  const focalTabIndex = matched.filter((article) => article.getAttribute('tabindex') === '-1');
  if (focalTabIndex.length === 1) {
    return focalTabIndex;
  }

  // Prefer the single article whose canonical <time> link matches expectedTweetId
  const withCanonicalTime = matched.filter(
    (article) => getArticleCanonicalTimeStatusId(article, expectedTweetId) === expectedTweetId,
  );
  if (withCanonicalTime.length === 1) {
    return withCanonicalTime;
  }

  // Prefer the single matched article that actually contains a bookmark action control
  const withBookmarkControl = matched.filter((article) => {
    const controls = findBookmarkControls(article, expectedTweetId);
    return controls.removeButtons.length + controls.addButtons.length > 0;
  });
  if (withBookmarkControl.length === 1) {
    return withBookmarkControl;
  }

  return matched;
}

const FORBIDDEN_TEST_IDS = new Set([
  'like',
  'unlike',
  'retweet',
  'unretweet',
  'reply',
  'delete',
  'share',
  'caret',
]);

const FORBIDDEN_LABEL_REGEX =
  /\b(like|liked|unlike|repost|reposted|retweet|retweeted|reply|replies|delete|deleted|share|grok|views?)\b/i;

/**
 * Defense-in-depth guard immediately before clicking: guarantees we NEVER click
 * Like, Repost/Retweet, Reply, Delete, Share, or any non-bookmark UI control.
 */
function isStrictlyBookmarkRemoveControl(el: HTMLElement): boolean {
  const tag = el.tagName.toUpperCase();
  const role = (el.getAttribute('role') ?? '').toLowerCase();
  if (tag !== 'BUTTON' && role !== 'button') {
    return false;
  }

  const testId = el.getAttribute('data-testid');
  if (testId !== null) {
    if (FORBIDDEN_TEST_IDS.has(testId)) {
      return false;
    }
    if (testId === 'removeBookmark') {
      return true;
    }
    if (testId === 'bookmark' && el.getAttribute('aria-pressed') === 'true') {
      return true;
    }
    return false;
  }

  const label = (el.getAttribute('aria-label') ?? '').trim();
  if (!label || FORBIDDEN_LABEL_REGEX.test(label)) {
    return false;
  }
  const pressed = el.getAttribute('aria-pressed');
  return (
    /^Remove\s+Bookmark$/i.test(label) ||
    /(?:^|\.\s*)Bookmarked$/i.test(label) ||
    (pressed === 'true' && /\bBookmarks?\b/i.test(label))
  );
}

function dispatchRealisticClick(el: HTMLElement): void {
  if (typeof el.scrollIntoView === 'function') {
    try {
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
    } catch {
      // Ignore scrollIntoView errors in synthetic DOM environments
    }
  }
  if (typeof el.focus === 'function') {
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
  }

  const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
  const clientX = rect ? Math.round(rect.left + rect.width / 2) : 0;
  const clientY = rect ? Math.round(rect.top + rect.height / 2) : 0;

  if (typeof PointerEvent === 'function') {
    el.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        buttons: 1,
        clientX,
        clientY,
      }),
    );
  }
  el.dispatchEvent(
    new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      composed: true,
      button: 0,
      buttons: 1,
      clientX,
      clientY,
    }),
  );
  if (typeof PointerEvent === 'function') {
    el.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        buttons: 0,
        clientX,
        clientY,
      }),
    );
  }
  el.dispatchEvent(
    new MouseEvent('mouseup', {
      bubbles: true,
      cancelable: true,
      composed: true,
      button: 0,
      buttons: 0,
      clientX,
      clientY,
    }),
  );
  el.click();
}

function findBookmarkControls(
  targetArticle: HTMLElement,
  expectedTweetId?: string,
): {
  removeButtons: HTMLElement[];
  addButtons: HTMLElement[];
} {
  const notInQuotedCard = (el: HTMLElement) =>
    !isInsideNestedQuotedCard(el, targetArticle, expectedTweetId);

  // 1. Explicit X test IDs (preferred)
  const testIdRemove = Array.from(
    targetArticle.querySelectorAll<HTMLElement>(
      '[data-testid="removeBookmark"], [data-testid="bookmark"][aria-pressed="true"]',
    ),
  ).filter(notInQuotedCard);
  const testIdAdd = Array.from(
    targetArticle.querySelectorAll<HTMLElement>(
      '[data-testid="bookmark"]:not([aria-pressed="true"])',
    ),
  ).filter(notInQuotedCard);
  if (testIdRemove.length > 0 || testIdAdd.length > 0) {
    return { removeButtons: testIdRemove, addButtons: testIdAdd };
  }

  // 2. Accessible label fallback for x-web action buttons without data-testid
  const buttons = Array.from(
    targetArticle.querySelectorAll<HTMLElement>('button[aria-label]'),
  ).filter(notInQuotedCard);
  const labelRemove: HTMLElement[] = [];
  const labelAdd: HTMLElement[] = [];

  for (const btn of buttons) {
    const label = (btn.getAttribute('aria-label') ?? '').trim();
    const pressed = btn.getAttribute('aria-pressed');
    if (
      /^Remove\s+Bookmark$/i.test(label) ||
      /(?:^|\.\s*)Bookmarked$/i.test(label) ||
      (pressed === 'true' && /\bBookmarks?\b/i.test(label))
    ) {
      labelRemove.push(btn);
    } else if (
      pressed !== 'true' &&
      (/(?:^|\.\s*)Bookmark$/i.test(label) ||
        (pressed === 'false' && /\bBookmarks?\b/i.test(label)) ||
        /^\d[\d,.\sKMB]*\s+Bookmarks?$/i.test(label))
    ) {
      labelAdd.push(btn);
    }
  }

  return { removeButtons: labelRemove, addButtons: labelAdd };
}

/**
 * Strict pre-click DOM verification & native-UI unbookmark helper (FR-REM-006, TM-02, TM-06):
 * - Validates exact https://x.com/<handle|i/web>/status/<expectedTweetId> pathname via URL parser
 * - Verifies active viewer accountId if provided (halts with ACCOUNT_MISMATCH & 0 clicks)
 * - Matches primary tweet <article> via canonical status link or x-web data-href (never nested quoted cards)
 * - Verifies a SINGLE unambiguous removeBookmark control (fails safe with 0 clicks)
 */
export async function verifyAndClickUnbookmark(
  doc: Document,
  currentUrl: string,
  expectedTweetId: string,
  options?: {
    expectedAccountId?: string | null;
    detectedAccountId?: string | null;
    reactHydrated?: boolean;
    waitMs?: number;
    hydrationTimeoutMs?: number;
  },
): Promise<StepExecutionResult> {
  if (!isValidTweetId(expectedTweetId)) {
    return {
      kind: 'Halt',
      haltReason: 'AMBIGUOUS_SELECTOR',
      reason: 'Invalid tweetId.',
    };
  }

  if (
    options?.expectedAccountId &&
    options?.detectedAccountId !== undefined &&
    (!options.detectedAccountId ||
      !isValidAccountId(options.detectedAccountId) ||
      options.detectedAccountId !== options.expectedAccountId)
  ) {
    return {
      kind: 'Halt',
      haltReason: 'ACCOUNT_MISMATCH',
      reason: 'Authenticated X account does not match frozen removal proposal account.',
    };
  }

  if (!isExactTweetStatusUrl(currentUrl, expectedTweetId)) {
    return {
      kind: 'Halt',
      haltReason: 'TAB_NAVIGATED_AWAY',
      reason: 'X tab URL does not match expected tweet status URL.',
    };
  }

  const hydrationTimeoutMs =
    options?.hydrationTimeoutMs ??
    (options?.waitMs !== undefined && options.waitMs < 50 ? 0 : 12_000);
  const startMs = Date.now();

  let matchingArticles = findMatchingPrimaryArticles(doc, expectedTweetId);
  while (matchingArticles.length !== 1 && Date.now() - startMs < hydrationTimeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    matchingArticles = findMatchingPrimaryArticles(doc, expectedTweetId);
  }

  if (matchingArticles.length !== 1) {
    return {
      kind: 'Halt',
      haltReason: 'AMBIGUOUS_SELECTOR',
      reason: `Expected exactly 1 primary tweet article for ${expectedTweetId}, found ${matchingArticles.length}.`,
    };
  }

  let activeArticle = matchingArticles[0]!;
  let controls = findBookmarkControls(activeArticle, expectedTweetId);
  while (
    controls.removeButtons.length === 0 &&
    controls.addButtons.length === 0 &&
    Date.now() - startMs < hydrationTimeoutMs
  ) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    if (!activeArticle.isConnected) {
      const refreshed = findMatchingPrimaryArticles(doc, expectedTweetId);
      if (refreshed.length === 1) {
        activeArticle = refreshed[0]!;
      }
    }
    controls = findBookmarkControls(activeArticle, expectedTweetId);
  }

  if (controls.removeButtons.length !== 1) {
    if (controls.removeButtons.length === 0 && controls.addButtons.length === 1) {
      return { kind: 'Succeeded' };
    }
    return {
      kind: 'Halt',
      haltReason: 'AMBIGUOUS_SELECTOR',
      reason: `Expected 1 unambiguous removeBookmark control, found ${controls.removeButtons.length}. Halted with 0 clicks.`,
    };
  }

  const removeButton = controls.removeButtons[0]!;
  if (!isStrictlyBookmarkRemoveControl(removeButton)) {
    return {
      kind: 'Halt',
      haltReason: 'AMBIGUOUS_SELECTOR',
      reason: 'Target control failed strict bookmark-only verification. Halted with 0 clicks.',
    };
  }

  const beforeDiag = [
    removeButton.getAttribute('data-testid') ? `testid=${removeButton.getAttribute('data-testid')}` : null,
    removeButton.getAttribute('aria-pressed') !== null
      ? `pressed=${removeButton.getAttribute('aria-pressed')}`
      : null,
    removeButton.getAttribute('aria-label') ? `label="${removeButton.getAttribute('aria-label')}"` : null,
  ]
    .filter(Boolean)
    .join(', ');
  dispatchRealisticClick(removeButton);

  const waitMs = options?.waitMs ?? 600;
  await new Promise((resolve) => setTimeout(resolve, waitMs));

  const postCheckStart = Date.now();
  const postTimeoutMs = waitMs < 50 ? 0 : 8000;
  const readPostControls = () => {
    if (!activeArticle.isConnected) {
      const refreshed = findMatchingPrimaryArticles(doc, expectedTweetId);
      if (refreshed.length === 1) {
        activeArticle = refreshed[0]!;
      }
    }
    return findBookmarkControls(activeArticle, expectedTweetId);
  };
  let postControls = readPostControls();
  while (
    !(postControls.removeButtons.length === 0 && postControls.addButtons.length >= 1) &&
    Date.now() - postCheckStart < postTimeoutMs
  ) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    postControls = readPostControls();
  }

  if (postControls.removeButtons.length === 0 && postControls.addButtons.length >= 1) {
    return { kind: 'Succeeded' };
  }

  const afterBtn = postControls.removeButtons[0] ?? postControls.addButtons[0] ?? (removeButton.isConnected ? removeButton : null);
  const afterDiag = afterBtn
    ? [
        afterBtn.getAttribute('data-testid') ? `testid=${afterBtn.getAttribute('data-testid')}` : null,
        afterBtn.getAttribute('aria-pressed') !== null
          ? `pressed=${afterBtn.getAttribute('aria-pressed')}`
          : null,
        afterBtn.getAttribute('aria-label') ? `label="${afterBtn.getAttribute('aria-label')}"` : null,
      ]
        .filter(Boolean)
        .join(', ')
    : 'none';

  const hydratedTag =
    options?.reactHydrated !== undefined ? `; hydrated=${String(options.reactHydrated)}` : '';

  return {
    kind: 'Failed',
    reason: `Could not confirm bookmark removal state transition on X after click (before: ${beforeDiag || 'none'}${hydratedTag}; after: ${afterDiag || 'none'}).`,
  };
}

// Explicit global registration prevents Rollup IIFE tree-shaking when injected via chrome.scripting.executeScript
(
  globalThis as unknown as {
    __xbmUnbookmarkStep?: { verifyAndClickUnbookmark: typeof verifyAndClickUnbookmark };
  }
).__xbmUnbookmarkStep = { verifyAndClickUnbookmark };
