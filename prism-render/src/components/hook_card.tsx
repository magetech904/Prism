/**
 * hook_card
 * ---------
 * The full-screen opening title card: one line (or a few) of text on a designed
 * background, for the first seconds of the short. The card is opaque and covers
 * the whole frame (it is a "blocking" effect: nothing else can be seen while it
 * is up). Only the text has to stay inside the safe area — the artwork may run
 * to the edges.
 *
 * Plain-language glossary for this file (for the programmer who owns it, not an
 * editor):
 *  - "spring"   = an animation curve that moves fast, overshoots its target a
 *                 little and settles, like a spring with a bit of bounce. We use
 *                 Remotion's spring() with small, controlled bounce.
 *  - "stagger"  = starting several things a little after each other (lines or
 *                 words) so they do not all move at once.
 *  - "ease"     = a curve that starts fast and slows down (or the reverse), so
 *                 movement looks deliberate rather than mechanical.
 *  - "exit"     = the last 0.26s, where the whole opaque card slides up and out
 *                 of frame (a clean kinetic wipe, not a fade). It is fully off
 *                 screen by the last frame of the event.
 *  - "art"      = the decorative background shapes. They never contain extra
 *                 words; only shapes and texture.
 *  - "plate"    = a paper-coloured slab that is put behind the text when the
 *                 chosen text colour would be hard to read on the dark card.
 *  - "headline" = the widest explicit line of text; it sets the largest font
 *                 size (and spans the full text box). Shorter explicit lines are
 *                 set smaller so the block reads like an editorial headline.
 *
 * The type is kept clean: no soft drop shadows. Contrast comes from a dark ink
 * card (or a paper plate for dark text colours) and bold flat shapes.
 *
 * Four designs, all art-directed differently:
 *  - slam:       editorial poster. Huge type slams in from oversized; a
 *                starburst sits in the top-right corner, a bar + dot underline
 *                the block, and a large ring/disc/slab cluster fills the lower
 *                part of the frame.
 *  - slide:      cut-paper feel. Rotated slabs of accent colour sweep in from
 *                the sides with paper stripes, lines slide in alternately from
 *                left and right, an accent rail runs down the left of the text.
 *  - pop:        playful sticker feel. A big sunburst grows behind the text —
 *                a bright spiky star with a solid dark centre disc that is
 *                sized to contain the whole text block, so the words always sit
 *                on flat dark colour and the star's points only ring the
 *                outside. Words pop in one by one, confetti bobs in the gutters
 *                and a wavy line draws itself under the block. For the lower
 *                position the block is raised to sit in the middle of the burst
 *                (around y=1160), clear of the bottom UI.
 *  - typewriter: editorial sheet feel. The text is set in the chosen font, typed
 *                letter by letter with an accent caret; ruled paper "sheets" and
 *                rings frame the page. No terminal cliché.
 */

