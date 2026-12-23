/**
 * Easing helpers
 * --------------
 * "Easing" is the shape of a movement over time. A linear move starts and stops
 * abruptly and looks robotic. An eased move starts fast and settles slowly (or
 * starts slowly and lands hard), which is what makes motion feel deliberate.
 *
 * Every function here takes a normalised time `t` from 0 to 1 and returns a
 * progress value. They are pure functions so they can be reused by any
 * component and tested without a browser.
 */

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** 0 at start, 1 at end, flat at both ends. Good default for a settle. */
export const clamp01 = (value: number): number => clamp(value, 0, 1);

export const lerp = (from: number, to: number, t: number): number =>
  from + (to - from) * t;

/** Normalise seconds to 0..1 for an animation that lasts `duration` seconds. */
export const toProgress = (
  elapsedSeconds: number,
  durationSeconds: number,
): number => {
  if (durationSeconds <= 0) {
    return elapsedSeconds >= 0 ? 1 : 0;
  }
  return clamp01(elapsedSeconds / durationSeconds);
};

export const easeOutCubic = (t: number): number => {
  const p = clamp01(t);
  return 1 - Math.pow(1 - p, 3);
};

export const easeInCubic = (t: number): number => {
  const p = clamp01(t);
  return p * p * p;
};

export const easeInOutCubic = (t: number): number => {
  const p = clamp01(t);
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
};

export const easeOutQuart = (t: number): number => {
  const p = clamp01(t);
  return 1 - Math.pow(1 - p, 4);
};

export const easeInOutQuart = (t: number): number => {
  const p = clamp01(t);
  return p < 0.5 ? 8 * p * p * p * p : 1 - Math.pow(-2 * p + 2, 4) / 2;
};

export const easeOutExpo = (t: number): number => {
  const p = clamp01(t);
  return p === 1 ? 1 : 1 - Math.pow(2, -10 * p);
};

export const easeInOutSine = (t: number): number => {
  const p = clamp01(t);
  return -(Math.cos(Math.PI * p) - 1) / 2;
};

export const easeInQuad = (t: number): number => {
  const p = clamp01(t);
  return p * p;
};

/**
 * Overshoot: goes past 1 and comes back, like a spring. Used for pop-ins. A
 * little overshoot feels alive; too much looks rubbery, so the caller controls
 * the strength through `amount`.
 */
export const easeOutBack = (t: number, amount = 1.70158): number => {
  const p = clamp01(t);
  const c3 = amount + 1;
  return 1 + c3 * Math.pow(p - 1, 3) + amount * Math.pow(p - 1, 2);
};

/**
 * A deterministic pseudo-random number in [0, 1) derived from a seed. We never
 * use Math.random() in an animation: a render is split across many frames and
 * workers, so every frame must agree on the same "random" wobble.
 */
export const seededRandom = (seed: number): number => {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
};

export const seededRange = (
  seed: number,
  min: number,
  max: number,
): number => min + (max - min) * seededRandom(seed);

/** Remap a value from one range to another without clamping. */
export const mapRange = (
  value: number,
  inMin: number,
  inMax: number,
  outMin: number,
  outMax: number,
): number => {
  if (inMax === inMin) {
    return outMin;
  }
  return outMin + ((value - inMin) / (inMax - inMin)) * (outMax - outMin);
};
