import { buildRelief } from "./relief";
import {
  canvasOf,
  COS,
  grainTile,
  LEAN_DEGREES,
  paintBeamMask,
  paintBloom,
  paintDust,
  paintHaze,
  SIN,
  TAN,
} from "./textures";
import { cutOnScreen, type HeroBox } from "./wordmark";

/*
 * The dark room: a blade of light, the haze and dust it shows, and the
 * wordmark as a dark object whose edges catch it.
 *
 * Nothing here is redrawn while it plays. The room is a stack of pictures
 * painted once (textures.ts, relief.ts). The light is a set of windows that
 * slide across them: each window has a mask, the shape of the light, and
 * holds a copy of the room that is moved the opposite way, so that the room
 * stands still and only the light travels. All of it is transform and
 * opacity: work for the compositor, none for layout or paint.
 *
 * Back to front:
 *   the beam behind the letters   far haze, nearer haze, far dust
 *   the flare                     (only at the end)
 *   the letters' black faces      they hide the lit haze: a silhouette
 *   the rim                       what stays visible once the blade has passed
 *   the far edges, the near edges the bevel catching the blade
 *   the beam in front             the faces' sheen, a veil of haze, nearer dust
 *   grain
 */

/** How large the wordmark is when the light comes up; the camera moves in until it is 1. */
const PUSH_FROM = 0.92;

export type SceneState = {
  /** Where the blade is: its x at the height of the wordmark's middle, in screen pixels. */
  beam: number;
  /** 0 to 1: how bright the beam is. */
  light: number;
  /** 0 to 1: how much of the object stays visible behind the blade. */
  rim: number;
  /** 0 to 1: how far the camera has moved in. */
  push: number;
  /** Seconds the air has been drifting. */
  air: number;
};

export type Scene = {
  /** Everything of the room. Sits under the flat wordmark. */
  root: HTMLDivElement;
  /** The white the flare ends in. Sits over the flat wordmark. */
  flood: HTMLDivElement;
  /** The flare, growing from the cut of the "l". */
  bloom: HTMLCanvasElement;
  /** Every edge of the object lit at once, for the flare. */
  lit: HTMLCanvasElement;
  /** The glow the wordmark is left with. */
  glow: HTMLCanvasElement;
  grain: HTMLDivElement;
  state: SceneState;
  /** Where the blade starts, and where it is when it lines up with the cut of the "l". */
  beamFrom: number;
  beamAtCut: number;
  /** Paints one picture; returns false when all are painted. Each call is a few milliseconds. */
  paintNext: () => boolean;
  /** Moves everything to where `state` says. */
  apply: () => void;
  /**
   * Puts the room away. After the white only the grain, the glow and the
   * flare are left, the flare now behind the middle of the wordmark.
   */
  strike: () => void;
};

function block(style: string): HTMLDivElement {
  const element = document.createElement("div");
  element.setAttribute("aria-hidden", "true");
  element.style.cssText = style;
  return element;
}

function setMask(element: HTMLElement, image: string): void {
  for (const prefix of ["-webkit-", ""]) {
    element.style.setProperty(`${prefix}mask-image`, image);
    element.style.setProperty(`${prefix}mask-size`, "100% 100%");
    element.style.setProperty(`${prefix}mask-repeat`, "no-repeat");
  }
}

function masksWork(): boolean {
  const probe = "linear-gradient(#000,#000)";
  return (
    typeof CSS !== "undefined" &&
    (CSS.supports("mask-image", probe) || CSS.supports("-webkit-mask-image", probe))
  );
}

/** A window of light: `world` inside it is moved against it, so what it holds stands still. */
type Pane = {
  window: HTMLDivElement;
  world: HTMLDivElement;
  /** Where in the window the blade's line is (at the height of the wordmark's middle). */
  anchor: number;
  /** How far ahead of the beam (or, negative, behind it) this window runs. */
  offset: number;
};

/** A picture in the room that drifts and has its own share of the camera's move. */
type Drifter = {
  element: HTMLElement;
  /** Its size when the light comes up and when the camera has arrived. Further away: nearer to 1. */
  from: number;
  to: number;
  /** Pixels a second. */
  driftX: number;
  driftY: number;
  /** How far the camera's sideways move shifts it. */
  truck: number;
};

/**
 * Builds the room. Throws if this browser cannot show it (no masks, no
 * canvas): the intro then plays its plain version.
 */
