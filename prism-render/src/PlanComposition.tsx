import React from "react";
import {
  AbsoluteFill,
  OffthreadVideo,
  Sequence,
  staticFile,
  useVideoConfig,
  type CalculateMetadataFunction,
} from "remotion";
import type {Plan} from "./lib/plan-schema";
import type {Word} from "./lib/words-context";
import type {FontName} from "./lib/design-tokens";
import {colorGradeFilter} from "./lib/colors";
import {PrismFontFaces, usePrismFonts} from "./lib/fonts";
import {ThemeProvider} from "./lib/theme";
import {EventTimingProvider} from "./lib/event-context";
import {WordsProvider} from "./lib/words-context";
import {SourceProvider, type SourceInfo} from "./lib/source-context";
import {componentContractsByLayer, registry} from "./lib/registry";

/**
 * The plan renderer
 * -----------------
 * This is the one function that turns a plan into pictures:
 *  - it lays the trimmed source clip across the whole timeline (with its
 *    original sound),
 *  - it sorts events into layers (footage/zoom, then captions, doodles,
 *    stickers, hook card),
 *  - it mounts each event at its start time for exactly its duration.
 *
 * Times in the plan are seconds on the output timeline. They are converted to
 * frames with Math.round(); the effective, frame-aligned start and length are
 * then passed down through EventTimingProvider so captions and exit animations
 * agree with the renderer to the frame.
 */
export type PlanCompositionProps = {
  plan: Plan;
  words: Word[];
};

/** Composition dimensions/length follow the plan's meta. */
export const calculatePlanMetadata: CalculateMetadataFunction<
  PlanCompositionProps
> = ({props}) => {
  const {meta} = props.plan;
  const durationInFrames = Math.max(
    1,
    Math.round((meta.end - meta.start) * meta.fps),
  );
  return {
    durationInFrames,
    fps: meta.fps,
    width: meta.size.width,
    height: meta.size.height,
  };
};

export const PlanComposition: React.FC<PlanCompositionProps> = ({
  plan,
  words,
}) => {
  // Hold the render until the bundled fonts have actually loaded; otherwise
  // the first captured frames can use a fallback font.
  usePrismFonts();
  const {fps} = useVideoConfig();
  const {meta} = plan;
  const totalFrames = Math.max(1, Math.round((meta.end - meta.start) * fps));

  // trimBefore is counted in OUTPUT frames at 30 fps, not source frames.
  // Remotion then shows source time (startFrame + outputFrame) / 30 seconds,
  // so meta.start in seconds maps to round(meta.start * 30) output frames and
  // a 60 fps or 29.97 fps source is still trimmed at the right second.
  const sourceStartFrame = Math.round(meta.start * fps);
  const filter = colorGradeFilter(meta.colorGrade);
  const source: SourceInfo = {
    src: staticFile(meta.source),
    startFrame: sourceStartFrame,
    filter,
    objectPosition: "50% 50%",
  };

  // Events are drawn in layer order. Stable sorting keeps the plan order inside
  // each layer, so two stickers written in that order stack in that order.
  const ordered = plan.events
    .map((event, index) => {
      const contract = registry[event.type];
      if (!contract) {
        throw new Error(
          `Unknown component type "${event.type}" reached the renderer. Run "npm run validate" on the plan to get the full explanation.`,
        );
      }
      return {event, index, contract};
    })
    .sort(
      (a, b) =>
        a.contract.layer - b.contract.layer || a.index - b.index,
    );

  return (
    <ThemeProvider palette={meta.palette} font={meta.font as FontName}>
      <PrismFontFaces />
      <WordsProvider words={words}>
        <SourceProvider value={source}>
          <AbsoluteFill
            style={{
              backgroundColor: meta.palette.bg,
              overflow: "hidden",
            }}
          >
            {/* Base footage. It carries the source audio; zoom_punch draws a
                muted, zoomed copy on top only while it is active. */}
            <AbsoluteFill>
              <OffthreadVideo
                src={source.src}
                trimBefore={sourceStartFrame}
                muted={false}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: source.objectPosition,
                  filter,
                }}
              />
            </AbsoluteFill>

            {ordered.map(({event, index, contract}) => {
              // Parse once to apply defaults and reject anything the validator
              // would have rejected. A CLI render validates first; the sample
              // opened in Studio is valid too. If a hand-edited plan slips in,
              // this throws a readable message rather than drawing nonsense.
              const parsed = contract.schema.safeParse(event.props ?? {});
              if (!parsed.success) {
                throw new Error(
                  `Event ${index + 1} (${event.type}) has invalid props at render time: ${parsed.error.issues
                    .map((issue) => `${issue.path.join(".") || "props"}: ${issue.message}`)
                    .join("; ")}. Run "npm run validate" for a plain-English explanation.`,
                );
              }

              const startFrame = Math.max(
                0,
                Math.min(totalFrames - 1, Math.round(event.t * fps)),
              );
              const endFrame = Math.max(
                startFrame + 1,
                Math.min(totalFrames, Math.round((event.t + event.dur) * fps)),
              );
              const eventFrames = Math.max(1, endFrame - startFrame);

              return (
                <Sequence
                  key={`${index}-${event.type}`}
                  from={startFrame}
                  durationInFrames={eventFrames}
                  name={`${event.type} #${index + 1}`}
                >
                  <EventTimingProvider
                    value={{
                      start: startFrame / fps,
                      dur: eventFrames / fps,
                    }}
                  >
                    <contract.Component {...(parsed.data as Record<string, unknown>)} />
                  </EventTimingProvider>
                </Sequence>
              );
            })}
          </AbsoluteFill>
        </SourceProvider>
      </WordsProvider>
    </ThemeProvider>
  );
};

/**
 * Convenience list for the Root: the five previews and their composition ids.
 * Kept in the registry, not here, so PlanComposition stays only about plans.
 */
export const PLAN_LAYER_ORDER = componentContractsByLayer.map(
  (contract) => contract.type,
);