import React, {useEffect, useState} from "react";
import {
  AbsoluteFill,
  cancelRender,
  continueRender,
  delayRender,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {measureText} from "@remotion/layout-utils";
import {z} from "zod";
import type {
  ComponentContract,
  Footprint,
  Issue,
  Rect,
  ValidationContext,
} from "../lib/contract";
import {
  FONT_STACK,
  FONT_WEIGHT,
  VIDEO_SPEC,
  type FontName,
  type Palette,
} from "../lib/design-tokens";
import {
  clamp,
  clamp01,
  easeInCubic,
  easeOutCubic,
  lerp,
  seededRandom,
} from "../lib/easing";
import {colorField} from "../lib/field-schemas";
import {luminance, mixHex, resolveColor, withAlpha} from "../lib/colors";
import {PreviewFrame} from "../lib/preview";
import {SAFE_AREA} from "../lib/safe-area";
import {usePrismTheme} from "../lib/theme";
import {useEventTiming} from "../lib/event-context";

/* -------------------------------------------------------------------------- */
/* Settings                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * The hook card's settings. `text` is the only required one; everything else
 * has a default. `.strict()` rejects unknown keys so typos are reported.
 */
export const hookCardSchema = z
  .object({
    text: z
      .string()
      .trim()
      .min(1, "Write the words for the hook card; it cannot be empty.")
      .max(
        120,
        "Keep the hook text to 120 characters or fewer so the type stays big and readable. Shorten the text.",
      )
      .describe(
        "The words on the card, 1 to 120 characters. Use \\n to force a line break; each explicit line is kept as written (a line is only allowed to wrap if it cannot fit the screen even at the smallest size). Lines without \\n wrap automatically when needed.",
      ),
    style: z
      .enum(["slam", "slide", "pop", "typewriter"])
      .default("slam")
      .describe(
        'How the text arrives: "slam" (huge type slams in with a corner starburst), "slide" (panels and lines sweep in from the sides), "pop" (words pop in one after another with a spring) or "typewriter" (letters appear one by one with a blinking caret).',
      ),
    color: colorField("text", "Colour of the hook text."),
    position: z
      .enum(["upper", "center", "lower"])
      .default("center")
      .describe(
        'Where the text sits on the card: "upper", "center" or "lower". The background artwork is rearranged around it, so each position is composed rather than just shifted.',
      ),
    dur: z
      .number()
      .finite()
      .positive()
      .optional()
      .describe(
        "Optional. How long the card is on screen, in seconds. Leave it out and the event's own dur is used. If you do set it, it must match the event's dur (within half a frame); the event's dur is always what the animation uses.",
      ),
  })
  .strict();

export type HookCardProps = z.infer<typeof hookCardSchema>;
type HookStyle = HookCardProps["style"];
type HookPosition = HookCardProps["position"];

/**
 * Default settings for the card. `text` is required in a plan, so the exported
 * default carries a short sample line (the preview passes its own, with a line
 * break and position "upper").
 */
export const defaultHookCardProps: HookCardProps = hookCardSchema.parse({
  text: "FEAR IS A COMPASS",
});

/* -------------------------------------------------------------------------- */
/* Constants                                                                   */
/* -------------------------------------------------------------------------- */

/** Minimum event length. 1.2s is the real rule; 1.1s is accepted for rounding. */
const MIN_EVENT_DUR = 1.2;
const MIN_EVENT_DUR_TOLERANT = 1.1;
/** Entrance plus exit needs about this much time even before readability. */
const MIN_SAFE_DUR = 0.9;

/**
 * Kinetic exit: starts 0.30s before the slot ends, takes 0.26s with easeInCubic
 * (slow start, fast finish) and slides the whole opaque card up by more than its
 * own height. By the last frame it is completely off screen, and nothing fades
 * over the footage.
 */
const EXIT_START_BEFORE_END = 0.3;
const EXIT_DURATION = 0.26;
const EXIT_TRAVEL = 1960;

/**
 * Vertical text zones in frame pixels. Text blocks are placed inside their
 * zone (upper: top-aligned, center: centred on y=960, lower: bottom-aligned).
 * Every zone is inside the safe area (y 220..1670), with a little extra air so
 * decorations such as an underline still fit above y=1670.
 */
const TEXT_ZONES: Record<HookPosition, {top: number; bottom: number}> = {
  upper: {top: 252, bottom: 1040},
  center: {top: 470, bottom: 1450},
  lower: {top: 860, bottom: 1626},
};

type StyleSpec = {
  /** Force capitals? (slam, slide and pop are set in capitals; typed text is not) */
  uppercase: boolean;
  /** Line box height as a multiple of the font size. */
  lineHeight: number;
  /** Gap between words as a multiple of the font size. */
  gapEm: number;
  /** Widest a line may be, in pixels. */
  maxWidth: number;
  maxFontSize: number;
  minFontSize: number;
  /** Used only when the text has to wrap (no explicit \n, or an over-long line). */
  maxLines: number;
};

const STYLE_SPECS: Record<HookStyle, StyleSpec> = {
  // x 120..960 (the full safe width).
  slam: {
    uppercase: true,
    lineHeight: 0.92,
    gapEm: 0.22,
    maxWidth: 840,
    maxFontSize: 300,
    minFontSize: 44,
    maxLines: 6,
  },
  // Text starts at x=156 to leave room for the accent rail at x=120..138.
  slide: {
    uppercase: true,
    lineHeight: 0.96,
    gapEm: 0.24,
    maxWidth: 804,
    maxFontSize: 260,
    minFontSize: 44,
    maxLines: 6,
  },
  // Centred, and narrower so the springy pop never pushes out of the safe box.
  pop: {
    uppercase: true,
    lineHeight: 1.02,
    gapEm: 0.24,
    maxWidth: 700,
    maxFontSize: 240,
    minFontSize: 44,
    maxLines: 6,
  },
  // Left aligned at x=156 (spine at x=120..134); letter case is kept as typed.
  // 760 wide (not 804) so the caret after the last letter still sits inside the
  // safe area at x=960.
  typewriter: {
    uppercase: false,
    lineHeight: 1.12,
    gapEm: 0.27,
    maxWidth: 760,
    maxFontSize: 190,
    minFontSize: 44,
    maxLines: 6,
  },
};

/** Which weight to use. Only Bricolage Grotesque ships several weights. */
const weightFor = (font: FontName, style: HookStyle): number => {
  if (font === "Bricolage Grotesque") {
    return style === "typewriter" ? 700 : 800;
  }
  return FONT_WEIGHT[font] ?? 400;
};

/** Letter spacing, in em, tuned per font and style. Negative = tighter. */
const trackingFor = (font: FontName, style: HookStyle): string => {
  if (style === "typewriter") {
    if (font === "Instrument Serif") {
      return "-0.012em";
    }
    if (font === "Anton") {
      return "0.008em";
    }
    return "-0.006em";
  }
  if (font === "Instrument Serif") {
    return "-0.022em";
  }
  if (font === "Anton") {
    return "0em";
  }
  return "-0.012em";
};

/** Widths and ink strength of the ruled lines drawn on the typewriter sheets. */
const SHEET_RULE_WIDTHS = [460, 380, 430, 300, 470, 350, 270];
const SHEET_RULE_OPACITY = [0.82, 0.72, 0.78, 0.58, 0.82, 0.64, 0.5];

/* -------------------------------------------------------------------------- */
/* Fonts                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Text is measured to auto-fit, so the real fonts have to be loaded before the
 * frame that measures. This gate holds the render until the fonts are ready and
 * only then renders (and measures). See the same note in captions.tsx.
 */
const FONT_LOAD_SPECS = [
  '800 48px "Bricolage Grotesque"',
  '700 48px "Bricolage Grotesque"',
  '400 48px "Anton"',
  '400 48px "Instrument Serif"',
];

const useFontsReady = (): boolean => {
  const [handle] = useState(() =>
    delayRender("Loading the fonts the hook card is measured with"),
  );
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all(FONT_LOAD_SPECS.map((spec) => document.fonts.load(spec)))
      .then(() => {
        if (alive) {
          setReady(true);
        }
      })
      .catch((error: unknown) => {
        if (alive) {
          cancelRender(
            new Error(
              `A bundled font needed for the hook card failed to load. Details: ${
                error instanceof Error ? error.message : String(error)
              }. Check that the files in public/fonts are present.`,
            ),
          );
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  // Continue from an effect so the frame that continues is the one that has
  // already rendered with the loaded fonts (and therefore measured correctly).
  useEffect(() => {
    if (ready) {
      continueRender(handle);
    }
  }, [ready, handle]);

  return ready;
};

/* -------------------------------------------------------------------------- */
/* Small helpers                                                               */
/* -------------------------------------------------------------------------- */

const fmt = (value: number): string => Number(value.toFixed(2)).toString();

/** A spring that starts `seconds` ago (negative = not yet started). */
const springAt = (
  seconds: number,
  fps: number,
  config: {damping: number; mass: number; stiffness: number},
): number => {
  if (seconds <= 0) {
    return 0;
  }
  return spring({frame: seconds * fps, fps, config});
};

const contrastRatio = (a: string, b: string): number => {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
};

/**
 * All the colours one card needs, worked out from the palette and the text
 * colour:
 *  - surface: a deep ink card colour tinted by the palette's background;
 *  - paper:   the light "paper" colour used for plates and typewriter sheets;
 *  - artA / artB: the palette's accent and alt, ordered so artA is the one
 *             that shows up better on the dark surface;
 *  - starOuter / starInner: the two layered colours of a burst. The outer one
 *             is the art colour that is most distinct from the text;
 *  - needsPlate: true when the text colour would be hard to read on the dark
 *             surface, in which case a paper plate goes behind the text.
 */
type ArtColours = {
  surface: string;
  ink: string;
  paper: string;
  artA: string;
  artB: string;
  starOuter: string;
  starInner: string;
  needsPlate: boolean;
};

const artColours = (palette: Palette, textColor: string): ArtColours => {
  const surface = mixHex(palette.bg, "#04060A", 0.82);
  const ink = mixHex(surface, "#000000", 0.45);
  const lightBase =
    luminance(palette.text) >= luminance(palette.accent)
      ? palette.text
      : palette.accent;
  const paper =
    luminance(lightBase) > 0.55
      ? mixHex(lightBase, "#FFFFFF", 0.4)
      : mixHex(lightBase, "#FFFFFF", 0.85);

  const byVisibility = [palette.accent, palette.alt].sort(
    (a, b) => contrastRatio(b, surface) - contrastRatio(a, surface),
  );
  const artA = byVisibility[0];
  const artB = byVisibility[1];

  const starOuter =
    contrastRatio(textColor, artA) >= contrastRatio(textColor, artB)
      ? artA
      : artB;
  const otherArt = starOuter === artA ? artB : artA;
  const starInner =
    contrastRatio(textColor, otherArt) >= 1.25
      ? otherArt
      : mixHex(starOuter, ink, 0.36);

  return {
    surface,
    ink,
    paper,
    artA,
    artB,
    starOuter,
    starInner,
    needsPlate: contrastRatio(textColor, surface) < 4.5,
  };
};

/* -------------------------------------------------------------------------- */
/* Measuring + auto-fit                                                        */
/* -------------------------------------------------------------------------- */

const REF_SIZE = 100;
const unitCache = new Map<string, number>();

/**
 * Width of a piece of text at 1px font size, in "em" units (measured once at
 * 100px and cached). Letter spacing must be in em so it scales with the font.
 */
const unitWidth = (
  text: string,
  fontFamily: string,
  fontWeight: number,
  letterSpacing: string,
): number => {
  if (text.length === 0) {
    return 0;
  }
  const key = `${fontFamily}|${fontWeight}|${letterSpacing}|${text}`;
  const cached = unitCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const width =
    measureText({
      text,
      fontFamily,
      fontSize: REF_SIZE,
      fontWeight,
      letterSpacing,
    }).width / REF_SIZE;
  unitCache.set(key, width);
  return width;
};

/**
 * One word of the fitted layout. A real word is split into several pieces
 * ("spaceBefore=false" on the later pieces) only when it is so long that even
 * the smallest font size could not fit it on one line.
 */
type FitWord = {
  text: string;
  /** True when a word gap goes before this piece (if it is not first on a line). */
  spaceBefore: boolean;
  /** Width at 1px font size, in em. */
  unit: number;
  paragraph: number;
  /** Index of the original word in the text (split pieces share it). */
  wordIndex: number;
};

/**
 * One display line. Its font size is its own: explicit lines can be set at
 * different sizes (a small kicker over a huge headline), and wrapped lines
 * share one common size.
 */
type FitLine = {
  words: FitWord[];
  fontSize: number;
  lineHeightPx: number;
  /** Distance from the top of the text block to the top of this line. */
  top: number;
  width: number;
  paragraph: number;
  paragraphEnd: boolean;
};

type HookTextLayout = {
  /** The largest line's font size (the headline), in px. */
  fontSize: number;
  lines: FitLine[];
  blockHeight: number;
  maxLineWidth: number;
  /** Number of original words (used to pace the word-by-word pop). */
  wordCount: number;
  gapEm: number;
};

const buildFitWords = (
  text: string,
  spec: StyleSpec,
  fontFamily: string,
  fontWeight: number,
  letterSpacing: string,
): {words: FitWord[]; paragraphCount: number; wordCount: number} => {
  const normalized = text.replace(/\r\n?/g, "\n");
  const cased = spec.uppercase ? normalized.toUpperCase() : normalized;
  const paragraphs = cased
    .split("\n")
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim());
  // Drop blank lines at the very top/bottom; keep blank lines in the middle
  // (a deliberate gap). A blank line still takes a line of height.
  while (paragraphs.length > 0 && paragraphs[0] === "") {
    paragraphs.shift();
  }
  while (paragraphs.length > 0 && paragraphs[paragraphs.length - 1] === "") {
    paragraphs.pop();
  }

  const maxUnit = spec.maxWidth / spec.minFontSize;
  const measure = (value: string): number =>
    unitWidth(value, fontFamily, fontWeight, letterSpacing);
  const words: FitWord[] = [];
  let wordCount = 0;

  paragraphs.forEach((paragraph, paragraphIndex) => {
    const parts = paragraph.split(" ").filter(Boolean);
    parts.forEach((part) => {
      const wordIndex = wordCount;
      wordCount += 1;
      const whole = measure(part);
      if (whole <= maxUnit + 1e-6) {
        words.push({
          text: part,
          spaceBefore:
            words.length > 0 &&
            words[words.length - 1].paragraph === paragraphIndex,
          unit: whole,
          paragraph: paragraphIndex,
          wordIndex,
        });
        return;
      }
      // A word too wide even at the smallest size: break it between letters.
      const pieces: string[] = [];
      let piece = "";
      for (const ch of Array.from(part)) {
        const candidate = piece + ch;
        if (piece.length > 0 && measure(candidate) > maxUnit) {
          pieces.push(piece);
          piece = ch;
        } else {
          piece = candidate;
        }
      }
      if (piece.length > 0) {
        pieces.push(piece);
      }
      pieces.forEach((textPiece, pieceIndex) => {
        words.push({
          text: textPiece,
          spaceBefore:
            pieceIndex === 0 &&
            words.length > 0 &&
            words[words.length - 1].paragraph === paragraphIndex,
          unit: measure(textPiece),
          paragraph: paragraphIndex,
          wordIndex,
        });
      });
    });
  });

  return {words, paragraphCount: paragraphs.length, wordCount};
};

/**
 * Auto-fit. Explicit "\n" lines are the user's design and are honoured:
 *
 *  - If every explicit line can fit the width at the minimum font size, each
 *    line is placed as ONE line — never broken. The widest line spans the full
 *    text box and sets the headline size; shorter lines are set smaller (about
 *    0.52 + 0.48 * (length / longestLength)^2 of the headline), so "FEAR IS"
 *    above "A COMPASS" reads as a kicker over a huge headline.
 *  - Otherwise (no newlines at all, or some explicit line is longer than the
 *    box can hold at the minimum size), the text wraps greedily at the largest
 *    font size that fits the line and height budget. With no newlines, a
 *    single full-width line is kept when wrapping would buy less than ~25% more
 *    size, so "A COMPASS" on its own stays one big line.
 *  - If even the minimum size cannot fit the text, smaller sizes are tried and
 *    as a last resort the line cap is dropped while staying inside the zone
 *    height. Text can never run off screen.
 */
const fitHookText = (params: {
  text: string;
  spec: StyleSpec;
  fontFamily: string;
  fontWeight: number;
  letterSpacing: string;
  zoneHeight: number;
}): HookTextLayout => {
  const {text, spec, fontFamily, fontWeight, letterSpacing, zoneHeight} = params;
  const {words, paragraphCount, wordCount} = buildFitWords(
    text,
    spec,
    fontFamily,
    fontWeight,
    letterSpacing,
  );
  const gapEm = spec.gapEm;

  if (words.length === 0) {
    return {
      fontSize: spec.minFontSize,
      lines: [],
      blockHeight: 0,
      maxLineWidth: 0,
      wordCount,
      gapEm,
    };
  }

  // Group the fitted words by explicit paragraph (one paragraph per "\n").
  const paragraphs: FitWord[][] = [];
  {
    let cursor = 0;
    for (let p = 0; p < paragraphCount; p++) {
      const list: FitWord[] = [];
      while (cursor < words.length && words[cursor].paragraph === p) {
        list.push(words[cursor]);
        cursor += 1;
      }
      paragraphs.push(list);
    }
  }

  const unitsOf = (list: FitWord[]): number => {
    let sum = 0;
    list.forEach((word, index) => {
      if (index > 0 && word.spaceBefore) {
        sum += gapEm;
      }
      sum += word.unit;
    });
    return sum;
  };
  const units = paragraphs.map(unitsOf);

  const makeLine = (
    list: FitWord[],
    fontSize: number,
    paragraph: number,
    paragraphEnd: boolean,
    top: number,
  ): FitLine => {
    let width = 0;
    list.forEach((word, index) => {
      if (index > 0 && word.spaceBefore) {
        width += gapEm * fontSize;
      }
      width += word.unit * fontSize;
    });
    return {
      words: list,
      fontSize,
      lineHeightPx: spec.lineHeight * fontSize,
      top,
      width,
      paragraph,
      paragraphEnd,
    };
  };

  const explicit = paragraphCount > 1;
  const everyLineFitsAtMin = units.every(
    (u) => u <= 1e-6 || spec.maxWidth / u >= spec.minFontSize - 1e-6,
  );

  // --- Case 1: explicit line breaks that can all be honoured at the minimum
  // size or larger. Each explicit line is exactly one display line. ---
  if (explicit && everyLineFitsAtMin) {
    const widestUnits = Math.max(...units, 1e-6);
    const headlineFont = Math.min(spec.maxFontSize, spec.maxWidth / widestUnits);
    let fonts = units.map((u) => {
      if (u <= 1e-6) {
        return headlineFont; // deliberate blank line
      }
      const ratio = clamp(u / widestUnits, 0, 1);
      const factor = 0.52 + 0.48 * ratio * ratio;
      const wanted = headlineFont * factor;
      return Math.min(
        headlineFont,
        Math.max(Math.min(spec.minFontSize, headlineFont), wanted),
      );
    });
    const totalHeight = fonts.reduce((sum, f) => sum + f * spec.lineHeight, 0);
    if (totalHeight > zoneHeight) {
      const k = zoneHeight / totalHeight;
      fonts = fonts.map((f) => Math.max(8, f * k));
    }
    let top = 0;
    const lines = paragraphs.map((list, index) => {
      const line = makeLine(list, fonts[index], index, true, top);
      top += line.lineHeightPx;
      return line;
    });
    return {
      fontSize: Math.max(...fonts),
      lines,
      blockHeight: top,
      maxLineWidth: Math.max(...lines.map((line) => line.width), 0),
      wordCount,
      gapEm,
    };
  }

  // --- Case 2: wrapping. ---
  const maxWordUnit = words.reduce(
    (largest, word) => Math.max(largest, word.unit),
    0,
  );
  const wrapAt = (fontSize: number): FitLine[] => {
    const lines: FitLine[] = [];
    let top = 0;
    paragraphs.forEach((list, paragraph) => {
      if (list.length === 0) {
        const line = makeLine([], fontSize, paragraph, true, top);
        top += line.lineHeightPx;
        lines.push(line);
        return;
      }
      let current: FitWord[] = [];
      let currentWidth = 0;
      const flush = (paragraphEnd: boolean): void => {
        const line = makeLine(current, fontSize, paragraph, paragraphEnd, top);
        top += line.lineHeightPx;
        lines.push(line);
        current = [];
        currentWidth = 0;
      };
      for (const word of list) {
        const add =
          (current.length > 0 && word.spaceBefore ? gapEm * fontSize : 0) +
          word.unit * fontSize;
        if (current.length > 0 && currentWidth + add > spec.maxWidth + 1e-6) {
          flush(false);
          current = [word];
          currentWidth = word.unit * fontSize;
        } else {
          current.push(word);
          currentWidth += add;
        }
      }
      flush(true);
    });
    return lines;
  };

  const fits = (fontSize: number, capLines: boolean): boolean => {
    if (maxWordUnit * fontSize > spec.maxWidth + 1e-6) {
      return false;
    }
    const lines = wrapAt(fontSize);
    if (capLines && lines.length > spec.maxLines) {
      return false;
    }
    if (lines.length * spec.lineHeight * fontSize > zoneHeight + 1e-6) {
      return false;
    }
    return true;
  };

  const search = (low: number, high: number, capLines: boolean): number | null => {
    let lo = low;
    let hi = high;
    let best: number | null = null;
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (fits(mid, capLines)) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return best;
  };

  let wrappedFont = search(spec.minFontSize, spec.maxFontSize, true);
  if (wrappedFont === null) {
    const smaller = search(8, spec.minFontSize - 1, true);
    wrappedFont = smaller !== null ? smaller : (search(6, 8, false) ?? 6);
  }
  const wrappedLines = wrapAt(wrappedFont);

  // No explicit breaks: keep one full-width line when wrapping would buy less
  // than ~25% more size.
  if (paragraphCount === 1) {
    const singleUnits = units[0];
    const singleFit = Math.min(
      spec.maxFontSize,
      spec.maxWidth / Math.max(singleUnits, 1e-6),
    );
    if (singleFit >= spec.minFontSize && wrappedFont <= singleFit * 1.25) {
      const line = makeLine(words, singleFit, 0, true, 0);
      return {
        fontSize: singleFit,
        lines: [line],
        blockHeight: line.lineHeightPx,
        maxLineWidth: line.width,
        wordCount,
        gapEm,
      };
    }
  }

  const lastLine = wrappedLines[wrappedLines.length - 1];
  return {
    fontSize: wrappedFont,
    lines: wrappedLines,
    blockHeight: lastLine ? lastLine.top + lastLine.lineHeightPx : 0,
    maxLineWidth: Math.max(...wrappedLines.map((line) => line.width), 0),
    wordCount,
    gapEm,
  };
};

/* -------------------------------------------------------------------------- */
/* Drawing helpers: texture, shapes                                            */
/* -------------------------------------------------------------------------- */

/**
 * Film-grain texture: a tiny grayscale noise tile made once by the browser and
 * repeated as a CSS background. Deliberately subtle — a film grain over the
 * whole card, not a dot patch. If a browser refuses the data URI the card
 * simply looks a little cleaner.
 */
const NOISE_URI = `url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='180'%20height='180'%3E%3Cfilter%20id='n'%3E%3CfeTurbulence%20type='fractalNoise'%20baseFrequency='0.9'%20numOctaves='2'%20stitchTiles='stitch'/%3E%3CfeColorMatrix%20type='saturate'%20values='0'/%3E%3C/filter%3E%3Crect%20width='180'%20height='180'%20filter='url(%23n)'%20opacity='0.55'/%3E%3C/svg%3E")`;

const Grain: React.FC<{opacity?: number}> = ({opacity = 0.26}) => (
  <AbsoluteFill
    style={{
      backgroundImage: NOISE_URI,
      backgroundSize: "180px 180px",
      opacity,
      mixBlendMode: "overlay",
      pointerEvents: "none",
    }}
  />
);

const Vignette: React.FC<{strength?: number}> = ({strength = 0.42}) => (
  <AbsoluteFill
    style={{
      background: `radial-gradient(125% 95% at 50% 42%, rgba(0, 0, 0, 0) 46%, rgba(0, 0, 0, ${strength}) 100%)`,
      pointerEvents: "none",
    }}
  />
);

/** A filled circle. `transform` is applied with the element's own centre as origin. */
const Disc: React.FC<{
  cx: number;
  cy: number;
  d: number;
  color: string;
  opacity?: number;
  transform?: string;
}> = ({cx, cy, d, color, opacity = 1, transform}) => (
  <div
    style={{
      position: "absolute",
      left: cx - d / 2,
      top: cy - d / 2,
      width: d,
      height: d,
      borderRadius: "50%",
      background: color,
      opacity,
      transform,
    }}
  />
);

/** An outlined circle. `d` is the outer diameter. */
const Ring: React.FC<{
  cx: number;
  cy: number;
  d: number;
  thickness: number;
  color: string;
  opacity?: number;
  dashed?: boolean;
  transform?: string;
}> = ({cx, cy, d, thickness, color, opacity = 1, dashed = false, transform}) => (
  <div
    style={{
      position: "absolute",
      left: cx - d / 2,
      top: cy - d / 2,
      width: d,
      height: d,
      boxSizing: "border-box",
      borderRadius: "50%",
      border: `${thickness}px ${dashed ? "dashed" : "solid"} ${color}`,
      opacity,
      transform,
    }}
  />
);

/** A filled rounded bar, optionally rotated; `transform` is appended after the rotation. */
const Bar: React.FC<{
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  radius?: number;
  rotate?: number;
  opacity?: number;
  boxShadow?: string;
  transform?: string;
}> = ({
  x,
  y,
  w,
  h,
  color,
  radius = 0,
  rotate = 0,
  opacity = 1,
  boxShadow,
  transform,
}) => (
  <div
    style={{
      position: "absolute",
      left: x,
      top: y,
      width: w,
      height: h,
      background: color,
      borderRadius: radius,
      opacity,
      boxShadow,
      transform: [
        rotate !== 0 ? `rotate(${rotate}deg)` : "",
        transform ?? "",
      ]
        .filter(Boolean)
        .join(" "),
    }}
  />
);

/** Points for a star with alternating outer/inner radius, centred on 0,0. */
const starPoints = (spikes: number, outer: number, inner: number): string => {
  const points: string[] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = (Math.PI * i) / spikes;
    points.push(
      `${(Math.cos(angle) * radius).toFixed(2)},${(Math.sin(angle) * radius).toFixed(2)}`,
    );
  }
  return points.join(" ");
};

/** A starburst drawn in frame coordinates (transform is inside the SVG group). */
const Burst: React.FC<{
  cx: number;
  cy: number;
  radius: number;
  color: string;
  spikes: number;
  innerRatio: number;
  rotate: number;
  scale: number;
  opacity?: number;
}> = ({cx, cy, radius, color, spikes, innerRatio, rotate, scale, opacity = 1}) => (
  <svg
    width={VIDEO_SPEC.width}
    height={VIDEO_SPEC.height}
    viewBox={`0 0 ${VIDEO_SPEC.width} ${VIDEO_SPEC.height}`}
    style={{position: "absolute", left: 0, top: 0, overflow: "visible", opacity}}
  >
    <g
      transform={`translate(${cx} ${cy}) rotate(${rotate.toFixed(2)}) scale(${Math.max(0, scale).toFixed(4)})`}
    >
      <polygon
        points={starPoints(spikes, radius, radius * innerRatio)}
        fill={color}
      />
    </g>
  </svg>
);

/** A drawn-on wavy underline. `progress` 0..1 reveals it from left to right. */
const Squiggle: React.FC<{
  x0: number;
  x1: number;
  y: number;
  amplitude: number;
  waves: number;
  color: string;
  width: number;
  progress: number;
  opacity?: number;
}> = ({x0, x1, y, amplitude, waves, color, width, progress, opacity = 1}) => {
  const span = x1 - x0;
  const segment = span / waves;
  let d = `M ${x0.toFixed(1)} ${y.toFixed(1)}`;
  for (let i = 0; i < waves; i++) {
    const from = x0 + i * segment;
    const to = from + segment;
    const controlX = from + segment / 2;
    const dir = i % 2 === 0 ? -1 : 1;
    d += ` Q ${controlX.toFixed(1)} ${(y + dir * amplitude).toFixed(1)} ${to.toFixed(1)} ${y.toFixed(1)}`;
  }
  return (
    <svg
      width={VIDEO_SPEC.width}
      height={VIDEO_SPEC.height}
      viewBox={`0 0 ${VIDEO_SPEC.width} ${VIDEO_SPEC.height}`}
      style={{position: "absolute", left: 0, top: 0, overflow: "visible", opacity}}
    >
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        pathLength={1}
        strokeDasharray={1}
        strokeDashoffset={1 - clamp01(progress)}
      />
    </svg>
  );
};

/**
 * Wraps a group of background shapes so the whole group can be nudged up or
 * down: it is kept clear of tall text, and pulled towards short text so the
 * card never has a dead band. Shapes inside are positioned in normal frame
 * coordinates; the wrapper only shifts them.
 */
const ArtShift: React.FC<{y: number; children: React.ReactNode}> = ({
  y,
  children,
}) => (
  <div
    style={{
      position: "absolute",
      left: 0,
      top: 0,
      width: VIDEO_SPEC.width,
      height: VIDEO_SPEC.height,
      transform: y !== 0 ? `translateY(${y.toFixed(1)}px)` : undefined,
    }}
  >
    {children}
  </div>
);

/* -------------------------------------------------------------------------- */
/* Shared card types                                                           */
/* -------------------------------------------------------------------------- */

type CardProps = {
  text: string;
  color: string;
  position: HookPosition;
  total: number;
  /** Seconds since the card started. */
  u: number;
  fps: number;
  /** Eased exit progress, 0..1. The whole card slides up by this (no fading). */
  exit: number;
  palette: Palette;
  font: FontName;
};

type Drift = {dx: number; dy: number};

/** Slow, deterministic floating motion. Same shape every render, no randomness. */
const drift = (
  u: number,
  phase: number,
  amplitudeX = 12,
  amplitudeY = 8,
): Drift => ({
  dx: Math.sin(u * 0.46 + phase) * amplitudeX,
  dy: Math.cos(u * 0.36 + phase * 1.3) * amplitudeY,
});

/** One line of plain text, set at that line's own font size. */
const TextRow: React.FC<{line: FitLine; gapEm: number}> = ({line, gapEm}) => {
  const gapPx = line.fontSize * gapEm;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        height: line.lineHeightPx,
        fontSize: line.fontSize,
        lineHeight: `${line.lineHeightPx}px`,
        whiteSpace: "nowrap",
      }}
    >
      {line.words.map((word, index) => (
        <span
          key={index}
          style={{
            display: "inline-block",
            marginLeft: index > 0 && word.spaceBefore ? gapPx : 0,
            lineHeight: `${line.lineHeightPx}px`,
            whiteSpace: "nowrap",
          }}
        >
          {word.text}
        </span>
      ))}
    </div>
  );
};

