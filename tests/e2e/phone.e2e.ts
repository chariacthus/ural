import { AdminPage } from "./support/admin";
import { ChatScreen, openApp, openSidebar } from "./support/app";
import { addPerson } from "./support/db";
import { EntryScreen, expectInsideApp } from "./support/entry";
import { OWNER_KEY } from "./support/env";
import { expect, lockOut, test } from "./support/fixtures";
import { horizontalOverflow, smallTouchTargets, touchTargetCount } from "./support/layout";

/*
 * Phone-sized screens (PLAN.md section 6): "44 px touch targets on phones",
 * and section 15: "Works on phone and desktop". This file runs in the phone
 * project only: 390 by 844 px, touch.
 */

test.describe("on a phone: entry screen", () => {
  test("is 390 px wide and is used by touch", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();
    expect(await page.evaluate(() => window.innerWidth)).toBe(390);

    await entry.input.tap();
    await entry.input.fill(OWNER_KEY);
    await entry.button.tap();

    await expectInsideApp(page);
  });

  test("the field and the arrow are at least 44 by 44 px, and nothing sticks out sideways", async ({
    page,
  }) => {
    const entry = new EntryScreen(page);
    await entry.open();

    expect(await touchTargetCount(page)).toBe(2);
    expect(await smallTouchTargets(page)).toEqual([]);
    expect(await horizontalOverflow(page)).toEqual([]);
  });

  test("the same holds while locked", async ({ page }) => {
    const entry = new EntryScreen(page);
    await lockOut(page.request);
    await entry.open();
    await expect(entry.input).toBeDisabled();

    expect(await smallTouchTargets(page)).toEqual([]);
    expect(await horizontalOverflow(page)).toEqual([]);
  });
});

test.describe("on a phone: admin page", () => {
  // The longest name there can be, without a space to break at.
  const LONG_NAME = "wolfeschlegelsteinhausenbergerdorff".padEnd(60, "x");

  test.beforeEach(async () => {
    await addPerson({ name: "mira", key: "mira-key-for-tests" });
    await addPerson({ name: LONG_NAME, key: "long-key-for-tests", active: false });
  });

  test("every control is at least 44 by 44 px, and nothing sticks out sideways", async ({ page }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();
    await expect(admin.rows).toHaveCount(3);

    // Top bar links, the name field, Create, and Rename and a switch per person.
    expect(await touchTargetCount(page)).toBeGreaterThanOrEqual(9);
    expect(await smallTouchTargets(page)).toEqual([]);
    expect(await horizontalOverflow(page)).toEqual([]);
  });

  test("the same holds while a new key is shown", async ({ page }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();
    await admin.newName.fill("nilo");
    await admin.createButton.tap();
    await expect(admin.newKey).toBeVisible();

    await expect(admin.newKey.getByRole("button")).toHaveCount(2);
    expect(await smallTouchTargets(page)).toEqual([]);
    expect(await horizontalOverflow(page)).toEqual([]);
  });

  test("the same holds while a person is being renamed", async ({ page }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();
    await admin.row(LONG_NAME).getByRole("button", { name: /rename/i }).tap();
    await expect(page.getByRole("textbox", { name: /new name/i })).toBeVisible();

    expect(await smallTouchTargets(page)).toEqual([]);
    expect(await horizontalOverflow(page)).toEqual([]);
  });

  test("a person is turned off with a tap", async ({ page }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();

    await admin.switchOf("mira").tap();

    await expect(admin.switchOf("mira")).not.toBeChecked();
  });
});

test.describe("on a phone: the chat and the pages around it", () => {
  test("a new chat: every control is at least 44 by 44 px, and nothing sticks out sideways", async ({ page }) => {
    await openApp(page);
    await expect(new ChatScreen(page).box).toBeVisible();

    expect(await touchTargetCount(page)).toBeGreaterThanOrEqual(8);
    expect(await smallTouchTargets(page)).toEqual([]);
    expect(await horizontalOverflow(page)).toEqual([]);
  });

  test("a long answer with a table and code stays inside the screen", async ({ page }) => {
    await openApp(page);
    await new ChatScreen(page).askAndRead("[[long]] tell me everything");

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(await smallTouchTargets(page)).toEqual([]);
  });

  test("an attached file's chip and the message it belongs to stay inside the screen", async ({ page }) => {
    await openApp(page);
    await page.locator('input[type="file"]').setInputFiles({
      name: `${"a-very-long-file-name-".repeat(6)}.md`,
      mimeType: "text/markdown",
      buffer: Buffer.from("# Notes\n\nSome text.\n"),
    });
    await expect(page.getByRole("list", { name: "Attached files" })).toBeVisible();

    expect(await smallTouchTargets(page)).toEqual([]);
    expect(await horizontalOverflow(page)).toEqual([]);
  });

  test("the menu: every control is at least 44 by 44 px", async ({ page }) => {
    await openApp(page);
    await new ChatScreen(page).askAndRead("a chat for the list");
    await openSidebar(page);

    expect(await smallTouchTargets(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });

  for (const [name, path] of [
    ["settings", "/settings"],
    ["memory", "/memory"],
    ["about and privacy", "/settings/about"],
  ] as const) {
    test(`${name}: every control is at least 44 by 44 px, and nothing sticks out sideways`, async ({ page }) => {
      await openApp(page, path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

      expect(await smallTouchTargets(page)).toEqual([]);
      expect(await horizontalOverflow(page)).toEqual([]);
    });
  }
});
