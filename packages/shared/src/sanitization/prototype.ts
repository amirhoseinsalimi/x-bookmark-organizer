const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively strips prototype-pollution keys (__proto__, constructor, prototype)
 * from parsed untrusted JSON payloads (IF-005).
 */
export function stripPrototypePollutionKeys(value: unknown, maxDepth = 32): unknown {
  if (maxDepth < 0) {
    throw new Error('JSON nesting depth limit exceeded.');
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripPrototypePollutionKeys(item, maxDepth - 1));
  }
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) {
      continue;
    }
    result[key] = stripPrototypePollutionKeys(val, maxDepth - 1);
  }
  return result;
}
