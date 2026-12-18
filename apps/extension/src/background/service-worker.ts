import {
  AccountSummarySchema,
  BridgeRequestSchema,
  buildCanonicalTweetUrl,
  ContentRelayMessageSchema,
  EXTENSION_APP_PATH,
  PopupMessageSchema,
  stripDeceptiveUnicode,
  type AccountSummary,
  type BookmarkRecord,
  type BridgeEvent,
  type BridgeResponse,
  type DriftDiagnostic,
  type HaltReason,
  type PopupMessage,
  type RemovalProposalItem,
} from '@xbm/shared';
import {
  CaptureController,
  X_BOOKMARKS_PAGE_REGEX,
  type CaptureCompletionInfo,
  type ScrollStepResult,
} from './capture-controller.ts';
import {
  RemovalController,
  type RemovalWaveResult,
  type StepExecutionResult,
} from './removal-controller.ts';
import {
  generateSecureHexToken,
  getSessionState,
  saveSessionState,
  type SessionStorageLike,
} from './session-store.ts';

export interface InternalSenderInfo {
  id?: string | undefined;
  url?: string | undefined;
  frameId?: number | undefined;
  tab?: { id?: number | undefined; url?: string | undefined } | undefined;
}

export interface XTabStatus {
  tabId: number | null;
  available: boolean;
  onBookmarksPage: boolean;
  account: AccountSummary | null;
}

export interface OpenOrganizerOptions {
  query?: string | undefined;
  syncMode?: 'refetch_all' | 'quick_sync' | undefined;
}

export interface ServiceWorkerRouterDeps {
  storage: SessionStorageLike;
  extensionId: string;
  extensionVersion?: string;
  appUrlPrefix: string;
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
  openXTab?: (url: string) => Promise<number>;
  waitForXTabReady?: (tabId: number) => Promise<void>;
  closeTab?: (tabId: number) => Promise<void>;
  reloadTab?: (tabId: number) => Promise<void>;
  activateTab?: (tabId: number) => Promise<void>;
  openOrFocusOrganizer?: (
    options?: OpenOrganizerOptions,
  ) => Promise<{ tabId: number; created: boolean }>;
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

const X_BOOKMARKS_START_URL = 'https://x.com/i/bookmarks';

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

  const clearActiveJob = async () => {
    const state = await getSessionState(deps.storage);
    if (state.activeJob) {
      await saveSessionState(deps.storage, { ...state, activeJob: null });
    }
  };

  let captureReturnTabId: number | null = null;
  let autoOpenedCaptureTabId: number | null = null;
  let removalReturnTabId: number | null = null;
  let autoOpenedRemovalTabId: number | null = null;

  const onCaptureComplete = async (info: CaptureCompletionInfo) => {
    await clearActiveJob();
    const openedTabId = autoOpenedCaptureTabId;
    const returnTabId = captureReturnTabId;
    autoOpenedCaptureTabId = null;
    captureReturnTabId = null;

    const keepXTabVisible =
      info.status === 'halted' &&
      (info.reason === 'AUTH_EXPIRED' || info.reason === 'CHALLENGE_DETECTED');

    if (
      openedTabId !== null &&
      !keepXTabVisible &&
      (info.status === 'completed' || info.status === 'interrupted') &&
      deps.closeTab
    ) {
      await deps.closeTab(openedTabId).catch(() => {
        // Non-fatal if user already closed the tab
      });
    }

    if (returnTabId !== null && !keepXTabVisible && deps.activateTab) {
      await deps.activateTab(returnTabId).catch(() => {
        // Non-fatal if the user closed the organizer tab while capture was running
      });
    }
  };

  const onRemovalFinished = async (result: RemovalWaveResult) => {
    await clearActiveJob();
    const openedTabId = autoOpenedRemovalTabId;
    const returnTabId = removalReturnTabId;
    autoOpenedRemovalTabId = null;
    removalReturnTabId = null;

    const keepXTabVisible =
      result.status === 'halted' &&
      (result.haltReason === 'AUTH_EXPIRED' || result.haltReason === 'CHALLENGE_DETECTED');

    if (openedTabId !== null && !keepXTabVisible && deps.closeTab) {
      await deps.closeTab(openedTabId).catch(() => {
        // Non-fatal if user already closed the tab
      });
    }

    if (returnTabId !== null && !keepXTabVisible && deps.activateTab) {
      await deps.activateTab(returnTabId).catch(() => {
        // Non-fatal if organizer tab was closed
      });
    }
  };

