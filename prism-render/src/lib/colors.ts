import type {Palette} from "./design-tokens";

/**
 * Colour helpers
 * --------------
 * A component colour can be either a palette slot ("accent", "text", "alt",
 * "bg") or a literal #RRGGBB value. Slots are resolved through the current
 * theme, which keeps one video visually consistent without forcing every event
 * to repeat hex codes.
 */

export const COLOR_TOKENS = ["bg", "accent", "text", "alt"] as const;
export type ColorToken = (typeof COLOR_TOKENS)[number];

export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** A colour setting is valid if it names a palette slot or is a 6-digit hex. */
export const isColorValue = (value: string): boolean =>
  (COLOR_TOKENS as readonly string[]).includes(value) ||
  HEX_COLOR_RE.test(value);

export const resolveColor = (value: string, palette: Palette): string => {
  if ((COLOR_TOKENS as readonly string[]).includes(value)) {
    return palette[value as ColorToken];
  }
  return value;
};

/** Parse #RRGGBB into three 0..255 numbers. */
const hexToRgb = (hex: string): [number, number, number] => {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
};

/** #RRGGBB + alpha (0..1) -> rgba(...) string. */
export const withAlpha = (hex: string, alpha: number): string => {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
};

/** Mix two hex colours. `amount` 0 returns `from`, 1 returns `to`. */
export const mixHex = (from: string, to: string, amount: number): string => {
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  const t = Math.max(0, Math.min(1, amount));
  const channel = (i: number): string =>
    Math.round(a[i] + (b[i] - a[i]) * t)
      .toString(16)
      .padStart(2, "0");
  return `#${channel(0)}${channel(1)}${channel(2)}`;
};

/** Relative luminance (WCAG-style, 0 = black, 1 = white) of a hex colour. */
export const luminance = (hex: string): number => {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/**
 * Pick black or white for text placed on top of a given colour. Useful when a
 * hook card uses the accent colour as its background: the text needs to flip to
 * stay readable.
 */
export const contrastText = (backgroundHex: string): "#0A0A0A" | "#FFFFFF" =>
  luminance(backgroundHex) > 0.55 ? "#0A0A0A" : "#FFFFFF";

/**
 * Optional plan-level colour treatment. This is a deliberately small set of CSS
 * filters: no external LUT files, no slow shaders, and it applies identically to
 * the base footage and to the zoom_punch overlay so a punch never causes a
 * colour jump.
 *
 * These are *looks*, not events. The standalone `color_grade` event is a Phase 2
 * component; this meta option was part of the Phase 1 plan shape.
 */
export const COLOR_GRADES = ["warm", "cool", "punchy", "soft"] as const;
export type ColorGrade = (typeof COLOR_GRADES)[number];

export const colorGradeFilter = (grade?: string): string => {
  switch (grade) {
    case "warm":
      return "saturate(1.1) contrast(1.06) brightness(1.02) sepia(0.12)";
    case "cool":
      return "saturate(0.95) contrast(1.06) brightness(0.98) hue-rotate(-8deg)";
    case "punchy":
      return "saturate(1.28) contrast(1.12) brightness(1.01)";
    case "soft":
      return "saturate(0.9) contrast(0.94) brightness(1.04)";
    default:
      return "none";
  }
};
