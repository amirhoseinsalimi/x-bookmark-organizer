import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  DARK_CANVAS_HEX,
  LIGHT_CANVAS_HEX,
  TAG_COLOR_PALETTE,
  validateTagName,
} from '../index.ts';

describe('Curated WCAG 2.2 AA Tag Color Palette (DAT-004, FR-TAG-004, NFR-A11Y-004)', () => {
  it('provides between 12 and 16 distinct curated tokens', () => {
    expect(TAG_COLOR_PALETTE.length).toBeGreaterThanOrEqual(12);
    expect(TAG_COLOR_PALETTE.length).toBeLessThanOrEqual(16);
    const uniqueTokens = new Set(TAG_COLOR_PALETTE.map((c) => c.token));
    expect(uniqueTokens.size).toBe(TAG_COLOR_PALETTE.length);
  });

  it('meets >=4.5:1 text-to-surface and >=3.0:1 border-to-canvas contrast in BOTH Light and Dark themes', () => {
    for (const color of TAG_COLOR_PALETTE) {
      const lightTextRatio = contrastRatio(color.light.text, color.light.surface);
      const lightBorderRatio = contrastRatio(color.light.border, LIGHT_CANVAS_HEX);
      const darkTextRatio = contrastRatio(color.dark.text, color.dark.surface);
      const darkBorderRatio = contrastRatio(color.dark.border, DARK_CANVAS_HEX);

      expect(lightTextRatio, `${color.token} light text`).toBeGreaterThanOrEqual(4.5);
      expect(lightBorderRatio, `${color.token} light border`).toBeGreaterThanOrEqual(3.0);
      expect(darkTextRatio, `${color.token} dark text`).toBeGreaterThanOrEqual(4.5);
      expect(darkBorderRatio, `${color.token} dark border`).toBeGreaterThanOrEqual(3.0);
    }
  });
});

describe('Tag Name Validation (FR-TAG-003)', () => {
  const existing = [
    { tagId: 't1', normalizedName: 'ai' },
    { tagId: 't2', normalizedName: 'design' },
  ];

  it('trims valid names and rejects empty, invisible-only, and >40 char names', () => {
    expect(validateTagName('  Frontend  ', existing)).toEqual({
      ok: true,
      sanitizedName: 'Frontend',
      normalizedName: 'frontend',
    });
    expect(validateTagName('   ', existing).ok).toBe(false);
    expect(validateTagName('\u200B\u202E', existing).ok).toBe(false);
    expect(validateTagName('a'.repeat(41), existing).ok).toBe(false);
    expect(validateTagName('a'.repeat(40), existing).ok).toBe(true);
  });

  it('enforces case-insensitive uniqueness while allowing self-casing rename (AI -> ai)', () => {
    expect(validateTagName('AI', existing).ok).toBe(false);
    expect(validateTagName('Ai', existing, 't2').ok).toBe(false);
    expect(validateTagName('AI', existing, 't1')).toEqual({
      ok: true,
      sanitizedName: 'AI',
      normalizedName: 'ai',
    });
  });
});
