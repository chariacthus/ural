/*
 * The pictures the light is made of. Each is painted once, small, while the
 * screen is black, and afterwards only moved, scaled and faded by the
 * compositor. Everything is seeded, so the intro looks the same every time.
 */

/** The one colour besides black, grey and white: the pale warmth of the light, #F3EAD8. */
export const WARM = [243, 234, 216] as const;
/** Thin light in haze: the same warmth, but so little of it that it does not turn brown in the dark. */
export const PALE = [241, 238, 231] as const;

/** The blade leans like the cut at the top of the "l": 13 across for 26 up. */
export const LEAN_DEGREES = 26.565;
export const TAN = 0.5;
export const SIN = 0.4472136;
export const COS = 0.8944272;

/** A small seeded random number generator (mulberry32). */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvasOf(pixelsWide: number, pixelsTall: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(pixelsWide));
  canvas.height = Math.max(1, Math.round(pixelsTall));
  canvas.setAttribute("aria-hidden", "true");
  return canvas;
}

/** Throws when there is no canvas to draw on: the intro then falls back to the plain version. */
export function contextOf(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2d canvas");
  return context;
}

type Field = (x: number, y: number) => number;

/** Smooth noise between 0 and 1 that repeats every `period` units. */
function valueNoise(seed: number, period: number): Field {
  const next = seeded(seed);
  const lattice = new Float32Array(period * period);
  for (let index = 0; index < lattice.length; index++) lattice[index] = next();
  return (x, y) => {
    const cellX = Math.floor(x);
    const cellY = Math.floor(y);
    let tx = x - cellX;
    let ty = y - cellY;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const x0 = ((cellX % period) + period) % period;
    const y0 = ((cellY % period) + period) % period;
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const a = lattice[y0 * period + x0];
    const b = lattice[y0 * period + x1];
    const c = lattice[y1 * period + x0];
    const d = lattice[y1 * period + x1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
}

function layered(noise: Field, x: number, y: number, octaves: number): number {
  let sum = 0;
  let weight = 0.5;
  let total = 0;
  for (let octave = 0; octave < octaves; octave++) {
    sum += noise(x, y) * weight;
    total += weight;
    weight *= 0.5;
    x = x * 2.03 + 11.7;
    y = y * 2.03 + 4.3;
  }
  return sum / total;
}

function smooth(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

export type Haze = {
  seed: number;
  /** How many billows fit across and down the picture. */
  across: number;
  down: number;
  /** How far the billows are pulled out of shape into wisps. */
  warp: number;
  /** Below `thin` there is only the even body of the haze, above `thick` it is densest. */
  thin: number;
  thick: number;
  /** The opacity of the even body, and what the densest wisps add to it. */
  body: number;
  wisps: number;
};

/**
 * Haze: pale light with a varying opacity. It is only ever seen through the
 * mask of the beam, so this is what the air does to the light, not a cloud.
 */
export function paintHaze(canvas: HTMLCanvasElement, haze: Haze): void {
  const context = contextOf(canvas);
  const { width, height } = canvas;
  const image = context.createImageData(width, height);
  const data = image.data;
  const shape = valueNoise(haze.seed, 32);
  const pull = valueNoise(haze.seed + 101, 32);
  const dither = seeded(haze.seed + 7);
  let at = 0;
  for (let row = 0; row < height; row++) {
    const v = (row / height) * haze.down;
    for (let column = 0; column < width; column++) {
      const u = (column / width) * haze.across;
      const pullX = layered(pull, u * 0.7 + 3.1, v * 0.7 + 7.7, 2) - 0.5;
      const pullY = layered(pull, u * 0.7 + 19.3, v * 0.7 + 1.9, 2) - 0.5;
      const density = layered(shape, u + haze.warp * pullX, v + haze.warp * pullY, 4);
      const alpha = haze.body + haze.wisps * smooth(haze.thin, haze.thick, density);
      data[at] = PALE[0];
      data[at + 1] = PALE[1];
      data[at + 2] = PALE[2];
      data[at + 3] = Math.min(255, Math.max(0, alpha * 255 + dither() - 0.5));
      at += 4;
    }
  }
  context.putImageData(image, 0, 0);
}

export type Beam = {
  /** The size of the window the mask is stretched over, in CSS pixels, and the height in it the blade turns about. */
  wide: number;
  tall: number;
  pivot: number;
  /**
   * The blade itself and the glow around it: their widths (standard
   * deviations) and the glow's strength. The blade's leading side is harder
   * than the side it leaves behind.
   */
  lead: number;
  trail: number;
  skirt: number;
  skirtGain: number;
  /** How far the light reaches towards its source (up) and away from it (down). */
  up: number;
  down: number;
  /** How far away the source is: the beam widens going away from it. */
  source: number;
  /** The width of one ray in the glow. */
  ray: number;
  /** Whether the light must fade out before the window's top and bottom edges. */
  fadeTop: boolean;
  fadeBottom: boolean;
};

/**
 * The beam, as a mask: how much light there is at each point of its window.
 * The window is sheared, so that in it the blade stands upright; this is
 * painted in that sheared space.
 */
export function paintBeamMask(canvas: HTMLCanvasElement, beam: Beam): void {
  const context = contextOf(canvas);
  const { width, height } = canvas;
  const image = context.createImageData(width, height);
  const data = image.data;
  const rays = valueNoise(41, 64);
  const dither = seeded(43);
  let at = 3;
  for (let row = 0; row < height; row++) {
    const y = ((row + 0.5) / height) * beam.tall - beam.pivot;
    const edgeY = Math.min(
      beam.fadeTop ? smooth(0, 0.12, (row + 0.5) / height) : 1,
      beam.fadeBottom ? smooth(0, 0.12, 1 - (row + 0.5) / height) : 1,
    );
    for (let column = 0; column < width; column++) {
      const x = ((column + 0.5) / width - 0.5) * beam.wide;
      // Across the blade, and along it towards the source.
      const across = x * COS;
      const along = x * SIN - y / COS;
      const spread = Math.max(0.45, 1 - along / beam.source);
      const q = across / spread;
      const reach = along > 0 ? beam.up : beam.down;
      const falloff = Math.exp((-along * along) / (2 * reach * reach)) / Math.sqrt(spread);
      // Rays: the haze is not even, so neither is the light in it.
      const ray = 0.35 + 1.3 * smooth(0.25, 0.75, layered(rays, q / beam.ray + 31, 0.5, 3));
      const blade = q > 0 ? beam.lead : beam.trail;
      const light =
        Math.exp((-q * q) / (2 * blade * blade)) * (0.8 + 0.2 * ray) +
        beam.skirtGain * Math.exp((-q * q) / (2 * beam.skirt * beam.skirt)) * ray;
      const edgeX = smooth(0, 0.16, 1 - Math.abs(x) / (beam.wide / 2));
      data[at] = Math.min(255, Math.max(0, light * falloff * edgeX * edgeY * 255 + dither() - 0.5));
      at += 4;
    }
  }
  context.putImageData(image, 0, 0);
}

export type Dust = {
  seed: number;
  count: number;
  /** Radii in CSS pixels. Most motes are near the smallest. */
  smallest: number;
  largest: number;
  /** Opacity of the faintest and the brightest mote. */
  faintest: number;
  brightest: number;
  /** 0: a sharp point. 1: a soft disc, out of focus. */
  blur: number;
  /** Motes gather around this height (CSS pixels) with this spread. */
  middle: number;
  spread: number;
};

/** Motes of dust at one depth. `ratio` is canvas pixels per CSS pixel. */
export function paintDust(canvas: HTMLCanvasElement, ratio: number, dust: Dust): void {
  const context = contextOf(canvas);
  const wide = canvas.width / ratio;
  const tall = canvas.height / ratio;
  const next = seeded(dust.seed);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  for (let index = 0; index < dust.count; index++) {
    const x = next() * wide;
    // The sum of three is near enough a bell curve.
    const y = dust.middle + (next() + next() + next() - 1.5) * 1.15 * dust.spread;
    if (y < 0 || y > tall) continue;
    const size = next();
    const radius = dust.smallest + (dust.largest - dust.smallest) * size * size * size;
    const alpha = dust.faintest + (dust.brightest - dust.faintest) * next() * (1 - 0.6 * size);
    const colour = `${PALE[0]},${PALE[1]},${PALE[2]}`;
    if (dust.blur > 0) {
      // Out of focus: an even disc with a soft rim.
      const disc = context.createRadialGradient(x, y, 0, x, y, radius);
      disc.addColorStop(0, `rgba(${colour},${alpha * 0.8})`);
      disc.addColorStop(1 - 0.45 * dust.blur, `rgba(${colour},${alpha})`);
      disc.addColorStop(1, `rgba(${colour},0)`);
      context.fillStyle = disc;
    } else {
      context.fillStyle = `rgba(${colour},${alpha})`;
    }
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }
}

/** The flare: white at its heart, the warm colour around it, then nothing. */
export function paintBloom(canvas: HTMLCanvasElement): void {
  const context = contextOf(canvas);
  const half = canvas.width / 2;
  const bloom = context.createRadialGradient(half, half, 0, half, half, half);
  const warm = `${WARM[0]},${WARM[1]},${WARM[2]}`;
  bloom.addColorStop(0, "rgba(255,255,255,1)");
  bloom.addColorStop(0.1, "rgba(255,255,255,1)");
  bloom.addColorStop(0.22, `rgba(${warm},0.8)`);
  bloom.addColorStop(0.4, `rgba(${warm},0.42)`);
  bloom.addColorStop(0.62, `rgba(${warm},0.15)`);
  bloom.addColorStop(0.82, `rgba(${warm},0.04)`);
  bloom.addColorStop(1, `rgba(${warm},0)`);
  context.fillStyle = bloom;
  context.fillRect(0, 0, canvas.width, canvas.height);
}

/** Film grain, as a tile to repeat. It also hides banding in the dark, soft light. */
export function grainTile(): string {
  const size = 128;
  const tile = canvasOf(size, size);
  const context = contextOf(tile);
  const pixels = context.createImageData(size, size);
  const next = seeded(97);
  for (let index = 0; index < pixels.data.length; index += 4) {
    const value = next() < 0.5 ? 255 : 0;
    pixels.data[index] = pixels.data[index + 1] = pixels.data[index + 2] = value;
    pixels.data[index + 3] = next() * 16;
  }
  context.putImageData(pixels, 0, 0);
  return tile.toDataURL("image/png");
}

/**
 * Blurs a picture by shrinking it in halves and growing it back, which the
 * browser does smoothly and fast. (Canvas filters do not exist in Safari.)
 * Returns a new canvas of the same size.
 */
export function softened(source: HTMLCanvasElement, halvings: number): HTMLCanvasElement {
  let small = source;
  const steps: HTMLCanvasElement[] = [];
  for (let step = 0; step < halvings; step++) {
    const next = canvasOf(Math.ceil(small.width / 2), Math.ceil(small.height / 2));
    const context = contextOf(next);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(small, 0, 0, next.width, next.height);
    steps.push(next);
    small = next;
  }
  for (let step = halvings - 2; step >= -1; step--) {
    const target = step >= 0 ? canvasOf(steps[step].width, steps[step].height) : canvasOf(source.width, source.height);
    const context = contextOf(target);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(small, 0, 0, target.width, target.height);
    small = target;
  }
  return small;
}
