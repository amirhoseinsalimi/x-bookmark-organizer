import {
  isValidAccountId,
  normalizeXBookmarksPayload,
  sanitizeXMediaUrl,
  stripDeceptiveUnicode,
  type AccountSummary,
} from '@xbm/shared';

const extRuntime = ((globalThis as unknown as { browser?: typeof chrome }).browser ?? chrome).runtime;

const CHANNEL_TAG = 'XBM_OBS_V1';
const MAX_RELAY_BODY_CHARS = 5 * 1024 * 1024; // 5 MB DoS cap before JSON.parse (SEC M-4)

let verifiedViewer: AccountSummary | null = null;
const pendingBookmarksPayloads: Array<{ httpStatus: number; bodyText: string }> = [];
let pendingViewerTimer: ReturnType<typeof setTimeout> | null = null;

function validateViewerPayload(raw: unknown): AccountSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const accountId = typeof obj['accountId'] === 'string' ? obj['accountId'] : '';
  if (!isValidAccountId(accountId)) return null;
  const username =
    typeof obj['username'] === 'string'
      ? stripDeceptiveUnicode(obj['username']).trim().replace(/^@+/, '').slice(0, 50)
      : '';
  const displayName =
    typeof obj['displayName'] === 'string'
      ? stripDeceptiveUnicode(obj['displayName']).trim().slice(0, 200)
      : username || accountId;
  const avatarUrl =
    typeof obj['avatarUrl'] === 'string' ? sanitizeXMediaUrl(obj['avatarUrl']) : null;
  return {
    accountId,
    username,
    displayName,
    ...(avatarUrl ? { avatarUrl } : {}),
  };
}

function relayNormalizedPage(viewer: AccountSummary, httpStatus: number, bodyText: string): void {
  let parsedJson: unknown = null;
  if (bodyText.length > 0 && bodyText.length <= MAX_RELAY_BODY_CHARS) {
    try {
      parsedJson = JSON.parse(bodyText);
    } catch {
      parsedJson = null;
    }
  }

  const normalized = normalizeXBookmarksPayload(parsedJson, {
    accountId: viewer.accountId,
    capturedAt: new Date().toISOString(),
  });

  // Ignore auxiliary non-timeline Bookmark metadata responses (e.g. folder slices) so they never prematurely end capture
  if (
    httpStatus === 200 &&
    normalized.bookmarks.length === 0 &&
    normalized.bottomCursor === null &&
    normalized.graphqlError === null &&
    normalized.driftDiagnostics.some((d) => d.code === 'MISSING_INSTRUCTIONS')
  ) {
    return;
  }

  void extRuntime
    .sendMessage({
      type: 'CONTENT_CAPTURED_PAGE',
      account: viewer,
      bookmarks: normalized.bookmarks,
      bottomCursor: normalized.bottomCursor,
      driftDiagnostics: normalized.driftDiagnostics,
      httpStatus,
      graphqlErrorKind: normalized.graphqlError?.kind ?? null,
    })
    .catch(() => {
      // Ignore closed channel during reload cleanly
    });
}