/** Where a text block starts vertically for a position and block height. */
const blockTop = (position: HookPosition, blockHeight: number): number => {
  const zone = TEXT_ZONES[position];
  if (position === "upper") {
    return zone.top;
  }
  if (position === "lower") {
    return zone.bottom - blockHeight;
  }
  return 960 - blockHeight / 2;
};

/**
 * The paper plate put behind the text when its colour is too dark for the ink
 * card. Its geometry is shared by slam, slide and typewriter.
 */
const plateGeometry = (textLeft: number, topPx: number, blockHeight: number) => ({
  left: textLeft - 24,
  top: topPx - 26,
  height: blockHeight + 44,
});

/* -------------------------------------------------------------------------- */
/* Style 1: slam                                                               */
/* -------------------------------------------------------------------------- */

const SlamCard: React.FC<CardProps> = ({
  text,
  color,
  position,
  u,
  fps,
  exit,
  palette,
  font,
}) => {
  const fontFamily = FONT_STACK[font];
  const fontWeight = weightFor(font, "slam");
  const letterSpacing = trackingFor(font, "slam");
  const textColor = resolveColor(color, palette);
  const art = artColours(palette, textColor);
  const spec = STYLE_SPECS.slam;
  const zone = TEXT_ZONES[position];
  const layout = fitHookText({
    text,
    spec,
    fontFamily,
    fontWeight,
    letterSpacing,
    zoneHeight: zone.bottom - zone.top,
  });
  const hasText = layout.lines.length > 0;
  const blockHeight = layout.blockHeight;
  const topPx = blockTop(position, blockHeight);
  const headline = layout.fontSize;
  const maxLineWidth = layout.maxLineWidth;
  const textBottom = topPx + blockHeight;

  // --- art clusters. Each cluster is built to bleed past the frame so it still
  // fills the screen when nudged away from tall text. For short text the
  // cluster is pulled close to the text so there is never a dead band. ---
  const UPPER_ART_TOP = 600; // top of the yellow ring in the upper cluster
  const LOWER_ART_BOTTOM = 1299; // bottom of the orange bar in the lower cluster
  const CENTER_TOP_BOTTOM = 780;
  const CENTER_BOTTOM_TOP = 1190;
  const artShift =
    position === "upper"
      ? clamp(textBottom + 30 - UPPER_ART_TOP, 0, 480)
      : position === "lower"
        ? -clamp(LOWER_ART_BOTTOM - (topPx - 30), 0, 560)
        : 0;
  const centerTopShift =
    position === "center" ? -clamp(CENTER_TOP_BOTTOM - (topPx - 30), 0, 340) : 0;
  const centerBottomShift =
    position === "center"
      ? clamp(textBottom + 30 - CENTER_BOTTOM_TOP, 0, 360)
      : 0;

  // --- timing ---
  const bgIn = easeOutCubic(clamp01(u / 0.55));
  const bgScale = lerp(0.9, 1, bgIn);
  const textSpring = springAt(u, fps, {damping: 13, mass: 0.8, stiffness: 200});
  const textScale = lerp(1.45, 1, textSpring);
  const textY = lerp(-96, 0, textSpring) - 16 * exit;
  const textOpacity = clamp01(u / 0.045);

  // Corner starburst. It sits above the text in the free top-right corner (never
  // behind the letters): its bottom edge is 20px above the top of the block.
  const starR = clamp(headline * 0.92, 110, 160);
  const starX = 940;
  const starY = topPx - 20 - starR;
  const burstSpring = springAt(u - 0.14, fps, {
    damping: 12,
    mass: 0.6,
    stiffness: 190,
  });
  const starScale = 0.16 + 0.84 * burstSpring;
  const starRotate =
    -20 +
    12 * easeOutCubic(clamp01((u - 0.14) / 0.5)) +
    5 * Math.sin(u * 0.7 + 0.5);
  const innerScale =
    0.2 +
    0.8 *
      springAt(u - 0.18, fps, {damping: 11, mass: 0.55, stiffness: 200});
  const innerRotate =
    14 -
    12 * easeOutCubic(clamp01((u - 0.18) / 0.5)) -
    7 * Math.sin(u * 0.6 + 1.2);

  // Underline + dot under the block, landing with the text.
  const barP = easeOutCubic(clamp01((u - 0.2) / 0.35));
  const barW = clamp(maxLineWidth * 0.42, 200, 360);
  const barY = Math.min(textBottom + 24, 1648);
  const dotSpring = springAt(u - 0.42, fps, {
    damping: 11,
    mass: 0.5,
    stiffness: 200,
  });
  const dotScale = clamp(dotSpring, 0, 1.2);

  const d1 = drift(u, 0.2, 13, 9);
  const d2 = drift(u, 1.1, 11, 8);
  const d3 = drift(u, 2.3, 9, 7);
  const bgT = (d: Drift): string =>
    `translate(${d.dx.toFixed(2)}px, ${d.dy.toFixed(2)}px) scale(${bgScale.toFixed(4)})`;

  const backdrop = (
    <>
      {position === "upper" ? (
        <ArtShift y={artShift}>
          <Ring
            cx={840}
            cy={1100}
            d={1000}
            thickness={44}
            color={art.artA}
            transform={bgT(d2)}
          />
          <Disc cx={880} cy={1210} d={640} color={art.artB} transform={bgT(d1)} />
          <Bar
            x={-220}
            y={1280}
            w={1120}
            h={280}
            color={art.artA}
            rotate={-8}
            radius={30}
            transform={bgT(d3)}
          />
          <Bar
            x={-90}
            y={1650}
            w={820}
            h={92}
            color={art.artB}
            rotate={-8}
            radius={46}
            transform={bgT(d1)}
          />
          <Bar
            x={-60}
            y={1810}
            w={1020}
            h={86}
            color={art.artA}
            rotate={-4}
            radius={43}
            transform={bgT(d2)}
          />
        </ArtShift>
      ) : position === "lower" ? (
        <ArtShift y={artShift}>
          <Ring
            cx={220}
            cy={790}
            d={1000}
            thickness={44}
            color={art.artA}
            transform={bgT(d2)}
          />
          <Disc cx={150} cy={870} d={620} color={art.artB} transform={bgT(d1)} />
          <Bar
            x={250}
            y={150}
            w={1140}
            h={280}
            color={art.artA}
            rotate={7}
            radius={30}
            transform={bgT(d3)}
          />
          <Bar
            x={520}
            y={0}
            w={860}
            h={90}
            color={art.artB}
            rotate={7}
            radius={45}
            transform={bgT(d1)}
          />
          <Bar
            x={280}
            y={-66}
            w={1020}
            h={86}
            color={art.artA}
            rotate={7}
            radius={43}
            transform={bgT(d2)}
          />
          <Bar
            x={60}
            y={1190}
            w={760}
            h={76}
            color={art.artB}
            rotate={5}
            radius={38}
            transform={bgT(d3)}
          />
        </ArtShift>
      ) : (
        <>
          <ArtShift y={centerTopShift}>
            <Ring
              cx={900}
              cy={500}
              d={560}
              thickness={34}
              color={art.artA}
              transform={bgT(d2)}
            />
            <Disc cx={900} cy={500} d={280} color={art.artB} transform={bgT(d1)} />
            <Bar
              x={-180}
              y={360}
              w={760}
              h={110}
              color={art.artA}
              rotate={4}
              radius={26}
              transform={bgT(d3)}
            />
          </ArtShift>
          <ArtShift y={centerBottomShift}>
            <Ring
              cx={900}
              cy={1500}
              d={620}
              thickness={40}
              color={art.artA}
              transform={bgT(d2)}
            />
            <Disc cx={880} cy={1480} d={360} color={art.artB} transform={bgT(d1)} />
            <Bar
              x={-160}
              y={1300}
              w={960}
              h={92}
              color={art.artB}
              rotate={-6}
              radius={46}
              transform={bgT(d3)}
            />
            <Bar
              x={-80}
              y={1780}
              w={1080}
              h={110}
              color={art.artA}
              rotate={-5}
              radius={45}
              transform={bgT(d2)}
            />
          </ArtShift>
        </>
      )}
    </>
  );

  if (!hasText) {
    return (
      <>
        {backdrop}
        <Vignette />
        <Grain />
      </>
    );
  }

  const plate = plateGeometry(SAFE_AREA.x, topPx, blockHeight);

  return (
    <>
      {backdrop}
      <Vignette />

      {/* Corner starburst: an ink backing (so it stays crisp where it sits over
          the background art), a bright outer star and a darker inner one,
          turned a little, popping in with the text landing. */}
      <Burst
        cx={starX}
        cy={starY}
        radius={starR * 1.1}
        color={art.ink}
        spikes={14}
        innerRatio={0.64}
        rotate={starRotate}
        scale={starScale}
      />
      <Burst
        cx={starX}
        cy={starY}
        radius={starR}
        color={art.starOuter}
        spikes={14}
        innerRatio={0.64}
        rotate={starRotate}
        scale={starScale}
      />
      <Burst
        cx={starX}
        cy={starY}
        radius={starR * 0.58}
        color={art.starInner}
        spikes={14}
        innerRatio={0.62}
        rotate={innerRotate}
        scale={innerScale}
      />

      {/* Paper plate behind the words when the text colour is too dark for ink. */}
      {art.needsPlate ? (
        <div
          style={{
            position: "absolute",
            left: plate.left,
            top: plate.top,
            width: maxLineWidth + 56,
            height: plate.height,
            background: art.paper,
            borderRadius: 8,
            boxShadow: `14px 16px 0 ${art.ink}`,
            transform: "rotate(-1.2deg)",
            transformOrigin: "left top",
          }}
        >
          <div
            style={{
              position: "absolute",
              right: -12,
              bottom: -12,
              width: 44,
              height: 44,
              borderRadius: 12,
              background: art.starOuter,
              transform: "rotate(9deg)",
            }}
          />
        </div>
      ) : null}

      {/* The text: one spring on the whole block slams it in from oversized and
          high, overshooting slightly, then settling. Each explicit line has its
          own font size. */}
      <div
        style={{
          position: "absolute",
          left: SAFE_AREA.x,
          top: topPx,
          width: 840,
          height: blockHeight,
          display: "flex",
          flexDirection: "column",
          fontFamily,
          fontWeight,
          letterSpacing,
          color: textColor,
          opacity: textOpacity,
          transform: `translateY(${textY.toFixed(2)}px) scale(${textScale.toFixed(4)})`,
          transformOrigin: "left center",
        }}
      >
        {layout.lines.map((line, index) => (
          <TextRow key={index} line={line} gapEm={layout.gapEm} />
        ))}
      </div>

      {/* Underline bar + dot, drawn under the block. */}
      <div
        style={{
          position: "absolute",
          left: SAFE_AREA.x,
          top: barY,
          width: barW,
          height: 16,
          borderRadius: 8,
          background: art.artA,
          transform: `scaleX(${barP.toFixed(4)})`,
          transformOrigin: "left center",
          boxShadow: `0 8px 20px ${withAlpha(art.ink, 0.35)}`,
        }}
      />
      <Disc
        cx={SAFE_AREA.x + barW + 26}
        cy={barY + 8}
        d={26}
        color={art.artB}
        transform={`scale(${dotScale.toFixed(4)})`}
      />

      <Grain />
    </>
  );
};

