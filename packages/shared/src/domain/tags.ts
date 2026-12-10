import { MAX_TAG_NAME_LENGTH } from '../constants.ts';
import { stripDeceptiveUnicode } from '../sanitization/unicode.ts';
import type { TagColorToken, TagEntity } from '../types/entities.ts';

export interface TagColorPair {
  surface: string;
  text: string;
  border: string;
}

export interface TagColorDefinition {
  token: TagColorToken;
  label: string;
  light: TagColorPair;
  dark: TagColorPair;
}

export const LIGHT_CANVAS_HEX = '#FFFFFF' as const;
export const DARK_CANVAS_HEX = '#1A1B1E' as const;

/**
 * Curated 14-token WCAG 2.2 AA palette verified in both Light and Dark themes
 * (>=4.5:1 text-to-surface and >=3:1 border-to-canvas; DAT-004, FR-TAG-004, NFR-A11Y-004).
 */
export const TAG_COLOR_PALETTE: readonly TagColorDefinition[] = [
  {
    token: 'slate',
    label: 'Slate',
    light: { surface: '#F1F5F9', text: '#1E293B', border: '#64748B' },
    dark: { surface: '#27303F', text: '#F1F5F9', border: '#94A3B8' },
  },
  {
    token: 'red',
    label: 'Red',
    light: { surface: '#FEE2E2', text: '#7F1D1D', border: '#DC2626' },
    dark: { surface: '#45151A', text: '#FEE2E2', border: '#F87171' },
  },
  {
    token: 'rose',
    label: 'Rose',
    light: { surface: '#FFE4E6', text: '#881337', border: '#E11D48' },
    dark: { surface: '#471422', text: '#FFE4E6', border: '#FB7185' },
  },
  {
    token: 'orange',
    label: 'Orange',
    light: { surface: '#FFEDD5', text: '#7C2D12', border: '#C2410C' },
    dark: { surface: '#431F0E', text: '#FFEDD5', border: '#FB923C' },
  },
  {
    token: 'amber',
    label: 'Amber',
    light: { surface: '#FEF3C7', text: '#78350F', border: '#B45309' },
    dark: { surface: '#42250B', text: '#FEF3C7', border: '#FBBF24' },
  },
  {
    token: 'lime',
    label: 'Lime',
    light: { surface: '#ECFCCB', text: '#365314', border: '#4D7C0F' },
    dark: { surface: '#243611', text: '#ECFCCB', border: '#A3E635' },
  },
  {
    token: 'green',
    label: 'Green',
    light: { surface: '#DCFCE7', text: '#14532D', border: '#15803D' },
    dark: { surface: '#123522', text: '#DCFCE7', border: '#4ADE80' },
  },
  {
    token: 'emerald',
    label: 'Emerald',
    light: { surface: '#D1FAE5', text: '#064E3B', border: '#047857' },
    dark: { surface: '#0E342A', text: '#D1FAE5', border: '#34D399' },
  },
  {
    token: 'teal',
    label: 'Teal',
    light: { surface: '#CCFBF1', text: '#134E4A', border: '#0F766E' },
    dark: { surface: '#113434', text: '#CCFBF1', border: '#2DD4BF' },
  },
  {
    token: 'cyan',
    label: 'Cyan',
    light: { surface: '#CFFAFE', text: '#164E63', border: '#0E7490' },
    dark: { surface: '#10323F', text: '#CFFAFE', border: '#22D3EE' },
  },
  {
    token: 'blue',
    label: 'Blue',
    light: { surface: '#DBEAFE', text: '#1E3A8A', border: '#2563EB' },
    dark: { surface: '#172B4D', text: '#DBEAFE', border: '#60A5FA' },
  },
  {
    token: 'indigo',
    label: 'Indigo',
    light: { surface: '#E0E7FF', text: '#312E81', border: '#4F46E5' },
    dark: { surface: '#222454', text: '#E0E7FF', border: '#818CF8' },
  },
  {
    token: 'violet',
    label: 'Violet',
    light: { surface: '#EDE9FE', text: '#4C1D95', border: '#7C3AED' },
    dark: { surface: '#2E1D56', text: '#EDE9FE', border: '#A78BFA' },
  },
  {
    token: 'purple',
    label: 'Purple',
    light: { surface: '#F3E8FF', text: '#581C87', border: '#9333EA' },
    dark: { surface: '#361B4E', text: '#F3E8FF', border: '#C084FC' },
  },
] as const;

export const TAG_COLOR_TOKENS: readonly TagColorToken[] = TAG_COLOR_PALETTE.map((c) => c.token);
const TAG_COLOR_TOKEN_SET: ReadonlySet<string> = new Set(TAG_COLOR_TOKENS);

export function isValidTagColorToken(value: string): value is TagColorToken {
  return TAG_COLOR_TOKEN_SET.has(value);
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function srgbChannelToLinear(channel: number): number {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function normalizeTagName(raw: string): string {
  return stripDeceptiveUnicode(raw).trim().toLowerCase();
}

export interface TagNameValidationResult {
  ok: boolean;
  sanitizedName: string;
  normalizedName: string;
  error?: string;
}

/**
 * Validates tag name rules (FR-TAG-003):
 * - Strips disallowed invisible Unicode, trims whitespace
 * - 1..40 characters
 * - Case-insensitive uniqueness against OTHER tags (allows self-casing rename AI -> ai)
 */
export function validateTagName(
  raw: string,
  existingTags: readonly Pick<TagEntity, 'tagId' | 'normalizedName'>[],
  editingTagId?: string,
): TagNameValidationResult {
  const sanitizedName = stripDeceptiveUnicode(raw).trim();
  const normalizedName = sanitizedName.toLowerCase();

  if (sanitizedName.length === 0) {
    return {
      ok: false,
      sanitizedName,
      normalizedName,
      error: 'Tag name is required.',
    };
  }

  if (sanitizedName.length > MAX_TAG_NAME_LENGTH) {
    return {
      ok: false,
      sanitizedName,
      normalizedName,
      error: `Tag name must be at most ${MAX_TAG_NAME_LENGTH} characters.`,
    };
  }

  const duplicate = existingTags.find(
    (tag) => tag.normalizedName === normalizedName && tag.tagId !== editingTagId,
  );
  if (duplicate) {
    return {
      ok: false,
      sanitizedName,
      normalizedName,
      error: 'A tag with this name already exists (tag names are case-insensitive).',
    };
  }

  return { ok: true, sanitizedName, normalizedName };
}