  const captureController = new CaptureController({
    emitEvent,
    sendScrollStep: deps.sendScrollStep,
    getTabUrl: deps.getTabUrl,
    onComplete: onCaptureComplete,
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
    onWaveFinished: onRemovalFinished,
  });

  async function stopAnyRunningJob(): Promise<void> {
    if (captureController.isRunning()) {
      await captureController.stop();
    }
    if (removalController.isRunning()) {
      removalController.requestStop();
    }
  }

  function isTrustedAppSender(sender: InternalSenderInfo): boolean {
    if (sender.id !== deps.extensionId) return false;
    if (sender.frameId !== undefined && sender.frameId !== 0) return false;
    return typeof sender.url === 'string' && sender.url.startsWith(deps.appUrlPrefix);
  }

  function isTrustedPopupSender(sender: InternalSenderInfo): boolean {
    if (sender.id !== deps.extensionId) return false;
    return typeof sender.url === 'string' && sender.url.startsWith(deps.popupUrlPrefix);
  }

  async function handleAppRequest(
    rawMessage: unknown,
    sender: InternalSenderInfo,
  ): Promise<BridgeResponse> {
    const parsed = BridgeRequestSchema.safeParse(rawMessage);
    if (!parsed.success) {
      return { ok: false, code: 'INVALID_REQUEST', message: 'Invalid bridge request envelope.' };
    }
    const req = parsed.data;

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
        let targetTabId: number;
        let autoOpened = false;

        if (xTab.available && xTab.onBookmarksPage && xTab.tabId !== null) {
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
          targetTabId = xTab.tabId;
        } else if (deps.openXTab) {
          try {
            targetTabId = await deps.openXTab(X_BOOKMARKS_START_URL);
            autoOpened = true;
          } catch {
            return {
              ok: false,
              code: 'NO_X_TAB',
              message: 'Could not open X Bookmarks tab automatically.',
            };
          }
        } else {
          return {
            ok: false,
            code: 'NO_X_TAB',
            message: 'Open your X Bookmarks page (https://x.com/i/bookmarks) in your browser first.',
          };
        }

        const jobId = `cap_${generateSecureHexToken(8)}`;
        const refreshed = await getSessionState(deps.storage);
        await saveSessionState(deps.storage, {
          ...refreshed,
          activeJob: { jobId, kind: 'capture', startedAt: now() },
        });

        autoOpenedCaptureTabId = autoOpened ? targetTabId : null;
        captureReturnTabId =
          sender.tab?.id !== undefined && sender.tab.id !== targetTabId ? sender.tab.id : null;

        const deferScrollStart = autoOpened
          ? Boolean(deps.waitForXTabReady)
          : Boolean(deps.reloadTab || deps.activateTab);

        captureController.start({
          jobId,
          tabId: targetTabId,
          mode: req.mode,
          expectedAccountId: req.expectedAccountId,
          ...(req.knownTweetIds ? { knownTweetIds: req.knownTweetIds } : {}),
          slowSync: req.slowSync ?? true,
          deferScrollStart,
        });

        if (autoOpened) {
          if (deps.waitForXTabReady) {
            void (async () => {
              await deps.waitForXTabReady?.(targetTabId).catch(() => {});
              if (!captureController.isRunning()) return;
              const currentUrl = await deps.getTabUrl(targetTabId);
              if (currentUrl && /x\.com\/account\/access/i.test(currentUrl)) {
                await captureController.halt('CHALLENGE_DETECTED');
                return;
              }
              if (currentUrl && /x\.com\/(?:i\/flow\/|login)/i.test(currentUrl)) {
                await captureController.halt('AUTH_EXPIRED');
                return;
              }
              captureController.resumeScrolling();
            })();
          }
        } else if (deps.activateTab || deps.reloadTab) {
          // Bring the existing X Bookmarks tab into view once so Chromium does not pause
          // IntersectionObserver infinite scroll in a background tab, then reload cleanly.
          void (async () => {
            if (deps.activateTab) {
              await deps.activateTab(targetTabId).catch(() => {});
            }
            if (deps.reloadTab) {
              await deps.reloadTab(targetTabId).catch(() => {
                // If reload fails, scroll loop still checks tab URL and halts cleanly
              });
            }
          })().finally(() => {
            captureController.resumeScrolling();
          });
        }

        return { ok: true, jobId };
      }