/* -------------------------------------------------------------------------- */
/* Style 2: slide                                                              */
/* -------------------------------------------------------------------------- */

const SlideCard: React.FC<CardProps> = ({
  text,
  color,
  position,
  u,
  fps,
  exit,
  palette,
  font,
}) => {
  const fontFamily = FONT_STACK[font];
  const fontWeight = weightFor(font, "slide");
  const letterSpacing = trackingFor(font, "slide");
  const textColor = resolveColor(color, palette);
  const art = artColours(palette, textColor);
  const spec = STYLE_SPECS.slide;
  const zone = TEXT_ZONES[position];
  const layout = fitHookText({
    text,
    spec,
    fontFamily,
    fontWeight,
    letterSpacing,
    zoneHeight: zone.bottom - zone.top,
  });
  const hasText = layout.lines.length > 0;
  const blockHeight = layout.blockHeight;
  const topPx = blockTop(position, blockHeight);
  const maxLineWidth = layout.maxLineWidth;
  const textLeft = 156;
  const textBottom = topPx + blockHeight;

  // --- panels: each slides in from its side with a gently overshooting
  // spring, then floats a little. ---
  const sA = springAt(u - 0.03, fps, {damping: 16, mass: 0.9, stiffness: 110});
  const sB = springAt(u - 0.1, fps, {damping: 16, mass: 0.9, stiffness: 110});
  const sC = springAt(u - 0.16, fps, {damping: 14, mass: 0.7, stiffness: 130});
  const slideX = (s: number, dir: -1 | 1, distance = 1400): string =>
    ((1 - s) * dir * distance + exit * dir * 320).toFixed(2);
  const wob = (phase: number): number => Math.sin(u * 0.42 + phase) * 7;
  const panelShadow = `0 28px 60px ${withAlpha(art.ink, 0.42)}`;
  const ringT = (spin: number): string =>
    `translate(${((1 - sC) * 150).toFixed(2)}px, ${((1 - sC) * -70).toFixed(2)}px) rotate(${(u * 8 + spin).toFixed(1)}deg) scale(${lerp(0.55, 1, clamp(sC, 0, 1.2)).toFixed(4)})`;
  const discT = (): string =>
    `scale(${lerp(0.3, 1, clamp(sC, 0, 1.2)).toFixed(4)})`;

  // Text lines: alternate from left/right with a small overshoot, staggered.
  const lineDelay = (index: number): number => 0.14 + index * 0.07;
  const lineDir = (index: number): -1 | 1 => (index % 2 === 0 ? -1 : 1);

  const railSpring = springAt(u - 0.08, fps, {
    damping: 15,
    mass: 0.8,
    stiffness: 160,
  });
  const railGrow = Math.max(0, railSpring);
  const dotSpring = springAt(u - 0.12, fps, {
    damping: 11,
    mass: 0.5,
    stiffness: 200,
  });
  const dotScale = clamp(dotSpring, 0, 1.2);

  // --- art clusters nudged to hug the text (same idea as slam). ---
  const UPPER_ART_TOP = 610;
  const LOWER_ART_BOTTOM = 1280;
  const CENTER_TOP_BOTTOM = 700;
  const CENTER_BOTTOM_TOP = 1140;
  const artShift =
    position === "upper"
      ? clamp(textBottom + 30 - UPPER_ART_TOP, 0, 480)
      : position === "lower"
        ? -clamp(LOWER_ART_BOTTOM - (topPx - 30), 0, 560)
        : 0;
  const centerTopShift =
    position === "center"
      ? -clamp(CENTER_TOP_BOTTOM - (topPx - 30), 0, 300)
      : 0;
  const centerBottomShift =
    position === "center"
      ? clamp(textBottom + 30 - CENTER_BOTTOM_TOP, 0, 360)
      : 0;

  const backdrop = (
    <>
      {position === "upper" ? (
        <ArtShift y={artShift}>
          {/* ring + dot first so the slabs tuck under them */}
          <Ring
            cx={880}
            cy={760}
            d={300}
            thickness={14}
            color={art.paper}
            transform={ringT(0)}
          />
          <Disc cx={880} cy={760} d={78} color={art.artB} transform={discT()} />

          <Bar
            x={-180}
            y={860}
            w={1420}
            h={340}
            color={art.artA}
            rotate={-7}
            radius={24}
            boxShadow={panelShadow}
            transform={`translateX(${slideX(sA, -1)}px) translateY(${wob(0.3).toFixed(2)}px)`}
          />
          <Bar
            x={120}
            y={912}
            w={560}
            h={28}
            color={art.paper}
            rotate={-7}
            radius={14}
            opacity={0.92}
            transform={`translateX(${slideX(sA, -1)}px) translateY(${wob(0.3).toFixed(2)}px)`}
          />
          <Bar
            x={-100}
            y={1240}
            w={1400}
            h={290}
            color={art.artB}
            rotate={5}
            radius={24}
            boxShadow={panelShadow}
            transform={`translateX(${slideX(sB, 1)}px) translateY(${wob(1.2).toFixed(2)}px)`}
          />
          <Bar
            x={380}
            y={1305}
            w={500}
            h={24}
            color={art.paper}
            rotate={5}
            radius={12}
            opacity={0.92}
            transform={`translateX(${slideX(sB, 1)}px) translateY(${wob(1.2).toFixed(2)}px)`}
          />
          <Bar
            x={-120}
            y={1580}
            w={1380}
            h={320}
            color={art.artA}
            rotate={-5}
            radius={24}
            boxShadow={panelShadow}
            transform={`translateX(${slideX(sC, -1)}px) translateY(${wob(2.3).toFixed(2)}px)`}
          />
          <Bar
            x={280}
            y={1640}
            w={520}
            h={24}
            color={art.paper}
            rotate={-5}
            radius={12}
            opacity={0.92}
            transform={`translateX(${slideX(sC, -1)}px) translateY(${wob(2.3).toFixed(2)}px)`}
          />
        </ArtShift>
      ) : position === "lower" ? (
        <ArtShift y={artShift}>
          <Ring
            cx={880}
            cy={1130}
            d={300}
            thickness={14}
            color={art.paper}
            transform={ringT(0)}
          />
          <Disc cx={880} cy={1130} d={78} color={art.artB} transform={discT()} />

          <Bar
            x={-120}
            y={-90}
            w={1400}
            h={250}
            color={art.artB}
            rotate={-6}
            radius={24}
            boxShadow={panelShadow}
            transform={`translateX(${slideX(sB, 1)}px) translateY(${wob(0.3).toFixed(2)}px)`}
          />
          <Bar
            x={360}
            y={-38}
            w={500}
            h={22}
            color={art.paper}
            rotate={-6}
            radius={11}
            opacity={0.92}
            transform={`translateX(${slideX(sB, 1)}px) translateY(${wob(0.3).toFixed(2)}px)`}
          />
          <Bar
            x={-180}
            y={160}
            w={1420}
            h={330}
            color={art.artA}
            rotate={5}
            radius={24}
            boxShadow={panelShadow}
            transform={`translateX(${slideX(sA, -1)}px) translateY(${wob(1.2).toFixed(2)}px)`}
          />
          <Bar
            x={200}
            y={216}
            w={580}
            h={28}
            color={art.paper}
            rotate={5}
            radius={14}
            opacity={0.92}
            transform={`translateX(${slideX(sA, -1)}px) translateY(${wob(1.2).toFixed(2)}px)`}
          />
          <Bar
            x={-80}
            y={560}
            w={1380}
            h={300}
            color={art.artB}
            rotate={-4}
            radius={24}
            boxShadow={panelShadow}
            transform={`translateX(${slideX(sC, 1)}px) translateY(${wob(2.3).toFixed(2)}px)`}
          />
          <Bar
            x={300}
            y={620}
            w={520}
            h={24}
            color={art.paper}
            rotate={-4}
            radius={12}
            opacity={0.92}
            transform={`translateX(${slideX(sC, 1)}px) translateY(${wob(2.3).toFixed(2)}px)`}
          />
        </ArtShift>
      ) : (
        <>
          <ArtShift y={centerTopShift}>
            <Ring
              cx={880}
              cy={560}
              d={280}
              thickness={12}
              color={art.paper}
              transform={ringT(0)}
            />
            <Disc cx={880} cy={560} d={68} color={art.artB} transform={discT()} />
            <Bar
              x={-160}
              y={-80}
              w={1400}
              h={260}
              color={art.artA}
              rotate={5}
              radius={24}
              boxShadow={panelShadow}
              transform={`translateX(${slideX(sA, -1)}px) translateY(${wob(0.3).toFixed(2)}px)`}
            />
            <Bar
              x={200}
              y={-26}
              w={520}
              h={24}
              color={art.paper}
              rotate={5}
              radius={12}
              opacity={0.92}
              transform={`translateX(${slideX(sA, -1)}px) translateY(${wob(0.3).toFixed(2)}px)`}
            />
            <Bar
              x={150}
              y={110}
              w={1140}
              h={200}
              color={art.artB}
              rotate={-4}
              radius={24}
              boxShadow={panelShadow}
              transform={`translateX(${slideX(sB, 1)}px) translateY(${wob(1.2).toFixed(2)}px)`}
            />
            <Bar
              x={420}
              y={154}
              w={420}
              h={18}
              color={art.paper}
              rotate={-4}
              radius={9}
              opacity={0.92}
              transform={`translateX(${slideX(sB, 1)}px) translateY(${wob(1.2).toFixed(2)}px)`}
            />
          </ArtShift>
          <ArtShift y={centerBottomShift}>
            <Ring
              cx={880}
              cy={1270}
              d={260}
              thickness={12}
              color={art.paper}
              transform={ringT(0)}
            />
            <Disc cx={880} cy={1270} d={64} color={art.artB} transform={discT()} />
            <Bar
              x={-140}
              y={1360}
              w={1400}
              h={280}
              color={art.artB}
              rotate={-5}
              radius={24}
              boxShadow={panelShadow}
              transform={`translateX(${slideX(sB, -1)}px) translateY(${wob(2.2).toFixed(2)}px)`}
            />
            <Bar
              x={320}
              y={1424}
              w={520}
              h={24}
              color={art.paper}
              rotate={-5}
              radius={12}
              opacity={0.92}
              transform={`translateX(${slideX(sB, -1)}px) translateY(${wob(2.2).toFixed(2)}px)`}
            />
            <Bar
              x={130}
              y={1680}
              w={1140}
              h={200}
              color={art.artA}
              rotate={4}
              radius={24}
              boxShadow={panelShadow}
              transform={`translateX(${slideX(sA, 1)}px) translateY(${wob(3.0).toFixed(2)}px)`}
            />
            <Bar
              x={400}
              y={1724}
              w={420}
              h={18}
              color={art.paper}
              rotate={4}
              radius={9}
              opacity={0.92}
              transform={`translateX(${slideX(sA, 1)}px) translateY(${wob(3.0).toFixed(2)}px)`}
            />
          </ArtShift>
        </>
      )}
    </>
  );

  if (!hasText) {
    return (
      <>
        {backdrop}
        <Vignette />
        <Grain />
      </>
    );
  }

  return (
    <>
      {backdrop}
      <Vignette />

      {/* Paper slab behind the text when the text colour needs it. */}
      {art.needsPlate ? (
        <div
          style={{
            position: "absolute",
            left: 96,
            top: topPx - 26,
            width: maxLineWidth + 96,
            height: blockHeight + 52,
            background: art.paper,
            borderRadius: 10,
            boxShadow: `14px 16px 0 ${art.ink}`,
            transform: "rotate(-1.1deg)",
            transformOrigin: "left top",
          }}
        >
          <div
            style={{
              position: "absolute",
              right: 14,
              top: 14,
              width: 26,
              height: 26,
              borderRadius: 7,
              background: art.starOuter,
              transform: "rotate(12deg)",
            }}
          />
        </div>
      ) : null}

      {/* Text lines: each line slides in from its own side with a spring. */}
      <div
        style={{
          position: "absolute",
          left: textLeft,
          top: topPx,
          width: 804,
          height: blockHeight,
          fontFamily,
          fontWeight,
          letterSpacing,
          color: textColor,
        }}
      >
        {layout.lines.map((line, index) => {
          const dir = lineDir(index);
          const s = springAt(u - lineDelay(index), fps, {
            damping: 14,
            mass: 0.7,
            stiffness: 150,
          });
          const x = (1 - s) * dir * 130 + exit * dir * 60;
          const opacity = clamp01((u - (lineDelay(index) - 0.02)) / 0.1);
          return (
            <div
              key={index}
              style={{
                position: "absolute",
                left: 0,
                top: line.top,
                width: 804,
                height: line.lineHeightPx,
                opacity,
                transform: `translateX(${x.toFixed(2)}px)`,
              }}
            >
              <TextRow line={line} gapEm={layout.gapEm} />
            </div>
          );
        })}
      </div>

      {/* Accent rail down the left of the block + a marker square above it. */}
      <Bar
        x={120}
        y={topPx}
        w={18}
        h={Math.max(blockHeight, 1)}
        color={art.artA}
        radius={9}
        transform={`scaleY(${railGrow.toFixed(4)})`}
        boxShadow={`0 8px 22px ${withAlpha(art.ink, 0.35)}`}
      />
      <Disc
        cx={129}
        cy={topPx - 20}
        d={20}
        color={art.starOuter}
        transform={`scale(${dotScale.toFixed(4)})`}
      />

      <Grain />
    </>
  );
};

