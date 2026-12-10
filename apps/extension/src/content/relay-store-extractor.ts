export type RelayRecordSourceMap = Record<string, unknown>;

export interface RelayViewerSnapshot {
  accountId: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
}

const SKIPPED_RELAY_FIELDS = new Set([
  'client_event_info',
  'feedback_info',
  'response_objects',
  'promoted_metadata',
  'birdwatch_pivot',
  'edit_control',
]);

function asRecord(val: unknown): Record<string, unknown> | null {
  return val !== null && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function isNumericId(val: unknown): val is string {
  return typeof val === 'string' && /^[0-9]{1,20}$/.test(val);
}

/**
 * Recursively denormalizes a Relay RecordSource value (`__ref` / `__refs`) into plain JSON
 * matching X's standard GraphQL payload structure, with per-branch cycle protection.
 */
export function denormalizeRelayValue(
  source: RelayRecordSourceMap,
  value: unknown,
  ancestors: ReadonlySet<string> = new Set(),
  depth = 0,
): unknown {
  if (depth > 20 || value === undefined || value === null) {
    return value;
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => denormalizeRelayValue(source, item, ancestors, depth + 1));
  }

  const obj = value as Record<string, unknown>;

  if (typeof obj['__ref'] === 'string') {
    const refId = obj['__ref'];
    if (ancestors.has(refId)) {
      return undefined;
    }
    const target = source[refId];
    if (target === undefined || target === null) {
      return null;
    }
    const nextAncestors = new Set(ancestors);
    nextAncestors.add(refId);
    return denormalizeRelayValue(source, target, nextAncestors, depth);
  }

  if (Array.isArray(obj['__refs'])) {
    const resolved: unknown[] = [];
    for (const refId of obj['__refs']) {
      if (typeof refId !== 'string') continue;
      if (ancestors.has(refId)) continue;
      const target = source[refId];
      if (target === undefined || target === null) continue;
      const nextAncestors = new Set(ancestors);
      nextAncestors.add(refId);
      const item = denormalizeRelayValue(source, target, nextAncestors, depth);
      if (item !== undefined) {
        resolved.push(item);
      }
    }
    return resolved;
  }

  const out: Record<string, unknown> = {};
  for (const [key, fieldVal] of Object.entries(obj)) {
    if (key.startsWith('__') && key !== '__typename') {
      continue;
    }
    const parenIdx = key.indexOf('(');
    const baseKey = parenIdx > 0 ? key.slice(0, parenIdx) : key;
    if (SKIPPED_RELAY_FIELDS.has(baseKey)) {
      continue;
    }
    const denorm = denormalizeRelayValue(source, fieldVal, ancestors, depth + 1);
    if (denorm === undefined) continue;
    out[key] = denorm;
    if (parenIdx > 0 && !(baseKey in out)) {
      out[baseKey] = denorm;
    }
  }
  return out;
}

function hasInstructionsArray(node: unknown, depth = 0): boolean {
  if (depth > 4) return false;
  const rec = asRecord(node);
  if (!rec) return false;
  if (Array.isArray(rec['instructions']) && rec['instructions'].length > 0) {
    return true;
  }
  for (const val of Object.values(rec)) {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      if (hasInstructionsArray(val, depth + 1)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Extracts Page 1 (`cursor: null`) of X's Relay BookmarkTimeline directly from Relay's in-memory
 * RecordSource snapshot so cached/hydrated Page 1 bookmarks are never missed.
 */
export function extractRelayPage1BookmarksPayload(source: RelayRecordSourceMap): string | null {
  const keys = Object.keys(source);

  // 1. Prefer the exact Page 1 TimelineTimeline record (BookmarkTimeline with "cursor":null)
  const page1TimelineKey = keys.find(
    (k) =>
      k.startsWith('urt:server:TimelineTimeline:') &&
      /BookmarkTimeline/i.test(k) &&
      /"cursor"\s*:\s*null/.test(k),
  );
  if (page1TimelineKey) {
    const denormTimeline = denormalizeRelayValue(
      source,
      { __ref: page1TimelineKey },
      new Set(),
      0,
    );
    if (hasInstructionsArray(denormTimeline)) {
      return JSON.stringify({
        data: {
          bookmark_timeline_v2: {
            timeline: denormTimeline,
          },
        },
      });
    }
  }

  // 2. Fallback: traverse client:root.bookmark_timeline_v2 (or bookmark_timeline)
  const rootRec = asRecord(source['client:root']);
  if (rootRec) {
    for (const key of Object.keys(rootRec)) {
      const baseKey = key.includes('(') ? key.slice(0, key.indexOf('(')) : key;
      if (baseKey !== 'bookmark_timeline_v2' && baseKey !== 'bookmark_timeline') {
        continue;
      }
      const denorm = denormalizeRelayValue(source, rootRec[key], new Set(['client:root']), 0);
      if (hasInstructionsArray(denorm)) {
        return JSON.stringify({
          data: {
            [baseKey]: denorm,
          },
        });
      }
    }
  }

  // 3. Last fallback: any TimelineTimeline BookmarkTimeline record in the store
  const anyTimelineKey = keys.find(
    (k) => k.startsWith('urt:server:TimelineTimeline:') && /BookmarkTimeline/i.test(k),
  );
  if (anyTimelineKey) {
    const denormTimeline = denormalizeRelayValue(
      source,
      { __ref: anyTimelineKey },
      new Set(),
      0,
    );
    if (hasInstructionsArray(denormTimeline)) {
      return JSON.stringify({
        data: {
          bookmark_timeline_v2: {
            timeline: denormTimeline,
          },
        },
      });
    }
  }

  return null;
}

/**
 * Passively reads the non-sensitive public viewer profile (accountId, @username, displayName, avatarUrl)
 * from Relay's in-memory `client:root.viewer` record. Never reads cookies or credentials.
 */
export function extractRelayViewer(source: RelayRecordSourceMap): RelayViewerSnapshot | null {
  const rootRec = asRecord(source['client:root']);
  if (!rootRec) return null;

  const viewerKey = Object.keys(rootRec).find((k) => k === 'viewer' || k.startsWith('viewer('));
  if (!viewerKey) return null;

  const viewer = asRecord(
    denormalizeRelayValue(source, rootRec[viewerKey], new Set(['client:root']), 0),
  );
  const userResults = asRecord(viewer?.['user_results']);
  const result = asRecord(userResults?.['result']);
  const userId = result?.['rest_id'];
  if (!isNumericId(userId)) return null;

  const core = asRecord(result?.['core']);
  const legacy = asRecord(result?.['legacy']);
  const avatar = asRecord(result?.['avatar']);

  const username =
    (typeof core?.['screen_name'] === 'string' ? core['screen_name'] : null) ??
    (typeof legacy?.['screen_name'] === 'string' ? legacy['screen_name'] : '') ??
    '';
  const displayName =
    (typeof core?.['name'] === 'string' ? core['name'] : null) ??
    (typeof legacy?.['name'] === 'string' ? legacy['name'] : username) ??
    username;
  const avatarUrl =
    (typeof avatar?.['image_url'] === 'string' ? avatar['image_url'] : null) ??
    (typeof legacy?.['profile_image_url_https'] === 'string'
      ? legacy['profile_image_url_https']
      : null) ??
    (typeof core?.['profile_image_url_https'] === 'string'
      ? core['profile_image_url_https']
      : undefined);

  return {
    accountId: userId,
    username,
    displayName,
    ...(avatarUrl ? { avatarUrl } : {}),
  };
}
