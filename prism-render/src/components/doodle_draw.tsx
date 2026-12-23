import React, {useMemo} from "react";
import {AbsoluteFill, Sequence, useCurrentFrame} from "remotion";
import {z} from "zod";
import {mixHex, resolveColor} from "../lib/colors";
import type {ComponentContract, Issue, ValidationContext} from "../lib/contract";
import {VIDEO_SPEC} from "../lib/design-tokens";
import {clamp, clamp01, seededRandom} from "../lib/easing";
import {useEventTiming} from "../lib/event-context";
import {colorField, pointField, rangeField} from "../lib/field-schemas";
import {PreviewFrame} from "../lib/preview";
import {
  clampCenterToFrame,
  percentX,
  percentY,
} from "../lib/safe-area";
import {usePrismTheme} from "../lib/theme";

/**
 * doodle_draw
 * ===========
 * A hand-drawn marker doodle that draws itself on screen: an arrow, a circle,
 * an underline, a star and so on. It is made of a few SVG strokes, each one
 * "drawn" by animating its dash pattern (the classic stroke-dash trick): the
 * full path is measured as 1 unit and the visible part grows from 0 to 1, with
 * round caps so the growing tip looks like the nib of a marker.
 *
 * Why it looks hand-made
 * ----------------------
 * Every shape is built from points that have a seeded, deterministic wobble
 * (no Math.random, so every render worker draws the exact same line). Curved
 * strokes run through a Catmull-Rom spline so they flow like a wrist movement;
 * straight strokes (zigzag, star) stay sharp with round joins. The `wobble`
 * setting scales all of that: 0 is a clean vector shape, 2 is clearly sketchy.
 *
 * Readability
 * -----------
 * Each coloured stroke sits on a wider, semi-transparent dark "ink" stroke
 * (the halo), and the halo draws in lock-step underneath. That dark edge is
 * what keeps yellow or white doodles readable over bright or busy footage.
 *
 * Timing
 * ------
 * `drawDur` is the total drawing time. Individual strokes own a slice of that
 * time (a share of the pen's journey), and neighbouring slices overlap a
 * little so the pen never looks like it is waiting. When the last stroke is
 * done the doodle simply holds, fully drawn, until the event ends.
 */

/* -------------------------------------------------------------------------- */
/* Settings                                                                    */
/* -------------------------------------------------------------------------- */

/** The eight available doodles. Order matters only for docs. */
export const DOODLE_SHAPES = [
  "underline",
  "arrow_curved",
  "arrow_straight",
  "circle",
  "star",
  "sparkle",
  "zigzag",
  "check",
] as const;

export type DoodleShapeName = (typeof DOODLE_SHAPES)[number];

export const doodleDrawSchema = z
  .object({
    shape: z
      .enum(DOODLE_SHAPES)
      .default("underline")
      .describe(
        "Which doodle to draw. underline: a loose underline with a shorter second pass (great under a key phrase). arrow_curved: a sweeping arrow that curls into its tip. arrow_straight: a quick straight-ish arrow. circle: a round hand-drawn loop with a slight overlap (its box is square, so it reads as a true circle — ideal for circling a word or a sticker). star: a five-point star. sparkle: a four-point sparkle with two small glints. zigzag: an uneven energetic zigzag. check: a two-stroke tick with a flick.",
      ),
    pos: pointField(
      {x: 50, y: 78},
      "Where the CENTRE of the doodle's box sits, in percentages of the frame (x: 0 = left edge, 100 = right edge; y: 0 = top edge, 100 = bottom edge). Use this to place the doodle over the thing it points at or underlines. The centre is nudged inward automatically if the box would touch the frame edge, so a doodle is never cut off.",
    ),
    size: rangeField({
      min: 240,
      max: 900,
      default: 420,
      meaning:
        "Width of the doodle's box in pixels (240-900); the height follows the shape's own proportions. Around 420 suits an underline or a small arrow; 520-700 makes a bold circle or star. The visible ink is roughly this wide once the outline is included.",
    }),
    color: colorField(
      "accent",
      "Colour of the marker stroke, e.g. the accent colour so the doodle matches the rest of the video, or a hex colour for a one-off. A dark ink outline is added automatically so the stroke stays readable over any footage.",
    ),
    strokeWidth: rangeField({
      min: 4,
      max: 32,
      default: 14,
      meaning:
        "Thickness of the coloured stroke in pixels. 10-16 looks like a marker (the default 14); 4-8 is a fine pen; 20-32 is a chunky highlighter.",
    }),
    drawDur: rangeField({
      min: 0.2,
      max: 4,
      default: 1.1,
      meaning:
        "How many seconds the doodle takes to draw itself, start to finish. The event's dur must be at least this long so the last stroke is not cut off; after that the doodle just holds.",
    }),
    wobble: rangeField({
      min: 0,
      max: 2,
      default: 0.6,
      meaning:
        "How rough and hand-made the line looks. 0 is a clean vector shape with no jitter; 0.6 (the default) is a relaxed, natural marker line; 2 is clearly sketchy and wobbly, but never out of control.",
    }),
  })
  .strict()
  .describe(
    "A hand-drawn marker doodle that draws itself stroke by stroke: underline, arrow_curved, arrow_straight, circle, star, sparkle, zigzag or check. Place it by the centre of its box with pos, size it with size, and give the event at least drawDur seconds so the drawing can finish. Doodles are decorative ink: they can sit over footage, circle a word or underline a caption without blocking it.",
  );

export type DoodleDrawProps = z.infer<typeof doodleDrawSchema>;

/** The settings used when a plan gives an event no props at all. */
export const defaultDoodleDrawProps: DoodleDrawProps = doodleDrawSchema.parse(
  {},
);

