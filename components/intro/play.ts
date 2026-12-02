import { gsap } from "gsap";
import { Flip } from "gsap/Flip";
import { MorphSVGPlugin } from "gsap/MorphSVGPlugin";
import type { IntroHandle, IntroRequest } from "./index";
import { buildRidges, type Frame } from "./ridges";
import { buildScene, DAWN, HAIRLINE, LIT } from "./scene";
import { SparkField } from "./sparks";
import {
  AT,
  COVERED_AT,
  REDUCED,
  SWEEP_AT,
  SWEEP_SECONDS,
  UNFOLD_SECONDS,
  UNFOLD_STAGGER,
  WAIT_FOR_APP_SECONDS,
} from "./timing";
import { startTone, type Tone } from "./tone";
import { buildHero, buildMorph, heroBox, showLetters, startOnScreen, summitOnScreen } from "./wordmark";

/*
 * The intro itself (PLAN.md section 7.3). This file and what it imports are
 * a separate chunk, loaded by components/intro/index.ts only when an intro
 * is about to play.
 *
 * It builds one full-screen overlay on document.body, plays a GSAP timeline
 * over it, and at the end removes every element and inline style it added.
 * Nothing here can stop the person getting in: any failure ends the intro.
 */

gsap.registerPlugin(Flip, MorphSVGPlugin);

/** The wordmark's colour, #F1F1F1, for the dots that break into light. */
const LIGHT = "241,241,241";

/** At most this many dots are shown breaking apart, however long the key is. */
const MAX_DOTS = 40;

type Styled = HTMLElement | SVGElement;

export function play(request: IntroRequest): IntroHandle {
  let resolve: () => void = () => {};
  const finished = new Promise<void>((done) => {
    resolve = done;
  });

  // What has to be undone at the end, in the order it must happen.
  const undo: (() => void)[] = [];
  let over = false;
  const finish = () => {
    if (over) return;
    over = true;
    for (const step of undo) {
      try {
        step();
      } catch {
        // One failed step must not keep the rest from running.
      }
    }
    resolve();
  };

  try {
    stage(request, undo, finish);
  } catch {
    finish();
  }
  return { finished, cancel: finish };
}

function block(style: string): HTMLDivElement {
  const element = document.createElement("div");
  element.setAttribute("aria-hidden", "true");
  element.style.cssText = style;
  return element;
}

/** The nearest ancestor that scrolls up and down. */
function scrollerOf(element: Element): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;
    if (overflow === "auto" || overflow === "scroll") return parent;
  }
  return null;
}

