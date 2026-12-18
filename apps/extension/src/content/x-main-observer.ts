/**
 * Strictly passive, read-only MAIN-world observer injected ONLY on https://x.com/i/bookmarks*
 * and https://x.com/i/history* (IF-003, DEC-031, ADR-0004, TM-03):
 * - Never modifies requests, never reads document.cookie/auth_token, never forges anti-bot headers.
 * - Registers ZERO inbound message listeners (strictly one-way MAIN -> ISOLATED).
 */
import {
  extractRelayPage1BookmarksPayload,
  extractRelayViewer,
  type RelayRecordSourceMap,
} from './relay-store-extractor.ts';
import { extractSsrBookmarksPayload } from './ssr-bookmarks-extractor.ts';

const BOOKMARKS_GRAPHQL_PATTERN = /\/graphql\/[^/]+\/[A-Za-z0-9_]*Bookmark[A-Za-z0-9_]*(\?|$)/i;
const IGNORED_BOOKMARK_OPS_PATTERN =
  /\/graphql\/[^/]+\/[A-Za-z0-9_]*(?:FoldersSlice|CreateBookmark|DeleteBookmark|EditBookmark|RemoveBookmark|BookmarkToFolder)[A-Za-z0-9_]*(\?|$)/i;
const ANY_GRAPHQL_PATTERN = /\/graphql(?:\/|$|\?)/i;
const MULTI_ACCOUNT_PATTERN = /\/1\.1\/account\/multi\/list\.json(\?|$)/i;
const CHANNEL_TAG = 'XBM_OBS_V1';

function isBookmarksTimelineUrl(url: string): boolean {
  return BOOKMARKS_GRAPHQL_PATTERN.test(url) && !IGNORED_BOOKMARK_OPS_PATTERN.test(url);
}

function isCandidateBookmarkGraphqlUrl(url: string): boolean {
  return ANY_GRAPHQL_PATTERN.test(url) && !IGNORED_BOOKMARK_OPS_PATTERN.test(url);
}

function bodyContainsBookmarkTimeline(bodyText: string): boolean {
  return (
    bodyText.includes('"bookmark_timeline_v2"') || bodyText.includes('"bookmark_timeline"')
  );
}

interface ViewerSnapshot {
  accountId: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
}

let cachedViewer: ViewerSnapshot | null = null;
let ssrBookmarksPublished = false;

function isNumericId(val: unknown): val is string {
  return typeof val === 'string' && /^[0-9]{1,20}$/.test(val);
}

function extractViewerFromState(rawState: unknown): ViewerSnapshot | null {
  try {
    if (!rawState || typeof rawState !== 'object') return null;
    const state = rawState as {
      session?: { user_id?: unknown; userId?: unknown };
      entities?: {
        users?: {
          entities?: Record<
            string,
            {
              id_str?: unknown;
              screen_name?: unknown;
              name?: unknown;
              profile_image_url_https?: unknown;
            }
          >;
        };
      };
    };
    const userId = isNumericId(state.session?.user_id)
      ? state.session.user_id
      : isNumericId(state.session?.userId)
        ? state.session.userId
        : null;
    if (!userId) return null;
    const entity = state.entities?.users?.entities?.[userId];
    const username = typeof entity?.screen_name === 'string' ? entity.screen_name : '';
    const displayName = typeof entity?.name === 'string' ? entity.name : username;
    const avatarUrl =
      typeof entity?.profile_image_url_https === 'string'
        ? entity.profile_image_url_https
        : undefined;
    return {
      accountId: userId,
      username,
      displayName,
      ...(avatarUrl ? { avatarUrl } : {}),
    };
  } catch {
    return null;
  }
}

