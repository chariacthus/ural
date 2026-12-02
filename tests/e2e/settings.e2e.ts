import { ChatScreen, openApp, openSidebar, storedChats, storedMemories, storedMessages } from "./support/app";
import { people } from "./support/db";
import { expect, test } from "./support/fixtures";

/* Settings (PLAN.md section 8.7): replay intro, delete all my chats and memory. */

test.describe("settings (PLAN.md 8.7)", () => {
  test("there is no sound switch: the intro is silent", async ({ page }) => {
    await openApp(page, "/settings");
    await expect(page.getByRole("button", { name: "Replay intro" })).toBeVisible();

    await expect(page.getByRole("switch")).toHaveCount(0);
    await expect(page.getByText(/sound/i)).toHaveCount(0);
  });

  test("Replay intro plays the intro again, and Escape ends it", async ({ page }) => {
    await openApp(page, "/settings");

    await page.getByRole("button", { name: "Replay intro" }).click();
    await expect(page.locator("[data-ural-intro]")).toHaveCount(1);
    await page.waitForTimeout(1000);
    await page.keyboard.press("Escape");

    await expect(page.locator("[data-ural-intro]")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Replay intro" })).toBeEnabled();
  });

  test("deleting everything asks first, and Cancel deletes nothing", async ({ page }) => {
    await openApp(page);
    await new ChatScreen(page).askAndRead("[[memory:keeps bees]] a chat to keep");
    await page.goto("/settings");

    await page.getByRole("button", { name: "Delete…" }).click();
    await expect(page.getByRole("alertdialog")).toContainText("This cannot be undone");
    await page.getByRole("button", { name: "Cancel" }).click();

    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    expect(await storedChats()).toHaveLength(1);
    expect(await storedMemories()).toEqual(["keeps bees"]);
  });

  test("deleting everything removes every chat, message and memory, and nothing else", async ({ page }) => {
    await openApp(page);
    const chat = new ChatScreen(page);
    await chat.askAndRead("[[memory:keeps bees]] first chat");
    await page.goto("/");
    await chat.askAndRead("second chat");
    await page.goto("/settings");

    await page.getByRole("button", { name: "Delete…" }).click();
    await page.getByRole("button", { name: "Yes, delete everything" }).click();
    await expect(page.getByText("Done. Your chats and memory are deleted.")).toBeVisible();

    expect(await storedChats()).toEqual([]);
    expect(await storedMessages()).toEqual([]);
    expect(await storedMemories()).toEqual([]);
    // The person is still there, still signed in, and sees an empty list.
    expect((await people()).map((person) => person.name)).toEqual(["owner"]);
    const sidebar = await openSidebar(page);
    await expect(sidebar.getByText("No chats yet.")).toBeVisible();
  });
});