/* -------------------------------------------------------------------------- */
/* Geometry: raw shapes in a 400-unit-wide "sketch book"                       */
/* -------------------------------------------------------------------------- */

/**
 * Every doodle is drawn in a 400-unit-wide design space. The height depends on
 * the shape; the finished drawing is scaled to fit the on-screen box, so these
 * numbers are only proportions. Stroke width is specified on screen in pixels
 * and converted when the drawing is fitted.
 */
const VIEW_WIDTH = 400;

/** Space (in px) kept between the doodle's box and the frame edge. */
const DOODLE_FRAME_MARGIN = 36;

/** Frames kept free at the end of the slot so the last stroke is complete before the slot ends. */
const END_SETTLE_FRAMES = 2;

/** Extra px of air between the halo and the edge of the SVG. */
const SAFETY_PX = 2;

/** Extra design units added to the measured ink box so spline overshoot never clips. */
const FIT_SLACK = 4;

const DEG = Math.PI / 180;

type Pt = {x: number; y: number};

type ShapeBox = {readonly width: number; readonly height: number};

/**
 * Height of each shape's design space. Shape "width" is always VIEW_WIDTH.
 * Tall shapes (star, sparkle) get a tall box; flat shapes (underline, zigzag)
 * get a short one, so the pos/size footprint hugs the artwork. The circle's
 * box is square (400 x 400), matching its round loop: its ink is fitted by its
 * real bounds, so the loop fills the square evenly and reads as a true circle.
 */
const SHAPE_BOX: Record<DoodleShapeName, ShapeBox> = {
  arrow_curved: {width: VIEW_WIDTH, height: 300},
  arrow_straight: {width: VIEW_WIDTH, height: 190},
  circle: {width: VIEW_WIDTH, height: 400},
  underline: {width: VIEW_WIDTH, height: 150},
  star: {width: VIEW_WIDTH, height: 380},
  sparkle: {width: VIEW_WIDTH, height: 360},
  zigzag: {width: VIEW_WIDTH, height: 160},
  check: {width: VIEW_WIDTH, height: 280},
};

/** A fixed "random" starting point per shape, so each doodle has its own character. */
const SHAPE_SEEDS: Record<DoodleShapeName, number> = {
  arrow_curved: 11.3,
  arrow_straight: 23.7,
  circle: 31.1,
  underline: 41.9,
  star: 53.7,
  sparkle: 67.3,
  zigzag: 71.7,
  check: 83.1,
};

/**
 * Creates a deterministic jitter function for one shape. Each call returns an
 * offset between -amp and +amp. The offsets are driven by the seeded random
 * helper, so they are identical on every frame and every render worker. All
 * offsets are multiplied by `wobble`, which is zero at wobble 0: that is what
 * makes wobble 0 a perfectly clean vector and wobble 2 a rough sketch.
 */
const makeJitter = (
  shape: DoodleShapeName,
  wobble: number,
): ((amp: number) => number) => {
  const base = SHAPE_SEEDS[shape];
  let call = 0;
  return (amp: number): number => {
    call += 1;
    return (seededRandom(base + call * 9.73) - 0.5) * 2 * amp * wobble;
  };
};

/**
 * One pen stroke in its raw design-space form.
 *  - "smooth" strokes flow through a spline; "sharp" strokes are straight
 *    segments joined at a corner (star, zigzag).
 *  - corners: point indexes where a smooth stroke is allowed to kink (used for
 *    the sharp tips of a sparkle).
 *  - start/end: the slice of the drawing window this stroke owns (0..1).
 *  - widthFactor: thickness relative to the main stroke (lighter echo strokes).
 */
type RawStroke = {
  pts: Pt[];
  line: "smooth" | "sharp";
  corners?: number[];
  start: number;
  end: number;
  widthFactor: number;
};

type RawDoodle = {
  viewHeight: number;
  strokes: RawStroke[];
};

/** Round to 2 decimals for compact, stable SVG path text. */
const fmt = (value: number): string => String(Math.round(value * 100) / 100);

/**
 * Turn a stroke's points into an SVG path.
 *  - "sharp": M/L polyline.
 *  - "smooth": Catmull-Rom spline converted to cubic Béziers. For each point,
 *    the curve's tangent comes from its neighbours, so the line bends smoothly
 *    through every point (that is what makes the hand-drawn curves flow).
 *    "corners" split the spline into separate runs joined with a straight
 *    segment, keeping the tips pointed.
 */
