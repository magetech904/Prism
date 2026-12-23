import React from "react";
import {
  AbsoluteFill,
  OffthreadVideo,
  Sequence,
  staticFile,
  useCurrentFrame,
} from "remotion";
import {z} from "zod";
import type {ComponentContract, Issue, ValidationContext} from "../lib/contract";
import {VIDEO_SPEC} from "../lib/design-tokens";
import {
  clamp01,
  easeInOutCubic,
  easeInOutQuart,
  easeInOutSine,
  easeOutCubic,
  easeOutQuart,
} from "../lib/easing";
import {useEventTiming} from "../lib/event-context";
import {pointField, rangeField} from "../lib/field-schemas";
import {PreviewFrame} from "../lib/preview";
import {
  SourceProvider,
  useSource,
  type SourceInfo,
} from "../lib/source-context";

/**
 * zoom_punch
 * ==========
 * A zoom punch pushes the footage in toward one "focus point", holds for a
 * moment, then lets it settle back to normal size. Only the picture moves:
 * captions, stickers and doodles live on higher layers and stay exactly where
 * they are, so the zoom reads as a camera move rather than the whole frame
 * growing.
 *
 * How it is built
 * ---------------
 * The component draws its own muted copy of the source video (trimmed to the
 * exact source frame the base layer is showing) and scales that copy with a
 * pure CSS transform. The base layer stays underneath with the audio, and
 * because the copy starts and ends at scale 1.0 the hand-over between the two
 * layers is invisible.
 *
 * The motion has three phases, all measured from the local frame inside the
 * event's <Sequence>:
 *
 *   push in  ->  hold at peak  ->  ease back to 1.0  ->  wait at 1.0
 *
 * The push and the return both come to rest at their ends (zero velocity), so
 * there is no visible "kink" where one phase hands over to the next. None of
 * the curves go past their target, so the scale never overshoots and the
 * picture never shrinks below 1.0 (a scale below 1 would expose the base layer
 * around the edges).
 */

/* -------------------------------------------------------------------------- */
/* Settings                                                                    */
/* -------------------------------------------------------------------------- */

const focusPointField = pointField(
  {x: 50, y: 50},
  // The point named here is the one that stays still while everything else
  // moves away from it. "center" (the default) zooms from the middle of the
  // frame; {x: 70, y: 30} zooms toward a point 70% across and 30% down, which
  // is useful for pushing in on a face or a product without moving it.
  'Where the push-in is aimed: "center", or a point written as percentages of the frame (x: 0 is the left edge, 100 the right edge; y: 0 is the top edge, 100 the bottom edge). The named point stays put while the picture grows around it.',
);

export const zoomPunchSchema = z
  .object({
    scale: rangeField({
      min: 1.1,
      max: 1.4,
      default: 1.2,
      meaning:
        "How much bigger the picture gets at the peak of the punch. 1.2 means 20% larger; 1.1 is a gentle nudge and 1.4 is a bold punch. Values below 1 are rejected because the zoomed copy must always cover the whole frame.",
    }),
    inDur: rangeField({
      min: 0.08,
      max: 0.8,
      default: 0.28,
      meaning:
        "Push-in time in seconds: how long the picture takes to grow from normal size to the peak. Around 0.2-0.3 s feels punchy; 0.5-0.8 s feels slower and more cinematic. The push starts fast and settles softly.",
    }),
    holdDur: rangeField({
      min: 0,
      max: 0.8,
      default: 0.35,
      meaning:
        "How long the picture stays at the peak scale before it starts to relax, in seconds. 0 is allowed for a quick tap in and straight back out.",
    }),
    outDur: rangeField({
      min: 0.1,
      max: 1.2,
      default: 0.55,
      meaning:
        "Return time in seconds: how long the picture takes to glide back to normal size. The return usually wants to be a little longer than the push-in, and it is easier on the eye when the event has a frame or two left over after the return has finished.",
    }),
    ease: z
      .enum(["smooth", "snappy", "gentle"])
      .default("smooth")
      .describe(
        'The feel of the move. "smooth" (the default) is a confident push-in and a soft, even return; "snappy" starts faster and returns with more urgency; "gentle" is a softer push and a slower-feeling drift back. None of them overshoot or bounce.',
      ),
    focus: z
      .union([z.literal("center"), focusPointField])
      .default("center")
      .describe(
        'Where the zoom is aimed: "center" for the middle of the frame, or an object like {"x": 70, "y": 30} (percentages, 0-100) to push toward a face or detail. That point stays still while the rest of the picture moves away from it.',
      ),
  })
  .strict()
  .describe(
    "A zoom punch on the footage: the picture pushes in toward a focus point, holds briefly, then eases back to normal size. Captions, stickers and doodles do not move with it. The push-in, hold and return must fit inside the event's dur, so the event needs to be at least inDur + holdDur + outDur seconds long.",
  );