/* -------------------------------------------------------------------------- */
/* Style 3: pop                                                                */
/* -------------------------------------------------------------------------- */

type ConfettiKind = "plus" | "ring" | "disc" | "star" | "diamond";

/** A small decorative shape (no text) that bobs and pops in. */
const ConfettiShape: React.FC<{
  kind: ConfettiKind;
  color: string;
  size: number;
}> = ({kind, color, size}) => {
  if (kind === "disc") {
    return (
      <div
        style={{
          width: size,
          height: size,
          borderRadius: "50%",
          background: color,
        }}
      />
    );
  }
  if (kind === "diamond") {
    return (
      <div
        style={{
          width: size * 0.68,
          height: size * 0.68,
          borderRadius: size * 0.12,
          background: color,
          transform: "rotate(45deg)",
        }}
      />
    );
  }
  if (kind === "plus") {
    return (
      <svg width={size} height={size} viewBox="-50 -50 100 100">
        <rect x={-50} y={-11} width={100} height={22} rx={11} fill={color} />
        <rect x={-11} y={-50} width={22} height={100} rx={11} fill={color} />
      </svg>
    );
  }
  if (kind === "ring") {
    return (
      <svg width={size} height={size} viewBox="-50 -50 100 100">
        <circle r={37} fill="none" stroke={color} strokeWidth={17} />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="-50 -50 100 100">
      <polygon
        points={starPoints(5, 48, 21)}
        fill={color}
        transform="rotate(-90)"
      />
    </svg>
  );
};

const PopCard: React.FC<CardProps> = ({
  text,
  color,
  position,
  total,
  u,
  fps,
  exit,
  palette,
  font,
}) => {
  const fontFamily = FONT_STACK[font];
  const fontWeight = weightFor(font, "pop");
  const letterSpacing = trackingFor(font, "pop");
  const textColor = resolveColor(color, palette);
  const art = artColours(palette, textColor);
  const spec = STYLE_SPECS.pop;
  const zone = TEXT_ZONES[position];
  const layout = fitHookText({
    text,
    spec,
    fontFamily,
    fontWeight,
    letterSpacing,
    zoneHeight: zone.bottom - zone.top,
  });
  const hasText = layout.lines.length > 0;
  const blockHeight = layout.blockHeight;
  // For the lower position the block is raised so it is centred on the burst
  // (y=1160): the whole text sits inside the burst's solid dark centre, clear of
  // the star's points and of the platform's bottom UI. The bottom edge is still
  // ~600px above the frame bottom. Upper and center keep their zone positions.
  const topPx =
    position === "lower"
      ? 1160 - blockHeight / 2
      : blockTop(position, blockHeight);
  const maxLineWidth = layout.maxLineWidth;
  const blockW = Math.max(maxLineWidth, 1);
  const leftPx = 540 - blockW / 2;
  const textBottom = topPx + blockHeight;

  // Words pop in one after another. For the 4s preview this is a relaxed
  // 0.075s between words; on a short 2.1s card the stagger shrinks so the last
  // word still lands before the exit begins.
  const exitStart = total - EXIT_START_BEFORE_END;
  const staggerBudget = Math.max(0.05, exitStart - 0.14 - 0.3);
  const stagger = clamp(
    staggerBudget / Math.max(1, layout.wordCount - 1),
    0.02,
    0.075,
  );

  // Big sunburst behind the text. Its centre sits between the text and the free
  // half of the frame. The "solid dark centre" is a plain disc sized to contain
  // the WHOLE text block (with room for the words' springy pop and their
  // shadow); the bright star only shows as spikes outside that disc. So no
  // jagged star edge — and no star point — can ever sit behind the letters, for
  // any position or text length.
  const burstCy = position === "upper" ? 760 : position === "lower" ? 1160 : 960;
  // When a paper plate goes behind the text (dark text colours), the disc is
  // big enough to hold the plate too, so nothing sticks across the star edge.
  const plateX = art.needsPlate ? 52 : 0;
  const plateY = art.needsPlate ? 40 : 0;
  const reachX =
    (Math.max(maxLineWidth, 1) / 2 + plateX) * 1.06 + 12;
  const reachY =
    Math.max(
      Math.abs(topPx - burstCy),
      Math.abs(topPx + blockHeight - burstCy),
    ) +
    plateY +
    12;
  const discR = Math.sqrt(reachX * reachX + reachY * reachY) * 1.04;
  const burstR = clamp(discR * 1.34, 520, 820);
  const burstSpring = springAt(u - 0.04, fps, {
    damping: 12,
    mass: 0.9,
    stiffness: 140,
  });
  const burstScale = lerp(0.22, 1, burstSpring) + 0.012 * Math.sin(u * 1.3);
  const burstRotate = -14 + 9 * Math.sin(u * 0.55 + 0.3);
  const innerSpring = springAt(u - 0.05, fps, {
    damping: 13,
    mass: 0.6,
    stiffness: 180,
  });
  const innerScale = lerp(0.3, 1, innerSpring);

  // The words sit on top of the disc, so pick tones that keep them readable:
  // if the normal bright art colour is too close to the text colour, darken it;
  // the centre disc is always a darker shade of the outer star.
  const popOuter =
    contrastRatio(textColor, art.starOuter) >= 2.8
      ? art.starOuter
      : mixHex(art.starOuter, art.ink, 0.4);
  const popInner = mixHex(popOuter, art.ink, 0.42);

  const squiggleW = clamp(maxLineWidth, 240, 680);
  const squiggleY = Math.min(textBottom + 44, 1648);
  const squiggleP = easeOutCubic(clamp01((u - 0.46) / 0.42));

  const farSpring = springAt(u - 0.16, fps, {
    damping: 12,
    mass: 0.6,
    stiffness: 180,
  });
  const farScale = clamp(farSpring, 0, 1.2);
  const farRotate = u * 7;
  const far2Spring = springAt(u - 0.22, fps, {
    damping: 11,
    mass: 0.5,
    stiffness: 190,
  });
  const far2Scale = clamp(far2Spring, 0, 1.25);

  // Hard offset shadow only (a sticker drop, no soft blur); the words read
  // cleanly over the dark centre disc (or the paper plate) and the card.
  const textShadow = art.needsPlate
    ? `0 0.03em 0 ${withAlpha(art.ink, 0.22)}`
    : `0 0.06em 0 ${art.ink}`;

  // Confetti sits in the side gutters and above/below the block, so it never
  // lands on the words themselves.
  type Confetti = {
    x: number;
    y: number;
    kind: ConfettiKind;
    color: string;
    size: number;
    rot: number;
    phase: number;
  };
  const confettiBase: Confetti[] = [
    {x: 72, y: topPx + blockHeight * 0.1, kind: "plus", color: art.artA, size: 42, rot: 12, phase: 0.3},
    {x: 86, y: topPx + blockHeight * 0.5, kind: "disc", color: art.artB, size: 34, rot: 0, phase: 1.1},
    {x: 68, y: topPx + blockHeight * 0.88, kind: "star", color: art.paper, size: 44, rot: -14, phase: 2.0},
    {x: 1006, y: topPx + blockHeight * 0.16, kind: "ring", color: art.artA, size: 56, rot: 0, phase: 0.8},
    {x: 1000, y: topPx + blockHeight * 0.58, kind: "diamond", color: art.artB, size: 32, rot: 18, phase: 1.7},
    {x: 1016, y: topPx + blockHeight * 0.9, kind: "plus", color: art.paper, size: 34, rot: -10, phase: 2.6},
    {x: 300, y: topPx - 42, kind: "star", color: art.artA, size: 52, rot: 9, phase: 0.5},
    {x: 780, y: topPx - 38, kind: "disc", color: art.artB, size: 38, rot: 0, phase: 1.4},
    {x: 360, y: topPx + blockHeight + 84, kind: "plus", color: art.artB, size: 38, rot: 8, phase: 2.2},
    {x: 760, y: topPx + blockHeight + 88, kind: "ring", color: art.artA, size: 48, rot: 0, phase: 3.0},
  ];
  const confetti: Confetti[] = confettiBase.map((piece) => ({
    ...piece,
    x: clamp(piece.x, 52, 1028),
    y: clamp(piece.y, 84, 1830),
  }));

  const farShapes = (
    <>
      {position === "upper" ? (
        <>
          <Ring
            cx={900}
            cy={1640}
            d={380}
            thickness={14}
            color={art.artA}
            transform={`rotate(${farRotate.toFixed(1)}deg) scale(${farScale.toFixed(4)})`}
          />
          <Disc
            cx={900}
            cy={1640}
            d={150}
            color={art.artB}
            transform={`scale(${far2Scale.toFixed(4)})`}
          />
        </>
      ) : position === "lower" ? (
        <>
          <Ring
            cx={160}
            cy={320}
            d={380}
            thickness={14}
            color={art.artA}
            transform={`rotate(${farRotate.toFixed(1)}deg) scale(${farScale.toFixed(4)})`}
          />
          <Disc
            cx={160}
            cy={320}
            d={150}
            color={art.artB}
            transform={`scale(${far2Scale.toFixed(4)})`}
          />
        </>
      ) : (
        <>
          <Ring
            cx={930}
            cy={1600}
            d={340}
            thickness={14}
            color={art.artA}
            transform={`rotate(${farRotate.toFixed(1)}deg) scale(${farScale.toFixed(4)})`}
          />
          <Disc
            cx={930}
            cy={1600}
            d={130}
            color={art.artB}
            transform={`scale(${far2Scale.toFixed(4)})`}
          />
          <Ring
            cx={150}
            cy={360}
            d={300}
            thickness={14}
            color={art.artA}
            transform={`rotate(${(-farRotate).toFixed(1)}deg) scale(${farScale.toFixed(4)})`}
          />
          <Disc
            cx={150}
            cy={360}
            d={112}
            color={art.artB}
            transform={`scale(${far2Scale.toFixed(4)})`}
          />
        </>
      )}
    </>
  );

  if (!hasText) {
    return (
      <>
        {farShapes}
        <Burst
          cx={540}
          cy={burstCy}
          radius={burstR}
          color={popOuter}
          spikes={16}
          innerRatio={0.64}
          rotate={burstRotate}
          scale={burstScale}
        />
        <Disc
          cx={540}
          cy={burstCy}
          d={discR * 2}
          color={popInner}
          transform={`scale(${innerScale.toFixed(4)})`}
        />
        <Vignette strength={0.34} />
        <Grain />
      </>
    );
  }

  return (
    <>
      {farShapes}

      {/* Dashed orbit ring, then the sunburst: a bright spiky star with a solid
          dark disc laid over its centre. The disc carries the text; the star's
          points only ring the outside, so they never cut across the letters. */}
      <Ring
        cx={540}
        cy={burstCy}
        d={burstR * 2.3}
        thickness={7}
        color={art.paper}
        dashed
        opacity={0.3}
        transform={`rotate(${(u * 7).toFixed(1)}deg) scale(${clamp(burstScale, 0, 1.2).toFixed(4)})`}
      />
      <Burst
        cx={540}
        cy={burstCy}
        radius={burstR}
        color={popOuter}
        spikes={16}
        innerRatio={0.62}
        rotate={burstRotate}
        scale={burstScale}
      />
      <Disc
        cx={540}
        cy={burstCy}
        d={discR * 2}
        color={popInner}
        transform={`scale(${innerScale.toFixed(4)})`}
      />
      <Vignette strength={0.34} />

      {/* Paper sticker behind the text when the text colour needs it. */}
      {art.needsPlate ? (
        <>
          <div
            style={{
              position: "absolute",
              left: leftPx - 50,
              top: topPx - 34,
              width: blockW + 100,
              height: blockHeight + 72,
              borderRadius: 42,
              background: art.starOuter,
              transform: "translate(14px, 16px) rotate(-0.8deg)",
              opacity: clamp01(u / 0.12),
            }}
          />
          <div
            style={{
              position: "absolute",
              left: leftPx - 50,
              top: topPx - 34,
              width: blockW + 100,
              height: blockHeight + 72,
              borderRadius: 42,
              background: art.paper,
              boxShadow: `0 16px 36px ${withAlpha(art.ink, 0.4)}`,
              transform: `rotate(-2.2deg) scale(${lerp(0.9, 1, easeOutCubic(clamp01(u / 0.3))).toFixed(4)})`,
              opacity: clamp01(u / 0.12),
            }}
          />
        </>
      ) : null}

      {/* Drawn-on wavy underline below the block. */}
      <Squiggle
        x0={540 - squiggleW / 2}
        x1={540 + squiggleW / 2}
        y={squiggleY}
        amplitude={13}
        waves={5}
        color={popOuter}
        width={11}
        progress={squiggleP}
      />

      {/* The text: every word springs in on its own, in reading order. */}
      <div
        style={{
          position: "absolute",
          left: leftPx,
          top: topPx,
          width: blockW,
          height: blockHeight,
          fontFamily,
          fontWeight,
          letterSpacing,
          color: textColor,
          textShadow,
          transform: `translateY(${(-12 * exit).toFixed(2)}px)`,
        }}
      >
        {layout.lines.map((line, lineIndex) => (
          <div
            key={lineIndex}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              height: line.lineHeightPx,
              fontSize: line.fontSize,
              lineHeight: `${line.lineHeightPx}px`,
              whiteSpace: "nowrap",
            }}
          >
            {line.words.map((word, wordOnLine) => {
              const delay = 0.12 + word.wordIndex * stagger;
              const s = springAt(u - delay, fps, {
                damping: 10,
                mass: 0.6,
                stiffness: 170,
              });
              const scale = lerp(0.3, 1, s);
              const y = lerp(46, 0, s);
              const rotStart =
                (seededRandom(word.wordIndex * 7.3 + 1.7) * 2 - 1) * 11;
              const rot = lerp(rotStart, 0, s);
              const opacity = clamp01((u - delay) / 0.055);
              return (
                <span
                  key={wordOnLine}
                  style={{
                    display: "inline-block",
                    marginLeft:
                      wordOnLine > 0 && word.spaceBefore
                        ? line.fontSize * layout.gapEm
                        : 0,
                    lineHeight: `${line.lineHeightPx}px`,
                    whiteSpace: "nowrap",
                    opacity,
                    transform: `translateY(${y.toFixed(2)}px) scale(${Math.max(0, scale).toFixed(4)}) rotate(${rot.toFixed(2)}deg)`,
                    transformOrigin: "center center",
                  }}
                >
                  {word.text}
                </span>
              );
            })}
          </div>
        ))}
      </div>

      {/* Confetti: each piece pops in with a spring, then bobs gently. */}
      {confetti.map((piece, index) => {
        const delay = 0.2 + index * 0.032;
        const s = springAt(u - delay, fps, {
          damping: 11,
          mass: 0.5,
          stiffness: 180,
        });
        const pop = clamp(s, 0, 1.3);
        const bob = Math.sin(u * 1.25 + piece.phase * 2) * 5;
        const bobX = Math.cos(u * 0.9 + piece.phase) * 3;
        return (
          <div
            key={index}
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              opacity: clamp01((u - delay) / 0.07),
              transform: `translate(${(piece.x + bobX).toFixed(2)}px, ${(piece.y + bob).toFixed(2)}px) rotate(${(piece.rot + (1 - clamp(s, 0, 1)) * -70 + bob * 1.5).toFixed(2)}deg) scale(${pop.toFixed(4)})`,
            }}
          >
            <div
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                transform: "translate(-50%, -50%)",
              }}
            >
              <ConfettiShape
                kind={piece.kind}
                color={piece.color}
                size={piece.size}
              />
            </div>
          </div>
        );
      })}

      <Grain />
    </>
  );
};

