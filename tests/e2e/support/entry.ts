import { expect, type Locator, type Page, type Response } from "@playwright/test";
import { paintedColours } from "./pixels";

/*
 * The entry screen as a person meets it (PLAN.md section 7.1), and the
 * checks that are repeated in every state of it.
 */

export const BLACK = "rgb(0, 0, 0)";
/** The error edge, #FF4D4F (PLAN.md section 6). */
export const RED = "rgb(255, 77, 79)";

/** One animation frame of the key field. */
export type Frame = {
  /** Milliseconds, on the page's clock. */
  at: number;
  /** How far the field is from its resting place, in px. */
  shift: number;
  /** The colour of its edge. */
  edge: string;
};

type FilmWindow = Window & { __uralFilm?: { frames: Frame[]; rolling: boolean } };

/** The line under the field while entry is locked. */
export type DrainLine = {
  width: number;
  height: number;
  /** Milliseconds until its animation ends; null if it is not animated. */
  endsIn: number | null;
};

/** Every word a person, or their screen reader, could meet. */
export type Words = {
  title: string;
  /** Text in the page, visible or not. */
  text: string[];
  /** Text drawn by CSS (::before, ::after). */
  generated: string[];
  placeholders: string[];
  /** Accessible names, in page order. */
  names: string[];
  /** Tooltips: title attributes and SVG titles. */
  tooltips: string[];
};

export const NO_WORDS: Words = {
  title: "ural",
  text: [],
  generated: [],
  placeholders: ["key"],
  names: ["ural", "key", "enter"],
  tooltips: [],
};

export function isEnterResponse(response: Response): boolean {
  return (
    new URL(response.url()).pathname === "/api/enter" && response.request().method() === "POST"
  );
}

/**
 * Waits until React has taken over an element. Until then a server-rendered
 * control is on screen but does not react, and a test that typed at once
 * would be racing the page's scripts.
 */
export async function hydrated(locator: Locator): Promise<void> {
  await locator.evaluate(
    (element) =>
      new Promise<void>((resolve) => {
        const check = () => {
          const taken = Object.keys(element).some((key) => key.startsWith("__reactProps$"));
          if (taken) requestAnimationFrame(() => resolve());
          else requestAnimationFrame(check);
        };
        check();
      }),
  );
}

/** Reads the names and texts out of an accessibility snapshot. */
function wordsInAriaSnapshot(snapshot: string): { names: string[]; text: string[] } {
  const names: string[] = [];
  const text: string[] = [];
  for (const raw of snapshot.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    // A property of the node above, such as where a link leads: "- /url: /". Not spoken.
    if (/^- \/[a-z]+:/.test(line)) continue;
    // "- role", "- role "name" [state]", "- role: text", or a mix of them.
    const node = /^- ([a-z]+)(?: "((?:[^"\\]|\\.)*)")?(?: \[[^\]]*\])*(?::(.*))?$/.exec(line);
    if (!node) {
      // Not understood: count it as words, so it cannot slip through.
      text.push(line);
      continue;
    }
    if (node[2] !== undefined) names.push(node[2]);
    // What a text field holds is what the person typed, not something the page says.
    if (node[1] !== "textbox" && node[3]?.trim()) text.push(node[3].trim());
  }
  return { names, text };
}

export class EntryScreen {
  readonly mark: Locator;
  readonly input: Locator;
  readonly button: Locator;
  /** The field as it is seen: the smallest box around the input and its arrow. */
  readonly field: Locator;

  constructor(readonly page: Page) {
    this.mark = page.getByRole("img", { name: "ural", exact: true });
    this.input = page.getByPlaceholder("key", { exact: true });
    this.button = page.getByRole("button", { name: "enter", exact: true });
    this.field = page.locator("main :has(input):has(button)").last();
  }

  async open(path = "/"): Promise<void> {
    await this.page.goto(path);
    await this.ready();
  }