      case 'START_REMOVAL': {
        if (captureController.isRunning() || removalController.isRunning()) {
          return { ok: false, code: 'JOB_IN_PROGRESS', message: 'Another task is already running.' };
        }

        const seenIds = new Set<string>();
        const sanitizedItems: RemovalProposalItem[] = [];
        for (const item of req.items) {
          if (seenIds.has(item.tweetId)) {
            return {
              ok: false,
              code: 'INVALID_REQUEST',
              message: 'Duplicate bookmark IDs in removal request.',
            };
          }
          seenIds.add(item.tweetId);
          sanitizedItems.push({
            tweetId: item.tweetId,
            username: stripDeceptiveUnicode(item.username).trim().slice(0, 50),
            previewText: stripDeceptiveUnicode(item.previewText).trim().slice(0, 280),
          });
        }

        // Pre-check account match if an X bookmarks tab is already open and reports a different account
        const xTab = await deps.findXTab();
        if (xTab.account && xTab.account.accountId !== req.accountId) {
          return {
            ok: false,
            code: 'ACCOUNT_MISMATCH',
            message: `Your X tab is signed in as @${xTab.account.username}, which differs from your current workspace.`,
            detectedAccount: xTab.account,
          };
        }

        let targetTabId: number;
        let autoOpened = false;

        if (deps.openXTab) {
          try {
            targetTabId = await deps.openXTab('about:blank');
            autoOpened = true;
          } catch {
            return {
              ok: false,
              code: 'NO_X_TAB',
              message: 'Could not open an X tab automatically to remove bookmarks.',
            };
          }
        } else if (xTab.available && xTab.tabId !== null) {
          targetTabId = xTab.tabId;
        } else {
          return {
            ok: false,
            code: 'NO_X_TAB',
            message: 'Open X in your browser first.',
          };
        }

        const jobId = `rem_${generateSecureHexToken(8)}`;
        const requestId = `req_${generateSecureHexToken(8)}`;
        const state = await getSessionState(deps.storage);
        await saveSessionState(deps.storage, {
          ...state,
          activeJob: { jobId, kind: 'removal', startedAt: now() },
        });

        autoOpenedRemovalTabId = autoOpened ? targetTabId : null;
        removalReturnTabId =
          sender.tab?.id !== undefined && sender.tab.id !== targetTabId ? sender.tab.id : null;

        void removalController.executeWave({
          jobId,
          requestId,
          tabId: targetTabId,
          accountId: req.accountId,
          items: sanitizedItems,
        });

        return { ok: true, jobId, requestId };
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

    if (isTrustedPopupSender(sender)) {
      const parsedPopup = PopupMessageSchema.safeParse(rawMessage);
      if (!parsedPopup.success) {
        return { ok: false, code: 'INVALID_REQUEST' };
      }
      const msg = parsedPopup.data;
      switch (msg.type) {
        case 'POPUP_GET_STATE': {
          const [state, xTab] = await Promise.all([
            getSessionState(deps.storage),
            deps.findXTab(),
          ]);
          const activeJob = captureController.isRunning()
            ? 'capture'
            : removalController.isRunning()
              ? 'removal'
              : null;
          return {
            ok: true,
            state: {
              ...state,
              activeJob: activeJob ? state.activeJob : null,
            },
            activeJob,
            extensionVersion: deps.extensionVersion ?? null,
            xTab: {
              available: xTab.available,
              onBookmarksPage: xTab.onBookmarksPage,
              account: xTab.account,
            },
          };
        }
        case 'POPUP_OPEN_ORGANIZER': {
          await deps.openOrFocusOrganizer?.({
            ...(msg.query ? { query: msg.query } : {}),
          });
          return { ok: true };
        }
        case 'POPUP_TRIGGER_SYNC': {
          if (captureController.isRunning() || removalController.isRunning()) {
            return { ok: false, code: 'JOB_IN_PROGRESS' };
          }
          const opened = await deps.openOrFocusOrganizer?.({ syncMode: msg.mode });
          if (opened && !opened.created) {
            emitEvent({ type: 'TRIGGER_SYNC', mode: msg.mode });
          }
          return { ok: true };
        }
        case 'POPUP_STOP_JOB': {
          await stopAnyRunningJob();
          return { ok: true };
        }
      }
    }

    if (isTrustedAppSender(sender)) {
      return handleAppRequest(rawMessage, sender);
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

  function isTrustedPortSender(sender: InternalSenderInfo): boolean {
    return isTrustedAppSender(sender) || isTrustedPopupSender(sender);
  }

  function subscribeEvents(listener: (event: BridgeEvent) => void): () => void {
    eventSubscribers.add(listener);
    return () => eventSubscribers.delete(listener);
  }

  return {
    handleInternalMessage,
    isTrustedPortSender,
    subscribeEvents,
    captureController,
    removalController,
  };
}

const extRuntime: typeof chrome =
  (globalThis as unknown as { browser?: typeof chrome }).browser ??
  (typeof chrome !== 'undefined' ? chrome : (undefined as unknown as typeof chrome));

function waitForTabComplete(tabId: number, timeoutMs = 8000): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      extRuntime.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    };
    const onUpdated = (updatedId: number, info: { status?: string }) => {
      if (updatedId === tabId && info.status === 'complete') {
        finish();
      }
    };
    const timer = setTimeout(finish, timeoutMs);
    extRuntime.tabs.onUpdated.addListener(onUpdated);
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
      extRuntime.tabs.onUpdated.removeListener(onUpdated);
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
    extRuntime.tabs.onUpdated.addListener(onUpdated);
  });
}

