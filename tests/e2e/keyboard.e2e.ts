import type { ElementHandle, Locator, Page } from "@playwright/test";
import { AdminPage, KEY_SHAPE } from "./support/admin";
import { EntryScreen, expectInsideApp } from "./support/entry";
import { OWNER_KEY } from "./support/env";
import { expect, test } from "./support/fixtures";
import { picture } from "./support/pixels";

/*
 * PLAN.md section 6: "Every interactive element is a real button or link,
 * keyboard reachable, with visible focus." No mouse and no touch in here.
 */

/** Presses a key until `target` has the focus. */
async function tabTo(page: Page, target: Locator, key = "Tab"): Promise<void> {
  for (let presses = 0; presses < 40; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  throw new Error(`The keyboard never reached ${target}`);
}

type TabStop = { name: string; focusShows: boolean };

/**
 * Walks the whole page with Tab, wherever the focus happens to start. For
 * every stop: what it is, and whether having the focus changes how it looks.
 */
async function walkWithTab(page: Page): Promise<TabStop[]> {
  const stops: { name: string; element: ElementHandle<Element>; focused: Buffer }[] = [];

  for (let presses = 0; presses < 60; presses++) {
    await page.keyboard.press("Tab");
    const active = (await page.evaluateHandle(() => document.activeElement)).asElement();
    const state = await page.evaluate(
      ([element, seen]) => {
        // Past the last control the focus leaves the page, then starts over.
        if (!element || element === document.body) return "outside";
        return (seen as Element[]).includes(element as Element) ? "seen" : "new";
      },
      [active, stops.map((stop) => stop.element)] as const,
    );
    if (state === "seen") break;
    if (state === "outside" || !active) continue;

    const name = await active.evaluate(
      (element) =>
        element.getAttribute("aria-label") ||
        (element as HTMLElement).innerText.trim() ||
        element.getAttribute("placeholder") ||
        element.tagName,
    );
    stops.push({ name, element: active, focused: await picture(page, active) });
  }

  // The same pictures with nothing focused, to compare.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const result: TabStop[] = [];
  for (const { name, element, focused } of stops) {
    result.push({ name, focusShows: !focused.equals(await picture(page, element)) });
  }
  return result;
}

/** How many controls on the page can be used right now. */
function usableControls(page: Page): Promise<number> {
  return page
    .locator("a[href], button:enabled, input:enabled, [role=switch]:not(button)")
    .filter({ visible: true })
    .count();
}

test.describe("entry screen with the keyboard alone (PLAN.md 6, 7.1)", () => {
  test("a wrong key, then the right one, then in: no pointer needed", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();

    // The field has the focus by itself.
    await expect(entry.input).toBeFocused();
    await page.keyboard.type("not-the-key");
    await page.keyboard.press("Enter");

    // After the refusal the focus is back in the (emptied) field.
    await expect(entry.button).toBeEnabled();
    await expect(entry.input).toBeFocused();
    await expect(entry.input).toHaveValue("");
    await page.keyboard.type(OWNER_KEY);

    // Tab reaches the arrow, and the arrow is a real button.
    await page.keyboard.press("Tab");
    await expect(entry.button).toBeFocused();
    await page.keyboard.press("Enter");

    await expectInsideApp(page);
  });

  test("the arrow also answers to Space", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();
    await page.keyboard.type(OWNER_KEY);
    await page.keyboard.press("Tab");

    await page.keyboard.press("Space");

    await expectInsideApp(page);
  });

  test("the focus is visible on the field and on the arrow", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();
    await expect(entry.input).toBeFocused();

    const withFieldFocused = await picture(page, entry.field);
    await page.keyboard.press("Tab");
    await expect(entry.button).toBeFocused();
    const withArrowFocused = await picture(page, entry.field);
    await entry.button.blur();
    const withNothingFocused = await picture(page, entry.field);

    expect(withFieldFocused.equals(withNothingFocused), "the focused field looks unfocused").toBe(
      false,
    );
    expect(withArrowFocused.equals(withNothingFocused), "the focused arrow looks unfocused").toBe(
      false,
    );
    expect(withArrowFocused.equals(withFieldFocused), "field and arrow focus look the same").toBe(
      false,
    );
  });

  test("Tab stops at the field and the arrow, and nowhere else", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();

    const stops = await walkWithTab(page);

    expect(stops.map((stop) => stop.name).sort()).toEqual(["enter", "key"]);
  });
});

test.describe("admin page with the keyboard alone (PLAN.md 6, 8.9)", () => {
  test("Tab reaches every control, and each one shows that it has the focus", async ({ page }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();
    await admin.create("mira");

    // The top bar and the navigation, then on the page itself: the name
    // field, the two buttons next to the new key, and "rename" for both
    // people plus mira's switch.
    const usable = await usableControls(page);
    expect(usable).toBeGreaterThanOrEqual(8);

    const stops = await walkWithTab(page);

    expect(stops, "every usable control is a Tab stop").toHaveLength(usable);
    expect(stops.filter((stop) => !stop.focusShows)).toEqual([]);
  });

  test("the owner can create, turn off and rename without a pointer", async ({ page }) => {
    const admin = new AdminPage(page);
    await admin.openAsOwner();

    // Create: type a name, Enter.
    await tabTo(page, admin.newName);
    await page.keyboard.type("mira");
    await page.keyboard.press("Enter");
    await expect(admin.newKey).toBeVisible();
    expect(KEY_SHAPE.test(await admin.shownKey()), "a key is shown").toBe(true);

    // Put the key away.
    await tabTo(page, admin.newKey.getByRole("button", { name: /done/i }));
    await page.keyboard.press("Enter");
    await expect(admin.newKey).toHaveCount(0);

    // Turn mira off: the switch answers to Space.
    await tabTo(page, admin.switchOf("mira"));
    await page.keyboard.press("Space");
    await expect(admin.switchOf("mira")).not.toBeChecked();

    // Rename: Enter opens the field with the focus in it, Enter saves.
    await tabTo(page, admin.row("mira").getByRole("button", { name: /rename/i }), "Shift+Tab");
    await page.keyboard.press("Enter");
    const newName = page.getByRole("textbox", { name: /new name/i });
    await expect(newName).toBeFocused();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("mira k");
    await page.keyboard.press("Enter");
    await expect(admin.row("mira k")).toBeVisible();
    await expect(admin.switchOf("mira k")).not.toBeChecked();
  });
});
