import { describe, expect, it, vi } from 'vitest';
import {
  EXTENSION_APP_PATH,
  EXTENSION_ID,
  type BookmarkRecord,
  type BridgeEvent,
  type BridgeResponse,
} from '@xbm/shared';
import { X_BOOKMARKS_PAGE_REGEX } from './capture-controller.ts';
import { createServiceWorkerRouter } from './service-worker.ts';
import type { SessionStorageLike } from './session-store.ts';

function createMemorySessionStorage(): SessionStorageLike {
  const store: Record<string, unknown> = {};
  return {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) {
        if (k in store) out[k] = store[k];
      }
      return out;
    },
    async set(items) {
      Object.assign(store, items);
    },
  };
}

function makeBookmark(id: string): BookmarkRecord {
  return {
    accountId: '101',
    tweetId: id,
    text: `Tweet ${id}`,
    authorId: '500',
    authorDisplayName: 'Alice',
    authorUsername: 'alice',
    tweetCreatedAt: '2026-06-01T00:00:00.000Z',
    bookmarkedAt: null,
    firstCapturedAt: '2026-07-01T00:00:00.000Z',
    lastSeenOnXAt: '2026-07-01T00:00:00.000Z',
    bookmarkOrderIndex: 0,
    media: [],
    links: [],
    availabilityStatus: 'Active',
  };
}

const APP_PREFIX = `chrome-extension://${EXTENSION_ID}/${EXTENSION_APP_PATH}`;
const POPUP_PREFIX = `chrome-extension://${EXTENSION_ID}/popup/`;
const APP_SENDER = { id: EXTENSION_ID, url: APP_PREFIX, frameId: 0, tab: { id: 42 } };
const POPUP_SENDER = { id: EXTENSION_ID, url: `${POPUP_PREFIX}popup.html` };

