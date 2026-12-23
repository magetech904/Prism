import type React from "react";
import type {z} from "zod";
import type {PlanMeta} from "./plan-schema";
import type {Word} from "./words-context";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Component contract
 * ------------------
 * Every effect exports the same small bundle of things:
 *
 *  - `type`: the string used in the plan's `event.type`
 *  - `schema`: a zod schema for that component's settings, with defaults
 *  - `Component`: the React component that draws the effect
 *  - `preview`: a Remotion composition so the effect can be opened on its own
 *  - `footprint`: where the effect sits on screen and how "solid" it is
 *  - `validate`: checks that need more context than zod alone has (event length
 *    versus animation length, files on disk, whether captions have words)
 *
 * To add a future component: create `src/components/<name>.tsx` exporting this
 * bundle, add it to `src/lib/registry.tsx`, and nothing in the existing
 * components needs to change. The validator, plan renderer and preview list all
 * read from the registry.
 */

export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * How an effect interacts with other effects that are on screen at the same
 * time. This is how the validator tells a harmless decorative doodle apart from
 * two blocks of text covering each other.
 *
 * - "background": only touches the footage (zoom_punch). Other overlays can sit
 *   on top of it, but two background effects fight over the same picture.
 * - "blocking": an opaque full-screen card (hook_card). Nothing else can be seen
 *   while it is up.
 * - "solid": text or a sticker that covers pixels. Two solid things overlapping
 *   is a layout mistake; a line-art doodle may cross it on purpose.
 * - "ink": line art (doodle_draw). It may circle or underline text. Two ink
 *   doodles crossing each other get a warning because that usually looks messy.
 */
export type FootprintKind = "background" | "blocking" | "solid" | "ink";

export type Footprint = {
  kind: FootprintKind;
  /** Boxes in pixels on the 1080x1920 canvas. All boxes for one event. */
  rects: Rect[];
};

export type IssueLevel = "error" | "warning";

export type Issue = {
  level: IssueLevel;
  /** A complete, plain-English sentence, including how to fix the problem. */
  message: string;
};

export type ValidationContext = {
  /** Start of the event on the output timeline, in seconds. */
  t: number;
  /** On-screen time of the event, in seconds. */
  dur: number;
  meta: PlanMeta;
  /** Parsed words file, or null if the plan has no words file. */
  words: Word[] | null;
  /** Absolute path to the project's public/ directory. */
  publicDir: string;
  /** Absolute path to the directory containing the plan file. */
  planDir: string;
  /**
   * Checks whether a path exists inside public/. Component files must stay
   * browser-safe, so they cannot import node:fs themselves; this callback is
   * supplied by the CLI validator, which runs in Node.
   */
  fileExistsInPublic: (relativePath: string) => boolean;
};

export type PreviewInfo = {
  /** Remotion composition id, e.g. "preview-captions". */
  id: string;
  /** How long the standalone preview runs. */
  durationInFrames: number;
  /** A complete composition component that draws the effect on a preview stage. */
  component: React.ComponentType;
};

export type ComponentContract = {
  type: string;
  /**
   * Draw order for events active at the same time. Lower is further back.
   * Footage and zoom_punch are 0; captions 10; doodles 20; stickers 30; hook 40.
   */
  layer: number;
  /** Zod schema for the event's `props`. Unknown keys must be rejected. */
  schema: z.ZodType;
  Component: React.ComponentType<any>;
  preview: PreviewInfo;
  /** Where the component will draw, used for overlap checks. Props are validated. */
  footprint: (props: any, t: number, dur: number) => Footprint;
  /** Context-aware checks. Return errors/warnings; messages must stand alone. */
  validate: (props: any, context: ValidationContext) => Issue[];
};
