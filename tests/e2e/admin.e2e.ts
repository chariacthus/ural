import { goToAdmin } from "./support/app";
import { AdminApi, AdminPage, KEY_SHAPE, ownerApi } from "./support/admin";
import { addPerson, db, everythingStored, keyHash, people, personNamed, sessions } from "./support/db";
import { EntryScreen, expectEntryScreen, expectInsideApp } from "./support/entry";
import { OWNER_KEY } from "./support/env";
import { enter, expect, fromAddress, signIn, test } from "./support/fixtures";
import { everythingSaid } from "./support/words";

/*
 * PLAN.md 8.9, the admin page: list people, create a key that is shown once,
 * rename, turn off (which logs the person out everywhere) and turn on.
 */

test.describe("admin page (PLAN.md 8.9)", () => {
  test("the owner reaches it from the app", async ({ page }) => {
    await signIn(page.request, OWNER_KEY);
    await page.goto("/");

    await goToAdmin(page);

    await expect(page.getByRole("heading", { name: "Admin", exact: true })).toBeVisible();
    await expect(page).toHaveURL("/admin");
  });

  test("lists everyone with name, created, last active and on or off", async ({ page }) => {
    await addPerson({ name: "ada", key: "ada-key-for-tests" });
    await addPerson({ name: "bo", key: "bo-key-for-tests", active: false });
    await db().query(
      "update people set last_seen_at = now() - interval '3 days' where name = 'bo'",
    );
    const admin = new AdminPage(page);
    await admin.openAsOwner();

    await expect(admin.rows).toHaveCount(3);

    // ada has a key but never came in.
    const ada = await personNamed("ada");
    await expect(admin.row("ada")).toContainText(/created/i);
    await expect(admin.row("ada").locator("time")).toHaveAttribute(
      "datetime",
      ada.created_at.toISOString(),
    );
    await expect(admin.row("ada")).toContainText(/last active\s+never/i);
    await expect(admin.switchOf("ada")).toBeChecked();

    // bo was last here three days ago and has been turned off.
    const bo = await personNamed("bo");
    await expect(admin.row("bo").locator("time").last()).toHaveAttribute(
      "datetime",
      bo.last_seen_at!.toISOString(),
    );
    await expect(admin.switchOf("bo")).not.toBeChecked();

    // The owner is in the list too, and was active just now.
    await expect(admin.row("owner").locator("time")).toHaveCount(2);
  });

  test("creating a person shows their key once, with a button that copies it", async ({ page }) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const admin = new AdminPage(page);
    await admin.openAsOwner();

    const key = await admin.create("mira");

    expect(KEY_SHAPE.test(key), "the key is 7 groups of 4 base32 characters").toBe(true);
    await expect(admin.row("mira")).toBeVisible();
    await expect(admin.switchOf("mira")).toBeChecked();

    await admin.newKey.getByRole("button", { name: /copy/i }).click();
    await expect
      .poll(async () => (await page.evaluate(() => navigator.clipboard.readText())) === key, {
        message: "the clipboard holds the key",
      })
      .toBe(true);
  });

  test("the key is gone after Done, and stays gone", async ({ page }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();
    const key = await admin.create("mira");

    await admin.newKey.getByRole("button", { name: /done/i }).click();

    await expect(admin.newKey).toHaveCount(0);
    expect((await page.content()).includes(key), "the key is still in the page").toBe(false);

    await page.reload();
    await expect(admin.row("mira")).toBeVisible();
    expect((await page.content()).includes(key), "the key came back after a reload").toBe(false);
  });

  test("the key is gone after a reload even without Done", async ({ page }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();
    const key = await admin.create("mira");

    await page.reload();

    await expect(admin.row("mira")).toBeVisible();
    await expect(admin.newKey).toHaveCount(0);
    expect((await page.content()).includes(key), "the key came back after a reload").toBe(false);
  });

  test("the key is gone once the admin leaves the page, without any reload", async ({ page }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();
    const key = await admin.create("mira");

    // Away and back inside the app: no page load, the app only swaps what it shows.
    await page.getByRole("link", { name: "ural, new chat" }).click();
    await expect(admin.heading).toHaveCount(0);
    // The app may keep the page it left in the background, but not the key on it.
    await expect
      .poll(async () => (await page.content()).includes(key), { message: "the key is still in the page" })
      .toBe(false);
    await goToAdmin(page);

    await expect(admin.row("mira")).toBeVisible();
    await expect(admin.newKey).toHaveCount(0);
    expect((await page.content()).includes(key), "the key came back").toBe(false);

    await page.goBack();
    await page.goForward();
    await expect(admin.row("mira")).toBeVisible();
    await expect(admin.newKey).toHaveCount(0);
  });

  test("coming back to the page shows the list as it is now", async ({ page }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();
    await expect(admin.rows).toHaveCount(1);

    // While the admin is elsewhere in the app, someone is added and someone enters.
    await page.getByRole("link", { name: "ural, new chat" }).click();
    await expect(admin.heading).toHaveCount(0);
    await addPerson({ name: "nilo", key: "nilo-key-for-tests" });
    await goToAdmin(page);

    await expect(admin.row("nilo")).toBeVisible();
    await expect(admin.rows).toHaveCount(2);
  });

  test("a change that fails says so next to that person, and changes nothing", async ({ page }) => {
    await addPerson({ name: "ada", key: "ada-key-for-tests" });
    await addPerson({ name: "mira", key: "mira-key-for-tests" });
    const admin = new AdminPage(page);
    await admin.openAsOwner();
    // The page's own messages. (Next.js keeps an announcer with the same role outside it.)
    const alerts = page.getByRole("main").getByRole("alert");
    await page.route("**/api/admin/people/*", (route) => route.fulfill({ status: 500 }));

    await admin.switchOf("mira").click();

    await expect(admin.row("mira").getByRole("alert")).toBeVisible();
    await expect(alerts).toHaveCount(1);
    await expect(admin.switchOf("mira")).toBeChecked();
    await expect(admin.switchOf("mira")).toBeEnabled();
    expect((await personNamed("mira")).active).toBe(true);

    // Once it works again the message goes away.
    await page.unroute("**/api/admin/people/*");
    await admin.switchOf("mira").click();
    await expect(admin.switchOf("mira")).not.toBeChecked();
    await expect(alerts).toHaveCount(0);
  });

  test("a rename that fails keeps the field open with what was typed, and says so in that row", async ({
    page,
  }) => {
    await addPerson({ name: "ada", key: "ada-key-for-tests" });
    await addPerson({ name: "mira", key: "mira-key-for-tests" });
    const admin = new AdminPage(page);
    await admin.openAsOwner();
    // The page's own messages. (Next.js keeps an announcer with the same role outside it.)
    const alerts = page.getByRole("main").getByRole("alert");
    await page.route("**/api/admin/people/*", (route) => route.abort("connectionfailed"));

    await admin.row("mira").getByRole("button", { name: /rename/i }).click();
    const newName = page.getByRole("textbox", { name: /new name/i });
    await newName.fill("mira k");
    await page.getByRole("button", { name: /save/i }).click();

    await expect(alerts).toHaveCount(1);
    await expect(newName).toHaveValue("mira k");
    // The message sits in the same row as the field, not at the top and not with ada.
    await expect(admin.rows.filter({ has: newName }).getByRole("alert")).toBeVisible();
    await expect(admin.row("ada").getByRole("alert")).toHaveCount(0);
    expect((await personNamed("mira")).name).toBe("mira");
  });

  test("a key that could not be created says so under the form, not in the list", async ({ page }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();
    // The page's own messages. (Next.js keeps an announcer with the same role outside it.)
    const alerts = page.getByRole("main").getByRole("alert");
    await page.route("**/api/admin/people", (route) =>
      route.request().method() === "POST" ? route.fulfill({ status: 500 }) : route.continue(),
    );

    await admin.newName.fill("mira");
    await admin.createButton.click();

    await expect(alerts).toHaveCount(1);
    await expect(admin.rows.getByRole("alert")).toHaveCount(0);
    await expect(admin.newKey).toHaveCount(0);
    await expect(admin.newName).toHaveValue("mira");
    await expect(admin.rows).toHaveCount(1);
  });

  test("a name the server would refuse is not turned into a person", async ({ page }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();

    // Only invisible characters: nothing a reader could see.
    await admin.newName.fill("\u200b\u200b");
    if (await admin.createButton.isEnabled()) await admin.createButton.click();

    await expect(admin.newKey).toHaveCount(0);
    await expect(admin.rows).toHaveCount(1);
    expect((await people()).map((person) => person.name)).toEqual(["owner"]);
  });

  test("only the hash of a new key is stored", async ({ page }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();
    const key = await admin.create("mira");

    const mira = await personNamed("mira");
    expect(mira.key_hash === keyHash(key), "key_hash is the HMAC of the key").toBe(true);
    expect((await everythingStored()).includes(key), "the key is readable in the database").toBe(
      false,
    );
  });

  test("the new key works", async ({ page, openBrowser }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();
    const key = await admin.create("mira");

    const mira = await openBrowser();
    const entry = new EntryScreen(mira);
    await entry.open();
    const answer = await entry.submit(key);

    expect(answer.status()).toBe(200);
    await expectInsideApp(mira);
    // She is in as herself, not as the admin.
    await expect(mira.getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);

    // And the admin sees that she has been here.
    await page.reload();
    await expect(admin.row("mira")).not.toContainText(/never/i);
  });

  test("the new key also works typed in capitals without the dashes", async ({
    page,
    openBrowser,
  }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();
    const key = await admin.create("mira");

    const mira = await openBrowser();
    const entry = new EntryScreen(mira);
    await entry.open();
    const answer = await entry.submit(key.toUpperCase().replace(/-/g, ""));

    expect(answer.status()).toBe(200);
    await expectInsideApp(mira);
  });

  test("a person can be renamed, and keeps their key", async ({ page, request }) => {
    await addPerson({ name: "mira", key: "mira-key-for-tests" });
    const admin = new AdminPage(page);
    await admin.openAsOwner();

    await admin.row("mira").getByRole("button", { name: /rename/i }).click();
    await page.getByRole("textbox", { name: /new name/i }).fill("mira k");
    await page.getByRole("button", { name: /save/i }).click();

    await expect(admin.row("mira k")).toBeVisible();
    await expect(admin.row("mira")).toHaveCount(0);

    await page.reload();
    await expect(admin.row("mira k")).toBeVisible();
    expect((await enter(request, "mira-key-for-tests")).status()).toBe(200);
  });

  test("turning a person off logs them out everywhere at once, and refuses their key", async ({
    page,
    openBrowser,
  }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();
    const key = await admin.create("mira");

    // mira is in on two devices.
    const phone = await openBrowser();
    const laptop = await openBrowser();
    for (const device of [phone, laptop]) {
      await signIn(device.request, key);
      await device.goto("/");
      await expectInsideApp(device);
    }

    await admin.switchOf("mira").click();
    await expect(admin.switchOf("mira")).not.toBeChecked();

    // The next navigation on each device lands on the entry screen.
    await phone.reload();
    await expectEntryScreen(phone);
    await laptop.goto("/");
    await expectEntryScreen(laptop);
    const mira = await personNamed("mira");
    const hers = (await sessions()).filter((session) => session.person_id === mira.id);
    expect(hers).toHaveLength(2);
    expect(hers.every((session) => session.revoked_at !== null), "all her sessions ended").toBe(
      true,
    );

    // Her key is now a wrong key like any other.
    const entry = new EntryScreen(phone);
    await entry.ready();
    const answer = await entry.submit(key);
    expect(answer.status()).toBe(401);
    expect((await answer.body()).length).toBe(0);
    await expectEntryScreen(phone);

    // The admin is not affected, and the list still says "off" after a reload.
    await page.reload();
    await expect(admin.switchOf("mira")).not.toBeChecked();
  });

  test("turning a person back on makes the key work again, but old sessions stay dead", async ({
    page,
    openBrowser,
    request,
  }) => {
    const api = await ownerApi(request);
    const { person, key } = await api.person("mira");
    const oldDevice = await openBrowser();
    await signIn(oldDevice.request, key);
    expect((await api.change(person.id, { active: false })).status()).toBe(200);

    const admin = new AdminPage(page);
    await admin.openAsOwner();
    await expect(admin.switchOf("mira")).not.toBeChecked();
    await admin.switchOf("mira").click();
    await expect(admin.switchOf("mira")).toBeChecked();

    // The session from before stays ended...
    await oldDevice.goto("/");
    await expectEntryScreen(oldDevice);

    // ...but the key opens the door again.
    const entry = new EntryScreen(oldDevice);
    await entry.ready();
    const answer = await entry.submit(key);
    expect(answer.status()).toBe(200);
    await expectInsideApp(oldDevice);
  });

  test("the owner cannot be turned off: no switch, and the API answers 409", async ({ page }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();

    await expect(admin.row("owner")).toBeVisible();
    await expect(admin.switchOf("owner")).toHaveCount(0);

    const owner = await personNamed("owner");
    const answer = await new AdminApi(page.request).change(owner.id, { active: false });

    expect(answer.status()).toBe(409);
    expect((await answer.body()).length).toBe(0);
    expect((await personNamed("owner")).active).toBe(true);
    await page.reload();
    await expect(admin.heading).toBeVisible();
  });

  test("its controls are sized for what points at them, not for the width of the screen", async ({
    page,
    browser,
    ip,
    isMobile,
  }) => {
    test.skip(isMobile, "the phone project measures touch targets in phone.e2e.ts");
    await addPerson({ name: "mira", key: "mira-key-for-tests" });
    /** The heights of the controls on the admin page itself, in px. */
    const heights = (admin: AdminPage) =>
      admin.page
        .getByRole("main")
        .locator("button, input")
        .evaluateAll((controls) => controls.map((control) => control.getBoundingClientRect().height));

    // A mouse: compact, also in a window as narrow as a phone.
    await page.setViewportSize({ width: 390, height: 844 });
    const withMouse = new AdminPage(page);
    await withMouse.openAsOwner();
    await withMouse.row("mira").getByRole("button", { name: /rename/i }).click();
    expect(Math.min(...(await heights(withMouse)))).toBeLessThan(44);

    // A finger: 44 px, also on a screen as wide as a laptop's.
    const tablet = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      hasTouch: true,
      isMobile: true,
      extraHTTPHeaders: fromAddress(ip),
    });
    const withFinger = new AdminPage(await tablet.newPage());
    await withFinger.openAsOwner();
    await withFinger.row("mira").getByRole("button", { name: /rename/i }).tap();
    await expect(withFinger.page.getByRole("textbox", { name: /new name/i })).toBeVisible();
    const fingerSized = await heights(withFinger);
    expect(fingerSized.length).toBeGreaterThanOrEqual(6);
    expect(Math.min(...fingerSized)).toBeGreaterThanOrEqual(43.5);
    await tablet.close();
  });

  test("says \"ural\" only in lowercase", async ({ page }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();

    const said = await everythingSaid(page);
    expect(said).toContain("ural");
    expect(said.replace(/ural/g, "")).not.toMatch(/ural/i);
  });

  // Not built yet: PLAN.md 8.9 also asks the admin page to "show today's
  // OpenRouter counter and this month's Tavily searches". The counter comes
  // with milestone 2 (8.7) and web search with milestone 3 (8.3).
  test.fixme("shows today's OpenRouter counter and this month's Tavily searches", async ({
    page,
  }) => {
    await db().query(
      `insert into usage (day, tavily_searches)
       values (date_trunc('month', current_date)::date, 3),
              (date_trunc('month', current_date)::date + 1, 4)`,
    );
    const admin = new AdminPage(page);
    await admin.openAsOwner();

    await expect(page.getByRole("main")).toContainText(/7\s*(\/\s*1[,.]?000|search)/i);
    await expect(page.getByRole("main")).toContainText(/\d+\s*\/\s*\d+/);
  });
});
