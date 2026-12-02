import { goToAdmin } from "./support/app";
import { addPerson, personNamed, sessionsClockForward } from "./support/db";
import { expectEntryScreen, expectInsideApp } from "./support/entry";
import { OWNER_KEY } from "./support/env";
import { ownerApi } from "./support/admin";
import type { Page, Response } from "@playwright/test";
import { expect, setCookies, signIn, test } from "./support/fixtures";
import {
  cookieNamed,
  daysLeft,
  FRESH_COOKIE,
  FRESH_SECONDS,
  keptAfterRestart,
  sessionCookie,
  SESSION_COOKIE,
  SESSION_SECONDS,
} from "./support/session";

/*
 * PLAN.md 7.2: the cookie lasts 400 days and is renewed on visits, "so in
 * practice it never expires". A session ends only when the browser's data is
 * cleared or the admin turns the person off.
 */

const DAY = 86_400;

const isApi = (response: Response) => new URL(response.url()).pathname.startsWith("/api/");

/**
 * Opens the app and waits until it has made the request every page load
 * makes (the day's counter). Returns the page's own answer and the answers
 * to the API requests made on the way.
 */
async function loadApp(page: Page): Promise<{ document: Response; api: Response[] }> {
  const api: Response[] = [];
  const listen = (response: Response) => {
    if (isApi(response)) api.push(response);
  };
  page.on("response", listen);
  const counter = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/usage",
  );
  const document = await page.goto("/");
  await counter;
  page.off("response", listen);
  return { document: document!, api };
}

test.describe("never logged out (PLAN.md 7.2)", () => {
  test("a browser that was closed and opened again goes straight in", async ({
    page,
    openBrowser,
  }) => {
    await signIn(page.request, OWNER_KEY);
    const kept = keptAfterRestart(await page.context().cookies());
    expect(kept.map((cookie) => cookie.name)).toContain(SESSION_COOKIE);

    const reopened = await openBrowser({ cookies: kept });
    await reopened.goto("/");

    await expectInsideApp(reopened);
  });

  test("coming back after a month away still works", async ({
    page,
    openBrowser,
  }) => {
    await signIn(page.request, OWNER_KEY);
    const session = await sessionCookie(page.context());
    await sessionsClockForward(30);

    // A month later only the session cookie is left: the one-day marker is gone.
    const reopened = await openBrowser({ cookies: [session] });
    await reopened.goto("/");

    await expectInsideApp(reopened);
    // And the visit counts as activity again (the admin's "last active").
    const owner = await personNamed("owner");
    expect(Date.now() - owner.last_seen_at!.getTime()).toBeLessThan(60_000);
  });

  test("a visit without the day marker renews the cookie for a full 400 days", async ({ page }) => {
    await signIn(page.request, OWNER_KEY);
    const context = page.context();
    const before = await sessionCookie(context);

    // The cookie as it would be 300 days on: 100 days left, the marker long gone.
    await context.clearCookies({ name: FRESH_COOKIE });
    await context.addCookies([{ ...before, expires: Math.floor(Date.now() / 1000) + 100 * DAY }]);

    const { document, api } = await loadApp(page);

    // The page itself never carries the cookie (a page may be cached or shared):
    // it comes with the answer to a request the app makes while it loads.
    expect(setCookies(await document.headersArray())).toEqual([]);
    const renewing = [];
    for (const answer of api) {
      if (setCookies(await answer.headersArray()).length > 0) renewing.push(answer);
    }
    expect(renewing.length, "API answers that renew the cookie").toBeGreaterThan(0);
    const sent = setCookies(await renewing[0].headersArray()).map((cookie) =>
      cookie.replace(/=[^;]*/, "=(value)").toLowerCase().split("; "),
    );
    expect(sent).toEqual(
      expect.arrayContaining([
        expect.arrayContaining([
          `${SESSION_COOKIE}=(value)`,
          `max-age=${SESSION_SECONDS}`,
          "httponly",
          "secure",
          "samesite=lax",
          "path=/",
        ]),
        expect.arrayContaining([`${FRESH_COOKIE}=(value)`, `max-age=${FRESH_SECONDS}`, "path=/"]),
      ]),
    );

    const after = await sessionCookie(context);
    expect(after.value === before.value, "the token stays the same").toBe(true);
    expect(daysLeft(after)).toBeGreaterThan(399.9);
    const marker = await cookieNamed(context, FRESH_COOKIE);
    expect(daysLeft(marker!)).toBeGreaterThan(0.99);
    expect(daysLeft(marker!)).toBeLessThanOrEqual(1);
    await expectInsideApp(page);
  });

  test("while the day marker is there, the cookie is not sent again", async ({ page }) => {
    // Entering sets the marker, so the cookie is less than a day old.
    await signIn(page.request, OWNER_KEY);
    expect(await cookieNamed(page.context(), FRESH_COOKIE)).toBeDefined();

    const { document, api } = await loadApp(page);

    expect(api.length, "API requests while the app loads").toBeGreaterThan(0);
    for (const answer of [document, ...api]) {
      expect(setCookies(await answer.headersArray()), new URL(answer.url()).pathname).toEqual([]);
    }
    await expectInsideApp(page);
  });

  test("no page and no file ever carries a cookie, renewed or not", async ({ page }) => {
    await signIn(page.request, OWNER_KEY);
    await page.context().clearCookies({ name: FRESH_COOKIE });
    const carrying: string[] = [];
    const seen: string[] = [];
    page.on("response", (response) => {
      if (isApi(response)) return;
      seen.push(response.url());
      void response.headersArray().then((headers) => {
        if (setCookies(headers).length > 0) carrying.push(response.url());
      });
    });

    await loadApp(page);
    await goToAdmin(page);
    await expect(page.getByRole("heading", { name: "Admin", exact: true })).toBeVisible();

    expect(seen.length, "pages and files downloaded").toBeGreaterThan(3);
    expect(carrying).toEqual([]);
    // The API request made while loading did renew it.
    expect(await cookieNamed(page.context(), FRESH_COOKIE)).toBeDefined();
  });

  test("a visitor without a session is given no cookie", async ({ page }) => {
    const response = await page.goto("/");

    expect(setCookies(await response!.headersArray())).toEqual([]);
    expect(await page.context().cookies()).toEqual([]);
  });

  test("renewing the cookie does not bring an ended session back", async ({ page, request }) => {
    await addPerson({ name: "mira", key: "mira-key-for-tests" });
    await signIn(page.request, "mira-key-for-tests");
    await page.goto("/");
    await expectInsideApp(page);

    // The admin turns mira off; her browser comes back a day later.
    const admin = await ownerApi(request);
    const mira = await personNamed("mira");
    expect((await admin.change(mira.id, { active: false })).status()).toBe(200);
    await page.context().clearCookies({ name: FRESH_COOKIE });

    await page.goto("/");

    await expectEntryScreen(page);
  });
});
