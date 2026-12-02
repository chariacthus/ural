import type { FirstBoot } from "./global-setup";
import { DATABASE_URL, FIRST_BOOT_ENV, OWNER_KEY, SERVER_ENV, SESSION_PEPPER } from "./support/env";
import { expect, test } from "./support/fixtures";

/*
 * The very first entry into a new site. There is one key for everyone
 * (OWNER_KEY in the site's settings); typing it gives a device a space of
 * its own, and nobody is an admin.
 *
 * global-setup.ts makes the very first request to a fresh server with an
 * empty database and notes what happened; these tests judge the notes.
 */

function firstBoot(): FirstBoot {
  const noted = process.env[FIRST_BOOT_ENV];
  if (!noted) throw new Error("global-setup.ts did not note the first boot");
  return JSON.parse(noted);
}

test.describe("the first entry into an empty site", () => {
  test("OWNER_KEY is accepted as the key", () => {
    expect(firstBoot().status).toBe(200);
  });

  test("it created exactly one space, for that device, and no admin", () => {
    expect(firstBoot().people).toHaveLength(1);
    expect(firstBoot().people[0]).toMatchObject({ admin: false, active: true });
  });

  test("the key is stored nowhere, not even as a hash", () => {
    expect(firstBoot().people[0].keyIsHashed).toBe(false);
    expect(firstBoot().ownerKeyReadable).toBe(false);
  });
});

test.describe("the first-time setup check (GET /api/setup)", () => {
  test("before anyone has entered, it says in plain words that everything is in place", () => {
    const { setupBefore } = firstBoot();

    expect(setupBefore.status).toBe(200);
    expect(setupBefore.contentType).toBe("text/plain; charset=utf-8");
    expect(setupBefore.text).toContain("ural setup check");
    expect(setupBefore.text).toContain("Everything needed is in place");
    expect(setupBefore.text).not.toMatch(/MISSING|PROBLEM/);
  });

  test("it names settings but shows none of their values", () => {
    const { text } = firstBoot().setupBefore;

    for (const name of ["SESSION_PEPPER", "OWNER_KEY", "OPENROUTER_API_KEY", "TAVILY_API_KEY"]) {
      expect(text).toContain(name);
    }
    for (const value of [OWNER_KEY, SESSION_PEPPER, DATABASE_URL, ...Object.values(SERVER_ENV)]) {
      // NODE_ENV and the like are ordinary words, not secrets.
      if (value.length >= 12) expect(text).not.toContain(value);
    }
  });

  test("once the owner has entered, it is gone", () => {
    expect(firstBoot().setupAfter).toBe(404);
  });

  test("and it stays gone", async ({ request }) => {
    const response = await request.get("/api/setup");

    expect(response.status()).toBe(404);
    expect(await response.text()).toBe("");
  });
});
