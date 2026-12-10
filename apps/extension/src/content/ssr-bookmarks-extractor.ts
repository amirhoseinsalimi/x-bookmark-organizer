const TIMELINE_KEYS = ['bookmark_timeline_v2', 'bookmark_timeline'] as const;
type TimelineKey = (typeof TIMELINE_KEYS)[number];

interface ExtractedTimeline {
  key: TimelineKey;
  value: Record<string, unknown>;
}

function isUnescapedQuoteAt(src: string, idx: number): boolean {
  let backslashes = 0;
  let i = idx - 1;
  while (i >= 0 && src[i] === '\\') {
    backslashes += 1;
    i -= 1;
  }
  return backslashes % 2 === 0;
}

function extractBalancedObjectFromOpenBrace(src: string, openBraceIdx: number): string | null {
  if (src[openBraceIdx] !== '{') return null;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = openBraceIdx; i < src.length; i += 1) {
    const ch = src[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return src.slice(openBraceIdx, i + 1);
      }
    }
  }
  return null;
}

function extractJsonValueAfterKey(src: string, keyEndIdx: number): string | null {
  let i = keyEndIdx;
  while (i < src.length && /\s/.test(src[i] ?? '')) {
    i += 1;
  }
  if (src[i] !== ':') return null;
  i += 1;
  while (i < src.length && /\s/.test(src[i] ?? '')) {
    i += 1;
  }
  if (src[i] !== '{') return null;
  return extractBalancedObjectFromOpenBrace(src, i);
}

function instructionHasContent(instr: unknown): boolean {
  if (!instr || typeof instr !== 'object' || Array.isArray(instr)) return false;
  const rec = instr as Record<string, unknown>;
  if (Array.isArray(rec['entries']) && rec['entries'].length > 0) return true;
  if (rec['entry'] && typeof rec['entry'] === 'object') return true;
  if (Array.isArray(rec['moduleItems']) && rec['moduleItems'].length > 0) return true;
  if (Array.isArray(rec['module_items']) && rec['module_items'].length > 0) return true;
  return false;
}

function hasTimelineInstructions(node: unknown, depth = 0): boolean {
  if (depth > 4 || !node || typeof node !== 'object' || Array.isArray(node)) {
    return false;
  }
  const rec = node as Record<string, unknown>;
  if (
    Array.isArray(rec['instructions']) &&
    rec['instructions'].some((instr) => instructionHasContent(instr))
  ) {
    return true;
  }
  for (const val of Object.values(rec)) {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      if (hasTimelineInstructions(val, depth + 1)) {
        return true;
      }
    }
  }
  return false;
}