function findUserObjectInProps(obj: unknown, depth = 0): ViewerSnapshot | null {
  if (depth > 4 || !obj || typeof obj !== 'object') return null;
  const rec = obj as Record<string, unknown>;
  const id = isNumericId(rec['id_str'])
    ? rec['id_str']
    : isNumericId(rec['rest_id'])
      ? rec['rest_id']
      : null;
  const screenName = typeof rec['screen_name'] === 'string' ? rec['screen_name'] : null;
  if (id && screenName) {
    const name = typeof rec['name'] === 'string' ? rec['name'] : screenName;
    const avatarUrl =
      typeof rec['profile_image_url_https'] === 'string'
        ? rec['profile_image_url_https']
        : undefined;
    return {
      accountId: id,
      username: screenName,
      displayName: name,
      ...(avatarUrl ? { avatarUrl } : {}),
    };
  }
  for (const key of ['user', 'viewer', 'currentUser', 'account', 'activeUser']) {
    if (key in rec) {
      const found = findUserObjectInProps(rec[key], depth + 1);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Passively reads the non-sensitive public viewer profile (numeric user_id, @handle, display name)
 * from X's mounted React/Redux tree on PWA-cached pages where window.__INITIAL_STATE__ is absent.
 * Never reads cookies, tokens, or credentials.
 */
function readPublicViewerFromReactTree(): ViewerSnapshot | null {
  const tryExtractStore = (node: {
    memoizedProps?: { store?: { getState?: () => unknown }; value?: { store?: { getState?: () => unknown } } };
    stateNode?: { store?: { getState?: () => unknown } };
  }): ViewerSnapshot | null => {
    const stores = [
      node.memoizedProps?.store,
      node.memoizedProps?.value?.store,
      node.stateNode?.store,
    ];
    for (const store of stores) {
      if (store && typeof store.getState === 'function') {
        const fromStore = extractViewerFromState(store.getState());
        if (fromStore) return fromStore;
      }
    }
    return null;
  };

  try {
    const rootEl = document.getElementById('react-root');
    if (rootEl) {
      const fiberKey = Object.keys(rootEl).find(
        (k) => k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$'),
      );
      if (fiberKey) {
        let node = (rootEl as unknown as Record<string, unknown>)[fiberKey] as
          | {
              memoizedProps?: {
                store?: { getState?: () => unknown };
                value?: { store?: { getState?: () => unknown } };
              };
              stateNode?: { store?: { getState?: () => unknown } };
              child?: unknown;
              sibling?: unknown;
            }
          | null
          | undefined;
        const queue: Array<typeof node> = node ? [node] : [];
        let visited = 0;
        while (queue.length > 0 && visited < 250) {
          visited += 1;
          node = queue.shift();
          if (!node || typeof node !== 'object') continue;
          const fromStore = tryExtractStore(node);
          if (fromStore) return fromStore;
          if (node.child) queue.push(node.child as typeof node);
          if (node.sibling && queue.length < 250) queue.push(node.sibling as typeof node);
        }
      }
    }

    const upwardAnchors = [
      document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]'),
      document.querySelector('[data-testid="primaryColumn"]'),
      document.querySelector('main'),
    ];
    for (const anchor of upwardAnchors) {
      if (!anchor) continue;
      const fiberKey = Object.keys(anchor).find((k) => k.startsWith('__reactFiber$'));
      if (!fiberKey) continue;
      let cur = (anchor as unknown as Record<string, unknown>)[fiberKey] as
        | {
            memoizedProps?: {
              store?: { getState?: () => unknown };
              value?: { store?: { getState?: () => unknown } };
            };
            stateNode?: { store?: { getState?: () => unknown } };
            return?: unknown;
          }
        | null
        | undefined;
      for (let i = 0; i < 80 && cur; i += 1) {
        const fromStore = tryExtractStore(cur);
        if (fromStore) return fromStore;
        if (i < 25) {
          const found = findUserObjectInProps(cur.memoizedProps);
          if (found) return found;
        }
        cur = cur.return as typeof cur;
      }
    }
  } catch {
    // Ignore DOM/React traversal errors cleanly
  }
  return null;
}

function extractViewerFromGraphqlBody(bodyText: string): ViewerSnapshot | null {
  try {
    if (
      !bodyText.includes('"viewer"') &&
      !bodyText.includes('"viewer_v2"') &&
      !bodyText.includes('"user_results"')
    ) {
      return null;
    }
    type ViewerHolder = {
      user_results?: {
        result?: {
          rest_id?: unknown;
          avatar?: { image_url?: unknown };
          core?: { screen_name?: unknown; name?: unknown; profile_image_url_https?: unknown };
          legacy?: { screen_name?: unknown; name?: unknown; profile_image_url_https?: unknown };
        };
      };
    };
    const parsed = JSON.parse(bodyText) as {
      data?: {
        viewer?: ViewerHolder;
        viewer_v2?: ViewerHolder;
      };
    };
    const res =
      parsed?.data?.viewer?.user_results?.result ??
      parsed?.data?.viewer_v2?.user_results?.result;
    const userId = res?.rest_id;
    if (!isNumericId(userId)) {
      return null;
    }
    const username =
      (typeof res?.core?.screen_name === 'string' ? res.core.screen_name : null) ??
      (typeof res?.legacy?.screen_name === 'string' ? res.legacy.screen_name : '') ??
      '';
    const displayName =
      (typeof res?.core?.name === 'string' ? res.core.name : null) ??
      (typeof res?.legacy?.name === 'string' ? res.legacy.name : username) ??
      username;
    const avatarUrl =
      (typeof res?.avatar?.image_url === 'string' ? res.avatar.image_url : null) ??
      (typeof res?.legacy?.profile_image_url_https === 'string'
        ? res.legacy.profile_image_url_https
        : null) ??
      (typeof res?.core?.profile_image_url_https === 'string'
        ? res.core.profile_image_url_https
        : undefined);
    return {
      accountId: userId,
      username,
      displayName,
      ...(avatarUrl ? { avatarUrl } : {}),
    };
  } catch {
    return null;
  }
}

function extractViewerFromMultiListBody(bodyText: string): ViewerSnapshot | null {
  try {
    const parsed = JSON.parse(bodyText) as {
      users?: Array<{
        user_id?: unknown;
        screen_name?: unknown;
        name?: unknown;
        avatar_image_url?: unknown;
      }>;
    };
    const first = Array.isArray(parsed?.users) ? parsed.users[0] : null;
    if (!first || !isNumericId(first.user_id)) return null;
    const username = typeof first.screen_name === 'string' ? first.screen_name : '';
    const displayName = typeof first.name === 'string' ? first.name : username;
    const avatarUrl =
      typeof first.avatar_image_url === 'string' ? first.avatar_image_url : undefined;
    return {
      accountId: first.user_id,
      username,
      displayName,
      ...(avatarUrl ? { avatarUrl } : {}),
    };
  } catch {
    return null;
  }
}

function mergeViewerSnapshot(
  existing: ViewerSnapshot | null,
  incoming: ViewerSnapshot,
): ViewerSnapshot {
  if (!existing || existing.accountId !== incoming.accountId) {
    return incoming;
  }
  const username = incoming.username || existing.username;
  const displayName = incoming.displayName || existing.displayName || username;
  const avatarUrl = incoming.avatarUrl ?? existing.avatarUrl;
  return {
    accountId: incoming.accountId,
    username,
    displayName,
    ...(avatarUrl ? { avatarUrl } : {}),
  };
}

function updateAndPublishViewer(viewer: ViewerSnapshot | null): void {
  if (!viewer) return;
  cachedViewer = mergeViewerSnapshot(cachedViewer, viewer);
  window.postMessage(
    {
      __xbmChannel: CHANNEL_TAG,
      kind: 'VIEWER_INFO',
      viewer: cachedViewer,
    },
    'https://x.com',
  );
}

function readRelayRecordSourceFromDom(): RelayRecordSourceMap | null {
  try {
    const anchors = [
      document.querySelector('article'),
      document.querySelector('[data-testid="primaryColumn"]'),
      document.querySelector('main'),
      document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]'),
      document.getElementById('react-root'),
      document.body?.firstElementChild ?? null,
    ];
    for (const anchor of anchors) {
      if (!anchor) continue;
      const fiberKey = Object.keys(anchor).find(
        (k) => k.startsWith('__reactFiber$') || k.startsWith('__reactContainer$'),
      );
      if (!fiberKey) continue;
      let cur = (anchor as unknown as Record<string, unknown>)[fiberKey] as
        | {
            memoizedProps?: Record<string, unknown>;
            memoizedState?: { memoizedState?: unknown; next?: unknown } | null;
            return?: unknown;
          }
        | null
        | undefined;

      for (let i = 0; i < 150 && cur; i += 1) {
        const p = cur.memoizedProps;
        const pVal = p?.['value'] as Record<string, unknown> | undefined;
        const candidates: unknown[] = [
          pVal,
          pVal?.['environment'],
          p?.['environment'],
          p?.['relayEnvironment'],
        ];
        let st = cur.memoizedState;
        for (let j = 0; j < 6 && st; j += 1) {
          const ms = st.memoizedState as Record<string, unknown> | undefined;
          candidates.push(ms, ms?.['environment'], ms?.['current']);
          st = st.next as typeof st;
        }
        for (const cand of candidates) {
          const env = cand as
            | {
                getStore?: () => {
                  getSource?: () => { toJSON?: () => unknown };
                };
              }
            | null
            | undefined;
          if (env && typeof env.getStore === 'function') {
            const json = env.getStore()?.getSource?.()?.toJSON?.();
            if (json && typeof json === 'object' && !Array.isArray(json)) {
              return json as RelayRecordSourceMap;
            }
          }
        }
        cur = cur.return as typeof cur;
      }
    }
  } catch {
    // Ignore DOM/React fiber traversal errors cleanly
  }
  return null;
}

function readPublicViewer(): ViewerSnapshot | null {
  if (cachedViewer && cachedViewer.username.length > 0) return cachedViewer;
  const fromGlobal = extractViewerFromState(
    (window as unknown as { __INITIAL_STATE__?: unknown }).__INITIAL_STATE__,
  );
  if (fromGlobal) {
    cachedViewer = mergeViewerSnapshot(cachedViewer, fromGlobal);
    if (cachedViewer.username.length > 0) return cachedViewer;
  }
  const fromReact = readPublicViewerFromReactTree();
  if (fromReact) {
    cachedViewer = mergeViewerSnapshot(cachedViewer, fromReact);
    if (cachedViewer.username.length > 0) return cachedViewer;
  }
  const relaySource = readRelayRecordSourceFromDom();
  if (relaySource) {
    const fromRelay = extractRelayViewer(relaySource);
    if (fromRelay) {
      cachedViewer = mergeViewerSnapshot(cachedViewer, fromRelay);
      return cachedViewer;
    }
  }
  return cachedViewer;
}

/**
 * Passively extracts Page 1 hydrated `bookmark_timeline_v2` / `bookmark_timeline` data
 * from X's live Relay RecordSource (where x-web caches/hydrates Page 1 with `cursor: null`),
 * Next.js Flight stream, or HTML `<script>` tags. Zero extra network requests or credentials.
 */
function tryPublishSsrBookmarksFromScripts(): boolean {
  if (ssrBookmarksPublished) return true;
  try {
    // 1. Live Relay RecordSource on x-web (/i/history & /i/bookmarks)
    const relaySource = readRelayRecordSourceFromDom();
    if (relaySource) {
      if (!cachedViewer) {
        const relayViewer = extractRelayViewer(relaySource);
        if (relayViewer) {
          updateAndPublishViewer(relayViewer);
        }
      }
      const relayPayload = extractRelayPage1BookmarksPayload(relaySource);
      if (relayPayload) {
        ssrBookmarksPublished = true;
        publishBookmarksResponse(200, relayPayload);
        return true;
      }
    }

    // 2. SSR <script> / __next_f / __INITIAL_STATE__ fallback
    const winObj = window as unknown as {
      __next_f?: unknown;
      __INITIAL_STATE__?: unknown;
    };
    const scriptTexts: string[] = [];
    for (const script of Array.from(document.scripts)) {
      const text = script.textContent;
      if (text && text.length >= 40) {
        scriptTexts.push(text);
      }
    }
    const payload = extractSsrBookmarksPayload({
      scriptTexts,
      nextFlight: winObj.__next_f,
      initialState: winObj.__INITIAL_STATE__,
    });
    if (payload) {
      ssrBookmarksPublished = true;
      publishBookmarksResponse(200, payload);
      return true;
    }
  } catch {
    // ignore DOM scan errors cleanly
  }
  return false;
}

// Install passive property trap at document_start so we observe __INITIAL_STATE__ even if X clears it
try {
  const winObj = window as unknown as Record<string, unknown>;
  let currentInitialState: unknown = winObj['__INITIAL_STATE__'];
  if (currentInitialState) {
    updateAndPublishViewer(extractViewerFromState(currentInitialState));
  }
  const desc = Object.getOwnPropertyDescriptor(window, '__INITIAL_STATE__');
  if (!desc || desc.configurable) {
    Object.defineProperty(window, '__INITIAL_STATE__', {
      configurable: true,
      enumerable: true,
      get() {
        return currentInitialState;
      },
      set(val: unknown) {
        currentInitialState = val;
        updateAndPublishViewer(extractViewerFromState(val));
      },
    });
  }
} catch {
  // Ignore if non-configurable; fall back to React/Redux tree & passive GraphQL observation
}

function publishBookmarksResponse(status: number, bodyText: string): void {
  if (
    status === 200 &&
    (bodyContainsBookmarkTimeline(bodyText) || bodyText.includes('"instructions"'))
  ) {
    // Once a real timeline page has been observed, suppress subsequent SSR/Relay Page 1 re-emission
    ssrBookmarksPublished = true;
    stopScriptObserverIfDone();
  }
  const maybeViewer = extractViewerFromGraphqlBody(bodyText);
  if (maybeViewer) {
    cachedViewer = mergeViewerSnapshot(cachedViewer, maybeViewer);
  }
  const viewer = readPublicViewer();
  if (viewer) {
    updateAndPublishViewer(viewer);
  } else {
    // Restart passive hydration checks so viewer info is published as soon as React/Relay finishes mounting
    viewerCheckAttempts = Math.min(viewerCheckAttempts, 15);
    scheduleHydrationChecks();
  }
  window.postMessage(
    {
      __xbmChannel: CHANNEL_TAG,
      kind: 'BOOKMARKS_HTTP',
      status,
      bodyText,
      viewer,
    },
    'https://x.com',
  );
}

let viewerCheckAttempts = 0;
let hydrationTimer: ReturnType<typeof setTimeout> | null = null;
let lastScrollHydrationAt = 0;
let scriptObserver: MutationObserver | null = null;

function stopScriptObserverIfDone(): void {
  if (ssrBookmarksPublished && scriptObserver) {
    scriptObserver.disconnect();
    scriptObserver = null;
  }
}

function scheduleHydrationChecks(): void {
  if (hydrationTimer !== null) {
    clearTimeout(hydrationTimer);
    hydrationTimer = null;
  }
  const v = readPublicViewer();
  if (v) {
    updateAndPublishViewer(v);
  }
  tryPublishSsrBookmarksFromScripts();
  stopScriptObserverIfDone();
  viewerCheckAttempts += 1;
  const needsViewer = !cachedViewer || cachedViewer.username.length === 0;
  if ((needsViewer || !ssrBookmarksPublished) && viewerCheckAttempts <= 30) {
    hydrationTimer = setTimeout(scheduleHydrationChecks, 500);
  }
}

try {
  if (typeof MutationObserver === 'function' && document.documentElement) {
    scriptObserver = new MutationObserver((mutations) => {
      if (ssrBookmarksPublished && cachedViewer && cachedViewer.username.length > 0) {
        stopScriptObserverIfDone();
        return;
      }
      for (const m of mutations) {
        for (const node of Array.from(m.addedNodes)) {
          if (
            node.nodeName === 'SCRIPT' ||
            node.nodeName === 'ARTICLE' ||
            (node instanceof Element && node.querySelector('article') !== null)
          ) {
            const v = readPublicViewer();
            if (v) {
              updateAndPublishViewer(v);
            }
            tryPublishSsrBookmarksFromScripts();
            stopScriptObserverIfDone();
            return;
          }
        }
      }
    });
    scriptObserver.observe(document.documentElement, { childList: true, subtree: true });
  }
} catch {
  // Ignore observer setup errors cleanly
}

document.addEventListener(
  'DOMContentLoaded',
  () => {
    scheduleHydrationChecks();
  },
  { once: true },
);
window.addEventListener(
  'load',
  () => {
    scheduleHydrationChecks();
  },
  { once: true },
);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (!cachedViewer || cachedViewer.username.length === 0 || !ssrBookmarksPublished) {
      viewerCheckAttempts = Math.min(viewerCheckAttempts, 20);
      scheduleHydrationChecks();
    } else {
      updateAndPublishViewer(cachedViewer);
    }
  }
});
window.addEventListener(
  'scroll',
  () => {
    if (cachedViewer && cachedViewer.username.length > 0 && ssrBookmarksPublished) return;
    const nowMs = Date.now();
    if (nowMs - lastScrollHydrationAt < 750) return;
    lastScrollHydrationAt = nowMs;
    const v = readPublicViewer();
    if (v) {
      updateAndPublishViewer(v);
    }
    tryPublishSsrBookmarksFromScripts();
    stopScriptObserverIfDone();
  },
  { passive: true },
);
setTimeout(scheduleHydrationChecks, 400);

