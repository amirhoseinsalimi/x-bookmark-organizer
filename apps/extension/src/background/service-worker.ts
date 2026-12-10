import {
  AccountSummarySchema,
  BridgeRequestSchema,
  buildCanonicalTweetUrl,
  ContentRelayMessageSchema,
  PopupMessageSchema,
  PortAuthMessageSchema,
  SPA_ORIGIN,
  type AccountSummary,
  type BookmarkRecord,
  type BridgeEvent,
  type BridgeResponse,
  type DriftDiagnostic,
  type HaltReason,
  type PopupMessage,
} from '@xbm/shared';
import {
  CaptureController,
  X_BOOKMARKS_PAGE_REGEX,
  type ScrollStepResult,
} from './capture-controller.ts';
import { RemovalController, type StepExecutionResult } from './removal-controller.ts';
import {
  consumeFrozenProposal,
  freezeRemovalProposal,
  generateSecureHexToken,
  getSessionState,
  rotatePairingToken,
  saveSessionState,
  verifyAndRecordPairingToken,
  type ExtensionSessionState,
  type SessionStorageLike,
} from './session-store.ts';

export interface ExternalSenderInfo {
  origin?: string | undefined;
  frameId?: number | undefined;
}

export interface InternalSenderInfo {
  id?: string | undefined;
  url?: string | undefined;
  tab?: { id?: number | undefined; url?: string | undefined } | undefined;
}

export interface XTabStatus {
  tabId: number | null;
  available: boolean;
  onBookmarksPage: boolean;
  account: AccountSummary | null;
}

export interface ServiceWorkerRouterDeps {
  storage: SessionStorageLike;
  extensionId: string;
  extensionVersion?: string;
  popupUrlPrefix: string;
  findXTab: () => Promise<XTabStatus>;
  sendScrollStep: (tabId: number) => Promise<ScrollStepResult>;
  getTabUrl: (tabId: number) => Promise<string | undefined>;
  executeItemUnbookmark: (
    tabId: number,
    tweetId: string,
    expectedAccountId: string,
    username?: string,
  ) => Promise<StepExecutionResult>;
  reloadTab?: (tabId: number) => Promise<void>;
  disconnectAllPorts?: () => void;
  onPendingProposalChanged?: (pendingCount: number, requestId: string | null) => Promise<void> | void;
  now?: () => number;
  delay?: (ms: number) => Promise<void>;
  rng?: () => number;
  noResponseTimeoutMs?: number;
}

export type { PopupMessage };
export type ContentRelayMessage = {
  type: 'CONTENT_CAPTURED_PAGE';
  account: AccountSummary | null;
  bookmarks: BookmarkRecord[];
  bottomCursor: string | null;
  driftDiagnostics: DriftDiagnostic[];
  httpStatus: number;
  graphqlErrorKind?: HaltReason | null;
};