export type ZoomPunchProps = z.infer<typeof zoomPunchSchema>;

/** The settings used when a plan gives an event no props at all. */
export const defaultZoomPunchProps: ZoomPunchProps = zoomPunchSchema.parse({});

/* -------------------------------------------------------------------------- */
/* Motion                                                                      */
/* -------------------------------------------------------------------------- */

/** A soft ease-out used only by the "gentle" feel (the shared library has no sine ease-out). */
const easeOutSine = (t: number): number =>
  Math.sin((clamp01(t) * Math.PI) / 2);

type ZoomCurveSet = {
  /** Push-in curve: starts quick and settles. */
  push: (t: number) => number;
  /** Return curve: leaves the peak gently and lands gently. */
  release: (t: number) => number;
};

/**
 * Each "ease" choice is a pair of curves with the same two guarantees:
 *  - the push curve arrives at its end with zero speed (no snap into the hold),
 *  - the return curve starts and ends with zero speed (no snap out of the hold,
 *    no thump when it reaches normal size),
 *  - both stay between 0 and 1, so the scale never overshoots.
 */
const ZOOM_CURVES: Record<ZoomPunchProps["ease"], ZoomCurveSet> = {
  smooth: {push: easeOutCubic, release: easeInOutCubic},
  snappy: {push: easeOutQuart, release: easeInOutQuart},
  gentle: {push: easeOutSine, release: easeInOutSine},
};

/**
 * Frames kept free at the end of the slot. Working out the return so that it
 * is already finished on the last visible frame means the final frame at scale
 * 1.0 matches the base layer exactly, even when the event was cut to the frame
 * grid.
 */
const END_SETTLE_FRAMES = 2;

export type ZoomTimeline = {
  /** Seconds the push-in actually gets. */
  push: number;
  /** Seconds spent at the peak. */
  hold: number;
  /** Seconds the return actually gets. */
  release: number;
  /** Seconds into the event when the picture is back at 1.0 for good. */
  restAt: number;
};

/**
 * Turn the requested phases and the event length into a timeline that always
 * leaves the picture at rest by the end of the slot.
 *
 * Normally the three phases run exactly as requested and any leftover time is
 * simply spent at scale 1.0. When the event is only just long enough (the
 * validator allows half a frame of rounding slack) the return is shortened
 * first, then the hold, then the push, so the animation still lands cleanly
 * instead of being chopped off mid-move.
 */
export const buildZoomTimeline = (
  props: Pick<ZoomPunchProps, "inDur" | "holdDur" | "outDur">,
  eventDur: number,
): ZoomTimeline => {
  const frame = 1 / VIDEO_SPEC.fps;
  const mustRestBy = Math.max(0, eventDur - END_SETTLE_FRAMES * frame);
  let push = props.inDur;
  let hold = props.holdDur;
  let release = props.outDur;

  if (push + hold + release > mustRestBy) {
    release = Math.max(0, mustRestBy - push - hold);
  }
  if (push + hold + release > mustRestBy) {
    hold = Math.max(0, mustRestBy - push - release);
  }
  if (push + hold + release > mustRestBy) {
    push = Math.max(0, mustRestBy - hold - release);
  }

  return {push, hold, release, restAt: push + hold + release};
};

/**
 * The picture's scale at a given moment. 0 seconds = 1.0 (normal size); during
 * the hold = the requested scale; after the return = 1.0 again. Everything is a
 * pure function of elapsed time, so any frame can be rendered on its own and
 * every render of that frame produces the same picture.
 */