/* -------------------------------------------------------------------------- */
/* Style 4: typewriter                                                         */
/* -------------------------------------------------------------------------- */

type TypeChar = {ch: string; isSpace: boolean; itemIndex: number};
type TypeRow = {chars: TypeChar[]};
type TypeItem = {anchorRow: number; anchorIndex: number};

/**
 * Turn fitted lines into a typing sequence. Each real character is one typed
 * step; a space is a step; an explicit newline between paragraphs is a step
 * that only moves the caret to the next line. Hidden characters keep their
 * space, so the text never reflows while it is being typed.
 */
const buildTypeModel = (
  lines: FitLine[],
): {rows: TypeRow[]; items: TypeItem[]} => {
  const rows: TypeRow[] = [];
  const items: TypeItem[] = [];
  lines.forEach((line, rowIndex) => {
    const chars: TypeChar[] = [];
    for (const word of line.words) {
      if (word.spaceBefore && chars.length > 0) {
        chars.push({ch: " ", isSpace: true, itemIndex: -1});
      }
      for (const ch of Array.from(word.text)) {
        chars.push({ch, isSpace: false, itemIndex: -1});
      }
    }
    chars.forEach((char, charIndex) => {
      char.itemIndex = items.length;
      items.push({anchorRow: rowIndex, anchorIndex: charIndex + 1});
    });
    if (line.paragraphEnd && rowIndex < lines.length - 1) {
      items.push({anchorRow: rowIndex + 1, anchorIndex: 0});
    }
    rows.push({chars});
  });
  return {rows, items};
};

