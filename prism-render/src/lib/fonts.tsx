import React, {useEffect, useRef, useState} from "react";
import {cancelRender, continueRender, delayRender, staticFile} from "remotion";

/**
 * Bundled fonts
 * -------------
 * Every font lives in `public/fonts`, so a render never reaches out to the
 * internet and never silently falls back to Arial if the network is down.
 *
 * `document.fonts.load(...)` tells the browser to actually download/decode the
 * font before we take a screenshot. Remotion's delayRender()/continueRender()
 * pair pauses the render until that promise settles; without it the first
 * frame of a video can be captured in a fallback font.
 */

const FONT_FILE_URLS = {
  bricolage: () => staticFile("fonts/BricolageGrotesque-latin.woff2"),
  anton: () => staticFile("fonts/Anton-latin.woff2"),
  instrumentRegular: () =>
    staticFile("fonts/InstrumentSerif-Regular-latin.woff2"),
  instrumentItalic: () => staticFile("fonts/InstrumentSerif-Italic-latin.woff2"),
};

export const PrismFontFaces: React.FC = () => {
  return (
    <style>
      {`
        @font-face {
          font-family: "Bricolage Grotesque";
          src: url("${FONT_FILE_URLS.bricolage()}") format("woff2");
          font-weight: 200 800;
          font-style: normal;
          font-display: block;
        }
        @font-face {
          font-family: "Anton";
          src: url("${FONT_FILE_URLS.anton()}") format("woff2");
          font-weight: 400;
          font-style: normal;
          font-display: block;
        }
        @font-face {
          font-family: "Instrument Serif";
          src: url("${FONT_FILE_URLS.instrumentRegular()}") format("woff2");
          font-weight: 400;
          font-style: normal;
          font-display: block;
        }
        @font-face {
          font-family: "Instrument Serif";
          src: url("${FONT_FILE_URLS.instrumentItalic()}") format("woff2");
          font-weight: 400;
          font-style: italic;
          font-display: block;
        }
      `}
    </style>
  );
};

const FONT_SPECS = [
  '800 48px "Bricolage Grotesque"',
  '400 48px "Bricolage Grotesque"',
  '400 48px "Anton"',
  '400 48px "Instrument Serif"',
  'italic 400 48px "Instrument Serif"',
];

/**
 * Call once at the top of every composition (the plan renderer and each
 * preview frame do this). It is safe if more than one caller mounts at once:
 * each gets its own delay handle and the browser shares the font download.
 */
export const usePrismFonts = (): void => {
  const [handle] = useState(() =>
    delayRender("Loading the fonts bundled with Prism"),
  );
  const released = useRef(false);

  useEffect(() => {
    let active = true;
    Promise.all(FONT_SPECS.map((spec) => document.fonts.load(spec)))
      .then(() => {
        if (active && !released.current) {
          released.current = true;
          continueRender(handle);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          cancelRender(
            new Error(
              `A bundled font failed to load, so text would render in a substitute font. Details: ${
                error instanceof Error ? error.message : String(error)
              }. Check that the files in public/fonts are present.`,
            ),
          );
        }
      });
    return () => {
      active = false;
    };
  }, [handle]);
};
