import {VIDEO_SPEC} from "./design-tokens";

/**
 * Safe area
 * ---------
 * Phone apps draw their own controls over full-screen video: the like/comment
 * buttons down the right edge, the caption/username overlay near the bottom and
 * the status bar at the top. "Safe area" is the part of the frame that those
 * buttons will not cover. We keep important content inside it.
 *
 * The brief's hard requirement for captions is 120 px from each side and 250 px
 * from the bottom. Everything in this project uses the same box, plus a 220 px
 * top margin for the status bar / top tabs. Hook cards paint the whole frame,
 * but their *text* still lives inside this box.
 */
export const SAFE_AREA = {
  /** Minimum space between the frame edge and important content. */
  left: 120,
  right: 120,
  top: 220,
  bottom: 250,
  /** Pixel coordinates of the safe box: x 120..960, y 220..1670. */
  x: 120,
  y: 220,
  width: VIDEO_SPEC.width - 120 * 2,
  height: VIDEO_SPEC.height - 220 - 250,
  bottomEdge: VIDEO_SPEC.height - 250,
  rightEdge: VIDEO_SPEC.width - 120,
} as const;

/** Convert a 0..100 percentage coordinate to pixels on the 1080x1920 canvas. */
export const percentX = (value: number): number =>
  (value / 100) * VIDEO_SPEC.width;

export const percentY = (value: number): number =>
  (value / 100) * VIDEO_SPEC.height;

/**
 * Clamp a centre point + box size so the whole box stays on screen with at
 * least `margin` px of air. Used by doodles and stickers so a slightly careless
 * position can never push artwork off the edge.
 */
export const clampCenterToFrame = (params: {
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  margin?: number;
}): {x: number; y: number} => {
  const margin = params.margin ?? 36;
  const halfW = params.width / 2;
  const halfH = params.height / 2;
  return {
    x: Math.min(
      VIDEO_SPEC.width - margin - halfW,
      Math.max(margin + halfW, params.centerX),
    ),
    y: Math.min(
      VIDEO_SPEC.height - margin - halfH,
      Math.max(margin + halfH, params.centerY),
    ),
  };
};
