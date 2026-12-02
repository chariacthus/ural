import type { Page } from "@playwright/test";
import { addPerson, entryAttempts, sessions } from "./support/db";
import { EntryScreen, expectInsideApp, isEnterResponse, RED, type Frame } from "./support/entry";
import { expect, test } from "./support/fixtures";

/*
 * PLAN.md 7.1, wrong key: "respond 401 with no body text. The UI shakes the
 * field (about 6 px, 300 ms) and flashes a red edge for 600 ms. No words."
 */

/** The film has the whole reaction: something happened, and it is over. */
function reactionIsOver(resting: string) {
  return (frames: Frame[]) => {
    const started = frames.findIndex((frame) => frame.edge !== resting);
    if (started < 0 || !frames.some((frame) => frame.edge === RED)) return false;
    const last = frames[frames.length - 1];
    return last.edge === resting && last.shift === 0;
  };
}

test.describe("wrong key (PLAN.md 7.1)", () => {
  test("is answered with 401 and an empty body, and signs nobody in", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();

    const answer = await entry.submit("not-the-key");

    expect(answer.status()).toBe(401);
    expect((await answer.body()).length).toBe(0);
    expect(await page.context().cookies()).toEqual([]);
    expect(await sessions()).toEqual([]);
    await expect(entry.input).toBeVisible();
  });

  test("shakes the field about 6 px to both sides for about 300 ms", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();
    const resting = await entry.edge();
    const filmed = await entry.film();

    await entry.submit("not-the-key");
    const frames = await filmed(reactionIsOver(resting));

    const moved = frames.filter((frame) => Math.abs(frame.shift) > 0.5);
    const shifts = moved.map((frame) => frame.shift);
    expect(Math.min(...shifts), "furthest to the left").toBeLessThan(-3);
    expect(Math.max(...shifts), "furthest to the right").toBeGreaterThan(3);
    expect(Math.max(...shifts.map(Math.abs)), "furthest from rest").toBeLessThan(7);

    const lasted = moved[moved.length - 1].at - moved[0].at;
    expect(lasted, "ms the shake lasted").toBeGreaterThan(150);
    expect(lasted, "ms the shake lasted").toBeLessThan(450);

    // And it is back where it was.
    expect(frames[frames.length - 1].shift).toBe(0);
  });

  test("flashes a red edge for about 600 ms, then the edge is as before", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();
    const resting = await entry.edge();
    const filmed = await entry.film();

    await entry.submit("not-the-key");
    const frames = await filmed(reactionIsOver(resting));

    expect(frames.some((frame) => frame.edge === RED), "the edge turned #FF4D4F").toBe(true);

    // From the first hint of red to the edge being itself again. Fading in
    // and out is allowed for, but it is a flash: neither a blink nor a state.
    const changed = frames.filter((frame) => frame.edge !== resting);
    const lasted = changed[changed.length - 1].at - changed[0].at;
    expect(lasted, "ms the edge was not its usual colour").toBeGreaterThan(450);
    expect(lasted, "ms the edge was not its usual colour").toBeLessThan(1300);

    expect(await entry.edge()).toBe(resting);
  });

  test("empties the field and leaves it focused for the next try", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();

    await entry.submit("not-the-key");

    await expect(entry.input).toHaveValue("");
    await expect(entry.input).toBeFocused();
    await expect(entry.input).toBeEnabled();
  });

  test("does the same when the arrow is pressed instead of Enter", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();
    const resting = await entry.edge();
    const filmed = await entry.film();

    await entry.input.fill("not-the-key");
    await entry.button.click();
    const frames = await filmed(reactionIsOver(resting));

    expect(frames.some((frame) => Math.abs(frame.shift) > 3), "the field shook").toBe(true);
    await expect(entry.input).toHaveValue("");
    await expect(entry.input).toBeFocused();
  });

  test("until the page's scripts run the field is switched off, so a key can never end up in an address", async ({
    page,
  }) => {
    const entry = new EntryScreen(page);

    // A slow connection: the page is there, its scripts are still on their way.
    let scriptsArrive!: () => void;
    const held = new Promise<void>((resolve) => (scriptsArrive = resolve));
    await page.route("**/_next/static/**/*.js", async (route) => {
      await held;
      await route.continue();
    });
    const addresses: string[] = [];
    page.on("request", (request) => addresses.push(request.url()));

    await page.goto("/", { waitUntil: "commit" });
    await expect(entry.input).toBeVisible();

    // Nothing can be typed or sent yet: the browser would send the form its own way.
    await expect(entry.input).toBeDisabled();
    await expect(entry.button).toBeDisabled();
    // And even its own way is a POST, which carries fields in the body, not in the address.
    await expect(page.locator("form")).toHaveAttribute("method", "post");
    await entry.expectWordless();

    scriptsArrive();

    // Once the scripts run the field is on, has the focus, and sends the key properly.
    await expect(entry.input).toBeEnabled();
    await expect(entry.input).toBeFocused();
    const typed = "typed-once-the-scripts-run";
    const answer = await entry.submit(typed);
    expect(answer.status()).toBe(401);
    expect(answer.request().postDataJSON()).toEqual({ key: typed });
    expect(new URL(page.url()).search).toBe("");
    expect(addresses.some((address) => address.includes(typed)), "the key was put in a URL").toBe(
      false,
    );
  });
});

