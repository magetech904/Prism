import {z} from "zod";
import {COLOR_GRADES} from "./colors";
import {FONT_NAMES, VIDEO_SPEC} from "./design-tokens";

/**
 * Plan shape
 * ----------
 * The plan is the script the AI editor writes: one JSON file with a `meta`
 * section (facts about the whole video) and an `events` list (things that
 * happen on screen at a given second). This file defines the *structure*.
 * Rules that need context — is this event inside the video, does a file exist,
 * do two events collide, does a component setting make sense — live in
 * `plan-validate.ts` so they can be explained in full sentences.
 *
 * Unknown keys are rejected everywhere in the plan (`strict()`). A typo like
 * `"stlyle": "slam"` should be an error, not silently ignored, because the
 * agent would otherwise believe it changed something.
 */

const hexColor = (label: string) =>
  z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, `${label} must be a 6-digit hex colour like #FFD447`);

export const paletteSchema = z
  .object({
    bg: hexColor("Palette 'bg'"),
    accent: hexColor("Palette 'accent'"),
    text: hexColor("Palette 'text'"),
    alt: hexColor("Palette 'alt'"),
  })
  .strict()
  .describe(
    "The four colours for the whole video: bg (background), accent (bright highlight), text, alt (secondary pop colour).",
  );

export const sizeSchema = z
  .object({
    width: z
      .number()
      .int()
      .describe("Frame width in pixels. Prism renders vertical 1080-pixel-wide video."),
    height: z
      .number()
      .int()
      .describe("Frame height in pixels. Prism renders vertical 1920-pixel-tall video."),
  })
  .strict()
  .describe("Frame size in pixels. Must be 1080 x 1920 for this tool.");

export const metaSchema = z
  .object({
    source: z
      .string()
      .min(1)
      .describe(
        "Video file inside public/, written without the 'public/' prefix. Example: source/clip.mp4",
      ),
    start: z
      .number()
      .finite()
      .min(0)
      .describe(
        "Where to start taking footage from the source video, in seconds. 0 is the beginning of the source file.",
      ),
    end: z
      .number()
      .finite()
      .positive()
      .describe(
        "Where to stop taking footage from the source video, in seconds, measured on the source file. Output length = end - start.",
      ),
    size: sizeSchema,
    fps: z
      .number()
      .finite()
      .describe("Frames per second of the output. Must be 30 for this tool."),
    palette: paletteSchema,
    font: z
      .string()
      .min(1)
      .describe(`Font used by all text. One of: ${FONT_NAMES.join(", ")}.`),
    colorGrade: z
      .enum(COLOR_GRADES)
      .optional()
      .describe(
        `Optional look for the footage: ${COLOR_GRADES.join(", ")}. Leave it out for untouched colour. This is a plan-level filter, not a Phase 2 event.`,
      ),
  })
  .strict()
  .describe("Facts about the whole video. Shared by every event.");

export const eventSchema = z
  .object({
    t: z
      .number()
      .finite()
      .describe(
        "Start time on the OUTPUT timeline in seconds. 0 is the first frame of the rendered video.",
      ),
    dur: z
      .number()
      .finite()
      .describe(
        "How long the event is on screen, in seconds. It must fit inside the video (t + dur <= end - start).",
      ),
    type: z
      .string()
      .min(1)
      .describe("Component name. See README for the list of available component types."),
    props: z
      .record(z.string(), z.unknown())
      .optional()
      .describe("Settings for that component. Omit to use the component's defaults."),
  })
  .strict()
  .describe("One thing that appears on screen for a span of time.");

export const planSchema = z
  .object({
    meta: metaSchema,
    events: z.array(eventSchema).describe("Events in any order. Each is mounted at its own t."),
    words: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Optional path to a Whisper words file, relative to this plan file. Required when the plan has a captions event.",
      ),
  })
  .strict();

/**
 * Words file
 * ----------
 * Extra keys (for example Whisper's `probability`) are ignored rather than
 * rejected: the tool only needs word/start/end, and real-world transcript
 * files often carry more. `word/start/end` are still required.
 */
export const wordSchema = z.object({
  word: z.string(),
  start: z.number().finite(),
  end: z.number().finite(),
});

export const wordsFileSchema = z
  .array(wordSchema)
  .describe("A JSON list of {word, start, end} objects from Whisper.");

export type Plan = z.infer<typeof planSchema>;
export type PlanMeta = z.infer<typeof metaSchema>;
export type PlanEvent = z.infer<typeof eventSchema>;
export type WordEntry = z.infer<typeof wordSchema>;

export const REQUIRED_OUTPUT = {
  width: VIDEO_SPEC.width,
  height: VIDEO_SPEC.height,
  fps: VIDEO_SPEC.fps,
} as const;

/** A compact description of the plan's time window for messages. */
export const planDurationSeconds = (meta: PlanMeta): number => meta.end - meta.start;
