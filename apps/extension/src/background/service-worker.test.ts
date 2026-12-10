import { describe, expect, it, vi } from 'vitest';
import {
  EXTENSION_ID,
  PROPOSAL_TTL_MS,
  SPA_ORIGIN,
  type BookmarkRecord,
  type BridgeEvent,
} from '@xbm/shared';
import { X_BOOKMARKS_PAGE_REGEX } from './capture-controller.ts';
import { createServiceWorkerRouter } from './service-worker.ts';
import type { ExtensionSessionState, SessionStorageLike } from './session-store.ts';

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

const POPUP_PREFIX = `chrome-extension://${EXTENSION_ID}/popup/`;
const POPUP_SENDER = { id: EXTENSION_ID, url: `${POPUP_PREFIX}popup.html` };
const VALID_EXT_SENDER = { origin: SPA_ORIGIN, frameId: 0 };

describe('MV3 Service Worker Security, Frozen Proposals & Capture/Removal State Machines', () => {
  it('enforces exact origin, frameId===0, pairing token auth, and disconnects active ports on rotation (IF-002, SEC M-2)', async () => {
    const storage = createMemorySessionStorage();
    const disconnectSpy = vi.fn();
    const router = createServiceWorkerRouter({
      storage,
      extensionId: EXTENSION_ID,
      extensionVersion: '1.0.0',
      popupUrlPrefix: POPUP_PREFIX,
      disconnectAllPorts: disconnectSpy,
      findXTab: async () => ({ tabId: 1, available: true, onBookmarksPage: true, account: null }),
      sendScrollStep: async () => true,
      getTabUrl: async () => 'https://x.com/i/bookmarks',
      executeItemUnbookmark: async () => ({ kind: 'Succeeded' }),
    });

    const popupRes = (await router.handleInternalMessage(
      { type: 'POPUP_GET_STATE' },
      POPUP_SENDER,
    )) as { ok: true; state: ExtensionSessionState };
    const originalToken = popupRes.state.pairingToken;
    expect(originalToken).toHaveLength(64);

    // Valid PING_STATUS reports connected + extensionVersion
    const validPing = await router.handleExternalMessage(
      { type: 'PING_STATUS', pairingToken: originalToken },
      VALID_EXT_SENDER,
    );
    expect(validPing.ok).toBe(true);
    if (validPing.ok) {
      expect(validPing.extensionVersion).toBe('1.0.0');
    }

    // Reject wrong origin & iframe
    expect(
      (
        await router.handleExternalMessage(
          { type: 'PING_STATUS', pairingToken: originalToken },
          { origin: 'https://evil.com', frameId: 0 },
        )
      ).ok,
    ).toBe(false);
    expect(
      (
        await router.handleExternalMessage(
          { type: 'PING_STATUS', pairingToken: originalToken },
          { origin: SPA_ORIGIN, frameId: 2 },
        )
      ).ok,
    ).toBe(false);

    // 5 consecutive bad token attempts force automatic rotation + port revocation
    const wrongToken = '0'.repeat(64);
    for (let i = 0; i < 4; i += 1) {
      const bad = await router.handleExternalMessage(
        { type: 'PING_STATUS', pairingToken: wrongToken },
        VALID_EXT_SENDER,
      );
      expect(bad.ok).toBe(false);
    }
    const fifth = await router.handleExternalMessage(
      { type: 'PING_STATUS', pairingToken: wrongToken },
      VALID_EXT_SENDER,
    );
    expect(fifth.ok).toBe(false);
    if (!fifth.ok) {
      expect(fifth.message).toContain('reset');
    }
    expect(disconnectSpy).toHaveBeenCalledTimes(1);

    // Manual rotation in popup also revokes all active ports
    await router.handleInternalMessage({ type: 'POPUP_ROTATE_TOKEN' }, POPUP_SENDER);
    expect(disconnectSpy).toHaveBeenCalledTimes(2);

    // Original token is now invalidated
    const staleTry = await router.handleExternalMessage(
      { type: 'PING_STATUS', pairingToken: originalToken },
      VALID_EXT_SENDER,
    );
    expect(staleTry.ok).toBe(false);
  });

  it('pre-checks account match before consuming proposal, blocks replay, and executes partial failure waves cleanly (FR-REM-004..006, SEC M-3)', async () => {
    const clock = 2_000_000;
    let activeTabAccount = { accountId: '999', username: 'wrong_acc', displayName: 'Wrong' };
    const storage = createMemorySessionStorage();
    const events: BridgeEvent[] = [];
    const proposalChangedSpy = vi.fn();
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
      extensionVersion: '1.0.0',
      popupUrlPrefix: POPUP_PREFIX,
      onPendingProposalChanged: proposalChangedSpy,
      now: () => clock,
      delay: async () => {},
      findXTab: async () => ({
        tabId: 10,
        available: true,
        onBookmarksPage: true,
        account: activeTabAccount,
      }),
      sendScrollStep: async () => true,
      getTabUrl: async () => 'https://x.com/i/bookmarks',
      executeItemUnbookmark: executeSpy,
    });
    router.subscribeEvents((e) => events.push(e));

    const { state } = (await router.handleInternalMessage(
      { type: 'POPUP_GET_STATE' },
      POPUP_SENDER,
    )) as { ok: true; state: ExtensionSessionState };
    const token = state.pairingToken;

    // Propose 6 items
    const prop = await router.handleExternalMessage(
      {
        type: 'PROPOSE_REMOVAL',
        pairingToken: token,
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
      VALID_EXT_SENDER,
    );
    expect(prop.ok).toBe(true);
    if (!prop.ok || !prop.requestId) return;
    expect(proposalChangedSpy).toHaveBeenCalledWith(6, prop.requestId);

    // Wrong X account tab -> rejects ACCOUNT_MISMATCH WITHOUT burning the proposal (SEC M-3)
    const wrongAccConfirm = (await router.handleInternalMessage(
      { type: 'POPUP_CONFIRM_PROPOSAL', requestId: prop.requestId },
      POPUP_SENDER,
    )) as { ok: boolean; code?: string };
    expect(wrongAccConfirm.ok).toBe(false);
    expect(wrongAccConfirm.code).toBe('ACCOUNT_MISMATCH');

    // Switch X tab to matching account 101 -> proposal succeeds and executes
    activeTabAccount = { accountId: '101', username: 'alice', displayName: 'Alice' };
    const confirmed = (await router.handleInternalMessage(
      { type: 'POPUP_CONFIRM_PROPOSAL', requestId: prop.requestId },
      POPUP_SENDER,
    )) as { ok: boolean };
    expect(confirmed.ok).toBe(true);
    expect(proposalChangedSpy).toHaveBeenLastCalledWith(0, null);

    // Replay of same requestId is rejected (TM-04)
    const replay = (await router.handleInternalMessage(
      { type: 'POPUP_CONFIRM_PROPOSAL', requestId: prop.requestId },
      POPUP_SENDER,
    )) as { ok: boolean; code?: string };
    expect(replay.ok).toBe(false);
    expect(replay.code).toBe('PROPOSAL_NOT_FOUND');

    await new Promise((r) => setTimeout(r, 20));
    const completeEvt = events.find((e) => e.type === 'REMOVAL_COMPLETE');
    expect(completeEvt).toBeDefined();
    if (completeEvt?.type === 'REMOVAL_COMPLETE') {
      expect(completeEvt.status).toBe('halted');
      expect(completeEvt.haltReason).toBe('CHALLENGE_DETECTED');
      expect(completeEvt.outcomes.filter((o) => o.status === 'Succeeded')).toHaveLength(3);
      expect(completeEvt.outcomes.filter((o) => o.status === 'Failed')).toHaveLength(2);
      expect(completeEvt.outcomes.filter((o) => o.status === 'Skipped')).toHaveLength(1);
    }
  });

  it('rejects expired 5-minute removal proposals (FR-REM-004)', async () => {
    let clock = 5_000_000;
    const storage = createMemorySessionStorage();
    const router = createServiceWorkerRouter({
      storage,
      extensionId: EXTENSION_ID,
      extensionVersion: '1.0.0',
      popupUrlPrefix: POPUP_PREFIX,
      now: () => clock,
      findXTab: async () => ({ tabId: 1, available: true, onBookmarksPage: true, account: null }),
      sendScrollStep: async () => true,
      getTabUrl: async () => 'https://x.com/i/bookmarks',
      executeItemUnbookmark: async () => ({ kind: 'Succeeded' }),
    });

    const { state } = (await router.handleInternalMessage(
      { type: 'POPUP_GET_STATE' },
      POPUP_SENDER,
    )) as { ok: true; state: ExtensionSessionState };

    const prop = await router.handleExternalMessage(
      {
        type: 'PROPOSE_REMOVAL',
        pairingToken: state.pairingToken,
        accountId: '101',
        items: [{ tweetId: '19001', username: 'alice', previewText: 'Hello' }],
      },
      VALID_EXT_SENDER,
    );
    expect(prop.ok).toBe(true);
    if (!prop.ok || !prop.requestId) return;

    clock += PROPOSAL_TTL_MS + 1;
    const confirmExpired = (await router.handleInternalMessage(
      { type: 'POPUP_CONFIRM_PROPOSAL', requestId: prop.requestId },
      POPUP_SENDER,
    )) as { ok: boolean; code?: string };
    expect(confirmExpired.ok).toBe(false);
    expect(['PROPOSAL_EXPIRED', 'PROPOSAL_NOT_FOUND']).toContain(confirmExpired.code);
  });

  it('halts capture with 0 retries on 429, 401/403, account mismatch; handles Quick Sync 20-overlap cutoff, Stop/Cancel, and looping cursor ceiling (FR-CAP-002..009)', async () => {
    const storage = createMemorySessionStorage();
    const events: BridgeEvent[] = [];
    const reloadSpy = vi.fn(async () => {});
    const router = createServiceWorkerRouter({
      storage,
      extensionId: EXTENSION_ID,
      extensionVersion: '1.0.0',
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

    const { state } = (await router.handleInternalMessage(
      { type: 'POPUP_GET_STATE' },
      POPUP_SENDER,
    )) as { ok: true; state: ExtensionSessionState };

    const relaySender = { id: EXTENSION_ID, tab: { id: 10, url: 'https://x.com/i/bookmarks' } };

    // 1. HTTP 429 -> immediate RATE_LIMIT_429 halt
    await router.handleExternalMessage(
      { type: 'START_CAPTURE', pairingToken: state.pairingToken, mode: 'refetch_all', expectedAccountId: '101' },
      VALID_EXT_SENDER,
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

    // 2. HTTP 401 -> immediate AUTH_EXPIRED halt (even with account: null fail-closed relay)
    events.length = 0;
    await router.handleExternalMessage(
      { type: 'START_CAPTURE', pairingToken: state.pairingToken, mode: 'refetch_all', expectedAccountId: '101' },
      VALID_EXT_SENDER,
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

    // 3. Quick Sync stops cleanly once 20 consecutive known IDs overlap (FR-CAP-003)
    events.length = 0;
    const known20 = Array.from({ length: 20 }, (_, i) => String(5000 + i));
    await router.handleExternalMessage(
      {
        type: 'START_CAPTURE',
        pairingToken: state.pairingToken,
        mode: 'quick_sync',
        expectedAccountId: '101',
        knownTweetIds: known20,
      },
      VALID_EXT_SENDER,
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

    // 4. Stop/Cancel interrupts active capture immediately (FR-CAP-004)
    events.length = 0;
    const stopStart = await router.handleExternalMessage(
      { type: 'START_CAPTURE', pairingToken: state.pairingToken, mode: 'refetch_all', expectedAccountId: '101' },
      VALID_EXT_SENDER,
    );
    expect(stopStart.ok).toBe(true);
    if (stopStart.ok && stopStart.jobId) {
      await router.handleExternalMessage(
        { type: 'STOP_JOB', pairingToken: state.pairingToken, jobId: stopStart.jobId },
        VALID_EXT_SENDER,
      );
    }
    expect(
      events.some((e) => e.type === 'CAPTURE_STATE' && e.status === 'interrupted' && e.reason === 'USER_STOPPED'),
    ).toBe(true);

    // 5. Looping cursor -> completed with suspectedCeiling=true (FR-CAP-008) — also verified from /i/history route (DEC-031)
    events.length = 0;
    const historySender = { id: EXTENSION_ID, tab: { id: 10, url: 'https://x.com/i/history' } };
    const messagesSender = { id: EXTENSION_ID, tab: { id: 10, url: 'https://x.com/messages' } };
    await router.handleExternalMessage(
      { type: 'START_CAPTURE', pairingToken: state.pairingToken, mode: 'refetch_all', expectedAccountId: '101' },
      VALID_EXT_SENDER,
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
});