export function createServiceWorkerRouter(deps: ServiceWorkerRouterDeps) {
  const now = deps.now ?? (() => Date.now());
  const eventSubscribers = new Set<(event: BridgeEvent) => void>();

  const emitEvent = (event: BridgeEvent) => {
    for (const fn of eventSubscribers) {
      try {
        fn(event);
      } catch {
        // Ignore disconnected port listeners cleanly
      }
    }
  };

  const revokeAllPorts = () => {
    eventSubscribers.clear();
    deps.disconnectAllPorts?.();
  };

  const clearActiveJob = async () => {
    const state = await getSessionState(deps.storage, now());
    if (state.activeJob) {
      await saveSessionState(deps.storage, { ...state, activeJob: null });
    }
  };

  const captureController = new CaptureController({
    emitEvent,
    sendScrollStep: deps.sendScrollStep,
    getTabUrl: deps.getTabUrl,
    onComplete: clearActiveJob,
    ...(deps.rng ? { rng: deps.rng } : {}),
    ...(deps.noResponseTimeoutMs !== undefined
      ? { noResponseTimeoutMs: deps.noResponseTimeoutMs }
      : {}),
  });

  const removalController = new RemovalController({
    emitEvent,
    executeItemUnbookmark: deps.executeItemUnbookmark,
    ...(deps.delay ? { delay: deps.delay } : {}),
    ...(deps.rng ? { rng: deps.rng } : {}),
    onWaveFinished: async () => {
      await clearActiveJob();
    },
  });

  async function stopAnyRunningJob(): Promise<void> {
    if (captureController.isRunning()) {
      await captureController.stop();
    }
    if (removalController.isRunning()) {
      removalController.requestStop();
    }
  }

  async function handleExternalMessage(
    rawMessage: unknown,
    sender: ExternalSenderInfo,
  ): Promise<BridgeResponse> {
    if (sender.origin !== SPA_ORIGIN || sender.frameId !== 0) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Unauthorized origin or frame.' };
    }

    const parsed = BridgeRequestSchema.safeParse(rawMessage);
    if (!parsed.success) {
      return { ok: false, code: 'INVALID_REQUEST', message: 'Invalid bridge request envelope.' };
    }
    const req = parsed.data;

    const auth = await verifyAndRecordPairingToken(deps.storage, req.pairingToken, now());
    if (!auth.ok) {
      if (auth.rotated) {
        revokeAllPorts();
      }
      return {
        ok: false,
        code: 'UNAUTHORIZED',
        message: auth.rotated
          ? 'Pairing token was reset after repeated invalid attempts. Copy the new token from the extension popup.'
          : 'Invalid pairing token.',
      };
    }

    const session = auth.state;

    switch (req.type) {
      case 'PING_STATUS': {
        const xTab = await deps.findXTab();
        return {
          ok: true,
          connected: true,
          ...(deps.extensionVersion ? { extensionVersion: deps.extensionVersion } : {}),
          activeJob: captureController.isRunning()
            ? 'capture'
            : removalController.isRunning()
              ? 'removal'
              : null,
          pendingProposalId: session.pendingProposal?.requestId ?? null,
          xTab: {
            available: xTab.available,
            onBookmarksPage: xTab.onBookmarksPage,
            account: xTab.account,
          },
        };
      }

      case 'STOP_JOB': {
        await stopAnyRunningJob();
        return { ok: true };
      }

      case 'START_CAPTURE': {
        if (captureController.isRunning() || removalController.isRunning()) {
          return { ok: false, code: 'JOB_IN_PROGRESS', message: 'Another task is already running.' };
        }
        const xTab = await deps.findXTab();
        if (!xTab.available || !xTab.onBookmarksPage || xTab.tabId === null) {
          return {
            ok: false,
            code: 'NO_X_TAB',
            message: 'Open your X Bookmarks page (https://x.com/i/bookmarks) in your browser first.',
          };
        }
        if (
          req.expectedAccountId &&
          xTab.account &&
          xTab.account.accountId !== req.expectedAccountId
        ) {
          return {
            ok: false,
            code: 'ACCOUNT_MISMATCH',
            message: `Your X tab is signed in as @${xTab.account.username}, which differs from your current workspace.`,
            detectedAccount: xTab.account,
          };
        }

        const jobId = `cap_${generateSecureHexToken(8)}`;
        const refreshed = await getSessionState(deps.storage, now());
        await saveSessionState(deps.storage, {
          ...refreshed,
          activeJob: { jobId, kind: 'capture', startedAt: now() },
        });
        captureController.start({
          jobId,
          tabId: xTab.tabId,
          mode: req.mode,
          expectedAccountId: req.expectedAccountId,
          ...(req.knownTweetIds ? { knownTweetIds: req.knownTweetIds } : {}),
          deferScrollStart: Boolean(deps.reloadTab),
        });
        // Reload bookmarks tab cleanly and wait for load completion before starting scroll steps
        if (deps.reloadTab) {
          void deps
            .reloadTab(xTab.tabId)
            .catch(() => {
              // If reload fails, scroll loop still checks tab URL and halts cleanly
            })
            .finally(() => {
              captureController.resumeScrolling();
            });
        }
        return { ok: true, jobId };
      }

      case 'PROPOSE_REMOVAL': {
        if (captureController.isRunning() || removalController.isRunning()) {
          return { ok: false, code: 'JOB_IN_PROGRESS', message: 'Another task is already running.' };
        }
        const frozen = await freezeRemovalProposal(deps.storage, req.accountId, req.items, now());
        if (!frozen.ok) {
          return {
            ok: false,
            code: 'INVALID_REQUEST',
            message: 'Could not prepare removal request.',
          };
        }
        emitEvent({
          type: 'PROPOSAL_STATUS',
          requestId: frozen.proposal.requestId,
          status: 'awaiting_popup',
        });
        void Promise.resolve(
          deps.onPendingProposalChanged?.(req.items.length, frozen.proposal.requestId),
        ).catch(() => {
          // Non-fatal if browser blocks programmatic popup opening
        });
        return {
          ok: true,
          requestId: frozen.proposal.requestId,
          expiresAt: frozen.proposal.expiresAt,
        };
      }

      case 'CANCEL_PROPOSAL': {
        if (session.pendingProposal?.requestId === req.requestId) {
          await saveSessionState(deps.storage, { ...session, pendingProposal: null });
          emitEvent({ type: 'PROPOSAL_STATUS', requestId: req.requestId, status: 'rejected' });
          void Promise.resolve(deps.onPendingProposalChanged?.(0, null)).catch(() => {});
        }
        return { ok: true };
      }
    }
  }

  async function handleInternalMessage(
    rawMessage: unknown,
    sender: InternalSenderInfo,
  ): Promise<unknown> {
    if (sender.id !== deps.extensionId) {
      return { ok: false, code: 'UNAUTHORIZED' };
    }

    const isPopup =
      typeof sender.url === 'string' && sender.url.startsWith(deps.popupUrlPrefix);

    if (isPopup) {
      const parsedPopup = PopupMessageSchema.safeParse(rawMessage);
      if (!parsedPopup.success) {
        return { ok: false, code: 'INVALID_REQUEST' };
      }
      const msg = parsedPopup.data;
      switch (msg.type) {
        case 'POPUP_GET_STATE': {
          const state = await getSessionState(deps.storage, now());
          return { ok: true, state };
        }
        case 'POPUP_ROTATE_TOKEN': {
          const state = await rotatePairingToken(deps.storage, now());
          revokeAllPorts();
          return { ok: true, state };
        }
        case 'POPUP_REJECT_PROPOSAL': {
          const state = await getSessionState(deps.storage, now());
          if (state.pendingProposal?.requestId === msg.requestId) {
            await saveSessionState(deps.storage, { ...state, pendingProposal: null });
            emitEvent({ type: 'PROPOSAL_STATUS', requestId: msg.requestId, status: 'rejected' });
            void Promise.resolve(deps.onPendingProposalChanged?.(0, null)).catch(() => {});
          }
          return { ok: true };
        }
        case 'POPUP_CONFIRM_PROPOSAL': {
          // Pre-check busy state, X tab availability, and account match BEFORE consuming proposal
          const preState = await getSessionState(deps.storage, now());
          const pending = preState.pendingProposal;
          if (!pending || pending.requestId !== msg.requestId || pending.consumed) {
            return { ok: false, code: 'PROPOSAL_NOT_FOUND' };
          }
          if (now() >= pending.expiresAt) {
            await saveSessionState(deps.storage, { ...preState, pendingProposal: null });
            void Promise.resolve(deps.onPendingProposalChanged?.(0, null)).catch(() => {});
            return { ok: false, code: 'PROPOSAL_EXPIRED' };
          }
          if (captureController.isRunning() || removalController.isRunning()) {
            return { ok: false, code: 'JOB_IN_PROGRESS' };
          }
          const xTab = await deps.findXTab();
          if (!xTab.available || xTab.tabId === null) {
            return { ok: false, code: 'NO_X_TAB' };
          }
          if (xTab.account && xTab.account.accountId !== pending.accountId) {
            return { ok: false, code: 'ACCOUNT_MISMATCH' };
          }

          const consumed = await consumeFrozenProposal(deps.storage, msg.requestId, now());
          if (!consumed.ok) {
            return { ok: false, code: consumed.code };
          }
          const jobId = `rem_${generateSecureHexToken(8)}`;
          const state = await getSessionState(deps.storage, now());
          await saveSessionState(deps.storage, {
            ...state,
            activeJob: { jobId, kind: 'removal', startedAt: now() },
          });
          emitEvent({
            type: 'PROPOSAL_STATUS',
            requestId: consumed.proposal.requestId,
            status: 'confirmed',
          });
          void Promise.resolve(deps.onPendingProposalChanged?.(0, null)).catch(() => {});
          void removalController.executeFrozenWave(jobId, xTab.tabId, consumed.proposal);
          return { ok: true, jobId };
        }
      }
    }

    const tabUrl = sender.tab?.url;
    const senderTabId = sender.tab?.id;
    if (tabUrl && X_BOOKMARKS_PAGE_REGEX.test(tabUrl)) {
      const parsedRelay = ContentRelayMessageSchema.safeParse(rawMessage);
      if (!parsedRelay.success) {
        return { ok: false, code: 'INVALID_REQUEST' };
      }
      const activeTabId = captureController.getActiveTabId();
      if (activeTabId !== null && senderTabId !== undefined && senderTabId !== activeTabId) {
        return { ok: false, code: 'UNAUTHORIZED' };
      }
      const relayAccount: AccountSummary | null = parsedRelay.data.account
        ? {
            accountId: parsedRelay.data.account.accountId,
            username: parsedRelay.data.account.username,
            displayName: parsedRelay.data.account.displayName,
            ...(parsedRelay.data.account.avatarUrl
              ? { avatarUrl: parsedRelay.data.account.avatarUrl }
              : {}),
          }
        : null;
      await captureController.handleCapturedPage({
        account: relayAccount,
        bookmarks: parsedRelay.data.bookmarks as unknown as BookmarkRecord[],
        bottomCursor: parsedRelay.data.bottomCursor,
        driftDiagnostics: parsedRelay.data.driftDiagnostics,
        httpStatus: parsedRelay.data.httpStatus,
        graphqlErrorKind: parsedRelay.data.graphqlErrorKind ?? null,
      });
      return { ok: true };
    }

    return { ok: false, code: 'UNAUTHORIZED' };
  }

  async function authenticateExternalPort(
    firstMessage: unknown,
    sender: ExternalSenderInfo,
  ): Promise<{ ok: boolean; state?: ExtensionSessionState }> {
    if (sender.origin !== SPA_ORIGIN || sender.frameId !== 0) {
      return { ok: false };
    }
    const parsed = PortAuthMessageSchema.safeParse(firstMessage);
    if (!parsed.success) {
      return { ok: false };
    }
    const auth = await verifyAndRecordPairingToken(deps.storage, parsed.data.pairingToken, now());
    if (!auth.ok && auth.rotated) {
      revokeAllPorts();
    }
    return auth.ok ? { ok: true, state: auth.state } : { ok: false };
  }

  function subscribeEvents(listener: (event: BridgeEvent) => void): () => void {
    eventSubscribers.add(listener);
    return () => eventSubscribers.delete(listener);
  }

  return {
    handleExternalMessage,
    handleInternalMessage,
    authenticateExternalPort,
    subscribeEvents,
    captureController,
    removalController,
  };
}

