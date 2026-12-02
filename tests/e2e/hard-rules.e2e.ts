import type { Page } from "@playwright/test";
import { goToAdmin } from "./support/app";
import { AdminPage } from "./support/admin";
import { EntryScreen } from "./support/entry";
import { BASE_URL, OWNER_KEY, SERVER_ENV, SESSION_PEPPER } from "./support/env";
import { expect, test } from "./support/fixtures";
import { everythingSaid } from "./support/words";

/*
 * PLAN.md section 2, the rules that hold everywhere, checked on the two
 * screens this milestone has: the entry screen and the admin page.
 */

/** Visits the entry screen, enters as the owner and opens the admin page. */
async function visitEverything(page: Page): Promise<void> {
  const entry = new EntryScreen(page);
  await entry.open();
  await entry.submit(OWNER_KEY);
  // The admin page fetches its list once it is on screen: then everything has been asked for.
  const listFetched = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/admin/people",
  );
  await goToAdmin(page);
  await expect(new AdminPage(page).rows.first()).toBeVisible();
  await listFetched;
}

test.describe("hard rules (PLAN.md section 2)", () => {
  test("rule 1: the name is \"ural\", never capitalised, in the tab and on the screens", async ({
    page,
  }) => {
    await new EntryScreen(page).open();
    const atTheDoor = await everythingSaid(page);
    await visitEverything(page);
    const inside = await everythingSaid(page);

    for (const said of [atTheDoor, inside]) {
      expect(said).toContain("ural");
      expect(said.replace(/ural/g, "")).not.toMatch(/ural/i);
    }
  });

  test("rule 3: dark only, also when the system asks for a light theme", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    const admin = new AdminPage(page);
    await admin.openAsOwner();

    // Background #0F0F0F and text #F1F1F1 (PLAN.md section 6).
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(15, 15, 15)");
    await expect(page.locator("body")).toHaveCSS("color", "rgb(241, 241, 241)");
  });

  test("rule 4: nothing the browser is sent contains a server secret", async ({ page }) => {
    const secrets = [
      OWNER_KEY,
      SESSION_PEPPER,
      SERVER_ENV.OPENROUTER_API_KEY,
      SERVER_ENV.TAVILY_API_KEY,
      SERVER_ENV.DATABASE_URL,
    ];
    const received: Promise<string>[] = [];
    page.on("response", (response) => {
      // Redirects and aborted downloads have no body to read.
      received.push(response.text().catch(() => ""));
    });

    await visitEverything(page);

    const everything = (await Promise.all(received)).join("\n");
    expect(everything.length, "something was downloaded").toBeGreaterThan(10_000);
    for (const secret of secrets) {
      expect(everything.includes(secret), "a server secret reached the browser").toBe(false);
    }
  });

  test("rule 8: the browser talks to this site only", async ({ page }) => {
    const elsewhere: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (!url.startsWith(`${BASE_URL}/`) && !url.startsWith("data:")) elsewhere.push(url);
    });

    await visitEverything(page);

    expect(elsewhere).toEqual([]);
  });
});
