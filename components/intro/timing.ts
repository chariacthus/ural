/*
 * When things happen in the intro, in seconds from the accepted key.
 * These are the rows of the table in PLAN.md section 7.3.
 */
export const AT = {
  /** 0.0 to 0.6: the dots break into light, everything else goes to black. */
  dots: 0,
  /** 0.6 to 1.6: the horizon line draws outward from the centre. */
  horizon: 0.6,
  /** 1.6 to 3.4: the line lifts and unfolds into ridges; the camera pushes in. */
  ridges: 1.6,
  /** 3.4 to 4.6: dawn. */
  dawn: 3.4,
  /** 4.6 to 6.0: the top ridgeline becomes the wordmark, then the light sweep. */
  morph: 4.6,
  /** 6.0 to 6.8: hold. */
  hold: 6.0,
  /** 6.8 to 7.8: the wordmark flies to the top bar and the app builds around it. */
  fly: 6.8,
  end: 7.8,
} as const;

/** The screen is fully black from here on, so the page underneath may change. */
export const COVERED_AT = 0.4;

/** How long one letter takes to form, and the delay between letters. */
export const MORPH_SECONDS = 0.95;
export const MORPH_STAGGER = 0.07;

/** The light sweep runs across the finished letters at the end of the morph. */
export const SWEEP_AT = 5.3;
export const SWEEP_SECONDS = AT.hold - SWEEP_AT;

/** How long each ridge layer takes to unfold, and the delay between layers. */
export const UNFOLD_SECONDS = 1.35;
export const UNFOLD_STAGGER = 0.14;

/**
 * If the app's top bar has still not appeared this long after the hold
 * began, the intro fades out instead of flying the wordmark to it.
 */
export const WAIT_FOR_APP_SECONDS = 4;

/** The reduced-motion version: the line draws, the wordmark fades in, then the app. */
export const REDUCED = {
  covered: 0.3,
  line: 0.15,
  lineSeconds: 0.6,
  wordmark: 0.6,
  wordmarkSeconds: 0.4,
  app: 1.0,
  end: 1.5,
} as const;
