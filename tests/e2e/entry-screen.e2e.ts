import { EntryScreen } from "./support/entry";
import { expect, lockOut, test } from "./support/fixtures";

/*
 * PLAN.md 7.1 and hard rule 2: the entry screen shows no words except the
 * logo and the one-word placeholder "key", in every state it can be in.
 */

test.describe("entry screen: wordless, black, a mark and a field (PLAN.md 7.1, hard rule 2)", () => {
  test("when it opens", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();

    await entry.expectWordless();
    await entry.expectLook();
  });

  test("after a wrong key, during the flash and once it is over", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();
    const resting = await entry.edge();

    await entry.submit("not-the-key");
    await entry.expectWordless();

    await expect.poll(() => entry.edge()).toBe(resting);
    await entry.expectWordless();
    await entry.expectLook();
  });

  test("while locked", async ({ page }) => {
    const entry = new EntryScreen(page);
    await lockOut(page.request);
    await entry.open();
    await expect(entry.input).toBeDisabled();

    await entry.expectWordless();
    await entry.expectLook();
  });

  test("after a reload while locked", async ({ page }) => {
    const entry = new EntryScreen(page);
    await lockOut(page.request);
    await entry.open();

    await page.reload();
    await entry.ready();
    await expect(entry.input).toBeDisabled();

    await entry.expectWordless();
    await entry.expectLook();
  });

  test("what is typed is 16 px tall, so a phone does not zoom in on the field", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();

    await expect(entry.input).toHaveCSS("font-size", "16px");
  });

  test("the key is typed as dots, never as readable text", async ({ page }) => {
    const entry = new EntryScreen(page);
    await entry.open();
    await entry.input.fill("something typed");

    await expect(entry.input).toHaveAttribute("type", "password");
    await entry.expectWordless();
  });
});
