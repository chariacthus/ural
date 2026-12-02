import { gsap } from "gsap";
import { Flip } from "gsap/Flip";
import type { IntroHandle, IntroRequest } from "./index";
import { buildScene, type Scene } from "./scene";
import {
  AT,
  COVERED_AT,
  DOT_SECONDS,
  DOTS_FROM,
  DOTS_TO,
  LIGHT_UP_SECONDS,
  REDUCED,
  WAIT_FOR_APP_SECONDS,
  WHITE_HOLD_SECONDS,
} from "./timing";
import { buildHero, heroBox } from "./wordmark";

/*
 * The intro itself (PLAN.md section 7.3). This file and what it imports are
 * a separate chunk, loaded by components/intro/index.ts only when an intro
 * is about to play.
 *
 * It builds one full-screen overlay on document.body, plays a GSAP timeline
 * over it, and at the end removes every element and inline style it added.
 * Nothing here can stop the person getting in: any failure ends the intro,
 * or turns it into its plain version (the wordmark fades in, then the app).
 */

gsap.registerPlugin(Flip);

/** At most this many dots are shown going out, however long the key is. */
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

  const box = heroBox(width, height);

  // ---- the overlay ----------------------------------------------------
  const overlay = document.createElement("div");
  overlay.dataset.uralIntro = "";
  overlay.style.cssText =
    "position:fixed;inset:0;z-index:2147483000;overflow:hidden;touch-action:none;cursor:default;user-select:none;-webkit-user-select:none";
  const backdrop = block("position:absolute;inset:0;background:#000;opacity:0;will-change:opacity");
  const hero = buildHero(box);

  // The room and its light. If this browser cannot show it, the plain
  // version plays instead.
  let scene: Scene | null = null;
  if (!reduced) {
    try {
      scene = buildScene(width, height, ratio, box);
    } catch {
      scene = null;
    }
  }

  // The dots of the key, drawn again exactly where they were typed.
  const dots: HTMLDivElement[] = [];
  if (scene && request.field && request.length > 0) {
    const field = request.field;
    const shown = Math.min(request.length, MAX_DOTS);
    const pitch = field.width / shown;
    const radius = Math.min(3, Math.max(1.5, pitch * 0.3));
    const middle = field.top + field.height / 2;
    for (let index = 0; index < shown; index++) {
      const x = field.left + pitch * (index + 0.5);
      dots.push(
        block(
          `position:absolute;left:${x - radius}px;top:${middle - radius}px;width:${2 * radius}px;height:${2 * radius}px;border-radius:50%;background:#f1f1f1;will-change:opacity`,
        ),
      );
    }
  }

  overlay.append(backdrop);
  if (scene) overlay.append(scene.root);
  overlay.append(hero.svg);
  if (scene) overlay.append(scene.flood);
  overlay.append(...dots);
  document.body.append(overlay);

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
  let poll: (() => void) | null = null;
  const onResize = () => {
    if (window.innerWidth !== width) finish();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") finish();
  };

  undo.push(
    () => {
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
    },
    cover,
  );

  window.addEventListener("resize", onResize);
  window.addEventListener("keydown", onKey, true);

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
    gsap.to(overlay, { opacity: 0, duration: seconds, ease: "power1.inOut", onComplete: finish });
  };

  // ---- the plain version: the wordmark fades in from black, then the app.
  // It is what reduced motion gets, and what is left if the room cannot be shown.
  const plain = () => {
    gsap
      .timeline()
      .to(backdrop, { opacity: 1, duration: 0.25, ease: "power1.out" }, 0)
      .call(cover, undefined, REDUCED.covered)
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
  };

  if (!scene) {
    animations.add(plain);
    return;
  }

  // ---- the full version -----------------------------------------------
  const room = scene;
  const state = room.state;
  let master: gsap.core.Timeline | null = null;
  let failed = false;

  /** Something in the room broke: drop it and play the plain version from here. */
  const fail = () => {
    if (failed) return;
    failed = true;
    master?.kill();
    room.root.remove();
    room.flood.remove();
    for (const dot of dots) dot.remove();
    animations.add(plain);
  };

  /** The wordmark flies to the top bar and the app builds around it. */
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

    const flight = gsap.timeline({ onComplete: finish });
    flight
      .to(hero.svg, { ...landing, duration: AT.end - AT.fly, ease: "power3.inOut" }, 0)
      .to(room.root, { opacity: 0, duration: 0.6, ease: "power1.inOut" }, 0)
      .to(backdrop, { opacity: 0, duration: 0.55, ease: "power1.inOut" }, 0.2);
    if (sidebar) flight.from(sidebar, { xPercent: -100, duration: 0.7, ease: "power3.out" }, 0.2);
    if (topbar) flight.from(topbar, { y: -14, opacity: 0, duration: 0.6, ease: "power2.out" }, 0.3);
    if (composer) flight.from(composer, { y: 36, opacity: 0, duration: 0.7, ease: "power3.out" }, 0.3);
  };

  animations.add(() => {
    const timeline = gsap.timeline({
      onUpdate: () => {
        try {
          room.apply();
        } catch {
          fail();
        }
      },
    });
    master = timeline;

    // The pictures are painted one at a time while the screen goes black and
    // stays black, so that no single frame has to carry all of that work.
    const paint = () => {
      if (failed) return;
      try {
        if (room.paintNext()) gsap.delayedCall(0.028, paint);
      } catch {
        fail();
      }
    };
    gsap.delayedCall(0.03, paint);

    // 0.0 to 0.4: the lights go out. The dots of the key go one by one, left
    // to right, and everything else goes to black.
    timeline.to(backdrop, { opacity: 1, duration: 0.35, ease: "power1.out" }, AT.dots);
    dots.forEach((dot, index) => {
      const share = dots.length > 1 ? index / (dots.length - 1) : 0;
      timeline.to(dot, { opacity: 0, duration: DOT_SECONDS, ease: "power1.in" }, DOTS_FROM + (DOTS_TO - DOTS_FROM) * share);
    });
    timeline.call(cover, undefined, COVERED_AT);

    // 0.85: the blade of light comes up at the left and starts across. It
    // gathers speed all the way; the camera moves in at one even pace.
    const crossing = AT.white - AT.light;
    const gather = (t: number) => 0.72 * t + 0.28 * t * t;
    const atCut = gather((AT.kick - AT.light) / crossing);
    const beamTo = room.beamFrom + (room.beamAtCut - room.beamFrom) / atCut;
    timeline.fromTo(state, { beam: room.beamFrom }, { beam: beamTo, duration: crossing, ease: gather }, AT.light);
    timeline.fromTo(state, { push: 0 }, { push: 1, duration: crossing, ease: "none" }, AT.light);
    timeline.fromTo(state, { air: 0 }, { air: crossing, duration: crossing, ease: "none" }, AT.light);
    timeline.fromTo(state, { light: 0 }, { light: 1, duration: LIGHT_UP_SECONDS, ease: "sine.inOut" }, AT.light);
    timeline.fromTo(state, { rim: 0 }, { rim: 0.27, duration: LIGHT_UP_SECONDS, ease: "sine.inOut" }, AT.light);
    timeline.fromTo(room.grain, { opacity: 0 }, { opacity: 1, duration: LIGHT_UP_SECONDS, ease: "none" }, AT.light);

    // 4.25: the blade lines up with the cut of the "l". The cut kicks the
    // light back: a flare that grows from that point until it is everything.
    const flare = AT.white - AT.kick;
    timeline.fromTo(
      room.bloom,
      { scale: 0.012, opacity: 0 },
      { scale: 0.05, opacity: 1, duration: 0.09, ease: "power2.out" },
      AT.kick,
    );
    timeline.to(room.bloom, { scale: 1, duration: flare - 0.09, ease: "power2.in" }, AT.kick + 0.09);
    timeline.to(room.lit, { opacity: 1, duration: flare * 0.6, ease: "power1.in" }, AT.kick);
    timeline.set(room.flood, { visibility: "visible" }, AT.kick);
    timeline.fromTo(
      room.flood,
      { opacity: 0 },
      { opacity: 1, duration: flare * 0.75, ease: "power2.in" },
      AT.white - flare * 0.75,
    );

    // 4.6: white. Under it the lit object is put away and the flat wordmark
    // takes its place: the same shape in the same place.
    timeline.call(
      () => {
        room.strike();
        hero.svg.style.visibility = "visible";
      },
      undefined,
      AT.white,
    );
    timeline.set(room.glow, { opacity: 0.9 }, AT.white);

    // 4.65 to 5.35: the white drains away, from the corners inward, and
    // leaves the wordmark.
    const drain = AT.lock - AT.white - WHITE_HOLD_SECONDS;
    timeline.to(room.flood, { opacity: 0, duration: drain * 0.4, ease: "power1.out" }, AT.white + WHITE_HOLD_SECONDS);
    timeline.set(room.flood, { visibility: "hidden" }, AT.white + WHITE_HOLD_SECONDS + drain * 0.4);
    timeline.to(
      room.bloom,
      { opacity: 0, scale: 0.55, duration: drain, ease: "power2.out" },
      AT.white + WHITE_HOLD_SECONDS,
    );
    timeline.to(room.glow, { opacity: 0, duration: drain + 0.3, ease: "power1.out" }, AT.white + WHITE_HOLD_SECONDS);

    // 6.05 to 7.05: into the app.
    timeline.call(
      () => whenAppIsThere(WAIT_FOR_APP_SECONDS - (AT.fly - AT.lock), land),
      undefined,
      AT.fly,
    );
  });
}
