import axe from 'axe-core';

/**
 * Direct axe-core WCAG 2.2 AA accessibility helper (DEC-026, ADR-0006).
 * Note: JSDOM does not compute CSS color-contrast; contrast is verified
 * algebraically in packages/shared tag/theme contrast tests.
 */
export async function runWcagAudit(container: HTMLElement): Promise<axe.Result[]> {
  const results = await axe.run(container, {
    runOnly: {
      type: 'tag',
      values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
    },
    rules: {
      // JSDOM cannot compute real layout/canvas contrast; covered by algebraic contrast tests.
      'color-contrast': { enabled: false },
    },
  });
  return results.violations;
}
