/** WCAG 2.x contrast helpers for coordinator-chosen brand colors.
 *
 *  A coordinator can pick any color, so text placed on it is never assumed to
 *  be readable: the layout asks this module which of light or dark text
 *  passes. For any background, the better of white and black always reaches
 *  at least 4.58:1 (sqrt(21)), so AA for normal text is guaranteed. */

export const LIGHT_TEXT = "#ffffff";
export const DARK_TEXT = "#111827";

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance of a #rrggbb color; null when the input is not one. */
export function luminance(hex: string): number | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m || !m[1]) return null;
  const n = Number.parseInt(m[1], 16);
  return (
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255)
  );
}

/** Contrast ratio between two #rrggbb colors (1 to 21); 1 when either is invalid. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  if (la == null || lb == null) return 1;
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** Light or dark text for `background`, always passing AA (4.5:1).
 *  White when it passes, else near-black, else pure black for the few
 *  mid-tones where only the full 21:1 range is enough. */
export function readableTextOn(background: string): string {
  if (contrastRatio(LIGHT_TEXT, background) >= 4.5) return LIGHT_TEXT;
  if (contrastRatio(DARK_TEXT, background) >= 4.5) return DARK_TEXT;
  return "#000000";
}

/** AA for normal-size text. */
export function passesAA(foreground: string, background: string): boolean {
  return contrastRatio(foreground, background) >= 4.5;
}
