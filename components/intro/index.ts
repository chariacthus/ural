/*
 * The intro (PLAN.md section 7.3). This file is all that the rest of the app
 * imports: it is tiny, and the real thing (GSAP, the scene, the sound) is a
 * separate chunk fetched only when an intro is about to play.
 *
 * The intro never blocks entry: if it cannot load or fails half-way, the
 * overlay is removed and `finished` resolves at once.
 */

export type IntroRequest = {
  /**
   * The rectangle the dots of the typed key occupy on screen (viewport px),
   * or null when replaying from inside the app.
   */
  field: { left: number; top: number; width: number; height: number } | null;
  /** How many characters were typed: that many dots break into light. */
  length: number;
  /** Whether to play sound. */
  sound: boolean;
  /**
   * An AudioContext made inside the click that started this (see
   * `unlockAudio`), so that the browser allows sound. The intro closes it.
   */
  audio?: AudioContext | null;
  /**
   * Called exactly once: when the screen is completely black, so the page
   * underneath can be replaced unseen, or at the latest when the intro ends.
   */
  onCovered?: () => void;
  /** The wordmark in the app's top bar, where the big wordmark lands. Null until the app is there. */
  findTarget: () => Element | null;
  /** Parts of the app that build around the wordmark at the end. Any may be missing. */
  findParts?: () => IntroParts;
};

export type IntroParts = {
  topbar?: Element | null;
  sidebar?: Element | null;
  composer?: Element | null;
};

export type IntroHandle = {
  /** Resolves when the intro is over and nothing of it is left. Never rejects. */
  finished: Promise<void>;
  /** Jumps to the end at once. */
  cancel: () => void;
};

/**
 * Makes an AudioContext that is allowed to play. Call it synchronously in
 * the click or key press that leads to the intro, before anything is
 * awaited: Safari only lets sound start from inside that moment.
 */
export function unlockAudio(): AudioContext | null {
  try {
    const context = new AudioContext({ latencyHint: "interactive" });
    if (context.state !== "running") void context.resume().catch(() => {});
    return context;
  } catch {
    return null;
  }
}

/** Lets go of an AudioContext that will not be used after all. */
export function releaseAudio(context: AudioContext | null | undefined): void {
  if (context && context.state !== "closed") void context.close().catch(() => {});
}

function visible(selector: string): Element | null {
  for (const element of document.querySelectorAll(selector)) {
    if (element.getBoundingClientRect().width > 0) return element;
  }
  return null;
}

/** The wordmark in the top bar of the app (components/app/app-shell.tsx). */
export function findAppWordmark(): Element | null {
  return visible("[data-ural-wordmark]");
}

/** The parts of the app marked with `data-intro`. */
export function findAppParts(): IntroParts {
  return {
    topbar: visible('[data-intro="topbar"]'),
    sidebar: visible('[data-intro="sidebar"]'),
    composer: visible('[data-intro="composer"]'),
  };
}

export function runIntro(request: IntroRequest): IntroHandle {
  let cancelled = false;
  let playing: IntroHandle | null = null;

  let covered = false;
  const onCovered = () => {
    if (covered) return;
    covered = true;
    try {
      request.onCovered?.();
    } catch {
      // The caller's own problem must not stop the intro.
    }
  };

  const finished = (async () => {
    try {
      const { play } = await import("./play");
      if (cancelled) return;
      playing = play({ ...request, onCovered });
      await playing.finished;
    } catch {
      // Could not load or start: carry on without the intro.
    } finally {
      onCovered();
      releaseAudio(request.audio);
    }
  })();

  return {
    finished,
    cancel: () => {
      cancelled = true;
      playing?.cancel();
    },
  };
}
