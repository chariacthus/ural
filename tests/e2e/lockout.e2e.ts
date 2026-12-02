import { entryAttempts, everythingStored, rateLimitClockForward, sessions } from "./support/db";
import { EntryScreen, expectInsideApp } from "./support/entry";
import { OWNER_KEY } from "./support/env";
import { enter, expect, lockOut, test } from "./support/fixtures";
import { cookieNamed, lockClockForward, WAIT_COOKIE } from "./support/session";

/*
 * PLAN.md 7.1, rate limit: "5 failures per 15 minutes per IP hash, then
 * locked for 15 minutes. While locked, the input is disabled and a thin line
 * under it drains over the remaining time. No words."
 *
 * The lock is kept in the database. A cookie, ural_wait, tells the entry
 * screen when it ends, so the line is right after a reload too.
 */

const FIFTEEN_MINUTES = 15 * 60;

test.describe("lockout after five wrong keys (PLAN.md 7.1)", () => {
  test("the fifth wrong key locks: 429 with Retry-After, the field goes dead, a line appears", async ({
    page,
  }) => {
    const entry = new EntryScreen(page);
    await entry.open();

    for (let attempt = 1; attempt <= 4; attempt++) {
      const answer = await entry.submit(`wrong-key-${attempt}`);
      expect(answer.status(), `wrong key number ${attempt}`).toBe(401);
    }
    await expect(entry.input).toBeEnabled();
    expect(await entry.line(), "no line before the lock").toBeNull();

    const fifth = await entry.submit("wrong-key-5");

    expect(fifth.status()).toBe(429);
    expect((await fifth.body()).length).toBe(0);
    const retryAfter = Number(await fifth.headerValue("retry-after"));
    expect(retryAfter).toBeGreaterThan(FIFTEEN_MINUTES - 10);
    expect(retryAfter).toBeLessThanOrEqual(FIFTEEN_MINUTES);

    await expect(entry.input).toBeDisabled();
    await expect(entry.button).toBeDisabled();
    await expect(entry.input).toHaveValue("");
    await expect.poll(() => entry.line(), "the line under the field").not.toBeNull();
    await entry.expectWordless();
  });

  test("the line is thin, sits under the field, and drains over the time that is left", async ({
    page,
  }) => {
    const entry = new EntryScreen(page);
    const locked = await lockOut(page.request);
    const secondsLeft = Number(locked.headers()["retry-after"]);
    await entry.open();

    const line = (await entry.line())!;
    const field = (await entry.field.boundingBox())!;
    expect(line, "the line under the field").not.toBeNull();
    expect(line.height).toBeLessThanOrEqual(2);
    expect(line.width).toBeLessThanOrEqual(field.width);
    // A full lock starts with (nearly) a full line.
    expect(line.width).toBeGreaterThan(field.width * 0.7);

    // It will have run out when the lock does...
    expect(line.endsIn, "the line is animated").not.toBeNull();
    expect(line.endsIn! / 1000).toBeGreaterThan(secondsLeft - 10);
    expect(line.endsIn! / 1000).toBeLessThanOrEqual(secondsLeft + 1);
    // ...and it is already getting shorter.
    await expect.poll(async () => (await entry.line())!.width).toBeLessThan(line.width);
  });

  test("a reload keeps it locked", async ({ page }) => {
    const entry = new EntryScreen(page);
    await lockOut(page.request);
    await entry.open();
    await expect(entry.input).toBeDisabled();

    await page.reload();
    await entry.ready();

    await expect(entry.input).toBeDisabled();
    await expect(entry.button).toBeDisabled();
    expect(await entry.line(), "the line under the field").not.toBeNull();
  });

  test("a line that has half the time left is about half as long", async ({ page }) => {
    const entry = new EntryScreen(page);
    await lockOut(page.request);
    await entry.open();
    const full = (await entry.line())!.width;

    await lockClockForward(page.context(), FIFTEEN_MINUTES / 2);
    await page.reload();
    await entry.ready();

    const half = (await entry.line())!.width;
    expect(half / full).toBeGreaterThan(0.45);
    expect(half / full).toBeLessThan(0.55);
  });

  test("the right key is refused while locked", async ({ page }) => {
    await lockOut(page.request);

    const answer = await enter(page.request, OWNER_KEY);

    expect(answer.status()).toBe(429);
    expect(Number(answer.headers()["retry-after"])).toBeGreaterThan(0);
    expect((await answer.body()).length).toBe(0);
    // No session cookie: only the note of when the lock ends.
    expect((await page.context().cookies()).map((cookie) => cookie.name)).toEqual([WAIT_COOKIE]);
    expect(await sessions()).toEqual([]);

    // And the screen offers no way to try.
    const entry = new EntryScreen(page);
    await entry.open();
    await expect(entry.input).toBeDisabled();
  });

  test("only the address that failed is locked", async ({ page, openBrowser }) => {
    const stranger = await openBrowser();
    await lockOut(stranger.request);

    const entry = new EntryScreen(page);
    await entry.open();
    await expect(entry.input).toBeEnabled();
    const answer = await entry.submit(OWNER_KEY);

    expect(answer.status()).toBe(200);
    await expectInsideApp(page);
  });

  test("when the 15 minutes are over the field works again", async ({ page }) => {
    const entry = new EntryScreen(page);
    await lockOut(page.request);
    await entry.open();
    await expect(entry.input).toBeDisabled();

    await lockClockForward(page.context(), FIFTEEN_MINUTES + 1);
    await page.reload();
    await entry.ready();

    await expect(entry.input).toBeEnabled();
    expect(await entry.line(), "no line once unlocked").toBeNull();
    const answer = await entry.submit(OWNER_KEY);
    expect(answer.status()).toBe(200);
    await expectInsideApp(page);
  });

  test("the cookie is only for drawing: without it the field is on, and the key is still refused", async ({
    page,
  }) => {
    const entry = new EntryScreen(page);
    await lockOut(page.request);
    await page.context().clearCookies();
    await entry.open();
    await expect(entry.input).toBeEnabled();
    expect(await entry.line(), "no line without the cookie").toBeNull();

    const answer = await entry.submit(OWNER_KEY);

    expect(answer.status()).toBe(429);
    expect(await sessions()).toEqual([]);
    // The answer brings the lock back onto the screen.
    await expect(entry.input).toBeDisabled();
    await expect(entry.input).toHaveValue("");
    await expect.poll(() => entry.line(), "the line under the field").not.toBeNull();
    expect(await cookieNamed(page.context(), WAIT_COOKIE)).toBeDefined();
    await entry.expectWordless();
  });

  test("the cookie cannot unlock anything: with a made-up one the server still decides", async ({
    page,
  }) => {
    const entry = new EntryScreen(page);
    const locked = (await lockOut(page.request)).headers();
    expect(Number(locked["retry-after"])).toBeGreaterThan(0);
    const real = (await cookieNamed(page.context(), WAIT_COOKIE))!;
    await page.context().clearCookies();
    await page.context().addCookies([{ ...real, value: "1" }]);

    await entry.open();
    await expect(entry.input).toBeEnabled();
    const answer = await entry.submit(OWNER_KEY);

    expect(answer.status()).toBe(429);
    await expect(entry.input).toBeDisabled();
  });

  test("a made-up cookie cannot keep the screen locked for more than 15 minutes", async ({ page }) => {
    const entry = new EntryScreen(page);
    const inAYear = Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60;
    await page.context().addCookies([
      {
        name: WAIT_COOKIE,
        value: String(inAYear),
        domain: "localhost",
        path: "/",
        expires: inAYear,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);

    await entry.open();

    await expect(entry.input).toBeDisabled();
    const line = (await entry.line())!;
    expect(line.endsIn! / 1000).toBeLessThanOrEqual(FIFTEEN_MINUTES);
    // The server itself has nothing against this address.
    expect((await enter(page.request, OWNER_KEY)).status()).toBe(200);
  });

  test("an open page unlocks by itself when the lock runs out", async ({ page }) => {
    const entry = new EntryScreen(page);
    await lockOut(page.request);
    // A lock with three seconds left when the page loads.
    await lockClockForward(page.context(), FIFTEEN_MINUTES - 3);
    await entry.open();
    await expect(entry.input).toBeDisabled();
    expect(await entry.line(), "the line under the field").not.toBeNull();

    await expect(entry.input).toBeEnabled({ timeout: 10_000 });

    await expect(entry.input).toBeFocused();
    expect(await entry.line(), "no line once unlocked").toBeNull();
    await entry.expectWordless();
    const answer = await entry.submit(OWNER_KEY);
    expect(answer.status()).toBe(200);
    await expectInsideApp(page);
  });

  test("after a lock, a wrong key is an ordinary wrong key again", async ({ page }) => {
    await lockOut(page.request);
    await rateLimitClockForward(FIFTEEN_MINUTES + 1);

    const answer = await enter(page.request, "wrong-again");

    expect(answer.status()).toBe(401);
  });

  test("wrong keys spread over more than 15 minutes do not lock", async ({ page }) => {
    for (let attempt = 1; attempt <= 4; attempt++) {
      expect((await enter(page.request, `wrong-key-${attempt}`)).status()).toBe(401);
    }
    await rateLimitClockForward(FIFTEEN_MINUTES + 1);

    const fifth = await enter(page.request, "wrong-key-5");

    expect(fifth.status()).toBe(401);
    expect((await enter(page.request, OWNER_KEY)).status()).toBe(200);
  });

  test("the limit is kept per hashed address: the address itself is never stored", async ({
    page,
    ip,
  }) => {
    await lockOut(page.request);

    const attempts = await entryAttempts();
    expect(attempts).toHaveLength(1);
    expect(attempts[0].ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect((await everythingStored()).includes(ip), "the address is readable in the database").toBe(
      false,
    );
  });
});
