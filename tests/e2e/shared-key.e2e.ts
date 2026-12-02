import { ChatScreen, openApp, openSidebar, storedChats } from "./support/app";
import { db, keyHash, people } from "./support/db";
import { OWNER_KEY, SITE_KEY } from "./support/env";
import { expect, test } from "./support/fixtures";

/*
 * One key for everyone (the owner's choice, 2 December 2026). The key lets a
 * device in; it does not say who is typing. So every device gets a space of
 * its own, nobody sees anyone else's chats, and nobody is an admin.
 */

test.describe("one key for everyone", () => {
  // A site nobody has entered yet.
  test.beforeEach(async () => {
    await db().query("delete from people");
  });

  test("two devices that enter with the same key each get their own space", async ({ page, openBrowser }) => {
    await openApp(page, "/", SITE_KEY);
    await new ChatScreen(page).askAndRead("only this device should see this");
    const [{ id }] = await storedChats();

    const other = await openBrowser();
    await openApp(other, "/", SITE_KEY);

    expect(await people()).toHaveLength(2);
    const sidebar = await openSidebar(other);
    await expect(sidebar.getByText("No chats yet.")).toBeVisible();
    expect((await other.request.get(`/api/chats/${id}/messages`)).status()).toBe(404);
  });

  test("a device keeps its space when it comes back", async ({ page }) => {
    await openApp(page, "/", SITE_KEY);
    await new ChatScreen(page).askAndRead("still here after a while");

    await page.goto("/");

    const sidebar = await openSidebar(page);
    await expect(sidebar.getByRole("link", { name: "still here after a while" })).toBeVisible();
    expect(await people()).toHaveLength(1);
  });

  test("nobody is an admin: there is no admin link and no admin page", async ({ page }) => {
    await openApp(page, "/", SITE_KEY);

    const sidebar = await openSidebar(page);
    await expect(sidebar.getByRole("link", { name: "Settings" })).toBeVisible();
    await expect(page.getByRole("link", { name: /admin/i })).toHaveCount(0);
    expect((await page.request.get("/api/admin/people")).status()).toBe(404);
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Admin", exact: true })).toHaveCount(0);
  });

  test("the key never opens a space that already exists, not even one that was stored under it", async ({ page }) => {
    // Someone whose own key happens to be the site's key, and who is an admin.
    await db().query(
      "insert into people (name, key_hash, is_admin, intro_seen_at) values ('old owner', $1, true, now())",
      [keyHash(SITE_KEY)],
    );

    await openApp(page, "/", SITE_KEY);

    expect(await people()).toHaveLength(2);
    await expect(page.getByRole("link", { name: /admin/i })).toHaveCount(0);
    expect((await page.request.get("/api/admin/people")).status()).toBe(404);
  });

  test("only the site's key makes new spaces: the key of the tests' own admin still opens that admin", async ({ page }) => {
    await db().query(
      "insert into people (name, key_hash, is_admin, intro_seen_at) values ('owner', $1, true, now())",
      [keyHash(OWNER_KEY)],
    );

    await openApp(page, "/", OWNER_KEY);

    expect(await people()).toHaveLength(1);
  });
});
