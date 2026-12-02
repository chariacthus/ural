import { everythingStored, sessions, tokenHash } from "./support/db";
import { EntryScreen, expectInsideApp } from "./support/entry";
import { OWNER_KEY } from "./support/env";
import { expect, setCookies, signIn, test } from "./support/fixtures";
import {
  daysLeft,
  sessionCookie,
  SESSION_COOKIE,
  SESSION_SECONDS,
  TOKEN_SHAPE,
} from "./support/session";

/*
 * PLAN.md 7.1, right key: "create a session and set the cookie, then ... go
 * straight to the app", and 7.2 for what the cookie must be.
 */

test.describe("right key (PLAN.md 7.1, 7.2)", () => {
  test("enters the app", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();

    const answer = await entry.submit(OWNER_KEY);

    expect(answer.status()).toBe(200);
    await expectInsideApp(page);
    await expect(page).toHaveURL("/");
  });

  test("enters with the arrow as well as with Enter", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();

    await entry.input.fill(OWNER_KEY);
    await entry.button.click();

    await expectInsideApp(page);
  });

  test("opens the page that was asked for", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open("/admin");

    await entry.submit(OWNER_KEY);

    await expect(page.getByRole("heading", { name: "Admin", exact: true })).toBeVisible();
    await expect(page).toHaveURL("/admin");
  });

  test("sets ural_session: HttpOnly, Secure, SameSite=Lax, Path=/, for 400 days", async ({
    page,
  }) => {
    const entry = new EntryScreen(page);
    await entry.open();
    const answer = await entry.submit(OWNER_KEY);

    // As the server sent it. The token is cut out so it can never be printed.
    const header = setCookies(await answer.headersArray())
      .find((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`))
      ?.replace(/=[^;]*/, "=(token)");
    const attributes = header?.split("; ").map((attribute) => attribute.toLowerCase());
    expect(attributes).toEqual(
      expect.arrayContaining([
        `${SESSION_COOKIE}=(token)`,
        "httponly",
        "secure",
        "samesite=lax",
        "path=/",
        `max-age=${SESSION_SECONDS}`,
      ]),
    );

    // As the browser keeps it.
    const cookie = await sessionCookie(page.context());
    expect({ ...cookie, value: "(token)" }).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      path: "/",
    });
    expect(daysLeft(cookie)).toBeGreaterThan(399.9);
    expect(daysLeft(cookie)).toBeLessThanOrEqual(400);
  });

  test("the cookie holds a random 32-byte token and scripts cannot read it", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();
    await entry.submit(OWNER_KEY);
    await expectInsideApp(page);

    const cookie = await sessionCookie(page.context());
    // 32 bytes in base64url are 43 characters.
    expect(TOKEN_SHAPE.test(cookie.value), "the token is 43 base64url characters").toBe(true);
    const visibleToScripts = await page.evaluate(() => document.cookie);
    expect(visibleToScripts.includes(SESSION_COOKIE), "scripts can read the cookie").toBe(false);
  });

  test("the database holds only the SHA-256 of the token", async ({ page }) => {
    await signIn(page.request, OWNER_KEY);
    const { value: token } = await sessionCookie(page.context());

    const stored = await sessions();
    expect(stored).toHaveLength(1);
    expect(stored[0].token_hash === tokenHash(token), "token_hash is the SHA-256").toBe(true);
    expect(stored[0].revoked_at).toBeNull();
    expect((await everythingStored()).includes(token), "the token is readable in the database").toBe(
      false,
    );
  });

  test("every entry gets a token of its own", async ({ page, openBrowser }) => {
    const other = await openBrowser();
    await signIn(page.request, OWNER_KEY);
    await signIn(other.request, OWNER_KEY);

    const first = await sessionCookie(page.context());
    const second = await sessionCookie(other.context());

    expect(first.value === second.value, "two entries share a token").toBe(false);
    expect(await sessions()).toHaveLength(2);
  });
});
