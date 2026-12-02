import { WORDMARK_LETTERS, WORDMARK_PATHS, WORDMARK_VIEWBOX } from "@/components/logo";

/*
 * The flat wordmark: the one that stays when the light has gone, and that
 * flies to the top bar. The lit object of the intro (relief.ts) is drawn
 * from the same paths into the same box, so the two lie exactly on top of
 * each other.
 */

const SVG = "http://www.w3.org/2000/svg";
const [VIEW_X, VIEW_Y, VIEW_WIDTH, VIEW_HEIGHT] = WORDMARK_VIEWBOX.split(" ").map(Number);

/** The middle of the slanted cut at the top of the "l", in the wordmark's own units. */
const CUT = { x: 311.7, y: 5 } as const;

/** Where the wordmark sits on screen, and how many pixels one of its units is. */
export type HeroBox = { left: number; top: number; width: number; height: number; scale: number };

/**
 * The wordmark fills the middle of the screen: four fifths of a phone's
 * width, and never so large that it crowds a wide screen.
 */
export function heroBox(width: number, height: number): HeroBox {
  const wide = Math.round(Math.max(120, Math.min(width * 0.8, height * 0.98, 860)));
  const scale = wide / VIEW_WIDTH;
  const tall = VIEW_HEIGHT * scale;
  return {
    left: Math.round((width - wide) / 2),
    top: Math.round(height * 0.49 - tall / 2),
    width: wide,
    height: tall,
    scale,
  };
}

/** The transform that draws the wordmark's units into a box whose corner is at (left, top), in pixels. */
export function unitsToPixels(box: HeroBox, left: number, top: number): [number, number, number, number, number, number] {
  return [box.scale, 0, 0, box.scale, left - VIEW_X * box.scale, top - VIEW_Y * box.scale];
}

/** The middle of the cut of the "l", in screen pixels. */
export function cutOnScreen(box: HeroBox): { x: number; y: number } {
  return { x: box.left + (CUT.x - VIEW_X) * box.scale, y: box.top + (CUT.y - VIEW_Y) * box.scale };
}

/** All four letters as one outline. The "a" has a counter: fill it with the even-odd rule. */
export function wordmarkOutline(): Path2D {
  const outline = new Path2D();
  for (const letter of WORDMARK_LETTERS) outline.addPath(new Path2D(WORDMARK_PATHS[letter]));
  return outline;
}

export type Hero = { svg: SVGSVGElement; box: HeroBox };

function svgElement<K extends keyof SVGElementTagNameMap>(
  name: K,
  attributes: Record<string, string>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

/** The flat wordmark, hidden. It is the only thing in the intro with a name: "ural". */
export function buildHero(box: HeroBox): Hero {
  const svg = svgElement("svg", { viewBox: WORDMARK_VIEWBOX, role: "img", "aria-label": "ural" });
  svg.style.cssText = `position:absolute;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px;overflow:visible;visibility:hidden`;
  const letters = svgElement("g", { fill: "#f1f1f1", "fill-rule": "evenodd" });
  for (const letter of WORDMARK_LETTERS) {
    letters.append(svgElement("path", { "data-letter": letter, d: WORDMARK_PATHS[letter] }));
  }
  svg.append(letters);
  return { svg, box };
}