const originalFetch = window.fetch.bind(window);
window.fetch = async function observedFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const response = await originalFetch(input, init);
  try {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (isBookmarksTimelineUrl(url)) {
      const cloned = response.clone();
      void cloned.text().then((bodyText) => {
        publishBookmarksResponse(cloned.status, bodyText);
      });
    } else if (isCandidateBookmarkGraphqlUrl(url)) {
      const cloned = response.clone();
      void cloned.text().then((bodyText) => {
        if (!cachedViewer) {
          updateAndPublishViewer(extractViewerFromGraphqlBody(bodyText));
        }
        if (bodyContainsBookmarkTimeline(bodyText)) {
          publishBookmarksResponse(cloned.status, bodyText);
        }
      });
    } else if (!cachedViewer && MULTI_ACCOUNT_PATTERN.test(url)) {
      const cloned = response.clone();
      void cloned.text().then((bodyText) => {
        updateAndPublishViewer(extractViewerFromMultiListBody(bodyText));
      });
    }
  } catch {
    // Passive observer never disrupts native X app behavior
  }
  return response;
};

const originalOpen = XMLHttpRequest.prototype.open;
const originalSend = XMLHttpRequest.prototype.send;

XMLHttpRequest.prototype.open = function observedOpen(
  this: XMLHttpRequest & { __xbmUrl?: string },
  method: string,
  url: string | URL,
  async?: boolean,
  username?: string | null,
  password?: string | null,
) {
  this.__xbmUrl = typeof url === 'string' ? url : url.href;
  return originalOpen.call(this, method, url, async ?? true, username ?? null, password ?? null);
};

