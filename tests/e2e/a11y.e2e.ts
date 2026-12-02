import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { ChatScreen, openApp } from "./support/app";
import { EntryScreen } from "./support/entry";
import { expect, lockOut, test } from "./support/fixtures";

/*
 * Accessibility (PLAN.md section 6: keyboard, focus, contrast), checked by
 * axe against WCAG 2.1 A and AA on every screen. A machine finds perhaps
 * half of what a person would; keyboard.e2e.ts covers the keyboard.
 */

type Finding = { rule: string; impact: string; where: string[]; help: string };

/**
 * The entry screen shows the logo and a field and no words (hard rule 2), so
 * it has no heading on purpose. That is a recommendation, not a WCAG rule.
 */
const WORDLESS = ["page-has-heading-one"];

async function findings(page: Page, skip: string[] = []): Promise<Finding[]> {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .disableRules(skip)
    .analyze();
  return result.violations.map((violation) => ({
    rule: violation.id,
    impact: violation.impact ?? "unknown",
    where: violation.nodes.map((node) => node.target.join(" ")).slice(0, 5),
    help: violation.help,
  }));
}

async function expectAccessible(page: Page, skip: string[] = []): Promise<void> {
  expect(await findings(page, skip)).toEqual([]);
}

test.describe("accessibility (PLAN.md 6)", () => {
  test("the entry screen", async ({ page }) => {
    await new EntryScreen(page).open();
    await expectAccessible(page, WORDLESS);
  });

  test("the entry screen while locked", async ({ page }) => {
    await lockOut(page.request);
    const entry = new EntryScreen(page);
    // open() waits until the screen is really shown, not only on its way in.
    await entry.open();
    await expect(entry.input).toBeDisabled();
    await expectAccessible(page, WORDLESS);
  });

  test("a new chat", async ({ page }) => {
    await openApp(page);
    await expect(new ChatScreen(page).box).toBeVisible();
    await expectAccessible(page);
  });

  test("a chat with a question, an answer, sources and an attached file", async ({ page }) => {
    await openApp(page);
    const chat = new ChatScreen(page);
    await page.getByRole("button", { name: "web", exact: true }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: "notes.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# Notes\n\nSome text.\n"),
    });
    await chat.askAndRead("[[long]] tell me a lot");
    await expectAccessible(page);
  });

  test("an incognito chat, empty, with messages, and when asked about leaving", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Incognito", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Incognito chat" })).toBeVisible();
    await page.waitForTimeout(700); // the frame has come in
    await expectAccessible(page);

    await new ChatScreen(page).askAndRead("hello");
    await expectAccessible(page);

    await page.getByRole("link", { name: /^ural/ }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await expectAccessible(page);
  });

  test("the question whether to search the web", async ({ page }) => {
    await openApp(page);
    await new ChatScreen(page).ask("what is the latest news today");
    await expect(page.getByRole("button", { name: "Search the web" })).toBeVisible();
    await expectAccessible(page);
  });

  test("a chat that could not be answered", async ({ page }) => {
    await openApp(page);
    await new ChatScreen(page).ask("[[down]] hello");
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 15_000 });
    await expectAccessible(page);
  });

  test("the menu on a phone", async ({ page, isMobile }) => {
    test.skip(!isMobile, "the menu button only exists on small screens");
    await openApp(page);
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
    await expectAccessible(page);
  });

  test("the memory page, empty and with something remembered", async ({ page }) => {
    await openApp(page, "/memory");
    await expect(page.getByRole("heading", { name: "Memory" })).toBeVisible();
    await expectAccessible(page);

    await page.goto("/");
    await new ChatScreen(page).askAndRead("[[memory:likes mountains]] hi");
    await page.goto("/memory");
    await expect(page.getByText("likes mountains", { exact: true })).toBeVisible();
    await expectAccessible(page);
  });

  test("settings, also with the delete question open", async ({ page }) => {
    await openApp(page, "/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expectAccessible(page);

    await page.getByRole("button", { name: "Delete…" }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await expectAccessible(page);
  });

  test("about and privacy", async ({ page }) => {
    await openApp(page, "/settings/about");
    await expect(page.getByRole("heading").first()).toBeVisible();
    await expectAccessible(page);
  });

  test("the admin page", async ({ page }) => {
    await openApp(page, "/admin");
    await expect(page.getByRole("heading", { name: "Admin", exact: true })).toBeVisible();
    await expectAccessible(page);
  });

  test("a page that does not exist is the logo and nothing else, also when signed in", async ({ page }) => {
    await openApp(page);
    await page.goto("/no-such-page");
    await expect(page.getByRole("link", { name: "ural", exact: true })).toBeVisible();
    await expectAccessible(page, WORDLESS);
  });
});
