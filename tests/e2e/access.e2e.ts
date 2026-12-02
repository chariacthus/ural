import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openSidebar } from "./support/app";
import { AdminPage } from "./support/admin";
import { addPerson, sessions } from "./support/db";
import { EntryScreen, expectEntryScreen, expectInsideApp, isEnterResponse } from "./support/entry";
import { BASE_URL, OWNER_KEY } from "./support/env";
import { expect, signIn, test } from "./support/fixtures";

/*
 * Who gets to see what. Signed out, every address shows the entry screen;
 * the admin page exists for the owner only (PLAN.md 8.9).
 */

const FRIEND_KEY = "friend-key-for-tests";

test.describe("signed out", () => {
  test("/admin shows the entry screen and nothing of the admin page", async ({ page }) => {
    await addPerson({ name: "quentin-quagga", key: "quentin-key-for-tests" });
    const entry = new EntryScreen(page);

    const response = await page.goto("/admin");
    await entry.ready();

    await expectEntryScreen(page);
    await expect(page.getByRole("heading")).toHaveCount(0);
    // Nothing about the people is sent along, shown or not.
    expect(await response!.text()).not.toContain("quentin-quagga");
    // The screen is as wordless as at "/", the tab included.
    await entry.expectWordless();
  });

  for (const path of ["/admin", "/settings", "/memory", "/c/00000000-0000-4000-8000-000000000000"]) {
    test(`${path} is the same wordless entry screen, and the address stays`, async ({ page }) => {
      const entry = new EntryScreen(page);
      await entry.open(path);

      await expectEntryScreen(page);
      await entry.expectWordless();
      await entry.expectLook();
      expect(new URL(page.url()).pathname).toBe(path);
    });
  }

  test("an address that does not exist shows the mark and no words: a quiet 404", async ({ page }) => {
    const response = await page.goto("/no/such/page");

    expect(response!.status()).toBe(404);
    const entry = new EntryScreen(page);
    await expect(page.getByRole("link", { name: "ural", exact: true })).toBeVisible();
    // The mark leads back to the start, and there is nothing else: no field, no text.
    expect(await entry.words()).toEqual({
      title: "ural",
      text: [],
      generated: [],
      placeholders: [],
      names: ["ural"],
      tooltips: [],
    });
    await expect(page.locator("input, button")).toHaveCount(0);

    await page.getByRole("link", { name: "ural", exact: true }).click();
    await entry.ready();
    await expect(page).toHaveURL("/");
  });
});

test.describe("signed in, but not the admin", () => {
  test.beforeEach(async ({ page }) => {
    await addPerson({ name: "friend", key: FRIEND_KEY });
    await addPerson({ name: "quentin-quagga", key: "quentin-key-for-tests" });
    await signIn(page.request, FRIEND_KEY);
  });

  test("the app has no Admin link", async ({ page }) => {
    await page.goto("/");

    await expectInsideApp(page);
    const sidebar = await openSidebar(page);
    await expect(sidebar.getByRole("link", { name: "Settings" })).toBeVisible();
    await expect(page.getByRole("link", { name: /admin/i })).toHaveCount(0);
  });

  test("/admin shows no people list and no way to make keys", async ({ page }) => {
    const admin = new AdminPage(page);

    const response = await page.goto("/admin");
    await expectInsideApp(page);

    await expect(page.getByText("That page doesn't exist.")).toBeVisible();
    await expect(admin.heading).toHaveCount(0);
    await expect(admin.rows).toHaveCount(0);
    await expect(admin.newName).toHaveCount(0);
    await expect(admin.createButton).toHaveCount(0);
    await expect(page.getByRole("switch")).toHaveCount(0);
    await expect(page.getByText("quentin-quagga")).toHaveCount(0);
    // Not shown, and not sent along unseen either.
    expect(await response!.text()).not.toContain("quentin-quagga");
    expect(await page.content()).not.toContain("quentin-quagga");
  });
});

test.describe("the tab", () => {
  test("says exactly \"ural\" on every page, for everyone", async ({ page }) => {
    await addPerson({ name: "friend", key: FRIEND_KEY });
    const titles: Record<string, string> = {};
    const visit = async (who: string, paths: string[]) => {
      for (const path of paths) {
        await page.goto(path);
        // The page is there: the entry screen, the app's top bar, or the quiet 404.
        await expect(page.locator('input[placeholder="key"], header, main a').first()).toBeVisible();
        titles[`${who} ${path}`] = await page.title();
      }
    };

    await visit("signed out", ["/", "/admin", "/no/such/page"]);
    await signIn(page.request, FRIEND_KEY);
    await visit("friend", ["/", "/admin", "/settings"]);
    await page.context().clearCookies();
    await signIn(page.request, OWNER_KEY);
    await visit("owner", ["/", "/admin"]);

    expect(Object.values(titles)).toHaveLength(8);
    expect(titles).toEqual(Object.fromEntries(Object.keys(titles).map((key) => [key, "ural"])));
  });
});

test.describe("the owner", () => {
  test("has the Admin link and the people list", async ({ page }) => {
    await addPerson({ name: "quentin-quagga", key: "quentin-key-for-tests" });
    await signIn(page.request, OWNER_KEY);
    await page.goto("/");

    const sidebar = await openSidebar(page);
    await expect(sidebar.getByRole("link", { name: "Admin", exact: true })).toBeVisible();

    const admin = new AdminPage(page);
    await admin.open();
    await expect(admin.row("quentin-quagga")).toBeVisible();
  });
});

test.describe("a page on another site", () => {
  const otherSites: Server[] = [];
  test.afterEach(() => {
    for (const site of otherSites.splice(0)) site.close();
  });

  test("cannot post a key to /api/enter: the browser names its origin and gets 403", async ({
    page,
  }) => {
    // Another site: a little web server of its own, started for this test.
    const site = createServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<!doctype html><title>elsewhere</title>");
    });
    await new Promise<void>((listening) => site.listen(0, "127.0.0.1", listening));
    otherSites.push(site);
    await page.goto(`http://127.0.0.1:${(site.address() as AddressInfo).port}/`);

    const answer = page.waitForResponse(isEnterResponse);
    await page.evaluate(
      ({ url, key }) => {
        // What a hostile page can send without asking: a "simple" request.
        void fetch(url, {
          method: "POST",
          mode: "no-cors",
          credentials: "include",
          body: JSON.stringify({ key }),
        });
      },
      { url: `${BASE_URL}/api/enter`, key: OWNER_KEY },
    );

    expect((await answer).status()).toBe(403);
    expect(await sessions()).toEqual([]);
  });
});