const TypewriterCard: React.FC<CardProps> = ({
  text,
  color,
  position,
  total,
  u,
  fps,
  exit,
  palette,
  font,
}) => {
  const fontFamily = FONT_STACK[font];
  const fontWeight = weightFor(font, "typewriter");
  const letterSpacing = trackingFor(font, "typewriter");
  const textColor = resolveColor(color, palette);
  const art = artColours(palette, textColor);
  const spec = STYLE_SPECS.typewriter;
  const zone = TEXT_ZONES[position];
  const layout = fitHookText({
    text,
    spec,
    fontFamily,
    fontWeight,
    letterSpacing,
    zoneHeight: zone.bottom - zone.top,
  });
  const hasText = layout.lines.length > 0;
  const blockHeight = layout.blockHeight;
  const topPx = blockTop(position, blockHeight);
  const maxLineWidth = layout.maxLineWidth;
  const textLeft = 156;
  const textBottom = topPx + blockHeight;

  // --- typing pace ---
  // Target ~18 characters per second (brisk but readable). If the card is
  // short or the text long, the pace speeds up just enough to finish at least
  // 0.2s before the exit begins, so the caret always gets a moment to settle.
  const model = buildTypeModel(layout.lines);
  const totalSteps = model.items.length;
  const exitStart = total - EXIT_START_BEFORE_END;
  const typeStart = Math.min(0.22, Math.max(0.08, exitStart * 0.28));
  const typeEndLimit = Math.max(typeStart + 0.06, exitStart - 0.2);
  const pace = Math.min(
    0.055,
    (typeEndLimit - typeStart) / Math.max(1, totalSteps),
  );
  const typeEnd = typeStart + pace * totalSteps;
  const typed =
    totalSteps === 0 || u < typeStart
      ? 0
      : u >= typeEnd
        ? totalSteps
        : Math.min(totalSteps, Math.floor((u - typeStart) / pace) + 1);
  const anchor =
    typed === 0
      ? {anchorRow: 0, anchorIndex: 0}
      : (model.items[Math.max(0, typed - 1)] ?? {anchorRow: 0, anchorIndex: 0});
  const anchorLine = layout.lines[anchor.anchorRow] ?? layout.lines[0];

  // Caret: solid while typing; after typing finishes it stretches back to its
  // resting height (a little "settle"), then blinks on a 0.72s cycle. Its size
  // follows the line it is on (lines can have different font sizes).
  const caretFs = anchorLine ? anchorLine.fontSize : spec.minFontSize;
  const caretLineH = anchorLine ? anchorLine.lineHeightPx : spec.minFontSize;
  const post = u - typeEnd;
  const settleStretch =
    post > 0 ? 1 + 0.16 * (1 - easeOutCubic(clamp01(post / 0.2))) : 1;
  const blinkPhase = post > 0 ? (post % 0.72) / 0.72 : 0;
  const caretOpacity = post > 0 && blinkPhase >= 0.56 ? 0 : 1;
  const caretW = clamp(caretFs * 0.085, 5, 16);
  const caretH = caretFs * 0.92;
  const caretColor = art.starOuter;

  const caret = (
    <span
      key="caret"
      style={{
        position: "relative",
        display: "inline-block",
        width: 0,
        height: caretLineH,
        flex: "0 0 auto",
      }}
    >
      <span
        style={{
          position: "absolute",
          left: caretFs * 0.045,
          top: (caretLineH - caretH) / 2,
          width: caretW,
          height: caretH,
          borderRadius: Math.min(4, caretW / 2),
          background: caretColor,
          opacity: caretOpacity,
          transform: `scaleY(${settleStretch.toFixed(3)})`,
          transformOrigin: "center center",
        }}
      />
    </span>
  );

  // --- animation for the page furniture ---
  const panelA = springAt(u - 0.05, fps, {
    damping: 16,
    mass: 0.9,
    stiffness: 120,
  });
  const panelB = springAt(u - 0.16, fps, {
    damping: 14,
    mass: 0.8,
    stiffness: 140,
  });
  const accSpring = springAt(u - 0.1, fps, {
    damping: 14,
    mass: 0.7,
    stiffness: 150,
  });
  const accScale = clamp(accSpring, 0, 1.2);
  const slideIn = (s: number, dir: -1 | 1, distance: number): string =>
    ((1 - s) * dir * distance + exit * dir * 220).toFixed(2);
  const wob = (phase: number): number => Math.sin(u * 0.42 + phase) * 6;
  const paperShadow = `16px 18px 0 ${art.ink}`;
  const spineGrow = easeOutCubic(clamp01(u / 0.3));
  const ruleY = Math.min(textBottom + 18, 1652);
  const ruleGrow = easeOutCubic(clamp01((u - 0.2) / 0.5));
  const markerSpring = springAt(u - 0.12, fps, {
    damping: 11,
    mass: 0.5,
    stiffness: 200,
  });
  const markerScale = clamp(markerSpring, 0, 1.2);
  const accT = (phase: number): string =>
    `translate(${((1 - accScale) * 140).toFixed(2)}px, ${((1 - accScale) * -64).toFixed(2)}px) rotate(${(u * 6 + phase).toFixed(1)}deg) scale(${lerp(0.55, 1, accScale).toFixed(4)})`;
  const accDiscT = (): string =>
    `translate(${((1 - accScale) * 140).toFixed(2)}px, ${((1 - accScale) * -64).toFixed(2)}px) scale(${lerp(0.55, 1, accScale).toFixed(4)})`;

  // Panel transforms are shared by each paper sheet and the ink rules drawn on
  // it, so the rules travel with the sheet as it slides in.
  const paperUpper = `translateX(${slideIn(panelA, -1, 1100)}px) translateY(${wob(0.3).toFixed(2)}px)`;
  const paperLower = `translateX(${slideIn(panelB, 1, 1100)}px) translateY(${wob(0.3).toFixed(2)}px)`;
  const paperCenterTop = `translateX(${slideIn(panelA, -1, 1100)}px) translateY(${wob(0.3).toFixed(2)}px)`;
  const paperCenterBottom = `translateX(${slideIn(panelB, 1, 1100)}px) translateY(${wob(2.2).toFixed(2)}px)`;

  // --- art clusters nudged to hug the text. ---
  const UPPER_ART_TOP = 610; // top of the ring above the sheet
  const LOWER_ART_BOTTOM = 1300;
  const CENTER_TOP_BOTTOM = 680;
  const CENTER_BOTTOM_TOP = 1160;
  const artShift =
    position === "upper"
      ? clamp(textBottom + 30 - UPPER_ART_TOP, 0, 480)
      : position === "lower"
        ? -clamp(LOWER_ART_BOTTOM - (topPx - 30), 0, 540)
        : 0;
  const centerTopShift =
    position === "center"
      ? -clamp(CENTER_TOP_BOTTOM - (topPx - 30), 0, 300)
      : 0;
  const centerBottomShift =
    position === "center"
      ? clamp(textBottom + 30 - CENTER_BOTTOM_TOP, 0, 360)
      : 0;

  const sheetRules = (
    x: number,
    startY: number,
    step: number,
    rotate: number,
    transform: string,
    count: number,
  ) =>
    SHEET_RULE_WIDTHS.slice(0, count).map((width, index) => (
      <Bar
        key={index}
        x={x}
        y={startY + index * step}
        w={width}
        h={14}
        color={art.ink}
        rotate={rotate}
        radius={7}
        opacity={SHEET_RULE_OPACITY[index] ?? 0.6}
        transform={transform}
      />
    ));

  const backdrop = (
    <>
      {position === "upper" ? (
        <ArtShift y={artShift}>
          <Ring
            cx={920}
            cy={760}
            d={300}
            thickness={26}
            color={art.artA}
            transform={accT(0)}
          />
          <Disc cx={920} cy={760} d={86} color={art.artB} transform={accDiscT()} />
          <Bar
            x={-120}
            y={950}
            w={1300}
            h={1000}
            color={art.paper}
            rotate={-2.4}
            radius={10}
            boxShadow={paperShadow}
            transform={paperUpper}
          />
          {sheetRules(80, 1090, 100, -2.4, paperUpper, 7)}
          <Bar
            x={42}
            y={1086}
            w={24}
            h={24}
            color={art.starOuter}
            rotate={-2.4}
            radius={6}
            transform={paperUpper}
          />
        </ArtShift>
      ) : position === "lower" ? (
        <ArtShift y={artShift}>
          <Bar
            x={-130}
            y={-140}
            w={1300}
            h={900}
            color={art.paper}
            rotate={2.2}
            radius={10}
            boxShadow={paperShadow}
            transform={paperLower}
          />
          {sheetRules(30, 20, 100, 2.2, paperLower, 7)}
          <Bar
            x={-8}
            y={16}
            w={24}
            h={24}
            color={art.starOuter}
            rotate={2.2}
            radius={6}
            transform={paperLower}
          />
          <Ring
            cx={880}
            cy={1150}
            d={300}
            thickness={26}
            color={art.artA}
            transform={accT(0)}
          />
          <Disc cx={880} cy={1150} d={86} color={art.artB} transform={accDiscT()} />
        </ArtShift>
      ) : (
        <>
          <ArtShift y={centerTopShift}>
            <Bar
              x={-120}
              y={-210}
              w={1220}
              h={600}
              color={art.paper}
              rotate={2.4}
              radius={10}
              boxShadow={paperShadow}
              transform={paperCenterTop}
            />
            {sheetRules(30, -160, 100, 2.4, paperCenterTop, 6)}
            <Bar
              x={-8}
              y={-164}
              w={24}
              h={24}
              color={art.starOuter}
              rotate={2.4}
              radius={6}
              transform={paperCenterTop}
            />
            <Ring
              cx={880}
              cy={560}
              d={240}
              thickness={22}
              color={art.artB}
              transform={accT(0)}
            />
            <Disc cx={880} cy={560} d={68} color={art.artA} transform={accDiscT()} />
          </ArtShift>
          <ArtShift y={centerBottomShift}>
            <Bar
              x={-100}
              y={1420}
              w={1240}
              h={700}
              color={art.paper}
              rotate={-2.2}
              radius={10}
              boxShadow={paperShadow}
              transform={paperCenterBottom}
            />
            {sheetRules(30, 1480, 100, -2.2, paperCenterBottom, 6)}
            <Bar
              x={-8}
              y={1476}
              w={24}
              h={24}
              color={art.starOuter}
              rotate={-2.2}
              radius={6}
              transform={paperCenterBottom}
            />
            <Ring
              cx={160}
              cy={1280}
              d={240}
              thickness={22}
              color={art.artB}
              transform={accT(0)}
            />
            <Disc cx={160} cy={1280} d={64} color={art.artA} transform={accDiscT()} />
          </ArtShift>
        </>
      )}
    </>
  );

  if (!hasText) {
    return (
      <>
        {backdrop}
        <Vignette />
        <Grain />
      </>
    );
  }

  return (
    <>
      {backdrop}
      <Vignette />

      {/* Paper sheet behind the text, when the text colour is too dark for ink. */}
      {art.needsPlate ? (
        <div
          style={{
            position: "absolute",
            left: 96,
            top: topPx - 34,
            width: Math.min(maxLineWidth, 760) + 96,
            height: blockHeight + 68,
            background: art.paper,
            borderRadius: 8,
            boxShadow: `14px 16px 0 ${art.ink}`,
            transform: `rotate(-0.9deg) scale(${lerp(0.94, 1, easeOutCubic(clamp01(u / 0.28))).toFixed(4)})`,
            transformOrigin: "left top",
            opacity: clamp01(u / 0.1),
          }}
        >
          <div
            style={{
              position: "absolute",
              right: 14,
              bottom: 14,
              width: 34,
              height: 34,
              borderRadius: 8,
              background: art.starOuter,
              transform: "rotate(10deg)",
            }}
          />
        </div>
      ) : null}

      {/* The typed text. Rows are fixed in their final places from the start;
          unseen characters are transparent, so wrapping never jumps. Each line
          is set at its own font size. */}
      <div
        style={{
          position: "absolute",
          left: textLeft,
          top: topPx,
          width: 804,
          height: blockHeight,
          fontFamily,
          fontWeight,
          letterSpacing,
          color: textColor,
        }}
      >
        {layout.lines.map((line, rowIndex) => (
          <div
            key={rowIndex}
            style={{
              position: "absolute",
              left: 0,
              top: line.top,
              height: line.lineHeightPx,
              display: "flex",
              alignItems: "center",
              whiteSpace: "nowrap",
              fontSize: line.fontSize,
              lineHeight: `${line.lineHeightPx}px`,
            }}
          >
            {anchor.anchorRow === rowIndex && anchor.anchorIndex === 0
              ? caret
              : null}
            {model.rows[rowIndex]?.chars.map((char, charIndex) => (
              <React.Fragment key={charIndex}>
                {char.isSpace ? (
                  <span
                    style={{
                      display: "inline-block",
                      width: line.fontSize * layout.gapEm,
                      height: line.lineHeightPx,
                    }}
                  />
                ) : (
                  <span
                    style={{
                      display: "inline-block",
                      height: line.lineHeightPx,
                      lineHeight: `${line.lineHeightPx}px`,
                      whiteSpace: "pre",
                      opacity: char.itemIndex < typed ? 1 : 0,
                    }}
                  >
                    {char.ch}
                  </span>
                )}
                {anchor.anchorRow === rowIndex &&
                anchor.anchorIndex === charIndex + 1
                  ? caret
                  : null}
              </React.Fragment>
            ))}
          </div>
        ))}
      </div>

      {/* Left spine that grows down beside the text + its marker square. */}
      <Bar
        x={120}
        y={topPx}
        w={14}
        h={Math.max(blockHeight, 1)}
        color={art.artA}
        radius={7}
        transform={`scaleY(${spineGrow.toFixed(4)})`}
        boxShadow={`0 8px 20px ${withAlpha(art.ink, 0.3)}`}
      />
      <Bar
        x={120}
        y={topPx - 30}
        w={18}
        h={18}
        color={art.starOuter}
        radius={5}
        transform={`rotate(${(-u * 8).toFixed(1)}deg) scale(${markerScale.toFixed(4)})`}
      />

      {/* A drawn baseline rule under the block, like an editorial "end of
          paragraph" mark, with a small dot at its end. */}
      <Bar
        x={textLeft}
        y={ruleY}
        w={Math.max(maxLineWidth, 1)}
        h={4}
        color={withAlpha(art.artA, 0.7)}
        radius={2}
        transform={`scaleX(${ruleGrow.toFixed(4)})`}
      />
      <Disc
        cx={textLeft + maxLineWidth + 8}
        cy={ruleY + 2}
        d={12}
        color={art.starOuter}
        transform={`scale(${ruleGrow.toFixed(4)})`}
      />

      <Grain />
    </>
  );
};