describe('MV3 Service Worker Security, Auto-Open X Tabs & Capture/Removal State Machines', () => {
  it('enforces internal extension sender boundaries (extensionId, app/popup URL prefix, frameId===0)', async () => {
    const storage = createMemorySessionStorage();
    const openOrganizerSpy = vi.fn(async () => ({ tabId: 42, created: false }));
    const router = createServiceWorkerRouter({
      storage,
      extensionId: EXTENSION_ID,
      extensionVersion: '1.1.1',
      appUrlPrefix: APP_PREFIX,
      popupUrlPrefix: POPUP_PREFIX,
      openOrFocusOrganizer: openOrganizerSpy,
      findXTab: async () => ({ tabId: 1, available: true, onBookmarksPage: true, account: null }),
      sendScrollStep: async () => true,
      getTabUrl: async () => 'https://x.com/i/bookmarks',
      executeItemUnbookmark: async () => ({ kind: 'Succeeded' }),
    });

    // Trusted app page PING_STATUS succeeds without any pairing token
    const validPing = (await router.handleInternalMessage(
      { type: 'PING_STATUS' },
      APP_SENDER,
    )) as BridgeResponse;
    expect(validPing.ok).toBe(true);
    if (validPing.ok) {
      expect(validPing.connected).toBe(true);
      expect(validPing.extensionVersion).toBe('1.1.1');
    }

    // Reject wrong extension ID, wrong page URL, and non-zero frameId
    expect(
      (
        (await router.handleInternalMessage(
          { type: 'PING_STATUS' },
          { id: 'other-extension-id', url: APP_PREFIX, frameId: 0 },
        )) as { ok: boolean }
      ).ok,
    ).toBe(false);
    expect(
      (
        (await router.handleInternalMessage(
          { type: 'PING_STATUS' },
          { id: EXTENSION_ID, url: 'https://evil.com/app.html', frameId: 0 },
        )) as { ok: boolean }
      ).ok,
    ).toBe(false);
    expect(
      (
        (await router.handleInternalMessage(
          { type: 'PING_STATUS' },
          { id: EXTENSION_ID, url: APP_PREFIX, frameId: 2 },
        )) as { ok: boolean }
      ).ok,
    ).toBe(false);

    // Trusted popup actions work cleanly
    const popupState = (await router.handleInternalMessage(
      { type: 'POPUP_GET_STATE' },
      POPUP_SENDER,
    )) as { ok: boolean; activeJob: string | null };
    expect(popupState.ok).toBe(true);
    expect(popupState.activeJob).toBeNull();

    await router.handleInternalMessage({ type: 'POPUP_OPEN_ORGANIZER' }, POPUP_SENDER);
    expect(openOrganizerSpy).toHaveBeenCalledTimes(1);

    // Port trust checks
    expect(router.isTrustedPortSender(APP_SENDER)).toBe(true);
    expect(router.isTrustedPortSender(POPUP_SENDER)).toBe(true);
    expect(router.isTrustedPortSender({ id: EXTENSION_ID, url: 'https://x.com/i/bookmarks' })).toBe(
      false,
    );
  });

  it('automatically opens X Bookmarks when none is open, captures, closes temporary tab, and restores organizer focus', async () => {
    const storage = createMemorySessionStorage();
    const events: BridgeEvent[] = [];
    const openedUrls: string[] = [];
    const closedTabs: number[] = [];
    const activatedTabs: number[] = [];

    const router = createServiceWorkerRouter({
      storage,
      extensionId: EXTENSION_ID,
      extensionVersion: '1.1.1',
      appUrlPrefix: APP_PREFIX,
      popupUrlPrefix: POPUP_PREFIX,
      findXTab: async () => ({
        tabId: null,
        available: false,
        onBookmarksPage: false,
        account: null,
      }),
      openXTab: async (url) => {
        openedUrls.push(url);
        return 77;
      },
      waitForXTabReady: async () => {},
      closeTab: async (tabId) => {
        closedTabs.push(tabId);
      },
      activateTab: async (tabId) => {
        activatedTabs.push(tabId);
      },
      sendScrollStep: async () => true,
      getTabUrl: async () => 'https://x.com/i/bookmarks',
      executeItemUnbookmark: async () => ({ kind: 'Succeeded' }),
    });
    router.subscribeEvents((e) => events.push(e));

    const startRes = (await router.handleInternalMessage(
      { type: 'START_CAPTURE', mode: 'refetch_all', expectedAccountId: '101' },
      APP_SENDER,
    )) as BridgeResponse;
    expect(startRes.ok).toBe(true);
    expect(openedUrls).toEqual(['https://x.com/i/bookmarks']);

    const relaySender = { id: EXTENSION_ID, tab: { id: 77, url: 'https://x.com/i/bookmarks' } };
    await router.handleInternalMessage(
      {
        type: 'CONTENT_CAPTURED_PAGE',
        account: { accountId: '101', username: 'alice', displayName: 'Alice' },
        bookmarks: [makeBookmark('9001'), makeBookmark('9002')],
        bottomCursor: null,
        driftDiagnostics: [],
        httpStatus: 200,
      },
      relaySender,
    );

    expect(
      events.some(
        (e) => e.type === 'CAPTURE_STATE' && e.status === 'completed' && e.capturedCount === 2,
      ),
    ).toBe(true);
    expect(closedTabs).toEqual([77]);
    expect(activatedTabs).toEqual([42]);
  });

  it('auto-opens a dedicated X tab for START_REMOVAL, handles partial failures & 0-retry halts, and keeps tab open on challenge', async () => {
    const storage = createMemorySessionStorage();
    const events: BridgeEvent[] = [];
    const openedUrls: string[] = [];
    const closedTabs: number[] = [];
    const activatedTabs: number[] = [];
    let currentXAccount: { accountId: string; username: string; displayName: string } | null = {
      accountId: '999',
      username: 'wrong_acc',
      displayName: 'Wrong',
    };

    const executeSpy = vi.fn(async (_tabId: number, tweetId: string) => {
      if (tweetId === '19004') return { kind: 'Failed' as const, reason: 'No state transition' };
      if (tweetId === '19005') {
        return { kind: 'Halt' as const, haltReason: 'CHALLENGE_DETECTED' as const, reason: 'Challenge' };
      }
      return { kind: 'Succeeded' as const };
    });

    const router = createServiceWorkerRouter({
      storage,
      extensionId: EXTENSION_ID,
      extensionVersion: '1.1.1',
      appUrlPrefix: APP_PREFIX,
      popupUrlPrefix: POPUP_PREFIX,
      delay: async () => {},
      findXTab: async () => ({
        tabId: 10,
        available: Boolean(currentXAccount),
        onBookmarksPage: Boolean(currentXAccount),
        account: currentXAccount,
      }),
      openXTab: async (url) => {
        openedUrls.push(url);
        return 88;
      },
      closeTab: async (tabId) => {
        closedTabs.push(tabId);
      },
      activateTab: async (tabId) => {
        activatedTabs.push(tabId);
      },
      sendScrollStep: async () => true,
      getTabUrl: async () => 'https://x.com/i/bookmarks',
      executeItemUnbookmark: executeSpy,
    });
    router.subscribeEvents((e) => events.push(e));

    // Upfront mismatch check rejects cleanly before opening any tab
    const wrongAcc = (await router.handleInternalMessage(
      {
        type: 'START_REMOVAL',
        accountId: '101',
        items: [{ tweetId: '19001', username: 'alice', previewText: 'One' }],
      },
      APP_SENDER,
    )) as BridgeResponse;
    expect(wrongAcc.ok).toBe(false);
    if (!wrongAcc.ok) {
      expect(wrongAcc.code).toBe('ACCOUNT_MISMATCH');
    }
    expect(openedUrls).toEqual([]);

    // No X tab open at all -> auto-opens dedicated tab and executes wave
    currentXAccount = null;
    const started = (await router.handleInternalMessage(
      {
        type: 'START_REMOVAL',
        accountId: '101',
        items: [
          { tweetId: '19001', username: 'alice', previewText: 'One' },
          { tweetId: '19002', username: 'alice', previewText: 'Two' },
          { tweetId: '19003', username: 'alice', previewText: 'Three' },
          { tweetId: '19004', username: 'alice', previewText: 'Four' },
          { tweetId: '19005', username: 'alice', previewText: 'Five' },
          { tweetId: '19006', username: 'alice', previewText: 'Six' },
        ],
      },
      APP_SENDER,
    )) as BridgeResponse;
    expect(started.ok).toBe(true);
    expect(openedUrls).toEqual(['about:blank']);

    await new Promise((r) => setTimeout(r, 25));
    const completeEvt = events.find((e) => e.type === 'REMOVAL_COMPLETE');
    expect(completeEvt).toBeDefined();
    if (completeEvt?.type === 'REMOVAL_COMPLETE') {
      expect(completeEvt.status).toBe('halted');
      expect(completeEvt.haltReason).toBe('CHALLENGE_DETECTED');
      expect(completeEvt.outcomes.filter((o) => o.status === 'Succeeded')).toHaveLength(3);
      expect(completeEvt.outcomes.filter((o) => o.status === 'Failed')).toHaveLength(2);
      expect(completeEvt.outcomes.filter((o) => o.status === 'Skipped')).toHaveLength(1);
    }
    // Tab stays open on CHALLENGE_DETECTED so user can see X's verification prompt
    expect(closedTabs).toEqual([]);
    expect(activatedTabs).toEqual([]);
  });

  it('closes the auto-opened removal tab and restores organizer focus on normal completion', async () => {
    const storage = createMemorySessionStorage();
    const closedTabs: number[] = [];
    const activatedTabs: number[] = [];
    const router = createServiceWorkerRouter({
      storage,
      extensionId: EXTENSION_ID,
      extensionVersion: '1.1.1',
      appUrlPrefix: APP_PREFIX,
      popupUrlPrefix: POPUP_PREFIX,
      delay: async () => {},
      findXTab: async () => ({ tabId: null, available: false, onBookmarksPage: false, account: null }),
      openXTab: async () => 91,
      closeTab: async (tabId) => {
        closedTabs.push(tabId);
      },
      activateTab: async (tabId) => {
        activatedTabs.push(tabId);
      },
      sendScrollStep: async () => true,
      getTabUrl: async () => 'https://x.com/i/bookmarks',
      executeItemUnbookmark: async () => ({ kind: 'Succeeded' }),
    });

    const res = (await router.handleInternalMessage(
      {
        type: 'START_REMOVAL',
        accountId: '101',
        items: [{ tweetId: '19001', username: 'alice', previewText: 'One' }],
      },
      APP_SENDER,
    )) as BridgeResponse;
    expect(res.ok).toBe(true);

    await new Promise((r) => setTimeout(r, 25));
    expect(closedTabs).toEqual([91]);
    expect(activatedTabs).toEqual([42]);
  });

  it('halts capture with 0 retries on 429, 401/403, account mismatch; handles Quick Sync 20-overlap cutoff, Stop/Cancel, and looping cursor ceiling', async () => {
    const storage = createMemorySessionStorage();
    const events: BridgeEvent[] = [];
    const reloadSpy = vi.fn(async () => {});
    const router = createServiceWorkerRouter({
      storage,
      extensionId: EXTENSION_ID,
      extensionVersion: '1.1.1',
      appUrlPrefix: APP_PREFIX,
      popupUrlPrefix: POPUP_PREFIX,
      reloadTab: reloadSpy,
      findXTab: async () => ({
        tabId: 10,
        available: true,
        onBookmarksPage: true,
        account: { accountId: '101', username: 'alice', displayName: 'Alice' },
      }),
      sendScrollStep: async () => true,
      getTabUrl: async () => 'https://x.com/i/bookmarks',
      executeItemUnbookmark: async () => ({ kind: 'Succeeded' }),
    });
    router.subscribeEvents((e) => events.push(e));

    const relaySender = { id: EXTENSION_ID, tab: { id: 10, url: 'https://x.com/i/bookmarks' } };

    // 1. HTTP 429 -> immediate RATE_LIMIT_429 halt
    await router.handleInternalMessage(
      { type: 'START_CAPTURE', mode: 'refetch_all', expectedAccountId: '101' },
      APP_SENDER,
    );
    expect(reloadSpy).toHaveBeenCalledWith(10);
    await router.handleInternalMessage(
      {
        type: 'CONTENT_CAPTURED_PAGE',
        account: { accountId: '101', username: 'alice', displayName: 'Alice' },
        bookmarks: [],
        bottomCursor: 'c1',
        driftDiagnostics: [],
        httpStatus: 429,
      },
      relaySender,
    );
    expect(
      events.some((e) => e.type === 'CAPTURE_STATE' && e.status === 'halted' && e.reason === 'RATE_LIMIT_429'),
    ).toBe(true);

    // 2. HTTP 401 -> immediate AUTH_EXPIRED halt
    events.length = 0;
    await router.handleInternalMessage(
      { type: 'START_CAPTURE', mode: 'refetch_all', expectedAccountId: '101' },
      APP_SENDER,
    );
    await router.handleInternalMessage(
      {
        type: 'CONTENT_CAPTURED_PAGE',
        account: null,
        bookmarks: [],
        bottomCursor: null,
        driftDiagnostics: [],
        httpStatus: 401,
        graphqlErrorKind: 'AUTH_EXPIRED',
      },
      relaySender,
    );
    expect(
      events.some((e) => e.type === 'CAPTURE_STATE' && e.status === 'halted' && e.reason === 'AUTH_EXPIRED'),
    ).toBe(true);

    // 3. Quick Sync stops cleanly once 20 consecutive known IDs overlap
    events.length = 0;
    const known20 = Array.from({ length: 20 }, (_, i) => String(5000 + i));
    await router.handleInternalMessage(
      {
        type: 'START_CAPTURE',
        mode: 'quick_sync',
        expectedAccountId: '101',
        knownTweetIds: known20,
      },
      APP_SENDER,
    );
    await router.handleInternalMessage(
      {
        type: 'CONTENT_CAPTURED_PAGE',
        account: { accountId: '101', username: 'alice', displayName: 'Alice' },
        bookmarks: [makeBookmark('6001'), ...known20.map((id) => makeBookmark(id))],
        bottomCursor: 'NEXT_CURSOR_SHOULD_NOT_BE_FOLLOWED',
        driftDiagnostics: [],
        httpStatus: 200,
      },
      relaySender,
    );
    expect(
      events.some((e) => e.type === 'CAPTURE_STATE' && e.status === 'completed' && e.capturedCount === 21),
    ).toBe(true);

    // 4. Stop/Cancel interrupts active capture immediately
    events.length = 0;
    const stopStart = (await router.handleInternalMessage(
      { type: 'START_CAPTURE', mode: 'refetch_all', expectedAccountId: '101' },
      APP_SENDER,
    )) as BridgeResponse;
    expect(stopStart.ok).toBe(true);
    if (stopStart.ok && stopStart.jobId) {
      await router.handleInternalMessage({ type: 'STOP_JOB', jobId: stopStart.jobId }, APP_SENDER);
    }
    expect(
      events.some((e) => e.type === 'CAPTURE_STATE' && e.status === 'interrupted' && e.reason === 'USER_STOPPED'),
    ).toBe(true);

    // 5. Looping cursor -> completed with suspectedCeiling=true (also verified from /i/history)
    events.length = 0;
    const historySender = { id: EXTENSION_ID, tab: { id: 10, url: 'https://x.com/i/history' } };
    const messagesSender = { id: EXTENSION_ID, tab: { id: 10, url: 'https://x.com/messages' } };
    await router.handleInternalMessage(
      { type: 'START_CAPTURE', mode: 'refetch_all', expectedAccountId: '101' },
      APP_SENDER,
    );
    const rejectedMessages = (await router.handleInternalMessage(
      {
        type: 'CONTENT_CAPTURED_PAGE',
        account: { accountId: '101', username: 'alice', displayName: 'Alice' },
        bookmarks: [makeBookmark('99')],
        bottomCursor: 'c',
        driftDiagnostics: [],
        httpStatus: 200,
      },
      messagesSender,
    )) as { ok: boolean };
    expect(rejectedMessages.ok).toBe(false);

    await router.handleInternalMessage(
      {
        type: 'CONTENT_CAPTURED_PAGE',
        account: { accountId: '101', username: 'alice', displayName: 'Alice' },
        bookmarks: [makeBookmark('11')],
        bottomCursor: 'SAME_CURSOR',
        driftDiagnostics: [],
        httpStatus: 200,
      },
      historySender,
    );
    await router.handleInternalMessage(
      {
        type: 'CONTENT_CAPTURED_PAGE',
        account: { accountId: '101', username: 'alice', displayName: 'Alice' },
        bookmarks: [makeBookmark('12')],
        bottomCursor: 'SAME_CURSOR',
        driftDiagnostics: [],
        httpStatus: 200,
      },
      historySender,
    );
    expect(
      events.some(
        (e) => e.type === 'CAPTURE_STATE' && e.status === 'completed' && e.suspectedCeiling === true,
      ),
    ).toBe(true);
  });

  it('matches Bookmarks and History Bookmarks routes while rejecting Likes, Videos, and Articles tabs', () => {
    expect(X_BOOKMARKS_PAGE_REGEX.test('https://x.com/i/bookmarks')).toBe(true);
    expect(X_BOOKMARKS_PAGE_REGEX.test('https://x.com/i/bookmarks/')).toBe(true);
    expect(X_BOOKMARKS_PAGE_REGEX.test('https://x.com/i/bookmarks/123456789')).toBe(true);
    expect(X_BOOKMARKS_PAGE_REGEX.test('https://x.com/i/history')).toBe(true);
    expect(X_BOOKMARKS_PAGE_REGEX.test('https://x.com/i/history/')).toBe(true);
    expect(X_BOOKMARKS_PAGE_REGEX.test('https://x.com/i/history?tab=bookmarks')).toBe(true);
    expect(X_BOOKMARKS_PAGE_REGEX.test('https://x.com/i/history/bookmarks')).toBe(true);

    expect(X_BOOKMARKS_PAGE_REGEX.test('https://x.com/i/history/likes')).toBe(false);
    expect(X_BOOKMARKS_PAGE_REGEX.test('https://x.com/i/history/videos')).toBe(false);
    expect(X_BOOKMARKS_PAGE_REGEX.test('https://x.com/i/history/articles')).toBe(false);
    expect(X_BOOKMARKS_PAGE_REGEX.test('https://x.com/messages')).toBe(false);
  });

  it('ignores an exact duplicate Page 1 delivery, continues to Page 2, and activates/restores tabs around capture', async () => {
    const storage = createMemorySessionStorage();
    const events: BridgeEvent[] = [];
    const activatedTabs: number[] = [];
    const router = createServiceWorkerRouter({
      storage,
      extensionId: EXTENSION_ID,
      extensionVersion: '1.1.1',
      appUrlPrefix: APP_PREFIX,
      popupUrlPrefix: POPUP_PREFIX,
      activateTab: async (tabId) => {
        activatedTabs.push(tabId);
      },
      reloadTab: async () => {},
      findXTab: async () => ({
        tabId: 10,
        available: true,
        onBookmarksPage: true,
        account: { accountId: '101', username: 'alice', displayName: 'Alice' },
      }),
      sendScrollStep: async () => true,
      getTabUrl: async () => 'https://x.com/i/bookmarks',
      executeItemUnbookmark: async () => ({ kind: 'Succeeded' }),
    });
    router.subscribeEvents((e) => events.push(e));

    const relaySender = { id: EXTENSION_ID, tab: { id: 10, url: 'https://x.com/i/bookmarks' } };

    await router.handleInternalMessage(
      { type: 'START_CAPTURE', mode: 'refetch_all', expectedAccountId: '101' },
      APP_SENDER,
    );
    expect(activatedTabs).toEqual([10]);

    const page1 = Array.from({ length: 20 }, (_, i) => makeBookmark(String(1000 + i)));
    const page2 = Array.from({ length: 20 }, (_, i) => makeBookmark(String(2000 + i)));

    // Page 1 arrives (20 bookmarks)
    await router.handleInternalMessage(
      {
        type: 'CONTENT_CAPTURED_PAGE',
        account: { accountId: '101', username: 'alice', displayName: 'Alice' },
        bookmarks: page1,
        bottomCursor: 'CURSOR_PAGE_2',
        driftDiagnostics: [],
        httpStatus: 200,
      },
      relaySender,
    );
    // Exact duplicate of Page 1 arrives (e.g. SSR + network revalidation) — must NOT stop at 20!
    await router.handleInternalMessage(
      {
        type: 'CONTENT_CAPTURED_PAGE',
        account: { accountId: '101', username: 'alice', displayName: 'Alice' },
        bookmarks: page1,
        bottomCursor: 'CURSOR_PAGE_2',
        driftDiagnostics: [],
        httpStatus: 200,
      },
      relaySender,
    );
    expect(router.captureController.isRunning()).toBe(true);

    // Page 2 arrives with next 20 bookmarks and null bottomCursor -> completes at 40 bookmarks and restores app tab 42
    await router.handleInternalMessage(
      {
        type: 'CONTENT_CAPTURED_PAGE',
        account: { accountId: '101', username: 'alice', displayName: 'Alice' },
        bookmarks: page2,
        bottomCursor: null,
        driftDiagnostics: [],
        httpStatus: 200,
      },
      relaySender,
    );
    expect(
      events.some(
        (e) => e.type === 'CAPTURE_STATE' && e.status === 'completed' && e.capturedCount === 40,
      ),
    ).toBe(true);
    expect(activatedTabs).toEqual([10, 42]);
  });

  it('pauses scrolling for 5 seconds every 5 pages when slowSync is enabled (default) and skips the pause when slowSync is false', async () => {
    vi.useFakeTimers();
    try {
      const storage = createMemorySessionStorage();
      const scrollSpy = vi.fn(async () => ({ ok: true, atBottom: false }));
      const router = createServiceWorkerRouter({
        storage,
        extensionId: EXTENSION_ID,
        extensionVersion: '2.0.0',
        appUrlPrefix: APP_PREFIX,
        popupUrlPrefix: POPUP_PREFIX,
        rng: () => 0, // Deterministic 1500ms normal scroll delay
        findXTab: async () => ({
          tabId: 10,
          available: true,
          onBookmarksPage: true,
          account: { accountId: '101', username: 'alice', displayName: 'Alice' },
        }),
        sendScrollStep: scrollSpy,
        getTabUrl: async () => 'https://x.com/i/bookmarks',
        executeItemUnbookmark: async () => ({ kind: 'Succeeded' }),
      });

      const relaySender = { id: EXTENSION_ID, tab: { id: 10, url: 'https://x.com/i/bookmarks' } };
      const deliverPage = async (pageNum: number) => {
        await router.handleInternalMessage(
          {
            type: 'CONTENT_CAPTURED_PAGE',
            account: { accountId: '101', username: 'alice', displayName: 'Alice' },
            bookmarks: [makeBookmark(String(pageNum * 100))],
            bottomCursor: `CURSOR_${pageNum + 1}`,
            driftDiagnostics: [],
            httpStatus: 200,
          },
          relaySender,
        );
      };

      // 1. Default (slowSync omitted -> true): pages 1..4 scroll after 1500ms; page 5 pauses 5000ms
      await router.handleInternalMessage(
        { type: 'START_CAPTURE', mode: 'refetch_all', expectedAccountId: '101' },
        APP_SENDER,
      );
      for (let page = 1; page <= 4; page += 1) {
        await deliverPage(page);
        scrollSpy.mockClear();
        await vi.advanceTimersByTimeAsync(1499);
        expect(scrollSpy).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(scrollSpy).toHaveBeenCalledTimes(1);
      }

      // Page 5 triggers 5-second pause
      await deliverPage(5);
      scrollSpy.mockClear();
      await vi.advanceTimersByTimeAsync(4999);
      expect(scrollSpy).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(scrollSpy).toHaveBeenCalledTimes(1);

      // Stop cancels active capture cleanly
      const activeId = router.captureController.getActiveJobId();
      expect(activeId).not.toBeNull();
      await router.handleInternalMessage({ type: 'STOP_JOB', jobId: activeId! }, APP_SENDER);

      // 2. slowSync: false skips the 5-second pause on page 5 (uses normal 1500ms delay)
      await router.handleInternalMessage(
        { type: 'START_CAPTURE', mode: 'refetch_all', expectedAccountId: '101', slowSync: false },
        APP_SENDER,
      );
      for (let page = 1; page <= 5; page += 1) {
        await deliverPage(page + 10);
      }
      scrollSpy.mockClear();
      await vi.advanceTimersByTimeAsync(1500);
      expect(scrollSpy).toHaveBeenCalledTimes(1);

      const secondId = router.captureController.getActiveJobId();
      if (secondId) {
        await router.handleInternalMessage({ type: 'STOP_JOB', jobId: secondId }, APP_SENDER);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