  /**
   * The screen is there, reacts to input and has come to rest: unless entry
   * is locked, the field is switched on and has the focus, and its edge has
   * stopped fading into the colour it keeps.
   */
  async ready(): Promise<void> {
    await expect(this.input).toBeVisible();
    await hydrated(this.input);
    if ((await this.line()) === null) {
      await expect(this.input).toBeEnabled();
      await expect(this.input).toBeFocused();
    }
    await this.field.evaluate(async (field) => {
      await Promise.allSettled(field.getAnimations().map((animation) => animation.finished));
    });
  }

  /** Types a key and sends it with Enter. Resolves with the server's answer. */
  async submit(key: string): Promise<Response> {
    // The arrow is off while an earlier key is still being checked.
    await expect(this.button).toBeEnabled();
    await this.input.fill(key);
    const answer = this.page.waitForResponse(isEnterResponse);
    await this.input.press("Enter");
    return answer;
  }

  /** Every word on the screen, including the ones only a screen reader meets. */
  async words(): Promise<Words> {
    const found = await this.page.evaluate(() => {
      const text: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        // Scripts carry the framework's data, not anything shown.
        if (node.parentElement?.closest("script, style, template")) continue;
        const words = node.textContent?.trim();
        if (words) text.push(words);
      }

      const generated: string[] = [];
      for (const element of document.querySelectorAll("body *")) {
        for (const pseudo of ["::before", "::after"]) {
          const content = getComputedStyle(element, pseudo).content;
          if (!["none", "normal", '""'].includes(content)) generated.push(content);
        }
      }

      const attribute = (name: string) =>
        [...document.querySelectorAll(`[${name}]`)].map((el) => el.getAttribute(name) ?? "");

      return {
        text,
        generated,
        placeholders: attribute("placeholder"),
        tooltips: [
          ...attribute("title"),
          ...[...document.querySelectorAll("svg title, svg desc")].map((el) => el.textContent ?? ""),
        ],
      };
    });

    const spoken = wordsInAriaSnapshot(await this.page.locator("body").ariaSnapshot());