function extractEnclosingJsDoubleQuotedString(src: string, anchorIdx: number): string | null {
  let start = -1;
  for (let i = anchorIdx; i >= 0; i -= 1) {
    if (src[i] === '"' && isUnescapedQuoteAt(src, i)) {
      start = i;
      break;
    }
  }
  if (start < 0) return null;

  let end = -1;
  for (let i = anchorIdx; i < src.length; i += 1) {
    if (src[i] === '"' && isUnescapedQuoteAt(src, i)) {
      end = i;
      break;
    }
  }
  if (end <= start) return null;

  try {
    const parsed = JSON.parse(src.slice(start, end + 1)) as unknown;
    return typeof parsed === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

function extractUnescapedTimeline(rawText: string): ExtractedTimeline | null {
  for (const key of TIMELINE_KEYS) {
    const token = `"${key}"`;
    let searchFrom = 0;
    while (searchFrom < rawText.length) {
      const idx = rawText.indexOf(token, searchFrom);
      if (idx < 0) break;
      searchFrom = idx + token.length;

      const valueJson = extractJsonValueAfterKey(rawText, searchFrom);
      if (!valueJson) continue;

      try {
        const parsed = JSON.parse(valueJson) as unknown;
        if (
          parsed &&
          typeof parsed === 'object' &&
          !Array.isArray(parsed) &&
          hasTimelineInstructions(parsed)
        ) {
          return { key, value: parsed as Record<string, unknown> };
        }
      } catch {
        // Continue scanning subsequent occurrences
      }
    }
  }
  return null;
}

export function extractBookmarkTimelineFromText(
  rawText: string,
  maxUnescapeDepth = 2,
): ExtractedTimeline | null {
  if (!rawText || rawText.length < 40) return null;

  const direct = extractUnescapedTimeline(rawText);
  if (direct) return direct;

  if (maxUnescapeDepth <= 0) return null;

  for (const key of TIMELINE_KEYS) {
    const escapedToken = `\\"${key}\\"`;
    let searchFrom = 0;
    while (searchFrom < rawText.length) {
      const idx = rawText.indexOf(escapedToken, searchFrom);
      if (idx < 0) break;
      searchFrom = idx + escapedToken.length;

      const unescaped = extractEnclosingJsDoubleQuotedString(rawText, idx);
      if (!unescaped) continue;

      const nested = extractBookmarkTimelineFromText(unescaped, maxUnescapeDepth - 1);
      if (nested) return nested;
    }
  }

  return null;
}

function findTimelineInObject(node: unknown, depth = 0): ExtractedTimeline | null {
  if (depth > 5 || !node || typeof node !== 'object' || Array.isArray(node)) {
    return null;
  }
  const rec = node as Record<string, unknown>;
  for (const key of TIMELINE_KEYS) {
    const candidate = rec[key];
    if (
      candidate &&
      typeof candidate === 'object' &&
      !Array.isArray(candidate) &&
      hasTimelineInstructions(candidate)
    ) {
      return { key, value: candidate as Record<string, unknown> };
    }
  }
  for (const val of Object.values(rec)) {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const found = findTimelineInObject(val, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function collectNextFlightChunks(nextFlight: unknown): string {
  if (!Array.isArray(nextFlight)) return '';
  const chunks: string[] = [];
  for (const entry of nextFlight) {
    if (typeof entry === 'string') {
      chunks.push(entry);
    } else if (Array.isArray(entry)) {
      for (const item of entry) {
        if (typeof item === 'string') {
          chunks.push(item);
        }
      }
    }
  }
  return chunks.join('');
}

const NEXT_F_PUSH_REGEX = /__next_f\.push\(\[\s*\d+\s*,\s*"/g;

function reconstructNextFlightFromScripts(scriptTexts: readonly string[]): string {
  const chunks: string[] = [];
  for (const text of scriptTexts) {
    if (!text.includes('__next_f.push')) continue;
    NEXT_F_PUSH_REGEX.lastIndex = 0;
    let match = NEXT_F_PUSH_REGEX.exec(text);
    while (match !== null) {
      const quoteStart = match.index + match[0].length - 1;
      let end = -1;
      for (let i = quoteStart + 1; i < text.length; i += 1) {
        if (text[i] === '"' && isUnescapedQuoteAt(text, i)) {
          end = i;
          break;
        }
      }
      if (end > quoteStart) {
        try {
          const decoded = JSON.parse(text.slice(quoteStart, end + 1)) as unknown;
          if (typeof decoded === 'string') {
            chunks.push(decoded);
          }
        } catch {
          // ignore malformed chunk
        }
        NEXT_F_PUSH_REGEX.lastIndex = end + 1;
      }
      match = NEXT_F_PUSH_REGEX.exec(text);
    }
  }
  return chunks.join('');
}

/**
 * Passively extracts Page 1 SSR-hydrated bookmark timeline payload from Next.js Flight chunks
 * (`window.__next_f`), `window.__INITIAL_STATE__`, or inline `<script>` tags — supporting
 * preceding sibling objects, escaped JS string literals, and multi-script chunk splitting.
 */
export function extractSsrBookmarksPayload(options: {
  scriptTexts: readonly string[];
  nextFlight?: unknown;
  initialState?: unknown;
}): string | null {
  // 1. Live in-memory Next.js RSC Flight array (already unescaped, handles split chunks)
  const flightText = collectNextFlightChunks(options.nextFlight);
  if (flightText.length > 0) {
    const fromFlight = extractBookmarkTimelineFromText(flightText);
    if (fromFlight) {
      return JSON.stringify({ data: { [fromFlight.key]: fromFlight.value } });
    }
  }

  // 2. Reconstructed __next_f.push(...) chunks across all <script> tags (handles drained arrays & split chunks)
  const reconstructedFlight = reconstructNextFlightFromScripts(options.scriptTexts);
  if (reconstructedFlight.length > 0) {
    const fromReconstructed = extractBookmarkTimelineFromText(reconstructedFlight);
    if (fromReconstructed) {
      return JSON.stringify({ data: { [fromReconstructed.key]: fromReconstructed.value } });
    }
  }

  // 3. Object-level __INITIAL_STATE__ (if present)
  if (options.initialState) {
    const fromState = findTimelineInObject(options.initialState);
    if (fromState) {
      return JSON.stringify({ data: { [fromState.key]: fromState.value } });
    }
  }

  // 4. Individual inline <script> tags (unescaped JSON or escaped string literals)
  for (const text of options.scriptTexts) {
    const found = extractBookmarkTimelineFromText(text);
    if (found) {
      return JSON.stringify({ data: { [found.key]: found.value } });
    }
  }

  return null;
}
