import type { Frame, RidgeLine } from "./ridges";

/*
 * Everything in the picture except the wordmark and the sparks: the dawn
 * glow, the ridge layers, the mist between them, the grain, and the hairline
 * of light that is first the horizon and then the far ridgeline.
 *
 * For 60 frames a second on a mid-range phone, each ridge layer is painted
 * to a canvas once and afterwards only moved by the compositor (transform
 * and opacity). The one thing redrawn while it changes is the hairline: a
 * single thin polygon.
 */

/** The wordmark's colour, #F1F1F1. */
const LIGHT = "241,241,241";
/** The cold, pale light of dawn, #F3EAD8 (PLAN.md section 7.3). */
export const DAWN = "243,234,216";

/** How far the camera's push enlarges each layer: nearer layers move more, which gives depth. */
const PUSH = [1.04, 1.06, 1.085, 1.12] as const;

/** Each layer's colour at its ridge and lower down, where mist lightens it. Darker in front, lighter behind. */
const TONES = [
  ["#232427", "#2f3034"],
  ["#17181a", "#212225"],
  ["#0d0e0f", "#151617"],
  ["#050506", "#0a0a0b"],
] as const;

/** Bands of mist: one in front of the far layer, one in front of the second. */
const MISTS = 2;

/** The thickness of the hairline of light, in CSS pixels. */
export const HAIRLINE = 1.25;

/** How bright the hairline is once dawn has reached it. The letters start out exactly this bright. */
export const LIT = 0.95;

export type Layer = {
  /** Takes the camera's push. */
  wrap: HTMLDivElement;
  /** Takes the unfolding from the horizon. */
  canvas: HTMLCanvasElement;
  push: number;
  /** Paints the mountains. Done once, while the screen is black. */
  paint: () => void;
};

export type RimState = {
  /** 0 to 1: how far the line has been drawn outward from the centre. */
  reveal: number;
  /** 0 to 1: how far the line has lifted from the flat horizon into the ridge. */
  lift: number;
  /** The line's brightness where dawn has not reached it. */
  glow: number;
  /** 0 to 1: how far dawn has spread along the ridge from the summit. */
  light: number;
  /** 1 to 0: fades the line out. */
  fade: number;
  /** True once the letters have taken over the stretch between the first letter and the summit. */
  cut: boolean;
};

export type Rim = { state: RimState; draw: () => void };

export type Scene = {
  root: HTMLDivElement;
  layers: Layer[];
  rim: Rim;
  /** The soft light around the horizon line as it draws. */
  bloom: HTMLDivElement;
  glow: HTMLDivElement | null;
  mists: HTMLDivElement[];
  /** Adds fine grain over the picture; it also hides banding in the dark tones. */
  paintGrain: () => void;
};

function block(style: string): HTMLDivElement {
  const element = document.createElement("div");
  element.setAttribute("aria-hidden", "true");
  element.style.cssText = style;
  return element;
}

function makeCanvas(width: number, height: number, ratio: number, style: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = `position:absolute;width:${width}px;height:${height}px;${style}`;
  return canvas;
}

function buildLayer(frame: Frame, ridge: RidgeLine, index: number, ratio: number): Layer & { top: number; overhang: number; wide: number } {
  const { width, height, horizon } = frame;
  const push = PUSH[index];
  // Before the push the layer is shown smaller, so it must be larger than the
  // screen to still cover it then.
  const wide = Math.ceil(width * push) + 4;
  const overhang = (wide - width) / 2;

  let highest = Infinity;
  for (let x = -overhang; x <= width + overhang; x += 2) highest = Math.min(highest, ridge(x));
  const top = Math.floor(highest) - 6;
  const tall = Math.ceil(horizon + (height - horizon) * push + 4 - top);

  // Both the push and the unfolding happen around the horizon line.
  const origin = `${wide / 2}px ${horizon - top}px`;
  const wrap = block(
    `position:absolute;left:${-overhang}px;top:${top}px;width:${wide}px;height:${tall}px;transform-origin:${origin};will-change:transform`,
  );
  const canvas = makeCanvas(wide, tall, ratio, `left:0;top:0;transform-origin:${origin};will-change:transform`);
  wrap.append(canvas);

  const paint = () => {
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const [atRidge, inMist] = TONES[index];
    // Lighter where mist gathers below the ridge, then down into black: the
    // layer's lower edge must not show while it unfolds from the horizon.
    const shade = context.createLinearGradient(0, 6, 0, tall);
    shade.addColorStop(0, atRidge);
    shade.addColorStop(0.3, inMist);
    shade.addColorStop(1, "#000000");
    context.fillStyle = shade;
    context.beginPath();
    context.moveTo(0, tall);
    for (let x = 0; x <= wide; x += 2) context.lineTo(x, ridge(x - overhang) - top);
    context.lineTo(wide, ridge(wide - overhang) - top);
    context.lineTo(wide, tall);
    context.closePath();
    context.fill();
  };

  return { wrap, canvas, push, paint, top, overhang, wide };
}

