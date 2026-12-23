/**
 * captions
 * --------
 * Word-by-word captions for the spoken audio.
 *
 * Plain-language glossary for this file (for the programmer who owns it, not an
 * editor):
 *  - "chunk"    = the small group of 2-4 words that is on screen together.
 *  - "phrase"   = a run of words with no real pause or sentence break in it.
 *                 Phrases are cut into chunks. Chunks never cross a long pause.
 *  - "active"   = the word being spoken right now. It gets the highlight colour
 *                 and a small "pop": a quick grow that overshoots a little and
 *                 settles back, like a spring.
 *  - "entrance" = the short fade/slide a new chunk does when it appears (about
 *                 0.14s). The exit is a short fade at the end of the chunk.
 *  - "frame"    = Remotion's clock, counted from the start of THIS event.
 *                 The event's start time on the final video comes from
 *                 useEventTiming(), so absolute time = start + frame / fps.
 *  - "unit"     = a width measured once at 100px and stored as "em" (a multiple
 *                 of the font size). Widths scale linearly with font size, so
 *                 all fitting maths below is plain arithmetic with no measuring.
 *
 * Three looks are supported. They are deliberately different designs, not just
 * different settings:
 *  - word_highlight: bold inline caption words sitting directly on the film —
 *                    no plate, no wash, no local box behind them. The heavy
 *                    Bricolage weight plus a strong dark outline and a layered
 *                    soft shadow (the stroke and shadow settings) keep the
 *                    letters crisp on bright footage. The spoken word switches
 *                    to the accent colour and pops slightly; it is the only
 *                    tinted word at any moment.
 *  - bold_stack:     oversized editorial stack, one word per line, left aligned,
 *                    accent rail + sliding marker in the margin, heavy outline.
 *  - clean:          medium-weight modern type, soft shadow, solid accent pill
 *                    behind the spoken word (text flips to the readable ink
 *                    colour on the pill).
 *
 * Vertical placement: lower_third ends 340px above the frame bottom (the brief's
 * minimum is 250px; 340px keeps clear of platform caption/username UI), upper
 * starts 220px below the top, center is centred on the screen middle. The
 * footprint reported for overlap checks mirrors these bands.
 */

import React, {useEffect, useMemo, useState} from "react";
import {
  AbsoluteFill,
  cancelRender,
  continueRender,
  delayRender,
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
} from "../lib/design-tokens";
import {
  clamp,
  clamp01,
  easeInCubic,
  easeOutBack,
  easeOutCubic,
  lerp,
} from "../lib/easing";
import {colorField, rangeField} from "../lib/field-schemas";
import {contrastText, mixHex, resolveColor, withAlpha} from "../lib/colors";
import {useEventTiming} from "../lib/event-context";
import {PreviewFrame} from "../lib/preview";
import {SAFE_AREA} from "../lib/safe-area";
import {usePrismTheme} from "../lib/theme";
import {useWords, type Word} from "../lib/words-context";

/* -------------------------------------------------------------------------- */
/* Settings                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * What the plan file can set on a captions event. Every setting is optional in
 * the plan and has a sensible default; anything unknown is rejected (`.strict`)
 * so a typo like "stylee" is reported instead of silently ignored.
 */
export const captionsSchema = z
  .object({
    style: z
      .enum(["word_highlight", "bold_stack", "clean"])
      .default("word_highlight")
      .describe(
        'Caption look: "word_highlight" (bold inline words directly over the footage, with a dark outline and shadow; the spoken word is in the highlight colour), "bold_stack" (huge stacked words, one per line, editorial) or "clean" (minimal medium-weight type with a pill behind the spoken word).',
      ),
    maxWordsPerLine: z
      .number()
      .int("Use a whole number of words: 2, 3 or 4.")
      .min(2, "Show at least 2 words at a time.")
      .max(4, "Show at most 4 words at a time; more than 4 is hard to read in a short.")
      .default(3)
      .describe(
        "How many words to show together, from 2 to 4. A phrase is split so there is no lonely one-word chunk when a 2+2 split fits.",
      ),
    position: z
      .enum(["lower_third", "center", "upper"])
      .default("lower_third")
      .describe(
        "Where the captions sit: lower_third (just above the app's own caption area), center (middle of the screen) or upper (below the status bar). All stay inside the safe area.",
      ),
    activeColor: colorField(
      "accent",
      "Colour of the word being spoken right now.",
    ),
    fontSize: rangeField({
      min: 36,
      max: 120,
      default: 82,
      meaning:
        "Base text size in pixels. bold_stack draws about 1.5x this, clean about 0.94x; every chunk is shrunk automatically if it would not fit.",
    }),
    stroke: rangeField({
      min: 0,
      max: 24,
      default: 6,
      meaning:
        "Width of the dark outline around each word in pixels. 0 turns the outline off. clean uses a thin version of it so the look stays soft.",
    }),
    shadow: z
      .boolean()
      .default(true)
      .describe(
        "Whether words cast a dark shadow so they stay readable on bright footage. Turn it off for a flatter look; the outline still applies.",
      ),
  })
  .strict();

export type CaptionsProps = z.infer<typeof captionsSchema>;

/** The settings used when a plan gives the captions event no props at all. */
export const defaultCaptionsProps: CaptionsProps = captionsSchema.parse({});

/* -------------------------------------------------------------------------- */
/* Fonts                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Layout is measured with the real fonts, so the fonts must be loaded BEFORE
 * the frame that measures is drawn. `usePrismFonts` in the preview/plan stage
 * only holds the screenshot until fonts are ready; it does not re-run our
 * component. This small gate does: it blocks the render, loads the faces we
 * need, and only then lets the component render (and measure). Without it the
 * first render can measure a fallback font and auto-fit the wrong size.
 */
const FONT_LOAD_SPECS = [
  '800 48px "Bricolage Grotesque"',
  '700 48px "Bricolage Grotesque"',
  '600 48px "Bricolage Grotesque"',
  '400 48px "Anton"',
  '400 48px "Instrument Serif"',
];

