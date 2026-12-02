/*
 * When things happen in the intro, in seconds from the accepted key.
 *
 *   0.00  the dots of the key go out one by one; everything goes to black
 *   0.40  black: the page underneath is swapped
 *   0.85  first light: a blade of light fades up at the left
 *   1.5   the blade reaches the wordmark and catches its first edge
 *   4.25  it reaches the cut at the top of the "l", which kicks it back
 *   4.60  white
 *   5.35  the wordmark is white on black and still
 *   6.05  it flies to the top bar
 *   7.05  the end
 */
export const AT = {
  /** The dots go out, the backdrop fades to black. */
  dots: 0,
  /** The blade of light fades up and starts across. */
  light: 0.85,
  /** The blade lines up with the cut of the "l": the flare starts. */
  kick: 4.25,
  /** The whole screen is white. Under it the lit object is swapped for the flat wordmark. */
  white: 4.6,
  /** The white has drained away: the wordmark is locked. */
  lock: 5.35,
  /** The wordmark flies to the top bar and the app builds around it. */
  fly: 6.05,
  end: 7.05,
} as const;

/** The screen is fully black from here on, so the page underneath may change. */
export const COVERED_AT = 0.4;

/** The dots go out between these two moments, left to right. */
export const DOTS_FROM = 0.03;
export const DOTS_TO = 0.3;
export const DOT_SECONDS = 0.1;

/** The light takes this long to come up. */
export const LIGHT_UP_SECONDS = 0.7;

/** How long the screen stays fully white. */
export const WHITE_HOLD_SECONDS = 0.05;

/**
 * If the app's top bar has still not appeared this long after the wordmark
 * locked, the intro fades out instead of flying the wordmark to it.
 */
export const WAIT_FOR_APP_SECONDS = 4;

/** The reduced-motion version, and the fallback: the wordmark fades in from black, then the app. */
export const REDUCED = {
  covered: 0.3,
  wordmark: 0.5,
  wordmarkSeconds: 0.45,
  app: 1.0,
  end: 1.5,
} as const;