const pathFromPoints = (stroke: RawStroke): string => {
  const {pts, line, corners} = stroke;
  if (pts.length === 0) {
    return "";
  }

  if (line === "sharp") {
    return pts
      .map(
        (p, index) =>
          `${index === 0 ? "M" : "L"} ${fmt(p.x)} ${fmt(p.y)}`,
      )
      .join(" ");
  }

  const breaks = new Set<number>(corners ?? []);
  let d = `M ${fmt(pts[0].x)} ${fmt(pts[0].y)}`;

  const emitRun = (from: number, to: number): void => {
    for (let i = from; i < to; i++) {
      // Neighbours are clamped at the ends of the run: the first and last
      // segment of a stroke use the end point itself as their outer neighbour.
      const p0 = pts[Math.max(from, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(to, i + 2)];
      const c1x = p1.x + (p2.x - p0.x) / 6;
      const c1y = p1.y + (p2.y - p0.y) / 6;
      const c2x = p2.x - (p3.x - p1.x) / 6;
      const c2y = p2.y - (p3.y - p1.y) / 6;
      d += ` C ${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(p2.x)} ${fmt(p2.y)}`;
    }
  };

  let runStart = 0;
  for (let i = 1; i < pts.length; i++) {
    if (breaks.has(i)) {
      emitRun(runStart, i);
      runStart = i;
    }
  }
  emitRun(runStart, pts.length - 1);

  return d;
};

/** Sample a cubic Bézier from just after its start up to and including its end. */
const sampleCubic = (
  p0: Pt,
  c1: Pt,
  c2: Pt,
  p3: Pt,
  steps: number,
): Pt[] => {
  const out: Pt[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push({
      x:
        u * u * u * p0.x +
        3 * u * u * t * c1.x +
        3 * u * t * t * c2.x +
        t * t * t * p3.x,
      y:
        u * u * u * p0.y +
        3 * u * u * t * c1.y +
        3 * u * t * t * c2.y +
        t * t * t * p3.y,
    });
  }
  return out;
};

/* -------------------------------------------------------------------------- */
/* The individual doodles                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Arrows. Both share one builder: a quadratic shaft with a sideways "bow", and
 * two barbs that leave the tip and walk back along the shaft, turned left and
 * right. The curved arrow has a deep bow and bigger, slightly curved barbs;
 * the straight one is nearly straight, the way a fast pen line is.
 */
const buildArrow = (
  shape: "arrow_curved" | "arrow_straight",
  wobble: number,
): RawStroke[] => {
  const rand = makeJitter(shape, wobble);
  const curved = shape === "arrow_curved";

  // Start (tail), end (tip) and how far the middle bows away from a straight line.
  const start: Pt = curved ? {x: 62, y: 246} : {x: 64, y: 100};
  const end: Pt = curved ? {x: 334, y: 86} : {x: 336, y: 88};
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  const nx = -dy / length;
  const ny = dx / length;
  const bow = curved ? -68 + rand(7) : -6 + rand(5);
  const control: Pt = {
    x: (start.x + end.x) / 2 + nx * bow,
    y: (start.y + end.y) / 2 + ny * bow,
  };

  // Direction the shaft is travelling when it reaches the tip.
  const tipDirX = end.x - control.x;
  const tipDirY = end.y - control.y;
  const tipDirLen = Math.hypot(tipDirX, tipDirY);
  const ux = tipDirX / tipDirLen;
  const uy = tipDirY / tipDirLen;

  // One shared tip, nudged a hair. The shaft and both barbs all meet here, so
  // the arrowhead stays connected even when wobble is high.
  const tip: Pt = {x: end.x + rand(1.4), y: end.y + rand(1.4)};

  // Sample the shaft. Jitter fades to nothing at both ends so the tail and the
  // tip stay where they belong; the curve in between wanders.
  const shaft: Pt[] = [{x: start.x + rand(0.8), y: start.y + rand(0.8)}];
  const shaftSteps = 16;
  for (let i = 1; i < shaftSteps; i++) {
    const t = i / shaftSteps;
    const u = 1 - t;
    const pinch = Math.sin(Math.PI * t); // 0 at the ends, 1 in the middle
    shaft.push({
      x:
        u * u * start.x +
        2 * u * t * control.x +
        t * t * end.x +
        rand(5 * pinch),
      y:
        u * u * start.y +
        2 * u * t * control.y +
        t * t * end.y +
        rand(5 * pinch),
    });
  }
  shaft.push(tip);

  // Two barbs, tip -> back along the shaft, each turned by the spread angle.
  const spreadDeg = curved ? 31 : 29;
  const headLength = curved ? 72 : 64;
  const barbs: RawStroke[] = [1, -1].map((side, index): RawStroke => {
    const angle = (spreadDeg + rand(1.6)) * DEG * side;
    const backX = -ux;
    const backY = -uy;
    const dirX = backX * Math.cos(angle) - backY * Math.sin(angle);
    const dirY = backX * Math.sin(angle) + backY * Math.cos(angle);
    const len = headLength * (1 + rand(0.05));
    // The outward side of this barb (away from the other barb) is where the
    // middle of the barb bulges, so the arrowhead looks flicked, not ruled.
    const outX = -dirY * side;
    const outY = dirX * side;
    const bowAmount = (curved ? 4.5 : 2.5) + wobble * 2.2;
    return {
      pts: [
        tip,
        {
          x:
            tip.x +
            dirX * len * 0.5 +
            outX * bowAmount +
            rand(2.2),
          y:
            tip.y +
            dirY * len * 0.5 +
            outY * bowAmount +
            rand(2.2),
        },
        {x: tip.x + dirX * len + rand(2.6), y: tip.y + dirY * len + rand(2.6)},
      ],
      line: "smooth",
      start: index === 0 ? 0.64 : 0.74,
      end: index === 0 ? 0.87 : 1,
      widthFactor: 0.94,
    };
  });

  return [
    // The shaft leads; the barbs start just before it lands so the arrowhead
    // is already being drawn as the tip arrives.
    {pts: shaft, line: "smooth", start: 0, end: 0.7, widthFactor: 1},
    ...barbs,
  ];
};

/**
 * A hand-drawn circle: a near-round loop traced for a little over a full turn,
 * so the end overlaps the start the way a quick marker loop does. The design
 * box for this shape is square (400 x 400) and the loop's two radii are only a
 * hair apart (150 x 147, centred at 200, 200), so it reads as a real circle
 * rather than a stretched oval — including when it is drawn around a sticker.
 * A slow "breathing" radius plus per-point jitter keeps it from looking
 * compass-drawn; at wobble 0 it is an almost perfect, clean ring.
 */
const buildCircle = (wobble: number): RawStroke[] => {
  const rand = makeJitter("circle", wobble);
  const cx = 200;
  const cy = 200;
  const rx = 150;
  const ry = 147;
  const startAngle = -102 * DEG;
  const sweep = 394 * DEG; // 34 degrees of overlap
  const steps = 30;
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = startAngle + (sweep * i) / steps;
    const breathe = 1 + 0.018 * wobble * Math.sin(a * 2 + 0.7);
    pts.push({
      x: cx + Math.cos(a) * rx * breathe + rand(4.8),
      y: cy + Math.sin(a) * ry * breathe + rand(4.8),
    });
  }
  return [{pts, line: "smooth", start: 0, end: 1, widthFactor: 1}];
};