export function buildScene(width: number, height: number, ratio: number, box: HeroBox): Scene {
  if (!masksWork()) throw new Error("no masks");

  const span = box.width;
  const middleX = box.left + box.width / 2;
  const middleY = box.top + box.height / 2;
  // Positions are kept on whole device pixels, so that a window and the room
  // inside it cancel exactly.
  const device = window.devicePixelRatio || 1;
  const snap = (value: number) => Math.round(value * device) / device;

  const root = block("position:absolute;inset:0;overflow:hidden;contain:strict");
  const relief = buildRelief(box, ratio);

  // ---- the beam: two sheared windows, one behind the letters and one in front
  const lead = 0.02 * span;
  const trail = 0.042 * span;
  const skirt = 0.115 * span;
  const up = 0.85 * span;
  const down = 0.55 * span;
  const source = 2.4 * span;
  const above = Math.min(middleY + 8, 2.3 * up * COS);
  const below = Math.min(height - middleY + 8, 2.3 * down * COS);
  const beamTop = Math.round(middleY - above);
  const beamTall = Math.ceil(above + below);
  const pivot = middleY - beamTop;
  const widest = 1 + below / COS / source;
  const beamWide = Math.ceil((2 * 2.1 * skirt * widest) / COS);

  const beamPane = (): Pane => {
    const pane = block(
      `position:absolute;left:0;top:${beamTop}px;width:${beamWide}px;height:${beamTall}px;overflow:hidden;opacity:0;` +
        `transform-origin:0 ${pivot}px;will-change:transform,opacity`,
    );
    const world = block(
      `position:absolute;left:0;top:0;width:${width}px;height:${beamTall}px;transform-origin:0 ${pivot}px;will-change:transform`,
    );
    pane.append(world);
    return { window: pane, world, anchor: Math.round(beamWide / 2), offset: 0 };
  };
  const back = beamPane();
  const front = beamPane();

  const drifters: Drifter[] = [];
  /** A picture in a beam window, covering the screen and a little more. */
  const inBeam = (
    pane: Pane,
    pixelsWide: number,
    pixelsTall: number,
    overhang: number,
    drift: Omit<Drifter, "element">,
  ): HTMLCanvasElement => {
    const canvas = canvasOf(pixelsWide, pixelsTall);
    const wide = width * (1 + 2 * overhang);
    const tall = beamTall * (1 + 2 * overhang);
    canvas.style.cssText =
      `position:absolute;left:${-width * overhang}px;top:${-beamTall * overhang}px;width:${wide}px;height:${tall}px;` +
      `transform-origin:${middleX + width * overhang}px ${pivot + beamTall * overhang}px;will-change:transform`;
    pane.world.append(canvas);
    drifters.push({ element: canvas, ...drift });
    return canvas;
  };
  const dustCanvas = (pane: Pane, sharp: boolean, overhang: number, drift: Omit<Drifter, "element">) => {
    const scale = sharp ? ratio : 1;
    return {
      scale,
      canvas: inBeam(
        pane,
        width * (1 + 2 * overhang) * scale,
        beamTall * (1 + 2 * overhang) * scale,
        overhang,
        drift,
      ),
      middle: pivot + beamTall * overhang,
    };
  };

  const hazeFar = inBeam(back, 256, 160, 0.08, { from: 0.975, to: 1, driftX: 7, driftY: -2, truck: 5 });
  const hazeNear = inBeam(back, 256, 160, 0.1, { from: 0.955, to: 1, driftX: -15, driftY: -5, truck: 9 });
  const dustFar = dustCanvas(back, true, 0.08, { from: 0.95, to: 1, driftX: 5, driftY: -4, truck: 8 });

  const sheen = relief.sheen;
  const veil = inBeam(front, 192, 120, 0.12, { from: 0.9, to: 1.05, driftX: 34, driftY: -9, truck: 0.035 * span });
  const dustMid = dustCanvas(front, true, 0.12, { from: 0.88, to: 1.05, driftX: 13, driftY: -9, truck: 0.03 * span });
  const dustNear = dustCanvas(front, false, 0.2, { from: 0.8, to: 1.14, driftX: 28, driftY: -17, truck: 0.07 * span });

  // ---- the wordmark: its black face, and three upright windows for its edges
  const reliefLeft = box.left - relief.margin;
  const reliefTop = box.top - relief.margin;
  const inRelief = `left:${reliefLeft}px;transform-origin:${middleX - reliefLeft}px ${middleY - reliefTop}px;will-change:transform`;
  relief.face.style.cssText += `;top:${reliefTop}px;${inRelief}`;
  // The sheen lives in the front beam window, whose top is elsewhere.
  sheen.style.cssText += `;top:${reliefTop - beamTop}px;${inRelief}`;
  front.world.prepend(sheen);

  /** An upright window as tall as the wordmark, with a slanted band of light as its mask. */
  const edgePane = (picture: HTMLCanvasElement, wide: number, anchor: number, offset: number, mask: (reach: number) => string): Pane => {
    const pane = block(
      `position:absolute;left:0;top:${reliefTop}px;width:${wide}px;height:${relief.tall}px;overflow:hidden;opacity:0;will-change:transform,opacity`,
    );
    const world = block(
      `position:absolute;left:0;top:0;width:${width}px;height:${relief.tall}px;transform-origin:${middleX}px ${middleY - reliefTop}px;will-change:transform`,
    );
    picture.style.cssText += `;top:0;left:${reliefLeft}px`;
    world.append(picture);
    pane.append(world);
    // A CSS gradient at this angle runs across the blade; `reach` is its whole length.
    setMask(pane, mask(wide * COS + relief.tall * SIN));
    return { window: pane, world, anchor: Math.round(anchor), offset: Math.round(offset) };
  };
  /** A band of light, brightest in the middle, `sigma` wide. */
  const band = (sigma: number) => (reach: number) => {
    const stops: string[] = [];
    for (let step = -6; step <= 6; step++) {
      const across = (step / 6) * 3 * sigma;
      const alpha = Math.abs(step) === 6 ? 0 : Math.exp((-across * across) / (2 * sigma * sigma));
      stops.push(`rgba(0,0,0,${alpha.toFixed(3)}) ${(50 + (across / reach) * 100).toFixed(2)}%`);
    }
    return `linear-gradient(${90 + LEAN_DEGREES}deg,${stops.join(",")})`;
  };
  const bandWide = (sigma: number) => Math.ceil((2 * 3 * sigma) / COS + relief.tall * TAN) + 2;

  const nearSigma = 0.06 * span;
  const farSigma = 0.045 * span;
  const near = edgePane(relief.near, bandWide(nearSigma), bandWide(nearSigma) / 2, 0.02 * span, band(nearSigma));
  const far = edgePane(relief.far, bandWide(farSigma), bandWide(farSigma) / 2, -0.085 * span, band(farSigma));

  // The rim follows the blade: everything behind a soft slanted edge.
  const rimWide = Math.ceil(1.34 * span + relief.tall * TAN + 2 * relief.margin);
  const rimEdge = Math.round(rimWide - (relief.tall * TAN) / 2 - 2);
  const rimFade = 0.13 * span;
  const rim = edgePane(relief.rim, rimWide, rimEdge, -0.09 * span, (reach) => {
    const at = 50 + (((rimEdge - rimWide / 2) * COS) / reach) * 100;
    const from = at - (rimFade / reach) * 100;
    return `linear-gradient(${90 + LEAN_DEGREES}deg,#000 0%,#000 ${from.toFixed(2)}%,rgba(0,0,0,0) ${at.toFixed(2)}%)`;
  });

  // ---- the flare, the glow it leaves, the grain, the white
  const cut = cutOnScreen(box);
  const reach = 1.25 * Math.hypot(Math.max(cut.x, width - cut.x), Math.max(cut.y, height - cut.y));
  const bloom = canvasOf(256, 256);
  bloom.style.cssText = `position:absolute;left:${cut.x - reach}px;top:${cut.y - reach}px;width:${2 * reach}px;height:${2 * reach}px;opacity:0;will-change:transform,opacity`;

  const lit = relief.lit;
  lit.style.cssText += `;top:${reliefTop}px;${inRelief};opacity:0`;
  const glow = relief.glow;
  glow.style.cssText += `;left:${reliefLeft}px;top:${reliefTop}px;opacity:0;will-change:opacity`;

  const grain = block(
    `position:absolute;left:-64px;top:-64px;width:${width + 128}px;height:${height + 128}px;opacity:0;pointer-events:none;will-change:transform,opacity`,
  );
  const flood = block("position:absolute;inset:0;background:#fff;opacity:0;visibility:hidden;will-change:opacity");

  root.append(back.window, bloom, relief.face, rim.window, far.window, near.window, lit, front.window, glow, grain);

  // ---- painting, one picture at a time
  const steps: (() => void)[] = [
    () => {
      const mask = canvasOf(224, 208);
      paintBeamMask(mask, {
        wide: beamWide,
        tall: beamTall,
        pivot,
        lead,
        trail,
        skirt,
        skirtGain: 0.26,
        up,
        down,
        source,
        ray: 0.02 * span,
        fadeTop: above < middleY + 8,
        fadeBottom: below < height - middleY + 8,
      });
      const image = `url(${mask.toDataURL("image/png")})`;
      setMask(back.window, image);
      setMask(front.window, image);
    },
    () => paintHaze(hazeFar, { seed: 11, across: 3.2, down: 2.2, warp: 1.6, thin: 0.36, thick: 0.72, body: 0.24, wisps: 0.12 }),
    () => paintHaze(hazeNear, { seed: 23, across: 5.5, down: 2.6, warp: 2.6, thin: 0.46, thick: 0.74, body: 0, wisps: 0.14 }),
    () => paintHaze(veil, { seed: 37, across: 3.6, down: 1.8, warp: 2.2, thin: 0.42, thick: 0.78, body: 0.012, wisps: 0.06 }),
    () =>
      paintDust(dustFar.canvas, dustFar.scale, {
        seed: 5,
        count: Math.round(50 + width / 14),
        smallest: 0.5,
        largest: 1.5,
        faintest: 0.3,
        brightest: 1,
        blur: 0,
        middle: dustFar.middle,
        spread: 0.34 * span,
      }),
    () =>
      paintDust(dustMid.canvas, dustMid.scale, {
        seed: 9,
        count: Math.round(14 + width / 60),
        smallest: 1.2,
        largest: 3.4,
        faintest: 0.25,
        brightest: 0.8,
        blur: 0.7,
        middle: dustMid.middle,
        spread: 0.36 * span,
      }),
    () =>
      paintDust(dustNear.canvas, dustNear.scale, {
        seed: 14,
        count: Math.round(6 + width / 200),
        smallest: Math.max(6, 0.012 * span),
        largest: Math.max(18, 0.04 * span),
        faintest: 0.07,
        brightest: 0.24,
        blur: 1,
        middle: dustNear.middle,
        spread: 0.4 * span,
      }),
    () => paintBloom(bloom),
    () => {
      grain.style.backgroundImage = `url(${grainTile()})`;
    },
  ];
  let painted = 0;
  let reliefDone = false;
  const paintNext = () => {
    if (!reliefDone) {
      reliefDone = !relief.paintNext();
      return true;
    }
    if (painted < steps.length) steps[painted++]();
    return painted < steps.length;
  };

  // ---- moving
  const beamFrom = box.left - 0.26 * span;
  // The near edges' band passes through the cut of the "l" when the beam is here.
  const beamAtCut = cut.x - near.offset - (middleY - cut.y) * TAN;
  const state: SceneState = { beam: beamFrom, light: 0, rim: 0, push: 0, air: 0 };
  const truck = 0.014 * span;
  const beamPanes = [back, front];
  const edgePanes = [rim, far, near];
  let struck = false;
  let frame = 0;

  const apply = () => {
    if (struck) return;
    const beam = snap(state.beam);
    const push = state.push;
    const scale = PUSH_FROM + (1 - PUSH_FROM) * push;
    const aside = truck * (1 - push);

    for (const pane of beamPanes) {
      const x = beam + pane.offset - pane.anchor;
      pane.window.style.transform = `translate3d(${x}px,0,0) skewX(${-LEAN_DEGREES}deg)`;
      pane.world.style.transform = `translate3d(${-x}px,0,0) skewX(${LEAN_DEGREES}deg)`;
    }
    for (const pane of edgePanes) {
      const x = beam + pane.offset - pane.anchor;
      pane.window.style.transform = `translate3d(${x}px,0,0)`;
      pane.world.style.transform = `translate3d(${aside - x}px,0,0) scale(${scale})`;
    }
    const logo = `translate3d(${aside}px,0,0) scale(${scale})`;
    relief.face.style.transform = logo;
    lit.style.transform = logo;
    sheen.style.transform = logo;
    for (const drifter of drifters) {
      const size = drifter.from + (drifter.to - drifter.from) * push;
      const x = drifter.driftX * state.air + drifter.truck * (1 - push);
      drifter.element.style.transform = `translate3d(${x}px,${drifter.driftY * state.air}px,0) scale(${size})`;
    }

    const light = String(state.light);
    back.window.style.opacity = light;
    front.window.style.opacity = light;
    near.window.style.opacity = light;
    far.window.style.opacity = light;
    rim.window.style.opacity = String(state.rim);

    // The grain jumps to a new place a few times a second, as film does.
    if (frame++ % 3 === 0) {
      grain.style.transform = `translate3d(${Math.floor(Math.random() * 64)}px,${Math.floor(Math.random() * 64)}px,0)`;
    }
  };

  const strike = () => {
    struck = true;
    for (const element of [back.window, front.window, rim.window, far.window, near.window, relief.face, lit]) {
      element.remove();
    }
    bloom.style.left = `${middleX - reach}px`;
    bloom.style.top = `${middleY - reach}px`;
  };

  return { root, flood, bloom, lit, glow, grain, state, beamFrom, beamAtCut, paintNext, apply, strike };
}
