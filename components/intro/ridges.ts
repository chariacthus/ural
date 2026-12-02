/*
 * The mountains: four ridgelines, made from noise with a fixed seed so the
 * picture is the same every time.
 *
 * Each ridge is a function from a screen x to a screen y, describing the
 * layer as it sits when the camera has come to rest (the moment the top
 * ridge turns into the wordmark). The top ridge is shaped so that its one
 * highest point is exactly where the summit of the "l" will be.
 */

export type Frame = {
  width: number;
  height: number;
  /** The horizon: about 62% down the screen. */
  horizon: number;
  /** Where the summit of the wordmark's "l" will be: the highest peak. */
  peakX: number;
  peakY: number;
};

export type RidgeLine = (x: number) => number;

/** A small seeded random number generator (mulberry32). */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth noise between 0 and 1 along one axis. */
function smoothNoise(seed: number): (x: number) => number {
  const next = seeded(seed);
  const lattice = Array.from({ length: 256 }, next);
  return (x) => {
    const cell = Math.floor(x);
    const within = x - cell;
    const from = lattice[cell & 255];
    const to = lattice[(cell + 1) & 255];
    return from + (to - from) * within * within * (3 - 2 * within);
  };
}

/** Noise folded into sharp crests, like a mountain skyline. Between 0 and 1. */
function crests(noise: (x: number) => number, x: number, octaves: number): number {
  let sum = 0;
  let weight = 0.5;
  let frequency = 1;
  let total = 0;
  for (let octave = 0; octave < octaves; octave++) {
    const crest = 1 - Math.abs(2 * noise(x * frequency + octave * 17.3) - 1);
    sum += crest * crest * weight;
    total += weight;
    weight *= 0.5;
    frequency *= 2.1;
  }
  return sum / total;
}

/** Soft rolling noise for the nearest hills. Between 0 and 1. */
function rolling(noise: (x: number) => number, x: number): number {
  return (noise(x) * 2 + noise(x * 2.3 + 9.1)) / 3;
}

/** How steep the last stretch below the summit is: the slant of the "l" rises 2 for every 1 across. */
const SUMMIT_SLOPE = 2;
/** The share of the peak's height that is the pointed summit itself. */
const SUMMIT_SHARE = 0.2;

/** The four ridges, from the farthest (index 0, the one that becomes the wordmark) to the nearest. */
export function buildRidges(frame: Frame): RidgeLine[] {
  const { width, height, horizon, peakX, peakY } = frame;
  const rise = horizon - peakY;
  const below = height - horizon;

  const noise = [smoothNoise(7), smoothNoise(23), smoothNoise(41), smoothNoise(59)];

  // The far ridge: a broad mountain with a pointed summit, and lesser crests
  // to both sides. `shape` is 1 only at the summit, and everything else is
  // strictly lower, so the summit is the one highest point.
  const broadLeft = Math.max(0.36 * width, 1.6 * rise);
  const broadRight = Math.max(0.27 * width, 1.2 * rise);
  const summitLeft = (SUMMIT_SHARE * rise) / SUMMIT_SLOPE;
  const summitRight = summitLeft * 1.5;
  const far: RidgeLine = (x) => {
    const away = x - peakX;
    const broad = Math.max(0, 1 - Math.abs(away) / (away < 0 ? broadLeft : broadRight)) ** 1.3;
    const summit = Math.max(0, 1 - Math.abs(away) / (away < 0 ? summitLeft : summitRight));
    const shape = (1 - SUMMIT_SHARE) * broad + SUMMIT_SHARE * summit;
    const lesser = 0.16 + 0.44 * crests(noise[0], x / (0.2 * width) + 3.1, 4);
    return horizon - rise * (shape + (1 - shape) * lesser);
  };

  // Each nearer ridge stays below the one behind it, so the far ridgeline is
  // never hidden where it later turns into letters.
  const second: RidgeLine = (x) =>
    Math.max(
      horizon - rise * (0.1 + 0.4 * crests(noise[1], x / (0.34 * width) + 11.7, 4)),
      far(x) + 0.07 * rise,
    );
  const third: RidgeLine = (x) =>
    Math.max(
      horizon + below * 0.2 - rise * 0.34 * crests(noise[2], x / (0.5 * width) + 5.2, 3),
      second(x) + 0.05 * rise,
    );
  const nearest: RidgeLine = (x) =>
    Math.max(
      horizon + below * 0.66 - rise * 0.46 * rolling(noise[3], x / (0.42 * width) + 8.9),
      third(x) + 0.05 * rise,
    );

  return [far, second, third, nearest];
}