/**
 * A loose underline: a long stroke that dips slightly and lifts at the end,
 * followed by a shorter second pass underneath, like someone underlining a
 * word twice for emphasis. The second pass overlaps the end of the first.
 */
const buildUnderline = (wobble: number): RawStroke[] => {
  const rand = makeJitter("underline", wobble);
  const main: Pt[] = [];
  const mainSteps = 16;
  for (let i = 0; i <= mainSteps; i++) {
    const t = i / mainSteps;
    main.push({
      x: 42 + 316 * t + rand(2.6),
      y: 74 + 9 * Math.sin(Math.PI * t) - 7 * t + rand(6.5),
    });
  }
  const echo: Pt[] = [];
  const echoSteps = 9;
  for (let i = 0; i <= echoSteps; i++) {
    const t = i / echoSteps;
    echo.push({
      x: 152 + 188 * t + rand(2.4),
      y: 99 + 5 * Math.sin(Math.PI * t) + rand(4.2),
    });
  }
  return [
    {pts: main, line: "smooth", start: 0, end: 0.8, widthFactor: 1},
    // The return pass is quicker and thinner: the "flick" of the marker.
    {pts: echo, line: "smooth", start: 0.56, end: 1, widthFactor: 0.72},
  ];
};

/**
 * A five-point star drawn in one go. Corners are straight segments with round
 * joins; the jitter bends the angles and radii so the points are uneven. The
 * pen overshoots the first point slightly, closing the star with a hand-drawn
 * overlap instead of a perfect seam.
 */
const buildStar = (wobble: number): RawStroke[] => {
  const rand = makeJitter("star", wobble);
  const cx = 200;
  const cy = 190;
  const outer = 128;
  const inner = 58;
  const pts: Pt[] = [];
  for (let k = 0; k < 10; k++) {
    const isOuter = k % 2 === 0;
    const angle = (-90 + k * 36) * DEG + rand(2.2 * DEG);
    const radius = (isOuter ? outer : inner) + rand(isOuter ? 5.5 : 4);
    pts.push({
      x: cx + Math.cos(angle) * radius + rand(2.4),
      y: cy + Math.sin(angle) * radius + rand(2.4),
    });
  }
  // Closing point: near the top again, nudged in the direction the pen was
  // already heading, which leaves a small overlap across the first segment.
  const closeAngle = -90 * DEG + rand(2.2 * DEG);
  const closeRadius = outer + rand(4);
  pts.push({
    x: cx + Math.cos(closeAngle) * closeRadius + rand(2.4) + 6 * wobble,
    y: cy + Math.sin(closeAngle) * closeRadius + rand(2.4) + 5 * wobble,
  });
  return [{pts, line: "sharp", start: 0, end: 1, widthFactor: 1}];
};

/**
 * Points for a four-point sparkle: four sharp tips (top, right, bottom, left)
 * joined by concave curves that pull toward the centre. Each side is a cubic
 * Bézier; `steps` samples per side are collected so the spline follows the
 * curve, and the tip indexes are marked as corners to keep them pointed.
 *
 * With `overlap`, the pen finishes slightly past the top tip, leaving a small
 * loop where it started. `amp` controls how much the tips and controls wander.
 */
const sparklePoints = (
  rand: (amp: number) => number,
  center: Pt,
  rx: number,
  ry: number,
  steps: number,
  overlap: boolean,
  amp: number,
): {pts: Pt[]; corners: number[]} => {
  const tipJ = amp * 0.9;
  const ctrlJ = amp * 0.75;

  const top: Pt = {x: center.x + rand(tipJ), y: center.y - ry + rand(tipJ)};
  const right: Pt = {x: center.x + rx + rand(tipJ), y: center.y + rand(tipJ)};
  const bottom: Pt = {x: center.x + rand(tipJ), y: center.y + ry + rand(tipJ)};
  const left: Pt = {x: center.x - rx + rand(tipJ), y: center.y + rand(tipJ)};

  // Controls are expressed as fractions of the radii, which keeps the side
  // curves concave for any size of sparkle.
  const cp = (fx: number, fy: number): Pt => ({
    x: center.x + fx * rx + rand(ctrlJ),
    y: center.y + fy * ry + rand(ctrlJ),
  });

  const sides: Array<{c1: Pt; c2: Pt; end: Pt}> = [
    // top -> right: bend toward the centre, then flare out to the right tip
    {c1: cp(0.1, -0.45), c2: cp(0.55, -0.1), end: right},
    // right -> bottom
    {c1: cp(0.45, 0.1), c2: cp(0.1, 0.45), end: bottom},
    // bottom -> left
    {c1: cp(-0.1, 0.45), c2: cp(-0.55, 0.1), end: left},
    // left -> top
    {c1: cp(-0.45, -0.1), c2: cp(-0.1, -0.45), end: top},
  ];

  const pts: Pt[] = [top];
  const corners: number[] = [0];
  let cursor = top;
  for (let s = 0; s < sides.length; s++) {
    const side = sides[s];
    pts.push(...sampleCubic(cursor, side.c1, side.c2, side.end, steps));
    cursor = side.end;
    // Keep each tip pointed; on the last side this is also where the little
    // finishing loop begins.
    if (s < sides.length - 1 || overlap) {
      corners.push(pts.length - 1);
    }
  }

  if (overlap) {
    // A short extra curve past the top tip: the pen starts a second, tiny loop
    // over the first side, which is what makes it look drawn by hand.
    const loopEnd: Pt = {
      x: cursor.x + rx * 0.13,
      y: cursor.y + ry * 0.26,
    };
    pts.push(
      ...sampleCubic(
        cursor,
        {x: cursor.x + rx * 0.03, y: cursor.y + ry * 0.08},
        {x: cursor.x + rx * 0.07, y: cursor.y + ry * 0.17},
        loopEnd,
        steps,
      ),
    );
  }

  return {pts, corners};
};

