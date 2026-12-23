import React from "react";
import {AbsoluteFill, staticFile} from "remotion";
import {DEFAULT_FONT, DEFAULT_PALETTE, VIDEO_SPEC} from "./design-tokens";
import {PrismFontFaces, usePrismFonts} from "./fonts";
import {ThemeProvider} from "./theme";
import {EventTimingProvider} from "./event-context";
import {WordsProvider, type Word} from "./words-context";
import {mixHex, withAlpha} from "./colors";

/**
 * PreviewFrame
 * ------------
 * The shared stage for every standalone preview composition. It supplies:
 *  - the bundled fonts (waits until they are really loaded),
 *  - the default theme,
 *  - the word timings for a captions preview,
 *  - an event timing slot so exit animations know when to leave.
 *
 * The backdrop is a real frame from the sample footage. It is a CSS background
 * (not an <img>) so that even if the file were missing, the gradient fallback
 * still gives a clean preview instead of a broken-image icon.
 */
export const PreviewFrame: React.FC<{
  children: React.ReactNode;
  words?: Word[];
  eventStart?: number;
  eventDur?: number;
  /** Turn the still backdrop off, e.g. for zoom_punch which draws its own video. */
  withBackdrop?: boolean;
  /** A plain background colour to use instead of the sample still. */
  solidBackground?: string;
}> = ({
  children,
  words = [],
  eventStart = 0,
  eventDur = 3,
  withBackdrop = true,
  solidBackground,
}) => {
  usePrismFonts();

  const backdropUrl = staticFile("samples/preview-backdrop.jpg");
  const palette = DEFAULT_PALETTE;
  const background = solidBackground
    ? solidBackground
    : withBackdrop
      ? `url("${backdropUrl}") center / cover no-repeat, linear-gradient(145deg, ${mixHex(
          palette.bg,
          "#000000",
          0.25,
        )}, ${palette.bg})`
      : `radial-gradient(circle at 25% 20%, ${mixHex(
          palette.bg,
          palette.alt,
          0.16,
        )} 0%, ${palette.bg} 55%)`;

  return (
    <ThemeProvider palette={palette} font={DEFAULT_FONT}>
      <PrismFontFaces />
      <EventTimingProvider value={{start: eventStart, dur: eventDur}}>
        <WordsProvider words={words}>
          <AbsoluteFill style={{backgroundColor: palette.bg, background}}>
            {withBackdrop && !solidBackground ? (
              <AbsoluteFill
                style={{
                  background: `linear-gradient(180deg, ${withAlpha(
                    palette.bg,
                    0.05,
                  )} 0%, ${withAlpha(palette.bg, 0.08)} 38%, ${withAlpha(
                    palette.bg,
                    0.68,
                  )} 78%, ${withAlpha(palette.bg, 0.9)} 100%)`,
                }}
              />
            ) : null}
            {children}
          </AbsoluteFill>
        </WordsProvider>
      </EventTimingProvider>
    </ThemeProvider>
  );
};

/** Preview compositions are always 1080x1920 @ 30 fps; this helper keeps IDs tidy. */
export const PREVIEW_DIMENSIONS = {
  width: VIDEO_SPEC.width,
  height: VIDEO_SPEC.height,
  fps: VIDEO_SPEC.fps,
} as const;
