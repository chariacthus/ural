import type { Page } from "@playwright/test";
import { db } from "./support/db";
import { watchPolicy } from "./support/app";
import { EntryScreen, expectInsideApp } from "./support/entry";
import { OWNER_KEY } from "./support/env";
import { expect, test } from "./support/fixtures";

/*
 * The intro (PLAN.md section 7.3), at real speed in a real browser. What it
 * looks like is judged by eye; these tests hold on to what can be measured:
 * when it plays, how long, that it shows no words, and that it leaves
 * nothing behind.
 */

type Seen = {
  /** Seconds the intro was on screen. */
  seconds: number;
  /** Every piece of text that was ever inside the intro. */
  texts: string[];
  /** Every name a screen reader could have been given. */
  names: string[];
};

/** Watches the page frame by frame for the intro, from before the page loads. */
async function watchIntro(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen = { start: 0, end: 0, texts: new Set<string>(), names: new Set<string>() };
    Object.assign(window, { __intro: seen });
    const look = () => {
      const intro = document.querySelector("[data-ural-intro]");
      if (intro) {
        if (!seen.start) seen.start = performance.now();
        const text = intro.textContent?.trim();
        if (text) seen.texts.add(text);
        for (const element of intro.querySelectorAll("[aria-label], [title], [alt]")) {
          for (const name of ["aria-label", "title", "alt"]) {
            const value = element.getAttribute(name);
            if (value) seen.names.add(value);
          }
        }
        for (const element of intro.querySelectorAll("title, desc")) {
          if (element.textContent) seen.names.add(element.textContent);
        }
      } else if (seen.start && !seen.end) {
        seen.end = performance.now();
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}

type IntroWindow = { __intro: { start: number; end: number; texts: Set<string>; names: Set<string> } };

async function introStarted(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as unknown as IntroWindow).__intro.start > 0);
}

async function introOver(page: Page): Promise<Seen> {
  await page.waitForFunction(() => (window as unknown as IntroWindow).__intro.end > 0, null, {
    timeout: 20_000,
  });
  return page.evaluate(() => {
    const seen = (window as unknown as IntroWindow).__intro;
    return {
      seconds: (seen.end - seen.start) / 1000,
      texts: [...seen.texts],
      names: [...seen.names],
    };
  });
}

/** Inline styles the intro may have left on the app's own elements. */
function leftovers(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll("[data-intro], [data-ural-wordmark], #ural-scroll")]
      .filter((element) => element.getAttribute("style") !== null)
      .map((element) => `${element.tagName} style="${element.getAttribute("style")}"`),
  );
}

async function introSeenAt(): Promise<Date | null> {
  const { rows } = await db().query<{ intro_seen_at: Date | null }>(
    "select intro_seen_at from people where name = 'owner'",
  );
  return rows[0].intro_seen_at;
}

test.describe("the intro (PLAN.md 7.3)", () => {
  // Someone who has never seen the intro.
  test.beforeEach(async () => {
    await db().query("update people set intro_seen_at = null");
  });

  test("plays after the first correct key and ends inside the app", async ({ page }) => {
    test.slow();
    const blocked = watchPolicy(page);
    await watchIntro(page);
    const entry = new EntryScreen(page);
    await entry.open();

    await entry.submit(OWNER_KEY);
    await introStarted(page);
    const seen = await introOver(page);

    // About 7 seconds (components/intro/timing.ts); a busy test machine may add a little.
    expect(seen.seconds).toBeGreaterThan(6.5);
    expect(seen.seconds).toBeLessThan(9.5);
    await expectInsideApp(page);
    await expect(page.locator("[data-ural-intro]")).toHaveCount(0);
    expect(await leftovers(page)).toEqual([]);
    expect(blocked, "nothing was blocked by the Content Security Policy").toEqual([]);
  });

  test("the only text it ever shows is the wordmark: no words, and no name but ural", async ({ page }) => {
    test.slow();
    await watchIntro(page);
    const entry = new EntryScreen(page);
    await entry.open();

    await entry.submit(OWNER_KEY);
    const seen = await introOver(page);

    expect(seen.texts).toEqual([]);
    expect(seen.names).toEqual(["ural"]);
  });

  test("is remembered as seen once it has finished, and does not play again", async ({ page, openBrowser }) => {
    test.slow();
    await watchIntro(page);
    const entry = new EntryScreen(page);
    await entry.open();
    expect(await introSeenAt()).toBeNull();

    await entry.submit(OWNER_KEY);
    await introOver(page);

    await expect.poll(introSeenAt).not.toBeNull();

    // The same person on another device: straight to the app.
    const other = await openBrowser();
    const again = new EntryScreen(other);
    await again.open();
    await again.submit(OWNER_KEY);
    await expectInsideApp(other);
    await other.waitForTimeout(500);
    await expect(other.locator("[data-ural-intro]")).toHaveCount(0);
  });

  test("Escape skips it", async ({ page }) => {
    await watchIntro(page);
    const entry = new EntryScreen(page);
    await entry.open();

    await entry.submit(OWNER_KEY);
    await introStarted(page);
    await page.waitForTimeout(1200);
    await page.keyboard.press("Escape");
    const seen = await introOver(page);

    expect(seen.seconds).toBeLessThan(3);
    await expectInsideApp(page);
    expect(await leftovers(page)).toEqual([]);
  });

  test("with reduced motion it takes about a second and a half", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await watchIntro(page);
    const entry = new EntryScreen(page);
    await entry.open();

    await entry.submit(OWNER_KEY);
    const seen = await introOver(page);

    expect(seen.seconds).toBeGreaterThan(1.2);
    expect(seen.seconds).toBeLessThan(3.5);
    expect(seen.texts).toEqual([]);
    await expectInsideApp(page);
    expect(await leftovers(page)).toEqual([]);
  });

  test("its code is fetched only after a correct key, never for a wrong one", async ({ page }) => {
    test.slow();
    const scripts: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "script") scripts.push(request.url());
    });
    await watchIntro(page);
    const entry = new EntryScreen(page);
    await entry.open();
    const beforeAnyKey = scripts.length;

    await entry.submit("not-the-key");
    await page.waitForTimeout(700);
    expect(scripts.length, "a wrong key fetches no code").toBe(beforeAnyKey);

    await entry.ready();
    await entry.submit(OWNER_KEY);
    await introStarted(page);
    expect(scripts.length, "the intro arrives as its own chunk").toBeGreaterThan(beforeAnyKey);
    await introOver(page);
  });

  test("makes no request to any other site", async ({ page, baseURL }) => {
    test.slow();
    const elsewhere: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (!url.startsWith(baseURL!) && !url.startsWith("data:") && !url.startsWith("blob:")) {
        elsewhere.push(url);
      }
    });
    await watchIntro(page);
    const entry = new EntryScreen(page);
    await entry.open();

    await entry.submit(OWNER_KEY);
    await introOver(page);

    expect(elsewhere).toEqual([]);
  });
});
