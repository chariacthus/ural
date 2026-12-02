import { canvasOf, contextOf, softened } from "./textures";
import { unitsToPixels, wordmarkOutline, type HeroBox } from "./wordmark";

/*
 * The wordmark as a dark object: a slab with a bevelled edge.
 *
 * Its face is black, so in the dark there is nothing to see. What the light
 * shows is its edges. An edge is a thin sliver of the letter: the letter
 * minus the same letter moved a little away from the light. Such a sliver is
 * widest where the edge faces the light squarely and thins to nothing where
 * it turns away, as a bevel does.
 *
 * Every picture here is painted once. The blade of light is a moving window
 * over them (scene.ts): nothing is redrawn while it moves.
 */

export type Relief = {
  /** How far each picture reaches beyond the wordmark's box on every side, in CSS pixels. */
  margin: number;
  /** The size of every picture in CSS pixels. */
  wide: number;
  tall: number;
  /** The black face: it hides the lit haze behind the letters. */
  face: HTMLCanvasElement;
  /** The edges that face the light as it arrives, with their glow. */
  near: HTMLCanvasElement;
  /** The edges on the far side, which catch it as it leaves. */
  far: HTMLCanvasElement;
  /** What stays visible of the object once the blade has passed: its body, barely, and the edges that face the light. */
  rim: HTMLCanvasElement;
  /** Every edge at once: the object in the instant of the flare. */
  lit: HTMLCanvasElement;
  /** The face's dull shine while the blade is on it. */
  sheen: HTMLCanvasElement;
  /** The flat white wordmark, blurred: the glow it is left with after the flare. */
  glow: HTMLCanvasElement;
  /** Paints one picture per call; call until it returns false. */
  paintNext: () => boolean;
};

/** The edges that face the arriving light look up and to the left; the far ones, right and a little down. */
const TOWARDS_LIGHT = { x: -0.62, y: -0.78 } as const;
const AWAY_FROM_LIGHT = { x: 0.92, y: 0.39 } as const;

export function buildRelief(box: HeroBox, ratio: number): Relief {
  const margin = Math.round(box.width * 0.07) + 8;
  const wide = Math.ceil(box.width) + 2 * margin;
  const tall = Math.ceil(box.height) + 2 * margin;
  // Sharp edges need every pixel, but not more than a phone can spare.
  const scale = Math.min(ratio, Math.sqrt(1_600_000 / (wide * tall)));
  const make = () => {
    const canvas = canvasOf(wide * scale, tall * scale);
    canvas.style.cssText = `position:absolute;width:${wide}px;height:${tall}px`;
    return canvas;
  };
  const face = make();
  const near = make();
  const far = make();
  const rim = make();
  const lit = make();
  const sheen = make();
  const glow = make();

  const outline = wordmarkOutline();
  const [a, b, c, d, e, f] = unitsToPixels(box, margin, margin);
  const place = (context: CanvasRenderingContext2D) =>
    context.setTransform(a * scale, b, c, d * scale, e * scale, f * scale);
  /** The width of a bevel in the wordmark's units: about a pixel and a half on a phone, two on a desk. */
  const bevel = Math.min(2.8, Math.max(1.5, box.width / 330)) / box.scale;

  let scratch: HTMLCanvasElement | null = null;
  /** Adds to `target` the sliver of the letters that faces `towards`, `depth` units wide. */
  const sliver = (target: HTMLCanvasElement, towards: { x: number; y: number }, depth: number, alpha: number) => {
    scratch ??= canvasOf(target.width, target.height);
    const context = contextOf(scratch);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalCompositeOperation = "source-over";
    context.clearRect(0, 0, scratch.width, scratch.height);
    place(context);
    context.fillStyle = "#fff";
    context.fill(outline, "evenodd");
    context.globalCompositeOperation = "destination-out";
    context.translate(-towards.x * depth, -towards.y * depth);
    context.fill(outline, "evenodd");

    const onto = contextOf(target);
    onto.setTransform(1, 0, 0, 1, 0, 0);
    onto.globalCompositeOperation = "lighter";
    onto.globalAlpha = alpha;
    onto.drawImage(scratch, 0, 0);
    onto.globalAlpha = 1;
  };
  /** Adds a blurred copy of `target` to itself: light spills a little around a bright edge. */
  const spill = (target: HTMLCanvasElement, halvings: number, alpha: number) => {
    const soft = softened(target, halvings);
    const onto = contextOf(target);
    onto.setTransform(1, 0, 0, 1, 0, 0);
    onto.globalCompositeOperation = "lighter";
    onto.globalAlpha = alpha;
    onto.drawImage(soft, 0, 0);
    onto.globalAlpha = 1;
  };

  const steps: (() => void)[] = [
    () => {
      const context = contextOf(face);
      place(context);
      context.fillStyle = "#000";
      context.fill(outline, "evenodd");
    },
    () => {
      // A hard bright line at the very edge, and a duller slope behind it.
      sliver(near, TOWARDS_LIGHT, bevel, 1);
      sliver(near, TOWARDS_LIGHT, bevel * 3.2, 0.2);
    },
    () => spill(near, 3, 0.55),
    () => {
      sliver(far, AWAY_FROM_LIGHT, bevel * 0.8, 0.85);
      spill(far, 2, 0.3);
    },
    () => {
      const context = contextOf(rim);
      place(context);
      context.fillStyle = "rgba(255,255,255,0.17)";
      context.fill(outline, "evenodd");
      sliver(rim, TOWARDS_LIGHT, bevel * 0.8, 1);
    },
    () => {
      const context = contextOf(lit);
      context.drawImage(near, 0, 0);
      context.globalAlpha = 0.8;
      context.globalCompositeOperation = "lighter";
      context.drawImage(far, 0, 0);
    },
    () => {
      // The face: a little brighter towards the top, where the light comes from.
      const context = contextOf(sheen);
      place(context);
      const shade = context.createLinearGradient(0, -8, 0, 150);
      shade.addColorStop(0, "rgba(243,234,216,0.2)");
      shade.addColorStop(1, "rgba(243,234,216,0.07)");
      context.fillStyle = shade;
      context.fill(outline, "evenodd");
    },
    () => {
      const flat = canvasOf(glow.width, glow.height);
      const context = contextOf(flat);
      place(context);
      context.fillStyle = "#fff";
      context.fill(outline, "evenodd");
      const soft = softened(flat, 4);
      const onto = contextOf(glow);
      onto.drawImage(soft, 0, 0);
      scratch = null;
    },
  ];
  let done = 0;
  const paintNext = () => {
    if (done < steps.length) steps[done++]();
    return done < steps.length;
  };

  return { margin, wide, tall, face, near, far, rim, lit, sheen, glow, paintNext };
}