/** The film has a whole shake: the field moved, and is back where it was. */
function shakeIsOver(frames: Frame[]): boolean {
  const moved = frames.some((frame) => Math.abs(frame.shift) > 3);
  return moved && frames[frames.length - 1].shift === 0;
}

test.describe("when the server cannot answer (not a wrong key)", () => {
  const TYPED = "a-key-worth-keeping";

  const TROUBLES = [
    {
      name: "the server answers 500",
      arrange: (page: Page) => page.route("**/api/enter", (route) => route.fulfill({ status: 500 })),
    },
    {
      name: "the server answers 503",
      arrange: (page: Page) => page.route("**/api/enter", (route) => route.fulfill({ status: 503 })),
    },
    {
      name: "the connection fails",
      arrange: (page: Page) => page.route("**/api/enter", (route) => route.abort("connectionfailed")),
    },
  ];

  for (const { name, arrange } of TROUBLES) {
    test(`${name}: the field shakes without the red edge and keeps what was typed`, async ({ page }) => {
      const entry = new EntryScreen(page);
      await entry.open();
      await arrange(page);
      const resting = await entry.edge();
      const filmed = await entry.film();

      await entry.input.fill(TYPED);
      await entry.input.press("Enter");
      const frames = await filmed(shakeIsOver);

      // It shook like a refusal...
      const shifts = frames.map((frame) => frame.shift);
      expect(Math.min(...shifts), "furthest to the left").toBeLessThan(-3);
      expect(Math.max(...shifts), "furthest to the right").toBeGreaterThan(3);
      // ...but the edge never left its usual colour: the key was not called wrong.
      expect([...new Set(frames.map((frame) => frame.edge))]).toEqual([resting]);
      await expect(entry.input).not.toHaveAttribute("aria-invalid");

      // What was typed is still there, ready to be sent again.
      await expect(entry.input).toHaveValue(TYPED);
      await expect(entry.input).toBeEnabled();
      await expect(entry.button).toBeEnabled();
      await expect(entry.input).toBeFocused();
      await entry.expectWordless();
      expect(await entryAttempts()).toEqual([]);
    });
  }

  test("once the server is back, Enter sends the key that was kept", async ({ page }) => {
    await addPerson({ name: "mira", key: TYPED });
    const entry = new EntryScreen(page);
    await entry.open();
    await page.route("**/api/enter", (route) => route.fulfill({ status: 502 }));
    await entry.input.fill(TYPED);
    await entry.input.press("Enter");
    await expect(entry.button).toBeEnabled();
    await expect(entry.input).toHaveValue(TYPED);

    await page.unroute("**/api/enter");
    const answer = page.waitForResponse(isEnterResponse);
    await entry.input.press("Enter");

    expect((await answer).status()).toBe(200);
    await expectInsideApp(page);
  });
});