/**
 * A four-point sparkle with two small glints. The big sparkle draws first with
 * a small loop at the top; then the two glints pop in, each a tiny four-point
 * sparkle of its own. Glints are thinner (widthFactor 0.7) so they read as
 * secondary sparkle rather than a second main shape.
 */
const buildSparkle = (wobble: number): RawStroke[] => {
  const rand = makeJitter("sparkle", wobble);
  const main = sparklePoints(rand, {x: 194, y: 184}, 112, 128, 4, true, 4.2);
  const glintA = sparklePoints(rand, {x: 338, y: 80}, 26, 29, 3, false, 1.7);
  const glintB = sparklePoints(rand, {x: 68, y: 290}, 18, 20, 3, false, 1.3);

  return [
    {
      pts: main.pts,
      line: "smooth",
      corners: main.corners,
      start: 0,
      end: 0.72,
      widthFactor: 1,
    },
    {
      pts: glintA.pts,
      line: "smooth",
      corners: glintA.corners,
      start: 0.63,
      end: 0.86,
      widthFactor: 0.7,
    },
    {
      pts: glintB.pts,
      line: "smooth",
      corners: glintB.corners,
      start: 0.8,
      end: 1,
      widthFactor: 0.7,
    },
  ];
};

/**
 * An energetic zigzag: seven corners, alternating peaks and valleys, drawn as
 * one continuous straight-segment stroke with round joins. At wobble 0 the
 * peaks are even and the spacing regular; wobble makes the peaks uneven in
 * height and the spacing uneven in width, without ever letting a peak meet a
 * valley.
 */
const buildZigzag = (wobble: number): RawStroke[] => {
  const rand = makeJitter("zigzag", wobble);
  const corners = 7; // peaks at indexes 0, 2, 4, 6
  const pts: Pt[] = [];
  for (let i = 0; i < corners; i++) {
    const t = i / (corners - 1);
    const isPeak = i % 2 === 0;
    const isEnd = i === 0 || i === corners - 1;
    pts.push({
      x: 42 + 316 * t + (isEnd ? rand(2.5) : rand(7.5)),
      y: (isPeak ? 64 : 140) + rand(7.5) + rand(2),
    });
  }
  return [{pts, line: "sharp", start: 0, end: 1, widthFactor: 1}];
};

/**
 * A two-stroke tick. The short down-stroke and the long up-stroke share one
 * "elbow" point so they join exactly; the long stroke sweeps up and flattens
 * at the end, and is drawn a little thinner (0.9) to suggest the flick. The up
 * stroke starts just before the down stroke finishes, so the pen flows on
 * without a pause.
 */
const buildCheck = (wobble: number): RawStroke[] => {
  const rand = makeJitter("check", wobble);
  const elbow: Pt = {x: 172 + rand(2.5), y: 220 + rand(2.5)};
  const down: Pt[] = [
    {x: 98 + rand(3), y: 140 + rand(3)},
    {x: 120 + rand(3), y: 166 + rand(3)},
    {x: 146 + rand(3), y: 193 + rand(3)},
    elbow,
  ];
  const up: Pt[] = [
    elbow,
    {x: 200 + rand(4.4), y: 198 + rand(4.4)},
    {x: 232 + rand(4.4), y: 162 + rand(4.4)},
    {x: 268 + rand(4.4), y: 120 + rand(4.4)},
    {x: 302 + rand(4.4), y: 82 + rand(4.4)},
    {x: 332 + rand(4.4), y: 54 + rand(4.4)},
  ];
  return [
    {pts: down, line: "smooth", start: 0, end: 0.36, widthFactor: 1},
    {pts: up, line: "smooth", start: 0.3, end: 1, widthFactor: 0.9},
  ];
};

/** Build the raw (unfitted) strokes for a shape. */
const buildRawDoodle = (
  shape: DoodleShapeName,
  wobble: number,
): RawDoodle => {
  const viewHeight = SHAPE_BOX[shape].height;
  switch (shape) {
    case "arrow_curved":
    case "arrow_straight":
      return {viewHeight, strokes: buildArrow(shape, wobble)};
    case "circle":
      return {viewHeight, strokes: buildCircle(wobble)};
    case "underline":
      return {viewHeight, strokes: buildUnderline(wobble)};
    case "star":
      return {viewHeight, strokes: buildStar(wobble)};
    case "sparkle":
      return {viewHeight, strokes: buildSparkle(wobble)};
    case "zigzag":
      return {viewHeight, strokes: buildZigzag(wobble)};
    case "check":
      return {viewHeight, strokes: buildCheck(wobble)};
  }
};

/* -------------------------------------------------------------------------- */
/* Fitting the drawing into its on-screen box                                  */
/* -------------------------------------------------------------------------- */

type FittedStroke = {
  /** SVG path data in viewBox units. */
  d: string;
  start: number;
  end: number;
  /** Thickness relative to the main stroke. */
  widthFactor: number;
};