export const zoomPunchScaleAt = (
  props: Pick<ZoomPunchProps, "scale" | "ease">,
  elapsedSeconds: number,
  timeline: ZoomTimeline,
): number => {
  const {push, hold, release, restAt} = timeline;
  const curves = ZOOM_CURVES[props.ease];
  let progress = 0; // 0 = normal size, 1 = fully pushed in

  if (elapsedSeconds <= 0) {
    progress = 0;
  } else if (elapsedSeconds < push) {
    // Quick start, soft landing.
    progress = curves.push(elapsedSeconds / push);
  } else if (elapsedSeconds < push + hold) {
    progress = 1;
  } else if (elapsedSeconds < restAt) {
    // 1 -> 0 on an ease-in-out curve: gentle leave, gentle arrival.
    progress = 1 - curves.release((elapsedSeconds - push - hold) / release);
  } else {
    progress = 0;
  }

  // clamp01 keeps floating-point dust from ever producing 0.9999999 or 1.0000001.
  return 1 + (props.scale - 1) * clamp01(progress);
};

/* -------------------------------------------------------------------------- */
/* Component                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Mount this inside the event's <Sequence> (so useCurrentFrame() is the local
 * frame) with an EventTimingProvider and a SourceProvider above it.
 */
export const ZoomPunch: React.FC<ZoomPunchProps> = (props) => {
  const frame = useCurrentFrame();
  const timing = useEventTiming();
  const source = useSource();

  // Without a source there is no footage to zoom. The plan renderer always
  // provides one; returning nothing keeps a stray preview from crashing.
  if (!source) {
    return null;
  }

  const elapsed = frame / VIDEO_SPEC.fps;
  const timeline = buildZoomTimeline(props, timing.dur);
  const scale = zoomPunchScaleAt(props, elapsed, timeline);

  // Transform origin = focus point. Scaling around that point keeps it fixed
  // on screen while every other point moves away from it. At scale 1 the
  // transform is the identity, so the copy sits exactly on top of the base.
  const focus = props.focus === "center" ? {x: 50, y: 50} : props.focus;

  // Which footage is the base layer showing at this output frame? The event's
  // start time plus the seconds played so far, both counted in OUTPUT frames
  // (30 fps). trimBefore is in composition frames, so we add the event's start
  // offset to the base layer's trim point; the copy then advances one output
  // frame per output frame, exactly like the base underneath it.
  const trimBefore =
    source.startFrame +
    Math.round((timing.start + elapsed) * VIDEO_SPEC.fps);

  return (
    <AbsoluteFill style={{pointerEvents: "none"}}>
      <AbsoluteFill
        style={{
          transform: `scale(${scale})`,
          transformOrigin: `${focus.x}% ${focus.y}%`,
        }}
      >
        {/* Muted: the base layer underneath stays in charge of the audio. */}
        <OffthreadVideo
          src={source.src}
          trimBefore={trimBefore}
          muted
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: source.objectPosition,
            filter: source.filter,
          }}
        />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/* -------------------------------------------------------------------------- */
/* Validation                                                                  */
/* -------------------------------------------------------------------------- */

/** 1.18 instead of 1.1800000000000002 in messages. */
const formatSeconds = (value: number): string =>
  String(Number(value.toFixed(3)));

/**
 * Context-aware checks. Field ranges (scale, phase lengths) are already
 * enforced by the schema; this needs the event length, which only the plan
 * validator knows.
 */
