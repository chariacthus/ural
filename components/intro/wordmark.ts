import { gsap } from "gsap";
import { WORDMARK_LETTERS, WORDMARK_PATHS, WORDMARK_VIEWBOX } from "@/components/logo";
import { MORPH_SECONDS, MORPH_STAGGER } from "./timing";

/*
 * The big wordmark in the middle of the intro.
 *
 * It starts as the far ridgeline: four closed hairline bands that lie
 * exactly on the ridge, one for each letter. MorphSVG then turns each band
 * into its letter. (One path cannot become four letters: MorphSVG pairs one
 * shape with one shape. And an open line cannot become a filled letter
 * without folding over itself, hence the closed bands.)
 */

const SVG = "http://www.w3.org/2000/svg";
const [VIEW_X, VIEW_Y, VIEW_WIDTH, VIEW_HEIGHT] = WORDMARK_VIEWBOX.split(" ").map(Number);

/** The top of the "l": the wordmark's highest point, in the wordmark's own units. */
const SUMMIT = { x: 318.2, y: -8 } as const;
/** The line the letters stand on. */
const BASELINE = 150;

type Letter = (typeof WORDMARK_LETTERS)[number];

/** The stretch of ridge each letter is made from. Together they cover the ridge from the "u" to the summit. */
const RANGES: Record<Letter, readonly [number, number]> = {
  u: [0, 105],
  r: [105, 169],
  a: [169, 292],
  l: [292, SUMMIT.x],
};

const SWEEP_ID = "ural-intro-sweep";

/** Where the wordmark sits on screen, and how many pixels one of its units is. */
export type HeroBox = { left: number; top: number; width: number; height: number; scale: number };

/**
 * The wordmark stands just above the horizon, as wide as fits. Its summit
 * decides where the highest mountain is, so this is worked out first.
 */
export function heroBox(width: number, height: number, horizon: number): HeroBox {
  const baseline = horizon - height * 0.035;
  const tallest = ((baseline - height * 0.06) * VIEW_WIDTH) / (BASELINE - VIEW_Y);
  const wide = Math.round(Math.max(120, Math.min(width * 0.72, 560, tallest)));
  const scale = wide / VIEW_WIDTH;
  return {
    left: Math.round((width - wide) / 2),
    top: Math.round(baseline - (BASELINE - VIEW_Y) * scale),
    width: wide,
    height: VIEW_HEIGHT * scale,
    scale,
  };
}

/** A point of the wordmark, in screen pixels. */
function onScreen(box: HeroBox, x: number, y: number): { x: number; y: number } {
  return { x: box.left + (x - VIEW_X) * box.scale, y: box.top + (y - VIEW_Y) * box.scale };
}

export function summitOnScreen(box: HeroBox): { x: number; y: number } {
  return onScreen(box, SUMMIT.x, SUMMIT.y);
}

/** The screen x where the first letter begins: the ridge left of this stays a ridge. */
export function startOnScreen(box: HeroBox): number {
  return onScreen(box, RANGES.u[0], 0).x;
}

export type Hero = {
  svg: SVGSVGElement;
  box: HeroBox;
  /** The four letters that morph. */
  base: SVGGElement;
  letters: SVGPathElement[];
  /** A second copy of the finished letters that the light sweep is painted on. */
  sweep: SVGGElement;
  gradient: SVGLinearGradientElement;
};

function svgElement<K extends keyof SVGElementTagNameMap>(
  name: K,
  attributes: Record<string, string>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

/** The wordmark, hidden and with no shapes yet. It is the only thing in the intro with a name: "ural". */
export function buildHero(box: HeroBox): Hero {
  const svg = svgElement("svg", { viewBox: WORDMARK_VIEWBOX, role: "img", "aria-label": "ural" });
  svg.style.cssText = `position:absolute;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px;overflow:visible;visibility:hidden`;

  // The sweep: everything left of the moving edge is fully lit, the edge
  // itself is a little brighter, and right of it nothing is painted yet.
  const gradient = svgElement("linearGradient", {
    id: SWEEP_ID,
    gradientUnits: "userSpaceOnUse",
    x1: "-170",
    y1: "-20",
    x2: "-50",
    y2: "20",
  });
  gradient.append(
    svgElement("stop", { offset: "0", "stop-color": "#f1f1f1", "stop-opacity": "1" }),
    svgElement("stop", { offset: "0.6", "stop-color": "#ffffff", "stop-opacity": "1" }),
    svgElement("stop", { offset: "1", "stop-color": "#ffffff", "stop-opacity": "0" }),
  );
  const defs = svgElement("defs", {});
  defs.append(gradient);

  const base = svgElement("g", { fill: "#f1f1f1", "fill-rule": "evenodd" });
  const sweep = svgElement("g", { fill: `url(#${SWEEP_ID})`, "fill-rule": "evenodd", visibility: "hidden" });
  const letters = WORDMARK_LETTERS.map((letter) => {
    sweep.append(svgElement("path", { d: WORDMARK_PATHS[letter] }));
    const path = svgElement("path", { "data-letter": letter });
    base.append(path);
    return path;
  });

  svg.append(defs, base, sweep);
  return { svg, box, base, letters, sweep, gradient };
}

/** Gives the letters their real shapes at once (the reduced-motion version has no morph). */
export function showLetters(hero: Hero): void {
  hero.letters.forEach((path, index) => path.setAttribute("d", WORDMARK_PATHS[WORDMARK_LETTERS[index]]));
}

/**
 * A closed band along a stretch of ridge: the ridge points from left to
 * right, half the thickness above the line, then back again half below it.
 */
function band(
  ridge: (x: number) => number,
  [from, to]: readonly [number, number],
  thickness: number,
  step: number,
): string {
  const xs: number[] = [];
  for (let x = from; x < to; x += step) xs.push(x);
  xs.push(to);
  const half = thickness / 2;
  const point = (x: number, y: number, first: boolean) => `${first ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
  const top = xs.map((x, index) => point(x, ridge(x) - half, index === 0));
  const bottom = xs.reverse().map((x) => point(x, ridge(x) + half, false));
  return `${top.join("")}${bottom.join("")}Z`;
}

/**
 * Lays the four bands on the ridge and builds the morph into the letters.
 * `ridge` is the far ridgeline in screen pixels; `hairline` is its thickness
 * in pixels.
 *
 * MorphSVG matches up the points of both shapes the first time a tween
 * renders, which is slow enough to drop frames. So the timeline is run to
 * its end and back once here, while the screen is still black. It is
 * returned paused, with the letters as bands.
 */
export function buildMorph(
  hero: Hero,
  ridge: (screenX: number) => number,
  hairline: number,
): gsap.core.Timeline {
  const { box } = hero;
  const ridgeInUnits = (x: number) =>
    (ridge(box.left + (x - VIEW_X) * box.scale) - box.top) / box.scale + VIEW_Y;
  // A point about every three pixels follows the ridge closely.
  const step = 3 / box.scale;

  const timeline = gsap.timeline({
    paused: true,
    defaults: { duration: MORPH_SECONDS, ease: "power3.inOut" },
  });
  hero.letters.forEach((path, index) => {
    const letter = WORDMARK_LETTERS[index];
    path.setAttribute("d", band(ridgeInUnits, RANGES[letter], hairline / box.scale, step));
    timeline.to(path, { morphSVG: WORDMARK_PATHS[letter] }, index * MORPH_STAGGER);
  });
  timeline.progress(1).progress(0);
  return timeline;
}
