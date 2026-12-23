/* eslint-disable @typescript-eslint/no-explicit-any -- validator/footprint read untrusted plan props defensively before zod has shaped them */
import React from "react";
import {
  AbsoluteFill,
  Img,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {z} from "zod";
import type {
  ComponentContract,
  Footprint,
  Issue,
  Rect,
  ValidationContext,
} from "../lib/contract";
import {VIDEO_SPEC} from "../lib/design-tokens";
import {clamp01, easeOutCubic, lerp} from "../lib/easing";
import {useEventTiming} from "../lib/event-context";
import {pointField, rangeField} from "../lib/field-schemas";
import {PreviewFrame} from "../lib/preview";
import {clampCenterToFrame, percentX, percentY} from "../lib/safe-area";
import {usePrismTheme} from "../lib/theme";

/**
 * sticker_pop
 * -----------
 * One die-cut sticker (or one oversized emoji) that pops on over the footage
 * for a short beat, then leaves again in the last 0.28 seconds of its event.
 *
 * There are two kinds of sticker:
 *  - an emoji, drawn on a cream sticker plate with a deep-pine rim and a
 *    slightly offset accent-coloured second layer, so it reads as a designed
 *    sticker rather than raw text;
 *  - an image file from public/stickers/ (SVG, PNG, JPG, WebP or GIF), which is
 *    already its own die-cut art and is drawn without a backing plate.
 *
 * Timing is always driven by the event slot from useEventTiming(), never by a
 * local timer, so every frame is deterministic and the sticker can never
 * outstay its event.
 */

/* -------------------------------------------------------------------------- */
/* Constants: the small set of numbers that shape the effect.                 */
/* -------------------------------------------------------------------------- */

/** Air kept between the sticker box and the frame edge, in pixels. */
const STICKER_SAFE_MARGIN = 28;

/** A sticker needs this much screen time for its entrance and exit to fit. */
export const STICKER_POP_MIN_EVENT_SECONDS = 0.9;

/** The exit always runs inside this final slice of the event, in seconds. */
export const STICKER_POP_EXIT_SECONDS = 0.28;

/**
 * Share of the exit window used by the visible exit. The motion ends at 76% of
 * the 0.28s window (about 0.213s), which leaves the last ~0.067s — the final
 * two rendered frames at 30 fps — for the component to remove itself from the
 * page completely. Those last frames are then pure backdrop: no faint fade
 * ghost and no lingering drop shadow over the footage.
 */
const EXIT_FINISH_AT = 0.76;

/** How far beyond the frame edge a sliding sticker starts/ends, in pixels. */
const SLIDE_OFFSCREEN_AIR = 64;

/** The quick opacity ramp that keeps the first frames of an entrance soft. */
const ENTRANCE_FADE_SECONDS = 0.1;

/** The soft lift under a sticker. */
const STICKER_DROP_SHADOW = "drop-shadow(0 18px 28px rgba(0, 0, 0, 0.35))";

/** Emoji glyphs come from the operating system's colour emoji font. */
const EMOJI_FONT_STACK =
  '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

/* -------------------------------------------------------------------------- */
/* Asset rules: how a value in `asset` is classified.                        */
/* -------------------------------------------------------------------------- */

/** A value ending in one of these is treated as an image file in public/stickers/. */
const STICKER_FILE_PATTERN = /\.(svg|png|jpe?g|webp|gif)$/i;

/** Any other "name.ext" shape is reported as an unsupported file type. */
const ANY_FILE_EXTENSION_PATTERN = /\.[a-z0-9]{2,5}$/i;

/**
 * Characters a single emoji may be built from: pictographs, joiner/modifier
 * pieces (skin tones, zero-width joiner, variation selectors) and keycap parts.
 * Plain letters are not in this set, so words are rejected.
 */
const EMOJI_CHARACTERS =
  // eslint-disable-next-line no-misleading-character-class -- ZWJ and variation selectors are intentional parts of multi-codepoint emoji here
  /^[\p{Extended_Pictographic}\p{Emoji_Component}\p{Emoji_Modifier}\u200D\uFE0F\u20E3]+$/u;

/** Keycap emoji such as "1️⃣" contain no pictograph, so they get their own test. */
const KEYCAP_EMOJI = /^[0-9#*]\uFE0F?\u20E3$/u;

/** Flag emoji such as "🇳🇬" are pairs of regional-indicator letters. */
const FLAG_EMOJI = /^[\u{1F1E6}-\u{1F1FF}]{2}$/u;

type GraphemeSegmenter = {
  segment: (input: string) => Iterable<unknown>;
};

/**
 * Count visible characters ("graphemes"). A single emoji can be several code
 * points — a family emoji joined by zero-width joiners, a flag, a skin-tone
 * variant — but it is still one grapheme. We use the platform's segmenter when
 * it exists and fall back to code-point counting otherwise.
 */
const countGraphemes = (value: string): number => {
  const Segmenter = (
    Intl as unknown as {
      Segmenter?: new (
        locale: string | undefined,
        options: {granularity: "grapheme"},
      ) => GraphemeSegmenter;
    }
  ).Segmenter;
  if (typeof Segmenter === "function") {
    const segmenter = new Segmenter(undefined, {granularity: "grapheme"});
    return Array.from(segmenter.segment(value)).length;
  }
  return Array.from(value).length;
};

/** True when the value follows the file naming rules for a sticker image. */
const isStickerFile = (value: string): boolean => STICKER_FILE_PATTERN.test(value);

/* -------------------------------------------------------------------------- */
/* Schema: the settings a plan can pass for one sticker event.                */
/* -------------------------------------------------------------------------- */

export const stickerPopSchema = z
  .object({
    asset: z
      .string()
      .trim()
      .min(
        1,
        'Asset cannot be empty. Use one emoji such as "✨" or the file name of an image in public/stickers/, for example "eyes-pop.svg".',
      )
      .describe(
        'What to show. Either exactly ONE emoji (for example "✨", "👀" or "🔥") or the file name of an image inside public/stickers/ (for example "eyes-pop.svg" — write just the name, with no "stickers/" or "public/" prefix). Image files may be .svg, .png, .jpg, .jpeg, .webp or .gif.',
      ),
    pos: pointField(
      {x: 78, y: 30},
      "Centre of the sticker, as percentages of the frame: x 0 = left edge, 100 = right edge; y 0 = top edge, 100 = bottom edge. The default sits in the upper-right area, clear of the caption zone.",
    ),
    size: rangeField({
      min: 120,
      max: 620,
      default: 300,
      meaning:
        "Width and height of the sticker's square art box in pixels. The art keeps its own proportions inside this square. Keep it inside a 28 px margin: larger stickers need to sit closer to the middle of the frame.",
    }),
    anim: z
      .enum(["bounce_in", "spin_in", "slide_in"])
      .default("bounce_in")
      .describe(
        'How the sticker arrives. "bounce_in" (default): slams down from slightly above, growing from 38% to full size with a small bounce. "spin_in": spins in from -220° while growing from 20%. "slide_in": flies in from the nearest side edge with a slight tilt.',
      ),
    dur: z
      .number()
      .finite()
      .positive("dur must be a positive number of seconds.")
      .optional()
      .describe(
        "Optional reminder of how long the sticker is on screen, in seconds. Leave it out: the event's own dur is always used for the animation. If you do include it, it must match the event's dur (within half a frame).",
      ),
    exitAnim: z
      .enum(["none", "fade", "pop_out", "slide_out"])
      .default("fade")
      .describe(
        'How the sticker leaves during the last 0.28 seconds of the event. "fade" (default): fades out and shrinks slightly. "pop_out": twists, shrinks to nothing and blinks out. "slide_out": whips out through the nearest side edge, the same edge slide_in comes from. "none": holds at full size until the event ends.',
      ),
  })
  .strict()
  .describe(
    "A single sticker that pops on over the footage for a short beat. Use it for reactions and emphasis; it sits above captions and doodles.",
  );

export type StickerPopProps = z.infer<typeof stickerPopSchema>;
export type StickerPopAnim = StickerPopProps["anim"];
export type StickerPopExitAnim = StickerPopProps["exitAnim"];

/**
 * A complete, valid set of props for demos and tests. `asset` is required when
 * writing a plan, so the schema itself has no default for it; this object is
 * what the preview and documentation use as a starting point.
 */
export const defaultStickerPopProps: StickerPopProps = {
  asset: "compass-rose.svg",
  pos: {x: 78, y: 30},
  size: 300,
  anim: "bounce_in",
  exitAnim: "fade",
};

/* -------------------------------------------------------------------------- */
/* Placement: where the square art box actually lands on the 1080x1920 frame. */
/* -------------------------------------------------------------------------- */

type StickerPlacement = {
  /** Centre after the safety clamp, in pixels. */
  centerX: number;
  centerY: number;
  /** The box that is actually drawn: always inside the 28 px safety margin. */
  rect: Rect;
};

/**
 * Work out the sticker's box from pos/size, then silently pull it back inside
 * the frame if needed. Validation reports out-of-bounds positions as errors
 * before a render; this clamp is the safety net so art can never be lost off
 * the edge even if the component is driven directly.
 */
const placeSticker = (
  pos: {x: number; y: number},
  size: number,
): StickerPlacement => {
  const fitted = clampCenterToFrame({
    centerX: percentX(pos.x),
    centerY: percentY(pos.y),
    width: size,
    height: size,
    margin: STICKER_SAFE_MARGIN,
  });
  return {
    centerX: fitted.x,
    centerY: fitted.y,
    rect: {
      x: fitted.x - size / 2,
      y: fitted.y - size / 2,
      width: size,
      height: size,
    },
  };
};

/** Read pos/size defensively for the footprint and validator (bad zod input). */
const placementInputs = (
  props: any,
): {pos: {x: number; y: number}; size: number} => {
  const rawPos = props?.pos;
  const pos =
    rawPos &&
    typeof rawPos.x === "number" &&
    Number.isFinite(rawPos.x) &&
    typeof rawPos.y === "number" &&
    Number.isFinite(rawPos.y)
      ? {x: rawPos.x, y: rawPos.y}
      : defaultStickerPopProps.pos;
  const size =
    typeof props?.size === "number" &&
    Number.isFinite(props.size) &&
    props.size > 0
      ? props.size
      : defaultStickerPopProps.size;
  return {pos, size};
};

/**
 * The footprint is the drawn square box (after the same safety clamp the
 * component applies). It is a "solid" sticker: another solid element inside
 * this box would cover it.
 */
const stickerPopFootprint = (props: any): Footprint => {
  const {pos, size} = placementInputs(props);
  return {kind: "solid", rects: [placeSticker(pos, size).rect]};
};

/* -------------------------------------------------------------------------- */
/* Validation: context-aware checks that zod alone cannot make.              */
/* -------------------------------------------------------------------------- */

const formatSeconds = (value: number): string => `${Number(value.toFixed(2))}`;

const describeAssetProblem = (
  asset: string,
  context: ValidationContext,
): Issue | null => {
  const value = asset;
  const examples =
    'Use exactly one emoji (for example "✨", "👀" or "🔥"), or the file name of an image in public/stickers/ including its extension (for example "eyes-pop.svg").';

  if (value.length === 0) {
    return {
      level: "error",
      message: `sticker_pop needs an asset. ${examples}`,
    };
  }

  if (isStickerFile(value)) {
    if (value.startsWith("public/") || value.startsWith("public\\")) {
      return {
        level: "error",
        message: `asset "${value}" includes the "public/" folder. Sticker images are looked up inside public/stickers/ already, so write just the file name, for example "eyes-pop.svg".`,
      };
    }
    if (value.startsWith("stickers/") || value.startsWith("stickers\\")) {
      return {
        level: "error",
        message: `asset "${value}" includes the "stickers/" folder. Write just the file name, for example "eyes-pop.svg" — it is found inside public/stickers/ automatically.`,
      };
    }
    if (
      value.includes("/") ||
      value.includes("\\") ||
      value.includes("..") ||
      value.includes(":")
    ) {
      return {
        level: "error",
        message: `asset "${value}" must be a plain file name with no folders, drive letter or "..". Put the image directly in public/stickers/ and write just its name, for example "eyes-pop.svg".`,
      };
    }
    if (value.replace(/\.[^.]+$/, "").trim().length === 0) {
      return {
        level: "error",
        message: `asset "${value}" needs a file name before its extension, for example "eyes-pop.svg". Put the image in public/stickers/ and write its name there.`,
      };
    }
    if (!context.fileExistsInPublic(`stickers/${value}`)) {
      return {
        level: "error",
        message: `Sticker image "${value}" was not found. Put the file at public/stickers/${value}, or change asset to the name of a file that is already there (or to a single emoji such as "✨").`,
      };
    }
    return null;
  }

  // A name like "photo.txt" (or "art.bmp") is a file, but not a supported one.
  if (ANY_FILE_EXTENSION_PATTERN.test(value)) {
    return {
      level: "error",
      message: `asset "${value}" looks like a file name, but sticker images must be .svg, .png, .jpg, .jpeg, .webp or .gif. Convert the image, put it in public/stickers/, and write just the file name (for example "eyes-pop.svg").`,
    };
  }

  // Not file-shaped: it has to be exactly one emoji.
  const allowedCharacters = EMOJI_CHARACTERS.test(value);
  const hasEmojiCore =
    /\p{Extended_Pictographic}/u.test(value) ||
    KEYCAP_EMOJI.test(value) ||
    FLAG_EMOJI.test(value);
  if (allowedCharacters && hasEmojiCore) {
    if (countGraphemes(value) === 1) {
      return null;
    }
    return {
      level: "error",
      message: `asset "${value}" contains more than one emoji. Use exactly one emoji per sticker (for example "✨", "👀" or "🔥"), or name a sticker image inside public/stickers/ (for example "eyes-pop.svg").`,
    };
  }

  return {
    level: "error",
    message: `asset "${value}" is not an emoji or a sticker image name. ${examples} Plain words are not accepted.`,
  };
};

const describeBoundsProblem = (
  pos: {x: number; y: number},
  size: number,
): Issue | null => {
  const half = size / 2;
  const centerX = percentX(pos.x);
  const centerY = percentY(pos.y);

  const sides: string[] = [];
  if (centerX - half < STICKER_SAFE_MARGIN) sides.push("left");
  if (centerX + half > VIDEO_SPEC.width - STICKER_SAFE_MARGIN) sides.push("right");
  if (centerY - half < STICKER_SAFE_MARGIN) sides.push("top");
  if (centerY + half > VIDEO_SPEC.height - STICKER_SAFE_MARGIN) {
    sides.push("bottom");
  }
  if (sides.length === 0) {
    return null;
  }

  // Percentage limits that keep the whole box inside the 28 px margin. Round
  // towards the inside so the suggested example always validates.
  const minX =
    Math.ceil(((STICKER_SAFE_MARGIN + half) / VIDEO_SPEC.width) * 1000) / 10;
  const maxX =
    Math.floor(
      ((VIDEO_SPEC.width - STICKER_SAFE_MARGIN - half) / VIDEO_SPEC.width) *
        1000,
    ) / 10;
  const minY =
    Math.ceil(((STICKER_SAFE_MARGIN + half) / VIDEO_SPEC.height) * 1000) / 10;
  const maxY =
    Math.floor(
      ((VIDEO_SPEC.height - STICKER_SAFE_MARGIN - half) / VIDEO_SPEC.height) *
        1000,
    ) / 10;

  const fitted = clampCenterToFrame({
    centerX,
    centerY,
    width: size,
    height: size,
    margin: STICKER_SAFE_MARGIN,
  });
  const roundPercent = (value: number): number => Math.round(value * 10) / 10;
  const exampleX = Math.min(
    maxX,
    Math.max(minX, roundPercent((fitted.x / VIDEO_SPEC.width) * 100)),
  );
  const exampleY = Math.min(
    maxY,
    Math.max(minY, roundPercent((fitted.y / VIDEO_SPEC.height) * 100)),
  );

  // Smaller stickers can sit closer to the edge. If even the minimum 120 px
  // sticker cannot fit at this centre, only moving the pos can fix it.
  const maxSizeHere = Math.floor(
    2 *
      Math.min(
        centerX - STICKER_SAFE_MARGIN,
        VIDEO_SPEC.width - STICKER_SAFE_MARGIN - centerX,
        centerY - STICKER_SAFE_MARGIN,
        VIDEO_SPEC.height - STICKER_SAFE_MARGIN - centerY,
      ),
  );
  const canShrink = maxSizeHere >= 120 && maxSizeHere < size;

  const edgeText =
    sides.length === 1
      ? `the ${sides[0]} edge`
      : `the ${sides.slice(0, -1).join(", ")} and ${sides[sides.length - 1]} edges`;

  return {
    level: "error",
    message: `The ${size} px sticker at pos {x: ${pos.x}, y: ${pos.y}} would extend past ${edgeText} of the 1080×1920 frame. A sticker keeps a ${STICKER_SAFE_MARGIN} px margin, so at this size its centre must stay between x ${minX} and ${maxX} and between y ${minY} and ${maxY} (percent). Move it to about {x: ${exampleX}, y: ${exampleY}}${
      canShrink ? `, or reduce size to ${maxSizeHere} px or less` : ""
    }.${
      canShrink
        ? ""
        : " Reducing the size alone cannot fix this at the current position, because the centre itself is too close to the edge — move it inwards."
    }`,
  };
};

const validateStickerPop = (props: any, context: ValidationContext): Issue[] => {
  const issues: Issue[] = [];

  // 1. Asset: one emoji or an existing file name inside public/stickers/.
  if (typeof props?.asset !== "string") {
    issues.push({
      level: "error",
      message:
        'sticker_pop needs an asset: one emoji (for example "✨", "👀" or "🔥") or the file name of an image in public/stickers/ (for example "eyes-pop.svg").',
    });
  } else {
    const assetIssue = describeAssetProblem(props.asset.trim(), context);
    if (assetIssue) issues.push(assetIssue);
  }

  // 2. Optional dur must agree with the event. The event is the authority.
  if (typeof props?.dur === "number" && Number.isFinite(props.dur)) {
    const halfFrame = 0.5 / context.meta.fps;
    if (Math.abs(props.dur - context.dur) > halfFrame) {
      issues.push({
        level: "error",
        message: `This sticker sets dur to ${formatSeconds(
          props.dur,
        )}s, but its event is on screen for ${formatSeconds(
          context.dur,
        )}s. The event's dur always wins: set dur to ${formatSeconds(
          context.dur,
        )} (or delete dur from the props) so the two agree.`,
      });
    }
  }

  // 3. The event must be long enough for both the entrance and the exit.
  if (context.dur < STICKER_POP_MIN_EVENT_SECONDS - 1e-6) {
    issues.push({
      level: "error",
      message: `sticker_pop needs at least ${
        STICKER_POP_MIN_EVENT_SECONDS
      }s on screen so its entrance and its ${STICKER_POP_EXIT_SECONDS}s exit both fit; this event lasts only ${formatSeconds(
        context.dur,
      )}s. Extend the event's dur to at least ${
        STICKER_POP_MIN_EVENT_SECONDS
      }s, or use a shorter effect for this beat.`,
    });
  }

  // 4. The sticker box has to stay inside the frame with the 28 px margin.
  const {pos, size} = placementInputs(props);
  const boundsIssue = describeBoundsProblem(pos, size);
  if (boundsIssue) issues.push(boundsIssue);

  return issues;
};

/* -------------------------------------------------------------------------- */
/* Motion: spring-driven entrance, gentle idle life, and a timed exit.        */
/* -------------------------------------------------------------------------- */

type SpringPreset = {mass: number; stiffness: number; damping: number};

/**
 * Spring presets. Plain-language guide to editing these:
 *  - stiffness: how strongly the spring pulls towards its target. Higher =
 *    faster, snappier arrival.
 *  - damping: how quickly the bounce is used up. Lower = more overshoot
 *    (travel past the target and spring back); higher = calmer settle.
 *  - mass: how heavy the sticker feels. Higher = slower, weightier motion.
 * These are all frame-based, so the same frame always renders identically.
 */
const SPRINGS = {
  // bounce_in: scale pops past 100% by about 10% then settles.
  bounceScale: {mass: 0.62, stiffness: 190, damping: 11},
  // bounce_in: the drop overshoots slightly below the resting spot and bounces.
  bounceDrop: {mass: 0.65, stiffness: 170, damping: 11.5},
  // bounce_in: tilt eases back to level with only a hint of overshoot.
  bounceTilt: {mass: 0.8, stiffness: 140, damping: 15},
  // spin_in: a bouncy turn that overshoots 0° by about 25° before settling.
  spinTurn: {mass: 0.7, stiffness: 160, damping: 12},
  // spin_in: scale grows from 20% and overshoots by about 10%.
  spinScale: {mass: 0.7, stiffness: 160, damping: 11.5},
  // spin_in: small downward settle.
  spinDrop: {mass: 0.7, stiffness: 160, damping: 13},
  // slide_in: travel overshoots the resting spot by about 3.5% and returns.
  slideTravel: {mass: 0.8, stiffness: 150, damping: 16},
  // slide_in: the tilt settles with a tiny 2% overshoot.
  slideTilt: {mass: 0.8, stiffness: 150, damping: 17},
  // slide_in: slight growth from 86% to 100% with a small overshoot.
  slideScale: {mass: 0.7, stiffness: 170, damping: 13},
  // slide_in: a touch of vertical settle as it arrives.
  slideDrop: {mass: 0.7, stiffness: 160, damping: 13},
} satisfies Record<string, SpringPreset>;

/** Remotion's spring from 0 to 1. Lower damping gives the overshoot. */
const popSpring = (frame: number, fps: number, preset: SpringPreset): number =>
  spring({frame, fps, config: preset, from: 0, to: 1});

/** Smooth 0→1 ramp between two times (in seconds). */
const smoothstep = (from: number, to: number, value: number): number => {
  const progress = clamp01((value - from) / (to - from));
  return progress * progress * (3 - 2 * progress);
};

type StickerMotion = {
  /** Offset from the resting spot, in pixels. */
  x: number;
  y: number;
  /** Rotation in degrees. */
  rotation: number;
  scale: number;
  opacity: number;
  /**
   * True once a fade / pop_out / slide_out has completely finished. The
   * component then renders nothing at all for the last frames, so neither the
   * sticker nor its CSS drop shadow can leave a trace. "none" never hides.
   */
  hidden: boolean;
};

/**
 * The whole animation as a pure function of the local frame. Keeping it out of
 * the component makes it easy to reason about: one frame in, one pose out.
 * It is exported so the pose at any frame can be inspected or tested without
 * rendering anything.
 */
export const getStickerPopMotion = ({
  frame,
  fps,
  eventDur,
  anim,
  exitAnim,
  size,
  centerX,
}: {
  frame: number;
  fps: number;
  eventDur: number;
  anim: StickerPopAnim;
  exitAnim: StickerPopExitAnim;
  size: number;
  centerX: number;
}): StickerMotion => {
  const t = frame / fps;

  // A very short fade-in so frame 0 is soft and the spring never starts as a
  // hard cut. By frame 3 the sticker is fully opaque.
  const appear = easeOutCubic(
    clamp01(frame / Math.max(1, fps * ENTRANCE_FADE_SECONDS)),
  );

  let x = 0;
  let y = 0;
  let rotation = 0;
  let scale = 1;

  if (anim === "bounce_in") {
    // Slams down from above: starts 40% of its own height higher and at 38%
    // size, tilted -10°. The springs overshoot so it lands low, swells a
    // little past full size, then bounces back to rest.
    const grow = popSpring(frame, fps, SPRINGS.bounceScale);
    const drop = popSpring(frame, fps, SPRINGS.bounceDrop);
    const tilt = popSpring(frame, fps, SPRINGS.bounceTilt);
    y = -0.4 * size * (1 - drop);
    scale = lerp(0.38, 1, grow);
    rotation = lerp(-10, 0, tilt);
  } else if (anim === "spin_in") {
    // Spins in from -220° while growing from 20% to full size, dropping a
    // little into place. The turn overshoots 0° by roughly 25°.
    const turn = popSpring(frame, fps, SPRINGS.spinTurn);
    const grow = popSpring(frame, fps, SPRINGS.spinScale);
    const drop = popSpring(frame, fps, SPRINGS.spinDrop);
    rotation = lerp(-220, 0, turn);
    scale = lerp(0.2, 1, grow);
    y = -0.12 * size * (1 - drop);
  } else {
    // slide_in: enters from the nearest side edge, entirely off screen, with a
    // slight tilt toward that edge; the spring carries it a little past its
    // resting spot and back.
    const fromLeft = centerX <= VIDEO_SPEC.width / 2;
    const startX = fromLeft
      ? -size / 2 - SLIDE_OFFSCREEN_AIR
      : VIDEO_SPEC.width + size / 2 + SLIDE_OFFSCREEN_AIR;
    const travel = popSpring(frame, fps, SPRINGS.slideTravel);
    const tilt = popSpring(frame, fps, SPRINGS.slideTilt);
    const grow = popSpring(frame, fps, SPRINGS.slideScale);
    const drop = popSpring(frame, fps, SPRINGS.slideDrop);
    x = (startX - centerX) * (1 - travel);
    y = -0.1 * size * (1 - drop);
    rotation = (fromLeft ? -9 : 9) * (1 - tilt);
    scale = lerp(0.86, 1, grow);
  }

  // Exit: starts at eventDur - 0.28s. Dividing by EXIT_FINISH_AT squeezes the
  // visible exit into the first 76% of that window. Once it reaches 1 the
  // sticker is marked hidden and the component unmounts it for the event's
  // final frames — that is what keeps the drop shadow off the last frames.
  const exitRaw = clamp01(
    (t - (eventDur - STICKER_POP_EXIT_SECONDS)) / STICKER_POP_EXIT_SECONDS,
  );
  const exit = exitAnim === "none" ? 0 : clamp01(exitRaw / EXIT_FINISH_AT);
  const hidden = exitAnim !== "none" && exit >= 1;

  // Idle life: once the entrance has mostly settled, the sticker breathes
  // (±1.2% scale) and sways (±0.8°) on two slow, out-of-step sine waves. The
  // weight ramps in and fades out as the exit starts, so it never fights the
  // exit and never runs during the entrance's spring bounce.
  const idleIn = smoothstep(0.5, 0.9, t);
  const idleWeight = idleIn * (1 - exit);
  const breath = Math.sin((2 * Math.PI * (t - 0.5)) / 1.4);
  const sway = Math.sin((2 * Math.PI * (t - 0.5)) / 2.1 + 0.6);
  scale *= 1 + 0.012 * breath * idleWeight;
  rotation += 0.8 * sway * idleWeight;
  y -= 0.005 * size * breath * idleWeight;

  let opacity = appear;

  if (exit > 0) {
    if (exitAnim === "fade") {
      // Fade to nothing while shrinking by 8%; simple and calm.
      opacity *= 1 - exit;
      scale *= 1 - 0.08 * exit;
    } else if (exitAnim === "pop_out") {
      // Twist and shrink, with the fade saved for the end so the sticker keeps
      // its colour while it is still big enough to read.
      const twist = exit * exit;
      scale *= 1 - 0.94 * twist;
      rotation += 40 * twist;
      opacity *= 1 - smoothstep(0.45, 0.95, exit);
    } else {
      // slide_out: whip out through the same nearest side edge slide_in uses,
      // accelerating as it goes and leaning into the direction of travel.
      const leavingLeft = centerX <= VIDEO_SPEC.width / 2;
      const clearX = leavingLeft
        ? -size / 2 - SLIDE_OFFSCREEN_AIR
        : VIDEO_SPEC.width + size / 2 + SLIDE_OFFSCREEN_AIR;
      const fly = exit * exit;
      x += (clearX - centerX) * fly;
      rotation += (leavingLeft ? -14 : 14) * fly;
      scale *= 1 - 0.04 * exit;
      // Fade the last sliver as it leaves, so the hand-off to "unmounted" has
      // no visible step (and any shadow at the frame edge is already gone).
      opacity *= 1 - smoothstep(0.7, 0.97, exit);
    }
  }

  return {
    x,
    y,
    rotation,
    scale,
    opacity: hidden ? 0 : clamp01(opacity),
    hidden,
  };
};

/* -------------------------------------------------------------------------- */
/* Drawing: emoji sticker plate and file sticker art.                        */
/* -------------------------------------------------------------------------- */

/** A four-point sparkle, drawn around the origin of a 56×56 viewBox. */
const SPARKLE_PATH =
  "M28 7 L33.4 22.6 L49 28 L33.4 33.4 L28 49 L22.6 33.4 L7 28 L22.6 22.6 Z";

/**
 * Emoji treatment: the glyph sits on a cream, rounded-square "squircle" plate
 * with a deep-pine rim and an accent-coloured second plate peeking out below.
 * A small accent sparkle is pinned to the plate's top-right corner. The plate
 * is tilted -5° while the emoji itself stays upright so it remains crisp and
 * readable.
 */
const EmojiSticker: React.FC<{emoji: string; size: number}> = ({emoji, size}) => {
  const {palette} = usePrismTheme();
  // Plate 93% of the box. With the -5° tilt and rounded corners, the plate plus
  // its peeking second layer still fits inside the square box at rest.
  const plateSize = size * 0.93;
  const plateOffset = (size - plateSize) / 2;
  const radius = plateSize * 0.3;
  const rim = Math.max(4, size * 0.028);
  // The accent second layer shows only as a thin rim below/right (about 5 px at
  // size 300) — enough to suggest thickness without looking like a badge.
  const secondLayer = size * 0.016;
  const sparkleSize = plateSize * 0.24;

  return (
    <div style={{position: "absolute", inset: 0}}>
      {/* Plate + second layer + sparkle share one tilt. */}
      <div
        style={{
          position: "absolute",
          left: plateOffset,
          top: plateOffset,
          width: plateSize,
          height: plateSize,
          transform: "rotate(-5deg)",
          transformOrigin: "50% 50%",
        }}
      >
        {/* Accent-coloured copy peeking out below/right: the sticker's thickness. */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            transform: `translate(${secondLayer}px, ${secondLayer}px)`,
            borderRadius: radius,
            background: palette.accent,
          }}
        />
        {/* Cream face with a deep-pine rim. */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: radius,
            background: palette.text,
            border: `${rim}px solid ${palette.bg}`,
            boxSizing: "border-box",
          }}
        />
        {/* Small sparkle pinned to the upper-right corner, die-cut like the plate. */}
        <svg
          viewBox="0 0 56 56"
          width={sparkleSize}
          height={sparkleSize}
          aria-hidden="true"
          style={{
            position: "absolute",
            top: -sparkleSize * 0.14,
            right: -sparkleSize * 0.12,
            transform: "rotate(10deg)",
            overflow: "visible",
          }}
        >
          <path
            d={SPARKLE_PATH}
            fill={palette.text}
            stroke={palette.text}
            strokeWidth={9}
            strokeLinejoin="round"
          />
          <path
            d={SPARKLE_PATH}
            fill={palette.bg}
            stroke={palette.bg}
            strokeWidth={5}
            strokeLinejoin="round"
          />
          <path d={SPARKLE_PATH} fill={palette.accent} />
        </svg>
      </div>

      {/* The emoji itself: upright, centred, and large enough to dominate.
          0.80 × size leaves about 11 px of cream air inside the rim at size 300,
          even for wide glyphs such as "👀". */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: EMOJI_FONT_STACK,
          fontSize: size * 0.8,
          lineHeight: 1,
          color: palette.text,
        }}
      >
        <span style={{display: "block"}}>{emoji}</span>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* The component.                                                             */
/* -------------------------------------------------------------------------- */

export const StickerPop: React.FC<StickerPopProps> = ({
  asset,
  pos = defaultStickerPopProps.pos,
  size = defaultStickerPopProps.size,
  anim = defaultStickerPopProps.anim,
  exitAnim = defaultStickerPopProps.exitAnim,
}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {dur: eventDur} = useEventTiming();

  const value = typeof asset === "string" ? asset.trim() : "";
  if (value.length === 0) {
    // The validator reports the real problem before a render; this only keeps
    // a careless direct call from crashing.
    return null;
  }

  const placement = placeSticker(pos, size);
  const motion = getStickerPopMotion({
    frame,
    fps,
    eventDur,
    anim,
    exitAnim,
    size,
    centerX: placement.centerX,
  });

  if (motion.hidden) {
    // The exit has finished. Draw nothing at all: removing the whole wrapper
    // (rather than only lowering its opacity) also removes the CSS drop shadow,
    // so the event's final frames show just the footage with no ghost left.
    return null;
  }

  const isFile = isStickerFile(value);

  return (
    <AbsoluteFill style={{pointerEvents: "none"}}>
      <div
        style={{
          position: "absolute",
          left: placement.rect.x,
          top: placement.rect.y,
          width: size,
          height: size,
          opacity: motion.opacity,
          // Move, turn, then grow — all around the sticker's centre.
          transform: `translate(${motion.x}px, ${motion.y}px) rotate(${motion.rotation}deg) scale(${motion.scale})`,
          transformOrigin: "50% 50%",
          // Soft lift under the whole silhouette. It is part of the sticker's
          // pose, so it moves and rotates with it.
          filter: STICKER_DROP_SHADOW,
        }}
      >
        {isFile ? (
          <Img
            src={staticFile(`stickers/${value}`)}
            style={{
              display: "block",
              width: "100%",
              height: "100%",
              objectFit: "contain",
            }}
          />
        ) : (
          <EmojiSticker emoji={value} size={size} />
        )}
      </div>
    </AbsoluteFill>
  );
};

/* -------------------------------------------------------------------------- */
/* Standalone preview.                                                        */
/* -------------------------------------------------------------------------- */

/**
 * The preview's event lasts 2.4s, and the composition lasts exactly 2.4s too
 * (72 frames at 30 fps), so it shows the full entrance, a hold with idle life,
 * and the exit. The exit's visible motion finishes around frame 69, and the
 * final two frames (70 and 71) render only the backdrop — the sticker wrapper,
 * including its drop shadow, is unmounted — so the preview ends on a clean
 * frame with no fade ghost.
 *
 * The demo is the compass-rose emblem at the size and position the sample video
 * uses: upper-right, 300 px, a bounce-in, and the default gently fading exit.
 * (The other sticker files in public/stickers, including eyes-pop.svg, work the
 * same way — swap the asset name to preview them.)
 */
const STICKER_PREVIEW_EVENT_SECONDS = 2.4;
const STICKER_PREVIEW_FRAMES = 72;

const STICKER_PREVIEW_PROPS: StickerPopProps = {
  asset: "compass-rose.svg",
  pos: {x: 76, y: 32},
  size: 300,
  anim: "bounce_in",
  exitAnim: "fade",
};

export const StickerPopPreview: React.FC = () => {
  return (
    <PreviewFrame eventDur={STICKER_PREVIEW_EVENT_SECONDS}>
      <StickerPop {...STICKER_PREVIEW_PROPS} />
    </PreviewFrame>
  );
};

/* -------------------------------------------------------------------------- */
/* Contract: everything the registry and validator need.                      */
/* -------------------------------------------------------------------------- */

export const stickerPopContract: ComponentContract = {
  type: "sticker_pop",
  layer: 30,
  schema: stickerPopSchema,
  Component: StickerPop,
  preview: {
    id: "preview-sticker-pop",
    durationInFrames: STICKER_PREVIEW_FRAMES,
    component: StickerPopPreview,
  },
  footprint: stickerPopFootprint,
  validate: validateStickerPop,
};