XMLHttpRequest.prototype.send = function observedSend(
  this: XMLHttpRequest & { __xbmUrl?: string },
  body?: Document | XMLHttpRequestBodyInit | null,
) {
  const url = this.__xbmUrl;
  if (typeof url === 'string' && isBookmarksTimelineUrl(url)) {
    this.addEventListener('load', () => {
      try {
        if (typeof this.responseText === 'string') {
          publishBookmarksResponse(this.status, this.responseText);
        }
      } catch {
        // Ignore read failures cleanly
      }
    });
  } else if (typeof url === 'string' && isCandidateBookmarkGraphqlUrl(url)) {
    this.addEventListener('load', () => {
      try {
        if (typeof this.responseText === 'string') {
          if (!cachedViewer) {
            updateAndPublishViewer(extractViewerFromGraphqlBody(this.responseText));
          }
          if (bodyContainsBookmarkTimeline(this.responseText)) {
            publishBookmarksResponse(this.status, this.responseText);
          }
        }
      } catch {
        // Ignore read failures cleanly
      }
    });
  } else if (typeof url === 'string' && !cachedViewer && MULTI_ACCOUNT_PATTERN.test(url)) {
    this.addEventListener('load', () => {
      try {
        if (typeof this.responseText === 'string') {
          updateAndPublishViewer(extractViewerFromMultiListBody(this.responseText));
        }
      } catch {
        // Ignore read failures cleanly
      }
    });
  }
  return originalSend.call(this, body);
};