type FittedDoodle = {
  /** Height of the viewBox; its width is always VIEW_WIDTH. */
  viewHeight: number;
  strokes: FittedStroke[];
  /** Coloured stroke width in viewBox units. */
  strokeUnits: number;
  /** Dark halo stroke width in viewBox units. */
  haloUnits: number;
};

/**
 * Fit the raw sketch into the 400 x viewHeight drawing box for a given on-screen
 * `size` (box width in px) and `strokeWidth` (px).
 *
 * 1. The halo is wider than the coloured stroke; work out how much room it
 *    needs on each side (in drawing units) and keep the ink centre-lines that
 *    far from the box edge, so the halo never gets clipped.
 * 2. Measure the actual ink bounding box of the jittered points and scale it
 *    uniformly (circles stay circles) to fill the space left over. Shapes with
 *    different proportions therefore fill the same box height in their own way.
 * 3. Centre it and convert every point. Stroke widths are converted from px to
 *    drawing units the same way (one unit = size / 400 px), so the on-screen
 *    thickness and halo thickness are exactly what the props asked for.
 */
export const fitDoodle = (
  shape: DoodleShapeName,
  wobble: number,
  size: number,
  strokeWidth: number,
): FittedDoodle => {
  const raw = buildRawDoodle(shape, wobble);
  const viewHeight = raw.viewHeight;

  // Halo: a wider ink under-stroke that keeps the colour readable on any footage.
  const haloPadPx = clamp(strokeWidth * 0.55, 5, 14);
  const haloWidthPx = strokeWidth + 2 * haloPadPx;
  const pxToUnits = VIEW_WIDTH / size;
  const padUnits = (haloWidthPx / 2 + SAFETY_PX) * pxToUnits;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const stroke of raw.strokes) {
    for (const p of stroke.pts) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
  }
  // A little slack around the measured points covers the tiny overshoot of
  // smooth splines between samples.
  minX -= FIT_SLACK;
  maxX += FIT_SLACK;
  minY -= FIT_SLACK;
  maxY += FIT_SLACK;

  const inkWidth = Math.max(1, maxX - minX);
  const inkHeight = Math.max(1, maxY - minY);
  const roomWidth = Math.max(1, VIEW_WIDTH - 2 * padUnits);
  const roomHeight = Math.max(1, viewHeight - 2 * padUnits);
  const scale = Math.min(roomWidth / inkWidth, roomHeight / inkHeight);

  // Centre the scaled ink box in the viewBox.
  const offsetX = VIEW_WIDTH / 2 - (scale * (minX + maxX)) / 2;
  const offsetY = viewHeight / 2 - (scale * (minY + maxY)) / 2;

  const strokes: FittedStroke[] = raw.strokes.map((stroke) => {
    const fitted: RawStroke = {
      ...stroke,
      pts: stroke.pts.map((p) => ({
        x: p.x * scale + offsetX,
        y: p.y * scale + offsetY,
      })),
    };
    return {
      d: pathFromPoints(fitted),
      start: stroke.start,
      end: stroke.end,
      widthFactor: stroke.widthFactor,
    };
  });

  return {
    viewHeight,
    strokes,
    strokeUnits: strokeWidth * pxToUnits,
    haloUnits: haloWidthPx * pxToUnits,
  };
};

/* -------------------------------------------------------------------------- */
/* Layout: where the box goes on the 1080 x 1920 frame                         */
/* -------------------------------------------------------------------------- */

export type DoodleLayout = {
  width: number;
  height: number;
  left: number;
  top: number;
  /** Final centre after clamping (pixels). */
  centerX: number;
  centerY: number;
  viewHeight: number;
  /** Centre the props asked for, before clamping (pixels). */
  requestedX: number;
  requestedY: number;
  wasClamped: boolean;
};

/**
 * Work out the box's pixel position. `pos` is the centre; width comes from
 * `size` and height follows the shape's proportions. clampCenterToFrame nudges
 * the centre back inside the frame (with a 36 px margin on every side) if the
 * requested position would touch an edge, so the drawing can never be cut off.
 * The component, the overlap footprint and the validator all use this one
 * function, so they can never disagree about where the ink is.
 */
export const getDoodleLayout = (
  props: Pick<DoodleDrawProps, "shape" | "pos" | "size">,
): DoodleLayout => {
  const viewHeight = SHAPE_BOX[props.shape].height;
  const width = props.size;
  const height = (props.size * viewHeight) / VIEW_WIDTH;
  const requestedX = percentX(props.pos.x);
  const requestedY = percentY(props.pos.y);
  const center = clampCenterToFrame({
    centerX: requestedX,
    centerY: requestedY,
    width,
    height,
    margin: DOODLE_FRAME_MARGIN,
  });

  return {
    width,
    height,
    left: center.x - width / 2,
    top: center.y - height / 2,
    centerX: center.x,
    centerY: center.y,
    viewHeight,
    requestedX,
    requestedY,
    wasClamped:
      Math.abs(center.x - requestedX) > 0.01 ||
      Math.abs(center.y - requestedY) > 0.01,
  };
};

/* -------------------------------------------------------------------------- */
/* Draw-on timing                                                              */
/* -------------------------------------------------------------------------- */

/**
 * How a single stroke's local progress turns into drawn length. It starts
 * briskly (the marker is already moving when it touches down) and spends most
 * of its time settling into the end of the stroke, which reads as a confident
 * hand rather than a mechanical wipe.
 */