function stage(request: IntroRequest, undo: (() => void)[], finish: () => void): void {
  // Everything is measured once, here. A resize later ends the intro instead
  // of laying it out again.
  const width = window.innerWidth;
  const height = window.innerHeight;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // A third pixel per point would be 2.25 times the work for no visible gain.
  const ratio = Math.min(window.devicePixelRatio || 1, 2);

  const horizon = Math.round(height * 0.62);
  const box = heroBox(width, height, horizon);
  const summit = summitOnScreen(box);
  const frame: Frame = { width, height, horizon, peakX: summit.x, peakY: summit.y };
  const rise = horizon - summit.y;
  const ridges = buildRidges(frame);

  // ---- the overlay ----------------------------------------------------
  const overlay = document.createElement("div");
  overlay.dataset.uralIntro = "";
  overlay.style.cssText =
    "position:fixed;inset:0;z-index:2147483000;overflow:hidden;touch-action:none;cursor:default;user-select:none;-webkit-user-select:none";
  const backdrop = block("position:absolute;inset:0;background:#000;opacity:0;will-change:opacity");
  const scene = buildScene(frame, ridges, startOnScreen(box), ratio, !reduced);
  const hero = buildHero(box);
  const rim = scene.rim.state;

  let dots: SparkField | null = null;
  if (!reduced && request.field && request.length > 0) {
    const field = request.field;
    const reach = 150;
    const middle = field.top + field.height / 2;
    dots = new SparkField(field.left - reach, middle - reach, field.width + 2 * reach, 2 * reach, ratio, LIGHT);
    const shown = Math.min(request.length, MAX_DOTS);
    const pitch = field.width / shown;
    const radius = Math.min(3, Math.max(1.5, pitch * 0.3));
    for (let index = 0; index < shown; index++) {
      const x = field.left + pitch * (index + 0.5);
      const outward = ((index + 0.5) / shown) * 2 - 1;
      // The dot itself, drifting off slowly...
      dots.add({
        x,
        y: middle,
        vx: (Math.random() - 0.5) * 30 + outward * 18,
        vy: -8 - Math.random() * 22,
        radius,
        life: 0.55 + Math.random() * 0.35,
        delay: 0,
        peak: 0.95,
        shape: "fade",
        keep: 0.25,
      });
      // ...and a smaller piece of it that flies further.
      dots.add({
        x,
        y: middle,
        vx: (Math.random() - 0.5) * 150 + outward * 40,
        vy: (Math.random() - 0.6) * 130,
        radius: radius * 0.5,
        life: 0.6 + Math.random() * 0.5,
        delay: Math.random() * 0.08,
        peak: 0.8,
        shape: "fade",
        keep: 0.12,
      });
    }
  }

  // The motes at dawn stay near the far ridge. They are soft, so one canvas
  // pixel per point is enough.
  const motesTop = Math.max(0, summit.y - 0.3 * rise - 40);
  const motes = reduced ? null : new SparkField(0, motesTop, width, horizon - motesTop, 1, DAWN);

  overlay.append(backdrop, scene.root);
  if (motes) overlay.append(motes.canvas);
  overlay.append(hero.svg);
  if (dots) overlay.append(dots.canvas);
  document.body.append(overlay);

  // ---- sound ------------------------------------------------------------
  let audio: AudioContext | null = null;
  let tone: Tone | null = null;
  if (request.sound) {
    try {
      audio = request.audio ?? new AudioContext({ latencyHint: "interactive" });
      if (audio.state !== "running") void audio.resume().catch(() => {});
      tone = startTone(audio, reduced);
    } catch {
      // No sound, then. The picture is not affected.
      tone = null;
    }
  }
  const whenHidden = () => {
    if (!audio || audio.state === "closed") return;
    // The picture pauses in a hidden tab; the sound must not run on without it.
    void (document.hidden ? audio.suspend() : audio.resume()).catch(() => {});
  };

  // ---- the end ----------------------------------------------------------
  let covered = false;
  const cover = () => {
    if (covered) return;
    covered = true;
    request.onCovered?.();
  };

  /** Inline styles of the app's own elements as they were, to put back. */
  const touched = new Map<Element, string | null>();
  const remember = (element: Element) => {
    if (!touched.has(element)) touched.set(element, element.getAttribute("style"));
  };

  const animations = gsap.context(() => {});
  const tick = (_time: number, elapsed: number) => {
    const seconds = Math.min(0.1, elapsed / 1000);
    dots?.step(seconds);
    motes?.step(seconds);
  };
  let poll: (() => void) | null = null;
  const onResize = () => {
    if (window.innerWidth !== width) finish();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") finish();
  };

  undo.push(
    () => {
      gsap.ticker.remove(tick);
      if (poll) gsap.ticker.remove(poll);
      animations.revert();
    },
    // After GSAP has let go, the app's elements get back exactly the inline
    // styles they had. In the same frame the overlay goes and the real
    // wordmark shows, so there is no jump and no double image.
    () => {
      for (const [element, style] of touched) {
        if (style === null) {
          // Browsers write the style attribute lazily. Reading it first makes
          // sure there is something to remove, so no empty one is left behind.
          element.getAttribute("style");
          element.removeAttribute("style");
        } else {
          element.setAttribute("style", style);
        }
      }
    },
    () => overlay.remove(),
    () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("visibilitychange", whenHidden);
    },
    () => {
      const context = audio;
      if (!context) return;
      const silent = tone ? tone.stop(0.3) : Promise.resolve();
      void silent.then(() => {
        if (context.state !== "closed") void context.close().catch(() => {});
      });
    },
    cover,
  );

  window.addEventListener("resize", onResize);
  window.addEventListener("keydown", onKey, true);
  document.addEventListener("visibilitychange", whenHidden);
  gsap.ticker.add(tick);

  /**
   * Calls `then` with the app's wordmark as soon as it exists, or with null
   * if it has not appeared within `patience` seconds.
   */
  const whenAppIsThere = (patience: number, then: (target: Element | null) => void) => {
    const deadline = gsap.ticker.time + patience;
    const look = () => {
      const target = request.findTarget();
      if (!target && gsap.ticker.time < deadline) return;
      gsap.ticker.remove(look);
      poll = null;
      animations.add(() => then(target));
    };
    poll = look;
    gsap.ticker.add(look);
  };

  /** No top bar to fly to: the whole intro simply fades away. */
  const fadeAway = (seconds: number) => {
    void tone?.stop(seconds);
    gsap.to(overlay, { opacity: 0, duration: seconds, ease: "power1.inOut", onComplete: finish });
  };

  // ---- reduced motion: the line draws, the wordmark fades in, then the app
  if (reduced) {
    showLetters(hero);
    animations.add(() => {
      gsap
        .timeline({ onUpdate: scene.rim.draw })
        .to(backdrop, { opacity: 1, duration: 0.25, ease: "power1.out" }, 0)
        .call(cover, undefined, REDUCED.covered)
        .to(rim, { reveal: 1, duration: REDUCED.lineSeconds, ease: "power2.out" }, REDUCED.line)
        .fromTo(
          hero.svg,
          { autoAlpha: 0 },
          { autoAlpha: 1, duration: REDUCED.wordmarkSeconds, ease: "power1.out" },
          REDUCED.wordmark,
        )
        .call(
          () => whenAppIsThere(WAIT_FOR_APP_SECONDS, () => fadeAway(REDUCED.end - REDUCED.app)),
          undefined,
          REDUCED.app,
        );
    });
    return;
  }

  // ---- the full version -----------------------------------------------
  let morph: gsap.core.Timeline | null = null;

  /** 6.8 s: the wordmark flies to the top bar and the app builds around it. */
  const land = (target: Element | null) => {
    if (!target) return fadeAway(0.6);
    const parts = request.findParts?.() ?? {};
    const { topbar, sidebar, composer } = parts;

    for (const element of [target, topbar, sidebar, composer]) if (element) remember(element);

    // Measure where the wordmark must land before anything of the app moves.
    const landing = Flip.fit(hero.svg, target, { scale: true, getVars: true }) as gsap.TweenVars;
    // The real wordmark stays hidden until the flying one has arrived.
    (target as Styled).style.visibility = "hidden";

    // The composer rises from below. In a page that does not scroll, that
    // would make a scrollbar flash for a moment.
    const scroller = composer ? scrollerOf(composer) : null;
    if (scroller && scroller.scrollHeight <= scroller.clientHeight) {
      remember(scroller);
      scroller.style.overflowY = "hidden";
    }

    void tone?.stop(0.9);
    const flight = gsap.timeline({ onComplete: finish });
    flight
      .to(hero.svg, { ...landing, duration: AT.end - AT.fly, ease: "power3.inOut" }, 0)
      .to(scene.root, { opacity: 0, duration: 0.6, ease: "power1.inOut" }, 0)
      .to(backdrop, { opacity: 0, duration: 0.55, ease: "power1.inOut" }, 0.2);
    if (sidebar) flight.from(sidebar, { xPercent: -100, duration: 0.7, ease: "power3.out" }, 0.2);
    if (topbar) flight.from(topbar, { y: -14, opacity: 0, duration: 0.6, ease: "power2.out" }, 0.3);
    if (composer) flight.from(composer, { y: 36, opacity: 0, duration: 0.7, ease: "power3.out" }, 0.3);
  };

  const prepareMorph = () => {
    if (morph) return;
    morph = buildMorph(hero, ridges[0], HAIRLINE);
    master.add(morph.paused(false), AT.morph);
  };

  const emitMotes = () => {
    if (!motes) return;
    for (let index = 0; index < 22; index++) {
      const x = summit.x + (Math.random() - 0.62) * 0.8 * width;
      motes.add({
        x,
        y: ridges[0](x) - Math.random() * 0.3 * rise + 6,
        vx: (Math.random() - 0.5) * 8,
        vy: -5 - Math.random() * 10,
        radius: 0.7 + Math.random() * 0.8,
        life: 1.4 + Math.random() * 1.2,
        delay: Math.random(),
        peak: 0.16 + Math.random() * 0.2,
        shape: "swell",
        keep: 0.9,
      });
    }
  };

  const master = gsap.timeline({ onUpdate: scene.rim.draw });
  animations.add(() => {
    // The heavy work is spread over the first half second, while the screen
    // is black, so that no single frame has to carry all of it.
    scene.layers.forEach((layer, index) => gsap.delayedCall(0.05 + index * 0.07, layer.paint));
    gsap.delayedCall(0.34, scene.paintGrain);
    gsap.delayedCall(0.42, () => animations.add(prepareMorph));
    gsap.set(hero.base, { opacity: LIT });

    // 0.0 to 0.6: everything goes to black (the dots are already flying).
    master.to(backdrop, { opacity: 1, duration: 0.35, ease: "power1.out" }, AT.dots);
    master.call(cover, undefined, COVERED_AT);

    // 0.6 to 1.6: the horizon line draws outward, with a slight bloom.
    master.to(rim, { reveal: 1, duration: AT.ridges - AT.horizon, ease: "power2.inOut" }, AT.horizon);
    master.fromTo(
      scene.bloom,
      { scaleX: 0.02, opacity: 0 },
      { scaleX: 1, opacity: 1, duration: AT.ridges - AT.horizon, ease: "power2.inOut" },
      AT.horizon,
    );

    // 1.6 to 3.4: the line lifts and unfolds into ridges. The camera pushes
    // forward until the morph: each layer grows to its resting size, nearer
    // layers from further away, so they move at different speeds.
    master.to(rim, { lift: 1, duration: UNFOLD_SECONDS, ease: "power3.out" }, AT.ridges);
    master.to(rim, { glow: 0.42, duration: 1.2, ease: "power1.inOut" }, AT.ridges + 0.2);
    master.to(scene.bloom, { opacity: 0, duration: 0.9, ease: "power1.out" }, AT.ridges);
    scene.layers.forEach((layer, index) => {
      master.fromTo(
        layer.canvas,
        { scaleY: 0 },
        { scaleY: 1, duration: UNFOLD_SECONDS, ease: "power3.out" },
        AT.ridges + index * UNFOLD_STAGGER,
      );
      // A nearer layer starts as a flat bar below the horizon, which would
      // read as a stripe. It fades in while it takes its shape instead.
      if (index > 0) {
        master.fromTo(
          layer.canvas,
          { opacity: 0 },
          { opacity: 1, duration: UNFOLD_SECONDS * 0.45, ease: "power1.in" },
          AT.ridges + index * UNFOLD_STAGGER,
        );
      }
      master.fromTo(
        layer.wrap,
        { scale: 1 / layer.push },
        { scale: 1, duration: AT.morph - AT.ridges, ease: "sine.out" },
        AT.ridges,
      );
    });
    scene.mists.forEach((mist, index) => {
      const drift = (index % 2 === 0 ? 1 : -1) * width * 0.05;
      master.fromTo(mist, { opacity: 0 }, { opacity: 0.6, duration: 1.4, ease: "power1.inOut" }, AT.ridges + 0.7);
      master.fromTo(mist, { x: -drift }, { x: drift, duration: AT.end - AT.ridges, ease: "none" }, AT.ridges + 0.7);
      master.to(mist, { opacity: 1, duration: AT.morph - AT.dawn, ease: "sine.inOut" }, AT.dawn);
    });

    // 3.4 to 4.6: dawn rises behind the far ridge and spreads along the peaks.
    if (scene.glow) {
      master.fromTo(
        scene.glow,
        { opacity: 0, yPercent: 16, scaleX: 0.45, scaleY: 0.7 },
        { opacity: 1, yPercent: 0, scaleX: 1, scaleY: 1, duration: AT.morph - AT.dawn, ease: "sine.inOut" },
        AT.dawn,
      );
      master.to(scene.glow, { opacity: 0.55, duration: 1.2, ease: "sine.inOut" }, AT.morph);
    }
    master.to(rim, { light: 1, duration: AT.morph - AT.dawn, ease: "sine.inOut" }, AT.dawn);
    master.call(emitMotes, undefined, AT.dawn);

    // 4.6 to 6.0: the letters take over the far ridgeline where they lie on
    // it and form; the rest of the line fades. Then the light sweep.
    master.call(
      () => {
        animations.add(prepareMorph);
        rim.cut = true;
        hero.svg.style.visibility = "visible";
      },
      undefined,
      AT.morph,
    );
    master.to(rim, { fade: 0, duration: 0.7, ease: "power1.out" }, AT.morph);
    // A hairline is all light; spread over whole letters the same light is dimmer.
    master.to(hero.base, { opacity: 0.6, duration: 0.6, ease: "power1.inOut" }, AT.morph + 0.1);
    master.set(hero.sweep, { attr: { visibility: "visible" } }, SWEEP_AT);
    master.fromTo(
      hero.gradient,
      { attr: { x1: -170, x2: -50 } },
      { attr: { x1: 330, x2: 450 }, duration: SWEEP_SECONDS, ease: "power1.inOut" },
      SWEEP_AT,
    );

    // 6.0 to 6.8: hold. The sweep has lit every letter; the tone settles.
    master.set(hero.base, { opacity: 1 }, AT.hold);
    master.set(hero.sweep, { attr: { visibility: "hidden" } }, AT.hold);
    master.call(() => tone?.settle(), undefined, AT.hold);

    // 6.8 to 7.8: into the app.
    master.call(
      () => whenAppIsThere(WAIT_FOR_APP_SECONDS - (AT.fly - AT.hold), land),
      undefined,
      AT.fly,
    );
  });
}