/* -------------------------------------------------------------------------- */
/* The component                                                               */
/* -------------------------------------------------------------------------- */

export const HookCard: React.FC<HookCardProps> = ({
  text,
  style,
  color,
  position,
}) => {
  const fontsReady = useFontsReady();
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {dur} = useEventTiming();
  const {palette, font} = usePrismTheme();

  // The component's lifetime is always the event's own slot (the optional dur
  // setting is only checked against it by validate()).
  const total = Math.max(0.1, dur);
  // Remotion's frame is local to this event; seconds since the card started.
  const u = frame / fps;

  // Kinetic exit: the outer, opaque card slides up as one piece. No fading, so
  // footage is never seen through half-transparent yellow shapes.
  const exitStart = total - EXIT_START_BEFORE_END;
  const exitP = clamp01((u - exitStart) / EXIT_DURATION);
  const exit = easeInCubic(exitP);

  if (!fontsReady) {
    return null;
  }

  const surface = mixHex(palette.bg, "#04060A", 0.82);
  const cardProps: CardProps = {
    text,
    color,
    position,
    total,
    u,
    fps,
    exit,
    palette,
    font,
  };

  return (
    <AbsoluteFill
      style={{
        backgroundColor: surface,
        overflow: "hidden",
        transform:
          exit > 0 ? `translateY(${(-EXIT_TRAVEL * exit).toFixed(2)}px)` : undefined,
      }}
    >
      {style === "slam" ? (
        <SlamCard {...cardProps} />
      ) : style === "slide" ? (
        <SlideCard {...cardProps} />
      ) : style === "pop" ? (
        <PopCard {...cardProps} />
      ) : (
        <TypewriterCard {...cardProps} />
      )}
    </AbsoluteFill>
  );
};

/* -------------------------------------------------------------------------- */
/* Preview                                                                     */
/* -------------------------------------------------------------------------- */

/** The demo hook shown by the standalone preview. */
const DEMO_HOOK_TEXT = "FEAR IS\nA COMPASS";

/**
 * Preview composition: 120 frames = 4.0s, matching eventDur=4.0 exactly, so the
 * preview is one complete hook card from first frame to exit. Demo settings:
 * slam, text colour (the palette's text colour), position upper.
 */
export const HookCardPreview: React.FC = () => {
  return (
    <PreviewFrame eventStart={0} eventDur={4}>
      <HookCard
        text={DEMO_HOOK_TEXT}
        style="slam"
        color="text"
        position="upper"
      />
    </PreviewFrame>
  );
};

/* -------------------------------------------------------------------------- */
/* Footprint + validation                                                      */
/* -------------------------------------------------------------------------- */

const hookCardFootprint = (): Footprint => {
  const rects: Rect[] = [
    {x: 0, y: 0, width: VIDEO_SPEC.width, height: VIDEO_SPEC.height},
  ];
  return {kind: "blocking", rects};
};

const hookCardValidate = (props: unknown, ctx: ValidationContext): Issue[] => {
  const issues: Issue[] = [];
  const settings = (props ?? {}) as {text?: unknown; dur?: unknown};

  // 1. Text: required, not blank, at most 120 characters.
  const rawText = typeof settings.text === "string" ? settings.text : "";
  const text = rawText.replace(/\r\n?/g, "\n").trim();
  if (text.length === 0) {
    issues.push({
      level: "error",
      message:
        'This hook card has no text, so it would show an empty card. Add a short, punchy line to its "text" setting (for example "FEAR IS A COMPASS"), or remove the event.',
    });
  } else if (text.length > 120) {
    issues.push({
      level: "error",
      message: `This hook card's text is ${text.length} characters long; the limit is 120 so the type stays big and readable. Shorten it to 120 characters or fewer (the current text is ${text.length - 120} characters over).`,
    });
  }

  // 2. The event must be long enough for the entrance and the exit.
  const dur = ctx.dur;
  if (!(dur >= MIN_SAFE_DUR)) {
    issues.push({
      level: "error",
      message: `This hook card is on screen for only ${fmt(dur)}s, which is too short for the text to arrive and leave again: the entrance and exit together need about ${fmt(MIN_SAFE_DUR)}s. Give the event a dur of at least ${fmt(MIN_EVENT_DUR)}s.`,
    });
  } else if (dur < MIN_EVENT_DUR_TOLERANT) {
    issues.push({
      level: "error",
      message: `This hook card is on screen for ${fmt(dur)}s. A hook needs at least ${fmt(MIN_EVENT_DUR)}s so viewers can read it before it exits; set the event's dur to ${fmt(MIN_EVENT_DUR)}s or more (${fmt(MIN_EVENT_DUR_TOLERANT)}s is accepted for rounding).`,
    });
  }

  // 3. If the optional dur setting is given, it must agree with the event.
  if (settings.dur !== undefined) {
    if (typeof settings.dur !== "number" || !Number.isFinite(settings.dur)) {
      issues.push({
        level: "error",
        message:
          'The hook card\'s "dur" setting must be a number of seconds. Set it to the event\'s dur, or leave it out so the event\'s own length is used.',
      });
    } else {
      const tolerance = 0.5 / ctx.meta.fps + 1e-6;
      if (Math.abs(settings.dur - dur) > tolerance) {
        issues.push({
          level: "error",
          message: `The hook card's "dur" setting is ${fmt(settings.dur)}s, but this event runs for ${fmt(dur)}s. Either set dur to ${fmt(dur)} or leave the setting out so the event's own length is used.`,
        });
      }
    }
  }

  // 4. A gentle warning for text that is mostly line breaks: auto-fit will
  //    make it tiny to fit the readable line count.
  if (text.length > 0) {
    const explicitLines = text.split("\n").length;
    if (explicitLines > 6) {
      issues.push({
        level: "warning",
        message: `The hook text is split across ${explicitLines} lines with line breaks, but the card can show about 6 lines at a readable size, so the type will be shrunk a lot. Remove some line breaks and let the text wrap, or shorten it.`,
      });
    }
  }

  return issues;
};

/* -------------------------------------------------------------------------- */
/* Contract                                                                    */
/* -------------------------------------------------------------------------- */

export const hookCardContract: ComponentContract = {
  type: "hook_card",
  layer: 40,
  schema: hookCardSchema,
  Component: HookCard,
  preview: {
    id: "preview-hook-card",
    durationInFrames: 120,
    component: HookCardPreview,
  },
  footprint: hookCardFootprint,
  validate: hookCardValidate,
};
