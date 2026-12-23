/**
 * Shared design tokens for Prism.
 *
 * Nothing in this file knows about Remotion or React. It is safe to import from
 * the command-line validator as well as from the components.
 */

/** The four colours every plan must provide. They are plain CSS hex strings. */
export type Palette = {
  /** Background: used on cards, plates and as the fallback canvas colour. */
  bg: string;
  /** Accent: the one bright colour used for emphasis, highlights and doodles. */
  accent: string;
  /** Main text colour on top of footage and on top of `bg`. */
  text: string;
  /** Alternate colour: a secondary pop colour for shapes and stickers. */
  alt: string;
};

/**
 * The palette used by standalone previews and as a fallback. It is deliberately
 * not the sample video's palette so that a forgotten ThemeProvider is obvious.
 */
export const DEFAULT_PALETTE: Palette = {
  bg: "#0B1220",
  accent: "#FFD447",
  text: "#FFF8E7",
  alt: "#FF6B3D",
};

/**
 * Fonts shipped with this project in `public/fonts`. The plan's `meta.font` must
 * be exactly one of these names. We bundle the files so renders never wait on
 * the network or silently fall back to a system font.
 */
export const FONT_NAMES = [
  "Bricolage Grotesque",
  "Anton",
  "Instrument Serif",
] as const;

export type FontName = (typeof FONT_NAMES)[number];

export const DEFAULT_FONT: FontName = "Bricolage Grotesque";

/**
 * The natural weight of each bundled family. Bricolage Grotesque is a variable
 * font, so the browser can synthesise heavier/lighter weights; the other two
 * only ship one weight, so we never fake-bold them.
 */
export const FONT_WEIGHT: Record<FontName, number> = {
  "Bricolage Grotesque": 800,
  Anton: 400,
  "Instrument Serif": 400,
};

/** Full CSS font stacks. The fallbacks matter if a font file ever fails to load. */
export const FONT_STACK: Record<FontName, string> = {
  "Bricolage Grotesque": '"Bricolage Grotesque", "Segoe UI", sans-serif',
  Anton: '"Anton", "Arial Narrow", Impact, sans-serif',
  "Instrument Serif": '"Instrument Serif", Georgia, serif',
};

/** Canvas facts. The tool is intentionally fixed to vertical 1080x1920 @ 30 fps. */
export const VIDEO_SPEC = {
  width: 1080,
  height: 1920,
  fps: 30,
} as const;