    return {
      title: await this.page.title(),
      text: [...found.text, ...spoken.text],
      generated: found.generated,
      placeholders: found.placeholders,
      names: spoken.names,
      tooltips: found.tooltips,
    };
  }

  /** Hard rule 2: no words except the logo and the placeholder "key". */
  async expectWordless(): Promise<void> {
    expect(await this.words()).toEqual(NO_WORDS);
  }

  /**
   * The look PLAN.md 7.1 asks for: pure black, the mark (about 40 px tall)
   * centred above a field about 280 px wide, and nothing else.
   */
  async expectLook(): Promise<void> {
    // Measured at rest: a shake that is still running moves the field.
    await this.field.evaluate(async (field) => {
      await Promise.allSettled(field.getAnimations().map((animation) => animation.finished));
    });
    const viewport = this.page.viewportSize()!;
    const mark = (await this.mark.boundingBox())!;
    const field = (await this.field.boundingBox())!;
    const middle = viewport.width / 2;

    expect(mark.height, "height of the mark").toBeGreaterThanOrEqual(36);
    expect(mark.height, "height of the mark").toBeLessThanOrEqual(44);
    expect(field.width, "width of the field").toBeGreaterThanOrEqual(264);
    expect(field.width, "width of the field").toBeLessThanOrEqual(296);

    expect(Math.abs(mark.x + mark.width / 2 - middle), "mark off centre").toBeLessThanOrEqual(2);
    expect(Math.abs(field.x + field.width / 2 - middle), "field off centre").toBeLessThanOrEqual(2);
    expect(mark.y + mark.height, "mark above the field").toBeLessThanOrEqual(field.y);
    const centre = (mark.y + field.y + field.height) / 2;
    expect(Math.abs(centre - viewport.height / 2), "group off centre").toBeLessThan(
      viewport.height * 0.05,
    );

    // Nothing else: one field, one arrow, nowhere to go.
    await expect(this.page.locator("input, textarea, select")).toHaveCount(1);
    await expect(this.page.locator("button")).toHaveCount(1);
    await expect(this.page.locator("a")).toHaveCount(0);

    // Pure black, as painted: the corners, the sides, and next to the field.
    const edge = 2;
    const points = [
      { x: edge, y: edge },
      { x: viewport.width - edge, y: edge },
      { x: edge, y: viewport.height - edge },
      { x: viewport.width - edge, y: viewport.height - edge },
      { x: middle, y: edge },
      { x: middle, y: viewport.height - edge },
      { x: edge, y: viewport.height / 2 },
      { x: field.x - 12, y: field.y + field.height / 2 },
      { x: middle, y: (mark.y + mark.height + field.y) / 2 },
    ];
    const colours = await paintedColours(this.page, points);
    expect(colours).toEqual(points.map(() => BLACK));
  }

  /** The colour of the field's edge right now. */
  edge(): Promise<string> {
    return this.field.evaluate((field) => getComputedStyle(field).borderTopColor);
  }

  /**
   * Films the field: on every animation frame, where it is and the colour of
   * its edge. Returns a function that waits until `done` says the film holds
   * what is needed, then stops and hands the frames over.
   */
  async film(): Promise<(done: (frames: Frame[]) => boolean) => Promise<Frame[]>> {
    await this.field.evaluate((field) => {
      const film = { frames: [] as Frame[], rolling: true };
      (window as FilmWindow).__uralFilm = film;
      const home = field.getBoundingClientRect().left;
      const shoot = () => {
        film.frames.push({
          at: performance.now(),
          shift: field.getBoundingClientRect().left - home,
          edge: getComputedStyle(field).borderTopColor,
        });
        if (film.rolling) requestAnimationFrame(shoot);
      };
      shoot();
    });

    const frames = () => this.page.evaluate(() => (window as FilmWindow).__uralFilm!.frames);

    return async (done) => {
      await expect.poll(async () => done(await frames()), { intervals: [100] }).toBe(true);
      return this.page.evaluate(() => {
        const film = (window as FilmWindow).__uralFilm!;
        film.rolling = false;
        return film.frames;
      });
    };
  }

  /**
   * The thin line under the field, if there is one: something at most 2 px
   * tall, painted, below the input. Found by what it looks like, not by name.
   */
  line(): Promise<DrainLine | null> {
    return this.input.evaluate((input) => {
      const below = input.getBoundingClientRect().bottom;
      for (const element of document.querySelectorAll("main *")) {
        if (element.childElementCount > 0) continue;
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const painted =
          style.backgroundColor !== "rgba(0, 0, 0, 0)" &&
          style.visibility !== "hidden" &&
          Number(style.opacity) > 0;
        if (!painted || box.top < below || box.width <= 0) continue;
        if (box.height <= 0 || box.height > 2) continue;

        const animation = element.getAnimations()[0];
        const length = Number(animation?.effect?.getComputedTiming().endTime);
        const played = Number(animation?.currentTime ?? 0);
        return {
          width: box.width,
          height: box.height,
          endsIn: animation && Number.isFinite(length) ? length - played : null,
        };
      }
      return null;
    });
  }
}

/** The app itself is on screen, not the entry screen. */
export async function expectInsideApp(page: Page): Promise<void> {
  // The wordmark in the top bar is a link to a new chat.
  await expect(page.getByRole("banner").getByRole("link", { name: /^ural/ })).toBeVisible();
  await expect(page.getByPlaceholder("key", { exact: true })).toHaveCount(0);
}

/** The entry screen is on screen, and nothing of the app. */
export async function expectEntryScreen(page: Page): Promise<void> {
  await expect(page.getByPlaceholder("key", { exact: true })).toBeVisible();
  await expect(page.getByRole("banner")).toHaveCount(0);
}