export const validateZoomPunch = (
  rawProps: unknown,
  context: ValidationContext,
): Issue[] => {
  const parsed = zoomPunchSchema.safeParse(rawProps ?? {});
  // Bad field values are the schema's job; the plan validator reports those
  // separately, so do not pile on a second, vaguer message here.
  if (!parsed.success) {
    return [];
  }

  const {inDur, holdDur, outDur} = parsed.data;
  const total = inDur + holdDur + outDur;
  const fps = VIDEO_SPEC.fps;
  // Half a frame of grace: an event and its phases are both rounded to whole
  // frames, so a difference of half a frame can vanish on the timeline.
  const tolerance = 0.5 / fps;

  if (context.dur + tolerance >= total) {
    return [];
  }

  const framesNeeded = Math.ceil(total * fps - 1e-6);
  return [
    {
      level: "error",
      message: `This zoom punch needs ${formatSeconds(
        inDur,
      )} s to push in + ${formatSeconds(holdDur)} s to hold + ${formatSeconds(
        outDur,
      )} s to return = ${formatSeconds(
        total,
      )} s in total, but its event is only ${formatSeconds(
        context.dur,
      )} s long, so the picture would be cut off mid-zoom. Increase the event's dur to at least ${formatSeconds(
        total,
      )} s (${framesNeeded} frames = ${formatSeconds(
        framesNeeded / fps,
      )} s at 30 fps, which also leaves the last frame at rest), or shorten inDur, holdDur and/or outDur so they add up to ${formatSeconds(
        context.dur,
      )} s or less.`,
    },
  ];
};

/* -------------------------------------------------------------------------- */
/* Standalone preview                                                          */
/* -------------------------------------------------------------------------- */

/** The preview composition is 2 seconds long. */
const PREVIEW_FRAMES = 60;

/** Event timing shown in the preview: the whole 2 s, so the event covers every frame. */
const PREVIEW_EVENT_DUR = PREVIEW_FRAMES / VIDEO_SPEC.fps;

/**
 * Preview settings: a 30% push-in (0.3 s), a clear hold (0.42 s) and a soft
 * 0.64 s return, all finished by 1.36 s. The rest of the 2 s preview sits at
 * normal size, which is exactly how a zoom behaves inside a longer event.
 */
const zoomPunchPreviewProps: ZoomPunchProps = {
  ...defaultZoomPunchProps,
  scale: 1.22,
  inDur: 0.3,
  holdDur: 0.42,
  outDur: 0.64,
  ease: "smooth",
  focus: "center",
};

/**
 * A complete little stage for the zoom: the untouched sample footage sits at
 * the bottom (like the base layer of the real composition) and the zoom event
 * covers the full 2 seconds on top. Because the zoom copy starts and ends at
 * scale 1.0, the hand-over at either end should be impossible to see.
 */
export const ZoomPunchPreview: React.FC = () => {
  const source: SourceInfo = {
    src: staticFile("source/sample-25s.mp4"),
    startFrame: 0,
    filter: "none",
    objectPosition: "50% 50%",
  };

  const videoStyle: React.CSSProperties = {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    objectPosition: source.objectPosition,
    filter: source.filter,
  };

  return (
    <SourceProvider value={source}>
      <PreviewFrame
        eventStart={0}
        eventDur={PREVIEW_EVENT_DUR}
        withBackdrop={false}
      >
        {/* The untouched footage under the zoom, as in the real composition. */}
        <AbsoluteFill>
          <OffthreadVideo
            src={source.src}
            trimBefore={source.startFrame}
            muted
            style={videoStyle}
          />
        </AbsoluteFill>
        {/* The event covers the whole preview, so the zoom copy is always the top layer. */}
        <Sequence durationInFrames={PREVIEW_FRAMES}>
          <ZoomPunch {...zoomPunchPreviewProps} />
        </Sequence>
      </PreviewFrame>
    </SourceProvider>
  );
};

/* -------------------------------------------------------------------------- */
/* Contract                                                                    */
/* -------------------------------------------------------------------------- */

export const zoomPunchContract: ComponentContract = {
  type: "zoom_punch",
  // Footage and zooms draw at layer 0, underneath captions (10), doodles (20),
  // stickers (30) and hook cards (40).
  layer: 0,
  schema: zoomPunchSchema,
  Component: ZoomPunch,
  preview: {
    id: "preview-zoom-punch",
    durationInFrames: PREVIEW_FRAMES,
    component: ZoomPunchPreview,
  },
  // A zoom only touches footage, so it claims the whole frame as a
  // "background" effect: it never collides with text or doodles, but two
  // background effects on screen at once fight over the same picture.
  footprint: () => ({
    kind: "background",
    rects: [
      {
        x: 0,
        y: 0,
        width: VIDEO_SPEC.width,
        height: VIDEO_SPEC.height,
      },
    ],
  }),
  validate: validateZoomPunch,
};