const useFontsReady = (): boolean => {
  const [handle] = useState(() =>
    delayRender("Loading the fonts captions are measured with"),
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
              `A bundled font needed for captions failed to load. Details: ${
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

/** Readable number for error messages: 2 -> "2", 2.3333 -> "2.33". */
const fmt = (value: number): string =>
  Number(value.toFixed(2)).toString();

/** How a style turns the base font size into its own drawn size. */
const STYLE_SCALE = {
  word_highlight: 1,
  bold_stack: 1.48,
  clean: 0.94,
} as const;

/** The dark ink used for outlines, shadows and backings, derived from the palette. */
const inkFrom = (bg: string): string => mixHex(bg, "#05070D", 0.82);

/**
 * lower_third sits higher than the strict safe edge: the bottom of the caption
 * band is 340px above the frame bottom. The brief's minimum is 250px, but
 * platform caption/username UI lives in that strip, so 340px keeps the text
 * out of its way. upper and center still use the plain safe box.
 */
const LOWER_THIRD_INSET = 340;
const LOWER_THIRD_BOTTOM = VIDEO_SPEC.height - LOWER_THIRD_INSET;

/** Height of the band a caption chunk is expected to occupy (generous). */
const captionBandHeight = (props: CaptionsProps): number => {
  const {style, fontSize, stroke, maxWordsPerLine} = props;
  if (style === "bold_stack") {
    const eff = fontSize * STYLE_SCALE.bold_stack;
    // top/bottom air + one line per word (at most maxWordsPerLine) + pop room
    return Math.ceil(2 * 26 + maxWordsPerLine * 0.98 * eff + 0.34 * eff + stroke * 2);
  }
  if (style === "clean") {
    const eff = fontSize * STYLE_SCALE.clean;
    // two lines max + pill overhang above/below + a little pop room
    return Math.ceil(2 * 1.28 * eff + 0.34 * eff + 2 * 0.18 * eff + stroke * 0.7 + 12);
  }
  const eff = fontSize * STYLE_SCALE.word_highlight;
  // two lines max (2 * 1.14 + 0.27) + a little pop room + the outline's reach +
  // a small slack. There is no backing behind the words, so this is the text
  // block itself (with room to spare for the active word's pop and shadow).
  return Math.ceil(2.55 * eff + 0.2 * eff + stroke * 2 + 6);
};

/**
 * Where the chunk is drawn: a solid band across the safe area.
 *  - lower_third: bottom edge at y=1580 (340px above the frame bottom);
 *  - upper: top at y=220;
 *  - center: centred on the screen's middle (y=960).
 * The band is intentionally generous so an overlap check errs on the side of
 * warning.
 */
const captionFootprintRect = (props: CaptionsProps): Rect => {
  const height = captionBandHeight(props);
  const y =
    props.position === "lower_third"
      ? LOWER_THIRD_BOTTOM - height
      : props.position === "center"
        ? 960 - height / 2
        : SAFE_AREA.top;
  return {
    x: SAFE_AREA.x,
    y: Math.round(y),
    width: SAFE_AREA.width,
    height,
  };
};

/* -------------------------------------------------------------------------- */
/* Width measuring                                                             */
/* -------------------------------------------------------------------------- */

const REF_SIZE = 100;
const unitCache = new Map<string, number>();

/**
 * Width of one piece of text at 1px font size, in "em" units. Measured once at
 * 100px, then cached. letterSpacing must be given in em so it scales with the
 * font like the glyphs do.
 */
const unitWidth = (
  text: string,
  fontFamily: string,
  fontWeight: number,
  letterSpacing: string,
): number => {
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

/* -------------------------------------------------------------------------- */
/* Timing: words -> phrases -> chunks                                          */
/* -------------------------------------------------------------------------- */

/** A word clipped to the event's time window, with its text trimmed. */
type WindowWord = {
  text: string;
  /** When it starts being spoken inside the event (clamped to the window). */
  start: number;
  /** When it stops being spoken inside the event. */
  end: number;
};

/**
 * A group of words on screen together, plus the time span it is visible.
 * `showStart`/`showEnd` are absolute seconds on the output timeline and are
 * already trimmed so neighbouring chunks never overlap.
 */
type Chunk = {
  words: WindowWord[];
  showStart: number;
  showEnd: number;
};

/** Seconds a chunk appears BEFORE its first word. */
const LEAD_IN = 0.12;
/** Seconds a chunk stays up AFTER its last word, if nothing else follows. */
const HOLD_OUT = 0.26;
/** A silence this long ends a phrase (the captions go away for a moment). */
const PHRASE_PAUSE = 0.38;
/** A smaller gap, or a comma, is a nice place to start a new chunk. */
const CHUNK_BREAK_PAUSE = 0.24;
/** Sentence-ending punctuation: . ! ? … (plus any closing quote afterwards). */
const STRONG_END = /[.!?…]["'”’)\]]*$/;
/** A comma, semicolon, colon or dash: a good place to break a chunk, not a full stop. */
const SOFT_END = /[,;:—–-]["'”’)\]]*$/;

/**
 * Little "function" words. When a speaker pauses, starting a new phrase with
 * "and" / "the" / "to" or ending one on "and" / "of" / "the" reads badly on
 * screen (think of a caption card stuck on the word "AND" for a whole second).
 * So a pause does not end a phrase next to one of these; the pause is still
 * remembered as a good place to start a new CHUNK if the sizes allow it.
 * Sentence-ending punctuation always ends a phrase, whatever word follows.
 */
const FUNCTION_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "nor", "so", "yet", "because", "cause",
  "that", "which", "who", "whom", "whose", "when", "while", "if", "then", "than",
  "as", "to", "of", "in", "on", "at", "for", "with", "from", "by", "about",
  "into", "onto", "over", "under", "after", "before", "between", "through",
  "during", "without", "within", "across", "against", "along", "around",
  "behind", "beyond", "near", "toward", "towards", "upon", "per", "via",
  "is", "am", "are", "was", "were", "be", "been", "being", "has", "have", "had",
  "do", "does", "did", "will", "would", "can", "could", "should", "may", "might",
  "must", "shall", "not", "no", "never", "just", "also", "very", "too", "more",
  "most",
]);
const CANNOT_END = new Set([
  ...FUNCTION_WORDS,
  "its", "it's", "my", "your", "his", "her", "our", "their", "this", "these",
  "those",
]);

/** The bare word, lowercased, without quotes or punctuation glued to it. */
const wordCore = (text: string): string =>
  text.toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, "");

const pauseEndsPhrase = (prev: WindowWord, next: WindowWord): boolean => {
  if (next.start - prev.end < PHRASE_PAUSE) {
    return false;
  }
  return (
    !CANNOT_END.has(wordCore(prev.text)) &&
    !FUNCTION_WORDS.has(wordCore(next.text))
  );
};

/**
 * Split a phrase into chunks of at most maxWords words. We choose chunk sizes
 * with a tiny search: chunks should be evenly sized, single-word chunks are
 * discouraged (unless the phrase cannot be split any other way), and a break
 * after a comma or at a small pause is preferred. This is the bit that turns
 * "FEAR IS A COMPASS" (4 words, max 3) into "FEAR IS" + "A COMPASS" instead of
 * "FEAR IS A" + "COMPASS".
 */
const splitPhrase = (phrase: WindowWord[], maxWords: number): WindowWord[][] => {
  const n = phrase.length;
  if (n <= maxWords) {
    return [phrase];
  }
  const count = Math.ceil(n / maxWords);
  const preferred: boolean[] = new Array<boolean>(n + 1).fill(false);
  for (let i = 1; i < n; i++) {
    const prev = phrase[i - 1];
    const next = phrase[i];
    if (SOFT_END.test(prev.text) || next.start - prev.end >= CHUNK_BREAK_PAUSE) {
      preferred[i] = true;
    }
  }

  // Small dynamic-programming search over "where does chunk c end".
  const target = n / count;
  const NEG = -1e9;
  const score: number[][] = Array.from({length: count + 1}, () =>
    new Array<number>(n + 1).fill(NEG),
  );
  const from: number[][] = Array.from({length: count + 1}, () =>
    new Array<number>(n + 1).fill(-1),
  );
  score[0][0] = 0;
  for (let c = 0; c < count; c++) {
    for (let pos = 0; pos < n; pos++) {
      const base = score[c][pos];
      if (base <= NEG / 2) {
        continue;
      }
      for (let size = 1; size <= maxWords; size++) {
        const end = pos + size;
        if (end > n) {
          break;
        }
        // Leave at least one word for every remaining chunk.
        if (n - end < count - c - 1) {
          break;
        }
        let value = base - (size - target) * (size - target) * 0.8;
        if (size === 1) {
          value -= 16; // lonely word: almost never
        }
        if (end < n && preferred[end]) {
          value += 12; // break at punctuation / small pause
        }
        value += 0.001 * size * (count - c); // tiny nudge: fuller chunks first
        if (value > score[c + 1][end]) {
          score[c + 1][end] = value;
          from[c + 1][end] = pos;
        }
      }
    }
  }

  // Reconstruct chunk sizes; fall back to an even split if anything is off.
  const sizes: number[] = new Array<number>(count).fill(0);
  let cursor = n;
  let ok = true;
  for (let c = count; c >= 1; c--) {
    const start = from[c][cursor];
    if (start < 0) {
      ok = false;
      break;
    }
    sizes[c - 1] = cursor - start;
    cursor = start;
  }
  if (!ok || cursor !== 0) {
    const base = Math.floor(n / count);
    let extra = n % count;
    for (let i = 0; i < count; i++) {
      sizes[i] = base + (extra > 0 ? 1 : 0);
      if (extra > 0) {
        extra -= 1;
      }
    }
  }

  const result: WindowWord[][] = [];
  let at = 0;
  for (const size of sizes) {
    result.push(phrase.slice(at, at + size));
    at += size;
  }
  return result;
};

/**
 * Turn all words into chunks for the event window, with no-overlap show times.
 * Each chunk appears LEAD_IN seconds before its first word and, when the next
 * chunk is close, hands over to it exactly; when there is a long silence, the
 * old chunk fades out and nothing is shown until just before the next word.
 */
const buildChunks = (
  allWords: Word[],
  eventStart: number,
  eventEnd: number,
  maxWords: number,
): Chunk[] => {
  const windowWords: WindowWord[] = [];
  for (const word of allWords) {
    const text = word.word.trim();
    if (text.length === 0) {
      continue;
    }
    const rawStart = Math.max(0, word.start);
    const rawEnd = Math.max(rawStart, word.end);
    // Ignore words completely outside the event window.
    if (rawEnd <= eventStart + 0.02 || rawStart >= eventEnd - 0.02) {
      continue;
    }
    const start = Math.max(rawStart, eventStart);
    const end = Math.min(rawEnd, eventEnd);
    if (end - start < 0.05) {
      continue;
    }
    windowWords.push({text, start, end});
  }
  windowWords.sort((a, b) => a.start - b.start || a.end - b.end);
  if (windowWords.length === 0) {
    return [];
  }

  // 1. Cut into phrases: sentence-ending punctuation, or a long pause that
  //    does not leave a little function word dangling ("...and", "of...").
  const phrases: WindowWord[][] = [];
  let current: WindowWord[] = [windowWords[0]];
  for (let i = 1; i < windowWords.length; i++) {
    const prev = windowWords[i - 1];
    const next = windowWords[i];
    if (STRONG_END.test(prev.text) || pauseEndsPhrase(prev, next)) {
      phrases.push(current);
      current = [next];
    } else {
      current.push(next);
    }
  }
  phrases.push(current);

  // 2. Cut each phrase into chunks of at most maxWords.
  const rawChunks: WindowWord[][] = [];
  for (const phrase of phrases) {
    rawChunks.push(...splitPhrase(phrase, maxWords));
  }

  // 3. Decide when each chunk is on screen. The switch point between two
  // neighbouring chunks is chosen so the old one can hold a little and the new
  // one can appear a little before its first word — but never both at once.
  const chunks: Chunk[] = rawChunks.map((words, index) => {
    const first = words[0].start;
    const last = words[words.length - 1].end;
    const prev = index > 0 ? rawChunks[index - 1] : null;
    const next = index < rawChunks.length - 1 ? rawChunks[index + 1] : null;

    let showStart: number;
    if (prev === null) {
      showStart = Math.max(eventStart, first - LEAD_IN);
    } else {
      const prevLast = prev[prev.length - 1].end;
      const handover = Math.max(
        prevLast,
        Math.min(first - LEAD_IN, prevLast + HOLD_OUT),
      );
      showStart = Math.min(
        eventEnd,
        Math.max(handover, first - LEAD_IN),
      );
    }

    let showEnd: number;
    if (next === null) {
      showEnd = Math.min(eventEnd, last + HOLD_OUT);
    } else {
      const nextFirst = next[0].start;
      showEnd = Math.min(
        eventEnd,
        Math.max(last, Math.min(nextFirst - LEAD_IN, last + HOLD_OUT)),
      );
    }

    return {words, showStart, showEnd};
  });

  return chunks.filter((chunk) => chunk.showEnd - chunk.showStart > 0.02);
};

/* -------------------------------------------------------------------------- */
/* Inline layout (word_highlight and clean)                                    */
/* -------------------------------------------------------------------------- */

type InlineToken = {
  text: string;
  /** Index of the original chunk word this token belongs to. */
  wordIndex: number;
  /** True when a word gap goes before this token (false for a split piece). */
  spaceBefore: boolean;
  line: number;
  /** Left edge in pixels, measured in a box `maxWidth` wide (lines centred). */
  x: number;
  width: number;
};

type InlineLayout = {
  fontSize: number;
  tokens: InlineToken[];
  lineCount: number;
  /** Top of each line inside the text block. */
  lineTops: number[];
  lineWidths: number[];
  maxLineWidth: number;
  rowHeight: number;
  rowGap: number;
  contentHeight: number;
};

/**
 * Pick the biggest font size for a chunk that fits the width, and decide
 * whether it reads better on one line or as two balanced lines. The rules:
 *  - one line is preferred when it fits at 86% of the wanted size or better;
 *  - otherwise two lines (2+2 for four words, 1+2 or 2+1 for three) are used
 *    when they allow a visibly bigger size;
 *  - a word too wide even at the smallest size is broken between letters, so
 *    nothing can ever stick out of the safe area.
 */
const layoutInlineWords = (params: {
  words: string[];
  baseFontSize: number;
  minFontSize: number;
  maxWidth: number;
  uppercase: boolean;
  gapEm: number;
  lineHeightEm: number;
  rowGapEm: number;
  fontFamily: string;
  fontWeight: number;
  letterSpacing: string;
}): InlineLayout => {
  const {
    words,
    baseFontSize,
    minFontSize,
    maxWidth,
    uppercase,
    gapEm,
    lineHeightEm,
    rowGapEm,
    fontFamily,
    fontWeight,
    letterSpacing,
  } = params;
  const measure = (text: string): number =>
    unitWidth(text, fontFamily, fontWeight, letterSpacing);
  const maxUnit = maxWidth / minFontSize;

  type RawToken = {
    text: string;
    wordIndex: number;
    spaceBefore: boolean;
    unit: number;
  };
  const rawTokens: RawToken[] = [];
  words.forEach((word, wordIndex) => {
    const cased = uppercase ? word.toUpperCase() : word;
    const whole = measure(cased);
    if (whole <= maxUnit + 1e-6) {
      rawTokens.push({
        text: cased,
        wordIndex,
        spaceBefore: wordIndex > 0,
        unit: whole,
      });
      return;
    }
    // Break a very long word into pieces that each fit at the smallest size.
    const pieces: string[] = [];
    let piece = "";
    for (const ch of Array.from(cased)) {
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
    pieces.forEach((text, pieceIndex) => {
      rawTokens.push({
        text,
        wordIndex,
        spaceBefore: pieceIndex === 0 && wordIndex > 0,
        unit: measure(text),
      });
    });
  });

  if (rawTokens.length === 0) {
    return {
      fontSize: baseFontSize,
      tokens: [],
      lineCount: 0,
      lineTops: [],
      lineWidths: [],
      maxLineWidth: 0,
      rowHeight: baseFontSize * lineHeightEm,
      rowGap: 0,
      contentHeight: 0,
    };
  }

  /** Width, in em units, of tokens [from, to) when they sit on one line. */
  const unitsOf = (from: number, to: number): number => {
    let sum = 0;
    for (let i = from; i < to; i++) {
      const token = rawTokens[i];
      if (i > from && token.spaceBefore) {
        sum += gapEm;
      }
      sum += token.unit;
    }
    return sum;
  };

  // First token of each original word (a long word can own several tokens).
  const wordStarts: number[] = words.map((_, wordIndex) =>
    rawTokens.findIndex((token) => token.wordIndex === wordIndex),
  );

  const singleUnits = unitsOf(0, rawTokens.length);
  const singleFit = Math.min(
    baseFontSize,
    maxWidth / Math.max(singleUnits, 1e-6),
  );

  // Two-line options only at balanced word counts: 4 -> 2+2, 3 -> 1+2 or 2+1,
  // 2 -> 1+1. (A split word's pieces are kept on the same line.)
  const splitCandidates = new Set<number>();
  for (const k of [Math.floor(words.length / 2), Math.ceil(words.length / 2)]) {
    if (k >= 1 && k < words.length) {
      const at = wordStarts[k];
      if (at > 0 && at < rawTokens.length) {
        splitCandidates.add(at);
      }
    }
  }
  type TwoOption = {cut: number; fit: number; u1: number; u2: number};
  const twoOptions: TwoOption[] = [];
  splitCandidates.forEach((cut) => {
    const u1 = unitsOf(0, cut);
    const u2 = unitsOf(cut, rawTokens.length);
    twoOptions.push({
      cut,
      fit: Math.min(baseFontSize, maxWidth / Math.max(u1, u2, 1e-6)),
      u1,
      u2,
    });
  });
  twoOptions.sort(
    (a, b) =>
      b.fit - a.fit ||
      Math.abs(a.u1 - a.u2) - Math.abs(b.u1 - b.u2),
  );
  const bestTwo = twoOptions[0];

  let cut = rawTokens.length; // no cut = one line
  if (bestTwo) {
    if (singleFit >= baseFontSize * 0.86) {
      // one line already looks comfortable at (nearly) the wanted size
    } else if (singleFit < minFontSize && bestTwo.fit > singleFit) {
      cut = bestTwo.cut;
    } else if (bestTwo.fit > singleFit * 1.03) {
      cut = bestTwo.cut;
    }
  }

  let fontSize =
    cut === rawTokens.length
      ? singleFit
      : (twoOptions.find((option) => option.cut === cut)?.fit ?? singleFit);
  fontSize = Math.max(fontSize, 1);

  // Which tokens go on which line.
  const lineRanges: Array<[number, number]> =
    cut === rawTokens.length
      ? [[0, rawTokens.length]]
      : [
          [0, cut],
          [cut, rawTokens.length],
        ];

  const gapPx = gapEm * fontSize;
  const rowHeight = lineHeightEm * fontSize;
  const rowGap = rowGapEm * fontSize;
  const lineTops = lineRanges.map((_, index) => index * (rowHeight + rowGap));
  const placements = new Map<
    number,
    {line: number; x: number; width: number}
  >();
  const lineWidths: number[] = [];

  lineRanges.forEach(([from, to], line) => {
    // Measure the line, then place tokens from its centred left edge.
    let lineWidth = 0;
    for (let i = from; i < to; i++) {
      if (i > from && rawTokens[i].spaceBefore) {
        lineWidth += gapPx;
      }
      lineWidth += rawTokens[i].unit * fontSize;
    }
    lineWidths.push(lineWidth);
    let x = (maxWidth - lineWidth) / 2;
    for (let i = from; i < to; i++) {
      if (i > from && rawTokens[i].spaceBefore) {
        x += gapPx;
      }
      const width = rawTokens[i].unit * fontSize;
      placements.set(i, {line, x, width});
      x += width;
    }
  });

  const tokens: InlineToken[] = rawTokens.map((token, index) => {
    const place = placements.get(index) ?? {line: 0, x: 0, width: 0};
    return {
      text: token.text,
      wordIndex: token.wordIndex,
      spaceBefore: token.spaceBefore,
      line: place.line,
      x: place.x,
      width: place.width,
    };
  });

  return {
    fontSize,
    tokens,
    lineCount: lineRanges.length,
    lineTops,
    lineWidths,
    maxLineWidth: Math.max(...lineWidths, 0),
    rowHeight,
    rowGap,
    contentHeight:
      lineRanges.length * rowHeight + (lineRanges.length - 1) * rowGap,
  };
};

/* -------------------------------------------------------------------------- */
/* Stacked layout (bold_stack)                                                 */
/* -------------------------------------------------------------------------- */

type BoldToken = {
  text: string;
  wordIndex: number;
  line: number;
};

type BoldLayout = {
  fontSize: number;
  tokens: BoldToken[];
  rowHeight: number;
  lineWidths: number[];
  maxLineWidth: number;
  lineTops: number[];
  blockHeight: number;
};

/** One word per line, left aligned, sized to the largest word that fits. */
const layoutBoldStack = (params: {
  words: string[];
  baseFontSize: number;
  minFontSize: number;
  maxWordWidth: number;
  zoneHeight: number;
  topPad: number;
  bottomPad: number;
  lineHeightEm: number;
  fontFamily: string;
  fontWeight: number;
  letterSpacing: string;
}): BoldLayout => {
  const {
    words,
    baseFontSize,
    minFontSize,
    maxWordWidth,
    zoneHeight,
    topPad,
    bottomPad,
    lineHeightEm,
    fontFamily,
    fontWeight,
    letterSpacing,
  } = params;
  const measure = (text: string): number =>
    unitWidth(text, fontFamily, fontWeight, letterSpacing);
  const maxUnit = maxWordWidth / minFontSize;

  type RawLine = {text: string; wordIndex: number; unit: number};
  const rawLines: RawLine[] = [];
  words.forEach((word, wordIndex) => {
    const cased = word.toUpperCase();
    const whole = measure(cased);
    if (whole <= maxUnit + 1e-6) {
      rawLines.push({text: cased, wordIndex, unit: whole});
      return;
    }
    // Too wide for one line even at the smallest size: break between letters,
    // each piece becomes its own line.
    let piece = "";
    for (const ch of Array.from(cased)) {
      const candidate = piece + ch;
      if (piece.length > 0 && measure(candidate) > maxUnit) {
        rawLines.push({text: piece, wordIndex, unit: measure(piece)});
        piece = ch;
      } else {
        piece = candidate;
      }
    }
    if (piece.length > 0) {
      rawLines.push({text: piece, wordIndex, unit: measure(piece)});
    }
  });

  if (rawLines.length === 0) {
    return {
      fontSize: baseFontSize,
      tokens: [],
      rowHeight: baseFontSize * lineHeightEm,
      lineWidths: [],
      maxLineWidth: 0,
      lineTops: [],
      blockHeight: topPad + bottomPad,
    };
  }

  const maxUnitOfLines = Math.max(...rawLines.map((line) => line.unit), 1e-6);
  // Width limit and height limit (the stack must stay inside its text zone).
  const byWidth = maxWordWidth / maxUnitOfLines;
  const byHeight =
    (zoneHeight - topPad - bottomPad) /
    Math.max(1, rawLines.length * lineHeightEm);
  const fontSize = Math.max(8, Math.min(baseFontSize, byWidth, byHeight));

  const tokens: BoldToken[] = rawLines.map((line, index) => ({
    text: line.text,
    wordIndex: line.wordIndex,
    line: index,
  }));
  const rowHeight = fontSize * lineHeightEm;
  const lineWidths = rawLines.map((line) => line.unit * fontSize);
  const lineTops = rawLines.map((_, index) => index * rowHeight);

  return {
    fontSize,
    tokens,
    rowHeight,
    lineWidths,
    maxLineWidth: Math.max(...lineWidths, 0),
    lineTops,
    blockHeight: topPad + rawLines.length * rowHeight + bottomPad,
  };
};

/**
 * The vertical zones the three caption positions use for the stacked look;
 * see renderBoldStack. The lower zone ends 16px above the lower_third band edge
 * because the ink wash around the stack sticks out 16px below the last line.
 */
const BOLD_ZONES = {
  upper: {top: 252, bottom: 1040},
  center: {top: 470, bottom: 1450},
  lower: {top: 860, bottom: LOWER_THIRD_BOTTOM - 16},
} as const;

/* -------------------------------------------------------------------------- */
/* Per-word animation amounts                                                  */
/* -------------------------------------------------------------------------- */

type WordAnim = {
  /** 0..1: how much of the highlight colour this word should show now. */
  colorAmount: number;
  /** 0..~1.1: pop amount (goes slightly above 1 then settles). */
  pop: number;
  /** 1 while the word is active; eases to 0 over 0.09s so the SIZE settles softly. */
  hiOut: number;
  /**
   * 1 while the word is active; eases to 0 over 0.012s. The COLOUR (and the
   * clean style's pill) uses this very fast fall so that, at any frame, only the
   * word being spoken now is tinted — no frame shows two highlighted words.
   */
  colorOut: number;
  /** Seconds since this word started. */
  since: number;
};

/** Shared entrance/exit numbers for a chunk. */
type ChunkMotion = {
  enter: number;
  out: number;
  fade: number;
  exitP: number;
};

const chunkMotion = (chunk: Chunk, now: number): ChunkMotion => {
  const enter = easeOutCubic(clamp01((now - chunk.showStart) / 0.14));
  const exitP = clamp01((now - (chunk.showEnd - 0.1)) / 0.1);
  const out = easeInCubic(exitP);
  return {enter, out, fade: 1 - out, exitP};
};

/**
 * Work out, for every word in a chunk, how highlighted / popped it should be
 * at `now`. The new word's colour comes up over 0.11s; the previous word gives
 * its colour up over 0.012s (a third of a frame), so only the spoken word is
 * ever really tinted. Its size settles back over 0.09s, which reads as a soft
 * release rather than a snap.
 */
const wordAnimations = (chunk: Chunk, now: number): WordAnim[] => {
  return chunk.words.map((word, index) => {
    const since = now - word.start;
    const next = chunk.words[index + 1];
    const hiIn = easeOutCubic(clamp01(since / 0.11));
    const hiOut =
      next === undefined
        ? 1
        : 1 - easeInCubic(clamp01((now - next.start) / 0.09));
    const colorOut =
      next === undefined
        ? 1
        : 1 - easeInCubic(clamp01((now - next.start) / 0.012));
    const pop = easeOutBack(clamp01(since / 0.24), 1.35);
    return {
      colorAmount: hiIn * colorOut,
      pop,
      hiOut,
      colorOut,
      since,
    };
  });
};

/* -------------------------------------------------------------------------- */
/* Drawing: word_highlight                                                     */
/* -------------------------------------------------------------------------- */

type DrawContext = {
  chunk: Chunk;
  now: number;
  position: CaptionsProps["position"];
  accent: string;
  ink: string;
  baseText: string;
  font: FontName;
  fontFamily: string;
  fontSize: number;
  stroke: number;
  shadow: boolean;
  motion: ChunkMotion;
  activeWord: number;
  anims: WordAnim[];
};

const renderWordHighlight = (ctx: DrawContext): React.ReactNode => {
  const {
    chunk,
    accent,
    ink,
    baseText,
    font,
    fontFamily,
    fontSize,
    stroke,
    shadow,
    motion,
    anims,
  } = ctx;
  // 740px of content: the active word's 1.06 pop still stays inside x 120..960.
  // The words sit directly on the film — no plate, no wash, no local box. The
  // heavy weight plus the dark outline and layered shadow (the stroke and
  // shadow settings) are what keep them readable over any footage.
  const maxWidth = 740;
  const gapEm = 0.27;

  const layout = layoutInlineWords({
    words: chunk.words.map((word) => word.text),
    baseFontSize: fontSize,
    minFontSize: 46,
    maxWidth,
    uppercase: true,
    gapEm,
    lineHeightEm: 1.14,
    rowGapEm: 0.27,
    fontFamily,
    fontWeight: FONT_WEIGHT[font],
    letterSpacing: "-0.012em",
  });
  if (layout.tokens.length === 0) {
    return null;
  }

  const fs = layout.fontSize;

  const shadowText = shadow
    ? `0 0.05em 0 ${withAlpha(ink, 0.5)}, 0 0.14em 0.34em ${withAlpha(ink, 0.55)}`
    : undefined;

  const rows = layout.lineTops.map((lineTop, line) => {
    const rowTokens = layout.tokens.filter((token) => token.line === line);
    return (
      <div
        key={line}
        style={{
          position: "absolute",
          left: 0,
          top: lineTop,
          width: "100%",
          height: layout.rowHeight,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {rowTokens.map((token, tokenIndex) => {
          const anim = anims[token.wordIndex] ?? {
            colorAmount: 0,
            pop: 0,
            hiOut: 1,
            colorOut: 1,
            since: 0,
          };
          const color = mixHex(baseText, accent, anim.colorAmount);
          // The spoken word only: accent colour plus a slight springy pop that
          // peaks near 1.07 and settles at 1.06. Nothing else moves.
          const scale = 1 + 0.062 * anim.pop * anim.hiOut;
          const gapBefore =
            tokenIndex > 0 && token.spaceBefore ? gapEm * fs : 0;
          return (
            <span
              key={tokenIndex}
              style={{
                display: "inline-block",
                marginLeft: gapBefore,
                height: layout.rowHeight,
                lineHeight: `${layout.rowHeight}px`,
                color,
                whiteSpace: "nowrap",
                transform: `scale(${scale.toFixed(4)})`,
                transformOrigin: "center center",
                WebkitTextStroke:
                  stroke > 0.01 ? `${stroke}px ${ink}` : undefined,
                paintOrder: "stroke fill",
                textShadow: shadowText,
              }}
            >
              {token.text}
            </span>
          );
        })}
      </div>
    );
  });

  // Just the text block: rows are centred in the full 840px safe box, so the
  // active word's slight pop cannot overflow the safe area. Nothing is drawn
  // behind the words.
  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: layout.contentHeight,
        fontFamily,
        fontWeight: FONT_WEIGHT[font],
        fontSize: fs,
        letterSpacing: "-0.012em",
        lineHeight: 1.14,
        opacity: motion.fade * (0.3 + 0.7 * motion.enter),
        transform: `translateY(${(lerp(14, 0, motion.enter) + 6 * motion.out).toFixed(2)}px) scale(${lerp(0.985, 1, motion.enter).toFixed(4)})`,
        transformOrigin: "center center",
      }}
    >
      {rows}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Drawing: bold_stack                                                         */
/* -------------------------------------------------------------------------- */

const renderBoldStack = (ctx: DrawContext): React.ReactNode => {
  const {
    chunk,
    now,
    position,
    accent,
    ink,
    baseText,
    font,
    fontFamily,
    fontSize,
    stroke,
    shadow,
    motion,
    activeWord,
    anims,
  } = ctx;
  // Captions call the bottom slot "lower_third"; this look's zone map is keyed
  // by the shorter hook-card names ("lower"/"center"/"upper").
  const zoneKey = position === "lower_third" ? "lower" : position === "upper" ? "upper" : "center";
  const zone = BOLD_ZONES[zoneKey];
  const topPad = 26;
  const bottomPad = 26;
  const textIndent = 32;
  const lineHeightEm = 0.98;

  const layout = layoutBoldStack({
    words: chunk.words.map((word) => word.text),
    baseFontSize: fontSize * STYLE_SCALE.bold_stack,
    minFontSize: 44,
    maxWordWidth: 748,
    zoneHeight: zone.bottom - zone.top,
    topPad,
    bottomPad,
    lineHeightEm,
    fontFamily,
    fontWeight: FONT_WEIGHT[font],
    letterSpacing: "-0.02em",
  });
  if (layout.tokens.length === 0) {
    return null;
  }

  const fs = layout.fontSize;
  const lineH = layout.rowHeight;
  const topPx =
    position === "upper"
      ? zone.top
      : position === "lower_third"
        ? zone.bottom - layout.blockHeight
        : 960 - layout.blockHeight / 2;

  const shadowText = shadow
    ? `0 0.04em 0 ${withAlpha(ink, 0.5)}, 0 0.12em 0.3em ${withAlpha(ink, 0.55)}`
    : undefined;

  // Lines slide in from the left one after another. The stagger shrinks for
  // very short chunks so every line still arrives before the chunk leaves.
  const available = Math.max(0, chunk.showEnd - chunk.showStart - 0.16);
  const lineStagger = Math.min(
    0.045,
    Math.max(0.012, available / Math.max(1, layout.tokens.length - 1)),
  );

  // First line belonging to each original word (a split word can own lines).
  const lineOfWord = (wordIndex: number): number => {
    const token = layout.tokens.find((item) => item.wordIndex === wordIndex);
    return token ? token.line : 0;
  };

  // The accent marker in the left margin. It sits on the line being spoken and
  // slides to the next one when the speaker moves on.
  const markerHeight = clamp(lineH * 0.58, 34, 96);
  const lineCenter = (line: number): number => topPad + (line + 0.5) * lineH;
  let targetLine = 0;
  let startLine = 0;
  let move = 1;
  if (activeWord >= 0) {
    targetLine = lineOfWord(activeWord);
    startLine = activeWord > 0 ? lineOfWord(activeWord - 1) : targetLine;
    move = easeOutCubic(
      clamp01((now - chunk.words[activeWord].start) / 0.2),
    );
  }
  const markerCenter = lerp(lineCenter(startLine), lineCenter(targetLine), move);
  const markerGrow = easeOutCubic(clamp01((now - chunk.showStart - 0.05) / 0.2));
  const markerStretch = 1 + 0.16 * (1 - move);

  const railGrow = easeOutCubic(clamp01((now - chunk.showStart) / 0.26));

  const lines = layout.tokens.map((token, lineIndex) => {
    const anim = anims[token.wordIndex] ?? {
      colorAmount: 0,
      pop: 0,
      hiOut: 1,
      colorOut: 1,
      since: 0,
    };
    const color = mixHex(baseText, accent, anim.colorAmount);
    const enterP = clamp01(
      (now - (chunk.showStart + lineIndex * lineStagger)) / 0.16,
    );
    const enter = easeOutCubic(enterP);
    const slideIn = lerp(-30, 0, enter);
    const shift = 8 * anim.colorAmount;
    const scale = 1 + 0.055 * anim.pop * anim.hiOut;
    return (
      <div
        key={lineIndex}
        style={{
          position: "absolute",
          left: textIndent,
          top: topPad + lineIndex * lineH,
          width: 748,
          height: lineH,
          display: "flex",
          alignItems: "center",
          opacity: enter,
          transform: `translateX(${(slideIn + shift).toFixed(2)}px) scale(${scale.toFixed(4)})`,
          transformOrigin: "left center",
        }}
      >
        <span
          style={{
            display: "inline-block",
            color,
            lineHeight: `${lineH}px`,
            whiteSpace: "nowrap",
            WebkitTextStroke:
              stroke > 0.01 ? `${stroke}px ${ink}` : undefined,
            paintOrder: "stroke fill",
            textShadow: shadowText,
          }}
        >
          {token.text}
        </span>
      </div>
    );
  });

  return (
    <div
      style={{
        position: "absolute",
        left: SAFE_AREA.x,
        top: topPx,
        width: SAFE_AREA.width,
        height: layout.blockHeight,
        fontFamily,
        fontWeight: FONT_WEIGHT[font],
        fontSize: fs,
        letterSpacing: "-0.02em",
        lineHeight: 1,
        opacity: motion.fade,
        transform: `translateY(${(6 * motion.out).toFixed(2)}px)`,
        transformOrigin: "left center",
      }}
    >
      {/* A left-to-right ink wash, strong behind the first words and gone by
          the right edge, so the stack reads over bright sky. */}
      <div
        style={{
          position: "absolute",
          left: -18,
          top: -16,
          width: layout.maxLineWidth + 90,
          height: layout.blockHeight + 32,
          borderRadius: 30,
          background: `linear-gradient(90deg, ${withAlpha(ink, 0.56)} 0%, ${withAlpha(ink, 0.42)} 45%, ${withAlpha(ink, 0)} 96%)`,
          opacity: easeOutCubic(clamp01((now - chunk.showStart) / 0.2)),
        }}
      />
      {/* The accent rail grows down the margin like a drawn line. */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: topPad,
          width: 12,
          height: layout.tokens.length * lineH,
          borderRadius: 6,
          transform: `scaleY(${railGrow.toFixed(4)})`,
          transformOrigin: "top center",
          background: `linear-gradient(180deg, ${withAlpha(accent, 0.38)} 0%, ${withAlpha(accent, 0.1)} 100%)`,
        }}
      />
      {/* The sliding marker that shows which line is being spoken. */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: markerCenter - markerHeight / 2,
          width: 12,
          height: markerHeight,
          borderRadius: 6,
          background: accent,
          boxShadow: `0 6px 18px ${withAlpha(ink, 0.55)}`,
          opacity: markerGrow,
          transform: `scaleY(${markerStretch.toFixed(4)})`,
          transformOrigin: "center center",
        }}
      />
      {lines}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Drawing: clean                                                              */
/* -------------------------------------------------------------------------- */

const renderClean = (ctx: DrawContext): React.ReactNode => {
  const {
    chunk,
    accent,
    ink,
    baseText,
    font,
    fontFamily,
    fontSize,
    stroke,
    shadow,
    motion,
    anims,
  } = ctx;
  const maxWidth = 760;
  const fontWeight =
    font === "Bricolage Grotesque" ? 600 : FONT_WEIGHT[font];

  const layout = layoutInlineWords({
    words: chunk.words.map((word) => word.text),
    baseFontSize: fontSize * STYLE_SCALE.clean,
    minFontSize: 46,
    maxWidth,
    uppercase: false,
    gapEm: 0.33,
    lineHeightEm: 1.28,
    rowGapEm: 0.34,
    fontFamily,
    fontWeight,
    letterSpacing: "0.002em",
  });
  if (layout.tokens.length === 0) {
    return null;
  }

  const fs = layout.fontSize;
  const boxW = Math.max(layout.maxLineWidth, 1);
  // Colour for the text sitting on the pill: black or white, whichever reads.
  const pillInk = contrastText(accent);
  const pillRadius = Math.min(30, Math.max(12, fs * 0.26));

  const rows = layout.lineTops.map((lineTop, line) => {
    const rowTokens = layout.tokens.filter((token) => token.line === line);
    return (
      <div
        key={line}
        style={{
          position: "absolute",
          left: 0,
          top: lineTop,
          width: boxW,
          height: layout.rowHeight,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {rowTokens.map((token, tokenIndex) => {
          const anim = anims[token.wordIndex] ?? {
            colorAmount: 0,
            pop: 0,
            hiOut: 1,
            colorOut: 1,
            since: 0,
          };
          // On the pill the glyphs flip to the contrasting ink colour; off it
          // they are the palette's text colour.
          const color = mixHex(baseText, pillInk, anim.colorAmount);
          const lift = -0.018 * fs * anim.pop * anim.hiOut;
          const scale = 1 + 0.03 * anim.pop * anim.hiOut;
          const gapBefore =
            tokenIndex > 0 && token.spaceBefore ? 0.33 * fs : 0;

          // Pill: appears with the word, slightly undersized then springing to
          // full size; a little slower than the glyph so it feels like a swipe.
          const pillIn = clamp01(anim.since / 0.06);
          const pillPop = easeOutBack(clamp01(anim.since / 0.2), 1.9);
          const pillScale = lerp(0.7, 1, pillPop);
          const pillOpacity = easeOutCubic(pillIn) * anim.colorOut;

          // The soft shadow (and the thin clean outline) fade away under the
          // pill, where the contrast comes from the solid accent instead.
          const softShadowAlpha = 1 - anim.colorAmount;
          const textShadow = shadow
            ? `0 0.05em 0.16em ${withAlpha(ink, 0.62 * softShadowAlpha)}, 0 0.12em 0.3em ${withAlpha(ink, 0.5 * softShadowAlpha)}`
            : undefined;
          const thinOutline = stroke * 0.32 * softShadowAlpha;

          return (
            <span
              key={tokenIndex}
              style={{
                position: "relative",
                zIndex: 0,
                display: "inline-block",
                marginLeft: gapBefore,
                height: layout.rowHeight,
                lineHeight: `${layout.rowHeight}px`,
                color,
                whiteSpace: "nowrap",
                transform: `translateY(${lift.toFixed(2)}px) scale(${scale.toFixed(4)})`,
                transformOrigin: "center center",
                WebkitTextStroke:
                  thinOutline > 0.05 ? `${thinOutline.toFixed(2)}px ${ink}` : undefined,
                paintOrder: "stroke fill",
                textShadow,
              }}
            >
              <span
                style={{
                  position: "absolute",
                  zIndex: -1,
                  top: -0.17 * fs,
                  bottom: -0.16 * fs,
                  left: -0.2 * fs,
                  right: -0.2 * fs,
                  borderRadius: pillRadius,
                  background: `linear-gradient(180deg, ${mixHex(accent, "#FFFFFF", 0.14)} 0%, ${accent} 55%, ${mixHex(accent, "#000000", 0.1)} 100%)`,
                  boxShadow: `0 0.12em 0.3em ${withAlpha(ink, 0.36)}, inset 0 1px 0 ${withAlpha("#FFFFFF", 0.28)}`,
                  opacity: pillOpacity,
                  transform: `scale(${pillScale.toFixed(4)})`,
                  transformOrigin: "center center",
                }}
              />
              {token.text}
            </span>
          );
        })}
      </div>
    );
  });

  return (
    <div
      style={{
        position: "relative",
        width: boxW,
        height: layout.contentHeight,
        fontFamily,
        fontWeight,
        fontSize: fs,
        letterSpacing: "0.002em",
        lineHeight: 1.28,
        opacity: motion.fade * (0.3 + 0.7 * motion.enter),
        transform: `translateY(${(lerp(14, 0, motion.enter) + 6 * motion.out).toFixed(2)}px) scale(${lerp(0.985, 1, motion.enter).toFixed(4)})`,
        transformOrigin: "center center",
      }}
    >
      {rows}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* The component                                                               */
/* -------------------------------------------------------------------------- */

export const Captions: React.FC<CaptionsProps> = (props) => {
  const {style, maxWordsPerLine, position, activeColor, fontSize, stroke, shadow} =
    props;
  const fontsReady = useFontsReady();
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {start: eventStart, dur: eventDur} = useEventTiming();
  const allWords = useWords();
  const {palette, font} = usePrismTheme();

  // Remotion's frame is local to this event; convert it to output timeline time.
  const now = eventStart + frame / fps;
  const eventEnd = eventStart + eventDur;

  const chunks = useMemo(
    () => buildChunks(allWords, eventStart, eventEnd, maxWordsPerLine),
    [allWords, eventStart, eventEnd, maxWordsPerLine],
  );

  // Only one chunk can be visible at a time (its show window never overlaps).
  const current =
    chunks.find(
      (chunk) => now >= chunk.showStart - 1e-6 && now < chunk.showEnd - 1e-6,
    ) ?? null;

  // Do not measure or draw until the real fonts are loaded. Returning null here
  // is safe: Remotion holds the screenshot because of the delayRender handle.
  if (!fontsReady || current === null) {
    return null;
  }

  const ink = inkFrom(palette.bg);
  const accent = resolveColor(activeColor, palette);
  const fontFamily = FONT_STACK[font];

  // Which word is being spoken now? Before the first word starts (the chunk's
  // short lead-in) nobody is active. During a small gap the previous word
  // stays highlighted, which avoids a flicker.
  let activeWord = -1;
  for (let i = 0; i < current.words.length; i++) {
    if (now >= current.words[i].start - 0.0005) {
      activeWord = i;
    }
  }

  const motion = chunkMotion(current, now);
  const anims = wordAnimations(current, now);

  const ctx: DrawContext = {
    chunk: current,
    now,
    position,
    accent,
    ink,
    baseText: palette.text,
    font,
    fontFamily,
    fontSize,
    stroke,
    shadow,
    motion,
    activeWord,
    anims,
  };

  if (style === "bold_stack") {
    // This look positions its own block in frame coordinates, so it skips the
    // padded flex wrapper used by the two inline looks.
    return (
      <AbsoluteFill style={{pointerEvents: "none"}}>
        {renderBoldStack(ctx)}
      </AbsoluteFill>
    );
  }

  // In the clean look the pill behind the active word sticks out above and
  // below the text row. For upper/lower captions the band edge is padded by
  // that overhang so the pill stays inside the band (and the safe area) too.
  const pillOverhang =
    style === "clean" ? fontSize * STYLE_SCALE.clean * 0.18 : 0;

  // Inline looks are centred horizontally in the safe area; vertically they sit
  // on the lower_third band (bottom edge 1580, i.e. 340px above the frame
  // bottom), the top (upper, 220) or exactly on the screen middle (center, 960:
  // equal 220px padding top and bottom makes the middle of the padded area
  // 960). For word_highlight the text block's own height is its content; for
  // clean the pill's overhang is added on top so the pill stays inside the band.
  const wrapStyle: React.CSSProperties = {
    display: "flex",
    flexDirection: "column",
    justifyContent:
      position === "lower_third"
        ? "flex-end"
        : position === "upper"
          ? "flex-start"
          : "center",
    alignItems: "center",
    paddingLeft: SAFE_AREA.x,
    paddingRight: SAFE_AREA.right,
    paddingTop:
      position === "upper"
        ? SAFE_AREA.top + pillOverhang
        : position === "center"
          ? SAFE_AREA.top
          : 0,
    paddingBottom:
      position === "upper"
        ? 0
        : position === "center"
          ? SAFE_AREA.top
          : LOWER_THIRD_INSET + pillOverhang,
    pointerEvents: "none",
  };

  return (
    <AbsoluteFill style={wrapStyle}>
      {style === "word_highlight"
        ? renderWordHighlight(ctx)
        : renderClean(ctx)}
    </AbsoluteFill>
  );
};

/* -------------------------------------------------------------------------- */
/* Preview                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Demo words for the standalone preview. They follow the Whisper JSON shape
 * ({word, start, end} in seconds on the output timeline) and include a 2+2
 * split ("FEAR IS" / "A COMPASS"), a longer pause between phrases and a short
 * final phrase that ends before the preview does (so the "hide in silence"
 * behaviour is visible).
 */
const DEMO_WORDS: Word[] = [
  {word: "FEAR", start: 0.34, end: 0.74},
  {word: "IS", start: 0.78, end: 0.96},
  {word: "A", start: 1.0, end: 1.1},
  {word: "COMPASS.", start: 1.14, end: 1.78},
  {word: "CHAOS", start: 2.26, end: 2.7},
  {word: "IS", start: 2.74, end: 2.92},
  {word: "A", start: 2.96, end: 3.06},
  {word: "LADDER.", start: 3.1, end: 3.72},
  {word: "DON'T", start: 4.3, end: 4.64},
  {word: "LOOK", start: 4.68, end: 4.98},
  {word: "DOWN.", start: 5.02, end: 5.48},
];

/**
 * The preview composition: 180 frames = 6 seconds, matching eventDur=6, so the
 * preview is exactly one captions event from its first frame to its last.
 * eventStart is 0, so preview frame time and output time are the same.
 */
export const CaptionsPreview: React.FC = () => {
  return (
    <PreviewFrame words={DEMO_WORDS} eventStart={0} eventDur={6}>
      <Captions {...defaultCaptionsProps} />
    </PreviewFrame>
  );
};

/* -------------------------------------------------------------------------- */
/* Footprint + validation                                                      */
/* -------------------------------------------------------------------------- */

const captionsFootprint = (props: unknown): Footprint => {
  const parsed = captionsSchema.safeParse(props ?? {});
  const settings = parsed.success ? parsed.data : defaultCaptionsProps;
  return {
    kind: "solid",
    rects: [captionFootprintRect(settings)],
  };
};

const captionsValidate = (_props: unknown, ctx: ValidationContext): Issue[] => {
  const issues: Issue[] = [];
  const words = ctx.words;

  // 1. There must be a words file for captions at all.
  if (words === null) {
    issues.push({
      level: "error",
      message:
        'This plan has a captions event, but no words file is attached to it. Add "words": "words.json" (a path relative to the plan file) next to "events", or remove the captions event.',
    });
    return issues;
  }
  if (words.length === 0) {
    issues.push({
      level: "error",
      message:
        "The words file is empty, so the captions event has nothing to show. Re-run speech-to-text to produce a list of {word, start, end} entries (one per spoken word), or remove the captions event.",
    });
    return issues;
  }

  const start = ctx.t;
  const end = ctx.t + ctx.dur;

  // 2. At least one word must actually start inside the event window. (A word
  //    that merely overlaps the edge for a moment is not enough to build a
  //    caption from.)
  const startsInWindow = words.filter(
    (word) => word.start >= start - 0.05 && word.start < end,
  );
  if (startsInWindow.length === 0) {
    const firstStart = Math.min(...words.map((word) => word.start));
    const lastEnd = Math.max(...words.map((word) => word.end));
    issues.push({
      level: "error",
      message: `No caption words start inside this captions event (it runs from ${fmt(start)}s to ${fmt(end)}s), so nothing would be shown. Move the event to a stretch that has speech by adjusting its t and dur, or check that the words file covers this part of the video (its words run from ${fmt(firstStart)}s to ${fmt(lastEnd)}s).`,
    });
    return issues;
  }

  // 3. Words that overlap the window need to be on screen long enough to read.
  const readable = words.filter((word) => {
    const visible =
      Math.min(word.end, end) - Math.max(word.start, start);
    return visible >= 0.15;
  });

  if (readable.length === 0) {
    if (ctx.dur < 0.5) {
      issues.push({
        level: "error",
        message: `This captions event is only ${fmt(ctx.dur)}s long and no word stays on screen long enough to read, so it would flash by. Extend the event to at least 0.5s (1-2s is ideal) and line it up with the speech.`,
      });
    } else {
      issues.push({
        level: "error",
        message: `The words near this captions event only graze its edges (no word is visible for more than 0.15s), so nothing can be read. Move the event's t and dur by a little so whole words fall inside its window.`,
      });
    }
    return issues;
  }

  // 4. A very short captions event is readable only if it is a warning; under
  //    half a second there is no time to read even one phrase.
  if (ctx.dur < 0.5) {
    issues.push({
      level: "warning",
      message: `This captions event is only ${fmt(ctx.dur)}s long, which is barely enough time to read a caption. Consider extending its dur to at least 1s (or merging it with the next captions event).`,
    });
  }

  return issues;
};

/* -------------------------------------------------------------------------- */
/* Contract                                                                    */
/* -------------------------------------------------------------------------- */

export const captionsContract: ComponentContract = {
  type: "captions",
  layer: 10,
  schema: captionsSchema,
  Component: Captions,
  preview: {
    id: "preview-captions",
    durationInFrames: 180,
    component: CaptionsPreview,
  },
  footprint: captionsFootprint,
  validate: captionsValidate,
};