/**
 * The hairline. It lives inside the far layer so that it moves with the
 * camera and is hidden behind nearer mountains, as the ridge itself is.
 */
function buildRim(
  frame: Frame,
  ridge: RidgeLine,
  layer: { top: number; overhang: number; wide: number },
  cutFrom: number,
  ratio: number,
): Rim & { canvas: HTMLCanvasElement } {
  const { width, horizon, peakX, peakY } = frame;
  const pad = 8;
  const top = Math.floor(peakY) - pad;
  const tall = Math.ceil(horizon) + pad - top;
  const canvas = makeCanvas(layer.wide, tall, ratio, `left:0;top:${top - layer.top}px;pointer-events:none`);
  const context = canvas.getContext("2d");

  // The ridge as points two pixels apart, plus the two points where the
  // letters take over, so the line can be cut exactly there.
  const cutA = cutFrom + layer.overhang;
  const cutB = peakX + layer.overhang;
  const xs: number[] = [];
  for (let x = 0; x <= layer.wide; x += 2) xs.push(x);
  xs.push(cutA, cutB);
  xs.sort((a, b) => a - b);
  const heights = xs.map((x) => horizon - ridge(x - layer.overhang));
  const indexA = xs.indexOf(cutA);
  const indexB = xs.lastIndexOf(cutB);

  const state: RimState = { reveal: 0, lift: 0, glow: 0.9, light: 0, fade: 1, cut: false };
  const base = horizon - top;
  const centre = layer.overhang + width / 2;
  const tip = Math.max(60, width / 8);
  const half = HAIRLINE / 2;
  let drawn = "";

  const draw = () => {
    if (!context) return;
    const now = `${state.reveal}|${state.lift}|${state.glow}|${state.light}|${state.fade}|${state.cut}`;
    if (now === drawn) return;
    drawn = now;

    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, layer.wide, tall);
    if (state.reveal <= 0 || state.fade <= 0) return;

    const paintAcross = context.createLinearGradient(0, 0, layer.wide, 0);
    const stop = (x: number, alpha: number) =>
      paintAcross.addColorStop(
        Math.min(1, Math.max(0, x / layer.wide)),
        `rgba(${LIGHT},${Math.max(0, alpha * state.fade).toFixed(3)})`,
      );
    if (state.reveal < 1) {
      // Drawing outward from the centre, with ends that thin out into nothing.
      const reach = state.reveal * (layer.wide / 2 + tip);
      const strong = state.glow * Math.min(1, reach / tip);
      stop(centre - reach, 0);
      if (reach > tip) stop(centre - reach + tip, strong);
      else stop(centre, strong);
      if (reach > tip) stop(centre + reach - tip, strong);
      stop(centre + reach, 0);
    } else {
      // Dawn spreads along the ridge from the summit. Once it has spread
      // fully, the whole stretch that becomes letters is equally bright.
      const spread = state.light * 1.15 * width;
      const soft = 0.35 * width;
      for (let index = 0; index <= 16; index++) {
        const x = (layer.wide * index) / 16;
        const reached = Math.min(1, Math.max(0, (spread - Math.abs(x - cutB)) / soft));
        const eased = reached * reached * (3 - 2 * reached);
        stop(x, state.glow + (LIT - state.glow) * eased);
      }
    }
    context.fillStyle = paintAcross;

    const y = (index: number) => base - heights[index] * state.lift;
    const piece = (from: number, to: number) => {
      context.moveTo(xs[from], y(from) - half);
      for (let index = from + 1; index <= to; index++) context.lineTo(xs[index], y(index) - half);
      for (let index = to; index >= from; index--) context.lineTo(xs[index], y(index) + half);
      context.closePath();
    };
    context.beginPath();
    if (state.cut) {
      piece(0, indexA);
      piece(indexB, xs.length - 1);
    } else {
      piece(0, xs.length - 1);
    }
    context.fill();
  };

  return { state, draw, canvas };
}

