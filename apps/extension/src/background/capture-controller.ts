import {
  QUICK_SYNC_OVERLAP_THRESHOLD,
  SCROLL_DELAY_MAX_MS,
  SCROLL_DELAY_MIN_MS,
  SLOW_SYNC_PAUSE_EVERY_PAGES,
  SLOW_SYNC_PAUSE_MS,
  SUSPECTED_CEILING_MAX,
  SUSPECTED_CEILING_MIN,
  type AccountSummary,
  type BookmarkRecord,
  type BridgeEvent,
  type DriftDiagnostic,
  type HaltReason,
} from '@xbm/shared';

export function computeJitteredDelay(
  minMs: number,
  maxMs: number,
  rng: () => number = Math.random,
): number {
  const clamped = Math.max(0, Math.min(1, rng()));
  return Math.round(minMs + clamped * (maxMs - minMs));
}

export const X_BOOKMARKS_PAGE_REGEX =
  /^https:\/\/x\.com\/i\/(?:bookmarks(?:\/|\?|$)|history(?:\/bookmarks)?\/?(?:\?|#|$))/i;

export function isChallengeOrLoginUrl(url: string | undefined): boolean {
  if (!url) return true;
  return (
    /https:\/\/x\.com\/account\/access/i.test(url) ||
    /https:\/\/x\.com\/i\/flow\//i.test(url) ||
    /https:\/\/x\.com\/login/i.test(url) ||
    !X_BOOKMARKS_PAGE_REGEX.test(url)
  );
}

export type ScrollStepResult = boolean | { ok: boolean; atBottom?: boolean };

export interface CaptureCompletionInfo {
  status: 'completed' | 'interrupted' | 'halted';
  reason?: HaltReason;
}

export interface CaptureControllerDeps {
  emitEvent: (event: BridgeEvent) => void;
  sendScrollStep: (tabId: number) => Promise<ScrollStepResult>;
  getTabUrl: (tabId: number) => Promise<string | undefined>;
  onComplete: (info: CaptureCompletionInfo) => Promise<void>;
  rng?: () => number;
  /** Watchdog to complete cleanly once bottom is reached and no further GraphQL pages arrive (QA B-02). */
  noResponseTimeoutMs?: number;
}

export interface CaptureRunOptions {
  jobId: string;
  tabId: number;
  mode: 'refetch_all' | 'quick_sync';
  expectedAccountId: string | null;
  knownTweetIds?: readonly string[];
  /** When true (default), pause scrolling for 5 s every 5 pages of bookmarks to spread out requests. */
  slowSync?: boolean;
  /** When true, wait for caller to invoke resumeScrolling() after tab reload completes. */
  deferScrollStart?: boolean;
}

/**
 * Orchestrates human-paced Refetch All / Quick Sync capture (FR-CAP-001..009, ADR-0004):
 * - 1.5..3.0 s jittered scroll steps
 * - Per-page accountId verification
 * - Quick Sync 20-overlap cutoff
 * - Refetch All looping-cursor & 750..850 suspected ceiling notice
 * - <=1 s Stop/Cancel & 0-retry immediate halt on 429/401/403/GraphQL/challenge
 */
export class CaptureController {
  private readonly deps: CaptureControllerDeps;
  private active: CaptureRunOptions | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private seenTweetIds = new Set<string>();
  private knownSet = new Set<string>();
  private seenCursors = new Set<string>();
  private lastBottomCursor: string | null = null;
  private ignoredDuplicatePage1 = false;
  private consecutiveKnown = 0;
  private consecutiveEmptyPages = 0;
  private consecutiveScrollSendFailures = 0;
  private consecutiveBottomScrolls = 0;
  private receivedAnyPage = false;
  private capturedPageCount = 0;
  private nextOrderIndex = 0;
  private stopped = false;

  constructor(deps: CaptureControllerDeps) {
    this.deps = deps;
  }

  isRunning(): boolean {
    return this.active !== null;
  }

  getActiveJobId(): string | null {
    return this.active?.jobId ?? null;
  }

  getActiveTabId(): number | null {
    return this.active?.tabId ?? null;
  }

  start(options: CaptureRunOptions): void {
    this.active = options;
    this.seenTweetIds = new Set();
    this.knownSet = new Set(options.knownTweetIds ?? []);
    this.seenCursors = new Set();
    this.lastBottomCursor = null;
    this.ignoredDuplicatePage1 = false;
    this.consecutiveKnown = 0;
    this.consecutiveEmptyPages = 0;
    this.consecutiveScrollSendFailures = 0;
    this.consecutiveBottomScrolls = 0;
    this.receivedAnyPage = false;
    this.capturedPageCount = 0;
    this.nextOrderIndex = 0;
    this.stopped = false;

    this.deps.emitEvent({
      type: 'CAPTURE_STATE',
      jobId: options.jobId,
      status: 'running',
      capturedCount: 0,
    });
    if (!options.deferScrollStart) {
      this.scheduleNextScroll();
    }
  }

  resumeScrolling(): void {
    if (!this.active || this.stopped) return;
    if (this.timer === null) {
      this.scheduleNextScroll();
    }
  }

  async stop(): Promise<void> {
    if (!this.active) return;
    const jobId = this.active.jobId;
    const count = this.seenTweetIds.size;
    this.stopped = true;
    this.clearTimer();
    this.active = null;
    this.deps.emitEvent({
      type: 'CAPTURE_STATE',
      jobId,
      status: 'interrupted',
      reason: 'USER_STOPPED',
      capturedCount: count,
    });
    await this.deps.onComplete({ status: 'interrupted', reason: 'USER_STOPPED' });
  }

  async halt(reason: HaltReason, detectedAccount?: AccountSummary): Promise<void> {
    if (!this.active) return;
    const jobId = this.active.jobId;
    const count = this.seenTweetIds.size;
    this.stopped = true;
    this.clearTimer();
    this.active = null;
    this.deps.emitEvent({
      type: 'CAPTURE_STATE',
      jobId,
      status: 'halted',
      reason,
      ...(detectedAccount ? { detectedAccount } : {}),
      capturedCount: count,
    });
    await this.deps.onComplete({ status: 'halted', reason });
  }

  async handleCapturedPage(payload: {
    account: AccountSummary | null;
    bookmarks: BookmarkRecord[];
    bottomCursor: string | null;
    driftDiagnostics: DriftDiagnostic[];
    httpStatus: number;
    graphqlErrorKind?: HaltReason | null;
  }): Promise<void> {
    const run = this.active;
    if (!run || this.stopped) return;

    this.clearWatchdog();
    this.consecutiveBottomScrolls = 0;
    this.receivedAnyPage = true;

    // Immediate 0-retry halts (FR-CAP-009, NFR-SEC-006)
    if (payload.httpStatus === 429) {
      await this.halt('RATE_LIMIT_429');
      return;
    }
    if (payload.httpStatus === 401 || payload.httpStatus === 403) {
      await this.halt('AUTH_EXPIRED');
      return;
    }
    if (payload.graphqlErrorKind) {
      await this.halt(payload.graphqlErrorKind);
      return;
    }
    if (!payload.account) {
      await this.halt('AUTH_EXPIRED');
      return;
    }

    // Per-page accountId verification (FR-STO-004)
    if (run.expectedAccountId && run.expectedAccountId !== payload.account.accountId) {
      await this.halt('ACCOUNT_MISMATCH', payload.account);
      return;
    }
    if (!run.expectedAccountId) {
      run.expectedAccountId = payload.account.accountId;
    }

    let newOnPage = 0;
    const orderedBookmarks: BookmarkRecord[] = [];
    for (const bm of payload.bookmarks) {
      if (!this.seenTweetIds.has(bm.tweetId)) {
        this.seenTweetIds.add(bm.tweetId);
        newOnPage += 1;
        orderedBookmarks.push({
          ...bm,
          bookmarkOrderIndex: this.nextOrderIndex,
        });
        this.nextOrderIndex += 1;
      } else {
        orderedBookmarks.push(bm);
      }
      if (run.mode === 'quick_sync') {
        if (this.knownSet.has(bm.tweetId)) {
          this.consecutiveKnown += 1;
        } else {
          this.consecutiveKnown = 0;
        }
      }
    }

    this.deps.emitEvent({
      type: 'CAPTURE_PAGE',
      jobId: run.jobId,
      account: payload.account,
      bookmarks: orderedBookmarks,
      driftDiagnostics: payload.driftDiagnostics,
      capturedCount: this.seenTweetIds.size,
    });

    if (run.mode === 'quick_sync' && this.consecutiveKnown >= QUICK_SYNC_OVERLAP_THRESHOLD) {
      await this.finishCompleted(false);
      return;
    }

    // Ignore a single exact duplicate of Page 1 (e.g., SSR/Relay snapshot + network revalidation of Page 1)
    // before pagination has advanced, so it does not falsely trigger a looping-cursor stop at 20 bookmarks.
    if (
      newOnPage === 0 &&
      this.seenCursors.size === 1 &&
      payload.bottomCursor !== null &&
      payload.bottomCursor === this.lastBottomCursor &&
      !this.ignoredDuplicatePage1
    ) {
      this.ignoredDuplicatePage1 = true;
      this.scheduleNextScroll();
      return;
    }

    const loopingCursor =
      payload.bottomCursor !== null && this.seenCursors.has(payload.bottomCursor);
    if (payload.bottomCursor) {
      this.seenCursors.add(payload.bottomCursor);
      this.lastBottomCursor = payload.bottomCursor;
    }

    if (newOnPage === 0) {
      this.consecutiveEmptyPages += 1;
    } else {
      this.consecutiveEmptyPages = 0;
    }

    if (loopingCursor || payload.bottomCursor === null || this.consecutiveEmptyPages >= 2) {
      const count = this.seenTweetIds.size;
      const suspectedCeiling =
        run.mode === 'refetch_all' &&
        (loopingCursor || (count >= SUSPECTED_CEILING_MIN && count <= SUSPECTED_CEILING_MAX));
      await this.finishCompleted(suspectedCeiling);
      return;
    }

    this.capturedPageCount += 1;
    const shouldSlowSyncPause =
      run.slowSync !== false &&
      this.capturedPageCount % SLOW_SYNC_PAUSE_EVERY_PAGES === 0;
    this.scheduleNextScroll(shouldSlowSyncPause ? SLOW_SYNC_PAUSE_MS : undefined);
  }

  private async finishCompleted(suspectedCeiling: boolean): Promise<void> {
    if (!this.active) return;
    const jobId = this.active.jobId;
    const count = this.seenTweetIds.size;
    this.clearTimer();
    this.active = null;
    this.deps.emitEvent({
      type: 'CAPTURE_STATE',
      jobId,
      status: 'completed',
      capturedCount: count,
      ...(suspectedCeiling ? { suspectedCeiling: true } : {}),
    });
    await this.deps.onComplete({ status: 'completed' });
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.clearWatchdog();
  }

  private clearWatchdog(): void {
    if (this.watchdogTimer !== null) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private scheduleNextScroll(overrideDelayMs?: number): void {
    this.clearTimer();
    const run = this.active;
    if (!run || this.stopped) return;
    const delay =
      overrideDelayMs !== undefined
        ? overrideDelayMs
        : computeJitteredDelay(SCROLL_DELAY_MIN_MS, SCROLL_DELAY_MAX_MS, this.deps.rng);
    const baseWatchdogMs = this.deps.noResponseTimeoutMs ?? 12_000;
    // Allow extra hydration time in throttled background tabs before any Page 1 response has arrived
    const watchdogMs =
      this.deps.noResponseTimeoutMs !== undefined
        ? baseWatchdogMs
        : this.receivedAnyPage
          ? baseWatchdogMs
          : Math.max(baseWatchdogMs, 20_000);
    const maxBottomScrolls = this.receivedAnyPage ? 6 : 10;

    this.timer = setTimeout(() => {
      void (async () => {
        if (!this.active || this.stopped) return;
        const tabUrl = await this.deps.getTabUrl(this.active.tabId);
        if (isChallengeOrLoginUrl(tabUrl)) {
          await this.halt('TAB_NAVIGATED_AWAY');
          return;
        }
        const stepRes = await this.deps.sendScrollStep(this.active.tabId);
        const ok = typeof stepRes === 'boolean' ? stepRes : stepRes.ok;
        const atBottom = typeof stepRes === 'boolean' ? true : Boolean(stepRes.atBottom);
        if (!ok) {
          this.consecutiveScrollSendFailures += 1;
          // While tab URL is still the bookmarks page (e.g. still hydrating after reload), wait briefly before halting
          if (this.consecutiveScrollSendFailures < 4) {
            this.scheduleNextScroll();
            return;
          }
          await this.halt('TAB_NAVIGATED_AWAY');
          return;
        }
        this.consecutiveScrollSendFailures = 0;

        if (atBottom) {
          this.consecutiveBottomScrolls += 1;
          // Arm completion watchdog once at bottom of feed so end-of-feed completes cleanly
          if (this.watchdogTimer === null) {
            this.watchdogTimer = setTimeout(() => {
              if (!this.active || this.stopped) return;
              const count = this.seenTweetIds.size;
              const suspectedCeiling =
                this.active.mode === 'refetch_all' &&
                count >= SUSPECTED_CEILING_MIN &&
                count <= SUSPECTED_CEILING_MAX;
              void this.finishCompleted(suspectedCeiling);
            }, watchdogMs);
          }
        } else {
          this.consecutiveBottomScrolls = 0;
        }

        // Keep walking down the page at a human pace (1.5–3.0 s) until bottom & end-of-feed
        if (this.consecutiveBottomScrolls < maxBottomScrolls) {
          this.scheduleNextScroll();
        }
      })();
    }, delay);
  }
}
