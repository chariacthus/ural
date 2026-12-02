import type { FirstBoot } from "./global-setup";
import { DATABASE_URL, FIRST_BOOT_ENV, OWNER_KEY, SERVER_ENV, SESSION_PEPPER } from "./support/env";
import { expect, test } from "./support/fixtures";

/*
 * PLAN.md 8.9: "On first boot, if no admin exists, create one from OWNER_KEY."
 *
 * The server does this once per process, so it cannot be repeated per test.
 * global-setup.ts makes the very first request to a fresh server with an
 * empty database and notes what happened; these tests judge the notes.
 */

function firstBoot(): FirstBoot {
  const noted = process.env[FIRST_BOOT_ENV];
  if (!noted) throw new Error("global-setup.ts did not note the first boot");
  return JSON.parse(noted);
}

test.describe("first boot with an empty database (PLAN.md 8.9)", () => {
  test("OWNER_KEY is accepted as a key", () => {
    expect(firstBoot().status).toBe(200);
  });

  test("it created exactly one person: an admin who is on", () => {
    expect(firstBoot().people).toHaveLength(1);
    expect(firstBoot().people[0]).toMatchObject({ admin: true, active: true });
  });

  test("the owner's key is stored as its HMAC only", () => {
    expect(firstBoot().people[0].keyIsHashed).toBe(true);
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
