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

function findMatchingPrimaryArticles(doc: Document, expectedTweetId: string): HTMLElement[] {
  const exactStatusHrefPattern = new RegExp(
    `^/(?:[A-Za-z0-9_]{1,15}|i/web)/status/${expectedTweetId}$`,
  );
  const statusSubpathPattern = new RegExp(
    `^/(?:[A-Za-z0-9_]{1,15}|i/web)/status/${expectedTweetId}/`,
  );
  const articles = Array.from(doc.querySelectorAll<HTMLElement>('article'));

  return articles.filter((article) => {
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
    let hasDifferentPrimaryStatus = false;
    let hasExpectedSubpathStatus = false;

    for (const a of anchors) {
      const href = normalizeStatusPath(a.getAttribute('href') ?? '');
      if (isInsideNestedQuotedCard(a, article, expectedTweetId)) {
        continue;
      }
      if (exactStatusHrefPattern.test(href)) {
        return true;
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
    } else if (pressed !== 'true' && /(?:^|\.\s*)Bookmark$/i.test(label)) {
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
    (options?.waitMs !== undefined && options.waitMs < 50 ? 0 : 5000);
  const startMs = Date.now();

  let matchingArticles = findMatchingPrimaryArticles(doc, expectedTweetId);
  while (matchingArticles.length === 0 && Date.now() - startMs < hydrationTimeoutMs) {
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
  removeButton.click();

  const waitMs = options?.waitMs ?? 600;
  await new Promise((resolve) => setTimeout(resolve, waitMs));

  const postCheckStart = Date.now();
  const postTimeoutMs = waitMs < 50 ? 0 : 2500;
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

  return {
    kind: 'Failed',
    reason: 'Could not confirm bookmark removal state transition on X after click.',
  };
}

// Explicit global registration prevents Rollup IIFE tree-shaking when injected via chrome.scripting.executeScript
(
  globalThis as unknown as {
    __xbmUnbookmarkStep?: { verifyAndClickUnbookmark: typeof verifyAndClickUnbookmark };
  }
).__xbmUnbookmarkStep = { verifyAndClickUnbookmark };