if (typeof extRuntime !== 'undefined' && extRuntime.runtime && extRuntime.storage?.session) {
  if (typeof extRuntime.storage.session.setAccessLevel === 'function') {
    void extRuntime.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  }

  const appUrl = extRuntime.runtime.getURL(EXTENSION_APP_PATH);
  const popupUrlPrefix = extRuntime.runtime.getURL('popup/');
  const isFirefox = appUrl.startsWith('moz-extension://');

  async function openOrFocusOrganizer(
    options?: OpenOrganizerOptions,
  ): Promise<{ tabId: number; created: boolean }> {
    const query = options?.query?.trim();
    const syncMode = options?.syncMode;

    const buildUrl = (): string => {
      const url = new URL(appUrl);
      if (query) url.searchParams.set('q', query);
      if (syncMode) url.searchParams.set('sync', syncMode);
      return url.toString();
    };

    let existingTabs: chrome.tabs.Tab[] = [];
    try {
      existingTabs = await extRuntime.tabs.query({ url: `${appUrl}*` });
    } catch {
      existingTabs = [];
    }
    if (existingTabs.length === 0) {
      const allTabs = await extRuntime.tabs.query({}).catch(() => [] as chrome.tabs.Tab[]);
      existingTabs = allTabs.filter((t) => typeof t.url === 'string' && t.url.startsWith(appUrl));
    }
    const existing = existingTabs.find((t) => t.id !== undefined);

    if (existing && existing.id !== undefined) {
      const updateProps: chrome.tabs.UpdateProperties = { active: true };
      if (query) {
        const nextUrl = new URL(existing.url ?? appUrl);
        nextUrl.searchParams.set('q', query);
        updateProps.url = nextUrl.toString();
      }
      await extRuntime.tabs.update(existing.id, updateProps);
      if (existing.windowId !== undefined && extRuntime.windows?.update) {
        await extRuntime.windows.update(existing.windowId, { focused: true }).catch(() => {});
      }
      return { tabId: existing.id, created: false };
    }

    const created = await extRuntime.tabs.create({ url: buildUrl(), active: true });
    if (created.windowId !== undefined && extRuntime.windows?.update) {
      await extRuntime.windows.update(created.windowId, { focused: true }).catch(() => {});
    }
    return { tabId: created.id ?? -1, created: true };
  }

  const router = createServiceWorkerRouter({
    storage: extRuntime.storage.session as unknown as SessionStorageLike,
    extensionId: extRuntime.runtime.id,
    extensionVersion: extRuntime.runtime.getManifest().version,
    appUrlPrefix: appUrl,
    popupUrlPrefix,
    openOrFocusOrganizer,
    async openXTab(url: string): Promise<number> {
      // Firefox rejects explicit "about:blank" in tabs.create; omit url to open a clean blank tab
      const createProps: chrome.tabs.CreateProperties =
        url === 'about:blank' ? { active: true } : { url, active: true };
      const created = await extRuntime.tabs.create(createProps);
      if (created.windowId !== undefined && extRuntime.windows?.update) {
        await extRuntime.windows.update(created.windowId, { focused: true }).catch(() => {});
      }
      if (created.id === undefined) {
        throw new Error('Could not create X tab.');
      }
      return created.id;
    },
    async waitForXTabReady(tabId: number): Promise<void> {
      await waitForTabComplete(tabId, 15_000);
      // Allow X's SPA bundle to hydrate and emit Page 1 before sending first scroll step
      await new Promise((r) => setTimeout(r, 1200));
    },
    async closeTab(tabId: number): Promise<void> {
      try {
        await extRuntime.tabs.remove(tabId);
      } catch {
        // Ignore if already closed
      }
    },
    async activateTab(tabId: number): Promise<void> {
      try {
        const updated = await extRuntime.tabs.update(tabId, { active: true });
        if (updated?.windowId !== undefined && extRuntime.windows?.update) {
          await extRuntime.windows.update(updated.windowId, { focused: true }).catch(() => {});
        }
      } catch {
        // Ignore if tab cannot be activated
      }
    },
    async reloadTab(tabId: number): Promise<void> {
      const loadedPromise = waitForTabComplete(tabId, 12_000);
      await extRuntime.tabs.reload(tabId);
      await loadedPromise;
      // Allow X's SPA bundle to hydrate and emit Page 1 before sending first scroll step
      await new Promise((r) => setTimeout(r, 1200));
    },
    async findXTab(): Promise<XTabStatus> {
      const allTabs = await extRuntime.tabs.query({});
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
          const resp = (await extRuntime.tabs.sendMessage(chosen.id, {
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
        const resp = (await extRuntime.tabs.sendMessage(tabId, { type: 'XBM_SCROLL_STEP' })) as
          | { ok?: boolean; atBottom?: boolean }
          | undefined;
        return { ok: resp?.ok !== false, atBottom: Boolean(resp?.atBottom) };
      } catch {
        return { ok: false, atBottom: false };
      }
    },
    async getTabUrl(tabId: number): Promise<string | undefined> {
      try {
        const tab = await extRuntime.tabs.get(tabId);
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
        await extRuntime.tabs.update(tabId, { url: targetUrl });
        await loadedPromise;
        // Brief hydration wait for X React article tree to mount
        await new Promise((r) => setTimeout(r, 900));

        const tab = await extRuntime.tabs.get(tabId);
        const currentUrl = tab.url ?? '';
        if (/x\.com\/account\/access|x\.com\/i\/flow\/|x\.com\/login/i.test(currentUrl)) {
          return {
            kind: 'Halt',
            haltReason: /x\.com\/account\/access/i.test(currentUrl)
              ? 'CHALLENGE_DETECTED'
              : 'AUTH_EXPIRED',
            reason: 'X redirected to a login or verification challenge page.',
          };
        }

        // Wait for React hydration specifically on the target tweet's bookmark button
        // (SSR x-web renders HTML before listeners attach) and read authenticated viewer user_id in MAIN world
        let detectedAccountId: string | null = null;
        let reactHydrated = false;
        try {
          const viewerResults = await extRuntime.scripting.executeScript({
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

        await extRuntime.scripting.executeScript({
          target: { tabId },
          files: ['content/x-unbookmark-step.js'],
        });
        const results = await extRuntime.scripting.executeScript({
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

  extRuntime.runtime.onConnect.addListener((port) => {
    if (port.name !== 'xbm-events' || !router.isTrustedPortSender(port.sender ?? {})) {
      port.disconnect();
      return;
    }
    const unsubscribe = router.subscribeEvents((event) => {
      try {
        port.postMessage(event);
      } catch {
        port.disconnect();
      }
    });
    port.onDisconnect.addListener(() => {
      unsubscribe();
    });
  });

  extRuntime.runtime.onMessage.addListener((message, sender, sendResponse) => {
    void router.handleInternalMessage(message, sender).then(sendResponse);
    return true;
  });

  if (extRuntime.commands?.onCommand) {
    extRuntime.commands.onCommand.addListener((command) => {
      if (command === 'open-organizer') {
        void openOrFocusOrganizer();
      }
    });
  }

  if (extRuntime.omnibox?.onInputChanged) {
    extRuntime.omnibox.onInputChanged.addListener((text, suggest) => {
      const trimmed = text.trim();
      const escaped = trimmed
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      if (trimmed.length > 0) {
        suggest([
          {
            content: trimmed,
            // Firefox renders omnibox descriptions as plain text, while Chromium supports <match> markup
            description: isFirefox
              ? `Search X bookmarks for "${trimmed}"`
              : `Search X bookmarks for <match>${escaped}</match>`,
          },
          {
            content: '',
            description: 'Open X Bookmark Organizer',
          },
        ]);
      } else {
        suggest([
          {
            content: '',
            description: 'Open X Bookmark Organizer (or type a search query)',
          },
        ]);
      }
    });
  }

  if (extRuntime.omnibox?.onInputEntered) {
    extRuntime.omnibox.onInputEntered.addListener((text) => {
      const trimmed = text.trim();
      void openOrFocusOrganizer(trimmed.length > 0 ? { query: trimmed } : undefined);
    });
  }
}