function waitForTabComplete(tabId: number, timeoutMs = 8000): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    };
    const onUpdated = (updatedId: number, info: { status?: string }) => {
      if (updatedId === tabId && info.status === 'complete') {
        finish();
      }
    };
    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

function waitForTweetTabComplete(
  tabId: number,
  tweetId: string,
  timeoutMs = 10_000,
): Promise<void> {
  const matchesTargetOrChallenge = (url?: string): boolean => {
    if (!url) return false;
    if (/x\.com\/account\/access|x\.com\/i\/flow\/|x\.com\/login/i.test(url)) {
      return true;
    }
    return new RegExp(`^https://x\\.com/(?:[A-Za-z0-9_]{1,15}|i/web)/status/${tweetId}(?:/|\\?|$)`).test(
      url,
    );
  };

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    };
    const onUpdated = (
      updatedId: number,
      info: { status?: string; url?: string },
      tab: chrome.tabs.Tab,
    ) => {
      if (updatedId !== tabId) return;
      const candidateUrl = info.url ?? tab.url;
      if (info.status === 'complete' && matchesTargetOrChallenge(candidateUrl)) {
        finish();
      }
    };
    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.storage?.session) {
  // Enforce TRUSTED_CONTEXTS isolation so content scripts can never read session pairing token (SEC m-5)
  if (typeof chrome.storage.session.setAccessLevel === 'function') {
    void chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  }

  const activePorts = new Set<chrome.runtime.Port>();
  let confirmWindowId: number | null = null;

  if (chrome.windows?.onRemoved) {
    chrome.windows.onRemoved.addListener((closedId) => {
      if (closedId === confirmWindowId) {
        confirmWindowId = null;
      }
    });
  }

  const router = createServiceWorkerRouter({
    storage: chrome.storage.session as unknown as SessionStorageLike,
    extensionId: chrome.runtime.id,
    extensionVersion: chrome.runtime.getManifest().version,
    popupUrlPrefix: chrome.runtime.getURL('popup/'),
    async onPendingProposalChanged(pendingCount: number): Promise<void> {
      try {
        if (chrome.action?.setBadgeText) {
          await chrome.action.setBadgeText({ text: pendingCount > 0 ? String(pendingCount) : '' });
          if (pendingCount > 0 && chrome.action.setBadgeBackgroundColor) {
            await chrome.action.setBadgeBackgroundColor({ color: '#F4212E' });
          }
        }
      } catch {
        // Ignore badge failures
      }

      if (pendingCount <= 0) {
        return;
      }

      // 1. Try opening the native toolbar extension popup directly (Chrome 127+)
      try {
        if (typeof chrome.action?.openPopup === 'function') {
          await chrome.action.openPopup();
          return;
        }
      } catch {
        // Fall back to a focused extension popup window when browser blocks openPopup()
      }

      // 2. Fallback: open popup/popup.html in a compact focused extension popup window
      try {
        if (confirmWindowId !== null) {
          try {
            await chrome.windows.update(confirmWindowId, { focused: true });
            return;
          } catch {
            confirmWindowId = null;
          }
        }
        const win = await chrome.windows.create({
          url: chrome.runtime.getURL('popup/popup.html?confirm=1'),
          type: 'popup',
          width: 416,
          height: 520,
          focused: true,
        });
        confirmWindowId = win?.id ?? null;
      } catch {
        // User can still open the toolbar popup manually using the red badge
      }
    },
    disconnectAllPorts() {
      for (const port of activePorts) {
        try {
          port.disconnect();
        } catch {
          // ignore
        }
      }
      activePorts.clear();
    },
    async reloadTab(tabId: number): Promise<void> {
      const loadedPromise = waitForTabComplete(tabId, 12_000);
      await chrome.tabs.reload(tabId);
      await loadedPromise;
      // Allow X's SPA bundle to hydrate and emit Page 1 before sending first scroll step
      await new Promise((r) => setTimeout(r, 1200));
    },
    async findXTab(): Promise<XTabStatus> {
      const allTabs = await chrome.tabs.query({});
      const xTabs = allTabs.filter(
        (t) => typeof t.url === 'string' && t.url.startsWith('https://x.com/'),
      );
      const bookmarksTab = xTabs.find((t) => X_BOOKMARKS_PAGE_REGEX.test(t.url ?? ''));
      const chosen = bookmarksTab ?? xTabs[0];
      if (!chosen || chosen.id === undefined) {
        return { tabId: null, available: false, onBookmarksPage: false, account: null };
      }
      let account: AccountSummary | null = null;
      if (bookmarksTab && chosen.id !== undefined) {
        try {
          const resp = (await chrome.tabs.sendMessage(chosen.id, {
            type: 'XBM_GET_VIEWER_ACCOUNT',
          })) as { ok?: boolean; account?: unknown } | undefined;
          const parsedAcc = AccountSummarySchema.safeParse(resp?.account);
          if (parsedAcc.success) {
            account = {
              accountId: parsedAcc.data.accountId,
              username: parsedAcc.data.username,
              displayName: parsedAcc.data.displayName,
              ...(parsedAcc.data.avatarUrl ? { avatarUrl: parsedAcc.data.avatarUrl } : {}),
            };
          }
        } catch {
          account = null;
        }
      }
      return {
        tabId: chosen.id,
        available: true,
        onBookmarksPage: Boolean(bookmarksTab),
        account,
      };
    },
    async sendScrollStep(tabId: number): Promise<ScrollStepResult> {
      try {
        const resp = (await chrome.tabs.sendMessage(tabId, { type: 'XBM_SCROLL_STEP' })) as
          | { ok?: boolean; atBottom?: boolean }
          | undefined;
        return { ok: resp?.ok !== false, atBottom: Boolean(resp?.atBottom) };
      } catch {
        return { ok: false, atBottom: false };
      }
    },
    async getTabUrl(tabId: number): Promise<string | undefined> {
      try {
        const tab = await chrome.tabs.get(tabId);
        return tab.url;
      } catch {
        return undefined;
      }
    },
    async executeItemUnbookmark(
      tabId: number,
      tweetId: string,
      expectedAccountId: string,
      username?: string,
    ): Promise<StepExecutionResult> {
      try {
        const targetUrl =
          buildCanonicalTweetUrl(tweetId, username) ?? `https://x.com/i/web/status/${tweetId}`;
        const loadedPromise = waitForTweetTabComplete(tabId, tweetId, 15_000);
        await chrome.tabs.update(tabId, { url: targetUrl });
        await loadedPromise;
        // Brief hydration wait for X React article tree to mount
        await new Promise((r) => setTimeout(r, 900));

        const tab = await chrome.tabs.get(tabId);
        const currentUrl = tab.url ?? '';
        if (/x\.com\/account\/access|x\.com\/i\/flow\/|x\.com\/login/i.test(currentUrl)) {
          return {
            kind: 'Halt',
            haltReason: 'CHALLENGE_DETECTED',
            reason: 'X redirected to a login or verification challenge page.',
          };
        }

        // Wait for React hydration specifically on the target tweet's bookmark button
        // (SSR x-web renders HTML before listeners attach) and read authenticated viewer user_id in MAIN world
        let detectedAccountId: string | null = null;
        let reactHydrated = false;
        try {
          const viewerResults = await chrome.scripting.executeScript({
            target: { tabId },
            world: 'MAIN',
            args: [tweetId],
            func: async (targetTweetId: string) => {
              const hasReactAttached = (el: Element | null): boolean =>
                Boolean(
                  el &&
                    Object.keys(el).some(
                      (k) =>
                        k.startsWith('__reactProps$') ||
                        k.startsWith('__reactFiber$') ||
                        k.startsWith('__reactContainer$'),
                    ),
                );
              const findTargetBookmarkBtn = (): Element | null => {
                const articles = Array.from(document.querySelectorAll('article'));
                for (const art of articles) {
                  const hasTarget =
                    art.getAttribute('data-href')?.includes(`/status/${targetTweetId}`) ||
                    Boolean(
                      art.querySelector(
                        `a[href*="/status/${targetTweetId}"], [data-href*="/status/${targetTweetId}"]`,
                      ),
                    );
                  if (!hasTarget) continue;
                  const btn = art.querySelector(
                    '[data-testid="removeBookmark"], [data-testid="bookmark"], button[aria-label*="Bookmark" i]',
                  );
                  if (btn) return btn;
                }
                return null;
              };

              let hydrated = false;
              const hydrateDeadline = Date.now() + 12_000;
              while (Date.now() < hydrateDeadline) {
                const bookmarkBtn = findTargetBookmarkBtn();
                if (hasReactAttached(bookmarkBtn)) {
                  hydrated = true;
                  break;
                }
                await new Promise((r) => setTimeout(r, 250));
              }

              let accountId: string | null = null;
              const initState = (
                window as unknown as {
                  __INITIAL_STATE__?: { session?: { user_id?: unknown } };
                }
              ).__INITIAL_STATE__;
              if (typeof initState?.session?.user_id === 'string') {
                accountId = initState.session.user_id;
              }
              if (!accountId) {
                const rootEl = document.getElementById('react-root');
                if (rootEl) {
                  const fiberKey = Object.keys(rootEl).find(
                    (k) => k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$'),
                  );
                  if (fiberKey) {
                    let node = (rootEl as unknown as Record<string, unknown>)[fiberKey] as
                      | {
                          memoizedProps?: { store?: { getState?: () => unknown } };
                          stateNode?: { store?: { getState?: () => unknown } };
                          child?: unknown;
                          sibling?: unknown;
                        }
                      | null
                      | undefined;
                    const queue: Array<typeof node> = node ? [node] : [];
                    let visited = 0;
                    while (queue.length > 0 && visited < 60) {
                      visited += 1;
                      node = queue.shift();
                      if (!node || typeof node !== 'object') continue;
                      const store = node.memoizedProps?.store ?? node.stateNode?.store;
                      if (store && typeof store.getState === 'function') {
                        const st = store.getState() as { session?: { user_id?: unknown } } | null;
                        if (typeof st?.session?.user_id === 'string') {
                          accountId = st.session.user_id;
                          break;
                        }
                      }
                      if (node.child) queue.push(node.child as typeof node);
                      if (node.sibling && queue.length < 60) queue.push(node.sibling as typeof node);
                    }
                  }
                }
              }
              // x-web Relay fallback: walk up from <article> / primaryColumn to RelayEnvironment RecordSource
              if (!accountId) {
                const anchors = [
                  document.querySelector('article'),
                  document.querySelector('[data-testid="primaryColumn"]'),
                ];
                for (const anchor of anchors) {
                  if (!anchor || accountId) continue;
                  const fk = Object.keys(anchor).find((k) => k.startsWith('__reactFiber$'));
                  if (!fk) continue;
                  let cur = (anchor as unknown as Record<string, unknown>)[fk] as
                    | {
                        memoizedProps?: Record<string, unknown>;
                        memoizedState?: { memoizedState?: unknown; next?: unknown } | null;
                        return?: unknown;
                      }
                    | null
                    | undefined;
                  for (let i = 0; i < 150 && cur && !accountId; i += 1) {
                    const p = cur.memoizedProps;
                    const pVal = p?.['value'] as Record<string, unknown> | undefined;
                    const cands: unknown[] = [pVal, pVal?.['environment'], p?.['environment']];
                    let st = cur.memoizedState;
                    for (let j = 0; j < 6 && st; j += 1) {
                      const ms = st.memoizedState as Record<string, unknown> | undefined;
                      cands.push(ms, ms?.['environment'], ms?.['current']);
                      st = st.next as typeof st;
                    }
                    for (const cand of cands) {
                      const env = cand as
                        | { getStore?: () => { getSource?: () => { toJSON?: () => Record<string, unknown> } } }
                        | null
                        | undefined;
                      if (env && typeof env.getStore === 'function') {
                        const src = env.getStore()?.getSource?.()?.toJSON?.();
                        const root = src?.['client:root'] as Record<string, unknown> | undefined;
                        const viewerKey = root
                          ? Object.keys(root).find(
                              (k) =>
                                k === 'viewer' ||
                                k.startsWith('viewer(') ||
                                k === 'viewer_v2' ||
                                k.startsWith('viewer_v2('),
                            )
                          : undefined;
                        const vRef = (
                          (viewerKey ? root?.[viewerKey] : undefined) as { __ref?: string } | undefined
                        )?.__ref;
                        const viewer = vRef ? (src?.[vRef] as Record<string, unknown> | undefined) : undefined;
                        const urRef = (viewer?.['user_results'] as { __ref?: string } | undefined)?.__ref;
                        const ur = urRef ? (src?.[urRef] as Record<string, unknown> | undefined) : undefined;
                        const resRef = (ur?.['result'] as { __ref?: string } | undefined)?.__ref;
                        const res = resRef ? (src?.[resRef] as Record<string, unknown> | undefined) : undefined;
                        if (typeof res?.['rest_id'] === 'string') {
                          accountId = res['rest_id'];
                          break;
                        }
                      }
                    }
                    cur = cur.return as typeof cur;
                  }
                }
              }
              return { accountId, hydrated };
            },
          });
          const resObj = viewerResults[0]?.result as
            | { accountId?: string | null; hydrated?: boolean }
            | undefined;
          if (typeof resObj?.accountId === 'string') {
            detectedAccountId = resObj.accountId;
          }
          reactHydrated = Boolean(resObj?.hydrated);
        } catch {
          detectedAccountId = null;
          reactHydrated = false;
        }

        await chrome.scripting.executeScript({
          target: { tabId },
          files: ['content/x-unbookmark-step.js'],
        });
        const results = await chrome.scripting.executeScript({
          target: { tabId },
          func: (
            tid: string,
            expectedAcc: string,
            detectedAcc: string | null,
            hydratedFlag: boolean,
          ) => {
            const mod = (
              globalThis as unknown as {
                __xbmUnbookmarkStep?: {
                  verifyAndClickUnbookmark?: (
                    doc: Document,
                    url: string,
                    tweetId: string,
                    opts?: {
                      expectedAccountId?: string | null;
                      detectedAccountId?: string | null;
                      reactHydrated?: boolean;
                    },
                  ) => Promise<StepExecutionResult>;
                };
              }
            ).__xbmUnbookmarkStep;
            if (!mod?.verifyAndClickUnbookmark) {
              return {
                kind: 'Halt' as const,
                haltReason: 'AMBIGUOUS_SELECTOR' as const,
                reason: 'Unbookmark helper did not initialize in isolated world.',
              };
            }
            return mod.verifyAndClickUnbookmark(document, window.location.href, tid, {
              expectedAccountId: expectedAcc,
              reactHydrated: hydratedFlag,
              ...(detectedAcc !== null ? { detectedAccountId: detectedAcc } : {}),
            });
          },
          args: [tweetId, expectedAccountId, detectedAccountId, reactHydrated],
        });
        const stepOutcome = results[0]?.result as StepExecutionResult | undefined;
        return (
          stepOutcome ?? {
            kind: 'Halt',
            haltReason: 'AMBIGUOUS_SELECTOR',
            reason: 'Could not verify unbookmark button on X page.',
          }
        );
      } catch (err: unknown) {
        return {
          kind: 'Failed',
          reason: err instanceof Error ? err.message : 'Unbookmark execution failed.',
        };
      }
    },
  });

  chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
    void router.handleExternalMessage(message, sender).then(sendResponse);
    return true;
  });

  chrome.runtime.onConnectExternal.addListener((port) => {
    if (port.name !== 'xbm-events') {
      port.disconnect();
      return;
    }
    let authenticated = false;
    let unsubscribe: (() => void) | null = null;
    const authTimeout = setTimeout(() => {
      if (!authenticated) port.disconnect();
    }, 2000);

    port.onMessage.addListener((msg) => {
      if (authenticated) return;
      void router.authenticateExternalPort(msg, port.sender ?? {}).then((res) => {
        clearTimeout(authTimeout);
        if (!res.ok) {
          port.disconnect();
          return;
        }
        authenticated = true;
        activePorts.add(port);
        unsubscribe = router.subscribeEvents((event) => {
          try {
            port.postMessage(event);
          } catch {
            port.disconnect();
          }
        });
      });
    });

    port.onDisconnect.addListener(() => {
      clearTimeout(authTimeout);
      activePorts.delete(port);
      unsubscribe?.();
    });
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    void router.handleInternalMessage(message, sender).then(sendResponse);
    return true;
  });
}