/**
 * Builds the picture. `full` is false for the reduced-motion version, which
 * only needs the horizon line. Nothing is painted yet: see `Layer.paint`.
 */
export function buildScene(
  frame: Frame,
  ridges: RidgeLine[],
  cutFrom: number,
  ratio: number,
  full: boolean,
): Scene {
  const { width, height, horizon, peakX, peakY } = frame;
  const rise = horizon - peakY;
  const root = block("position:absolute;inset:0;overflow:hidden");

  // The bloom around the horizon line: a static soft gradient that is only stretched and faded.
  const bloomTall = Math.max(60, height * 0.12);
  const bloom = block(
    `position:absolute;left:0;top:${horizon - bloomTall / 2}px;width:${width}px;height:${bloomTall}px;opacity:0;will-change:transform,opacity;` +
      `background:radial-gradient(ellipse 50% 50% at 50% 50%,rgba(${LIGHT},0.13),rgba(${LIGHT},0.04) 45%,rgba(${LIGHT},0) 100%)`,
  );

  let glow: HTMLDivElement | null = null;
  const mists: HTMLDivElement[] = [];
  if (full) {
    // Dawn: pale light behind the far ridge, strongest a little left of the summit.
    const glowWide = width * 1.6;
    const glowTall = rise * 1.7 + height * 0.16;
    glow = block(
      `position:absolute;left:${peakX - 0.1 * width - glowWide / 2}px;top:${peakY + 0.48 * rise - glowTall / 2}px;width:${glowWide}px;height:${glowTall}px;opacity:0;will-change:transform,opacity;` +
        `background:radial-gradient(ellipse 50% 50% at 50% 50%,rgba(${DAWN},0.42),rgba(${DAWN},0.17) 40%,rgba(${DAWN},0.045) 72%,rgba(${DAWN},0) 100%)`,
    );
    root.append(glow);
  }
  root.append(bloom);

  const layers: Layer[] = [];
  let rim: (Rim & { canvas: HTMLCanvasElement }) | null = null;
  const count = full ? ridges.length : 1;
  for (let index = 0; index < count; index++) {
    const layer = buildLayer(frame, ridges[index], index, ratio);
    if (index === 0) {
      rim = buildRim(frame, ridges[0], layer, cutFrom, ratio);
      layer.wrap.append(rim.canvas);
    }
    root.append(layer.wrap);
    layers.push(layer);

    if (full && index < MISTS) {
      // A band of mist in front of this layer and behind the next: two wide,
      // soft patches, wider than the screen so that it can drift.
      const mistTall = Math.max(70, rise * 0.55);
      const middle = [horizon - rise * 0.2, horizon + (height - horizon) * 0.12][index];
      const strength = [0.16, 0.12][index];
      const mist = block(
        `position:absolute;left:${-0.2 * width}px;top:${middle - mistTall / 2}px;width:${1.4 * width}px;height:${mistTall}px;opacity:0;will-change:transform,opacity;` +
          `background:radial-gradient(ellipse 34% 50% at ${28 + index * 9}% 50%,rgba(214,216,222,${strength}),rgba(214,216,222,0) 100%),` +
          `radial-gradient(ellipse 30% 44% at ${74 - index * 11}% 56%,rgba(214,216,222,${strength * 0.8}),rgba(214,216,222,0) 100%)`,
      );
      root.append(mist);
      mists.push(mist);
    }
  }

  const grain = block("position:absolute;inset:0;opacity:0.5;pointer-events:none");
  if (full) root.append(grain);
  const paintGrain = () => {
    const size = 128;
    const tile = document.createElement("canvas");
    tile.width = tile.height = size;
    const context = tile.getContext("2d");
    if (!context) return;
    const pixels = context.createImageData(size, size);
    for (let index = 0; index < pixels.data.length; index += 4) {
      const value = Math.random() < 0.5 ? 255 : 0;
      pixels.data[index] = pixels.data[index + 1] = pixels.data[index + 2] = value;
      pixels.data[index + 3] = Math.random() * 14;
    }
    context.putImageData(pixels, 0, 0);
    grain.style.backgroundImage = `url(${tile.toDataURL("image/png")})`;
  };

  if (!rim) throw new Error("no ridge to draw");
  return { root, layers, rim, bloom, glow, mists, paintGrain };
}