const penEase = (progress: number): number => {
  const p = clamp01(progress);
  // 65% cubic ease-out + 35% sine ease-in-out: a soft touch-down, a quick
  // middle and a long, gentle landing.
  const out = 1 - Math.pow(1 - p, 3);
  const inOut = -(Math.cos(Math.PI * p) - 1) / 2;
  return 0.65 * out + 0.35 * inOut;
};

/**
 * Local progress (0..1) of every stroke at a given master progress (0..1).
 * Each stroke owns the slice [start, end] of the drawing window; a stroke that
 * has not started yet stays hidden, and a finished stroke stays fully drawn.
 */
const strokeProgressAt = (
  strokes: FittedStroke[],
  masterProgress: number,
): number[] =>
  strokes.map((stroke) => {
    const span = Math.max(1e-6, stroke.end - stroke.start);
    const local = clamp01((masterProgress - stroke.start) / span);
    return local <= 0 ? 0 : penEase(local);
  });

/* -------------------------------------------------------------------------- */
/* Component                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Mount inside the event's <Sequence> (useCurrentFrame() is local to the
 * event) with EventTimingProvider and ThemeProvider above it. Needs no fonts:
 * it is pure SVG plus the palette from the theme.
 */
export const DoodleDraw: React.FC<DoodleDrawProps> = (props) => {
  const frame = useCurrentFrame();
  const timing = useEventTiming();
  const {palette} = usePrismTheme();
  const fps = VIDEO_SPEC.fps;

  // The fitted paths depend only on the shape settings, never on the frame.
  // useMemo keeps them stable while the frame advances, so the ink cannot
  // "boil" between frames.
  const fitted = useMemo(
    () => fitDoodle(props.shape, props.wobble, props.size, props.strokeWidth),
    [props.shape, props.wobble, props.size, props.strokeWidth],
  );
  const layout = useMemo(
    () => getDoodleLayout(props),
    [props.shape, props.pos.x, props.pos.y, props.size],
  );

  const inkColor = resolveColor(props.color, palette);
  // Near-black ink, tinted slightly by the palette background, at about 60%
  // opacity. Wide enough to separate the colour from the footage, not so wide
  // that it becomes a blurry shadow.
  const haloColor = mixHex(palette.bg, "#000000", 0.78);
  const haloOpacity = 0.6;

  // Reserve a couple of frames at the end so the last stroke is already
  // complete on the final visible frame. If the event is only just long enough
  // for drawDur, the drawing is squeezed slightly to fit; otherwise it runs for
  // exactly drawDur and then holds. Validation guarantees the event is at
  // least drawDur long, so the squeeze is never more than a frame or two.
  const restBy = Math.max(0, timing.dur - END_SETTLE_FRAMES / fps);
  const drawSeconds = Math.max(
    0.001,
    Math.min(props.drawDur, restBy > 0 ? restBy : props.drawDur),
  );
  const masterProgress = clamp01(frame / fps / drawSeconds);
  const progress = strokeProgressAt(fitted.strokes, masterProgress);

  const viewBox = `0 0 ${VIEW_WIDTH} ${layout.viewHeight}`;
  const dashProps = {
    fill: "none",
    pathLength: 1,
    strokeDasharray: 1,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  return (
    <AbsoluteFill style={{pointerEvents: "none"}}>
      <div
        style={{
          position: "absolute",
          left: layout.left,
          top: layout.top,
          width: layout.width,
          height: layout.height,
        }}
      >
        <svg
          width={layout.width}
          height={layout.height}
          viewBox={viewBox}
          style={{display: "block", overflow: "visible"}}
          aria-hidden="true"
          focusable="false"
        >
          {/* Pass 1: every halo, underneath everything. Hidden (not rendered)
              until its stroke starts, so there is no stray dot at progress 0. */}
          {fitted.strokes.map((stroke, index) =>
            progress[index] > 0 ? (
              <path
                key={`halo-${index}`}
                d={stroke.d}
                {...dashProps}
                stroke={haloColor}
                strokeOpacity={haloOpacity}
                strokeWidth={fitted.haloUnits * stroke.widthFactor}
                strokeDashoffset={1 - progress[index]}
              />
            ) : null,
          )}
          {/* Pass 2: the coloured marker strokes, in pen order. */}
          {fitted.strokes.map((stroke, index) =>
            progress[index] > 0 ? (
              <path
                key={`ink-${index}`}
                d={stroke.d}
                {...dashProps}
                stroke={inkColor}
                strokeWidth={fitted.strokeUnits * stroke.widthFactor}
                strokeDashoffset={1 - progress[index]}
              />
            ) : null,
          )}
        </svg>
      </div>
    </AbsoluteFill>
  );
};

/* -------------------------------------------------------------------------- */
/* Validation                                                                  */
/* -------------------------------------------------------------------------- */

/** 1.18 instead of 1.1800000000000002 in messages. */
const formatSeconds = (value: number): string =>
  String(Number(value.toFixed(3)));

/** 77.24 instead of 77.24123 in messages. */
const formatPercent = (value: number): string =>
  String(Number(value.toFixed(2)));

/**
 * Context-aware checks. The schema already enforces sane fields; this compares
 * the drawing time with the event's dur and the requested box with the frame.
 */
export const validateDoodleDraw = (
  rawProps: unknown,
  context: ValidationContext,
): Issue[] => {
  const parsed = doodleDrawSchema.safeParse(rawProps ?? {});
  // Invalid fields are reported by the schema; do not add a second message.
  if (!parsed.success) {
    return [];
  }

  const props = parsed.data;
  const issues: Issue[] = [];
  const fps = VIDEO_SPEC.fps;
  const shape = props.shape;

  /* 1. Is there enough time to finish drawing? */
  if (context.dur < props.drawDur) {
    const framesNeeded = Math.ceil(props.drawDur * fps - 1e-6);
    const roundedDur = framesNeeded / fps;
    issues.push({
      level: "error",
      message: `This ${shape} doodle needs ${formatSeconds(
        props.drawDur,
      )} s to finish drawing, but its event is only ${formatSeconds(
        context.dur,
      )} s long, so the last strokes would be cut off part-way. Increase the event's dur to at least ${formatSeconds(
        props.drawDur,
      )} s (${framesNeeded} frames = ${formatSeconds(
        roundedDur,
      )} s at 30 fps), or lower drawDur to ${formatSeconds(
        context.dur,
      )} s or less.`,
    });
  }

  /* 2. Would the drawing box run off the frame? */
  const layout = getDoodleLayout(props);
  const margin = DOODLE_FRAME_MARGIN;
  const halfW = layout.width / 2;
  const halfH = layout.height / 2;
  const inside =
    layout.requestedX - halfW >= margin &&
    layout.requestedX + halfW <= VIDEO_SPEC.width - margin &&
    layout.requestedY - halfH >= margin &&
    layout.requestedY + halfH <= VIDEO_SPEC.height - margin;

  if (!inside) {
    // Two ways out: move the centre to where the box fits, or shrink the box
    // enough to fit around the requested centre. Both are given when possible.
    const fixX = formatPercent((layout.centerX / VIDEO_SPEC.width) * 100);
    const fixY = formatPercent((layout.centerY / VIDEO_SPEC.height) * 100);
    const maxByWidth =
      2 * Math.min(layout.requestedX - margin, VIDEO_SPEC.width - margin - layout.requestedX);
    const maxByHeight =
      (2 *
        Math.min(
          layout.requestedY - margin,
          VIDEO_SPEC.height - margin - layout.requestedY,
        ) *
        VIEW_WIDTH) /
      layout.viewHeight;
    const maxSize = Math.floor(Math.min(maxByWidth, maxByHeight, 900) - 1e-6);
    const sizeFix =
      maxSize >= 240
        ? `, or reduce size to ${maxSize} px or less at this position`
        : "";
    issues.push({
      level: "error",
      message: `This ${shape} doodle has a ${Math.round(
        layout.width,
      )} x ${Math.round(
        layout.height,
      )} px box, and with pos at x: ${props.pos.x}%, y: ${
        props.pos.y
      }% that box would be cut off by the edge of the 1080 x 1920 frame; it needs at least ${margin} px of clear space on every side. Fix: move pos to about x: ${fixX}%, y: ${fixY}%${sizeFix}. (When rendering, the component nudges a box that would touch an edge back inside, but a plan should place the doodle where it actually fits rather than rely on that.)`,
    });
  }

  return issues;
};

/* -------------------------------------------------------------------------- */
/* Standalone preview                                                          */
/* -------------------------------------------------------------------------- */

/** The preview composition is 4 seconds long (120 frames at 30 fps). */
const PREVIEW_FRAMES = 120;

/** The demo event occupies the first 2.8 s of the preview; the drawing finishes at 1.2 s. */
const PREVIEW_EVENT_DUR = 2.8;
const PREVIEW_EVENT_FRAMES = Math.round(PREVIEW_EVENT_DUR * VIDEO_SPEC.fps);

/**
 * Preview settings: a big curved arrow sweeping up toward the upper right,
 * drawn over the sample still with a confident marker weight. 1.2 s is enough
 * time to read the main shaft and the two arrowhead strokes as separate
 * gestures; the lighter wobble keeps it natural without looking messy.
 */
const doodleDrawPreviewProps: DoodleDrawProps = {
  ...defaultDoodleDrawProps,
  shape: "arrow_curved",
  pos: {x: 68, y: 56},
  size: 520,
  color: "accent",
  strokeWidth: 16,
  drawDur: 1.2,
  wobble: 0.7,
};

/**
 * Standalone stage: the shared preview backdrop with the demo event mounted at
 * 0 and lasting 2.8 s. Frames 0-36 draw the arrow, frames 36-83 hold it fully
 * drawn, and after 2.8 s the event is over (so the remaining frames show what
 * an event ending looks like).
 */
export const DoodleDrawPreview: React.FC = () => {
  return (
    <PreviewFrame eventStart={0} eventDur={PREVIEW_EVENT_DUR}>
      <Sequence durationInFrames={PREVIEW_EVENT_FRAMES}>
        <DoodleDraw {...doodleDrawPreviewProps} />
      </Sequence>
    </PreviewFrame>
  );
};

/* -------------------------------------------------------------------------- */
/* Contract                                                                    */
/* -------------------------------------------------------------------------- */

export const doodleDrawContract: ComponentContract = {
  type: "doodle_draw",
  // Doodles sit above captions (10) and zoom (0), below stickers (30) and hook
  // cards (40): they can circle or underline text without covering it up.
  layer: 20,
  schema: doodleDrawSchema,
  Component: DoodleDraw,
  preview: {
    id: "preview-doodle-draw",
    durationInFrames: PREVIEW_FRAMES,
    component: DoodleDrawPreview,
  },
  // Ink is line art, not a solid block: it may cross text on purpose. The rect
  // is the exact (clamped) box the component draws in, so the overlap checker
  // sees what the viewer sees.
  footprint: (rawProps: unknown) => {
    const parsed = doodleDrawSchema.safeParse(rawProps ?? {});
    const props = parsed.success ? parsed.data : defaultDoodleDrawProps;
    const layout = getDoodleLayout(props);
    return {
      kind: "ink",
      rects: [
        {
          x: layout.left,
          y: layout.top,
          width: layout.width,
          height: layout.height,
        },
      ],
    };
  },
  validate: validateDoodleDraw,
};