function flushPendingPayloads(): void {
  if (pendingViewerTimer !== null) {
    clearTimeout(pendingViewerTimer);
    pendingViewerTimer = null;
  }
  const queued = pendingBookmarksPayloads.splice(0);
  if (queued.length === 0) return;

  if (!verifiedViewer) {
    // Fail closed when viewer accountId still cannot be verified after brief wait (SEC M-3)
    const first = queued[0]!;
    void extRuntime
      .sendMessage({
        type: 'CONTENT_CAPTURED_PAGE',
        account: null,
        bookmarks: [],
        bottomCursor: null,
        driftDiagnostics: [],
        httpStatus: first.httpStatus === 200 ? 401 : first.httpStatus,
        graphqlErrorKind: 'AUTH_EXPIRED',
      })
      .catch(() => {
        // Ignore closed channel cleanly
      });
    return;
  }

  for (const item of queued) {
    relayNormalizedPage(verifiedViewer, item.httpStatus, item.bodyText);
  }
}

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window || event.origin !== 'https://x.com') {
    return;
  }
  const data = event.data as
    | {
        __xbmChannel?: unknown;
        kind?: unknown;
        status?: unknown;
        bodyText?: unknown;
        viewer?: unknown;
      }
    | null
    | undefined;
  if (!data || data.__xbmChannel !== CHANNEL_TAG) {
    return;
  }

  const incomingViewer = validateViewerPayload(data.viewer);
  if (incomingViewer) {
    if (verifiedViewer && verifiedViewer.accountId === incomingViewer.accountId) {
      const username = incomingViewer.username || verifiedViewer.username;
      const displayName = incomingViewer.displayName || verifiedViewer.displayName || username;
      const avatarUrl = incomingViewer.avatarUrl ?? verifiedViewer.avatarUrl;
      verifiedViewer = {
        accountId: incomingViewer.accountId,
        username,
        displayName,
        ...(avatarUrl ? { avatarUrl } : {}),
      };
    } else {
      verifiedViewer = incomingViewer;
    }
    if (pendingBookmarksPayloads.length > 0) {
      flushPendingPayloads();
    }
  }

  if (data.kind === 'VIEWER_INFO') {
    return;
  }

  if (data.kind !== 'BOOKMARKS_HTTP') {
    return;
  }

  const httpStatus = typeof data.status === 'number' ? data.status : 0;
  const bodyText = typeof data.bodyText === 'string' ? data.bodyText : '';

  if (!verifiedViewer) {
    // Wait briefly (up to 8 s) in case Bookmarks GraphQL resolved before Viewer/Relay/Redux hydrated
    if (pendingBookmarksPayloads.length < 5) {
      pendingBookmarksPayloads.push({ httpStatus, bodyText });
    }
    if (pendingViewerTimer === null) {
      pendingViewerTimer = setTimeout(() => {
        flushPendingPayloads();
      }, 8000);
    }
    return;
  }

  relayNormalizedPage(verifiedViewer, httpStatus, bodyText);
});

extRuntime.onMessage.addListener((message, _sender, sendResponse) => {
  const msg = message as { type?: unknown } | null;
  if (msg?.type === 'XBM_SCROLL_STEP') {
    const getDocHeight = () =>
      Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0);
    const beforeDocHeight = getDocHeight();
    const alreadyAtBottom = window.scrollY + window.innerHeight >= beforeDocHeight - 250;

    if (alreadyAtBottom && window.scrollY > 200) {
      // Nudge up slightly then return to bottom so X's virtualized IntersectionObserver re-triggers next page
      window.scrollBy({ top: -220, behavior: 'instant' });
      window.dispatchEvent(new Event('scroll'));
      setTimeout(() => {
        const latestDocHeight = getDocHeight();
        window.scrollTo({ top: latestDocHeight, behavior: 'instant' });
        window.dispatchEvent(new Event('scroll'));
        const afterBottom = window.scrollY + window.innerHeight >= getDocHeight() - 250;
        sendResponse({ ok: true, atBottom: afterBottom });
      }, 120);
      return true;
    }

    // Advance ~1.8x viewport (1400..3200 px) per 1.5..3.0 s step so X's virtualized list mounts bottom sentinels cleanly
    const stepPx = Math.min(3200, Math.max(1400, Math.round(window.innerHeight * 1.8)));
    window.scrollBy({
      top: stepPx,
      behavior: 'instant',
    });
    window.dispatchEvent(new Event('scroll'));
    const scrollBottom = window.scrollY + window.innerHeight;
    const atBottom = scrollBottom >= getDocHeight() - 250;
    sendResponse({ ok: true, atBottom });
    return true;
  }
  if (msg?.type === 'XBM_GET_VIEWER_ACCOUNT') {
    sendResponse({ ok: true, account: verifiedViewer });
    return true;
  }
  return false;
});
