import {z} from "zod";
import {COLOR_TOKENS, isColorValue} from "./colors";

/**
 * Reusable zod fields for component props. Keeping them here means every
 * component explains the same settings in the same words, and the validator can
 * turn their failures into consistent, readable messages.
 */

/** A colour token ("bg" | "accent" | "text" | "alt") or a 6-digit hex colour. */
export const colorField = (defaultValue: string, meaning: string) =>
  z
    .string()
    .refine(isColorValue, {
      message: `Use one of the palette names (${COLOR_TOKENS.join(
        ", ",
      )}) or a 6-digit hex colour like #FFD447.`,
    })
    .default(defaultValue)
    .describe(
      `${meaning} Use a palette name (${COLOR_TOKENS.join(
        ", ",
      )}) so it follows the video's colours, or a hex colour for a one-off.`,
    );

/**
 * A point on screen, written as percentages of the frame: x 0 is the left edge
 * and 100 the right edge; y 0 is the top edge and 100 the bottom edge. x=50,y=50
 * is the exact centre. Percentages are easier to reason about than pixels when
 * you are imagining the frame.
 */
export const pointField = (defaults: {x: number; y: number}, meaning: string) =>
  z
    .object({
      x: z
        .number()
        .min(0)
        .max(100)
        .describe("Horizontal position: 0 = left edge, 100 = right edge."),
      y: z
        .number()
        .min(0)
        .max(100)
        .describe("Vertical position: 0 = top edge, 100 = bottom edge."),
    })
    .strict()
    .default(defaults)
    .describe(meaning);

/** A finite number confined to a range, with a plain-language description. */
export const rangeField = (params: {
  min: number;
  max: number;
  default: number;
  meaning: string;
}) =>
  z
    .number()
    .finite()
    .min(params.min, `Must be at least ${params.min}.`)
    .max(params.max, `Must be at most ${params.max}.`)
    .default(params.default)
    .describe(params.meaning);
